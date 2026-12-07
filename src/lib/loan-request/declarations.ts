// =============================================================================
// Borrower loan-request declarations (Phase 65, finding F65-24).
// Single source of truth for the screen and the server: the borrower sees exactly these texts, must
// tick each one (unticked by default) and declare their outstanding loans on other P2P platforms.
// The server stores the canonical texts it defines here — never text supplied by the client.
// Pure constants only: imported by the client page as well as the server.
// =============================================================================

export const BORROWER_DECLARATIONS_VERSION = 'BANKSCART-BORROWER-DECLARATIONS-2026-12-V1';

export interface BorrowerDeclaration {
  code: string;
  title: string;
  text: string;
  reference: string;
}

export const BORROWER_DECLARATIONS: readonly BorrowerDeclaration[] = [
  {
    code: 'P2P_AGGREGATE_LIMIT',
    title: 'Borrowing limit across all P2P platforms',
    text:
      'My total outstanding borrowing across all peer-to-peer lending platforms, including this loan, does not exceed ₹10,00,000. ' +
      'I have declared below the amount I currently owe on other P2P platforms, and I will tell Bankscart if I take another P2P loan.',
    reference: 'RBI NBFC-P2P Directions, paragraphs 27 and 30',
  },
  {
    code: 'MODEL_A_MANUAL_SELECTION',
    title: 'Lenders choose individually',
    text:
      'Lenders on Bankscart review my request and decide individually whether to fund it. Bankscart does not guarantee that my loan will be funded, ' +
      'does not lend its own money and does not pool lenders’ funds.',
    reference: 'Model A — manual lender selection',
  },
  {
    code: 'INFORMATION_TRUE',
    title: 'My information is true',
    text: 'The personal, employment, income and financial information I have given in this application is true, correct and complete.',
    reference: 'Borrower declaration',
  },
  {
    code: 'CREDIT_BUREAU_CONSENT',
    title: 'Credit report consent',
    text: 'I consent to Bankscart obtaining my credit information report from credit information companies to assess this application.',
    reference: 'Credit Information Companies (Regulation) Act, 2005',
  },
  {
    code: 'LOAN_AGREEMENT',
    title: 'Loan agreement before any money is paid',
    text: 'If my request is fully funded, I will review and accept the loan agreement before any money is disbursed to me.',
    reference: 'Borrower declaration',
  },
];

export const BORROWER_DECLARATION_CODES = BORROWER_DECLARATIONS.map((d) => d.code);

/** Missing or not-explicitly-true declarations (strict boolean true only). */
export function missingDeclarations(accepted: unknown): string[] {
  const a = (accepted && typeof accepted === 'object' ? accepted : {}) as Record<string, unknown>;
  return BORROWER_DECLARATION_CODES.filter((c) => a[c] !== true);
}
