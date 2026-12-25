// Phase 98: sanctions names spelled differently, searching complaints, match totals hidden from operations, and review
// tasks with a person and a date. Through the real routes where there is one. Synthetic data only.
import { PostgresConnectionManager } from '../../src/db/client';
import { call, createParticipantUser, disableUatData, issueSession, newTag, UatRecorder } from '../../scripts/uat/uat-kit';
import { loadSyntheticSanctionsLists } from '../../scripts/uat/synthetic-sanctions';
import { nameShape, sameNameSpelledDifferently } from '../../src/lib/compliance/name-variants';
import { AmlComplianceEngine } from '../../src/lib/compliance/screening';
import { istBusinessDate } from '../../src/lib/servicing/date-utils';
import { notify } from '../../src/lib/notifications/lifecycle';
import { GET as metricsGet } from '../../src/app/api/v1/admin/compliance/metrics/route';
import { GET as complaintsGet } from '../../src/app/api/v1/admin/grievances/route';
import { GET as exportGet } from '../../src/app/api/v1/admin/exports/[kind]/route';
import { GET as tasksGet } from '../../src/app/api/v1/admin/tasks/route';
import { PATCH as taskPatch } from '../../src/app/api/v1/admin/tasks/[id]/route';

const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export interface SuiteResult { passed: number; failed: number; errors: string[] }

