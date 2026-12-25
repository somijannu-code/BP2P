// =============================================================================
// Phase 73: loan-journey notifications for borrowers and lenders.
// - One entry point, `notify(event, recipients, data)`, called AFTER the business transaction has
//   committed. It never throws: a notification problem must never undo or block the action itself.
// - Writes an in-app notification (deduplicated per recipient + event + entity via event_key) and,
//   when an email provider is configured and the address is verified, a short email through
//   NotificationProviderService (masked audit log, idempotency key, rate limits).
// - Respects notification preferences: mandatory categories always go; optional ones follow the
//   customer's per-channel choice.
// - Plain language. No full PAN, Aadhaar or account numbers, no personal data in logs.
// =============================================================================

import { formatIndiaDate } from '@/lib/ui/format';
import { PostgresConnectionManager, type DatabaseClient } from '@/db/client';
import { getAppConfig } from '@/config/environment';
import { NotificationProviderService, resolveEmailTransport } from '@/lib/notifications/provider';
import { shouldSend } from '@/lib/notifications/preferences';
import { StructuredLogger } from '@/lib/infra/structured-logger';
import { LIFECYCLE_TEMPLATES_HI, EMAIL_FOOTER_HI } from '@/lib/notifications/lifecycle-hi';
import { isMonth, monthLabel } from '@/lib/time/month';
import { sendPush } from '@/lib/notifications/web-push/service';
import { languageForParticipant } from '@/lib/i18n/preference';

export type LifecycleEvent =
  // borrower
  | 'REQUEST_SUBMITTED'
  | 'INFO_REQUESTED'
  | 'REQUEST_RETURNED'
  | 'REQUEST_APPROVED'
  | 'REQUEST_DECLINED'
  | 'LISTING_PUBLISHED'
  | 'BORROWER_FULLY_FUNDED'
  | 'BORROWER_AGREEMENT_READY'
  | 'BORROWER_LOAN_DISBURSED'
  | 'EMI_RECEIVED'
  | 'EMI_DUE_SOON'
  | 'EMI_DUE_TODAY'
  | 'BORROWER_LOAN_CLOSED'
  | 'BORROWER_COOLING_OFF_CLOSED'
  | 'LISTING_EXPIRED'
  | 'LISTING_DEADLINE_EXTENDED'
  // lender
  | 'COMMITMENT_RECORDED'
  | 'LENDER_FULLY_FUNDED'
  | 'LENDER_AGREEMENT_READY'
  | 'PAYIN_REQUESTED'
  | 'PAYIN_DUE_TODAY'
  | 'LENDER_LOAN_DISBURSED'
  | 'REPAYMENT_PAID_OUT'
  | 'PAYIN_REFUNDED'
  | 'LOAN_OVERDUE'
  | 'LOAN_NPA'
  | 'LENDER_LOAN_CLOSED'
  | 'LENDER_COOLING_OFF_REPAID'
  | 'COMMITMENT_LAPSED'
  | 'LENDER_LOAN_WRITTEN_OFF'
  | 'LENDER_LISTING_EXTENDED'
  // lender: saved-search alert (Phase 84; information only, the lender still chooses)
  | 'LISTING_MATCHES_SEARCH'
  // account security (Phase 84; both roles, always sent)
  | 'PASSWORD_CHANGED'
  | 'TWO_STEP_ENABLED'
  | 'TWO_STEP_DISABLED'
  | 'NEW_DEVICE_SIGN_IN'
  // contact and bank changes (Phase 89B; always sent)
  | 'EMAIL_CHANGED'
  | 'MOBILE_CHANGED'
  | 'BANK_CHANGE_REQUESTED'
  | 'BANK_CHANGE_ACTIVE'
  | 'BANK_CHANGE_CANCELLED'
  // monthly lender statement (Phase 94; optional category PERIODIC_SUMMARIES)
  | 'MONTHLY_STATEMENT_READY'
  // grievances (Phase 89 A9; mandatory category GRIEVANCE)
  | 'GRIEVANCE_ACKNOWLEDGED'
  | 'GRIEVANCE_RESOLVED'
  | 'GRIEVANCE_REOPENED'
  // Phase 91: the rest of a complaint, and payment-help requests (both roles / borrower)
  | 'GRIEVANCE_RECEIVED'
  | 'GRIEVANCE_ESCALATED'
  | 'PAYMENT_HELP_RECEIVED'
  | 'PAYMENT_HELP_UPDATE'
  // account blocks (Phase 92; always sent; the same neutral words whatever the reason)
  | 'ACCOUNT_ACTIONS_PAUSED'
  | 'ACCOUNT_SIGN_IN_PAUSED'
  | 'ACCOUNT_RESTORED'
  // KYC refresh (Phase 93; both roles, always sent)
  | 'KYC_REFRESH_DUE_SOON'
  | 'KYC_REFRESH_DUE'
  | 'KYC_REFRESH_OVERDUE'
  | 'GRIEVANCE_REPLIED';

