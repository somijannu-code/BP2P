// =============================================================================
// Phase 74: help centre articles. Plain language, and built from the platform's own settings (fees,
// limits, cooling-off days, funding window, draft penal charges) so the text cannot drift from how
// Bankscart actually works. Nothing here claims RBI registration or promises returns or recovery.
// =============================================================================
import { DRAFT_PRICING_GRID } from '@/lib/pricing/draft-pricing-policy';
import { LoanPricingService } from '@/lib/pricing/pricing';
import { COOLING_OFF_DAYS } from '@/lib/borrower/kfs';
import { NPA_DPD_THRESHOLD } from '@/lib/lender/portfolio-service';
import {
  EMI_DAY_MAX, EMI_DAY_MIN, LISTING_FUNDING_WINDOW_DAYS, MIN_DAYS_TO_FIRST_EMI, penalChargeSummary, penalChargesLevied, SERVICING_POLICY_NOTICE,
} from '@/lib/pricing/servicing-policy';

export type HelpAudience = 'Everyone' | 'Lenders' | 'Borrowers';
export interface HelpArticle { id: string; topic: string; audience: HelpAudience; question: string; answer: string[] }

const pct = (bps: number) => `${(bps / 100).toFixed(bps % 100 === 0 ? 0 : 2)}%`;

export interface GrievanceContact { configured: boolean; name: string; email: string | null; telephone: string | null; address?: string | null }

