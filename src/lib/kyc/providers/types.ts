// =============================================================================
// Bankscart Verification Provider Abstraction Layer & Normalized Interfaces
// Phase 18: Provider-Independent Architecture for KYC, PAN, Bank & CKYC
// Compliance: Model A Marketplace & RBI KYC Master Directions 2025
// =============================================================================

export type VerificationType =
  | 'PAN'
  | 'BANK_ACCOUNT'
  | 'CKYC'
  | 'AADHAAR_OFFLINE'
  | 'DOCUMENT';

export type VerificationLifecycleStatus =
  | 'NOT_STARTED'
  | 'CONSENT_REQUIRED'
  | 'CONSENT_GRANTED'
  | 'INITIATED'
  | 'PENDING'
  | 'SUBMITTED'
  | 'PROCESSING'
  | 'VERIFIED'
  | 'FAILED'
  | 'REJECTED'
  | 'EXPIRED'
  | 'MANUAL_REVIEW'
  | 'CANCELLED';

export type ReviewStatus =
  | 'NOT_REQUIRED'
  | 'REVIEW_PENDING'
  | 'REVIEW_IN_PROGRESS'
  | 'VERIFIED_BY_REVIEW'
  | 'REJECTED_BY_REVIEW'
  | 'ESCALATED';

export interface BaseProviderResult {
  providerName: string;
  providerReferenceId: string;
  status: 'SUCCESS' | 'FAILED' | 'MISMATCH' | 'TIMEOUT' | 'UNAVAILABLE' | 'MANUAL_REVIEW';
  isSimulated: boolean;
  disclaimer: string;
  timestamp: string;
  rawResponse?: Record<string, any>;
}

// -----------------------------------------------------------------------------
// PAN Provider Contract
// -----------------------------------------------------------------------------

export interface PANVerificationRequest {
  pan: string;
  declaredName: string;
  dateOfBirth?: string;
  authUserId?: number;
}

export interface PANProviderResult extends BaseProviderResult {
  panMasked: string;
  declaredName: string;
  registeredName: string;
  nameMatchScore: number; // 0 to 100
  entityType: 'INDIVIDUAL' | 'COMPANY' | 'FIRM' | 'HUF' | 'TRUST' | 'OTHER';
  status: 'SUCCESS' | 'FAILED' | 'MISMATCH' | 'TIMEOUT' | 'UNAVAILABLE' | 'MANUAL_REVIEW';
}

export interface PANVerificationProvider {
  readonly providerName: string;
  verifyPAN(req: PANVerificationRequest): Promise<PANProviderResult>;
  getStatus?(providerRefId: string): Promise<PANProviderResult>;
}

// -----------------------------------------------------------------------------
// Bank Account Provider Contract (Penny-Drop Simulation)
// -----------------------------------------------------------------------------

export interface BankVerificationRequest {
  accountNumber: string;
  ifscCode: string;
  declaredName: string;
  authUserId?: number;
}

export interface BankProviderResult extends BaseProviderResult {
  accountNumberMasked: string;
  ifscCode: string;
  declaredHolderName: string;
  registeredAccountName: string;
  nameMatchScore: number; // 0 to 100
  pennyDropUtr?: string;
  status: 'SUCCESS' | 'FAILED' | 'MISMATCH' | 'TIMEOUT' | 'UNAVAILABLE' | 'MANUAL_REVIEW';
}

export interface BankAccountVerificationProvider {
  readonly providerName: string;
  verifyBankAccount(req: BankVerificationRequest): Promise<BankProviderResult>;
  getStatus?(providerRefId: string): Promise<BankProviderResult>;
}

// -----------------------------------------------------------------------------
// CKYC Provider Contract
// -----------------------------------------------------------------------------

export interface CKYCRecord {
  ckycNumber: string; // 14-digit identifier
  fullName: string;
  panMasked: string;
  dob: string;
  gender: string;
  addressLine: string;
  city: string;
  pincode: string;
  ovdType: 'PASSPORT' | 'VOTER_ID' | 'DRIVING_LICENSE' | 'AADHAAR_MASKED';
  kycDate: string;
  reportingEntity: string;
}

export interface CKYCSearchRequest {
  identifier: string; // PAN or mobile
  identifierType: 'PAN' | 'MOBILE';
  fullName: string;
  authUserId?: number;
}

export interface CKYCProviderResult extends BaseProviderResult {
  recordFound: boolean;
  ckycRecord?: CKYCRecord;
  status: 'SUCCESS' | 'FAILED' | 'MISMATCH' | 'TIMEOUT' | 'UNAVAILABLE' | 'MANUAL_REVIEW';
}

export interface CKYCProvider {
  readonly providerName: string;
  searchCKYC(req: CKYCSearchRequest): Promise<CKYCProviderResult>;
}

// -----------------------------------------------------------------------------
// Document Verification Provider Contract
// -----------------------------------------------------------------------------

export interface DocumentVerificationRequest {
  documentType: string;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  fileHashSha256: string;
  storageVaultPath: string;
  authUserId?: number;
}

export interface DocumentProviderResult extends BaseProviderResult {
  documentType: string;
  fileName: string;
  fileHashSha256: string;
  isAuthenticDigest: boolean;
  status: 'SUCCESS' | 'FAILED' | 'MISMATCH' | 'TIMEOUT' | 'UNAVAILABLE' | 'MANUAL_REVIEW';
}

export interface DocumentVerificationProvider {
  readonly providerName: string;
  verifyDocument(req: DocumentVerificationRequest): Promise<DocumentProviderResult>;
}
