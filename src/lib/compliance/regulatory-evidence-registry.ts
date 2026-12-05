// =============================================================================
// Phase 56 / 56.1: Regulatory Evidence Metadata Registry (Fail-Closed)
// Covers all 21 mandatory RBI NBFC-P2P, DPDP, resilience, and provider records.
// Never marks any item VERIFIED solely because a hash exists: requires
// qualified reviewer identity, valid 64-hex SHA-256, and inspection timestamp.
// =============================================================================

export type EvidenceCategory =
  | 'RBI_COR'
  | 'CA_NOF_2CR_CERTIFICATE'
  | 'TRUSTEE_AGREEMENT'
  | 'BOARD_COMMENCEMENT_APPROVAL'
  | 'BOARD_MATCHING_POLICY'
  | 'BOARD_KYC_AML_POLICY'
  | 'CIC_MEMBERSHIP'
  | 'CIC_REPORTING_ARRANGEMENT'
  | 'PRINCIPAL_GRIEVANCE_OFFICER'
  | 'DPDP_COMPLIANCE_RECORD'
  | 'BUSINESS_CONTINUITY_PLAN'
  | 'DISASTER_RECOVERY_POLICY'
  | 'INDEPENDENT_IT_SYSTEM_AUDIT'
  | 'CYBERSECURITY_FRAMEWORK_ASSESSMENT'
  | 'VENDOR_AGREEMENTS'
  | 'OUTSOURCING_CONTROLS'
  | 'ENACH_DOCUMENTATION'
  | 'ESIGN_DOCUMENTATION'
  | 'PAYMENT_PROVIDER_AGREEMENTS'
  | 'CREDIT_BUREAU_AGREEMENTS'
  | 'FINERACT_ACCOUNTING_SIGNOFF';

export type EvidenceVerificationStatus = 'PENDING_INSPECTION' | 'VERIFIED' | 'EXPIRED' | 'REJECTED';

export interface RegulatoryEvidenceRecord {
  requirementId: string;
  legalReference: string;
  category: EvidenceCategory;
  evidenceType: string;
  responsibleOwner: string;
  title: string;
  issuer: string;
  referenceNumber?: string;
  documentSha256?: string;
  status: EvidenceVerificationStatus;
  reviewedBy?: string;
  inspectedAt?: string;
  expiresAt?: string;
  reviewNotes?: string;
  missingDependencies: string[];
}

export const ALL_MANDATORY_EVIDENCE_CATEGORIES: EvidenceCategory[] = [
  'RBI_COR',
  'CA_NOF_2CR_CERTIFICATE',
  'TRUSTEE_AGREEMENT',
  'BOARD_COMMENCEMENT_APPROVAL',
  'BOARD_MATCHING_POLICY',
  'BOARD_KYC_AML_POLICY',
  'CIC_MEMBERSHIP',
  'CIC_REPORTING_ARRANGEMENT',
  'PRINCIPAL_GRIEVANCE_OFFICER',
  'DPDP_COMPLIANCE_RECORD',
  'BUSINESS_CONTINUITY_PLAN',
  'DISASTER_RECOVERY_POLICY',
  'INDEPENDENT_IT_SYSTEM_AUDIT',
  'CYBERSECURITY_FRAMEWORK_ASSESSMENT',
  'VENDOR_AGREEMENTS',
  'OUTSOURCING_CONTROLS',
  'ENACH_DOCUMENTATION',
  'ESIGN_DOCUMENTATION',
  'PAYMENT_PROVIDER_AGREEMENTS',
  'CREDIT_BUREAU_AGREEMENTS',
  'FINERACT_ACCOUNTING_SIGNOFF',
];

export class RegulatoryEvidenceRegistry {
  private readonly records = new Map<string, RegulatoryEvidenceRecord>();

  constructor(initial: Omit<RegulatoryEvidenceRecord, 'status'>[] = []) {
    for (const item of initial) {
      this.records.set(item.requirementId, { ...item, status: 'PENDING_INSPECTION' });
    }
  }

  public registerPending(
    item: Omit<RegulatoryEvidenceRecord, 'status' | 'reviewedBy' | 'inspectedAt'>
  ): RegulatoryEvidenceRecord {
    // Even if documentSha256 is supplied at registration time, status remains PENDING_INSPECTION
    // until a qualified reviewer inspects and explicitly verifies the artifact.
    const rec: RegulatoryEvidenceRecord = { ...item, status: 'PENDING_INSPECTION' };
    this.records.set(item.requirementId, rec);
    return rec;
  }

  public markVerified(params: {
    requirementId: string;
    documentSha256: string;
    reviewedBy: string;
    inspectedAt: string;
    referenceNumber?: string;
    expiresAt?: string;
    reviewNotes?: string;
  }): RegulatoryEvidenceRecord {
    const rec = this.records.get(params.requirementId);
    if (!rec) throw new Error(`Unknown regulatory evidence record: ${params.requirementId}`);
    if (!/^[0-9a-f]{64}$/i.test(params.documentSha256)) {
      throw new Error('Invalid document SHA-256 digest (expected 64 hex chars)');
    }
    if (!params.reviewedBy.trim()) {
      throw new Error('Qualified reviewer identity is required');
    }
    const parsedInspected = Date.parse(params.inspectedAt);
    if (Number.isNaN(parsedInspected)) {
      throw new Error('Valid ISO-8601 inspectedAt timestamp is required');
    }
    if (params.expiresAt && Date.parse(params.expiresAt) <= Date.now()) {
      throw new Error('Cannot verify an already expired regulatory artifact');
    }

    const updated: RegulatoryEvidenceRecord = {
      ...rec,
      documentSha256: params.documentSha256.toLowerCase(),
      reviewedBy: params.reviewedBy.trim(),
      inspectedAt: params.inspectedAt,
      referenceNumber: params.referenceNumber ?? rec.referenceNumber,
      expiresAt: params.expiresAt ?? rec.expiresAt,
      reviewNotes: params.reviewNotes ?? rec.reviewNotes,
      missingDependencies: [],
      status: 'VERIFIED',
    };
    this.records.set(params.requirementId, updated);
    return updated;
  }

  public getAll(): RegulatoryEvidenceRecord[] {
    return Array.from(this.records.values());
  }

  public isAllMandatoryVerified(requiredCategories: EvidenceCategory[] = ALL_MANDATORY_EVIDENCE_CATEGORIES): boolean {
    const all = this.getAll();
    return requiredCategories.every((cat) =>
      all.some(
        (r) =>
          r.category === cat &&
          r.status === 'VERIFIED' &&
          Boolean(r.documentSha256) &&
          Boolean(r.reviewedBy) &&
          Boolean(r.inspectedAt) &&
          (!r.expiresAt || Date.parse(r.expiresAt) > Date.now())
      )
    );
  }
}