export function helpArticles(grievance: GrievanceContact): HelpArticle[] {
  const rates = DRAFT_PRICING_GRID.map((g) => g.interestRateBps);
  const minRate = pct(Math.min(...rates));
  const maxRate = pct(Math.max(...rates));
  const feeBps = LoanPricingService.DEFAULT_PLATFORM_FEE_BPS;
  const feeWithGst = pct(feeBps + LoanPricingService.GST_BPS);
  const contact = grievance.configured
    ? `${grievance.name}${grievance.email ? `, ${grievance.email}` : ''}${grievance.telephone ? `, ${grievance.telephone}` : ''}`
    : 'The grievance redressal officer is to be appointed; their name and contact details will be published here once appointed. Until then, raise a complaint from Help and complaints in your account.';

  return [
    // ---- How it works -------------------------------------------------------------------------
    { id: 'what-is-p2p', topic: 'How Bankscart works', audience: 'Everyone', question: 'What is peer-to-peer (P2P) lending on Bankscart?', answer: [
      'Bankscart is a platform that brings borrowers and individual lenders together. The money in each loan comes from the lenders who chose to fund it, not from Bankscart.',
      'Bankscart checks borrowers, shows their loan requests to lenders, prepares the loan agreement and, once registered, will handle repayments through escrow accounts (simulated in this sandbox). It does not lend its own money and does not take on the credit risk.',
    ] },
    { id: 'you-choose', topic: 'How Bankscart works', audience: 'Lenders', question: 'Who decides which loans I fund?', answer: [
      'You do. You browse the loans open for funding, read each borrower’s profile and decide yourself whether to fund a loan and how much.',
      'Bankscart never picks loans for you, never invests your money automatically and never moves your money from one loan to another.',
    ] },
    { id: 'journey', topic: 'How Bankscart works', audience: 'Everyone', question: 'What are the steps from a loan request to the money being paid out?', answer: [
      'The borrower applies and completes identity checks. Our team reviews the application (one person recommends, a different person decides). Approved loans are listed for lenders.',
      `Lenders commit amounts to the listing. A listing stays open for up to ${LISTING_FUNDING_WINDOW_DAYS} days; if it is not fully funded by then it closes and lenders’ commitments lapse. ${SERVICING_POLICY_NOTICE}`,
      'When a listing is fully funded, the borrower and lenders sign the agreement. Once registered, lenders will pay into the lenders’ escrow account (trustee to be appointed) and the loan will be paid out to the borrower. In this sandbox, these steps are simulated.',
    ] },
    { id: 'escrow', topic: 'How Bankscart works', audience: 'Everyone', question: 'Where does the money go? What is T+1?', answer: [
      'Once registered, money will never sit with Bankscart. Lenders’ money will go into a lenders’ escrow account and borrowers’ repayments into a borrowers’ escrow account, both run by a bank-promoted trustee (to be appointed). No escrow bank or trustee is appointed yet; in this sandbox, escrow movements are simulated.',
      'Under the RBI rules, money may stay in these escrow accounts for at most one working day after it arrives (T+1). By then it must be paid out to the borrower, returned to the lender, or passed on to the lenders as repayment.',
    ] },

    // ---- Risks ---------------------------------------------------------------------------------
    { id: 'risk', topic: 'Risks', audience: 'Lenders', question: 'Can I lose money?', answer: [
      'Yes. P2P lending carries risk. If a borrower does not repay, you can lose part or all of the money you lent and the interest you expected.',
      'Lenders bear the entire loss of principal and interest on loans they fund. Bankscart does not guarantee repayment, does not promise any return and does not provide any assurance of recovery.',
      'Your money is locked in for the length of each loan: there is no option to withdraw early or sell your share to someone else.',
    ] },
    { id: 'spread', topic: 'Risks', audience: 'Lenders', question: 'How can I reduce my risk?', answer: [
      'Lend smaller amounts to more borrowers rather than a large amount to one, and read each borrower’s profile, grade and existing EMIs before you commit.',
      'The “Your exposure” box on each listing shows how much you have lent by grade and how close you are to the lending limits. It is for information only: it does not choose loans for you.',
    ] },

    // ---- Limits --------------------------------------------------------------------------------
    { id: 'limits', topic: 'Lending limits', audience: 'Lenders', question: 'How much can I lend?', answer: [
      'At most ₹50,000 to any one borrower, across all P2P platforms.',
      'At most ₹50,00,000 in total across all P2P platforms at any time.',
      'If you lend more than ₹10,00,000 in total across P2P platforms, you need a certificate from a practising Chartered Accountant confirming a net worth of at least ₹50,00,000. You can upload it in your account.',
    ] },
    { id: 'borrow-limit', topic: 'Lending limits', audience: 'Borrowers', question: 'How much can I borrow, and for how long?', answer: [
      'You can borrow up to ₹10,00,000 in total across all P2P platforms, for up to 36 months. The amount we approve depends on your income, existing EMIs and credit checks.',
    ] },

    // ---- Fees ----------------------------------------------------------------------------------
    { id: 'fees-lender', topic: 'Fees and interest', audience: 'Lenders', question: 'What does lending cost me?', answer: [
      'Bankscart charges lenders no fee today (₹0). Any fee would be shown before you commit, as a fixed amount or a fixed share of the amount lent, and would never depend on whether the borrower repays.',
      'Interest is paid to you as borrowers repay. Interest income may be taxable; check with your tax adviser.',
    ] },
    { id: 'fees-borrower', topic: 'Fees and interest', audience: 'Borrowers', question: 'What will my loan cost?', answer: [
      `Interest rates range from ${minRate} to ${maxRate} a year depending on your risk grade (draft pricing, pending board approval).`,
      `There is a one-time platform fee of ${pct(feeBps)} of the loan amount plus GST (${feeWithGst} in total), taken from the amount paid out to you.`,
      'Before you sign, the Key Fact Statement shows your exact interest rate, the annual percentage rate (APR) including fees, your EMI, the total you will repay and the cooling-off period.',
    ] },

    // ---- Repayments ------------------------------------------------------------------------------
    { id: 'emi', topic: 'EMIs and late payment', audience: 'Borrowers', question: 'When do I pay my EMIs?', answer: [
      `You can choose an EMI date between the ${EMI_DAY_MIN}st and the ${EMI_DAY_MAX}th of each month, for example just after your salary arrives. The first EMI falls on that date in the first month at least ${MIN_DAYS_TO_FIRST_EMI} days after the loan is paid out.`,
      'We remind you 3 days before each EMI and on the due date.',
    ] },
    { id: 'late', topic: 'EMIs and late payment', audience: 'Borrowers', question: 'What happens if I pay late?', answer: [
      `Late payment charge: ${penalChargeSummary()}`,
      penalChargesLevied() ? 'This charge applies now.' : `${SERVICING_POLICY_NOTICE} No late payment charge is taken until the policy is approved.`,
      'Bankscart is not yet a member of a credit bureau (CIC). Once it joins and reports to credit bureaus, paying late will be reported and can make it harder to borrow in future. If you are having trouble paying, contact us before the due date.',
    ] },
    { id: 'npa', topic: 'EMIs and late payment', audience: 'Everyone', question: 'What do “days past due” and NPA mean?', answer: [
      'Days past due (DPD) is how many days the oldest unpaid EMI on a loan is overdue.',
      `A loan becomes a non-performing asset (NPA) when an EMI is more than ${NPA_DPD_THRESHOLD} days past due. The public portfolio performance page shows how much of the book is overdue and NPA, every month.`,
    ] },
    { id: 'default', topic: 'EMIs and late payment', audience: 'Lenders', question: 'What happens if a borrower stops paying?', answer: [
      'We remind the borrower and follow up with them, and we tell you when a loan you funded falls behind and if it becomes an NPA.',
      `A loan more than ${NPA_DPD_THRESHOLD} days past due may be written off (one person proposes, a different person approves). Your unpaid share is then recorded as your loss. The borrower still owes the money, and anything recovered later is paid to you.`,
      'Bankscart does not guarantee or promise any recovery, and does not compensate lenders for losses.',
    ] },

    // ---- Cooling-off ----------------------------------------------------------------------------
    { id: 'cooling-off', topic: 'Cooling-off', audience: 'Borrowers', question: 'Can I change my mind after the loan is paid out?', answer: [
      `Yes. Within ${COOLING_OFF_DAYS} days of the loan being paid out you can exit the loan from My loans. You repay the loan amount plus interest at the APR for the days you had the money, with no penalty.`,
      'The lenders get their money back and the loan closes with a no-dues certificate.',
    ] },

    // ---- KYC and privacy -------------------------------------------------------------------------
    { id: 'kyc', topic: 'KYC and your data', audience: 'Everyone', question: 'Why do you need my PAN, Aadhaar and bank details?', answer: [
      'The law requires us to verify who you are (KYC) before you lend or borrow. We verify your PAN, use DigiLocker for your Aadhaar with your consent, and check your bank account in your name so money only goes to you.',
      'Your full Aadhaar number is never stored. Documents are kept encrypted.',
    ] },
    { id: 'privacy', topic: 'KYC and your data', audience: 'Everyone', question: 'Who sees my information?', answer: [
      'Lenders see a borrower’s profile in ranges (income band, existing EMIs, work type, city tier, risk grade) without name, PAN, phone, email or employer.',
      'You can review your consents in your account settings, and ask for your data to be corrected or deleted where the law allows, by raising a request from Help and complaints.',
    ] },

    // ---- Complaints ------------------------------------------------------------------------------
    { id: 'complaints', topic: 'Complaints', audience: 'Everyone', question: 'How do I raise a complaint?', answer: [
      'Sign in and go to Help and complaints to raise a complaint. You get a reference number and we reply within 30 days.',
      `Grievance redressal officer: ${contact}`,
    ] },
  ];
}
