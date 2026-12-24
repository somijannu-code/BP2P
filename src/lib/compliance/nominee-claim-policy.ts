// Phase 91: words and rules for nominee claims. Safe for the browser. The document list and the legal steps are a
// draft: they need approval by the Board and a lawyer before anyone relies on them.
export const NOMINEE_DOCUMENTS = {
  DEATH_CERTIFICATE: 'Death certificate',
  CLAIMANT_IDENTITY: "Claimant's identity proof",
  RELATIONSHIP_PROOF: 'Proof of relationship to the lender',
  CLAIM_LETTER: 'Signed letter asking for the claim',
  LEGAL_HEIR_OR_SUCCESSION: 'Legal heir or succession certificate, or a will',
} as const;
export type NomineeDocument = keyof typeof NOMINEE_DOCUMENTS;

export const CLAIM_STATUS_LABEL: Record<string, string> = { RECEIVED: 'Received', UNDER_REVIEW: 'Under review', ACCEPTED: 'Accepted', REJECTED: 'Rejected' };

export const NOMINEE_DRAFT_NOTICE = 'Draft: awaiting Board and legal approval.';
/** What a person still has to do after a claim is accepted. Nothing here happens in the system. */
export const NOMINEE_STEPS_AFTER_ACCEPTANCE = [
  'Ask a lawyer who is entitled to the loans and money. A nominee is not always the legal owner: the heirs or a will may decide.',
  'Get the original documents checked and keep copies on the case file.',
  'Get written instructions, approved by Compliance, for the loans still running and for repayments that arrive later.',
  'Tell the escrow trustee, and agree in writing how any payment will be made and to whom.',
  'Verify the identity and bank account of whoever is to be paid before anything is paid.',
] as const;
export const NOMINEE_NOT_DONE = 'Accepting a claim records the decision only. It does not move money, change who owns a loan, or change any bank account.';

export const NOMINEE_VIEW_ROLES = ['ADMIN', 'COMPLIANCE', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'GRO', 'AUDITOR'] as const;
export const NOMINEE_RECORD_ROLES = ['ADMIN', 'COMPLIANCE', 'OPERATIONS', 'OPERATIONS_MAKER', 'GRO'] as const;
export const NOMINEE_DECIDE_ROLES = ['ADMIN', 'COMPLIANCE', 'OPERATIONS_CHECKER'] as const;

/** The claimant's papers are identity documents: the same care as customers' KYC files. Others see only that a file is there. */
export const NOMINEE_FILE_ROLES = ['ADMIN', 'COMPLIANCE', 'OPERATIONS_CHECKER'] as const;

export type NomineeMatch = 'MATCH' | 'DIFFERENT' | 'NOT_ON_FILE';
const plain = (v: string) => v.normalize('NFKC').toLowerCase().replace(/\b(mr|mrs|ms|smt|shri|dr)\b\.?/g, ' ').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
const digits = (v: string) => v.replace(/\D/g, '').slice(-10);

function compare(kind: 'text' | 'contact', given: string, stored: string | null | undefined): NomineeMatch {
  const s = String(stored || '').trim();
  if (!s) return 'NOT_ON_FILE';
  if (kind === 'contact' && digits(given).length === 10 && digits(s).length === 10) return digits(given) === digits(s) ? 'MATCH' : 'DIFFERENT';
  return plain(given) === plain(s) ? 'MATCH' : 'DIFFERENT';
}
export interface NomineeDetails { name: string | null; relationship: string | null; contact: string | null }
export function compareNominee(claimant: { name: string; relationship: string; contact: string }, onFile: NomineeDetails) {
  return {
    name: compare('text', claimant.name, onFile.name),
    relationship: compare('text', claimant.relationship, onFile.relationship),
    contact: compare('contact', claimant.contact, onFile.contact),
  };
}
