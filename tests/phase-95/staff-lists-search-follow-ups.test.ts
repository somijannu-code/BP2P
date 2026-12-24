// Phase 95 — finding things in the staff console: one list engine, one export address, global search, the customer
// pages, and follow-up of overdue loans on the current loan book. Through the real route handlers; synthetic data only.
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { NextRequest } from 'next/server';
import { PostgresConnectionManager } from '../../src/db/client';
import { UatRecorder, call, createStaff, createParticipantUser, newTag, disableUatData, individualPan, type Actor } from '../../scripts/uat/uat-kit';
import { runPhase60AgreementUat } from '../../scripts/uat/phase60-agreement-flow';
import { fundAgreementViaApi } from '../../scripts/uat/funding-flow';
import { LISTS, type ListMeta } from '../../src/lib/admin/lists/meta';
import { csvRupees, toCsv } from '../../src/lib/admin/lists/csv';
import { ADMIN_ROLE_DEFINITIONS } from '../../src/lib/admin/admin-rbac';
import { canOpenAdminHref } from '../../src/lib/admin/page-access';
import { recordLinks } from '../../src/lib/admin/record-links';
import { SecurityCrypto } from '../../src/lib/security/crypto';
import { indiaClock, parseIndiaDateTime, withinContactHours } from '../../src/lib/servicing/follow-up-policy';
import { DashboardService } from '../../src/lib/servicing/dashboard-service';
import { istBusinessDate } from '../../src/lib/servicing/date-utils';
import { GET as exportsRoute } from '../../src/app/api/v1/admin/exports/[kind]/route';
import { GET as borrowers } from '../../src/app/api/v1/admin/borrowers/route';
import { GET as lenders } from '../../src/app/api/v1/admin/lenders/route';
import { GET as kyc } from '../../src/app/api/v1/admin/kyc/route';
import { GET as documents } from '../../src/app/api/v1/admin/documents/route';
import { GET as underwriting } from '../../src/app/api/v1/admin/underwriting/route';
import { GET as tasks } from '../../src/app/api/v1/admin/tasks/route';
import { GET as marketplace } from '../../src/app/api/v1/admin/marketplace-oversight/route';
import { GET as loanOps } from '../../src/app/api/v1/admin/loan-operations/route';
import { GET as desk } from '../../src/app/api/v1/operations/disbursement-desk/route';
import { GET as servicing } from '../../src/app/api/v1/admin/servicing/route';
import { GET as auditLogs } from '../../src/app/api/v1/admin/audit-logs/route';
import { GET as outbox } from '../../src/app/api/v1/admin/outbox/route';
import { GET as grievances } from '../../src/app/api/v1/admin/grievances/route';
import { GET as staffMe } from '../../src/app/api/v1/admin/me/route';
import { GET as stats } from '../../src/app/api/v1/admin/operations/stats/route';
import { POST as search } from '../../src/app/api/v1/admin/search/route';
import { GET as borrowerPage } from '../../src/app/api/v1/admin/borrowers/[id]/route';
import { GET as lenderPage } from '../../src/app/api/v1/admin/lenders/[id]/route';
import { GET as activity } from '../../src/app/api/v1/admin/customers/[id]/activity/route';
import { GET as cases } from '../../src/app/api/v1/servicing/cases/route';
import { GET as caseOne } from '../../src/app/api/v1/servicing/cases/[id]/route';
import { POST as logContact } from '../../src/app/api/v1/servicing/cases/[id]/contacts/route';
import { POST as assign } from '../../src/app/api/v1/servicing/cases/[id]/assign/route';
import { POST as requestDisbursement } from '../../src/app/api/v1/operations/disbursements/route';
import { POST as approveDisbursement } from '../../src/app/api/v1/operations/disbursements/[id]/approve/route';
import { POST as executeDisbursement } from '../../src/app/api/v1/operations/disbursements/[id]/execute/route';
import { POST as evaluate } from '../../src/app/api/v1/servicing/delinquency/evaluate/route';
import { POST as pay } from '../../src/app/api/v1/servicing/payments/simulate/route';
import { POST as reverse } from '../../src/app/api/v1/servicing/payments/[id]/reverse/route';

export interface SuiteResult { passed: number; failed: number; errors: string[] }
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', '..', p), 'utf8');

/** Each list: its definition, handler, rows key and any fixed part of the address. */
const ROUTES: Array<[ListMeta, (req: NextRequest) => Promise<Response>, string, string]> = [
  [LISTS.borrowers, borrowers, 'borrowers', ''], [LISTS.lenders, lenders, 'lenders', ''], [LISTS.kyc, kyc, 'cases', ''], [LISTS.documents, documents, 'documents', ''],
  [LISTS.underwriting, underwriting, 'queue', ''], [LISTS.tasks, tasks, 'tasks', ''], [LISTS.listings, marketplace, 'listings', ''], [LISTS.commitments, marketplace, 'commitments', 'view=commitments'],
  [LISTS.agreements, loanOps, 'agreements', ''], [LISTS.readiness, loanOps, 'readinessEvaluations', 'view=readiness'], [LISTS.desk, desk, 'rows', ''],
  [LISTS.schedules, servicing, 'schedules', ''], [LISTS.installments, servicing, 'installments', 'view=installments'], [LISTS.audit, auditLogs, 'logs', ''], [LISTS.outbox, outbox, 'emails', ''], [LISTS.overdue, cases, 'cases', ''],
];

