// Phase 90: the policy check in plain words for the underwriting page. The rules themselves are in rule-engine.ts;
// this only says what each one asked and what it found. Unknown rules fall back to their own name.

export interface PlainRule { id: string; title: string; passed: boolean; found: string; needed: string | null; required: boolean }

const TITLES: Record<string, string> = {
  'R-STAT-001': 'All P2P loans together stay within ₹10,00,000 (RBI limit)',
  'R-POL-001': 'The amount is within our own maximum for one loan',
  'R-STAT-001-DECL': 'The borrower declared their loans on other P2P platforms',
  'R-STAT-002': 'The loan runs for 36 months or less (RBI limit)',
  'R-KYC-001': 'Identity is checked',
  'R-KYC-002': 'The bank account is confirmed as the borrower\u2019s own',
  'R-INC-001': 'Monthly income is high enough',
  'R-INC-002': 'Staff have checked the income from documents',
  'R-EMP-001': 'Long enough in the same work',
  'R-AFF-001': 'Existing EMIs are not too large a share of income',
  'R-AFF-002': 'All EMIs, with this loan, are not too large a share of income',
  'R-AFF-003': 'Enough money is left each month after costs and EMIs',
};
const VALUES: Record<string, string> = {
  VERIFIED: 'Checked', PENDING_OR_FAILED: 'Not checked yet', CERTIFIED_BY_BORROWER: 'Declared', PENDING_DECLARATION: 'Not declared yet',
  SELF_DECLARED: 'Declared by the borrower, not checked', UNVERIFIED: 'Not checked', REJECTED: 'Not accepted',
  DOCUMENT_VERIFIED: 'Checked from documents', BANK_STATEMENT_VERIFIED: 'Checked from a bank statement', DOCUMENT_OR_BANK_STATEMENT_VERIFIED: 'Checked from documents',
};
/** Rules where the limit is a ceiling; the others ask for at least the threshold. */
const CEILING = new Set(['R-STAT-001', 'R-POL-001', 'R-STAT-002', 'R-AFF-001', 'R-AFF-002']);
const YES_NO = new Set(['R-STAT-001-DECL', 'R-KYC-001', 'R-KYC-002', 'R-INC-002']);

const say = (v: unknown) => VALUES[String(v)] ?? String(v ?? 'Not known');

export function plainRules(rules: any[]): PlainRule[] {
  return (Array.isArray(rules) ? rules : []).filter((r) => r && r.ruleId).map((r) => ({
    id: String(r.ruleId),
    title: TITLES[r.ruleId] ?? String(r.name || r.ruleId),
    passed: Boolean(r.passed),
    found: say(r.actualValue),
    needed: YES_NO.has(r.ruleId) || r.thresholdValue === undefined ? null : `${CEILING.has(r.ruleId) ? 'At most' : 'At least'} ${say(r.thresholdValue)}`,
    required: Boolean(r.isKnockout),
  }));
}

/** What the whole check says, in one sentence. */
export function plainRecommendation(code: string | null | undefined): string {
  switch (code) {
    case 'APPROVE_RECOMMENDATION': return 'Meets our policy';
    case 'DECLINE_RECOMMENDATION': return 'Does not meet our policy';
    case 'INELIGIBLE': return 'Breaks a hard limit';
    case 'REQUEST_MORE_INFORMATION': return 'Something is still missing';
    case 'MANUAL_REVIEW_REQUIRED': return 'Borderline: a person should look closely';
    case 'ASSESSMENT_INCOMPLETE': return 'Cannot be judged yet: details are missing';
    default: return 'Not run yet';
  }
}