export interface LifecycleData {
  /** Identifies the thing the event is about, e.g. "agreement:12" or "installment:40:due-soon". Used for de-duplication. */
  entityKey: string;
  /** Short public reference shown to the customer (agreement number, listing code). Never a PAN or account number. */
  reference?: string | null;
  amountPaise?: string | number | bigint | null;
  dueDate?: string | null;
  daysPastDue?: number | null;
  /** Overrides the default link for the event. Must be a relative app path. */
  actionUrl?: string | null;
}

/** in_app_notifications.category values (widened in migration 059). */
type InAppCategory = 'APPLICATION' | 'UNDERWRITING' | 'MARKETPLACE' | 'INVESTMENT' | 'AGREEMENT' | 'FUNDING' | 'REPAYMENT' | 'SERVICING' | 'COMPLIANCE' | 'SECURITY';

interface Template {
  inApp: InAppCategory;
  pref: string; // NotificationPreferenceService category code
  url: string;
  title: (d: LifecycleData) => string;
  body: (d: LifecycleData) => string;
}

export function formatRupees(paise: LifecycleData['amountPaise']): string {
  if (paise === null || paise === undefined || paise === '') return '';
  let p: bigint;
  try { p = BigInt(String(paise).split('.')[0]); } catch { return ''; }
  const neg = p < BigInt(0);
  if (neg) p = -p;
  const rupees = p / BigInt(100);
  const rem = Number(p % BigInt(100));
  const r = rupees.toString();
  // Indian digit grouping: last 3, then pairs.
  const head = r.slice(0, -3);
  const tail = r.slice(-3);
  const grouped = head ? `${head.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${tail}` : tail;
  return `${neg ? '-' : ''}₹${grouped}${rem ? `.${String(rem).padStart(2, '0')}` : ''}`;
}

const ref = (d: LifecycleData) => (d.reference ? ` ${d.reference}` : '');
const amt = (d: LifecycleData) => { const a = formatRupees(d.amountPaise); return a ? ` of ${a}` : ''; };
const due = (d: LifecycleData) => (d.dueDate ? ` by ${d.dueDate}` : '');