async function csv(kind: string, token: string | null, query = '') {
  const req = new NextRequest(`http://localhost:3000/api/v1/admin/exports/${kind}${query ? `?${query}` : ''}`, { headers: token ? { authorization: `Bearer ${token}` } : {} });
  const res: Response = await exportsRoute(req, { params: Promise.resolve({ kind }) });
  return { status: res.status, text: await res.text(), rows: Number(res.headers.get('x-export-rows')), total: Number(res.headers.get('x-export-total')), name: res.headers.get('content-disposition') || '' };
}
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400e3).toISOString().slice(0, 10);

export async function runPhase95StaffListsTests(): Promise<SuiteResult> {
  console.log('\n Phase 95: staff lists, export, search, customer pages, overdue follow-ups\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`95 ${name}: ${JSON.stringify(detail ?? '', (_k, v) => (typeof v === 'bigint' ? v.toString() : v)).slice(0, 600)}`); console.log(`  ✗ ${name}`); }
  };
  process.env.FINANCIAL_ENVIRONMENT = 'sandbox'; // the email outbox exists only there; the runner restores the environment
  const db: any = await PostgresConnectionManager.getClient();
  const rec = new UatRecorder(newTag('p95'));
  const today = istBusinessDate();
  const staff: Record<string, Actor> = {};
  const roles = Object.keys(ADMIN_ROLE_DEFINITIONS);
  try {
    for (const r of roles) staff[r] = await createStaff(db, rec, r as any);
    const admin = staff.ADMIN.token;

    // ---- 1. The list engine ---------------------------------------------------------------------------------
    const made = (await db.query(
      `INSERT INTO participants (id, participant_type, mobile_number, email, status)
       SELECT (SELECT COALESCE(MAX(id), 0) FROM participants) + g, 'BORROWER', NULL, $1 || g || '@uat.bankscart.test', 'PENDING_VERIFICATION' FROM generate_series(1, 60) g RETURNING id;`, [`${rec.tag}-many-`])).rows.map((r: any) => String(r.id));
    await db.query(`SELECT setval(pg_get_serial_sequence('participants', 'id'), (SELECT MAX(id) FROM participants));`);
    rec.participants.push(...made);
    const pages = [];
    for (let i = 1; i <= 3; i++) pages.push(await call(borrowers, `/api/v1/admin/borrowers?search=${rec.tag}-many&limit=25&page=${i}`, admin));
    const seen = pages.flatMap((p) => (p.json?.borrowers || []).map((b: any) => b.participantId));
    const beyond = await call(borrowers, `/api/v1/admin/borrowers?search=${rec.tag}-many&limit=25&page=99`, admin);
    check('95.1 paging reaches every one of 60 customers created at the same moment exactly once, with the right total; a page past the end shows the last page',
      pages.every((p) => p.json?.pagination?.total === 60 && p.json?.pagination?.totalPages === 3) && seen.length === 60 && new Set(seen).size === 60 && beyond.json?.pagination?.page === 3 && beyond.json?.borrowers?.length === 10,
      { seen: seen.length, unique: new Set(seen).size, beyond: beyond.json?.pagination });

    const failures: string[] = [];
    for (const [meta, handler, key, fixed] of ROUTES) {
      const tries = ['', 'search=100%25_x', 'from=2026-01-01&to=2027-12-31', ...meta.sorts.flatMap((s) => [`sort=${s.key}&dir=asc`, `sort=${s.key}&dir=desc`]),
        ...meta.filters.flatMap((f) => f.options.map((o) => `${f.key}=${o.value}`)), ...(meta.ids || []).map((x) => `${x.key}=1`)];
      for (const q of tries) {
        const r = await call(handler, `/api/v1/x?${[fixed, q].filter(Boolean).join('&')}`, admin);
        if (r.status !== 200 || !Array.isArray(r.json?.[key]) || typeof r.json?.pagination?.total !== 'number') failures.push(`${meta.key}?${q}: ${r.status} ${r.json?.error || ''}`);
      }
    }
    check(`95.2 every search, filter, date, link and sort that a screen offers works on all ${ROUTES.length} lists`, failures.length === 0, failures.slice(0, 6));

    const refused: string[] = [];
    for (const q of ['sort=password_hash', 'dir=sideways', 'status=ACTIVE%27%20OR%201=1', 'from=2026-02-30', 'from=2026-12-02&to=2026-12-01', `search=${'x'.repeat(101)}`, 'search=ABCDE1234F', 'search=98765%2043210', 'search=123412341234']) {
      const r = await call(borrowers, `/api/v1/admin/borrowers?${q}`, admin);
      if (r.status !== 400 || /password_hash|OR 1=1|ABCDE1234F/.test(JSON.stringify(r.json))) refused.push(`${q}: ${r.status}`);
    }
    const capped = await call(borrowers, '/api/v1/admin/borrowers?limit=99999', admin);
    const wild = await call(borrowers, '/api/v1/admin/borrowers?search=%25%25%25', admin);
    check('95.3 unknown sort or filter values, impossible dates and full ID numbers are refused; page size is capped at 100; % is searched as a character',
      refused.length === 0 && capped.json?.pagination?.limit === 100 && wild.json?.pagination?.total === 0, { refused, cap: capped.json?.pagination, wild: wild.json?.pagination });

    // ---- 2. One export address --------------------------------------------------------------------------------
    const drift: string[] = [];
    for (const [meta, handler, , fixed] of [...ROUTES, [LISTS.grievances, grievances, '', ''] as (typeof ROUTES)[number]]) {
      for (const r of roles) {
        const list = (await call(handler, `/api/v1/x?${fixed}`, staff[r].token)).status;
        const file = (await csv(meta.key, staff[r].token, 'from=2030-01-01')).status;
        if ((list === 403) !== (file === 403) || (list !== 403 && file !== 200)) drift.push(`${meta.key} ${r}: list ${list}, file ${file}`);
      }
    }
    const anon = await csv('borrowers', null);
    check('95.4 for every staff role, a file can be exported exactly when its list can be opened; nobody else can', drift.length === 0 && anon.status === 401, { drift: drift.slice(0, 5), anon: anon.status });
    const notCsv = await call(borrowers, '/api/v1/admin/borrowers?format=csv&limit=1', admin);
    check('95.5 there is one export address: the lists themselves answer only with data for the screen', notCsv.json?.success === true && !/format=csv/.test(read('src/components/admin/list/useAdminList.ts')));

    await db.query(`INSERT INTO identity_records (participant_id, pan_blind_index, pan_masked, pan_encrypted, full_legal_name, date_of_birth) VALUES ($1, $2, 'ABCDE****F', '\\x00', '=HYPERLINK("http://x","y")', '1990-01-01');`,
      [made[0], crypto.randomBytes(32).toString('hex')]);
    await db.query(`UPDATE participants SET mobile_number = $2 WHERE id = $1;`, [made[0], `6${String(crypto.randomInt(0, 1e9)).padStart(9, '0')}`]);
    const raw = (await db.query(`SELECT mobile_number FROM participants WHERE id = $1;`, [made[0]])).rows[0].mobile_number;
    const file = await csv('borrowers', staff.AUDITOR.token, `search=${rec.tag}-many&sort=joined`);
    const row = (await db.query(`SELECT actor_id, details FROM audit_events WHERE action_type = 'ADMIN_CSV_EXPORT_DOWNLOADED' AND target_entity_id = 'borrowers' ORDER BY id DESC LIMIT 1;`)).rows[0];
    check('95.6 the file holds the filtered rows, masked as on the screen and safe to open in a spreadsheet; the record says who, how many and which filters, but not the search text',
      file.status === 200 && file.rows === 60 && file.text.trim().split('\r\n').length === 61 && file.text.includes(`"'=HYPERLINK(""http://x"",""y"")"`) && file.text.includes(`XXXXXX${raw.slice(-4)}`) && !file.text.includes(raw)
      && String(row?.actor_id) === String(staff.AUDITOR.authUserId) && row?.details?.rowCount === 60 && row?.details?.search?.length === `${rec.tag}-many`.length && !JSON.stringify(row?.details).includes(rec.tag),
      { rows: file.rows, details: row?.details });
    await db.query('BEGIN');
    let big: Awaited<ReturnType<typeof csv>> | null = null;
    try {
      await db.query(`INSERT INTO participants (id, participant_type, email, status) SELECT (SELECT MAX(id) FROM participants) + g, 'BORROWER', $1 || g || '@uat.bankscart.test', 'PENDING_VERIFICATION' FROM generate_series(1, 5003) g;`, [`${rec.tag}-cap-`]);
      big = await csv('borrowers', admin, `search=${rec.tag}-cap`);
    } finally { await db.query('ROLLBACK'); }
    check('95.7 an export stops at 5,000 rows and says so in the file and in the answer', big?.rows === 5000 && big?.total === 5003 && /Only the first 5000 of 5003 matching rows/.test(big?.text || ''), { rows: big?.rows, total: big?.total });
    check('95.8 amounts are written from whole paise', csvRupees('123456789012345') === '1234567890123.45' && csvRupees('-5') === '-0.05' && csvRupees(null) === '' && toCsv(['a'], [['-12.50'], [' =1+1'], ['+91']]) === `"a"\r\n"-12.50"\r\n"' =1+1"\r\n"'+91"\r\n`);

    // ---- 3. Global search ---------------------------------------------------------------------------------------
    const pan = individualPan();
    const lenderActor = await createParticipantUser(db, rec, 'LENDER', 'searchable');
    const phone = (await db.query(`SELECT mobile_number FROM participants WHERE id = $1;`, [lenderActor.participantId])).rows[0].mobile_number;
    await db.query(`INSERT INTO identity_records (participant_id, pan_blind_index, pan_masked, pan_encrypted, full_legal_name, date_of_birth) VALUES ($1, $2, $3, '\\x00', $4, '1990-01-01');`,
      [lenderActor.participantId, SecurityCrypto.generateBlindIndex(pan), SecurityCrypto.maskPan(pan), `Zed ${rec.tag}`]);
    const ticket = `GRV-${rec.tag.toUpperCase()}`;
    await db.query(`INSERT INTO grievance_tickets (ticket_number, participant_id, category, subject, description, status, priority) VALUES ($1, $2, 'OTHER', 'P95 synthetic', 'Synthetic complaint', 'SUBMITTED', 'NORMAL');`, [ticket, lenderActor.participantId]);
    const find = async (q: string, who = 'ADMIN') => call(search, '/api/v1/admin/search', staff[who].token, { q });
    const hit = (r: any, key: string) => (r.json?.groups || []).find((g: any) => g.key === key)?.hits || [];
    const byName = await find(`zed ${rec.tag}`);
    const byPan = await find(pan.toLowerCase());
    const byPhone = await find(`+91 ${phone.slice(0, 5)} ${phone.slice(5)}`);
    const byId = await find(lenderActor.participantId);
    const byTicket = await find(ticket);
    check('95.9 search finds a customer by name, number, exact PAN and exact mobile, and a complaint by number, each linking to its screen',
      [byName, byPan, byPhone, byId].every((r) => hit(r, 'lender').some((h: any) => h.id === String(lenderActor.participantId) && h.href === `/admin/lenders/${lenderActor.participantId}`)) && hit(byTicket, 'complaint')[0]?.title === ticket,
      [byName, byPan, byPhone, byId, byTicket].map((r) => [r.status, r.json?.kind, r.json?.groups?.map((g: any) => g.key)]));
    const logged = (await db.query(`SELECT details, target_entity_id FROM audit_events WHERE action_type = 'ADMIN_GLOBAL_SEARCH' AND actor_id = $1 ORDER BY id;`, [staff.ADMIN.authUserId])).rows;
    const trail = JSON.stringify(logged);
    check('95.10 the answer never repeats a PAN or mobile number, and the audit record keeps the kind and counts but none of the text',
      !JSON.stringify([byPan.json, byPhone.json]).includes(pan) && !JSON.stringify([byPan.json, byPhone.json]).includes(phone) && logged.length === 5 && ['PAN', 'MOBILE', 'NUMBER'].every((k) => logged.some((l: any) => l.target_entity_id === k))
      && !trail.includes(pan) && !trail.includes(phone) && !trail.includes(ticket) && !trail.toLowerCase().includes('zed'), logged);
    const listOpen = await call(grievances, '/api/v1/admin/grievances?open=1&limit=1', admin);
    const fileOpen = await csv('grievances', admin, 'open=1');
    const fileMine = await csv('grievances', staff.GRO.token, 'mine=1');
    const fileOverdue = await csv('grievances', admin, 'overdue=1');
    const listOverdue = await call(grievances, '/api/v1/admin/grievances?overdue=1&limit=1', admin);
    const gScreen = read('src/app/admin/grievances/page.tsx');
    check('95.31 a complaint found by search opens on the complaints screen, and its export holds what the chosen buttons show',
      /^\/admin\/grievances\?complaint=[0-9a-f-]{36}$/.test(hit(byTicket, 'complaint')[0]?.href) && /\[0-9a-f-\]\{36\}/.test(gScreen) && /get\('complaint'\)/.test(gScreen) && /query=\{filterText\}/.test(gScreen)
      && fileOpen.total === listOpen.json?.pagination?.total && fileOverdue.total === listOverdue.json?.pagination?.total && fileMine.total === 0 && fileOpen.text.includes(ticket),
      { open: [fileOpen.total, listOpen.json?.pagination?.total], overdue: [fileOverdue.total, listOverdue.json?.pagination?.total], mine: fileMine.total });
    const gro = await find(ticket, 'GRO');
    const kycOfficer = await find(ticket, 'KYC_OFFICER');
    const collections = await find(`zed ${rec.tag}`, 'COLLECTIONS');
    const customer = await call(search, '/api/v1/admin/search', lenderActor.token, { q: 'anything' });
    const bad = await Promise.all(['ab', '1234 5678 9012', 'x'.repeat(101)].map((q) => find(q)));
    check('95.11 each role sees only what it can open; customers are refused; short text and Aadhaar numbers are refused',
      hit(gro, 'complaint').length === 1 && kycOfficer.json?.groups?.length === 0 && collections.status === 200 && collections.json?.groups?.length === 0 && customer.status === 403 && bad.every((r) => r.status === 400), { gro: gro.json, kyc: kycOfficer.json, customer: customer.status, bad: bad.map((r) => r.status) });
    const borrowerActor = await createParticipantUser(db, rec, 'BORROWER', 'astray');
    const turned = await Promise.all([borrowerActor, lenderActor].map((a) => call(staffMe, '/api/v1/admin/me', a.token)));
    const shellText = read('src/components/admin/AdminAppShell.tsx');
    check('95.30 a customer who opens the staff console is told so in plain words and given the way to their own area',
      turned.every((r, i) => r.status === 403 && r.json?.ownArea === ['/borrower', '/lender'][i] && /only for Bankscart staff/.test(r.json?.error) && !/Role '|institutional|[A-Z]{4,}/.test(r.json?.error))
      && /You can&apos;t open the staff console/.test(shellText) && /href=\{ownArea\}/.test(shellText), turned.map((r) => [r.status, r.json]));
    const flood: number[] = [];
    for (let i = 0; i < 61; i++) flood.push((await find('zz-nothing', 'UNDERWRITER')).status);
    check('95.12 one person can search 60 times a minute, then waits', flood.slice(0, 60).every((s) => s === 200) && flood[60] === 429, flood.slice(-3));
    check('95.13 links follow the page rules of each role', canOpenAdminHref(recordLinks.lender('3'), { role: 'FINANCE_OPERATOR', permissions: ADMIN_ROLE_DEFINITIONS.FINANCE_OPERATOR.permissions })
      && !canOpenAdminHref(recordLinks.borrower('3'), { role: 'FINANCE_OPERATOR', permissions: ADMIN_ROLE_DEFINITIONS.FINANCE_OPERATOR.permissions }) && !canOpenAdminHref('/admin/unknown/3', { role: 'ADMIN', permissions: [] }));

    // ---- 4. Customer pages ------------------------------------------------------------------------------------------
    await db.query(`INSERT INTO compliance_cases (participant_id, case_type, priority, status) VALUES ($1, 'SANCTIONS_POTENTIAL_MATCH', 'HIGH', 'OPEN');`, [lenderActor.participantId]);
    const L = (who: string, id = lenderActor.participantId) => call(lenderPage, `/api/v1/admin/lenders/${id}`, staff[who].token, undefined, { id });
    const asAdmin = await L('ADMIN');
    const asFinance = await L('FINANCE_OPERATOR');
    const asGro = await L('GRO');
    check('95.14 the lender page shows contact, portfolio, complaints and cases; a sanctions review is hidden from roles outside compliance; complaints are counted for all but read only by roles that may',
      asAdmin.status === 200 && asAdmin.json?.contact?.emailConfirmed === true && asAdmin.json?.contact?.mobileConfirmedAt === null && asAdmin.json?.portfolio?.totals?.outstandingPrincipalPaise === '0' && asAdmin.json?.complianceFlags?.length === 1
      && asFinance.status === 200 && asFinance.json?.complianceFlags?.length === 0 && asFinance.json?.complianceFlagsRestricted === true && asFinance.json?.complaints?.open === 1 && asFinance.json?.complaints?.items?.length === 0 && asFinance.json?.documentsAccessRestricted === true
      && asGro.json?.complaints?.items?.length === 1, { admin: asAdmin.json?.error, finance: [asFinance.status, asFinance.json?.complaints] });
    const wrongKind = await call(borrowerPage, `/api/v1/admin/borrowers/${lenderActor.participantId}`, admin, undefined, { id: String(lenderActor.participantId) });
    const junk = await L('ADMIN', 'abc');
    const act = await call(activity, `/api/v1/admin/customers/${lenderActor.participantId}/activity`, staff.AUDITOR.token, undefined, { id: String(lenderActor.participantId) });
    const actDenied = await call(activity, `/api/v1/admin/customers/${lenderActor.participantId}/activity`, staff.OPERATIONS_MAKER.token, undefined, { id: String(lenderActor.participantId) });
    const actOther = await call(activity, `/api/v1/admin/customers/${made[5]}/activity`, staff.AUDITOR.token, undefined, { id: made[5] });
    check('95.15 a lender is not found among borrowers; the timeline lists what was done to this customer only, for roles that may read the audit log',
      wrongKind.status === 404 && junk.status === 404 && act.status === 200 && act.json?.events?.some((e: any) => e.action === 'ADMIN_LENDER_RECORD_VIEWED') && actDenied.status === 403 && actOther.json?.pagination?.total === 0,
      { wrongKind: wrongKind.status, junk: junk.status, act: act.json?.events?.slice(0, 3), denied: actDenied.status, other: actOther.json?.pagination });

    // ---- 5. Contact hours ---------------------------------------------------------------------------------------------
    const t = (v: string) => withinContactHours(parseIndiaDateTime(v) as Date);
    check('95.16 contact hours are 8 am to 7 pm on an Indian clock, whatever the server clock', t('2026-12-23T08:00') && t('2026-12-23T19:00') && !t('2026-12-23T07:59') && !t('2026-12-23T19:01') && !t('2026-12-23T00:30')
      && indiaClock(new Date('2026-12-23T18:45:00Z')).date === '2026-12-24' && parseIndiaDateTime('2026-02-30T10:00') === null && parseIndiaDateTime('soon') === null);
  } finally {
    await disableUatData(db, rec);
  }

  // ---- 6. Follow-up of a real overdue loan ---------------------------------------------------------------------------
  const flow = await runPhase60AgreementUat({
    label: 'phase95-follow-up', tagPrefix: 'p95f',
    onReady: async (ctx) => {
      const { rec: r2, maker, checker, borrower, agreementId } = ctx;
      const other = await createStaff(db, r2, 'AUDITOR');
      await fundAgreementViaApi(ctx);
      const req = await call(requestDisbursement, '/api/v1/operations/disbursements', maker.token, { agreementId, idempotencyKey: `p95-${r2.tag}` });
      const disb = String(req.json?.disbursement?.id);
      await call(approveDisbursement, `/api/v1/operations/disbursements/${disb}/approve`, checker.token, { notes: 'P95 synthetic approval' }, { id: disb });
      await call(executeDisbursement, `/api/v1/operations/disbursements/${disb}/execute`, checker.token, {}, { id: disb });
      const inst = (await db.query(`SELECT n.id, n.total_installment_paise FROM p2p_repayment_installments n WHERE n.agreement_id = $1 ORDER BY n.installment_number LIMIT 1;`, [agreementId])).rows[0];
      const caseId = String((await db.query(`SELECT id FROM p2p_servicing_cases WHERE agreement_id = $1;`, [agreementId])).rows[0]?.id);
      const emi = String(inst.total_installment_paise);
      const send = (body: any, who = maker, id = caseId) => call(logContact, `/api/v1/servicing/cases/${id}/contacts`, who.token, { requestId: crypto.randomUUID(), channel: 'PHONE', outcome: 'SPOKE', note: 'Spoke politely about the late EMI.', contactedAt: `${addDays(today, -1)}T18:45`, ...body }, { id });
      const early = await send({});
      await db.query(`UPDATE p2p_repayment_installments SET due_date = $2::date WHERE id = $1;`, [String(inst.id), addDays(today, -10)]);
      await call(evaluate, '/api/v1/servicing/delinquency/evaluate', checker.token, { agreementId: String(agreementId) });
      const listed = async (q: string) => ((await call(cases, `/api/v1/servicing/cases?limit=100&${q}`, maker.token)).json?.cases || []).find((c: any) => c.id === caseId);
      const fresh = await listed('next=NEVER_CONTACTED');
      check('95.17 a loan is followed up only once it is overdue; it then appears with its days late and amount', early.status === 409 && early.json?.code === 'LOAN_NOT_OVERDUE' && fresh?.dpd === 10 && fresh?.overduePaise === emi && fresh?.lastContact === null, { early: early.json, fresh });

      const night = await send({ contactedAt: `${addDays(today, -1)}T19:30` });
      const nightLogged = Number((await db.query(`SELECT COUNT(*)::int AS n FROM audit_events WHERE action_type = 'COLLECTION_CONTACT_REFUSED_OUTSIDE_HOURS' AND target_entity_id = $1;`, [caseId])).rows[0].n);
      const direct = await db.query(`INSERT INTO p2p_collection_contacts (request_id, case_id, agreement_id, contacted_at, channel, outcome, note, logged_by_user_id, logged_by_role)
        VALUES (gen_random_uuid(), $1, $2, ($3 || ' 20:15:00+05:30')::timestamptz, 'PHONE', 'SPOKE', 'Straight into the table', $4, 'X');`, [caseId, agreementId, today, maker.authUserId]).then(() => 'saved', (e: any) => e.message);
      check('95.18 a contact outside 8 am to 7 pm India time is refused with the reason, the attempt is recorded for compliance, and the table refuses it too',
        night.status === 409 && night.json?.code === 'OUTSIDE_CONTACT_HOURS' && /between 8 am and 7 pm/.test(night.json?.error) && nightLogged === 1 && /chk_collection_contact_hours/.test(direct), { night: night.json, nightLogged, direct });

      const bads = [
        await send({ note: 'short' }), await send({ channel: 'WHATSAPP_BLAST' }), await send({ outcome: 'THREATENED' }), await send({ contactedAt: `${addDays(today, 1)}T10:00` }), await send({ contactedAt: `${addDays(today, -9)}T10:00` }),
        await send({ outcome: 'PROMISED_TO_PAY' }), await send({ outcome: 'PROMISED_TO_PAY', promiseAmountPaise: '0', promiseDate: today }), await send({ outcome: 'PROMISED_TO_PAY', promiseAmountPaise: '99999999999', promiseDate: today }),
        await send({ outcome: 'PROMISED_TO_PAY', promiseAmountPaise: emi, promiseDate: addDays(today, -3) }), await send({ nextActionDate: addDays(today, -1) }), await send({ requestId: 'x' }),
      ];
      const denied = [await send({}, borrower), await send({}, other), await call(cases, '/api/v1/servicing/cases', other.token), await call(caseOne, `/api/v1/servicing/cases/${caseId}`, borrower.token, undefined, { id: caseId })];
      const missing = await send({}, maker, '999999999');
      check('95.19 missing or impossible details are refused, and only the roles of this screen can read or log', bads.every((b) => b.status === 400) && denied.every((d) => d.status === 403) && missing.status === 404, { bads: bads.map((b) => b.status), denied: denied.map((d) => d.status), missing: missing.status });

      const old = await send({ contactedAt: `${addDays(today, -4)}T10:00`, outcome: 'PROMISED_TO_PAY', promiseAmountPaise: '100000', promiseDate: addDays(today, -2) });
      const id2 = crypto.randomUUID();
      const promise = { requestId: id2, outcome: 'PROMISED_TO_PAY', promiseAmountPaise: emi, promiseDate: today, nextActionDate: today, note: 'Will pay the whole EMI by tonight.' };
      const first = await send(promise);
      const again = await send(promise);
      const open = await listed('next=OPEN');
      const due = await listed('next=DUE');
      const states = async () => ((await call(caseOne, `/api/v1/servicing/cases/${caseId}`, checker.token, undefined, { id: caseId })).json?.contacts || []).map((c: any) => c.promise?.state);
      const s1 = await states();
      check('95.20 a promise that passed unpaid is broken, a promise for today is open; pressing save twice logs one contact',
        old.status === 201 && first.status === 201 && again.status === 200 && again.json?.contactId === first.json?.contactId && s1.join() === 'OPEN,BROKEN' && open?.promise?.amountPaise === emi && due?.nextActionDate === today, { old: old.json, first: first.status, again: again.status, s1, open });
      const paid = await call(pay, '/api/v1/servicing/payments/simulate', maker.token, { agreementId: String(agreementId), installmentId: String(inst.id), amountPaise: emi, paymentDate: today, paymentReference: `P95-${r2.tag}`, idempotencyKey: `p95-pay-${r2.tag}` });
      const s2 = await states();
      const paymentId = String((await db.query(`SELECT id FROM p2p_simulated_payment_events WHERE agreement_id = $1 ORDER BY id DESC LIMIT 1;`, [agreementId])).rows[0]?.id);
      const rev = await call(reverse, `/api/v1/servicing/payments/${paymentId}/reverse`, checker.token, { reason: 'P95 synthetic reversal of the payment' }, { id: paymentId });
      const s3 = await states();
      check('95.21 the promise turns to kept when the repayment is recorded, and back when that repayment is reversed; the late payment does not mend the broken one',
        paid.status < 300 && s2.join() === 'KEPT,BROKEN' && rev.status < 300 && s3.join() === 'OPEN,BROKEN', { paid: [paid.status, paid.json?.error], s2, rev: [rev.status, rev.json?.error], s3 });

      const nobodyYet = await listed('who=NOBODY');
      const give = await call(assign, `/api/v1/servicing/cases/${caseId}/assign`, checker.token, { assigneeUserId: maker.authUserId }, { id: caseId });
      const mine = await listed('who=ME');
      const wrongPerson = await call(assign, `/api/v1/servicing/cases/${caseId}/assign`, checker.token, { assigneeUserId: other.authUserId }, { id: caseId });
      const empty = await call(assign, `/api/v1/servicing/cases/${caseId}/assign`, checker.token, {}, { id: caseId });
      const still = await listed('who=ME');
      check('95.22 a case can be given to someone who works on this screen and shows under their "My cases"; an empty request does not take it away',
        Boolean(nobodyYet) && give.status === 200 && mine?.assignedTo?.userId === String(maker.authUserId) && wrongPerson.status === 400 && empty.status === 400 && Boolean(still), { give: give.json, mine: mine?.assignedTo, wrong: wrongPerson.status, empty: empty.status });
      const events = (await db.query(`SELECT action_type, details FROM audit_events WHERE target_entity_type = 'P2P_SERVICING_CASE' AND target_entity_id = $1 ORDER BY id;`, [caseId])).rows;
      const change = await db.query(`UPDATE p2p_collection_contacts SET note = 'rewritten note text' WHERE case_id = $1;`, [caseId]).then(() => 'changed', (e: any) => e.message);
      check('95.23 every contact and handover is in the audit log without the note itself, and a logged contact cannot be rewritten',
        events.filter((e: any) => e.action_type === 'COLLECTION_CONTACT_LOGGED').length === 2 && events.some((e: any) => e.action_type === 'SERVICING_CASE_ASSIGNED') && !JSON.stringify(events).includes('Will pay the whole EMI') && /COLLECTION_CONTACT_IMMUTABLE/.test(change), { events: events.map((e: any) => e.action_type), change });

      const page = await call(borrowerPage, `/api/v1/admin/borrowers/${borrower.participantId}`, maker.token, undefined, { id: String(borrower.participantId) });
      const sched = (await db.query(`SELECT outstanding_total_paise FROM p2p_repayment_schedules WHERE agreement_id = $1;`, [agreementId])).rows[0];
      check('95.24 the borrower page shows the loan with what is still owed and overdue, and hides documents from the operations maker',
        page.status === 200 && page.json?.repayments?.outstandingPaise === String(sched.outstanding_total_paise) && page.json?.agreements?.[0]?.outstanding_total_paise === String(sched.outstanding_total_paise) && page.json?.recentPayments?.[0]?.status === 'REVERSED' && page.json?.documentsAccessRestricted === true && page.json?.documents?.length === 0,
        { status: page.status, r: page.json?.repayments, sched });
      const now: any = (await call(stats, '/api/v1/admin/operations/stats', maker.token)).json?.data?.current;
      const dash = await DashboardService.getOperationsDashboard(db);
      const sum = (await db.query(`SELECT COUNT(*)::int AS n, COALESCE(SUM(total_overdue_paise), 0)::text AS paise FROM p2p_servicing_cases sc JOIN p2p_loan_agreements a ON a.id = sc.agreement_id
        WHERE a.status NOT IN ('CANCELLED','EXPIRED','INVALIDATED','REJECTED','SUPERSEDED') AND sc.case_status NOT IN ('CLOSED','RESOLVED') AND (sc.current_dpd > 0 OR sc.case_status <> 'STANDARD_SERVICING');`)).rows[0];
      check('95.25 the overdue screens count every overdue loan of the current book, not only the first 50', now?.loans === sum.n && now?.overduePaise === sum.paise && dash.summary.totalOverduePaise.toString() === sum.paise && now?.promises?.OPEN >= 1 && sum.n >= 1, { now, sum, dash: dash.summary.totalOverduePaise });

      // Before the owner applies migration 082: the list works, the log says what is missing.
      await db.query('BEGIN');
      try {
        await db.query('ALTER TABLE p2p_collection_contacts RENAME TO p2p_collection_contacts_away;');
        const l = await call(cases, '/api/v1/servicing/cases?limit=100', maker.token);
        const one = await call(caseOne, `/api/v1/servicing/cases/${caseId}`, maker.token, undefined, { id: caseId });
        const post = await send({});
        const st = await call(stats, '/api/v1/admin/operations/stats', maker.token);
        check('95.26 before migration 082 overdue loans are still listed and the contact log says it needs a database update',
          l.status === 200 && l.json?.followUpsReady === false && l.json?.cases?.some((c: any) => c.id === caseId) && one.status === 200 && one.json?.ready === false && /migration 082/.test(one.json?.updateNeeded) && post.status === 503 && st.status === 200 && st.json?.data?.current?.promises === null,
          { l: [l.status, l.json?.error], one: [one.status, one.json?.error], post: post.json, st: st.status });
      } finally { await db.query('ROLLBACK'); }
    },
  });
  for (const s of flow.steps) if (s.status === 'FAIL') errors.push(`95 loan journey ${s.name}: ${JSON.stringify(s.detail).slice(0, 200)}`);

  // ---- 7. Screens -----------------------------------------------------------------------------------------------------
  const listPages = ['borrowers', 'lenders', 'kyc', 'documents', 'underwriting', 'tasks', 'marketplace', 'commitments', 'loans', 'agreements', 'disbursements', 'servicing', 'servicing-cases', 'audit-logs', 'outbox'];
  const plain = listPages.filter((p) => { const s = read(`src/app/admin/${p}/page.tsx`); return !/useAdminList/.test(s) || !/<ListToolbar/.test(s) || !/<ListPager/.test(s) || !/<AdminCsvExportButton kind=/.test(s) || /<select\b/.test(s); });
  check('95.27 all 15 list screens use the shared toolbar, pager and export button, so each has named search and filter controls and reaches every row', plain.length === 0 && /htmlFor=\{id\}/.test(read('src/components/admin/list/AdminList.tsx')), plain);
  const bPage = read('src/app/admin/borrowers/[id]/page.tsx');
  const lPage = read('src/app/admin/lenders/[id]/page.tsx');
  check('95.28 the customer pages keep the income check (underwriting roles only), account blocks, documents with Open file, and staff notes',
    /can\('VIEW_UNDERWRITING_QUEUE'\) && <BorrowerIncomeCheck/.test(bPage) && [bPage, lPage].every((s) => /<CustomerAccessControls/.test(s) && /<Documents /.test(s) && /<Notes /.test(s) && /<Activity /.test(s)) && [bPage, lPage].every((s) => /<OpenKycFileButton/.test(s))
    && /verifiedMonthlyIncomePaise/.test(bPage) && /declaredMonthlyIncomePaise/.test(bPage));
  check('95.32 the marks for trouble paying and nominee claims stay on the overdue screens and the lender page',
    /<PaymentHelpBanner/.test(read('src/app/admin/delinquency/page.tsx')) && /<PaymentHelpFlag/.test(read('src/app/admin/servicing-cases/page.tsx')) && /<PaymentHelpFlag/.test(read('src/components/admin/collections/FollowUpPanel.tsx')) && /<NomineeClaimFlag/.test(lPage));
  const shell = read('src/components/admin/AdminAppShell.tsx');
  check('95.29 the staff header has both the search and the alert bell', /headerSearch=\{staffCtx \? <GlobalSearch \/>/.test(shell) && /notificationsHref="\/admin\/alerts"/.test(shell));

  console.log(`\n  Phase 95 suite: ${passed} passed, ${errors.length} failed`);
  return { passed, failed: errors.length, errors };
}
