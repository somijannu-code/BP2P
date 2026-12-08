// =============================================================================
// Phase 65 server-side fixes from the 65T–65V wave report (workstream O)
//   F65-33 general/verification consent routes: CSRF, server-recorded text, catalogue purpose, own participant, audit
//   F65-34 deterministic "latest consent" lookups (created_at DESC, …, id DESC)
//   F65-35 withdrawing BORROWER_IDENTITY_DISCLOSURE pauses only unfunded listings, same transaction, audited
//   F65-36 read-time credit-assessment provenance for both publish routes (no fabrication)
//   F65-37 drafts linked to the financial profile on save; P2P declaration preserved unless the figure changes
// Sandbox only, synthetic data only.
// =============================================================================

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { NextRequest } from 'next/server';
import { PostgresConnectionManager } from '../../src/db/client';
import { UatRecorder, newTag, call, createParticipantUser } from '../../scripts/uat/uat-kit';
import { POST as consentsPost } from '../../src/app/api/v1/onboarding/consents/route';
import { POST as verificationConsentPost } from '../../src/app/api/v1/onboarding/verification/consent/route';
import { POST as profilePost } from '../../src/app/api/v1/underwriting/profile/route';
import { canonicalConsentText } from '../../src/lib/consent/consent-texts';
import { ConsentManagementService } from '../../src/lib/consent/manager';
import { MarketplaceService, assessmentView } from '../../src/lib/marketplace/service';
import { UnderwritingService } from '../../src/lib/underwriting/service';

export interface SuiteResult { passed: number; failed: number; errors: string[] }

const ROOT = path.resolve(__dirname, '../..');
const sha = (t: string) => crypto.createHash('sha256').update(t).digest('hex');
const DISCLOSURE = 'BORROWER_IDENTITY_DISCLOSURE';

