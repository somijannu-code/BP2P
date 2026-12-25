// =============================================================================
// Phase 58 (ADR-001): Single KYC finalisation rule for borrowers AND lenders.
// KYC_VERIFIED (straight-through) only when identity was AUTO_VERIFIED from
// verified PAN + Aadhaar sources AND sanctions / PEP screening is clear AND no
// enhanced due diligence is required. Otherwise the matching compliance case is
// opened for maker-checker review and the application moves to review.
// customer_onboarding_applications.status is the authoritative KYC status.
// =============================================================================

import { MakerCheckerEngine } from '../compliance/maker-checker';
import { OnboardingLifecycleManager } from './lifecycle';
import { assessAndSaveRisk } from '../compliance/customer-risk';
import type { IdentityVerificationOutcome } from '../kyc/identity/identity-verification-service';

export interface KycFinalizationInput {
  applicationId: number;
  participantId: number;
  identity: IdentityVerificationOutcome;
  sanctions: { matchStatus: string; outcomeStatus?: string };
  pep: { matchStatus: string; outcomeStatus?: string };
  eddRequired?: boolean;
}

export interface KycFinalizationResult {
  status: 'KYC_VERIFIED' | 'KYC_REVIEW_REQUIRED' | 'EDD_PENDING';
  straightThrough: boolean;
  reviewReasons: string[];
}

export async function finalizeKycDecision(input: KycFinalizationInput, db: any): Promise<KycFinalizationResult> {
  const reviewReasons: string[] = [...input.identity.exceptionReasons];

  if (input.sanctions.matchStatus !== 'NO_MATCH') {
    const reason = `SANCTIONS_${input.sanctions.outcomeStatus || input.sanctions.matchStatus}`;
    reviewReasons.push(reason);
    await MakerCheckerEngine.openOrReuseCase(
      { participantId: input.participantId, caseType: 'SANCTIONS_POTENTIAL_MATCH', priority: 'HIGH', reasons: [reason], source: 'AML_SCREENING' },
      db
    );
  }
  if (input.pep.matchStatus !== 'NO_MATCH') {
    const reason = `PEP_${input.pep.outcomeStatus || input.pep.matchStatus}`;
    reviewReasons.push(reason);
    await MakerCheckerEngine.openOrReuseCase(
      { participantId: input.participantId, caseType: 'PEP_EVALUATION', priority: 'HIGH', reasons: [reason], source: 'AML_SCREENING' },
      db
    );
  }
  // Phase 97: the risk level is worked out here, for borrowers and lenders alike, after any screening case is open.
  const risk = await assessAndSaveRisk(db, input.participantId);
  if (input.eddRequired || risk?.eddRequired) {
    reviewReasons.push('EDD_REQUIRED');
    await MakerCheckerEngine.openOrReuseCase(
      { participantId: input.participantId, caseType: 'EDD_ONBOARDING', priority: 'HIGH', reasons: ['EDD_REQUIRED'], source: 'RISK_ASSESSMENT' },
      db
    );
  }

  const current = await db.query('SELECT status FROM customer_onboarding_applications WHERE id = $1;', [input.applicationId]);
  const currentStatus: string = current.rows[0]?.status;
  const clean = input.identity.decision === 'AUTO_VERIFIED' && reviewReasons.length === 0;

  if (clean) {
    if (currentStatus !== 'KYC_VERIFIED') {
      await OnboardingLifecycleManager.transitionStatus(input.applicationId, 'KYC_VERIFIED' as any, undefined, undefined, db);
    }
    await db.query("UPDATE participants SET status = 'ACTIVE', updated_at = CURRENT_TIMESTAMP WHERE id = $1 AND status = 'PENDING_VERIFICATION';", [
      input.participantId,
    ]);
    return { status: 'KYC_VERIFIED', straightThrough: true, reviewReasons: [] };
  }

  const note = `Compliance review required: ${Array.from(new Set(reviewReasons)).join(', ')}`;
  if (currentStatus === 'KYC_VERIFIED') {
    // Re-verification of an already verified customer raised an exception → enhanced due diligence.
    await OnboardingLifecycleManager.transitionStatus(input.applicationId, 'EDD_PENDING' as any, note, undefined, db);
    return { status: 'EDD_PENDING', straightThrough: false, reviewReasons: Array.from(new Set(reviewReasons)) };
  }
  // Already in due diligence: the case just opened decides it.
  if (currentStatus === 'EDD_IN_PROGRESS') return { status: 'EDD_PENDING', straightThrough: false, reviewReasons: Array.from(new Set(reviewReasons)) };
  if (currentStatus !== 'KYC_REVIEW_REQUIRED') {
    await OnboardingLifecycleManager.transitionStatus(input.applicationId, 'KYC_REVIEW_REQUIRED' as any, note, undefined, db);
  }
  return { status: 'KYC_REVIEW_REQUIRED', straightThrough: false, reviewReasons: Array.from(new Set(reviewReasons)) };
}
