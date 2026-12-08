// F65-27: borrower identity-disclosure consent — own-only API, server-side versioned text, audit,
// listing creation/publication gated on GRANTED consent, and the 65P disclosure working after grant.
import { runPhase60AgreementUat } from '../../scripts/uat/phase60-agreement-flow';
import { call, createParticipantUser } from '../../scripts/uat/uat-kit';
import { GET as getConsent, POST as grantConsent, DELETE as withdrawConsent } from '../../src/app/api/v1/borrower/consents/identity-disclosure/route';
import { POST as createListing } from '../../src/app/api/v1/marketplace/listings/route';
import { POST as reviewListing } from '../../src/app/api/v1/admin/marketplace/listings/[id]/review/route';
import { GET as disclose } from '../../src/app/api/v1/marketplace/listings/[id]/borrower-identity/route';
import { DISCLOSURE_CONSENT_SHA256, DISCLOSURE_CONSENT_VERSION } from '../../src/lib/consent/identity-disclosure-consent';

export interface SuiteResult { passed: number; failed: number; errors: string[] }

export async function runPhase65DisclosureConsentTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' F65-27: Borrower identity-disclosure consent');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`F65-27 ${name}: ${JSON.stringify(detail ?? '').slice(0, 300)}`); console.log(`  ✗ ${name}`); }
  };

  const r = await runPhase60AgreementUat({
    label: 'f6527-consent', tagPrefix: 'f6527',
    onReady: async (ctx) => {
      const { db, rec, borrower, lenders, maker, checker, commitmentIds } = ctx;
      const P = '/api/v1/borrower/consents/identity-disclosure';
      const listing = (await db.query(
        `SELECT ml.id, ml.loan_request_id FROM lender_commitments lc JOIN marketplace_listings ml ON ml.id = lc.marketplace_listing_id WHERE lc.id = $1;`, [commitmentIds[0]])).rows[0];
      const listingId = String(listing.id);
      const tryCreate = () => call(createListing, '/api/v1/marketplace/listings', maker.token, { loanRequestId: String(listing.loan_request_id) });
      const tryPublish = () => call(reviewListing, `/api/v1/admin/marketplace/listings/${listingId}/review`, checker.token, { action: 'DECIDE', decision: 'PUBLISH', notes: 'consent gate test' }, { id: listingId });
      const discloseTo = (token: string) => call(disclose, `/api/v1/marketplace/listings/${listingId}/borrower-identity`, token, undefined, { id: listingId });

      // ---- Access: own only -------------------------------------------------------------------------
      const anon = await call(getConsent, P, null);
      const lender = await call(getConsent, P, lenders[0].token);
      const staff = await call(getConsent, P, maker.token);
      const mine = await call(getConsent, P, borrower.token);
      check('K.1 signed out 401; lender and staff 403; borrower sees own status NOT_GIVEN with server text and version',
        anon.status === 401 && lender.status === 403 && staff.status === 403 && mine.status === 200 && mine.json?.consent?.status === 'NOT_GIVEN'
          && mine.json?.consent?.currentVersion === DISCLOSURE_CONSENT_VERSION && /Paragraph 40\(1\)\(i\)/.test(mine.json?.consent?.currentText || ''),
        { anon: anon.status, lender: lender.status, staff: staff.status, mine: mine.status, status: mine.json?.consent?.status });

      // ---- Fail closed while not given ------------------------------------------------------------------
      const c1 = await tryCreate();
      const p1 = await tryPublish();
      const d1 = await discloseTo(lenders[0].token);
      check('K.2 without consent: listing creation and publication refused (409), disclosure refused',
        c1.status === 409 && c1.json?.code === 'BORROWER_DISCLOSURE_CONSENT_REQUIRED' && p1.status === 409 && p1.json?.code === 'BORROWER_DISCLOSURE_CONSENT_REQUIRED'
          && d1.status === 403 && d1.json?.code === 'BORROWER_CONSENT_NOT_GRANTED',
        { create: [c1.status, c1.json?.code], publish: [p1.status, p1.json?.code], disclose: [d1.status, d1.json?.code] });

      // ---- Affirmative, versioned grant -----------------------------------------------------------------
      const unticked = await call(grantConsent, P, borrower.token, { accepted: false, acknowledgedVersion: DISCLOSURE_CONSENT_VERSION });
      const stale = await call(grantConsent, P, borrower.token, { accepted: true, acknowledgedVersion: 'v0.9' });
      const byLender = await call(grantConsent, P, lenders[0].token, { accepted: true, acknowledgedVersion: DISCLOSURE_CONSENT_VERSION });
      check('K.3 unticked 400, stale version 400, lender cannot grant (403)',
        unticked.status === 400 && unticked.json?.code === 'AFFIRMATIVE_ACTION_REQUIRED' && stale.status === 400 && stale.json?.code === 'CONSENT_TEXT_OUTDATED' && byLender.status === 403,
        { unticked: [unticked.status, unticked.json?.code], stale: [stale.status, stale.json?.code], lender: byLender.status });

      const outsider = await createParticipantUser(db, rec, 'BORROWER', 'OUTSIDER');
      await call(grantConsent, P, outsider.token, { accepted: true, acknowledgedVersion: DISCLOSURE_CONSENT_VERSION });
      const stillMine = await call(getConsent, P, borrower.token);
      check('K.4 another borrower granting their own consent does not affect this borrower', stillMine.json?.consent?.status === 'NOT_GIVEN', { status: stillMine.json?.consent?.status });

      const g = await call(grantConsent, P, borrower.token, { accepted: true, acknowledgedVersion: DISCLOSURE_CONSENT_VERSION, consentText: 'client-supplied text must be ignored' });
      const again = await call(grantConsent, P, borrower.token, { accepted: true, acknowledgedVersion: DISCLOSURE_CONSENT_VERSION });
      const row = (await db.query(`SELECT consent_version, consent_text_sha256, status FROM customer_consent_records
                                    WHERE participant_id = $1 AND purpose_code = 'BORROWER_IDENTITY_DISCLOSURE' ORDER BY created_at DESC, id DESC LIMIT 1;`, [borrower.participantId])).rows[0];
      check('K.5 grant 201 stores the server text hash and version (client text ignored); repeat is idempotent (200)',
        g.status === 201 && g.json?.consent?.status === 'GRANTED' && again.status === 200 && again.json?.isExisting === true
          && row?.status === 'GRANTED' && row?.consent_version === DISCLOSURE_CONSENT_VERSION && row?.consent_text_sha256 === DISCLOSURE_CONSENT_SHA256,
        { grant: g.status, again: again.status, row });

      // ---- Allowed after grant ----------------------------------------------------------------------
      const c2 = await tryCreate();
      const p2 = await tryPublish();
      const d2 = await discloseTo(lenders[0].token);
      check('K.6 with consent: the gate lets creation/publication through to the listing service; committed lender sees the disclosure',
        c2.json?.code !== 'BORROWER_DISCLOSURE_CONSENT_REQUIRED' && c2.status !== 409 && p2.json?.code !== 'BORROWER_DISCLOSURE_CONSENT_REQUIRED' && d2.status === 200 && !!d2.json?.disclosure?.borrower?.fullName,
        { create: [c2.status, c2.json?.code ?? c2.json?.error?.slice(0, 80)], publish: [p2.status, p2.json?.code ?? p2.json?.error?.slice(0, 80)], disclose: d2.status });

      // ---- Withdrawal --------------------------------------------------------------------------------
      const w = await call(withdrawConsent, P, borrower.token, {});
      const w2 = await call(withdrawConsent, P, borrower.token, {});
      const d3 = await discloseTo(lenders[0].token);
      const c3 = await tryCreate();
      check('K.7 withdrawal (honest explanation returned) stops disclosure and blocks listing again; repeat is idempotent',
        w.status === 200 && w.json?.consent?.status === 'WITHDRAWN' && /does not change loans already agreed/.test(w.json?.consent?.withdrawalExplanation || '')
          && w2.status === 200 && w2.json?.isExisting === true && d3.status === 403 && c3.status === 409,
        { withdraw: w.status, status: w.json?.consent?.status, repeat: w2.status, disclose: d3.status, create: c3.status });

      const audits = (await db.query(`SELECT action_type, actor_role, target_entity_type, details FROM audit_events
                                       WHERE target_entity_type = 'CUSTOMER_CONSENT' AND details->>'participantId' = $1 ORDER BY id;`, [String(borrower.participantId)])).rows;
      check('K.8 grant and withdrawal are audit-logged (one each; idempotent repeats add nothing)',
        audits.filter((a: any) => a.action_type === 'CONSENT_GRANTED').length === 1 && audits.filter((a: any) => a.action_type === 'CONSENT_WITHDRAWN').length === 1
          && audits.every((a: any) => a.actor_role === 'BORROWER'),
        { audits: audits.map((a: any) => a.action_type) });
    },
  });
  for (const s of r.steps) if (s.status === 'FAIL') errors.push(`F65-27 ${s.name}: ${JSON.stringify(s.detail).slice(0, 200)}`);
  passed += r.steps.filter((s) => s.status === 'PASS').length;
  console.log(`\n  F65-27 consent suite: ${passed} passed, ${errors.length} failed`);
  return { passed, failed: errors.length, errors };
}
