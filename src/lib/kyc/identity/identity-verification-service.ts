// =============================================================================
// Phase 58 (ADR-001): Identity Verification Service
// Fetches identity from verified sources (PAN issuer + Aadhaar e-document via
// DigiLocker + live face match), applies deterministic checks and decides:
//   AUTO_VERIFIED — every check passed (straight-through processing), or
//   EXCEPTION     — at least one check failed → compliance case for maker-checker.
// Writes the single verified identity record per participant (identity_records)
// and an append-only decision record. Does NOT change onboarding status: the
// onboarding service combines this decision with AML/PEP screening.
// PRIVACY: only masked PAN / masked Aadhaar (last 4) are persisted in clear;
// the PAN is stored AES-256-GCM encrypted plus an HMAC blind index.
// =============================================================================

import { PostgresConnectionManager } from '../../../db/client';
import { SecurityCrypto } from '../../security/crypto';
import { StructuredLogger } from '../../infra/structured-logger';
import { MakerCheckerEngine } from '../../compliance/maker-checker';
import { getIdentityProvider } from './provider-registry';
import { ageInYearsIst, nameMatchScore } from './name-match';
import { AadhaarEDocumentResult, FaceMatchResult, PanDetailedResult } from './types';

export const IDENTITY_POLICY = {
  MIN_AGE_YEARS: 18,
  NAME_MATCH_MIN_SCORE: 80,
  FACE_MATCH_MIN_SCORE: 80,
} as const;

export type IdentityCheckId =
  | 'PAN_FOUND'
  | 'PAN_HOLDER_INDIVIDUAL'
  | 'PAN_OPERATIVE'
  | 'PAN_AADHAAR_LINKED'
  | 'AADHAAR_EDOCUMENT_VERIFIED'
  | 'NAME_MATCH'
  | 'DOB_MATCH'
  | 'AGE_ELIGIBLE'
  | 'FACE_MATCH'
  | 'PAN_UNIQUE';

export interface IdentityCheck {
  id: IdentityCheckId;
  outcome: 'PASS' | 'FAIL';
  reasonCode?: string;
  detail: string;
}

export interface IdentityVerificationInput {
  participantId: number;
  pan: string;
  /** Explicit customer consent to fetch the Aadhaar e-document from DigiLocker. Aadhaar is voluntary. */
  aadhaarConsent: boolean;
  /** Reference to a live selfie captured in the app (required for the e-document route). */
  livePhotoCaptureRef?: string;
  /**
   * Phase 70: PAN result already obtained from the SAME live provider earlier in this request
   * (onboarding submit), so the PAN is not checked — and billed — twice.
   */
  precheckedPan?: PanDetailedResult;
}

export interface VerifiedIdentitySummary {
  fullLegalName: string;
  dateOfBirth: string;
  ageYears: number;
  gender?: string;
  panMasked: string;
  aadhaarMasked?: string;
  source: 'AADHAAR_DIGILOCKER' | 'PAN_ONLY';
  mode: 'SANDBOX' | 'PRODUCTION';
}

export interface IdentityVerificationOutcome {
  decision: 'AUTO_VERIFIED' | 'EXCEPTION';
  checks: IdentityCheck[];
  exceptionReasons: string[];
  identity?: VerifiedIdentitySummary;
  identityRecordWritten: boolean;
  complianceCaseId?: string;
  decisionId: number;
  /** Phase 58.6: status written to the participant's PAN verification case (null when no login account exists). */
  panVerificationCaseStatus: 'VERIFIED' | 'FAILED' | null;
}

const PAN_VALIDITY_CHECKS: ReadonlyArray<IdentityCheckId> = [
  'PAN_FOUND',
  'PAN_HOLDER_INDIVIDUAL',
  'PAN_OPERATIVE',
  'PAN_AADHAAR_LINKED',
  'PAN_UNIQUE',
];

const PAN_PATTERN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const HIGH_PRIORITY_REASONS = new Set(['AGE_BELOW_MINIMUM', 'PAN_ALREADY_REGISTERED', 'AADHAAR_SIGNATURE_INVALID', 'PAN_NOT_FOUND']);

