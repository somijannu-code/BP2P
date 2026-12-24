// Phase 91: what a borrower can tell us about trouble paying, and what it does not change. Safe for the browser.
export const PAYMENT_HELP_REASONS = {
  LOST_JOB: 'I lost my job', LOWER_INCOME: 'My income is lower than before', ILLNESS: 'Illness or an accident',
  FAMILY_EMERGENCY: 'A family emergency', BUSINESS_SLOW: 'My business is slow', OTHER: 'Something else',
} as const;
export type PaymentHelpReason = keyof typeof PAYMENT_HELP_REASONS;

/** Shown before and after a request. True until the Board approves a restructuring policy; there is none today. */
export const PAYMENT_HELP_UNCHANGED = [
  'Your EMI dates and amounts stay the same.',
  'Any charges and your repayment record carry on as usual.',
  'We cannot change or pause a loan today. That needs a policy approved by our Board, and there is none yet.',
] as const;
export const PAYMENT_HELP_WE_DO = 'A person on our team reads your message, answers it here, and agrees with you how and when to contact you.';

export const PAYMENT_HELP_VIEW_ROLES = ['ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'COLLECTIONS', 'COMPLIANCE', 'GRO', 'AUDITOR'] as const;
export const PAYMENT_HELP_WORK_ROLES = ['ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'COLLECTIONS'] as const;
/** Borrowers may be contacted between these India times only (RBI recovery-agent rules). */
export const CONTACT_HOURS = '8 am and 7 pm';
