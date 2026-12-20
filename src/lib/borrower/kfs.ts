// =============================================================================
// Key Fact Statement for a P2P loan agreement (Phase 73).
// Built from the agreement's own terms (principal, rate, tenure, EMI, fee); APR is the annualised
// internal rate of return of the net amount received against the EMIs. The borrower must tick
// "I have read the Key Fact Statement" before signing; the acknowledgement stores the KFS version
// and a hash of the exact terms shown, so a changed agreement needs a fresh acknowledgement.
// =============================================================================
import { createHash } from 'crypto';
import { PostgresConnectionManager } from '@/db/client';
import { GrievanceRedressalService } from '@/lib/compliance/grievance';
import { penalChargeDisclosure, hasPhase74Schema, MIN_DAYS_TO_FIRST_EMI, type PenalChargeDisclosure } from '@/lib/pricing/servicing-policy';

export const KFS_VERSION = 'KFS-P2P-2026-V1';
export const COOLING_OFF_DAYS = 3;

export interface AgreementKfs {
  version: string;
  hash: string;
  agreementId: string;
  agreementNumber: string;
  agreementVersionNumber: number;
  borrowerId: string;
  principalPaise: string;
  processingFeePaise: string;
  netDisbursedPaise: string;
  interestRateBps: number;
  aprBps: number;
  tenureMonths: number;
  numberOfInstalments: number;
  monthlyEmiPaise: string;
  totalInterestPaise: string;
  totalCostOfCreditPaise: string;
  totalRepaymentPaise: string;
  participatingLenders: number;
  coolingOffDays: number;
  /** Phase 74: borrower's chosen EMI day (1-10), or null when EMIs fall on the payout date each month. */
  preferredEmiDay: number | null;
  /** Phase 74: penal charges for late EMIs (RBI penal charges rules: fixed charge, not interest). */
  penalCharges: PenalChargeDisclosure;
  grievance: { configured: boolean; name: string; email: string | null; telephone: string | null };
  warnings: string[];
}

/** Annualised APR (bps) = 12 × monthly IRR of: +net received, −EMI for each month. */
export function computeAprBps(netPaise: bigint, emiPaise: bigint, months: number, fallbackRateBps?: number): number {
  const net = Number(netPaise);
  const emi = Number(emiPaise);
  if (!(net > 0) || !(emi > 0) || months <= 0) return fallbackRateBps ?? 0;
  const pv = (r: number) => (r === 0 ? emi * months : (emi * (1 - Math.pow(1 + r, -months))) / r);
  if (pv(0) <= net) return 0;
  let lo = 0;
  let hi = 1; // 100% a month is far above any permitted rate
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    if (pv(mid) > net) lo = mid; else hi = mid;
  }
  return Math.round(((lo + hi) / 2) * 12 * 10000);
}

export function kfsTermsHash(t: Omit<AgreementKfs, 'hash' | 'grievance' | 'warnings' | 'preferredEmiDay' | 'penalCharges'> & Partial<Pick<AgreementKfs, 'preferredEmiDay' | 'penalCharges'>>): string {
  const base: unknown[] = [
    t.version, t.agreementId, t.agreementVersionNumber, t.borrowerId, t.principalPaise, t.processingFeePaise,
    t.netDisbursedPaise, t.interestRateBps, t.aprBps, t.tenureMonths, t.monthlyEmiPaise, t.totalRepaymentPaise,
    t.coolingOffDays,
  ];
  // Phase 74: the EMI day and the penal-charge terms are part of what the borrower reads, so they are part of the hash.
  if (t.preferredEmiDay !== undefined || t.penalCharges !== undefined) {
    base.push(t.preferredEmiDay ?? null, t.penalCharges
      ? [t.penalCharges.policyVersion, t.penalCharges.status, t.penalCharges.perMissedInstalmentPaise, t.penalCharges.graceDays]
      : null);
  }
  const canonical = JSON.stringify(base);
  return createHash('sha256').update(canonical).digest('hex');
}