export class IdentityVerificationService {
  public static async verifyAndRecord(
    input: IdentityVerificationInput,
    dbClient?: any
  ): Promise<IdentityVerificationOutcome> {
    const pan = String(input.pan || '').trim().toUpperCase();
    if (!PAN_PATTERN.test(pan)) {
      throw new Error('INVALID_PAN_FORMAT: PAN must match the pattern AAAAA9999A.');
    }
    if (!Number.isInteger(input.participantId) || input.participantId <= 0) {
      throw new Error('INVALID_PARTICIPANT: participantId must be a positive integer.');
    }

    const db = dbClient || (await PostgresConnectionManager.getClient());
    // Pilot eligibility needs the login email; looked up only when a real provider pilot is configured.
    let participantEmail: string | null = null;
    if ((process.env.KYC_PROVIDER || '').trim()) {
      try {
        const u = await db.query('SELECT email FROM auth_users WHERE participant_id = $1 LIMIT 1;', [input.participantId]);
        participantEmail = u.rows[0]?.email || null;
      } catch {
        participantEmail = null; // no login record → not a pilot tester
      }
    }
    const provider = getIdentityProvider({ participantId: input.participantId, participantEmail });

    const panRes: PanDetailedResult = input.precheckedPan ?? (await provider.verifyPanDetailed(pan));
    const aadhaar: AadhaarEDocumentResult = await provider.fetchAadhaarEDocument({
      pan,
      consentGranted: Boolean(input.aadhaarConsent),
    });
    const face: FaceMatchResult | null =
      aadhaar.status === 'RETRIEVED'
        ? await provider.matchFace({ pan, aadhaarPhotoSha256: aadhaar.photoSha256, livePhotoCaptureRef: input.livePhotoCaptureRef })
        : null;

    const panBlindIndex = SecurityCrypto.generateBlindIndex(pan);
    const panMasked = SecurityCrypto.maskPan(pan);

    const duplicate = await db.query(
      'SELECT participant_id FROM identity_records WHERE pan_blind_index = $1 AND participant_id <> $2 LIMIT 1;',
      [panBlindIndex, input.participantId]
    );
    const isDuplicatePan = duplicate.rows.length > 0;

    const checks = this.evaluateChecks(panRes, aadhaar, face, isDuplicatePan);
    const failed = checks.filter((c) => c.outcome === 'FAIL');
    const decision: 'AUTO_VERIFIED' | 'EXCEPTION' = failed.length === 0 ? 'AUTO_VERIFIED' : 'EXCEPTION';
    const exceptionReasons = Array.from(new Set(failed.map((c) => c.reasonCode || c.id)));

    // Verified attributes: Aadhaar e-document is primary; PAN issuer data is the fallback.
    const aadhaarUsable = aadhaar.status === 'RETRIEVED' && aadhaar.issuerSignatureValid === true;
    const fullLegalName = (aadhaarUsable ? aadhaar.fullName : undefined) || panRes.nameOnPan;
    const dateOfBirth = (aadhaarUsable ? aadhaar.dateOfBirth : undefined) || panRes.dateOfBirth;
    const aadhaarMasked = aadhaarUsable && aadhaar.aadhaarLast4 ? `XXXX-XXXX-${aadhaar.aadhaarLast4}` : undefined;
    const source: 'AADHAAR_DIGILOCKER' | 'PAN_ONLY' = aadhaarUsable ? 'AADHAAR_DIGILOCKER' : 'PAN_ONLY';
    const mode = provider.mode;
    const nameScore = nameMatchScore(panRes.nameOnPan, aadhaar.fullName);

    const identity: VerifiedIdentitySummary | undefined =
      fullLegalName && dateOfBirth
        ? {
            fullLegalName,
            dateOfBirth,
            ageYears: ageInYearsIst(dateOfBirth),
            gender: aadhaarUsable ? aadhaar.gender : undefined,
            panMasked,
            aadhaarMasked,
            source,
            mode,
          }
        : undefined;

    const persist = async (tx: any) => {
      let identityRecordWritten = false;
      if (identity && !isDuplicatePan) {
        const encryptedPan = Buffer.from(JSON.stringify(SecurityCrypto.encrypt(pan)), 'utf8');
        await tx.query(
          `INSERT INTO identity_records
             (participant_id, pan_blind_index, pan_masked, pan_encrypted, aadhaar_masked, aadhaar_xml_hash,
              uidai_ref_token, full_legal_name, date_of_birth, verified_at, gender, address_summary,
              identity_source, verification_mode, verification_status, name_match_score, face_match_score,
              pan_provider_reference, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, CURRENT_TIMESTAMP, $10, $11, $12, $13, $14, $15, $16, $17, CURRENT_TIMESTAMP)
           ON CONFLICT (participant_id) DO UPDATE SET
             pan_blind_index = EXCLUDED.pan_blind_index,
             pan_masked = EXCLUDED.pan_masked,
             pan_encrypted = EXCLUDED.pan_encrypted,
             aadhaar_masked = EXCLUDED.aadhaar_masked,
             aadhaar_xml_hash = EXCLUDED.aadhaar_xml_hash,
             uidai_ref_token = EXCLUDED.uidai_ref_token,
             full_legal_name = EXCLUDED.full_legal_name,
             date_of_birth = EXCLUDED.date_of_birth,
             verified_at = EXCLUDED.verified_at,
             gender = EXCLUDED.gender,
             address_summary = EXCLUDED.address_summary,
             identity_source = EXCLUDED.identity_source,
             verification_mode = EXCLUDED.verification_mode,
             verification_status = EXCLUDED.verification_status,
             name_match_score = EXCLUDED.name_match_score,
             face_match_score = EXCLUDED.face_match_score,
             pan_provider_reference = EXCLUDED.pan_provider_reference,
             updated_at = CURRENT_TIMESTAMP;`,
          [
            input.participantId,
            panBlindIndex,
            panMasked,
            encryptedPan,
            aadhaarMasked || null,
            aadhaarUsable ? aadhaar.documentSha256 || null : null,
            aadhaarUsable ? aadhaar.referenceToken || null : null,
            identity.fullLegalName,
            identity.dateOfBirth,
            identity.gender || null,
            aadhaarUsable ? aadhaar.addressSummary || null : null,
            source,
            mode,
            decision,
            aadhaar.status === 'RETRIEVED' ? nameScore : null,
            face && typeof face.score === 'number' ? face.score : null,
            panRes.providerReference,
          ]
        );
        identityRecordWritten = true;
      }

      let complianceCaseId: string | undefined;
      if (decision === 'EXCEPTION') {
        const highPriority = exceptionReasons.some((r) => HIGH_PRIORITY_REASONS.has(r));
        const opened = await MakerCheckerEngine.openOrReuseCase(
          {
            participantId: input.participantId,
            caseType: 'KYC_REVIEW',
            priority: highPriority ? 'HIGH' : 'MEDIUM',
            reasons: exceptionReasons,
            source: 'IDENTITY_VERIFICATION',
            details: { panMasked, aadhaarMasked: aadhaarMasked || null, identitySource: source, verificationMode: mode },
          },
          tx
        );
        complianceCaseId = opened.caseId;
      }

      // Phase 58.6: one PAN verification record. The issuer result from this identity check is written to
      // the participant's PAN verification case (read by eligibility and the admin KYC queue). The latest
      // issuer result wins, so a PAN that has become inoperative is downgraded (fail-closed).
      let panVerificationCaseStatus: 'VERIFIED' | 'FAILED' | null = null;
      const authUser = await tx.query(
        'SELECT id FROM auth_users WHERE participant_id = $1 ORDER BY id ASC LIMIT 1;',
        [input.participantId]
      );
      if (authUser.rows.length > 0) {
        const panValid = checks.filter((c) => PAN_VALIDITY_CHECKS.includes(c.id)).every((c) => c.outcome === 'PASS');
        panVerificationCaseStatus = panValid ? 'VERIFIED' : 'FAILED';
        const panReasons = checks
          .filter((c) => PAN_VALIDITY_CHECKS.includes(c.id) && c.outcome === 'FAIL')
          .map((c) => c.reasonCode || c.id);
        await tx.query(
          `INSERT INTO verification_cases (
             auth_user_id, participant_id, verification_type, provider_name, provider_reference, status,
             input_identifier_masked, blind_index, normalized_result, error_code, is_simulated, updated_at, completed_at)
           VALUES ($1, $2, 'PAN', $3, $4, $5::varchar, $6, $7, $8::jsonb, $9, $10, CURRENT_TIMESTAMP,
                   CASE WHEN $5::varchar = 'VERIFIED' THEN CURRENT_TIMESTAMP ELSE NULL END)
           ON CONFLICT (auth_user_id, verification_type) DO UPDATE SET
             participant_id = EXCLUDED.participant_id,
             provider_name = EXCLUDED.provider_name,
             provider_reference = EXCLUDED.provider_reference,
             status = EXCLUDED.status,
             input_identifier_masked = EXCLUDED.input_identifier_masked,
             blind_index = EXCLUDED.blind_index,
             normalized_result = EXCLUDED.normalized_result,
             error_code = EXCLUDED.error_code,
             is_simulated = EXCLUDED.is_simulated,
             updated_at = CURRENT_TIMESTAMP,
             completed_at = EXCLUDED.completed_at;`,
          [
            Number(authUser.rows[0].id),
            input.participantId,
            mode === 'SANDBOX' ? 'IDENTITY_SERVICE_SANDBOX' : 'IDENTITY_SERVICE',
            panRes.providerReference,
            panVerificationCaseStatus,
            panMasked,
            panBlindIndex,
            JSON.stringify({ source: 'IDENTITY_VERIFICATION', panStatus: panRes.panStatus || null, holderType: panRes.holderType || null, aadhaarSeeded: panRes.aadhaarSeeded ?? null, reasons: panReasons }),
            panReasons[0] || null,
            // Live Deepvue checks (sandbox financial environment) are real checks, not simulations.
            mode === 'SANDBOX' && !String(panRes.providerReference || '').startsWith('DEEPVUE-PILOT:'),
          ]
        );
      }

      const dec = await tx.query(
        `INSERT INTO identity_verification_decisions
           (participant_id, decision, identity_source, verification_mode, pan_masked, aadhaar_masked,
            checks, exception_reasons, compliance_case_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9)
         RETURNING id;`,
        [
          input.participantId,
          decision,
          source,
          mode,
          panMasked,
          aadhaarMasked || null,
          JSON.stringify(checks),
          JSON.stringify(exceptionReasons),
          complianceCaseId || null,
        ]
      );
      return { identityRecordWritten, complianceCaseId, decisionId: Number(dec.rows[0].id), panVerificationCaseStatus };
    };

    const persisted = db.withTransaction ? await db.withTransaction(persist) : await persist(db);

    StructuredLogger.audit('IDENTITY_VERIFICATION_DECISION', String(input.participantId), 'identity_records', 'SUCCESS', {
      decision,
      exceptionReasons,
      panMasked,
      aadhaarMasked: aadhaarMasked || null,
      identitySource: source,
      verificationMode: mode,
      complianceCaseId: persisted.complianceCaseId || null,
    });

    return {
      decision,
      checks,
      exceptionReasons,
      identity,
      identityRecordWritten: persisted.identityRecordWritten,
      complianceCaseId: persisted.complianceCaseId,
      decisionId: persisted.decisionId,
      panVerificationCaseStatus: persisted.panVerificationCaseStatus,
    };
  }

