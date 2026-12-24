// Phase 90: test fixture. A figure in borrower_profiles.verified_monthly_income_paise no longer proves anything by itself:
// it counts only with a confirmed two-person income check behind it. Suites that mean "this borrower's income was verified"
// call this after inserting their borrower profiles; it records the check (synthetic staff ids, no document) for every
// verified figure that has none (or a new version when the fixture changes the figure). The real maker/checker path is tested in tests/phase-90.
import { loadIncomeState } from '../../src/lib/income/income-state';

export async function backVerifiedIncomeWithChecks(db: any): Promise<number> {
  const rows = (await db.query(
    `SELECT bp.participant_id, bp.verified_monthly_income_paise FROM borrower_profiles bp
      WHERE bp.verified_monthly_income_paise IS NOT NULL
        AND bp.verified_monthly_income_paise IS DISTINCT FROM (
          SELECT c.verified_monthly_income_paise FROM income_verification_reviews c WHERE c.participant_id = bp.participant_id AND c.status = 'APPROVED' ORDER BY c.version DESC LIMIT 1);`
  )).rows;
  if (rows.length) await db.query(
    `INSERT INTO auth_users (id, email, password_hash, password_salt, role, status) VALUES
       (990001, 'fixture.maker@test.invalid', 'x', 'x', 'UNDERWRITER', 'DISABLED'), (990002, 'fixture.checker@test.invalid', 'x', 'x', 'OPERATIONS_CHECKER', 'DISABLED')
     ON CONFLICT DO NOTHING;`);
  for (const r of rows) {
    const state = await loadIncomeState(db, r.participant_id);
    await db.query(
      `INSERT INTO income_verification_reviews (participant_id, version, basis, verification_method, verified_monthly_income_paise, period_from, period_to, evidence, declared_snapshot, status,
                                  maker_auth_user_id, maker_role, maker_note, checker_auth_user_id, checker_role, checker_note, decided_at)
       SELECT $1, COALESCE((SELECT MAX(version) FROM income_verification_reviews WHERE participant_id = $1), 0) + 1, 'PAYSLIPS', 'DOCUMENT_VERIFIED', $2, CURRENT_DATE - 60, CURRENT_DATE - 1,
              '[]'::jsonb, $3::jsonb, 'APPROVED', 990001, 'UNDERWRITER', 'Test fixture: synthetic payslip', 990002, 'OPERATIONS_CHECKER', 'Test fixture: second person agrees', NOW();`,
      [r.participant_id, String(r.verified_monthly_income_paise), JSON.stringify(state!.declared)]);
  }
  return rows.length;
}
