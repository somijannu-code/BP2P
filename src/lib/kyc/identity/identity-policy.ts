// Identity verification thresholds. DRAFT values pending Board approval (and, for the face match,
// confirmation of the recommended score from the KYC vendor). Kept in one place so the decision
// engine, staff screens and tests read the same numbers.
export const IDENTITY_POLICY_VERSION = 'BANKSCART_IDENTITY_DRAFT_2026_12';
export const IDENTITY_POLICY_STATUS: 'DRAFT_PENDING_BOARD_APPROVAL' | 'APPROVED' = 'DRAFT_PENDING_BOARD_APPROVAL';

export const IDENTITY_POLICY = {
  MIN_AGE_YEARS: 18,
  NAME_MATCH_MIN_SCORE: 80,
  /**
   * Face match passes only when the provider reports a match AND liveness passed AND the confidence
   * is at least this value. Provisional 60: a genuine owner test on 22 Dec 2026 scored 60 with
   * match=true; to be confirmed with Deepvue's recommended threshold. Below it the case goes to
   * staff review (FACE_MISMATCH), never an automatic rejection.
   */
  FACE_MATCH_MIN_SCORE: 60,
} as const;

export const FACE_MATCH_POLICY_SOURCE = 'Provisional (owner test 22 Dec 2026); confirm with Deepvue';