  /** Pure, deterministic check evaluation (exported for unit testing). */
  public static evaluateChecks(
    pan: PanDetailedResult,
    aadhaar: AadhaarEDocumentResult,
    face: FaceMatchResult | null,
    isDuplicatePan: boolean
  ): IdentityCheck[] {
    const checks: IdentityCheck[] = [];
    const add = (id: IdentityCheckId, pass: boolean, reasonCode: string, detail: string) =>
      checks.push({ id, outcome: pass ? 'PASS' : 'FAIL', ...(pass ? {} : { reasonCode }), detail });

    const panUnavailable = pan.status === 'UNAVAILABLE';
    add(
      'PAN_FOUND',
      pan.status === 'FOUND',
      panUnavailable ? 'PAN_PROVIDER_UNAVAILABLE' : 'PAN_NOT_FOUND',
      `PAN issuer lookup: ${pan.status}`
    );
    add('PAN_HOLDER_INDIVIDUAL', pan.holderType === 'INDIVIDUAL', 'PAN_NOT_INDIVIDUAL', `Holder type: ${pan.holderType || 'UNKNOWN'}`);
    add('PAN_OPERATIVE', pan.panStatus === 'ACTIVE', 'PAN_INOPERATIVE', `PAN status: ${pan.panStatus || 'UNKNOWN'}`);
    add('PAN_AADHAAR_LINKED', pan.aadhaarSeeded === true, 'PAN_AADHAAR_NOT_LINKED', `PAN–Aadhaar link: ${pan.aadhaarSeeded === true ? 'LINKED' : 'NOT_CONFIRMED'}`);

    let aadhaarReason = 'AADHAAR_EDOCUMENT_NOT_AVAILABLE';
    if (aadhaar.status === 'CONSENT_DECLINED') aadhaarReason = 'ALTERNATE_KYC_ROUTE_REQUIRED';
    else if (aadhaar.status === 'UNAVAILABLE') aadhaarReason = 'AADHAAR_PROVIDER_UNAVAILABLE';
    // Authentic source: issuer signature validated, or pulled from the customer's own DigiLocker (issuer UIDAI).
    const aadhaarAuthentic = aadhaar.issuerSignatureValid === true || aadhaar.issuedViaDigiLocker === true;
    if (aadhaar.status === 'RETRIEVED' && !aadhaarAuthentic) aadhaarReason = 'AADHAAR_SIGNATURE_INVALID';
    add(
      'AADHAAR_EDOCUMENT_VERIFIED',
      aadhaar.status === 'RETRIEVED' && aadhaarAuthentic,
      aadhaarReason,
      `DigiLocker e-document: ${aadhaar.status}${
        aadhaar.status === 'RETRIEVED'
          ? aadhaar.issuedViaDigiLocker
            ? ', fetched from the customer\'s DigiLocker (issuer UIDAI)'
            : `, signature ${aadhaar.issuerSignatureValid ? 'valid' : 'invalid'}`
          : ''
      }`
    );

    const aadhaarUsable = aadhaar.status === 'RETRIEVED' && aadhaarAuthentic;
    const notPerformed = (id: IdentityCheckId) =>
      add(id, false, aadhaarReason, 'Not performed: verified Aadhaar e-document unavailable');

    const nameScore = nameMatchScore(pan.nameOnPan, aadhaar.fullName);
    if (!aadhaarUsable) notPerformed('NAME_MATCH');
    else add(
      'NAME_MATCH',
      nameScore >= IDENTITY_POLICY.NAME_MATCH_MIN_SCORE,
      'NAME_MISMATCH',
      `PAN vs Aadhaar name score ${nameScore} (minimum ${IDENTITY_POLICY.NAME_MATCH_MIN_SCORE})`
    );

    const dobMatch = Boolean(pan.dateOfBirth) && pan.dateOfBirth === aadhaar.dateOfBirth;
    if (!aadhaarUsable) notPerformed('DOB_MATCH');
    else add('DOB_MATCH', dobMatch, 'DOB_MISMATCH', dobMatch ? 'PAN and Aadhaar dates of birth match' : 'PAN and Aadhaar dates of birth differ or are missing');

    const verifiedDob = aadhaarUsable ? aadhaar.dateOfBirth : pan.dateOfBirth;
    const age = verifiedDob ? ageInYearsIst(verifiedDob) : -1;
    add(
      'AGE_ELIGIBLE',
      age >= IDENTITY_POLICY.MIN_AGE_YEARS,
      age < 0 ? 'DOB_UNAVAILABLE' : 'AGE_BELOW_MINIMUM',
      age < 0 ? 'Verified date of birth unavailable' : `Verified age ${age} (minimum ${IDENTITY_POLICY.MIN_AGE_YEARS})`
    );

    let faceReason = aadhaarUsable ? 'FACE_MATCH_NOT_PERFORMED' : aadhaarReason;
    if (face?.status === 'NOT_CAPTURED') faceReason = 'LIVE_PHOTO_NOT_CAPTURED';
    else if (face?.status === 'UNAVAILABLE') faceReason = 'FACE_MATCH_PROVIDER_UNAVAILABLE';
    else if (face?.status === 'MATCHED') faceReason = 'FACE_MISMATCH';
    const facePass =
      face?.status === 'MATCHED' && face.livenessPassed === true && (face.score ?? 0) >= IDENTITY_POLICY.FACE_MATCH_MIN_SCORE;
    add(
      'FACE_MATCH',
      facePass,
      faceReason,
      face?.status === 'MATCHED'
        ? `Face match score ${face.score} (minimum ${IDENTITY_POLICY.FACE_MATCH_MIN_SCORE}), liveness ${face.livenessPassed ? 'passed' : 'failed'}`
        : `Face match: ${face?.status || 'NOT_PERFORMED'}`
    );

    add('PAN_UNIQUE', !isDuplicatePan, 'PAN_ALREADY_REGISTERED', isDuplicatePan ? 'PAN is already registered to another participant' : 'PAN not registered to any other participant');

    return checks;
  }
}
