// Phase 97: the Home Ministry list (two people, daily confirmation), names that can't be compared, and the saved KYC
// risk level. Through the real route handlers and onboarding services. Every name here is made up.
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { PostgresConnectionManager } from '../../src/db/client';
import { call, createParticipantUser, disableUatData, individualPan, issueSession, newTag, UatRecorder } from '../../scripts/uat/uat-kit';
import { loadSyntheticSanctionsLists } from '../../scripts/uat/synthetic-sanctions';
import { decideList, listChecksum, parseNames } from '../../src/lib/compliance/home-ministry-list';
import { AmlComplianceEngine } from '../../src/lib/compliance/screening';
import { MakerCheckerEngine } from '../../src/lib/compliance/maker-checker';
import { assessAndSaveRisk, assessMissingRisk } from '../../src/lib/compliance/customer-risk';
import { refreshRows } from '../../src/lib/compliance/kyc-refresh';
import { inTx } from '../../src/lib/staff/tx';
import { GET as listGet, POST as listPost } from '../../src/app/api/v1/admin/home-ministry-list/route';
import { POST as onboardLender } from '../../src/app/api/v1/onboarding/lender/route';
import { GET as lenderGet } from '../../src/app/api/v1/admin/lenders/[id]/route';

export interface SuiteResult { passed: number; failed: number; errors: string[] }
const WHY = 'Compared every page with the website.';
const API = '/api/v1/admin/home-ministry-list';
const word = (n: number) => String.fromCharCode(65 + Math.floor(n / 26), 65 + (n % 26));

