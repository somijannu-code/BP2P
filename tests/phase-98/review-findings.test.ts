// Phase 98: one check for each defect the independent review of Phase 97 proved. Through the real routes. Every name is made up.
import { PostgresConnectionManager } from '../../src/db/client';
import { call, createParticipantUser, disableUatData, individualPan, issueSession, newTag, UatRecorder } from '../../scripts/uat/uat-kit';
import { loadSyntheticSanctionsLists } from '../../scripts/uat/synthetic-sanctions';
import { parseNames } from '../../src/lib/compliance/home-ministry-list';
import { nameKeys, unreadableName } from '../../src/lib/compliance/un-sanctions-refresh';
import { AmlComplianceEngine } from '../../src/lib/compliance/screening';
import { MakerCheckerEngine } from '../../src/lib/compliance/maker-checker';
import { assessAndSaveRisk } from '../../src/lib/compliance/customer-risk';
import { refreshRows } from '../../src/lib/compliance/kyc-refresh';
import { finalizeKycDecision } from '../../src/lib/onboarding/kyc-finalization';
import { customerOnboardingResult } from '../../src/lib/onboarding/customer-result';
import { GET as listGet, POST as listPost } from '../../src/app/api/v1/admin/home-ministry-list/route';
import { GET as rescreenGet, POST as rescreenPost } from '../../src/app/api/v1/admin/rescreening/route';
import { POST as caseAction } from '../../src/app/api/v1/admin/compliance/cases/route';
import { POST as caseDecision } from '../../src/app/api/v1/admin/compliance/cases/[id]/decision/route';
import { GET as lenderGet } from '../../src/app/api/v1/admin/lenders/[id]/route';
import { GET as refreshGet } from '../../src/app/api/v1/admin/kyc-refresh/route';
import { POST as onboardLender } from '../../src/app/api/v1/onboarding/lender/route';
import { POST as onboardBorrower } from '../../src/app/api/v1/onboarding/borrower/route';

export interface SuiteResult { passed: number; failed: number; errors: string[] }
const WHY = 'Synthetic test reason, written in full.';
const word = (n: number) => String.fromCharCode(65 + Math.floor(n / 26), 65 + (n % 26));

