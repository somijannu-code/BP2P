// =============================================================================
// Customer-facing KYC status (Phase 62).
// Derived ONLY from the regulated KYC record (customer_onboarding_applications),
// never from participants.status — an ACTIVE participant is not proof of KYC.
// =============================================================================

export type KycDisplayStatus = 'VERIFIED' | 'IN_REVIEW' | 'REJECTED' | 'PENDING';

export async function resolveKycDisplayStatus(db: { query: (sql: string, params?: unknown[]) => Promise<{ rows: any[] }> }, participantId: bigint | string | number): Promise<KycDisplayStatus> {
  const res = await db.query(
    `SELECT status FROM customer_onboarding_applications WHERE participant_id = $1 ORDER BY updated_at DESC NULLS LAST LIMIT 1;`,
    [String(participantId)]
  );
  const status = String(res.rows[0]?.status || '');
  if (status === 'KYC_VERIFIED') return 'VERIFIED';
  if (status === 'KYC_REJECTED') return 'REJECTED';
  if (status === 'KYC_REVIEW_REQUIRED') return 'IN_REVIEW';
  return 'PENDING';
}
