// =============================================================================
// Phase 56: Regulatory Evidence Metadata Registry (Fail-Closed)
// Tracks metadata for mandatory RBI NBFC-P2P, NOF, Trustee, Board, DPDP, and
// external provider artifacts. Never marks any item VERIFIED without SHA-256,
// reviewer identity, and inspection timestamp.
// =============================================================================

export type EvidenceCategory =
  | 'RBI_COR'
  | 'CA_NOF_2CR_CERTIFICATE'
  | 'TRUSTEE_AGREEMENT'
  | 'BOARD_APPROVAL'
  | 'DPDP_COMPLIANCE_RECORD'
  | 'PROVIDER_LICENSE_AGREEMENT';

export type EvidenceVerificationStatus = 'PENDING_INSPECTION' | 'VERIFIED' | 'EXPIRED' | 'REJECTED';

export interface RegulatoryEvidenceRecord {
  id: string;
  category: EvidenceCategory;
  title: string;
  issuer: string;
  referenceNumber?: string;
  documentSha256?: string;
  reviewedBy?: string;
  inspectedAt?: string;
  expiresAt?: string;
  status: EvidenceVerificationStatus;
}

export class RegulatoryEvidenceRegistry {
  private readonly records = new Map<string, RegulatoryEvidenceRecord>();

  constructor(initial: Omit<RegulatoryEvidenceRecord, 'status'>[] = []) {
    for (const item of initial) {
      this.records.set(item.id, { ...item, status: 'PENDING_INSPECTION' });
    }
  }

  public registerPending(item: Omit<RegulatoryEvidenceRecord, 'status' | 'documentSha256' | 'reviewedBy' | 'inspectedAt'>): RegulatoryEvidenceRecord {
    const rec: RegulatoryEvidenceRecord = { ...item, status: 'PENDING_INSPECTION' };
    this.records.set(item.id, rec);
    return rec;
  }

  public markVerified(params: {
    id: string;
    documentSha256: string;
    reviewedBy: string;
    inspectedAt: string;
    referenceNumber?: string;
  }): RegulatoryEvidenceRecord {
    const rec = this.records.get(params.id);
    if (!rec) throw new Error(`Unknown regulatory evidence record: ${params.id}`);
    if (!/^[0-9a-f]{64}$/i.test(params.documentSha256)) {
      throw new Error('Invalid document SHA-256 digest (expected 64 hex chars)');
    }
    if (!params.reviewedBy.trim()) {
      throw new Error('Qualified reviewer identity is required');
    }
    if (Number.isNaN(Date.parse(params.inspectedAt))) {
      throw new Error('Valid ISO-8601 inspectedAt timestamp is required');
    }

    const updated: RegulatoryEvidenceRecord = {
      ...rec,
      documentSha256: params.documentSha256.toLowerCase(),
      reviewedBy: params.reviewedBy.trim(),
      inspectedAt: params.inspectedAt,
      referenceNumber: params.referenceNumber ?? rec.referenceNumber,
      status: 'VERIFIED',
    };
    this.records.set(params.id, updated);
    return updated;
  }

  public getAll(): RegulatoryEvidenceRecord[] {
    return Array.from(this.records.values());
  }

  public isAllMandatoryVerified(requiredCategories: EvidenceCategory[]): boolean {
    const all = this.getAll();
    return requiredCategories.every((cat) =>
      all.some((r) => r.category === cat && r.status === 'VERIFIED' && Boolean(r.documentSha256))
    );
  }
}