export async function runPhase98ReviewTests(): Promise<SuiteResult> {
  console.log('\n Phase 98: findings of the independent review\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`98C ${name}: ${JSON.stringify(detail ?? '').slice(0, 700)}`); console.log(`  ✗ ${name}`); }
  };
  const db: any = await PostgresConnectionManager.getClient();
  const rec = new UatRecorder(newTag('p98r'));
  const mha = (await db.query(`SELECT * FROM aml_sanctions_entries WHERE source_code = 'MHA_UAPA';`)).rows;
  const src = (await db.query(`SELECT * FROM aml_screening_sources WHERE source_code = 'MHA_UAPA';`)).rows[0];
  const staff = async (role: string, n = 0) => {
    const id = Number((await db.query(`INSERT INTO auth_users (email, password_hash, password_salt, role, status, email_verified) VALUES ($1, 'uat-disabled', 'uat', $2, 'ACTIVE', TRUE) RETURNING id;`, [rec.email(`${role.toLowerCase()}${n}`), role])).rows[0].id);
    rec.staff.push(String(id));
    return { id, token: await issueSession(db, id, String(id), role) };
  };
  const fresh = () => db.query(`UPDATE aml_screening_sources SET last_refreshed_at = NOW(), refresh_status = 'ACTIVE' WHERE source_code IN ('UNSC_1267', 'UNSC_1988', 'UNSC_1718', 'MHA_UAPA');`);
  const customer = async (label: string, status = 'KYC_REVIEW_REQUIRED', profile = true) => {
    const a = await createParticipantUser(db, rec, 'LENDER', label);
    if (profile) await db.query(`INSERT INTO customer_profiles (participant_id, first_name, last_name, date_of_birth, occupation_type, source_of_funds) VALUES ($1, 'Asha', 'Synthetic', '1990-01-01', 'SALARIED', 'SALARY');`, [a.participantId]);
    await db.query(`INSERT INTO customer_onboarding_applications (participant_id, application_type, current_stage, status, completed_at) VALUES ($1, 'LENDER_INDIVIDUAL', 'COMPLIANCE_REVIEW', $2::text, CASE WHEN $2::text = 'KYC_VERIFIED' THEN NOW() END);`, [a.participantId, status]);
    return a;
  };
  const open = async (pid: string, caseType: string, reasons: string[]) => (await MakerCheckerEngine.openOrReuseCase({ participantId: Number(pid), caseType: caseType as any, priority: 'HIGH', reasons, source: 'TEST' }, db)).caseId;
  const state = async (pid: string) => (await db.query(`SELECT p.status, a.status AS app, a.kyc_risk_category AS risk FROM participants p JOIN customer_onboarding_applications a ON a.participant_id = p.id WHERE p.id = $1 ORDER BY a.id DESC LIMIT 1;`, [pid])).rows[0];
  const decide = (t: string, id: string, decision: string) => call(caseDecision, '/x', t, { decision, notes: WHY }, { id });
  const recommend = (t: string, caseId: string, recommendation: string) => call(caseAction, '/x', t, { action: 'RECOMMEND', caseId, recommendation, notes: WHY });

  try {
    await loadSyntheticSanctionsLists(db); await fresh();
    const c1 = await staff('COMPLIANCE'); const c2 = await staff('COMPLIANCE', 1); const ops = await staff('OPERATIONS_CHECKER'); const maker = await staff('OPERATIONS_MAKER');

    // 1, 12: what copying a web page really gives
    const names = (text: string, kind: 'INDIVIDUAL' | 'ENTITY' = 'INDIVIDUAL') => { const r = parseNames(text, kind); return { n: r.names.map((x) => x.name).join('|'), keys: r.names.flatMap((x) => [x.name, ...x.aliases].flatMap(nameKeys)), bad: r.unreadable.length, rep: r.repeated.length }; };
    const serials = ['1\tAarav Testwala', '1 Aarav Testwala', '1 - Aarav Testwala', '(1) Aarav Testwala', '1.) Aarav Testwala', 'a) Aarav Testwala', 'Title: Aarav Testwala Type/Size: 1.4 MB', 'Aarav Testwala 768.47 KB VIEW'].map((x) => names(x));
    check('98R.1 a serial number or page text next to a name never becomes part of it', serials.every((s) => s.n === 'Aarav Testwala' && s.bad === 0), serials);
    const rel = [names('Aarav Testwala S/o Vihaan Testwala'), names('Aarav Testwala R/o Sampletown'), names('Sample Front, all its manifestations', 'ENTITY'), names('Sample Front and its formations and front organisations', 'ENTITY')];
    check('98R.2 a name with "son of", an address or "all its manifestations" is also compared as just the name', rel[0].keys.includes('AARAV TESTWALA') && rel[1].keys.includes('AARAV TESTWALA') && rel[2].keys.includes('SAMPLE FRONT') && rel[3].keys.includes('SAMPLE FRONT'), rel);
    const twice = names('Aarav Testwala @ Quillu\nAarav Testwala alias Quillu'); const broken = names('Aar\ufffdav Testwala\nAar\u2800av Testwala\nAarav Testwala');
    check('98R.3 the same entry written two ways counts once, and damaged names are sent back', twice.n === 'Aarav Testwala' && twice.rep === 1 && broken.n === 'Aarav Testwala' && broken.bad === 2, [twice, broken]);

    // 5
    const odd = ['Mad\u2800eup Person', 'Mad\u0008eup Person', 'M\u{1F170}deup Person', 'Mad\ufffdup Person', 'Mus|tafa Khan', 'Ibrah1m Khan'];
    const who = await customer('odd');
    const screened = await Promise.all(odd.map((n) => AmlComplianceEngine.screenSanctions(Number(who.participantId), n, db)));
    check('98R.4 symbols, digits, control and damaged characters in a name go to a person', odd.every((n) => unreadableName(n)) && screened.every((r) => r.outcomeStatus === 'REVIEW_REQUIRED') && ["Jos\u00e9 D'Souza", 'R. K. Rao-Nair', 'Asha\u200b Verma', 'O\u2019Brien'].every((n) => !unreadableName(n)), screened.map((r) => r.outcomeStatus));

    // 3
    const people = Array.from({ length: 41 }, (_, i) => `${i + 1}\tMadeup Person ${word(i)}`); const groups = Array.from({ length: 31 }, (_, i) => `Madeup Group ${word(i)}`);
    const post = (t: string, b: object) => call(listPost, '/x', t, b);
    const send = (p: string[]) => post(c1.token, { action: 'SUBMIT', individuals: p.join('\n'), organisations: groups.join('\n'), individualsTotal: '41', organisationsTotal: '31' });
    const waiting = async (t: string) => (await call(listGet, '/x', t)).json.waiting;
    const first = await send(people);
    await post(c2.token, { action: 'APPROVE', id: first.json.result?.id, checksum: (await waiting(c2.token)).checksum, reason: WHY });
    const listed = await AmlComplianceEngine.screenSanctions(Number(who.participantId), 'Madeup Person AB', db);
    const second = await send([...people.slice(1), '41\tNewly Added Person']);
    const confirm = () => post(c1.token, { action: 'CONFIRM', compared: true, individualsTotal: '41', organisationsTotal: '31' });
    const while1 = await confirm();
    await post(c1.token, { action: 'WITHDRAW', id: second.json.result?.id });
    check('98R.5 a pasted table with serial numbers finds its people, and the old list can\'t be confirmed while a changed one waits', listed.outcomeStatus === 'POTENTIAL_MATCH' && while1.status === 409 && (await confirm()).status === 200, [listed.outcomeStatus, while1.json]);

    // 4
    const a = await customer('opposite'); const ca = await open(a.participantId, 'SANCTIONS_POTENTIAL_MATCH', ['SANCTIONS_POTENTIAL_MATCH']);
    const seen = async (t: string, id: string) => (await call(rescreenGet, '/x', t)).json.matches.find((m: any) => m.id === id);
    const act = async (t: string, id: string, b: object, key?: string) => { const m = await seen(t, id); return call(rescreenPost, '/x', t, { caseId: id, seenKey: key ?? m?.seenKey, seen: m?.recommendation && { outcome: m.recommendation.outcome, at: m.recommendation.at }, notes: WHY, ...b }); };
    const noKey = await act(c1.token, ca, { step: 'RECOMMEND', samePerson: true }, 'x');
    const same = await act(c1.token, ca, { step: 'RECOMMEND', samePerson: true });
    const around = [await decide(c2.token, ca, 'APPROVED'), await recommend(c2.token, ca, 'APPROVE')];
    check('98R.6 a possible match can only be decided on its own screen, against the matches the person read', noKey.status === 409 && same.status === 200 && around.every((r) => r.status === 409) && (await state(a.participantId)).app === 'KYC_REVIEW_REQUIRED', [noKey.json, same.json, around.map((r) => r.json)]);
    // 6, 7
    const edd = await open(a.participantId, 'EDD_ONBOARDING', ['EDD_REQUIRED']);
    const agreed = await act(c2.token, ca, { step: 'DECIDE', agree: true });
    const confirmed = await state(a.participantId);
    await recommend(maker.token, edd, 'APPROVE'); const later = await decide(ops.token, edd, 'APPROVED');
    const afterAll = await state(a.participantId);
    check('98R.7 someone two people confirmed as listed stays rejected and inactive when their other reviews are approved, and is high risk', agreed.status === 200 && confirmed.app === 'KYC_REJECTED' && confirmed.risk === 'HIGH' && later.status === 200 && afterAll.app === 'KYC_REJECTED' && afterAll.status === 'PENDING_VERIFICATION' && afterAll.risk === 'HIGH', [agreed.json, confirmed, afterAll]);

    const g = await customer('general'); const kyc = await open(g.participantId, 'KYC_REVIEW', ['NAME_MISMATCH']);
    await recommend(maker.token, kyc, 'REJECT');
    const alone = await decide(ops.token, kyc, 'APPROVED'); const again = await recommend(maker.token, kyc, 'APPROVE');
    await decide(ops.token, kyc, 'RETURNED_TO_MAKER'); await recommend(maker.token, kyc, 'APPROVE');
    const [d1, d2] = await Promise.all([decide(ops.token, kyc, 'APPROVED'), decide(c2.token, kyc, 'OVERRULED_REJECT')]);
    const end = await state(g.participantId); const reopen = await recommend(maker.token, kyc, 'APPROVE');
    check('98R.8 one person can\'t approve against the first opinion, two decisions at once leave one, and a decided case stays decided', alone.status === 409 && again.status === 409 && [d1.status, d2.status].filter((s) => s === 200).length === 1 && reopen.status === 409
      && ((d1.status === 200 && end.app === 'KYC_VERIFIED' && end.status === 'ACTIVE') || (d2.status === 200 && end.app === 'KYC_REJECTED' && end.status === 'PENDING_VERIFICATION')), [alone.json, again.json, d1.json, d2.json, end, reopen.json]);

    // 9
    const r = await customer('renamed'); const appId = Number((await db.query(`SELECT id FROM customer_onboarding_applications WHERE participant_id = $1;`, [r.participantId])).rows[0].id);
    const cr = await open(r.participantId, 'SANCTIONS_POTENTIAL_MATCH', ['SANCTIONS_POTENTIAL_MATCH']);
    await act(c1.token, cr, { step: 'RECOMMEND', samePerson: false });
    await finalizeKycDecision({ applicationId: appId, participantId: Number(r.participantId), identity: { decision: 'AUTO_VERIFIED', exceptionReasons: [] } as any, sanctions: { matchStatus: 'POTENTIAL_MATCH' }, pep: { matchStatus: 'NO_MATCH' } }, db);
    const back = (await db.query(`SELECT status, maker_recommendation FROM compliance_cases WHERE id = $1;`, [cr])).rows[0];
    check('98R.9 checking the customer again at sign-up withdraws an earlier "not the same person"', back.status === 'ASSIGNED' && back.maker_recommendation === null, back);

    // Second pass: a stale page after the name changed, enhanced checks that give a match away, and customers left stuck
    const n = await customer('newname'); const cn = await open(n.participantId, 'SANCTIONS_POTENTIAL_MATCH', ['SANCTIONS_POTENTIAL_MATCH']); const oldKey = (await seen(c1.token, cn)).seenKey;
    await db.query(`UPDATE customer_profiles SET last_name = 'Different' WHERE participant_id = $1;`, [n.participantId]);
    const staleName = await act(c1.token, cn, { step: 'RECOMMEND', samePerson: false }, oldKey);
    check('98R.14 an answer about one name is not accepted for another', staleName.status === 409, staleName.json);
    const finish = async (pid: string, sanctions: string, decision = 'AUTO_VERIFIED') => finalizeKycDecision({ applicationId: Number((await db.query(`SELECT id FROM customer_onboarding_applications WHERE participant_id = $1 ORDER BY id DESC LIMIT 1;`, [pid])).rows[0].id), participantId: Number(pid), identity: { decision, exceptionReasons: [] } as any, sanctions: { matchStatus: sanctions }, pep: { matchStatus: 'NO_MATCH' }, eddRequired: sanctions !== 'NO_MATCH' }, db);
    const cases = async (pid: string) => (await db.query(`SELECT case_type FROM compliance_cases WHERE participant_id = $1 AND status = 'OPEN' ORDER BY 1;`, [pid])).rows.map((x: any) => x.case_type).join();
    const mining = await customer('mining', 'KYC_IN_PROGRESS'); await db.query(`UPDATE customer_profiles SET occupation_type = 'MINING' WHERE participant_id = $1;`, [mining.participantId]);
    await finish(mining.participantId, 'POTENTIAL_MATCH');
    check('98R.15 a possible match opens no enhanced review that other staff could read it from', (await cases(mining.participantId)) === 'SANCTIONS_POTENTIAL_MATCH', await cases(mining.participantId));
    const cleanLater = await finish(mining.participantId, 'NO_MATCH');
    check('98R.16 a clean new check does not settle an open match', cleanLater.status === 'KYC_REVIEW_REQUIRED' && (await state(mining.participantId)).app === 'KYC_REVIEW_REQUIRED', cleanLater);
    const w = await customer('waiting', 'KYC_VERIFIED');
    const first1 = await finish(w.participantId, 'POTENTIAL_MATCH'); const second2 = await finish(w.participantId, 'POTENTIAL_MATCH');
    await db.query(`UPDATE compliance_cases SET status = 'CLOSED' WHERE participant_id = $1;`, [w.participantId]);
    const third = await finish(w.participantId, 'NO_MATCH');
    check('98R.17 submitting again during an enhanced review works, and staff always have something to act on', first1.status === 'EDD_PENDING' && second2.status === 'EDD_PENDING' && third.status === 'EDD_PENDING' && (await cases(w.participantId)) === 'EDD_ONBOARDING', [first1, second2, third, await cases(w.participantId)]);
    check('98R.18 the customer sees an enhanced review as an ordinary one', !/EDD/.test(JSON.stringify(customerOnboardingResult({ status: 'EDD_PENDING', identityVerification: { reviewReasons: ['EDD_REQUIRED'] } }, 1))));

    // 10
    const v = await customer('verified', 'KYC_VERIFIED'); await db.query(`UPDATE participants SET status = 'ACTIVE' WHERE id = $1;`, [v.participantId]);
    await assessAndSaveRisk(db, v.participantId);
    const view = async (t: string) => (await call(lenderGet, '/x', t, undefined, { id: v.participantId })).json.kycRisk;
    const due = async (t: string) => { const x = (await call(refreshGet, `/api/v1/admin/kyc-refresh?q=${v.participantId}`, t)).json; return JSON.stringify((x.rows || x.customers || []).find((y: any) => y.participantId === v.participantId)); };
    const [b1, b2, own1] = [await view(ops.token), await due(ops.token), (await refreshRows(db, { participantId: v.participantId, withoutMatches: true }))[0].dueDate];
    await open(v.participantId, 'SANCTIONS_POTENTIAL_MATCH', ['RESCREENING_POSSIBLE_MATCH']); await assessAndSaveRisk(db, v.participantId);
    const [a1, a2, full, own2] = [await view(ops.token), await due(ops.token), await view(c1.token), (await refreshRows(db, { participantId: v.participantId, withoutMatches: true }))[0].dueDate];
    check('98R.10 a possible match changes nothing that other staff or the customer can see, only what compliance sees', JSON.stringify(b1) === JSON.stringify(a1) && b1.level === 'LOW' && Boolean(b2) && b2 === a2 && own1 === own2 && full.level === 'MEDIUM', [b1, a1, b2, a2, full]);

    // 2, and a "yes" changed to "no"
    const body = (over: object) => ({ firstName: 'Uat', lastName: 'Person', dateOfBirth: '1990-01-01', gender: 'FEMALE', occupationType: 'SALARIED', sourceOfFunds: 'SALARY', annualIncomePaise: '120000000', isPoliticallyExposed: false,
      addressLine1: 'Synthetic 1', city: 'Pune', state: 'Maharashtra', pincode: '411001', pan: individualPan(), bankAccountNumber: '50100012345678', bankIfsc: 'HDFC0000123', plannedP2pExposurePaise: '50000000', declaredOutsideP2pExposurePaise: '0',
      aadhaarConsent: true, livePhotoCaptureRef: `LIVE-${rec.tag}`, consentsAccepted: true, ...over });
    await db.query(`UPDATE aml_screening_sources SET last_refreshed_at = NOW() - INTERVAL '3 days' WHERE source_code = 'MHA_UAPA';`);
    const L = await createParticipantUser(db, rec, 'LENDER', 'tip-l'); const B = await createParticipantUser(db, rec, 'BORROWER', 'tip-b');
    const out = [await call(onboardLender, '/x', L.token, body({ isPoliticallyExposed: true })), await call(onboardBorrower, '/x', B.token, body({ isPoliticallyExposed: true }))];
    const leaked = out.map((x) => JSON.stringify(x.json).match(/sanction|UAPA|watchlist|PEP_|EDD_|screening|risk(Score|Category|Assess)|complianceCaseId|contributingFactors/gi));
    check('98R.11 the customer\'s own answer never says that a sanctions or public-office check was involved', out.every((x) => x.status === 200 && x.json.result.status === 'KYC_REVIEW_REQUIRED' && x.json.result.identityVerification.reviewReasons.includes('COMPLIANCE_CHECK')) && leaked.every((x) => !x), [leaked, out.map((x) => x.json)]);
    await call(onboardLender, '/x', L.token, body({ isPoliticallyExposed: false }));
    check('98R.12 "yes" to public office can\'t be quietly changed to "no"', (await db.query(`SELECT is_politically_exposed AS y FROM customer_profiles WHERE participant_id = $1;`, [L.participantId])).rows[0].y === true && (await state(L.participantId)).risk === 'HIGH');
    // 11
    await fresh();
    const Z = await customer('blocked', 'KYC_IN_PROGRESS'); await db.query(`UPDATE participants SET status = 'BLOCKED' WHERE id = $1;`, [Z.participantId]);
    const zApp = Number((await db.query(`SELECT id FROM customer_onboarding_applications WHERE participant_id = $1;`, [Z.participantId])).rows[0].id);
    await finalizeKycDecision({ applicationId: zApp, participantId: Number(Z.participantId), identity: { decision: 'AUTO_VERIFIED', exceptionReasons: [] } as any, sanctions: { matchStatus: 'NO_MATCH' }, pep: { matchStatus: 'NO_MATCH' } }, db);
    check('98R.13 finishing identity checks does not unblock a blocked account', (await state(Z.participantId)).status === 'BLOCKED', await state(Z.participantId));
  } catch (e: any) {
    errors.push(`98C crashed: ${e?.stack || e}`);
  } finally {
    await db.query(`DELETE FROM aml_sanctions_entries WHERE source_code = 'MHA_UAPA';`);
    for (const e of mha) await db.query(`INSERT INTO aml_sanctions_entries (source_code, list_type, reference_number, entity_type, primary_name, aliases, normalized_names, list_version) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::text[], $8);`, [e.source_code, e.list_type, e.reference_number, e.entity_type, e.primary_name, JSON.stringify(e.aliases), e.normalized_names, e.list_version]);
    if (src) await db.query(`UPDATE aml_screening_sources SET sha256_checksum = $1, version_tag = $2 WHERE source_code = 'MHA_UAPA';`, [src.sha256_checksum, src.version_tag]);
    await fresh().catch(() => undefined);
    await disableUatData(db, rec).catch(() => undefined);
  }
  console.log(`\n Phase 98 review: ${passed} passed, ${errors.length} failed`);
  errors.forEach((e) => console.log('   ' + e));
  return { passed, failed: errors.length, errors };
}