export async function runPhase97ListAndRiskTests(): Promise<SuiteResult> {
  console.log('\n Phase 97: Home Ministry list, names that cannot be compared, saved KYC risk\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`97 ${name}: ${JSON.stringify(detail ?? '', (_, v) => (typeof v === 'bigint' ? String(v) : v)).slice(0, 600)}`); console.log(`  ✗ ${name}`); }
  };
  const db: any = await PostgresConnectionManager.getClient();
  const rec = new UatRecorder(newTag('p97'));
  const saved = (await db.query(`SELECT * FROM aml_screening_sources WHERE source_code = 'MHA_UAPA';`)).rows[0];
  const savedEntries = (await db.query(`SELECT * FROM aml_sanctions_entries WHERE source_code = 'MHA_UAPA';`)).rows;
  const staff = async (role: string, n = 0) => {
    const id = Number((await db.query(`INSERT INTO auth_users (email, password_hash, password_salt, role, status, email_verified) VALUES ($1, 'uat-disabled', 'uat', $2, 'ACTIVE', TRUE) RETURNING id;`, [rec.email(`${role.toLowerCase()}${n}`), role])).rows[0].id);
    rec.staff.push(String(id));
    return { id, token: await issueSession(db, id, String(id), role) };
  };
  const source = async () => (await db.query(`SELECT * FROM aml_screening_sources WHERE source_code = 'MHA_UAPA';`)).rows[0];
  const entries = async () => (await db.query(`SELECT * FROM aml_sanctions_entries WHERE source_code = 'MHA_UAPA' ORDER BY primary_name;`)).rows;

  try {
    await loadSyntheticSanctionsLists(db);
    await db.query(`UPDATE aml_screening_sources SET last_refreshed_at = NOW(), refresh_status = 'ACTIVE' WHERE source_code LIKE 'UNSC_%';`);

    // Applied on the shared database: the migration tool refuses to run if any of these files has changed.
    const dir = path.resolve(__dirname, '../../src/db/migrations');
    const h = crypto.createHash('sha256');
    for (const f of fs.readdirSync(dir).filter((x) => /^\d{3}_.+\.sql$/.test(x) && x.slice(0, 3) <= '075').sort()) h.update(fs.readFileSync(path.join(dir, f)));
    check('97M.1 migrations 001 to 075 are exactly as they were applied', h.digest('hex') === '8db0e329338d0941e1ec8e48f415cfdc73b0ea6213714840c87dbe663ee43371');
    const note = (await db.query(`SELECT ombudsman_scheme_notes AS n FROM grievance_governance_config WHERE id = 1;`)).rows[0]?.n;
    check('97M.2 the ombudsman note names the 2026 scheme', /Scheme, 2026/.test(note || '') && !/2021/.test(note || ''), note);

    // ---- Reading what was pasted ---------------------------------------------------------------------------
    const p = parseNames('Title\nSort by\n1. Testov Quill @ Quillu @ Abu Quill.\nType/Size:\n1.4 MB\nVIEW\nTitle: Zeta Example (Sampleland) \n\n2\nPrevious page\n', 'INDIVIDUAL');
    check('97L.1 names and aliases are read, and copied buttons and file sizes are ignored', p.names.length === 2 && p.names[0].name === 'Testov Quill' && p.names[0].aliases.join() === 'Quillu,Abu Quill' && p.names[1].name === 'Zeta Example (Sampleland)' && p.names[1].aliases.join() === 'Zeta Example' && !p.unreadable.length, p);
    const q = parseNames('\u0915\u0941\u092e\u093e\u0930\nTestov S/o Quill\nTestov S/o Quill\nSample Front/Other Front', 'ENTITY');
    check('97L.2 names not in English letters and repeats are reported; "S/o" is not split', q.unreadable.length === 1 && q.repeated.length === 1 && q.names[0].name === 'Testov S/o Quill' && q.names[1].aliases.join() === 'Other Front', q);
    const [a, b] = [p.names, [...p.names].reverse()];
    check('97L.3 the same names in another order are the same list', listChecksum(a) === listChecksum(b) && listChecksum(a) !== listChecksum(a.slice(1)));

    // ---- Two people ----------------------------------------------------------------------------------------
    const maker = await staff('COMPLIANCE'); const checker = await staff('ADMIN'); const ops = await staff('OPERATIONS_CHECKER');
    const people = Array.from({ length: 41 }, (_, i) => `${i + 1}. Madeup Person ${word(i)} @ Othername ${word(i)}`);
    const groups = Array.from({ length: 31 }, (_, i) => `Madeup Group ${word(i)}`);
    const post = (t: string, body: object) => call(listPost, API, t, body);
    const send = (t: string, over: object = {}) => post(t, { action: 'SUBMIT', individuals: people.join('\n'), organisations: groups.join('\n'), individualsTotal: '41', organisationsTotal: '31', ...over });
    const before = await entries();
    const wrong = await send(maker.token, { individualsTotal: '42' });
    const few = await send(maker.token, { individuals: people.slice(0, 5).join('\n'), individualsTotal: '5' });
    const denied = [await send(ops.token), await call(listGet, API, ops.token)];
    check('97L.4 a total that differs, a short list and any other role are refused', wrong.status === 400 && /missed page/.test(wrong.json.error) && few.status === 400 && denied.every((r) => r.status === 403), [wrong.json, few.json, denied.map((r) => r.status)]);
    const sent = await send(maker.token);
    const id = sent.json?.result?.id;
    const seen = (await call(listGet, API, checker.token)).json;
    check('97L.5 sending changes nothing yet, and the approver sees every name', sent.status === 200 && seen.waiting?.names.length === 72 && seen.waiting.byMe === false && JSON.stringify(await entries()) === JSON.stringify(before), [sent.json, seen.waiting?.names.length]);
    const self = await post(maker.token, { action: 'APPROVE', id, checksum: seen.waiting.checksum, reason: WHY });
    const other = await post(checker.token, { action: 'APPROVE', id, checksum: 'x', reason: WHY });
    const second = await send(checker.token);
    const late = await inTx((tx) => decideList(tx, checker.id, { id, approve: true, checksum: seen.waiting.checksum, reason: WHY }, new Date(Date.now() + 25 * 3600_000))).then(() => 'loaded', (e) => String(e.message));
    check('97L.6 the sender can\'t approve, nor can a stale page or a day-old copy, and only one list waits at a time', self.status === 403 && other.status === 409 && second.status === 409 && /more than a day/.test(late) && JSON.stringify(await entries()) === JSON.stringify(before), [self.json, other.json, second.json, late]);
    const ok = await post(checker.token, { action: 'APPROVE', id, checksum: seen.waiting.checksum, reason: WHY });
    const loaded = await entries(); const src = await source();
    const copied = (await db.query(`SELECT submitted_at FROM home_ministry_list_loads WHERE id = $1;`, [id])).rows[0].submitted_at;
    check('97L.7 approval replaces the whole list and dates it when it was copied', ok.status === 200 && loaded.length === 72 && loaded.filter((e: any) => e.entity_type === 'INDIVIDUAL').length === 41 && !loaded.some((e: any) => /SYNTHETIC/.test(e.primary_name)) && new Date(src.last_refreshed_at).getTime() === new Date(copied).getTime() && src.refresh_status === 'ACTIVE', [ok.json, loaded.length, src]);
    const dbRule = await db.query(`UPDATE home_ministry_list_loads SET decided_by_user_id = submitted_by_user_id WHERE id = $1;`, [id]).then(() => false, () => true);
    check('97L.8 the database itself refuses one person doing both', dbRule);

    // ---- Used for checks -----------------------------------------------------------------------------------
    const who = await createParticipantUser(db, rec, 'LENDER', 'screened');
    const screen = (name: string) => AmlComplianceEngine.screenSanctions(Number(who.participantId), name, db);
    const [hit, clear] = [await screen('AB Othername'), await screen('Harmless Sample')];
    check('97L.9 an alias in any word order is a possible match on the Home Ministry list, others are clear', hit.outcomeStatus === 'POTENTIAL_MATCH' && hit.matchedDetails[0]?.listSource === 'MHA_UAPA' && /Home Ministry/.test(hit.matchedDetails[0].designation) && clear.outcomeStatus === 'CLEAR', [hit, clear]);

    await db.query(`UPDATE aml_screening_sources SET last_refreshed_at = NOW() - INTERVAL '25 hours' WHERE source_code = 'MHA_UAPA';`);
    const old = await screen('Harmless Sample');
    const confirm = (over: object = {}) => post(maker.token, { action: 'CONFIRM', compared: true, individualsTotal: '41', organisationsTotal: '31', ...over });
    const bad = [await confirm({ compared: false }), await confirm({ individualsTotal: '42' }), await confirm({ organisationsTotal: '' })];
    const stillOld = await screen('Harmless Sample');
    const good = await confirm();
    const fresh = await screen('Harmless Sample');
    check('97L.10 a list nobody looked at for a day clears nobody; confirming needs the tick and the same totals', old.outcomeStatus === 'SOURCE_STALE' && bad.every((r) => r.status === 400) && stillOld.outcomeStatus === 'SOURCE_STALE' && good.status === 200 && fresh.outcomeStatus === 'CLEAR', [old.outcomeStatus, bad.map((r) => r.json), good.json, fresh.outcomeStatus]);
    const same = await send(maker.token);
    const next = await send(maker.token, { individuals: [...people.slice(1), 'Madeup Person ZZ'].join('\n') });
    const diff = (await call(listGet, API, checker.token)).json.waiting;
    const refs = new Map(loaded.map((e: any) => [e.primary_name, e.reference_number]));
    const no = await post(checker.token, { action: 'REJECT', id: next.json.result.id, checksum: diff.checksum, reason: WHY });
    check('97L.11 the approver sees what was added and removed, and a rejected list loads nothing', same.status === 409 && diff.added.length === 1 && diff.removed.length === 1 && no.status === 200 && (await entries()).length === 72 && !(await entries()).some((e: any) => e.primary_name === 'Madeup Person ZZ'), [same.json, diff.added, diff.removed]);
    const again = await send(maker.token, { individuals: [...people.slice(1), 'Madeup Person ZZ'].join('\n') });
    const w2 = (await call(listGet, API, checker.token)).json.waiting;
    const notMine = await post(checker.token, { action: 'WITHDRAW', id: again.json.result.id });
    await post(checker.token, { action: 'APPROVE', id: again.json.result.id, checksum: w2.checksum, reason: WHY });
    check('97L.12 an entry keeps its reference when others change, so earlier reviews stay valid', notMine.status === 409 && (await entries()).filter((e: any) => refs.get(e.primary_name) === e.reference_number).length === 71);
    const audit = (await db.query(`SELECT action_type FROM audit_events WHERE actor_id = ANY($1::bigint[]) AND action_type LIKE 'HOME_MINISTRY_LIST_%';`, [[maker.id, checker.id]])).rows.map((r: any) => r.action_type);
    check('97L.13 every accepted step is in the audit log', ['SENT', 'APPROVED', 'REJECTED', 'CONFIRMED'].every((x) => audit.includes(`HOME_MINISTRY_LIST_${x}`)) && audit.length === 7, audit);

    // ---- Names that can't be compared ----------------------------------------------------------------------
    const names = { hindi: 'Asha \u0935\u0930\u094d\u092e\u093e', lookalike: '\u0410sha Verma' };
    const mixed = [await screen(names.hindi), await screen(names.lookalike)];
    check('97N.1 a name with Hindi or look-alike letters is never clear at sign-up', mixed.every((r) => r.matchStatus === 'POTENTIAL_MATCH' && r.outcomeStatus === 'REVIEW_REQUIRED' && r.matchedDetails.length === 0), mixed);
    check('97N.2 a hidden character does not break a match', (await screen('Other\u200bname A\u00adB')).matchedDetails[0]?.listSource === 'MHA_UAPA');

    // ---- Lender sign-up keeps the answers, and the level is worked out from them ------------------------------
    const signUp = async (label: string, over: object = {}) => {
      const x = await createParticipantUser(db, rec, 'LENDER', label);
      const r = await call(onboardLender, '/api/v1/onboarding/lender', x.token, {
        firstName: 'Uat', lastName: 'Lender', dateOfBirth: '1990-01-01', occupationType: 'BUSINESS', sourceOfFunds: 'BUSINESS_PROFITS', isPoliticallyExposed: false,
        pan: individualPan(), bankAccountNumber: '50100012345678', bankIfsc: 'HDFC0000123', plannedP2pExposurePaise: '50000000', declaredOutsideP2pExposurePaise: '0',
        aadhaarConsent: true, livePhotoCaptureRef: `LIVE-${rec.tag}-${label}`, consentsAccepted: true, ...over,
      });
      const app = (await db.query(`SELECT * FROM customer_onboarding_applications WHERE participant_id = $1 ORDER BY id DESC LIMIT 1;`, [x.participantId])).rows[0];
      const cases = (await db.query(`SELECT id, case_type, status FROM compliance_cases WHERE participant_id = $1;`, [x.participantId])).rows;
      return { ...x, r, app, cases };
    };
    const silent = await signUp('silent', { isPoliticallyExposed: undefined });
    check('97R.1 a lender must answer the public office question', silent.r.status === 400 && /public office/.test(silent.r.json.error) && !silent.app, silent.r.json);
    const plain = await signUp('plain');
    const prof = (await db.query(`SELECT * FROM customer_profiles WHERE participant_id = $1;`, [plain.participantId])).rows[0];
    check('97R.2 the lender\'s occupation and source of funds are kept, and the level is saved with its reasons', plain.r.status === 200 && prof?.occupation_type === 'BUSINESS' && prof.source_of_funds === 'BUSINESS_PROFITS' && prof.is_politically_exposed === false
      && plain.app.kyc_risk_category === 'LOW' && plain.app.kyc_risk_assessed_at && plain.app.kyc_risk_factors.some((f: string) => /business/i.test(f)) && plain.app.kyc_risk_rule_version === AmlComplianceEngine.RULE_VERSION, [plain.r.json, prof, plain.app]);
    const pep = await signUp('pep', { isPoliticallyExposed: true });
    check('97R.3 a lender in public office is high risk and waits for review, never straight through', pep.app.kyc_risk_category === 'HIGH' && pep.app.status === 'KYC_REVIEW_REQUIRED' && ['EDD_ONBOARDING', 'PEP_EVALUATION'].every((t) => pep.cases.some((c: any) => c.case_type === t)), [pep.app.status, pep.cases]);

    const level = async (pid: string) => (await db.query(`SELECT kyc_risk_category AS l, kyc_risk_factors AS f FROM customer_onboarding_applications WHERE participant_id = $1 ORDER BY id DESC LIMIT 1;`, [pid])).rows[0];
    const m = await MakerCheckerEngine.openOrReuseCase({ participantId: Number(plain.participantId), caseType: 'SANCTIONS_POTENTIAL_MATCH', priority: 'HIGH', reasons: ['SANCTIONS_POTENTIAL_MATCH'], source: 'TEST' }, db);
    await assessAndSaveRisk(db, plain.participantId);
    const during = await level(plain.participantId);
    const view = async (t: string) => (await call(lenderGet, `/x/${plain.participantId}`, t, undefined, { id: plain.participantId })).json.kycRisk;
    const [forComp, forOps] = [await view(maker.token), await view(ops.token)];
    await MakerCheckerEngine.submitMakerRecommendation(m.caseId, maker.id, 'APPROVE', WHY, db);
    await MakerCheckerEngine.executeCheckerDecision(m.caseId, checker.id, 'APPROVED', WHY, db);
    const after = await level(plain.participantId);
    check('97R.4 an open possible match raises the level; clearing it by two people lowers it again', during.l === 'MEDIUM' && after.l === 'LOW' && !after.f.some((x: string) => /SANCTIONS/.test(x)), [during, after]);
    check('97R.5 only administrators and compliance see the reasons', forComp.known && forComp.reasons.some((x: string) => /SANCTIONS/.test(x)) && forOps.known && forOps.reasons.length === 0, [forComp, forOps]);
    for (const c of pep.cases) {
      await MakerCheckerEngine.submitMakerRecommendation(c.id, maker.id, 'APPROVE', WHY, db);
      await MakerCheckerEngine.executeCheckerDecision(c.id, checker.id, 'APPROVED', WHY, db);
    }
    const accepted = (await db.query(`SELECT status, kyc_risk_category FROM customer_onboarding_applications WHERE participant_id = $1;`, [pep.participantId])).rows[0];
    check('97R.6 accepting a customer in public office keeps them high risk', accepted.status === 'KYC_VERIFIED' && accepted.kyc_risk_category === 'HIGH', accepted);

    await db.query(`UPDATE aml_screening_sources SET last_refreshed_at = NOW() - INTERVAL '25 hours' WHERE source_code = 'MHA_UAPA';`);
    const noList = await signUp('nolist');
    check('97R.7 lists that can\'t be used send the customer to review without raising their risk', noList.app.status === 'KYC_REVIEW_REQUIRED' && noList.cases.some((c: any) => c.case_type === 'SANCTIONS_POTENTIAL_MATCH') && noList.app.kyc_risk_category === 'LOW', [noList.app.status, noList.app.kyc_risk_category]);

    // ---- Customers from before -----------------------------------------------------------------------------
    await db.query(`UPDATE customer_onboarding_applications SET kyc_risk_assessed_at = NULL, kyc_risk_factors = NULL, kyc_risk_category = 'LOW' WHERE participant_id = $1;`, [pep.participantId]);
    const bare = await createParticipantUser(db, rec, 'LENDER', 'bare');
    await db.query(`UPDATE participants SET status = 'ACTIVE' WHERE id = $1;`, [bare.participantId]);
    await db.query(`INSERT INTO customer_onboarding_applications (participant_id, application_type, current_stage, status, completed_at) VALUES ($1, 'LENDER_INDIVIDUAL', 'VERIFIED', 'KYC_VERIFIED', NOW());`, [bare.participantId]);
    await assessMissingRisk(db, 5000);
    const bareRow = (await db.query(`SELECT kyc_risk_assessed_at FROM customer_onboarding_applications WHERE participant_id = $1;`, [bare.participantId])).rows[0];
    const due = (await refreshRows(db, { participantId: bare.participantId }))[0];
    check('97R.8 earlier customers are worked out from their answers; without answers they stay "not worked out" on the shortest period', (await level(pep.participantId)).l === 'HIGH' && bareRow.kyc_risk_assessed_at === null && due.riskKnown === false && due.risk === 'HIGH' && (await view(maker.token)).known, [bareRow, due]);
  } catch (e: any) {
    errors.push(`97 crashed: ${e?.stack || e}`);
  } finally {
    await db.query(`DELETE FROM aml_sanctions_entries WHERE source_code = 'MHA_UAPA';`);
    for (const e of savedEntries) await db.query(`INSERT INTO aml_sanctions_entries (source_code, list_type, reference_number, entity_type, primary_name, aliases, normalized_names, list_version) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::text[], $8);`, [e.source_code, e.list_type, e.reference_number, e.entity_type, e.primary_name, JSON.stringify(e.aliases), e.normalized_names, e.list_version]);
    if (saved) await db.query(`UPDATE aml_screening_sources SET last_refreshed_at = NOW(), refresh_status = $1, sha256_checksum = $2, version_tag = $3 WHERE source_code = 'MHA_UAPA';`, [saved.refresh_status, saved.sha256_checksum, saved.version_tag]);
    await disableUatData(db, rec).catch(() => undefined);
  }
  console.log(`\n Phase 97: ${passed} passed, ${errors.length} failed`);
  errors.forEach((e) => console.log('   ' + e));
  return { passed, failed: errors.length, errors };
}
