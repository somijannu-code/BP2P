// =============================================================================
// Borrower identity-disclosure consent (finding F65-27).
// RBI NBFC-P2P Directions 2025 Para 40(1)(i): a borrower's personal identity may be disclosed to
// lenders who commit to their loan only with the borrower's consent on record (purpose
// BORROWER_IDENTITY_DISCLOSURE, catalogue withdrawal behaviour ALLOW_SELF_SERVICE).
//  - The consent text and version live here, on the server; the browser never supplies them.
//    The record stores the version and a SHA-256 of the exact text shown.
//  - Granting needs an explicit acknowledgement of the current version (no pre-ticked consent).
//  - Withdrawal is self-service (DPDP): future disclosures stop; nothing already agreed is undone.
//  - A marketplace listing cannot be created or published without GRANTED consent (fail closed).
// Every grant and withdrawal is written to audit_events.
// =============================================================================

import crypto from 'crypto';
import { PostgresConnectionManager } from '@/db/client';
import { ConsentManagementService } from '@/lib/consent/manager';

export const DISCLOSURE_PURPOSE = 'BORROWER_IDENTITY_DISCLOSURE';
export const DISCLOSURE_CONSENT_VERSION = 'v1.0';
export const DISCLOSURE_CONSENT_TEXT =
  'I consent to Bankscart sharing my verified name, masked PAN, city and state, and the details of my loan request ' +
  '(amount, interest rate, tenure and the platform\'s credit assessment) with each lender who commits to fund my loan, ' +
  'as required by the RBI NBFC-P2P Directions, 2025 (Paragraph 40(1)(i)). My full PAN, Aadhaar, bank account number, ' +
  'phone number and email address will not be shared. I can withdraw this consent at any time; withdrawal stops future ' +
  'disclosures but does not undo loans already agreed, and while it is withdrawn my loan cannot be listed for lenders.';
export const DISCLOSURE_CONSENT_SHA256 = crypto.createHash('sha256').update(DISCLOSURE_CONSENT_TEXT).digest('hex');

export const DISCLOSURE_WITHDRAWAL_EXPLANATION =
  'Withdrawing stops Bankscart showing your identity to lenders from now on. It does not change loans already agreed, ' +
  'and lenders who were already shown your details keep that record. While consent is withdrawn, new loan listings ' +
  'cannot be created or published.';

export interface DisclosureConsentStatus {
  purposeCode: string;
  status: 'GRANTED' | 'WITHDRAWN' | 'EXPIRED' | 'NOT_GIVEN';
  consentVersion: string | null;
  grantedAt: string | null;
  withdrawnAt: string | null;
  currentVersion: string;
  currentText: string;
  textMatchesRecord: boolean;
  withdrawalExplanation: string;
}

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);

async function latest(db: any, participantId: string) {
  return (await db.query(
    `SELECT id, status, consent_version, consent_text_sha256, granted_at, withdrawn_at FROM customer_consent_records
      WHERE participant_id = $1 AND purpose_code = $2 ORDER BY created_at DESC, id DESC LIMIT 1;`,
    [participantId, DISCLOSURE_PURPOSE])).rows[0] || null;
}

async function audit(db: any, p: { actorUserId: number; action: string; participantId: string; recordId: string; ip: string; userAgent: string; details: Record<string, unknown> }) {
  await db.query(
    `INSERT INTO audit_events (actor_id, actor_role, action_type, target_entity_type, target_entity_id, ip_address, user_agent, details)
     VALUES ($1, 'BORROWER', $2, 'CUSTOMER_CONSENT', $3, $4, $5, $6::jsonb);`,
    [p.actorUserId, p.action, p.recordId, p.ip.slice(0, 45), p.userAgent.slice(0, 500), JSON.stringify({ participantId: p.participantId, purposeCode: DISCLOSURE_PURPOSE, ...p.details })]);
}

export class IdentityDisclosureConsentService {
  static async status(participantId: string): Promise<DisclosureConsentStatus> {
    const db = await PostgresConnectionManager.getClient();
    const r = await latest(db, participantId);
    return {
      purposeCode: DISCLOSURE_PURPOSE,
      status: r ? r.status : 'NOT_GIVEN',
      consentVersion: r?.consent_version ?? null,
      grantedAt: iso(r?.granted_at),
      withdrawnAt: iso(r?.withdrawn_at),
      currentVersion: DISCLOSURE_CONSENT_VERSION,
      currentText: DISCLOSURE_CONSENT_TEXT,
      textMatchesRecord: !!r && r.consent_text_sha256 === DISCLOSURE_CONSENT_SHA256,
      withdrawalExplanation: DISCLOSURE_WITHDRAWAL_EXPLANATION,
    };
  }

