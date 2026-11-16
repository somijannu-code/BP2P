// =============================================================================
// Digital Loan Agreements & eSign Contracts & Types
// Conforms to: Information Technology Act, 2000 (Section 10A) & RBI Digital Lending Norms
// Target Provider: NeSL (National E-Governance Services Ltd) / Aadhaar OTP eSign
// =============================================================================

export type AgreementStatus =
  | 'DRAFT'
  | 'GENERATED'
  | 'PENDING_REVIEW'
  | 'APPROVED'
  | 'SENT_FOR_SIGNATURE'
  | 'PARTIALLY_SIGNED'
  | 'FULLY_SIGNED'
  | 'REJECTED'
  | 'EXPIRED'
  | 'CANCELLED';

export interface LoanContractParty {
  id: string;
  name: string;
  role: 'BORROWER' | 'LENDER' | 'PLATFORM_TRUSTEE';
  pan: string;
  aadhaarLast4: string;
  cityTier?: string;
  allocatedPrincipalPaise?: bigint;
}

export interface LoanContractTerms {
  loanId: string;
  sanctionedPrincipalPaise: bigint;
  tenureMonths: number;
  annualInterestRateBps: number;
  aprBps: number;
  monthlyEmiPaise: bigint;
  originationFeePaise: bigint;
  netDisbursalPaise: bigint;
  firstEmiDate: string;
  finalEmiDate: string;
  purpose: string;
}

export interface GeneratedAgreement {
  id: string;
  agreementUuid: string;
  loanId: string;
  borrowerId: string;
  templateId: string;
  documentVersion: number;
  status: AgreementStatus;
  documentHash: string;
  contractData: {
    terms: LoanContractTerms;
    borrower: LoanContractParty;
    lenders: LoanContractParty[];
    statutoryDisclosures: string[];
    contractText: string;
  };
  signingProvider: string;
  providerRequestId?: string;
  signedDocumentHash?: string;
  signedAt?: string;
  createdAt: string;
}

export interface SigningRequest {
  agreementUuid: string;
  signerType: 'BORROWER' | 'LENDER';
  signerName: string;
  signerEmail: string;
  signerMobile: string;
  signerAadhaarLast4: string;
  callbackUrl?: string;
}

export interface SigningResult {
  requestId: string;
  agreementUuid: string;
  providerReference: string;
  signingStatus: AgreementStatus;
  signingUrl: string;
  environment: 'sandbox' | 'production';
  expiresAt: string;
}

export interface IESignProvider {
  createSigningRequest(request: SigningRequest): Promise<SigningResult>;
  verifyWebhookEvent(payload: string, signature: string, timestamp: string): Promise<boolean>;
  processWebhookCallback(payload: any): Promise<{ agreementUuid: string; status: AgreementStatus; signedHash?: string }>;
  getSigningStatus(providerReference: string): Promise<SigningResult>;
}
