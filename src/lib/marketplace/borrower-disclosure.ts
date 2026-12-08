// =============================================================================
// Borrower identity disclosure to lenders on the real Model A flow (Phase 65P, finding F65-23).
// RBI NBFC-P2P Directions (Para 40(1)(i), as cited in consent purpose BORROWER_IDENTITY_DISCLOSURE):
// the platform discloses the borrower's identity, required amount, interest rate and the credit
// assessment it computed to lenders. Existing rule kept: only lenders who have committed to this
// listing (or participate in its agreement) may see it, and only while the borrower's latest consent
// for BORROWER_IDENTITY_DISCLOSURE is GRANTED. Every attempt — granted or refused — is logged.
// Minimum data only: verified name, MASKED PAN, city/state. Never full PAN/Aadhaar, phone, email,
// address lines or bank account numbers.
// =============================================================================

import { PostgresConnectionManager } from '@/db/client';

export interface DisclosureMeta { ipAddress: string; userAgent: string; authenticatedActor: string }

export interface BorrowerDisclosure {
  listingId: string;
  anonymizedCode: string;
  borrower: { fullName: string; panMasked: string | null; city: string | null; state: string | null };
  loan: { requestedAmountPaise: string; interestRateBps: number | null; tenureMonths: number | null };
  creditAssessment: { score: number | null; riskCategory: string | null; label: string | null };
  consentReference: string;
  disclosedAt: string;
}

// Profile FKs: ids without a lender/borrower profile are stored as NULL (the actor string still identifies
// the session), so a refusal can always be logged. A failed GRANTED log aborts the disclosure.
async function log(db: any, p: { lenderId: string | null; borrowerId: string | null; listingId: string | null; actor: string; status: string; reason: string | null; consentRef: string | null; meta: DisclosureMeta }) {
  await db.query(
    `INSERT INTO borrower_identity_access_logs (lender_id, borrower_id, loan_id, marketplace_listing_id, authenticated_actor, access_type, access_status,
        rejection_reason, purpose, consent_reference, ip_address, user_agent)
     VALUES ((SELECT participant_id FROM lender_profiles WHERE participant_id = $1::bigint), (SELECT participant_id FROM borrower_profiles WHERE participant_id = $2::bigint),
             NULL, $3, $4, 'COMMITTED_LENDER_DISCLOSURE', $5, $6, 'BORROWER_IDENTITY_DISCLOSURE', $7, $8, $9);`,
    [p.lenderId, p.borrowerId, p.listingId, p.actor.slice(0, 100), p.status, p.reason, p.consentRef, p.meta.ipAddress.slice(0, 45), p.meta.userAgent]
  );
}

/** Returns null when the listing is a legacy (loans-based) listing; callers use the legacy path then. */
export async function loadListingForDisclosure(listingId: string, db?: any) {
  const c = db || (await PostgresConnectionManager.getClient());
  return (await c.query(
    `SELECT id, borrower_id, loan_id, anonymized_borrower_code, target_principal_paise, interest_rate_bps, indicative_interest_rate_bps,
            tenure_months, internal_score, credit_score, risk_category, risk_grade, score_label, underwriting_assessment_id
       FROM marketplace_listings WHERE id = $1;`, [listingId])).rows[0] || null;
}

