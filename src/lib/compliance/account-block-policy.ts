// Phase 92: customer account blocks — levels, reasons and wording. Pure data, shared by staff screens and the server.

export type BlockLevel = 'NO_NEW_BUSINESS' | 'NO_SIGN_IN';

export const BLOCK_LEVELS: Record<BlockLevel, { label: string; stops: string }> = {
  NO_NEW_BUSINESS: {
    label: 'No new business',
    stops: 'The customer can still sign in, repay, see statements, complain and ask for their data. New loan requests, commitments, listings, agreements, payouts of new loans and contact or bank changes stop.',
  },
  NO_SIGN_IN: {
    label: 'No sign-in',
    stops: 'All new business stops, and the customer is signed out and cannot sign in. Your team must then send statements, take complaints and answer data requests another way.',
  },
};

/** What no block ever stops, whatever its level. */
export const NEVER_STOPPED = 'A block never stops EMIs being received, repayments reaching lenders, refunds, a cooling-off exit already asked for, complaints or data requests.';

export type BlockCategory =
  | 'CUSTOMER_ASKED' | 'ACCOUNT_TAKEOVER' | 'IDENTITY_CONCERN' | 'DECEASED' | 'OTHER' | 'SUSPICIOUS_ACTIVITY' | 'AUTHORITY_ORDER';

export const BLOCK_CATEGORIES: Record<BlockCategory, string> = {
  CUSTOMER_ASKED: 'The customer asked for it',
  ACCOUNT_TAKEOVER: 'Someone else may be using the account',
  IDENTITY_CONCERN: 'A problem with identity or KYC details',
  DECEASED: 'The customer is reported to have died',
  SUSPICIOUS_ACTIVITY: 'Suspicious activity',
  AUTHORITY_ORDER: 'Order from a court or authority',
  OTHER: 'Something else',
};

/** Telling the customer about these can be an offence ("tipping off"). Only compliance, administrators and auditors see them. */
export const RESTRICTED_CATEGORIES: readonly string[] = ['SUSPICIOUS_ACTIVITY', 'AUTHORITY_ORDER'];
export const isRestrictedCategory = (c: unknown): boolean => RESTRICTED_CATEGORIES.includes(String(c));

export const TIPPING_OFF_WARNING =
  'Do not tell the customer, or anyone outside compliance, about this reason. Telling a customer that suspicious activity was reported or is being looked at can be an offence. The customer sees the same neutral message as for every other block.';

export const BLOCK_ROLES: readonly string[] = ['ADMIN', 'COMPLIANCE', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER'];

/** The only wording customers ever see. It is the same for every reason, so it cannot hint at one. */
export const CUSTOMER_PAUSED_MESSAGE =
  "This can't go ahead because some actions on your account are paused. You can still repay, see your statements and raise a complaint. Please contact us from Support.";
export const CUSTOMER_SIGN_IN_MESSAGE =
  "You can't sign in at the moment. Please contact us using the details in the Help centre. Payments already due carry on as usual.";
