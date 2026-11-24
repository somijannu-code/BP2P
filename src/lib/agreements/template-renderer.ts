// =============================================================================
// Programmatic Loan Agreement Summary & Terms Formatter
// Phase 25: Deterministic Structured Representation of P2P Loan Contract Terms
// =============================================================================

import { Money } from '../financial/money';
import { CanonicalAgreementTerms } from './types';

export class AgreementTemplateRenderer {
  /**
   * Generates a concise structured text representation of the agreement terms
   * for display and cryptographic digest binding.
   */
  public static renderAgreementSummary(terms: CanonicalAgreementTerms): string {
    const formattedPrincipal = Money.toRupeesString(BigInt(terms.principalAmountPaise));
    const formattedEmi = Money.toRupeesString(BigInt(terms.monthlyEmiPaise));
    const formattedTotal = Money.toRupeesString(BigInt(terms.totalRepaymentPaise));
    const annualRatePct = (terms.interestRateBps / 100).toFixed(2);

    const lenderLines = terms.lenderParticipations
      .map((lp, idx) => {
        const amt = Money.toRupeesString(BigInt(lp.committedAmountPaise));
        const share = (lp.shareBps / 100).toFixed(2);
        return `  ${idx + 1}. Lender ID: ${lp.lenderId} | Amount: ${amt} | Share: ${share}% | Commitment: ${lp.commitmentId}`;
      })
      .join('\n');

    const scheduleLines = terms.amortizationSchedule
      .slice(0, 3)
      .map((leg) => {
        const emi = Money.toRupeesString(BigInt(leg.emiAmountPaise));
        const bal = Money.toRupeesString(BigInt(leg.closingPrincipalBalancePaise));
        return `  Installment #${leg.installmentNumber} due ${leg.dueDate}: ${emi} (Closing Principal: ${bal})`;
      })
      .join('\n');

    return [
      `=== BANKSCART MODEL A P2P LOAN AGREEMENT ===`,
      `Agreement Reference: ${terms.agreementNumber} (Version: ${terms.versionNumber})`,
      `Created At: ${terms.createdAt} | Expiry: ${terms.expiresAt}`,
      ``,
      `--- BORROWER DETAILS ---`,
      `Borrower ID: ${terms.borrowerId}`,
      `Legal Name: ${terms.borrowerName}`,
      `PAN (Masked): ${terms.borrowerPanMasked}`,
      ``,
      `--- FINANCIAL & COMMERCIAL TERMS ---`,
      `Principal Amount: ${formattedPrincipal}`,
      `Annual Interest Rate: ${annualRatePct}% p.a. (Reducing Balance)`,
      `Tenure: ${terms.tenureMonths} Months (RBI Para 29 Compliant)`,
      `Monthly EMI: ${formattedEmi}`,
      `Total Repayment: ${formattedTotal}`,
      `Origination Fee: ${Money.toRupeesString(BigInt(terms.originationFeePaise))}`,
      ``,
      `--- PARTICIPATING LENDERS (MODEL A INDIVIDUAL ALLOCATION) ---`,
      lenderLines,
      ``,
      `--- AMORTIZATION PREVIEW ---`,
      scheduleLines,
      terms.amortizationSchedule.length > 3
        ? `  ... [Total ${terms.amortizationSchedule.length} installments scheduled]`
        : ``,
      ``,
      `--- STATUTORY DISCLOSURES & RISK DECLARATIONS ---`,
      `1. RBI Master Directions 2025 Paragraph 40: Full disclosure of principal, interest, fee schedules, and counterparty participant identities.`,
      `2. RBI Master Directions 2025 Paragraph 46: Risk of default rests entirely with the lenders. Peer-to-peer lending is uncollateralized and carries credit risk.`,
      `3. Zero Assured Returns: Bankscart does not guarantee or assure any return on investment.`,
      `4. Non-Guaranteed Principal: The platform does not guarantee principal recovery or provide balance-sheet credit enhancement.`,
      `5. Governing Law: Governed by the Laws of India and subject to RBI NBFC-P2P Directions, 2025.`,
      `6. Credit Information Bureau Reporting (§12 Mandatory Consent): Pursuant to RBI Master Directions 2025 Paragraph 39 and Credit Information Companies (Regulation) Act, 2005 (CICRA §15/§17), borrower affirmatively consents to the collection, processing, and transmission of loan performance, repayment, and delinquency data to licensed Credit Information Companies (TransUnion CIBIL, Equifax, Experian, CRIF High Mark)`,
    ]
      .filter(Boolean)
      .join('\n');
  }
}