export async function discloseBorrowerToLender(p: { listingId: string; lenderParticipantId: string; meta: DisclosureMeta }, db?: any): Promise<BorrowerDisclosure> {
  const c = db || (await PostgresConnectionManager.getClient());
  const listing = await loadListingForDisclosure(p.listingId, c);
  if (!listing || !listing.borrower_id) throw new Error(`LISTING_NOT_FOUND: ${p.listingId}`);
  const borrowerId = String(listing.borrower_id);

  // 1. Entitlement: a committed (or closed) commitment by this lender on this listing, or a
  //    participation in the loan agreement formed from it.
  const entitled = (await c.query(
    `SELECT 1 FROM lender_commitments lc
      WHERE lc.marketplace_listing_id = $1 AND lc.lender_id = $2
        AND (lc.status IN ('COMMITTED', 'CLOSED')
             OR EXISTS (SELECT 1 FROM p2p_loan_agreement_lender_participations lp WHERE lp.commitment_id = lc.id))
      LIMIT 1;`, [p.listingId, p.lenderParticipantId])).rows[0];
  if (!entitled) {
    await log(c, { lenderId: p.lenderParticipantId, borrowerId, listingId: p.listingId, actor: p.meta.authenticatedActor, status: 'REJECTED_NO_COMMITMENT',
      reason: 'Access Denied (RBI Paragraph 40(1)(i)): lender holds no commitment on this listing.', consentRef: null, meta: p.meta });
    throw new Error('Access Denied (RBI Paragraph 40(1)(i)): borrower identity is disclosed only to lenders who have committed to this listing.');
  }

  // 2. Borrower's latest consent decision for this purpose must be GRANTED.
  const consent = (await c.query(
    `SELECT id, status FROM customer_consent_records WHERE participant_id = $1 AND purpose_code = 'BORROWER_IDENTITY_DISCLOSURE'
      ORDER BY created_at DESC, id DESC LIMIT 1;`, [borrowerId])).rows[0];
  if (!consent || consent.status !== 'GRANTED') {
    await log(c, { lenderId: p.lenderParticipantId, borrowerId, listingId: p.listingId, actor: p.meta.authenticatedActor, status: 'REJECTED_NO_CONSENT',
      reason: `Access Denied (DPDP / Privacy): ${consent ? `consent is ${consent.status}` : 'no consent record'}`, consentRef: null, meta: p.meta });
    throw new Error('BORROWER_CONSENT_NOT_GRANTED: the borrower has not (or no longer) consented to identity disclosure; the platform cannot release it.');
  }

  // 3. Minimum disclosure from the real KYC/profile records.
  const prof = (await c.query(`SELECT first_name, middle_name, last_name FROM customer_profiles WHERE participant_id = $1;`, [borrowerId])).rows[0];
  const ident = prof ? null : (await c.query(`SELECT full_legal_name FROM identity_records WHERE participant_id = $1 ORDER BY id DESC LIMIT 1;`, [borrowerId])).rows[0];
  const pan = (await c.query(
    `SELECT input_identifier_masked FROM verification_cases WHERE participant_id = $1 AND verification_type = 'PAN' AND status = 'VERIFIED'
      ORDER BY updated_at DESC LIMIT 1;`, [borrowerId])).rows[0];
  const addr = (await c.query(
    `SELECT city, state FROM customer_addresses WHERE participant_id = $1 ORDER BY (address_type = 'CURRENT') DESC, id DESC LIMIT 1;`, [borrowerId])).rows[0];
  const fullName = prof ? [prof.first_name, prof.middle_name, prof.last_name].filter(Boolean).join(' ') : ident?.full_legal_name || null;
  if (!fullName) throw new Error('BORROWER_IDENTITY_UNAVAILABLE: no verified borrower name on record.');
  const panMasked = pan?.input_identifier_masked && /\*|X/.test(pan.input_identifier_masked) ? String(pan.input_identifier_masked) : null;

  const consentRef = `CONSENT_${consent.id}`;
  await log(c, { lenderId: p.lenderParticipantId, borrowerId, listingId: p.listingId, actor: p.meta.authenticatedActor, status: 'GRANTED', reason: null, consentRef, meta: p.meta });

  return {
    listingId: String(listing.id),
    anonymizedCode: listing.anonymized_borrower_code,
    borrower: { fullName, panMasked, city: addr?.city || null, state: addr?.state || null },
    loan: {
      requestedAmountPaise: String(listing.target_principal_paise),
      interestRateBps: listing.interest_rate_bps ?? listing.indicative_interest_rate_bps ?? null,
      tenureMonths: listing.tenure_months ?? null,
    },
    // F65-28: only a linked underwriting assessment counts; legacy default values are not disclosed.
    creditAssessment: listing.underwriting_assessment_id
      ? { score: listing.internal_score ?? null, riskCategory: listing.risk_category || listing.risk_grade || null, label: listing.score_label || null }
      : { score: null, riskCategory: null, label: null },
    consentReference: consentRef,
    disclosedAt: new Date().toISOString(),
  };
}