function cookieReq(url: string, token: string, body: unknown): NextRequest {
  return new NextRequest(`http://localhost:3000${url}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: `bankscart_session=${token}`, origin: 'http://localhost:3000' },
    body: JSON.stringify(body),
  });
}

async function insertListing(db: any, a: { authUserId: number; participantId: string }, code: string): Promise<string> {
  await db.query(`INSERT INTO borrower_profiles (participant_id, employment_type, verified_monthly_income_paise, residential_status, bureau_score, calculated_foir_bps)
                  VALUES ($1, 'SALARIED', 7500000, 'RENTED', 760, 2400) ON CONFLICT DO NOTHING;`, [a.participantId]);
  return String((await db.query(
    `INSERT INTO marketplace_listings (listing_uuid, auth_user_id, borrower_id, anonymized_borrower_code, risk_grade, credit_score, target_principal_paise, funded_principal_paise,
       remaining_principal_paise, tenure_months, interest_rate_bps, apr_bps, min_investment_slice_paise, max_investment_slice_paise, status, published_at, expires_at)
     VALUES (gen_random_uuid(), $1, $2, $3, 'GRADE_B', 700, 1000000, 0, 1000000, 12, 1500, 1700, 50000, 1000000, 'ACTIVE', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP + INTERVAL '30 days') RETURNING id;`,
    [a.authUserId, a.participantId, code])).rows[0].id);
}

export async function runPhase65ServerFixesTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 65 server fixes (F65-33 … F65-37)');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`65O ${name}: ${JSON.stringify(detail ?? '', (_k, v) => (typeof v === 'bigint' ? v.toString() : v)).slice(0, 300)}`); console.log(`  ✗ ${name}`); }
  };
  const guard = async (name: string, fn: () => Promise<void>) => {
    try { await fn(); } catch (e: any) { check(`${name} (threw)`, false, String(e?.stack || e).slice(0, 300)); }
  };

  const db: any = await PostgresConnectionManager.getClient();
  const rec = new UatRecorder(newTag('f65o'));
  const listingsToRetire: string[] = [];
  const commitmentsToCancel: string[] = [];

  // ---------------------------------------------------------------- F65-33
  await guard('F65-33', async () => {
    const b = await createParticipantUser(db, rec, 'BORROWER', 'o33a');
    const other = await createParticipantUser(db, rec, 'BORROWER', 'o33b');
    const canonical = await canonicalConsentText(db, DISCLOSURE);
    const evil = 'I agree to anything the client says — attacker-chosen text.';

    const g = await call(consentsPost, '/api/v1/onboarding/consents', b.token, { purposeCode: DISCLOSURE, action: 'GRANT', affirmative: true, consentText: evil });
    const row = (await db.query(`SELECT id, consent_text_sha256, consent_version FROM customer_consent_records WHERE participant_id = $1 AND purpose_code = $2 ORDER BY created_at DESC, id DESC LIMIT 1;`, [b.participantId, DISCLOSURE])).rows[0];
    check('33.1 client consent text is ignored; the stored hash is the server catalogue text',
      g.status === 200 && !!row && row.consent_text_sha256 === sha(canonical.text) && row.consent_text_sha256 !== sha(evil) && row.consent_version === canonical.version,
      { status: g.status, err: g.json?.error });
    const aud = (await db.query(`SELECT details FROM audit_events WHERE action_type = 'CONSENT_GRANTED' AND target_entity_type = 'CUSTOMER_CONSENT' AND target_entity_id = $1;`, [String(row?.id)])).rows[0];
    const det = typeof aud?.details === 'string' ? JSON.parse(aud.details) : aud?.details;
    check('33.2 grant is audited (purpose, version, clientTextIgnored)', !!det && det.purposeCode === DISCLOSURE && det.clientTextIgnored === true && det.consentVersion === canonical.version, det);

    const noFlag = await call(consentsPost, '/api/v1/onboarding/consents', b.token, { purposeCode: DISCLOSURE, action: 'GRANT' });
    const falseFlag = await call(consentsPost, '/api/v1/onboarding/consents', b.token, { purposeCode: DISCLOSURE, affirmative: 'true' });
    check('33.3 grant without an explicit boolean affirmative is refused (400)',
      noFlag.status === 400 && noFlag.json?.code === 'AFFIRMATIVE_ACTION_REQUIRED' && falseFlag.status === 400, { a: noFlag.status, b: falseFlag.status });

    const unknown = await call(consentsPost, '/api/v1/onboarding/consents', b.token, { purposeCode: 'NOT_A_REAL_PURPOSE', affirmative: true });
    const malformed = await call(consentsPost, '/api/v1/onboarding/consents', b.token, { purposeCode: "x'; DROP TABLE t;--", affirmative: true });
    const missing = await call(consentsPost, '/api/v1/onboarding/consents', b.token, { affirmative: true });
    check('33.4 unknown, malformed or missing purpose is refused (400 UNKNOWN_CONSENT_PURPOSE)',
      [unknown, malformed, missing].every((r) => r.status === 400 && r.json?.code === 'UNKNOWN_CONSENT_PURPOSE'), [unknown.status, malformed.status, missing.status]);

    const before = Number((await db.query(`SELECT COUNT(*)::int AS n FROM customer_consent_records WHERE participant_id = $1;`, [other.participantId])).rows[0].n);
    const noCsrf = await consentsPost(cookieReq('/api/v1/onboarding/consents', other.token, { purposeCode: DISCLOSURE, affirmative: true }));
    const noCsrfJson: any = await noCsrf.json().catch(() => ({}));
    const after = Number((await db.query(`SELECT COUNT(*)::int AS n FROM customer_consent_records WHERE participant_id = $1;`, [other.participantId])).rows[0].n);
    check('33.5 cookie-authenticated grant without CSRF is refused (403) and records nothing',
      noCsrf.status === 403 && noCsrfJson.code === 'CSRF_VALIDATION_FAILED' && after === before, { status: noCsrf.status, code: noCsrfJson.code, before, after });
    const noCsrfWd = await consentsPost(cookieReq('/api/v1/onboarding/consents', b.token, { purposeCode: DISCLOSURE, action: 'WITHDRAW' }));
    check('33.6 cookie-authenticated withdrawal without CSRF is refused (403)', noCsrfWd.status === 403, { status: noCsrfWd.status });

    const bola = await call(consentsPost, '/api/v1/onboarding/consents', b.token, { participantId: Number(other.participantId), purposeCode: DISCLOSURE, affirmative: true });
    check('33.7 a participant cannot grant consent for someone else (403)', bola.status === 403, { status: bola.status });

    const v = await call(verificationConsentPost, '/api/v1/onboarding/verification/consent', b.token, { purposeCode: 'PAN_VERIFICATION', affirmative: true, consentText: evil });
    const vCanon = await canonicalConsentText(db, 'PAN_VERIFICATION');
    const vRow = (await db.query(`SELECT consent_text_sha256 FROM customer_consent_records WHERE participant_id = $1 AND purpose_code = 'PAN_VERIFICATION' ORDER BY created_at DESC, id DESC LIMIT 1;`, [b.participantId])).rows[0];
    const vUnknown = await call(verificationConsentPost, '/api/v1/onboarding/verification/consent', b.token, { purposeCode: 'NOT_A_REAL_PURPOSE', affirmative: true });
    const vNoCsrf = await verificationConsentPost(cookieReq('/api/v1/onboarding/verification/consent', other.token, { purposeCode: 'PAN_VERIFICATION', affirmative: true }));
    check('33.8 verification consent route: server text, unknown purpose refused, CSRF required',
      v.status === 200 && vRow?.consent_text_sha256 === sha(vCanon.text) && vUnknown.status === 400 && vNoCsrf.status === 403,
      { v: v.status, unknown: vUnknown.status, csrf: vNoCsrf.status });

    const ui = fs.readFileSync(path.join(ROOT, 'src/app/lender/settings/page.tsx'), 'utf8') + fs.readFileSync(path.join(ROOT, 'src/components/onboarding/VerificationDashboard.tsx'), 'utf8');
    check('33.9 onboarding UI callers send no consent text and send an affirmative flag with CSRF headers',
      !/consentText/.test(ui) && /affirmative/.test(ui) && /getLenderCsrfHeaders\(\)/.test(ui) && /getCsrfHeader\(\)/.test(ui));
  });

  // ---------------------------------------------------------------- F65-34
  await guard('F65-34', async () => {
    const p = await createParticipantUser(db, rec, 'BORROWER', 'o34');
    const ts = '2026-01-01T00:00:00.000Z';
    const ids: string[] = [];
    for (const st of ['GRANTED', 'WITHDRAWN', 'GRANTED', 'WITHDRAWN']) {
      ids.push(String((await db.query(
        `INSERT INTO customer_consent_records (participant_id, purpose_code, consent_version, consent_text_sha256, status, granted_at, withdrawn_at, ip_address, user_agent, channel, created_at)
         VALUES ($1, $2, 'v1.0', $3, $4, $5, $6, '127.0.0.1', 'f65o', 'WEB_PORTAL', $5) RETURNING id;`,
        [p.participantId, DISCLOSURE, sha('x'), st, ts, st === 'WITHDRAWN' ? ts : null])).rows[0].id));
    }
    const expected = (await db.query(`SELECT status FROM customer_consent_records WHERE id::text = ANY($1::text[]) ORDER BY id DESC LIMIT 1;`, [ids])).rows[0].status === 'GRANTED';
    const results: boolean[] = [];
    for (let i = 0; i < 5; i++) results.push(await ConsentManagementService.isConsentActive(Number(p.participantId), DISCLOSURE, db));
    check('34.1 identical created_at: latest-consent lookup is deterministic (id DESC tiebreak)', results.every((r) => r === expected), { expected, results });

    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const f = path.join(dir, e.name);
        if (e.isDirectory()) walk(f);
        else if (/\.tsx?$/.test(e.name)) {
          const src = fs.readFileSync(f, 'utf8');
          const re = /FROM\s+customer_consent_records[\s\S]{0,400}?ORDER BY\s+([^;`]*?)(LIMIT|;|`)/g;
          let m: RegExpExecArray | null;
          while ((m = re.exec(src))) if (/created_at\s+DESC/i.test(m[1]) && !/\bid\s+DESC/i.test(m[1])) offenders.push(`${path.relative(ROOT, f)}: ORDER BY ${m[1].trim()}`);
        }
      }
    };
    walk(path.join(ROOT, 'src'));
    check('34.2 no customer_consent_records "latest" query orders by created_at without an id tiebreak', offenders.length === 0, offenders);
  });

  // ---------------------------------------------------------------- F65-35
  await guard('F65-35', async () => {
    const b = await createParticipantUser(db, rec, 'BORROWER', 'o35');
    const bystander = await createParticipantUser(db, rec, 'BORROWER', 'o35x');
    const lender = await createParticipantUser(db, rec, 'LENDER', 'o35l');
    const unfunded = await insertListing(db, b, `O35U${rec.tag.slice(-6).toUpperCase()}`);
    const committed = await insertListing(db, b, `O35C${rec.tag.slice(-6).toUpperCase()}`);
    const othersListing = await insertListing(db, bystander, `O35X${rec.tag.slice(-6).toUpperCase()}`);
    listingsToRetire.push(unfunded, committed, othersListing);
    commitmentsToCancel.push(String((await db.query(
      `INSERT INTO lender_commitments (lender_id, auth_user_id, marketplace_listing_id, commitment_amount_paise, status) VALUES ($1, $2, $3, 50000, 'COMMITTED') RETURNING id;`,
      [lender.participantId, lender.authUserId, committed])).rows[0].id));

    const g = await call(consentsPost, '/api/v1/onboarding/consents', b.token, { purposeCode: DISCLOSURE, affirmative: true });
    const w = await call(consentsPost, '/api/v1/onboarding/consents', b.token, { purposeCode: DISCLOSURE, action: 'WITHDRAW' });
    const st = async (id: string) => (await db.query(`SELECT status FROM marketplace_listings WHERE id = $1;`, [id])).rows[0].status;
    const [su, sc, so] = [await st(unfunded), await st(committed), await st(othersListing)];
    check('35.1 withdrawal pauses the unfunded listing, keeps the one with a COMMITTED commitment, leaves other borrowers alone',
      g.status === 200 && w.status === 200 && su === 'PAUSED' && sc === 'ACTIVE' && so === 'ACTIVE', { g: g.status, w: w.status, su, sc, so, err: w.json?.error });
    check('35.2 the borrower is told plainly which listings stayed and why',
      (w.json?.listingsPaused || []).includes(unfunded) && (w.json?.listingsRetained || []).includes(committed) && /committed lenders/.test(String(w.json?.listingNotice || '')),
      { paused: w.json?.listingsPaused, retained: w.json?.listingsRetained, notice: w.json?.listingNotice });
    const hist = (await db.query(`SELECT previous_status, new_status, actor_type, reason FROM listing_state_history WHERE listing_id = $1 ORDER BY id DESC LIMIT 1;`, [unfunded])).rows[0];
    const aud = (await db.query(`SELECT COUNT(*)::int AS n FROM audit_events WHERE action_type = 'LISTINGS_PAUSED_ON_DISCLOSURE_WITHDRAWAL' AND target_entity_id = $1;`, [b.participantId])).rows[0].n;
    const histCommitted = (await db.query(`SELECT COUNT(*)::int AS n FROM listing_state_history WHERE listing_id = $1;`, [committed])).rows[0].n;
    check('35.3 pause is recorded with reason in listing history and audited; retained listing untouched',
      hist?.new_status === 'PAUSED' && hist?.previous_status === 'ACTIVE' && hist?.actor_type === 'BORROWER' && /withdrawn/i.test(hist?.reason || '') && aud >= 1 && histCommitted === 0,
      { hist, aud, histCommitted });
    const again = await call(consentsPost, '/api/v1/onboarding/consents', b.token, { purposeCode: DISCLOSURE, action: 'WITHDRAW' });
    check('35.4 repeated withdrawal is idempotent', again.status === 200 && again.json?.idempotent === true, { status: again.status });

    // Atomicity: a failure inside the same transaction rolls the pause back with the withdrawal.
    const b2 = await createParticipantUser(db, rec, 'BORROWER', 'o35t');
    const l2 = await insertListing(db, b2, `O35T${rec.tag.slice(-6).toUpperCase()}`);
    listingsToRetire.push(l2);
    await call(consentsPost, '/api/v1/onboarding/consents', b2.token, { purposeCode: DISCLOSURE, affirmative: true });
    let threw = false;
    try {
      await db.withTransaction(async (tx: any) => {
        await ConsentManagementService.withdrawConsent(Number(b2.participantId), DISCLOSURE, tx);
        throw new Error('SIMULATED_FAILURE_AFTER_WITHDRAWAL');
      });
    } catch { threw = true; }
    const stillActive = await ConsentManagementService.isConsentActive(Number(b2.participantId), DISCLOSURE, db);
    check('35.5 listing pause shares the withdrawal transaction (rolled back together)', threw && (await st(l2)) === 'ACTIVE' && stillActive === true, { threw, status: await st(l2), stillActive });
  });

  // ---------------------------------------------------------------- F65-36
  await guard('F65-36', async () => {
    const b = await createParticipantUser(db, rec, 'BORROWER', 'o36');
    await db.query(`INSERT INTO borrower_profiles (participant_id, employment_type, verified_monthly_income_paise, residential_status, bureau_score, calculated_foir_bps)
                    VALUES ($1, 'SALARIED', 7500000, 'RENTED', 760, 2400) ON CONFLICT DO NOTHING;`, [b.participantId]);
    await db.query(`INSERT INTO loan_products (id, name, min_amount_paise, max_amount_paise, min_tenure_months, max_tenure_months, min_interest_rate_bps, max_interest_rate_bps, platform_fee_bps)
                    VALUES ('P2P_PROD', 'Standard P2P', 1000000, 5000000, 1, 36, 1200, 2400, 200) ON CONFLICT (id) DO NOTHING;`);
    await db.query(`INSERT INTO underwriting_rule_sets (id, name, version, is_active, min_score, max_foir_bps, rules_config)
                    VALUES ('UW_DEFAULT_V1', 'Standard P2P Underwriting Rules', 1, true, 600, 5500, '{}') ON CONFLICT (id) DO NOTHING;`);
    const appId = String((await db.query(`INSERT INTO loan_applications (borrower_id, product_id, requested_amount_paise, requested_tenure_months, loan_purpose, status)
                                          VALUES ($1, 'P2P_PROD', 2000000, 12, 'F65-36 probe', 'APPROVED') RETURNING id;`, [b.participantId])).rows[0].id);
    const loanId = String((await db.query(`INSERT INTO loans (application_id, borrower_id, principal_amount_paise, funded_amount_paise, tenure_months, interest_rate_bps, apr_bps, monthly_emi_paise, status)
                                           VALUES ($1, $2, 2000000, 0, 12, 1650, 1850, 182000, 'APPROVED_FOR_LISTING') RETURNING id;`, [appId, b.participantId])).rows[0].id);
    const evalId = String((await db.query(`INSERT INTO underwriting_evaluations (evaluation_uuid, application_id, borrower_id, rule_set_id, bureau_score_points, leverage_foir_points,
        cashflow_banking_points, employment_vintage_points, identity_fraud_points, total_credit_score, calculated_foir_bps, assigned_risk_grade, recommended_interest_rate_bps, decision, input_snapshot_json, evaluated_at)
      VALUES ($1, $2, $3, 'UW_DEFAULT_V1', 250, 200, 150, 110, 90, 800, 2400, 'GRADE_A', 1650, 'APPROVED', '{}', CURRENT_TIMESTAMP - INTERVAL '1 minute') RETURNING id;`,
      [crypto.randomUUID(), appId, b.participantId])).rows[0].id);
    const listing: any = await MarketplaceService.publishListing(BigInt(loanId), 'ops_f65o', undefined, db);
    const listingId = String(listing.id ?? listing.listingId ?? (await db.query(`SELECT id FROM marketplace_listings WHERE loan_id = $1;`, [loanId])).rows[0].id);
    listingsToRetire.push(listingId);

    const det = await MarketplaceService.getOpportunityDetails(listingId, null, 'OPERATIONS', db);
    const o = det?.opportunity || det;
    check('36.1 older-route listing resolves its real underwriting evaluation (score, grade, id, date)',
      !!o && o.internalScore === 800 && o.riskGrade === 'GRADE_A' && o.assessmentId === evalId && o.assessmentSource === 'UNDERWRITING_EVALUATION' && !!o.assessedAt && o.riskCategory === null && o.borrowerIncomeBracket === null,
      o && { s: o.internalScore, g: o.riskGrade, id: o.assessmentId, src: o.assessmentSource, at: o.assessedAt, c: o.riskCategory, inc: o.borrowerIncomeBracket });

    const code = `BL-${1000 + Number(b.participantId)}`;
    const disc = await MarketplaceService.getOpportunityDiscovery({ search: code, limit: 50 } as any, db);
    const mine = disc.listings.find((x) => String(x.id) === listingId);
    const graded = await MarketplaceService.getOpportunityDiscovery({ search: code, riskGrade: 'GRADE_A', limit: 50 } as any, db);
    const wrongGrade = await MarketplaceService.getOpportunityDiscovery({ search: code, riskGrade: 'GRADE_D', limit: 50 } as any, db);
    check('36.2 discovery shows the evaluation for the older route and the grade filter matches it (and only it)',
      !!mine && mine.internalScore === 800 && mine.assessmentSource === 'UNDERWRITING_EVALUATION'
        && graded.listings.some((x) => String(x.id) === listingId) && !wrongGrade.listings.some((x) => String(x.id) === listingId),
      { found: !!mine, s: mine?.internalScore, graded: graded.listings.length, wrong: wrongGrade.listings.length });

    // No evaluation on the application → nothing is invented.
    await db.query(`UPDATE marketplace_listings SET application_id = NULL WHERE id = $1;`, [listingId]);
    const det2 = await MarketplaceService.getOpportunityDetails(listingId, null, 'OPERATIONS', db);
    const o2 = det2?.opportunity || det2;
    check('36.3 an older-route listing with no linked evaluation stays "not assessed" (stored columns not trusted)',
      !!o2 && o2.internalScore === null && o2.riskGrade === null && o2.assessmentId === null, o2 && { s: o2.internalScore, g: o2.riskGrade });
    await db.query(`UPDATE marketplace_listings SET application_id = $2 WHERE id = $1;`, [listingId, appId]);

    const newRoute = assessmentView({ underwriting_assessment_id: 'ua-1', internal_score: 701, risk_grade: 'GRADE_B', risk_category: 'MODERATE_RISK', borrower_income_bracket: 'X' }, '2026-12-01T00:00:00.000Z',
      { id: '999', grade: 'GRADE_D', score: 100, evaluatedAt: null });
    check('36.4 new-route listing keeps its own linked assessment (an evaluation never overrides it)',
      newRoute.internalScore === 701 && newRoute.assessmentId === 'ua-1' && newRoute.assessmentSource === 'UNDERWRITING_ASSESSMENT', newRoute);
  });

  // ---------------------------------------------------------------- F65-37
  await guard('F65-37', async () => {
    const b = await createParticipantUser(db, rec, 'BORROWER', 'o37');
    const other = await createParticipantUser(db, rec, 'BORROWER', 'o37x');
    const mkReq = async (a: { authUserId: number }, status: string, suffix: string) => String((await db.query(
      `INSERT INTO borrower_loan_requests (reference_number, auth_user_id, borrower_id, requested_amount_paise, requested_tenure_months, loan_purpose, status, borrower_consent_accepted)
       VALUES ($1, $2, NULL, 1000000, 12, 'F65-37 probe', $3, TRUE) RETURNING id;`, [`BLR-${rec.tag.toUpperCase()}-${suffix}`, a.authUserId, status])).rows[0].id);
    const draft = await mkReq(b, 'DRAFT', 'D');
    const submitted = await mkReq(b, 'SUBMITTED', 'S');
    const othersDraft = await mkReq(other, 'DRAFT', 'X');

    const body = { employmentType: 'SALARIED', employmentDurationMonths: 24, netMonthlyIncomePaise: '6000000', grossMonthlyIncomePaise: '7000000' };
    const s1 = await call(profilePost, '/api/v1/underwriting/profile', b.token, body);
    const prof = (await db.query(`SELECT id FROM borrower_financial_profiles WHERE auth_user_id = $1;`, [b.authUserId])).rows[0];
    const fp = async (id: string) => (await db.query(`SELECT financial_profile_id FROM borrower_loan_requests WHERE id = $1;`, [id])).rows[0].financial_profile_id;
    check('37.1 saving the profile links own DRAFT requests only (not submitted ones, not other borrowers\')',
      s1.status === 200 && !!prof && String(await fp(draft)) === String(prof.id) && (await fp(submitted)) === null && (await fp(othersDraft)) === null,
      { status: s1.status, err: s1.json?.error, draft: await fp(draft), submitted: await fp(submitted), others: await fp(othersDraft) });

    await db.query(`UPDATE borrower_financial_profiles SET declared_other_p2p_outstanding_paise = 12345, p2p_borrowing_declaration_status = 'CERTIFIED_BY_BORROWER',
                      p2p_borrowing_declaration_text = 'f65o declaration', p2p_borrowing_declaration_date = CURRENT_TIMESTAMP WHERE auth_user_id = $1;`, [b.authUserId]);
    const s2 = await call(profilePost, '/api/v1/underwriting/profile', b.token, { ...body, netMonthlyIncomePaise: '6100000' });
    const dec = async () => (await db.query(`SELECT declared_other_p2p_outstanding_paise AS amt, p2p_borrowing_declaration_status AS st, p2p_borrowing_declaration_text AS tx FROM borrower_financial_profiles WHERE auth_user_id = $1;`, [b.authUserId])).rows[0];
    const d2 = await dec();
    check('37.2 re-saving the profile keeps the other-P2P declaration', s2.status === 200 && String(d2.amt) === '12345' && d2.st === 'CERTIFIED_BY_BORROWER' && d2.tx === 'f65o declaration', { status: s2.status, d2 });

    const base = { authUserId: b.authUserId, employmentType: 'SALARIED', employmentDurationMonths: 24, grossMonthlyIncomePaise: 7000000n, netMonthlyIncomePaise: 6100000n };
    await UnderwritingService.saveFinancialProfile({ ...base, declaredOtherP2pOutstandingPaise: 12345n }, db);
    const d3 = await dec();
    await UnderwritingService.saveFinancialProfile({ ...base, declaredOtherP2pOutstandingPaise: 99999n }, db);
    const d4 = await dec();
    check('37.3 same figure keeps the declaration; a changed figure requires re-declaration at submission',
      d3.st === 'CERTIFIED_BY_BORROWER' && String(d4.amt) === '99999' && d4.st === 'PENDING_DECLARATION', { d3, d4 });
  });

  // ---------------------------------------------------------------- cleanup (disable-only)
  try {
    if (commitmentsToCancel.length) await db.query(`UPDATE lender_commitments SET status = 'CANCELLED' WHERE id::text = ANY($1::text[]);`, [commitmentsToCancel]);
    if (listingsToRetire.length) await db.query(`UPDATE marketplace_listings SET status = 'EXPIRED' WHERE id::text = ANY($1::text[]);`, [listingsToRetire]);
  } catch (e: any) {
    console.log(`  (cleanup note: ${String(e?.message || e).slice(0, 120)})`);
  }

  console.log(`\n  Phase 65 server fixes: ${passed} passed, ${errors.length} failed`);
  return { passed, failed: errors.length, errors };
}
