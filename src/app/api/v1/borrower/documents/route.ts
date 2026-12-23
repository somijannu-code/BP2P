// =============================================================================
// Bankscart Borrower Documents API Route
// GET  /api/v1/borrower/documents -> List borrower documents from vault
// POST /api/v1/borrower/documents -> Securely upload & encrypt document via AES-256-GCM
// Phase 19: Borrower Portal Modernization
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { BorrowerAuthHelper } from '@/lib/borrower/borrower-auth';
import { RBACGuard } from '@/lib/auth/rbac';
import { throttle, THROTTLE_RULES } from '@/lib/security/request-throttle';
import { DocumentVault, KycDocumentType } from '@/lib/security/document-vault';
import { PostgresConnectionManager } from '@/db/client';
import { uploadErrorResponse, HAS_STORED_FILE_SQL } from '@/lib/documents/upload-errors';

export const dynamic = 'force-dynamic';

function serializeWithBigInt(data: any): any {
  return JSON.parse(
    JSON.stringify(data, (_, value) => (typeof value === 'bigint' ? value.toString() : value))
  );
}

export async function GET(req: NextRequest) {
  try {
    const ctx = await BorrowerAuthHelper.resolveBorrower(req);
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
      [ctx.borrowerId.toString()]
    );

    // 2. Fetch Signed Loan Agreement Documents
    const agRes = await db.query<any>(
      `SELECT a.id, a.agreement_number, a.status, a.created_at, a.expires_at,
              r.reference_number as loan_request_ref
       FROM p2p_loan_agreements a
       JOIN borrower_loan_requests r ON a.loan_request_id = r.id
       WHERE a.borrower_id = $1
       ORDER BY a.created_at DESC;`,
      [ctx.borrowerId.toString()]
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
    return BorrowerAuthHelper.handleError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await BorrowerAuthHelper.resolveBorrower(req);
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
    ];

    if (!permittedTypes.includes(documentType as KycDocumentType)) {
      return NextResponse.json(
        { success: false, code: 'INVALID_DOC_TYPE', error: `Unsupported document type: ${documentType}` },
        { status: 400 }
      );
    }

    const arrayBuffer = await file.arrayBuffer();
    const fileBuffer = Buffer.from(arrayBuffer);

    // Securely encrypt and store document in DocumentVault (AES-256-GCM envelope)
    const storedDoc = await DocumentVault.uploadDocument({
      participantId: Number(ctx.borrowerId),
      documentType: documentType as KycDocumentType,
      fileName: file.name,
      mimeType: file.type || 'application/pdf',
      fileBuffer,
    });

    return NextResponse.json(
      serializeWithBigInt({
        success: true,
        message: 'Document uploaded and encrypted in vault with AES-256-GCM successfully.',
        document: storedDoc,
      }),
      { status: 201 }
    );
  } catch (err: any) {
    return uploadErrorResponse(err) ?? BorrowerAuthHelper.handleError(err);
  }
}