export const LIFECYCLE_TEMPLATES: Record<LifecycleEvent, Template> = {
  REQUEST_SUBMITTED: { inApp: 'APPLICATION', pref: 'KYC_AND_ONBOARDING', url: '/borrower/applications', title: () => 'Loan request submitted', body: (d) => `We have received your loan request${ref(d)}${amt(d)}. Our team will review it and let you know the outcome.` },
  INFO_REQUESTED: { inApp: 'APPLICATION', pref: 'KYC_AND_ONBOARDING', url: '/borrower/applications', title: () => 'We need a little more information', body: (d) => `Our team has a question about your loan request${ref(d)}. Please open it and reply so we can continue the review.` },
  REQUEST_RETURNED: { inApp: 'APPLICATION', pref: 'KYC_AND_ONBOARDING', url: '/borrower/applications', title: () => 'Your loan request needs changes', body: (d) => `Your loan request${ref(d)} was returned with notes. Please update it and submit it again.` },
  REQUEST_APPROVED: { inApp: 'UNDERWRITING', pref: 'KYC_AND_ONBOARDING', url: '/borrower/applications', title: () => 'Loan request approved', body: (d) => `Good news: your loan request${ref(d)} is approved. Next, it will be listed so lenders can choose to fund it.` },
  REQUEST_DECLINED: { inApp: 'UNDERWRITING', pref: 'KYC_AND_ONBOARDING', url: '/borrower/applications', title: () => 'Loan request not approved', body: (d) => `We are unable to approve your loan request${ref(d)} at this time. You can see the reason in your application.` },
  LISTING_PUBLISHED: { inApp: 'MARKETPLACE', pref: 'KYC_AND_ONBOARDING', url: '/borrower/applications', title: () => 'Your loan is now listed', body: (d) => `Your loan${ref(d)} is now visible to lenders. Each lender decides for themselves whether to fund it; we will tell you when it is fully funded.` },
  BORROWER_FULLY_FUNDED: { inApp: 'FUNDING', pref: 'DISBURSEMENT', url: '/borrower/applications', title: () => 'Your loan is fully funded', body: (d) => `Lenders have committed the full amount for your loan${ref(d)}. Your loan agreement will be prepared next.` },
  BORROWER_AGREEMENT_READY: { inApp: 'AGREEMENT', pref: 'AGREEMENTS', url: '/borrower/agreements', title: () => 'Your loan agreement is ready to sign', body: (d) => `Please read and accept your loan agreement${ref(d)}${due(d)}. Check the Key Fact Statement for the full cost of the loan before you accept.` },
  BORROWER_LOAN_DISBURSED: { inApp: 'FUNDING', pref: 'DISBURSEMENT', url: '/borrower/loans', title: () => 'Loan amount paid to your bank account', body: (d) => `Your loan${ref(d)}${amt(d)} has been paid to your verified bank account. Your repayment schedule is in My loans.` },
  EMI_RECEIVED: { inApp: 'REPAYMENT', pref: 'REPAYMENTS', url: '/borrower/loans', title: () => 'Payment received', body: (d) => `We have received your payment${amt(d)} for loan${ref(d)}. Thank you.` },
  EMI_DUE_SOON: { inApp: 'REPAYMENT', pref: 'REPAYMENTS', url: '/borrower/repayments', title: () => 'EMI due soon', body: (d) => `Your EMI${amt(d)} for loan${ref(d)} is due on ${d.dueDate || 'the due date'}. Paying on time keeps your credit record healthy.` },
  EMI_DUE_TODAY: { inApp: 'REPAYMENT', pref: 'REPAYMENTS', url: '/borrower/repayments', title: () => 'EMI due today', body: (d) => `Your EMI${amt(d)} for loan${ref(d)} is due today. Please pay today to avoid late charges.` },
  BORROWER_LOAN_CLOSED: { inApp: 'SERVICING', pref: 'REPAYMENTS', url: '/borrower/loans', title: () => 'Loan closed — no-dues certificate ready', body: (d) => `Your loan${ref(d)} is fully repaid and closed. Your no-dues certificate is ready to view in My loans.` },
  BORROWER_COOLING_OFF_CLOSED: { inApp: 'SERVICING', pref: 'REPAYMENTS', url: '/borrower/loans', title: () => 'Loan closed after your cooling-off exit', body: (d) => `Your exit from loan${ref(d)} is complete and the loan is closed. Your no-dues certificate is ready to view in My loans.` },

  LISTING_EXPIRED: { inApp: 'MARKETPLACE', pref: 'KYC_AND_ONBOARDING', url: '/borrower/applications', title: () => 'Your listing closed before it was fully funded', body: (d) => `Lenders committed less than the full amount for your loan${ref(d)} before funding closed, so the listing has closed. No money was taken from anyone. You can contact support about applying again.` },

  LISTING_DEADLINE_EXTENDED: { inApp: 'MARKETPLACE', pref: 'KYC_AND_ONBOARDING', url: '/borrower/applications', title: () => 'More time to fund your loan', body: (d) => `Your loan${ref(d)} is not fully funded yet, so lenders now have until ${d.dueDate || 'the new date'} to choose it. Nothing else changes, and no money is taken until the loan is fully funded and signed.` },

  COMMITMENT_RECORDED: { inApp: 'INVESTMENT', pref: 'DISBURSEMENT', url: '/lender/commitments', title: () => 'Commitment recorded', body: (d) => `Your commitment${amt(d)} to loan${ref(d)} is recorded. You will be asked to pay it in only if the loan is fully funded and the agreement is signed.` },
  LENDER_FULLY_FUNDED: { inApp: 'FUNDING', pref: 'DISBURSEMENT', url: '/lender/investments', title: () => 'A loan you chose is fully funded', body: (d) => `Loan${ref(d)} has reached its full amount. The loan agreement will be sent to you to accept.` },
  LENDER_AGREEMENT_READY: { inApp: 'AGREEMENT', pref: 'AGREEMENTS', url: '/lender/agreements', title: () => 'Loan agreement ready to accept', body: (d) => `The agreement for loan${ref(d)} is ready. Please read and accept it${due(d)}.` },
  PAYIN_REQUESTED: { inApp: 'FUNDING', pref: 'DISBURSEMENT', url: '/lender', title: () => 'Please pay in your committed amount', body: (d) => `Loan${ref(d)} is ready to be paid out. Please pay ${formatRupees(d.amountPaise) || 'your amount'} into the escrow account${due(d)}. If the loan does not go ahead, the money is returned to you.` },
  PAYIN_DUE_TODAY: { inApp: 'FUNDING', pref: 'DISBURSEMENT', url: '/lender', title: () => 'Pay-in due today', body: (d) => `Your pay-in${amt(d)} for loan${ref(d)} is due today. If it is not received, your commitment may lapse.` },
  LENDER_LOAN_DISBURSED: { inApp: 'FUNDING', pref: 'DISBURSEMENT', url: '/lender/investments', title: () => 'Loan paid out to the borrower', body: (d) => `Loan${ref(d)} has been paid out to the borrower. Your share${amt(d)} is now active and repayments will follow the schedule.` },
  REPAYMENT_PAID_OUT: { inApp: 'REPAYMENT', pref: 'REPAYMENTS', url: '/lender/repayments', title: () => 'Repayment paid out to you', body: (d) => `We have paid${amt(d)} to your bank account from a repayment on loan${ref(d)}.` },
  PAYIN_REFUNDED: { inApp: 'FUNDING', pref: 'DISBURSEMENT', url: '/lender', title: () => 'Your money has been returned', body: (d) => `Your pay-in${amt(d)} for loan${ref(d)} was not used and has been returned to your bank account.` },
  LOAN_OVERDUE: { inApp: 'SERVICING', pref: 'REPAYMENTS', url: '/lender/investments', title: () => 'A borrower is behind on payments', body: (d) => `The borrower on loan${ref(d)} has missed a payment${d.daysPastDue ? ` (${d.daysPastDue} days overdue)` : ''}. We are following up. Your capital is at risk; losses are borne by lenders.` },
  LOAN_NPA: { inApp: 'SERVICING', pref: 'REPAYMENTS', url: '/lender/investments', title: () => 'Loan classified as non-performing', body: (d) => `Loan${ref(d)} is now more than 90 days overdue and is classified as non-performing. Recovery continues; losses, if any, are borne by lenders.` },
  LENDER_LOAN_CLOSED: { inApp: 'SERVICING', pref: 'REPAYMENTS', url: '/lender/investments', title: () => 'Loan fully repaid and closed', body: (d) => `Loan${ref(d)} has been fully repaid and closed.` },
  COMMITMENT_LAPSED: { inApp: 'INVESTMENT', pref: 'DISBURSEMENT', url: '/lender/commitments', title: () => 'A loan you chose was not fully funded', body: (d) => `Loan${ref(d)} did not reach its full amount before funding closed, so your commitment${amt(d)} has lapsed. No money was taken from you, so there is nothing to refund.` },
  LENDER_COOLING_OFF_REPAID: { inApp: 'REPAYMENT', pref: 'REPAYMENTS', url: '/lender/investments', title: () => 'Borrower exited the loan — your money is returned', body: (d) => `The borrower left loan${ref(d)} within the cooling-off period. We have paid${amt(d)} to your bank account: your principal plus interest for the days the loan ran. The loan is now closed.` },
  LENDER_LISTING_EXTENDED: { inApp: 'INVESTMENT', pref: 'DISBURSEMENT', url: '/lender/commitments', title: () => 'Funding deadline extended on a loan you chose', body: (d) => `Loan${ref(d)} now stays open for funding until ${d.dueDate || 'the new date'}. Your commitment stays as it is; you will be asked to pay in only if the loan is fully funded and the agreement is signed.` },
  LISTING_MATCHES_SEARCH: { inApp: 'MARKETPLACE', pref: 'NEW_LISTING_ALERTS', url: '/lender/marketplace', title: () => 'A new listing matches your saved search', body: (d) => `Listing${ref(d)} matches a search you saved. Open it to read the details and the risk disclosure; nothing is invested unless you choose it and confirm.` },
  PASSWORD_CHANGED: { inApp: 'SECURITY', pref: 'ACCOUNT_SECURITY', url: '/borrower/settings', title: () => 'Your password was changed', body: () => 'Your Bankscart password was just changed and your other devices were signed out. If this was not you, reset your password now and contact support.' },
  TWO_STEP_ENABLED: { inApp: 'SECURITY', pref: 'ACCOUNT_SECURITY', url: '/borrower/settings', title: () => 'Two-step sign-in is on', body: () => 'From now on, signing in needs your password and a code from your authenticator app. If this was not you, contact support now.' },
  TWO_STEP_DISABLED: { inApp: 'SECURITY', pref: 'ACCOUNT_SECURITY', url: '/borrower/settings', title: () => 'Two-step sign-in was turned off', body: () => 'Signing in now needs only your password. If this was not you, reset your password now and contact support.' },
  NEW_DEVICE_SIGN_IN: { inApp: 'SECURITY', pref: 'ACCOUNT_SECURITY', url: '/borrower/settings', title: () => 'New sign-in to your account', body: (d) => `Your account was signed in from a device not used recently${d.reference ? ` (${d.reference})` : ''}. If this was you, you need do nothing. If not, change your password and sign out other devices in Settings.` },
  EMAIL_CHANGED: { inApp: 'SECURITY', pref: 'ACCOUNT_SECURITY', url: '/borrower/profile', title: () => 'Your sign-in email was changed', body: (d) => `You now sign in with ${d.reference || 'your new email'}. Your other devices were signed out. If this was not you, contact support now.` },
  MOBILE_CHANGED: { inApp: 'SECURITY', pref: 'ACCOUNT_SECURITY', url: '/borrower/profile', title: () => 'Your mobile number is confirmed', body: (d) => `The mobile number on your account is now ${d.reference || 'the one you confirmed'}. If this was not you, change your password and contact support now.` },
  BANK_CHANGE_REQUESTED: { inApp: 'SECURITY', pref: 'ACCOUNT_SECURITY', url: '/borrower/profile', title: () => 'You asked to change your bank account', body: (d) => `The account ending ${d.reference || ''} will be used for your payments from ${d.dueDate || '24 hours from now'}. Until then we keep using your current account. If this was not you, cancel it in your profile and change your password.` },
  BANK_CHANGE_ACTIVE: { inApp: 'SECURITY', pref: 'ACCOUNT_SECURITY', url: '/borrower/profile', title: () => 'Your new bank account is in use', body: (d) => `Your payments now use the bank account ending ${d.reference || ''}. If this was not you, contact support now.` },
  BANK_CHANGE_CANCELLED: { inApp: 'SECURITY', pref: 'ACCOUNT_SECURITY', url: '/borrower/profile', title: () => 'Bank account change cancelled', body: (d) => `The account ending ${d.reference || ''} will not be used. Your current bank account stays the same.` },
  GRIEVANCE_ACKNOWLEDGED: { inApp: 'COMPLIANCE', pref: 'GRIEVANCE', url: '/borrower/support', title: () => 'We are reviewing your complaint', body: (d) => `Your complaint${ref(d)} has been acknowledged by our grievance team and is now under review. We will update you when it is resolved.` },
  GRIEVANCE_RESOLVED: { inApp: 'COMPLIANCE', pref: 'GRIEVANCE', url: '/borrower/support', title: () => 'Update on your complaint — resolved', body: (d) => `Your complaint${ref(d)} has been marked resolved. Open Support to read the resolution note or reopen the ticket if your issue is not solved.` },
  GRIEVANCE_RECEIVED: { inApp: 'COMPLIANCE', pref: 'GRIEVANCE', url: '/borrower/support', title: () => 'We have received your complaint', body: (d) => `Your complaint${ref(d)} is with our complaints team. We aim to acknowledge it within 48 hours and must resolve it within one month. You can follow it and add messages under Help and complaints.` },
  GRIEVANCE_ESCALATED: { inApp: 'COMPLIANCE', pref: 'GRIEVANCE', url: '/borrower/support', title: () => 'Your complaint has been escalated', body: (d) => `Your complaint${ref(d)} has been passed to a senior person for review. The date by which we must resolve it has not changed.` },
  PAYMENT_HELP_RECEIVED: { inApp: 'SERVICING', pref: 'REPAYMENTS', url: '/borrower/repayments', title: () => 'We have your message about trouble paying', body: (d) => `We have received your request${ref(d)} and our team will read it. Your EMI dates, amounts and charges stay the same for now.` },
  PAYMENT_HELP_UPDATE: { inApp: 'SERVICING', pref: 'REPAYMENTS', url: '/borrower/repayments', title: () => 'Update on your request for help with payments', body: (d) => `There is an update on your request${ref(d)}. Open Repayments to read it and answer.` },
  GRIEVANCE_REOPENED: { inApp: 'COMPLIANCE', pref: 'GRIEVANCE', url: '/borrower/support', title: () => 'Your complaint has been reopened', body: (d) => `Your complaint${ref(d)} has been reopened for further review by our grievance team.` },
  ACCOUNT_ACTIONS_PAUSED: { inApp: 'SECURITY', pref: 'ACCOUNT_SECURITY', url: '/help', title: () => 'Some actions on your account are paused', body: () => 'You can still sign in, repay, see your statements and raise a complaint. New requests, new commitments and changes to your contact or bank details are paused for now. Please contact us from Support if you have a question.' },
  ACCOUNT_SIGN_IN_PAUSED: { inApp: 'SECURITY', pref: 'ACCOUNT_SECURITY', url: '/help', title: () => 'Sign-in to your account is paused', body: () => 'You cannot sign in to Bankscart for now. Payments already due carry on as usual. Please contact us using the details in the Help centre: we can send your statements, take a complaint or answer a request about your data.' },
  ACCOUNT_RESTORED: { inApp: 'SECURITY', pref: 'ACCOUNT_SECURITY', url: '/help', title: () => 'Your account is working normally again', body: () => 'Everything on your Bankscart account is available to you again. Thank you for your patience.' },
  KYC_REFRESH_DUE_SOON: { inApp: 'COMPLIANCE', pref: 'KYC_AND_ONBOARDING', url: '/borrower/kyc', title: () => 'Please check your details soon', body: (d) => `It is nearly time to check that your details are still right. Please do this by ${d.dueDate || 'the due date'}. If nothing has changed, it takes a minute.` },
  KYC_REFRESH_DUE: { inApp: 'COMPLIANCE', pref: 'KYC_AND_ONBOARDING', url: '/borrower/kyc', title: () => 'Please check your details now', body: (d) => `We need to check that your details are still right. This was due on ${d.dueDate || 'the due date'}. If nothing has changed, it takes a minute.` },
  KYC_REFRESH_OVERDUE: { inApp: 'COMPLIANCE', pref: 'KYC_AND_ONBOARDING', url: '/borrower/kyc', title: () => 'Reminder: please check your details', body: (d) => `We still need to check that your details are right. This was due on ${d.dueDate || 'the due date'}. Please open Identity check to confirm or update them.` },
  GRIEVANCE_REPLIED: { inApp: 'COMPLIANCE', pref: 'GRIEVANCE', url: '/borrower/support', title: () => 'New reply on your complaint', body: (d) => `Our grievance team replied to your complaint${ref(d)}. Open Support to read the message and respond.` },
  LENDER_LOAN_WRITTEN_OFF: { inApp: 'SERVICING', pref: 'REPAYMENTS', url: '/lender/investments', title: () => 'A loan you funded has been written off', body: (d) => `Loan${ref(d)} has been more than 90 days overdue and has been written off. Your unpaid share${amt(d)} is recorded as a loss. The borrower still owes this money: if anything is recovered later, your share will be paid to your bank account.` },
  // No figures in the title or the text: the email may be read on a locked screen.
  MONTHLY_STATEMENT_READY: { inApp: 'INVESTMENT', pref: 'PERIODIC_SUMMARIES', url: '/lender/transactions', title: () => 'Your monthly statement is ready', body: (d) => `Your statement${isMonth(d.reference) ? ` for ${monthLabel(d.reference)}` : ''} is ready. Open Statements to see it, or to download it as a PDF or a spreadsheet file.` },
};

