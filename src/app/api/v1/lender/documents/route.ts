// =============================================================================
// Bankscart Lender Documents API Route
// GET  /api/v1/lender/documents -> List lender documents from vault
// POST /api/v1/lender/documents -> Securely upload & encrypt document via AES-256-GCM
// Phase 20: Lender Portal Modernization
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { LenderAuthHelper } from '@/lib/lender/lender-auth';
import { RBACGuard } from '@/lib/auth/rbac';
import { DocumentVault, KycDocumentType } from '@/lib/security/document-vault';
import { PostgresConnectionManager } from '@/db/client';
import { uploadErrorResponse, HAS_STORED_FILE_SQL } from '@/lib/documents/upload-errors';
import { throttle, THROTTLE_RULES } from '@/lib/security/request-throttle';

export const dynamic = 'force-dynamic';

function serializeWithBigInt(data: any): any {
  return JSON.parse(
    JSON.stringify(data, (_, value) => (typeof value === 'bigint' ? value.toString() : value))
  );
}

export async function GET(req: NextRequest) {
  try {
    const ctx = await LenderAuthHelper.resolveLender(req);
    const db = await PostgresConnectionManager.getClient();

    // 1. Fetch KYC & Financial Documents from kyc_documents
    const docRes = await db.query<any>(
      `SELECT id, participant_id, document_type, file_name, mime_type, file_size_bytes,
              file_hash_sha256, is_encrypted, encryption_algorithm, malware_scan_status,
              verification_status, created_at, verified_at,
              ${HAS_STORED_FILE_SQL}
       FROM kyc_documents kd
       WHERE participant_id = $1
       ORDER BY created_at DESC;`,
      [ctx.lenderId.toString()]
    );

    // 2. Fetch Signed Loan Agreement Documents for this lender
    const agRes = await db.query<any>(
      `SELECT a.id, a.agreement_number, a.status, a.created_at, a.expires_at,
              lp.committed_amount_paise, lp.share_bps,
              r.reference_number as loan_request_ref
       FROM p2p_loan_agreement_lender_participations lp
       JOIN p2p_loan_agreements a ON lp.agreement_id = a.id
       JOIN borrower_loan_requests r ON a.loan_request_id = r.id
       WHERE lp.lender_id = $1
       ORDER BY a.created_at DESC;`,
      [ctx.lenderId.toString()]
    );

    return NextResponse.json(
      serializeWithBigInt({
        success: true,
        documents: docRes.rows.map((d) => ({
          ...d,
          category: 'KYC_FINANCIAL',
          displayTitle: d.document_type.replace(/_/g, ' '),
        })),
        agreements: agRes.rows.map((a) => ({
          ...a,
          category: 'CONTRACTUAL_AGREEMENT',
          displayTitle: `Loan Agreement #${a.agreement_number}`,
          agreement_document_uri: `/api/v1/agreements/${a.id}`,
        })),
      })
    );
  } catch (err: any) {
    return LenderAuthHelper.handleError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await LenderAuthHelper.resolveLender(req);
    RBACGuard.requireCsrfForCookieMutation(req, ctx.auth);
    const limited = await throttle(req, THROTTLE_RULES.documentUpload, String(ctx.authUserId));
    if (limited) return limited;
    const formData = await req.formData();

    const file = formData.get('file') as File | null;
    const documentType = (formData.get('documentType') as string) || 'BANK_STATEMENT';

    if (!file) {
      return NextResponse.json(
        { success: false, code: 'MISSING_FILE', error: 'No file payload provided for upload.' },
        { status: 400 }
      );
    }

    const permittedTypes: KycDocumentType[] = [
      'PAN_CARD',
      'AADHAAR_FRONT',
      'AADHAAR_BACK',
      'PASSPORT',
      'VOTER_ID',
      'DRIVING_LICENSE',
      'BANK_STATEMENT',
      'SALARY_SLIP',
      'ITR_V',
      'CA_NETWORTH_CERTIFICATE',
    ];

    if (!permittedTypes.includes(documentType as KycDocumentType)) {
      return NextResponse.json(
        { success: false, code: 'INVALID_DOCUMENT_TYPE', error: `Document type '${documentType}' is not permitted.` },
        { status: 400 }
      );
    }

    const arrayBuffer = await file.arrayBuffer();
    const fileBuffer = Buffer.from(arrayBuffer);

    // Securely ingest into Document Vault
    const stored = await DocumentVault.uploadDocument({
      participantId: Number(ctx.lenderId),
      documentType: documentType as KycDocumentType,
      fileName: file.name,
      mimeType: file.type || 'application/pdf',
      fileBuffer,
    });

    // If it's a CA Net Worth Certificate, record document reference ONLY under PENDING_REVIEW.
    // Fail-Safe Rule (Phase 22.1 / RBI Para 26): Document upload alone MUST NOT unlock the ₹50L cap;
    // dual-control Maker-Checker approval via /api/v1/operations/ca-certifications is strictly required.
    let caReviewNotice: string | undefined;
    if (documentType === 'CA_NETWORTH_CERTIFICATE') {
      const db = await PostgresConnectionManager.getClient();
      await db.query(
        `UPDATE lender_profiles
         SET ca_cert_document_id = $1,
             ca_cert_verification_status = CASE
               WHEN ca_cert_verification_status = 'VERIFIED' THEN ca_cert_verification_status
               ELSE 'PENDING_REVIEW'
             END
         WHERE participant_id = $2;`,
        [stored.id, ctx.lenderId.toString()]
      );
      caReviewNotice =
        'CA Certificate encrypted in vault (PENDING_REVIEW). Submit certificate metadata on Investment Limits for dual-control Maker-Checker verification before the ₹50 Lakh cap activates.';
    }

    return NextResponse.json(
      serializeWithBigInt({
        success: true,
        message: caReviewNotice || 'Lender document successfully encrypted and ingested into secure vault.',
        document: {
          id: stored.id,
          documentType: stored.documentType,
          fileName: file.name,
          fileSizeBytes: stored.fileSizeBytes,
          sha256: stored.fileHashSha256,
          isEncrypted: stored.isEncrypted,
          verificationStatus: stored.verificationStatus,
        },
      }),
      { status: 201 }
    );
  } catch (err: any) {
    return uploadErrorResponse(err) ?? LenderAuthHelper.handleError(err);
  }
}