export async function runPhase98NamesAndTasksTests(): Promise<SuiteResult> {
  console.log('\n Phase 98: name spellings, complaint search, match totals, task dates\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`98B ${name}: ${JSON.stringify(detail ?? '').slice(0, 600)}`); console.log(`  ✗ ${name}`); }
  };
  const db: any = await PostgresConnectionManager.getClient();
  const rec = new UatRecorder(newTag('p98'));
  const staff = async (role: string, n = 0) => {
    const id = Number((await db.query(`INSERT INTO auth_users (email, password_hash, password_salt, role, status, email_verified) VALUES ($1, 'uat-disabled', 'uat', $2, 'ACTIVE', TRUE) RETURNING id;`, [rec.email(`${role.toLowerCase()}${n}`), role])).rows[0].id);
    rec.staff.push(String(id));
    return { id, token: await issueSession(db, id, String(id), role) };
  };
  const same = (a: string, b: string) => { const [x, y] = [nameShape(a), nameShape(b)]; return Boolean(x && y && sameNameSpelledDifferently(x, y) && sameNameSpelledDifferently(y, x)); };
  let taskId: string | null = null;
  try {
    const yes = [['Mohammad Anis Shaikh', 'Mohammed Anees Sheikh'], ['Md Anis Shaikh', 'Muhammad Anis Shaikh'], ['Anis Shaikh', 'Mohammad Anis Shaikh'], ['Hafiz Abdul Rauf', 'Abdul Raouf'], ['Abdul Rahman Makki', 'Abdur Rehman Makki'],
      ['Zakir Hussain', 'Jakir Husain'], ['Yusuf Azhar', 'Yousaf Azhar'], ['Ibrahim Memon', 'Memon Ebrahim'], ['Syed Salahuddin', 'Sayeed Salahudin'], ['Abdul Rauf Asghar', 'Abdulrauf Asghar'], ['Farooq Ahmed', 'Faruk Ahmad'],
      ['Zaki-ur-Rehman Lakhvi', 'Zakiur Rahman Lakhvi'], ['Zakiur Rehman Lakhvi', 'Zaki ur Rahman Lakhvi'], ['Hafiz Muhammad Saeed', 'Hafeez Mohammad Saeed'], ['Dawood Testov', 'Daud Testov']];
    const no = [['Sudha Kumar', 'Saeed Kumar'], ['Mohammad Khan', 'Khan'], ['Mohammad Khan', 'Imran Khan'], ['Asha Verma', 'Usha Verma'], ['Rajesh Sharma', 'Rakesh Sharma'], ['Amit Shah', 'Amit Saha'], ['Suresh Kumar', 'Ramesh Kumar'],
      ['Ibrahim Memon', 'Ibrahim Menon'], ['Khan', 'Khaan'], ['Zakir Hussain', 'Shakir Hussain'], ['Manoj Kumar', 'Manish Kumar'], ['Asha Verma', 'Asha'], ['Ram Kumar', 'Rama Kumari'], ['Amit Rao', 'Amita Rao']];
    check('98N.1 common spellings of the same name are recognised, both ways round', yes.every(([a, b]) => same(a, b)), yes.filter(([a, b]) => !same(a, b)));
    check('98N.2 different people with similar names are not', !no.some(([a, b]) => same(a, b)), no.filter(([a, b]) => same(a, b)));

    await loadSyntheticSanctionsLists(db);
    await db.query(`UPDATE aml_screening_sources SET last_refreshed_at = NOW(), refresh_status = 'ACTIVE' WHERE source_code IN ('UNSC_1267', 'UNSC_1988', 'UNSC_1718', 'MHA_UAPA');`);
    const who = await createParticipantUser(db, rec, 'BORROWER', 'who');
    const screen = (n: string) => AmlComplianceEngine.screenSanctions(Number(who.participantId), n, db);
    const before = await screen('Muhammed Zorawar Quilfeather');
    const add = (ref: string, type: string, name: string, aliases: string[]) => db.query(`INSERT INTO aml_sanctions_entries (source_code, list_type, reference_number, entity_type, primary_name, aliases, normalized_names, list_version) VALUES ('UNSC_OTHER', 'Test', $1, $2, $3, $4::jsonb, $5::text[], 'TEST');`, [`${rec.tag}-${ref}`, type, name, JSON.stringify(aliases), [name.toUpperCase()]]);
    await add('A', 'INDIVIDUAL', 'Somebody Else', ['Mohammad Zoravar Quillfeather']);
    await add('B', 'ENTITY', 'Zoravar Quillfeather', []);
    const after = await screen('Muhammed Zorawar Quilfeather');
    const m = after.matchedDetails[0];
    check('98N.3 a different spelling of another listed name is a possible match, says so, and is never confirmed', before.outcomeStatus === 'CLEAR' && after.outcomeStatus === 'POTENTIAL_MATCH' && after.matchedDetails.length === 1 && m.referenceNumber === `${rec.tag}-A` && m.spelledDifferently === true && m.matchedAs === 'Mohammad Zoravar Quillfeather', [before.outcomeStatus, after]);
    await db.query(`UPDATE aml_sanctions_entries SET aliases = '[]' WHERE reference_number = $1;`, [`${rec.tag}-A`]);
    check('98N.4 a change to the list is used at once', (await screen('Muhammed Zorawar Quilfeather')).outcomeStatus === 'CLEAR');

    // ---- Match totals --------------------------------------------------------------------------------------
    const comp = await staff('COMPLIANCE'); const checker = await staff('OPERATIONS_CHECKER'); const maker = await staff('OPERATIONS_MAKER'); const gro = await staff('GRO');
    await db.query(`INSERT INTO compliance_cases (participant_id, case_type, priority, status) VALUES ($1, 'SANCTIONS_POTENTIAL_MATCH', 'HIGH', 'OPEN');`, [who.participantId]);
    const [mc, mo] = [await call(metricsGet, '/x', comp.token), await call(metricsGet, '/x', checker.token)];
    check('98M.1 operations get no count that shows a sanctions match exists; compliance do', mc.status === 200 && Number(mc.json.amlScreening.potential_matches) > 0 && mo.status === 200 && Object.keys(mo.json.amlScreening).join() === 'total_screenings' && Number(mo.json.complianceCases.total_cases) < Number(mc.json.complianceCases.total_cases), [mc.json, mo.json]);

    // ---- Complaint search ----------------------------------------------------------------------------------
    const other = await createParticipantUser(db, rec, 'LENDER', 'other');
    await db.query(`INSERT INTO identity_records (participant_id, pan_blind_index, pan_masked, pan_encrypted, aadhaar_masked, aadhaar_xml_hash, uidai_ref_token, full_legal_name, date_of_birth)
      VALUES ($1::bigint, $2, 'XXXXX****X', '\\x00', 'XXXX-XXXX-0000', 'synthetic', 'synthetic', 'Quillon Testwala', '1990-01-01');`, [other.participantId, `${rec.tag}-pan`]);
    const ticket = async (pid: string, n: string, subject: string) => db.query(`INSERT INTO grievance_tickets (ticket_number, participant_id, category, subject, description, status, priority, acknowledgment_due_at, resolution_due_at) VALUES ($1, $2, 'OTHER', $3, 'Synthetic complaint text', 'SUBMITTED', 'NORMAL', NOW() + INTERVAL '2 days', NOW() + INTERVAL '30 days');`, [`${rec.tag}-${n}`, pid, subject]);
    await ticket(who.participantId, 'T1', '100% of my EMI'); await ticket(other.participantId, 'T2', 'Statement missing');
    const find = async (q: string, extra = '') => { const r = await call(complaintsGet, `/api/v1/admin/grievances?search=${encodeURIComponent(q)}${extra}`, gro.token); return { status: r.status, error: r.json.error, n: (r.json.tickets || []).map((t: any) => t.ticket_number.slice(-2)).join(), total: r.json.pagination?.total }; };
    const found = { number: await find(`${rec.tag}-T1`), name: await find('quillon test'), subject: await find('100% of'), none: await find('100_ of'), both: await find('quillon', '&status=RESOLVED'), pan: await find('ABCDE1234F') };
    check('98C.1 complaints are found by number, customer name or subject; symbols are taken literally; filters still apply', found.number.n === 'T1' && found.name.n === 'T2' && found.subject.n === 'T1' && found.none.total === 0 && found.both.total === 0, found);
    check('98C.2 a PAN is refused, so it never sits in a page address', found.pan.status === 400 && /PAN/.test(found.pan.error), found.pan);
    const url = `/api/v1/admin/exports/grievances?search=quillon`;
    const file = await call(exportGet, url, gro.token, undefined, { kind: 'grievances' }).catch((e) => ({ status: 0, json: String(e), text: '' })) as any;
    check('98C.3 the export takes the same search', file.status === 200, file);

    // ---- Message wording -----------------------------------------------------------------------------------
    await notify('PAYIN_REQUESTED', [other.participantId], { entityKey: `payin:${rec.tag}`, reference: 'L-1', amountPaise: '1000000', dueDate: '2026-12-26' }, db);
    const told = (await db.query(`SELECT * FROM in_app_notifications WHERE recipient_id = $1 ORDER BY id DESC LIMIT 1;`, [other.participantId])).rows[0];
    check('98W.1 the pay-in message reads properly and shows a readable date', /Please pay \u20b910,000 into the escrow account by 26 Dec 2026\./.test(JSON.stringify(told)), told);

    // ---- Review tasks --------------------------------------------------------------------------------------
    await db.query(`INSERT INTO borrower_profiles (participant_id, employment_type, declared_monthly_income_paise, residential_status) VALUES ($1, 'SALARIED', 5000000, 'OWNED') ON CONFLICT (participant_id) DO NOTHING;`, [who.participantId]);
    const product = (await db.query(`SELECT id FROM loan_products ORDER BY id LIMIT 1;`)).rows[0].id;
    await db.query(`INSERT INTO underwriting_rule_sets (id, name, version, rules_config) VALUES ('P98-TEST', 'Synthetic', 1, '{}') ON CONFLICT (id) DO NOTHING;`);
    const app = (await db.query(`INSERT INTO loan_applications (borrower_id, product_id, requested_amount_paise, requested_tenure_months, loan_purpose, status) VALUES ($1, $2, 5000000, 12, 'MEDICAL', 'SUBMITTED') RETURNING id;`, [who.participantId, product])).rows[0].id;
    const ev = (await db.query(`INSERT INTO underwriting_evaluations (evaluation_uuid, application_id, borrower_id, rule_set_id, bureau_score_points, leverage_foir_points, cashflow_banking_points, employment_vintage_points, identity_fraud_points,
      total_credit_score, calculated_foir_bps, assigned_risk_grade, recommended_interest_rate_bps, decision, input_snapshot_json)
      VALUES (gen_random_uuid()::text, $1, $2, 'P98-TEST', 1, 1, 1, 1, 1, 610, 5000, 'GRADE_D', 2400, 'MANUAL_REVIEW', '{}') RETURNING id;`, [app, who.participantId])).rows[0].id;
    taskId = String((await db.query(`INSERT INTO manual_review_tasks (application_id, evaluation_id, trigger_reason, status) VALUES ($1, $2, 'Synthetic', 'PENDING') RETURNING id;`, [app, ev])).rows[0].id);
    const today = istBusinessDate(new Date());
    const set = (t: string, b: object) => call(taskPatch, '/x', t, b, { id: taskId! });
    const bad = [await set(maker.token, { assignTo: String(checker.id) }), await set(checker.token, { assignTo: String(maker.id) }), await set(checker.token, { dueOn: addDays(today, -1) }), await set(checker.token, { dueOn: '2027-02-30' }), await set(checker.token, { dueOn: addDays(today, 91) })];
    check('98T.1 only people who may decide can set it or be given it, and the date must be real, not past and within 90 days', bad.map((r) => r.status).join() === '403,400,400,400,400', bad.map((r) => [r.status, r.json]));
    const ok = await set(checker.token, { assignTo: String(checker.id), dueOn: addDays(today, 3) });
    const list = async (t: string, q: string) => (await call(tasksGet, `/api/v1/admin/tasks?${q}`, t)).json;
    const mine = await list(checker.token, 'work=MINE'); const t0 = mine.tasks?.find((x: any) => x.id === taskId);
    check('98T.2 the task shows the person and the exact date, and appears under "with me" for that person only', ok.status === 200 && t0?.dueOn === addDays(today, 3) && t0.assignedUserId === String(checker.id) && t0.overdue === false && mine.datesReady === true && mine.people.some((p: any) => p.id === String(checker.id)) && !mine.people.some((p: any) => p.id === String(maker.id)) && !(await list(maker.token, 'work=MINE')).tasks.some((x: any) => x.id === taskId), [ok.json, t0]);
    await db.query(`UPDATE manual_review_tasks SET due_on = $2 WHERE id = $1;`, [taskId, addDays(today, -2)]);
    const late = await list(maker.token, 'work=LATE');
    const keep = await set(checker.token, { assignTo: null, dueOn: addDays(today, -2) });
    const nobody = await list(maker.token, 'work=NOBODY');
    check('98T.3 past its date shows as late, and the person can change without touching the date', late.tasks.find((x: any) => x.id === taskId)?.overdue === true && keep.status === 200 && nobody.tasks.some((x: any) => x.id === taskId), [late.tasks?.length, keep.json]);
    const audit = (await db.query(`SELECT COUNT(*)::int AS n FROM audit_events WHERE action_type = 'REVIEW_TASK_ASSIGNED' AND target_entity_id = $1;`, [taskId])).rows[0].n;
    await db.query(`UPDATE manual_review_tasks SET resolved_at = NOW(), status = 'REJECTED' WHERE id = $1;`, [taskId]);
    const closed = await set(checker.token, { assignTo: null, dueOn: null });
    check('98T.4 each change is in the audit log, and a decided task can no longer be given to anyone', audit === 2 && closed.status === 409, [audit, closed.json]);
  } catch (e: any) {
    errors.push(`98B crashed: ${e?.stack || e}`);
  } finally {
    await db.query(`DELETE FROM aml_sanctions_entries WHERE reference_number LIKE $1;`, [`${rec.tag}-%`]);
    await disableUatData(db, rec).catch(() => undefined);
  }
  console.log(`\n Phase 98: ${passed} passed, ${errors.length} failed`);
  errors.forEach((e) => console.log('   ' + e));
  return { passed, failed: errors.length, errors };
}