export type NotifyOutcome = { recipientId: string; inApp: 'CREATED' | 'DUPLICATE' | 'SKIPPED_BY_PREFERENCE' | 'FAILED'; email: 'SENT' | 'NOT_CONFIGURED' | 'NO_VERIFIED_EMAIL' | 'SKIPPED_BY_PREFERENCE' | 'DUPLICATE' | 'FAILED' };

function safeActionUrl(url: string | null | undefined, fallback: string): string {
  const u = String(url || '').trim();
  return u.startsWith('/') && !u.startsWith('//') && u.length <= 255 ? u : fallback;
}

/** Lower-level delivery used by `notify` (and tests): one categorised message to one participant. */
export async function deliverNotification(db: DatabaseClient, p: {
  recipientId: string | number | bigint;
  eventKey: string;
  prefCategory: string;
  inAppCategory: InAppCategory;
  title: string;
  body: string;
  actionUrl: string;
  templateCode: string;
  /** Phase 75: recipient's language for the email footer (body/title already translated). */
  lang?: 'en' | 'hi';
}): Promise<NotifyOutcome> {
  const recipientId = String(p.recipientId);
  const out: NotifyOutcome = { recipientId, inApp: 'FAILED', email: 'FAILED' };
  const user = (await db.query<any>(
    `SELECT id, email, email_verified, role FROM auth_users
      WHERE participant_id = $1 AND role IN ('BORROWER', 'LENDER') AND status = 'ACTIVE'
      ORDER BY id ASC LIMIT 1;`,
    [recipientId]
  )).rows[0];
  const authUserId = user ? Number(user.id) : null;
  const allowed = async (ch: 'IN_APP' | 'EMAIL') => (authUserId ? shouldSend(authUserId, p.prefCategory, ch, db) : shouldSend(-1, p.prefCategory, ch, db));

  let isNew = false;
  try {
    if (await allowed('IN_APP')) {
      const r = await db.query<any>(
        `INSERT INTO in_app_notifications (recipient_id, title, message, category, action_url, event_key)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (recipient_id, event_key) WHERE event_key IS NOT NULL DO NOTHING
         RETURNING id;`,
        [recipientId, p.title.slice(0, 150), p.body, p.inAppCategory, p.actionUrl, p.eventKey.slice(0, 200)]
      );
      isNew = r.rows.length > 0;
      out.inApp = isNew ? 'CREATED' : 'DUPLICATE';
    } else {
      out.inApp = 'SKIPPED_BY_PREFERENCE';
      isNew = true; // email de-duplication falls back to the provider's idempotency key
    }
  } catch (e: any) {
    out.inApp = 'FAILED';
    StructuredLogger.warn('In-app notification could not be written', { templateCode: p.templateCode, reason: String(e?.message || e).slice(0, 120) });
  }

  // Phase 94: phone alerts follow the in-app message, on browsers where the customer switched them on. Never throws.
  if (authUserId && out.inApp === 'CREATED') await sendPush(db, authUserId, { role: String(user.role), lang: p.lang });

  try {
    if (!isNew && out.inApp === 'DUPLICATE') out.email = 'DUPLICATE';
    else if (!resolveEmailTransport().configured) out.email = 'NOT_CONFIGURED';
    else if (!user?.email || !user.email_verified) out.email = 'NO_VERIFIED_EMAIL';
    else if (!(await allowed('EMAIL'))) out.email = 'SKIPPED_BY_PREFERENCE';
    else {
      const base = getAppConfig().appBaseUrl.replace(/\/$/, '');
      const res = await new NotificationProviderService(db).send({
        participantId: Number(recipientId),
        channel: 'EMAIL',
        recipient: String(user.email),
        templateCode: p.templateCode,
        subject: p.title,
        bodyText: p.lang === 'hi'
          ? `${p.body}\n\nBankscart खोलें: ${base}${p.actionUrl}\n\n${EMAIL_FOOTER_HI}`
          : `${p.body}\n\nOpen Bankscart: ${base}${p.actionUrl}\n\nYou can choose which optional messages you receive in Settings. Messages about your loans and payments are always sent.`,
        idempotencyKey: `lifecycle:${recipientId}:${p.eventKey}`.slice(0, 250),
        maxAttempts: 2,
      });
      out.email = res.status === 'DELIVERED' || res.status === 'QUEUED' ? 'SENT' : res.status === 'NOT_CONFIGURED' ? 'NOT_CONFIGURED' : 'FAILED';
    }
  } catch (e: any) {
    out.email = 'FAILED';
    StructuredLogger.warn('Lifecycle email could not be sent', { templateCode: p.templateCode, reason: String(e?.message || e).slice(0, 120) });
  }
  return out;
}

