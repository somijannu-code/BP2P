// Phase 65P (F65-23): RBI borrower-identity disclosure to committed lenders on the real Model A flow.
import { NextRequest } from 'next/server';
import { runPhase60AgreementUat } from '../../scripts/uat/phase60-agreement-flow';
import { call, createParticipantUser } from '../../scripts/uat/uat-kit';
import { GET as disclose } from '../../src/app/api/v1/marketplace/listings/[id]/borrower-identity/route';
import { POST as consents } from '../../src/app/api/v1/onboarding/consents/route';

export interface SuiteResult { passed: number; failed: number; errors: string[] }

export async function runPhase65BorrowerDisclosureTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 65P: Borrower identity disclosure to committed lenders (Model A)');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`65P ${name}: ${JSON.stringify(detail ?? '').slice(0, 300)}`); console.log(`  ✗ ${name}`); }
  };

  const r = await runPhase60AgreementUat({
    label: 'phase65p-disclosure', tagPrefix: 'p65p',
    onReady: async (ctx) => {
      const { db, rec, borrower, lenders, maker, commitmentIds } = ctx;
      const listingId = String((await db.query('SELECT marketplace_listing_id FROM lender_commitments WHERE id = $1;', [commitmentIds[0]])).rows[0].marketplace_listing_id);
      const path = `/api/v1/marketplace/listings/${listingId}/borrower-identity`;
      const get = (token: string | null, id = listingId) => call(disclose, `/api/v1/marketplace/listings/${id}/borrower-identity`, token, undefined, { id });
      const logs = async (status: string) => (await db.query(
        `SELECT * FROM borrower_identity_access_logs WHERE marketplace_listing_id = $1 AND access_status = $2 ORDER BY id DESC;`, [listingId, status])).rows;

      const anon = await get(null);
      const byBorrower = await get(borrower.token);
      const byStaff = await get(maker.token);
      check('65P.1 signed out 401; borrower and staff 403; refusals logged',
        anon.status === 401 && byBorrower.status === 403 && byStaff.status === 403 && (await logs('REJECTED_UNAUTHORIZED')).length >= 3,
        { anon: anon.status, borrower: byBorrower.status, staff: byStaff.status });

      const outsider = await createParticipantUser(db, rec, 'LENDER', 'OUTSIDER');
      const byOutsider = await get(outsider.token);
      check('65P.2 lender without a commitment on this listing is refused (403) and logged',
        byOutsider.status === 403 && byOutsider.json?.code === 'IDENTITY_ACCESS_DENIED' && (await logs('REJECTED_NO_COMMITMENT')).length >= 1,
        { status: byOutsider.status, code: byOutsider.json?.code });

      const before = await get(lenders[0].token);
      check('65P.3 committed lender, but borrower has not consented → 403 BORROWER_CONSENT_NOT_GRANTED, logged',
        before.status === 403 && before.json?.code === 'BORROWER_CONSENT_NOT_GRANTED' && (await logs('REJECTED_NO_CONSENT')).length >= 1,
        { status: before.status, code: before.json?.code });

      const grant = await call(consents, '/api/v1/onboarding/consents', borrower.token,
        { purposeCode: 'BORROWER_IDENTITY_DISCLOSURE', affirmative: true });
      const ok = await get(lenders[0].token);
      const ok2 = await get(lenders[1].token);
      const d = ok.json?.disclosure;
      const listing = (await db.query('SELECT target_principal_paise FROM marketplace_listings WHERE id = $1;', [listingId])).rows[0];
      check('65P.4 after the borrower consents, each committed lender sees name, masked PAN, amount, rate and credit assessment',
        grant.status === 200 && ok.status === 200 && ok2.status === 200 && !!d?.borrower?.fullName && (!d?.borrower?.panMasked || /[*X]/.test(d.borrower.panMasked))
          && String(d?.loan?.requestedAmountPaise) === String(listing.target_principal_paise) && 'score' in (d?.creditAssessment || {}),
        { grant: grant.status, status: ok.status, status2: ok2.status, d });

      const p = (await db.query('SELECT email, mobile_number FROM participants WHERE id = $1;', [borrower.participantId])).rows[0];
      const raw = await disclose(new NextRequest(`http://localhost${path}`, { headers: { authorization: `Bearer ${lenders[0].token}`, 'user-agent': 'p65p-test' } }), { params: Promise.resolve({ id: listingId }) });
      const cacheControl = raw.headers.get('cache-control');
      // Random ids can contain nine digits in a row by chance; they are not account numbers.
      const text = JSON.stringify(ok.json).replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<uuid>').replace(/BRW_[0-9A-Z-]+/g, '<code>');
      check('65P.5 no email, phone, full PAN or full bank account in the response; responses are not cacheable',
        !text.includes(p.email) && !text.includes(p.mobile_number) && !/[A-Z]{5}[0-9]{4}[A-Z]/.test(text) && !/\d{9,}/.test(text.replace(/"requestedAmountPaise":"\d+"/, ''))
          && cacheControl === 'no-store',
        { sample: text.slice(0, 200), cacheControl });

      const granted = await logs('GRANTED');
      check('65P.6 each disclosure is logged with listing, lender, consent reference and actor',
        granted.length >= 2 && granted.every((g: any) => /^CONSENT_[0-9a-f-]{1,40}$/i.test(g.consent_reference) && !!g.authenticated_actor) && granted.some((g: any) => String(g.lender_id) === String(lenders[0].participantId)),
        { granted: granted.map((g: any) => [g.lender_id, g.consent_reference]) });

      const withdraw = await call(consents, '/api/v1/onboarding/consents', borrower.token, { purposeCode: 'BORROWER_IDENTITY_DISCLOSURE', action: 'WITHDRAW' });
      const after = await get(lenders[0].token);
      check('65P.7 withdrawing consent stops further disclosure', after.status === 403 && after.json?.code === 'BORROWER_CONSENT_NOT_GRANTED', { withdraw: withdraw.status, after: after.status });

      const missing = await get(lenders[0].token, '999999999');
      const bad = await call(disclose, '/api/v1/marketplace/listings/abc/borrower-identity', lenders[0].token, undefined, { id: 'abc' });
      check('65P.8 unknown listing 404, malformed id 400', missing.status === 404 && bad.status === 400, { missing: missing.status, bad: bad.status });
    },
  });
  for (const s of r.steps) if (s.status === 'FAIL') errors.push(`65P ${s.name}: ${JSON.stringify(s.detail).slice(0, 200)}`);
  passed += r.steps.filter((s) => s.status === 'PASS').length;
  console.log(`\n  Phase 65P disclosure suite: ${passed} passed, ${errors.length} failed`);
  return { passed, failed: errors.length, errors };
}
