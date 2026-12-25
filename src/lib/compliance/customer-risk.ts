// =============================================================================
// Phase 97: the customer's KYC risk level, worked out from what is on record and saved with its reasons.
// Uses the existing rules (AmlComplianceEngine.evaluateRisk); no score or limit is set here.
// - Without an occupation and source of funds on record it is not worked out, and stays marked so.
// - Only a real possible match counts. "The lists could not be used" sends the customer to review but says nothing about them.
// - Worked out again on every decision and every new match: a cleared match stops counting, a confirmed one always counts.
// - A declared or reviewed public position keeps counting: approval means "accepted", not "not exposed".
// =============================================================================
import type { DatabaseClient } from '@/db/client';
import { AmlComplianceEngine, type RiskAssessmentInput, type RiskAssessmentOutput } from './screening';

type Db = Pick<DatabaseClient, 'query'>;
const OPEN = `('OPEN', 'ASSIGNED', 'MAKER_RECOMMENDED', 'ESCALATED')`;

const has = async (db: Db, column: string) => (await db.query(`SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'customer_onboarding_applications' AND column_name = $1;`, [column])).rows.length > 0;
const schemaReady = (db: Db) => has(db, 'kyc_risk_assessed_at');
const staffLevelReady = (db: Db) => has(db, 'kyc_risk_level_for_staff');

/** Null when there is not enough on record. Saves nothing before migration 084, but still answers. */
export async function assessAndSaveRisk(db: Db, participantId: number | string): Promise<(RiskAssessmentOutput & { eddWithoutMatches: boolean }) | null> {
  const r = (await db.query<any>(
    `SELECT p.participant_type, f.occupation_type, f.source_of_funds, (f.is_politically_exposed OR f.pep_declaration) AS declared,
            EXISTS (SELECT 1 FROM compliance_cases c WHERE c.participant_id = p.id AND c.case_type = 'PEP_EVALUATION' AND c.status <> 'CLOSED') AS pep_case,
            EXISTS (SELECT 1 FROM compliance_cases c WHERE c.participant_id = p.id AND c.case_type = 'SANCTIONS_POTENTIAL_MATCH' AND c.status = 'REJECTED') AS confirmed,
            (SELECT c.case_details->'reasons' FROM compliance_cases c WHERE c.participant_id = p.id AND c.case_type = 'SANCTIONS_POTENTIAL_MATCH' AND c.status IN ${OPEN} ORDER BY c.created_at DESC LIMIT 1) AS match_reasons
       FROM participants p JOIN customer_profiles f ON f.participant_id = p.id WHERE p.id = $1;`, [participantId])).rows[0];
  if (!r || !String(r.occupation_type || '').trim() || !String(r.source_of_funds || '').trim()) return null;
  const reasons: string[] = Array.isArray(r.match_reasons) ? r.match_reasons : [];
  const level = (sanctionsMatchStatus: RiskAssessmentInput['sanctionsMatchStatus']) => AmlComplianceEngine.evaluateRisk({
    participantId: Number(participantId), customerType: r.participant_type === 'BORROWER' ? 'INDIVIDUAL_BORROWER' : 'INDIVIDUAL_LENDER',
    occupationType: String(r.occupation_type), annualIncomePaise: 0n, sourceOfFunds: String(r.source_of_funds), isPoliticallyExposed: Boolean(r.declared || r.pep_case), sanctionsMatchStatus,
  });
  const risk = level(r.confirmed || reasons.includes('SANCTIONS_CONFIRMED_MATCH') ? 'CONFIRMED_MATCH' : reasons.some((x) => x === 'SANCTIONS_POTENTIAL_MATCH' || x === 'RESCREENING_POSSIBLE_MATCH') ? 'POTENTIAL_MATCH' : 'NO_MATCH');
  if (await schemaReady(db)) {
    await db.query(
      `UPDATE customer_onboarding_applications SET kyc_risk_category = $2, kyc_risk_assessed_at = CURRENT_TIMESTAMP, kyc_risk_factors = $3::jsonb, kyc_risk_rule_version = $4
        WHERE id = (SELECT id FROM customer_onboarding_applications WHERE participant_id = $1 ORDER BY id DESC LIMIT 1);`,
      [participantId, risk.riskCategory, JSON.stringify(risk.contributingFactors), risk.ruleVersion]
    );
  }
  if (await staffLevelReady(db)) {
    await db.query(`UPDATE customer_onboarding_applications SET kyc_risk_level_for_staff = $2 WHERE id = (SELECT id FROM customer_onboarding_applications WHERE participant_id = $1 ORDER BY id DESC LIMIT 1);`, [participantId, level('NO_MATCH').riskCategory]);
  }
  return { ...risk, eddWithoutMatches: level('NO_MATCH').eddRequired };
}

/** Customers verified before risk levels were saved. Part of the daily KYC refresh job. */
export async function assessMissingRisk(db: Db, limit = 200): Promise<number> {
  if (!(await schemaReady(db))) return 0;
  const ids = (await db.query<any>(
    `SELECT a.participant_id FROM customer_onboarding_applications a JOIN customer_profiles f ON f.participant_id = a.participant_id
      WHERE (a.kyc_risk_assessed_at IS NULL${(await staffLevelReady(db)) ? ' OR a.kyc_risk_level_for_staff IS NULL' : ''}) AND a.status = 'KYC_VERIFIED' AND btrim(f.occupation_type) <> '' AND btrim(f.source_of_funds) <> ''
        AND a.id = (SELECT MAX(x.id) FROM customer_onboarding_applications x WHERE x.participant_id = a.participant_id)
      ORDER BY a.id LIMIT $1;`, [limit])).rows;
  for (const x of ids) await assessAndSaveRisk(db, String(x.participant_id));
  return ids.length;
}

/**
 * For staff screens. Only ADMIN and COMPLIANCE get the full level, its reasons and its date. Everyone else gets the level without
 * the sanctions factor and nothing about when it changed, so it can't tell them that a possible match exists.
 */
export async function savedRisk(db: Db, participantId: string, seesMatches: boolean) {
  const none = { known: false as const, level: null, assessedOn: null, reasons: [] as string[] };
  if (!(await schemaReady(db))) return none;
  const r = (await db.query<any>(`SELECT a.kyc_risk_category, a.kyc_risk_assessed_at, a.kyc_risk_factors, to_jsonb(a)->>'kyc_risk_level_for_staff' AS staff_level FROM customer_onboarding_applications a WHERE participant_id = $1 ORDER BY id DESC LIMIT 1;`, [participantId])).rows[0];
  if (!r?.kyc_risk_assessed_at || (!seesMatches && !r.staff_level)) return none;
  if (!seesMatches) return { known: true as const, level: r.staff_level as 'LOW' | 'MEDIUM' | 'HIGH', assessedOn: null, reasons: [] as string[] };
  return { known: true as const, level: r.kyc_risk_category as 'LOW' | 'MEDIUM' | 'HIGH', assessedOn: new Date(r.kyc_risk_assessed_at).toISOString(), reasons: (r.kyc_risk_factors || []) as string[] };
}