/**
 * Sends one lifecycle event to each recipient (participant ids). Call it only after the business
 * transaction has committed. Never throws.
 */
export async function notify(
  event: LifecycleEvent,
  recipients: Array<string | number | bigint | null | undefined>,
  data: LifecycleData,
  client?: DatabaseClient
): Promise<NotifyOutcome[]> {
  const results: NotifyOutcome[] = [];
  try {
    const t = LIFECYCLE_TEMPLATES[event];
    if (!t || !data?.entityKey) return results;
    // Dates arrive as YYYY-MM-DD or already written out; people see "26 Dec 2026".
    const shown: LifecycleData = typeof data.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data.dueDate) ? { ...data, dueDate: formatIndiaDate(data.dueDate) } : data;
    const db = client || (await PostgresConnectionManager.getClient());
    const unique = [...new Set(recipients.filter((r) => r !== null && r !== undefined && String(r).trim() !== '').map((r) => String(r)))];
    for (const recipientId of unique) {
      try {
        const lang = await languageForParticipant(recipientId, db);
        const hiT = lang === 'hi' ? LIFECYCLE_TEMPLATES_HI[event] : undefined;
        results.push(await deliverNotification(db, {
          recipientId,
          eventKey: `${event}:${data.entityKey}`,
          prefCategory: t.pref,
          inAppCategory: t.inApp,
          title: hiT ? hiT.title(shown) : t.title(shown),
          body: hiT ? hiT.body(shown) : t.body(shown),
          lang: hiT ? 'hi' : 'en',
          actionUrl: safeActionUrl(data.actionUrl, t.url),
          templateCode: `LIFECYCLE_${event}`,
        }));
      } catch (e: any) {
        results.push({ recipientId, inApp: 'FAILED', email: 'FAILED' });
        StructuredLogger.warn('Lifecycle notification failed', { event, reason: String(e?.message || e).slice(0, 120) });
      }
    }
  } catch (e: any) {
    StructuredLogger.warn('Lifecycle notifications could not run', { event, reason: String(e?.message || e).slice(0, 120) });
  }
  return results;
}

/** Fire-and-forget form for request paths: never awaits failures into the caller. */
export function notifySafely(event: LifecycleEvent, recipients: Array<string | number | bigint | null | undefined>, data: LifecycleData): Promise<void> {
  return notify(event, recipients, data).then(() => undefined, () => undefined);
}

/** Participant id for a borrower/lender login id (null if none). Never throws. */
export async function participantForAuthUser(authUserId: number | string | null | undefined, client?: DatabaseClient): Promise<string | null> {
  try {
    if (authUserId === null || authUserId === undefined) return null;
    const db = client || (await PostgresConnectionManager.getClient());
    const r = (await db.query<any>(`SELECT participant_id FROM auth_users WHERE id = $1;`, [authUserId])).rows[0];
    return r?.participant_id ? String(r.participant_id) : null;
  } catch {
    return null;
  }
}
