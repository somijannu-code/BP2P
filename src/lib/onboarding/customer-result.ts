// Phase 98: what a customer's own browser gets after submitting onboarding. An allow-list: screening results, risk levels,
// case numbers and the codes for sanctions, public-office and enhanced checks never leave the server (PMLA: no tipping off).
const PRIVATE = /^(SANCTIONS_|PEP_|EDD_|RESCREENING_|NAME_NOT_COMPARABLE)/;
export const GENERIC_REVIEW = 'COMPLIANCE_CHECK';

/** Enhanced checks look like any other review to the customer. */
export const customerStatus = (s: string) => (s === 'EDD_PENDING' || s === 'EDD_IN_PROGRESS' ? 'KYC_REVIEW_REQUIRED' : s);

/** Reasons in the order given; private ones become one plain code. */
export const customerReasons = (codes: string[] | undefined): string[] => [...new Set((codes || []).map((c) => (PRIVATE.test(c) ? GENERIC_REVIEW : c)))];

export function customerOnboardingResult(result: any, participantId: number) {
  const idv = result.identityVerification || {};
  const safe = {
    applicationId: result.applicationId, participantId, status: customerStatus(result.status), bankVerification: result.bankVerification, panVerification: result.panVerification,
    ...(result.statutoryCompliance ? { statutoryCompliance: result.statutoryCompliance } : {}),
    identityVerification: { decision: idv.decision, exceptionReasons: customerReasons(idv.exceptionReasons), reviewReasons: customerReasons(idv.reviewReasons), identity: idv.identity },
  };
  return JSON.parse(JSON.stringify(safe, (_, v) => (typeof v === 'bigint' ? v.toString() : v)));
}
