// Phase 95: SQL fragments several staff lists share. `p` is the participants alias a list uses.

/** The latest onboarding application of customer `p` (alias k). */
export const latestKyc = (p = 'p') =>
  `LEFT JOIN LATERAL (SELECT coa.status FROM customer_onboarding_applications coa WHERE coa.participant_id = ${p}.id ORDER BY coa.created_at DESC, coa.id DESC LIMIT 1) k ON TRUE`;

const KYC_STATE_SQL: Record<string, string> = {
  VERIFIED: `k.status = 'KYC_VERIFIED'`,
  REJECTED: `k.status = 'KYC_REJECTED'`,
  NEEDS_REVIEW: `k.status IN ('KYC_REVIEW_REQUIRED', 'EDD_PENDING', 'EDD_IN_PROGRESS')`,
  IN_PROGRESS: `(k.status IS NULL OR k.status NOT IN ('KYC_VERIFIED', 'KYC_REJECTED', 'KYC_REVIEW_REQUIRED', 'EDD_PENDING', 'EDD_IN_PROGRESS'))`,
};
export const kycStateFilter = (value: string) => KYC_STATE_SQL[value] || 'FALSE';

/** The checked legal name, or the name the customer typed while the check is not done. Needs aliases i and cp. */
export const CUSTOMER_NAME = `COALESCE(NULLIF(i.full_legal_name, ''), NULLIF(btrim(concat_ws(' ', cp.first_name, cp.middle_name, cp.last_name)), ''))`;
export const customerJoins = (id: string) =>
  `LEFT JOIN identity_records i ON i.participant_id = ${id} LEFT JOIN customer_profiles cp ON cp.participant_id = ${id}`;