  /** Explicit, affirmative grant of the CURRENT version. Idempotent while already granted for this text. */
  static async grant(p: { participantId: string; actorUserId: number; acknowledgedVersion: unknown; accepted: unknown; ip: string; userAgent: string }) {
    if (p.accepted !== true) throw new Error('AFFIRMATIVE_ACTION_REQUIRED: tick the consent statement to give consent.');
    if (p.acknowledgedVersion !== DISCLOSURE_CONSENT_VERSION) {
      throw new Error(`CONSENT_TEXT_OUTDATED: the consent text has changed (current version ${DISCLOSURE_CONSENT_VERSION}); please review it again.`);
    }
    const db = await PostgresConnectionManager.getClient();
    const purpose = (await db.query(`SELECT version FROM consent_purposes WHERE purpose_code = $1 AND is_active = TRUE;`, [DISCLOSURE_PURPOSE])).rows[0];
    if (!purpose) throw new Error('CONSENT_PURPOSE_INACTIVE: identity-disclosure consent is not available.');
    if (purpose.version !== DISCLOSURE_CONSENT_VERSION) {
      throw new Error(`CONSENT_VERSION_MISMATCH: catalogue version ${purpose.version} differs from the server text version ${DISCLOSURE_CONSENT_VERSION}.`);
    }
    const run = async (c: any) => {
      const r = await latest(c, p.participantId);
      if (r && r.status === 'GRANTED' && r.consent_text_sha256 === DISCLOSURE_CONSENT_SHA256) return { isExisting: true, recordId: String(r.id) };
      const rec = await ConsentManagementService.grantConsent({
        participantId: Number(p.participantId), purposeCode: DISCLOSURE_PURPOSE, consentText: DISCLOSURE_CONSENT_TEXT,
        ipAddress: p.ip, userAgent: p.userAgent, channel: 'WEB_PORTAL', isAffirmativeOptIn: true,
      }, c);
      await audit(c, { actorUserId: p.actorUserId, action: 'CONSENT_GRANTED', participantId: p.participantId, recordId: String(rec.id), ip: p.ip, userAgent: p.userAgent,
        details: { version: DISCLOSURE_CONSENT_VERSION, textSha256: DISCLOSURE_CONSENT_SHA256 } });
      return { isExisting: false, recordId: String(rec.id) };
    };
    const out = db.withTransaction ? await db.withTransaction(run) : await run(db);
    return { ...out, status: await this.status(p.participantId) };
  }

  static async withdraw(p: { participantId: string; actorUserId: number; ip: string; userAgent: string }) {
    const db = await PostgresConnectionManager.getClient();
    const before = await latest(db, p.participantId);
    if (!before || before.status !== 'GRANTED') {
      return { isExisting: true, status: await this.status(p.participantId) };
    }
    const run = async (c: any) => {
      await ConsentManagementService.withdrawConsent(Number(p.participantId), DISCLOSURE_PURPOSE, c);
      await audit(c, { actorUserId: p.actorUserId, action: 'CONSENT_WITHDRAWN', participantId: p.participantId, recordId: String(before.id), ip: p.ip, userAgent: p.userAgent,
        details: { version: before.consent_version } });
    };
    if (db.withTransaction) await db.withTransaction(run); else await run(db);
    return { isExisting: false, status: await this.status(p.participantId) };
  }

  /** Server-side gate for listing creation / publication. Throws when consent is not GRANTED. */
  static async assertListingAllowedForLoanRequest(loanRequestId: string, db?: any) {
    const c = db || (await PostgresConnectionManager.getClient());
    const row = (await c.query(
      `SELECT COALESCE(r.borrower_id, au.participant_id) AS borrower_id FROM borrower_loan_requests r
         LEFT JOIN auth_users au ON au.id = r.auth_user_id WHERE r.id::text = $1;`, [String(loanRequestId)])).rows[0];
    if (!row) return; // the listing service reports a missing loan request itself
    await this.assertGrantedForBorrower(String(row.borrower_id ?? ''), c);
  }

  static async assertListingAllowedForListing(listingId: string, db?: any) {
    const c = db || (await PostgresConnectionManager.getClient());
    const row = (await c.query(`SELECT borrower_id FROM marketplace_listings WHERE id::text = $1;`, [String(listingId)])).rows[0];
    if (!row) return;
    await this.assertGrantedForBorrower(String(row.borrower_id ?? ''), c);
  }

  private static async assertGrantedForBorrower(borrowerId: string, c: any) {
    const r = borrowerId ? await latest(c, borrowerId) : null;
    if (!r || r.status !== 'GRANTED') {
      throw new Error('BORROWER_DISCLOSURE_CONSENT_REQUIRED: the borrower has not given (or has withdrawn) consent to identity disclosure to committed lenders (RBI NBFC-P2P Directions 2025 Para 40(1)(i)); the loan cannot be listed.');
    }
  }
}