export async function buildAgreementKfs(agreementId: string, dbClient?: any): Promise<AgreementKfs | null> {
  if (!/^\d+$/.test(String(agreementId))) return null;
  const db = dbClient || (await PostgresConnectionManager.getClient());
  const a = (await db.query(
    `SELECT id, agreement_number, current_version_number, borrower_id, principal_amount_paise, interest_rate_bps,
            tenure_months, monthly_emi_paise, total_repayment_paise, origination_fee_paise, participating_lenders_count
       FROM p2p_loan_agreements WHERE id = $1;`,
    [String(agreementId)]
  )).rows[0];
  if (!a) return null;
  const principal = BigInt(a.principal_amount_paise);
  const fee = BigInt(a.origination_fee_paise || 0);
  const emi = BigInt(a.monthly_emi_paise);
  const tenure = Number(a.tenure_months);
  const totalRepayment = BigInt(a.total_repayment_paise);
  const totalInterest = totalRepayment - principal;
  const rateBps = Number(a.interest_rate_bps);
  const aprBps = fee === 0n ? rateBps : computeAprBps(principal - fee, emi, tenure, rateBps);
  let preferredEmiDay: number | null = null;
  if (await hasPhase74Schema(db)) {
    const pr = (await db.query(
      `SELECT lr.preferred_emi_day FROM p2p_loan_agreements a JOIN borrower_loan_requests lr ON lr.id = a.loan_request_id WHERE a.id = $1;`,
      [String(a.id)]
    )).rows[0];
    preferredEmiDay = pr?.preferred_emi_day == null ? null : Number(pr.preferred_emi_day);
  }
  const terms = {
    version: KFS_VERSION,
    agreementId: String(a.id),
    agreementNumber: a.agreement_number,
    agreementVersionNumber: Number(a.current_version_number),
    borrowerId: String(a.borrower_id),
    principalPaise: principal.toString(),
    processingFeePaise: fee.toString(),
    netDisbursedPaise: (principal - fee).toString(),
    interestRateBps: rateBps,
    aprBps,
    tenureMonths: tenure,
    numberOfInstalments: tenure,
    monthlyEmiPaise: emi.toString(),
    totalInterestPaise: totalInterest.toString(),
    totalCostOfCreditPaise: (totalInterest + fee).toString(),
    totalRepaymentPaise: totalRepayment.toString(),
    participatingLenders: Number(a.participating_lenders_count),
    coolingOffDays: COOLING_OFF_DAYS,
    preferredEmiDay,
    penalCharges: penalChargeDisclosure(),
  };
  const g = await GrievanceRedressalService.getGovernanceConfig(db);
  const configured = g.configStatus === 'CONFIGURED';
  return {
    ...terms,
    hash: kfsTermsHash(terms),
    // Never show placeholder contact details as if they were real.
    grievance: configured
      ? { configured: true, name: g.officerName, email: g.email || null, telephone: g.telephone || null }
      : { configured: false, name: 'To be appointed', email: null, telephone: null },
    warnings: [
      'Bankscart is a platform: the money comes from the individual lenders named in your agreement, not from Bankscart.',
      `You can exit this loan within ${COOLING_OFF_DAYS} days of disbursement by repaying the principal and the proportionate APR for the days used, with no penalty.`,
      `Late payment: ${terms.penalCharges.summary} ${terms.penalCharges.notice} Paying late can also affect your credit record.`,
      ...(preferredEmiDay
        ? [`Your EMIs fall on day ${preferredEmiDay} of each month. The first EMI is on that day in the first month at least ${MIN_DAYS_TO_FIRST_EMI} days after the loan is paid out.`]
        : []),
    ],
  };
}

export async function recordKfsAcknowledgement(p: {
  agreementId: string; borrowerParticipantId: string; authUserId: number; kfsHash: string; ipAddress?: string; userAgent?: string;
}, dbClient?: any) {
  const db = dbClient || (await PostgresConnectionManager.getClient());
  const kfs = await buildAgreementKfs(p.agreementId, db);
  if (!kfs) throw new Error(`AGREEMENT_NOT_FOUND: ${p.agreementId}`);
  if (kfs.borrowerId !== String(p.borrowerParticipantId)) throw new Error('AGREEMENT_NOT_FOUND: not your agreement.');
  if (typeof p.kfsHash !== 'string' || p.kfsHash !== kfs.hash) {
    throw new Error('KFS_CHANGED: the Key Fact Statement has changed since you opened it. Read the updated one before signing.');
  }
  return (await db.query(
    `INSERT INTO p2p_kfs_acknowledgements (agreement_id, agreement_version_number, borrower_id, auth_user_id, kfs_version, kfs_hash, ip_address, user_agent)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (agreement_id, agreement_version_number, borrower_id)
     DO UPDATE SET kfs_hash = EXCLUDED.kfs_hash, kfs_version = EXCLUDED.kfs_version, auth_user_id = EXCLUDED.auth_user_id,
                   acknowledged_at = CURRENT_TIMESTAMP, ip_address = EXCLUDED.ip_address, user_agent = EXCLUDED.user_agent
     RETURNING id, agreement_id, agreement_version_number, kfs_version, kfs_hash, acknowledged_at;`,
    [kfs.agreementId, kfs.agreementVersionNumber, kfs.borrowerId, p.authUserId, kfs.version, kfs.hash,
     (p.ipAddress || '').slice(0, 64) || null, (p.userAgent || '').slice(0, 300) || null]
  )).rows[0];
}
