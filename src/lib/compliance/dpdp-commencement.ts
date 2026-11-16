// =============================================================================
// DPDP Act Phased Commencement & Regulatory Applicability Engine
// Implements: Official phased commencement matrix pursuant to Ministry of Electronics
//             and Information Technology (MeitY) Gazette Notification G.S.R. 843(E)
//             dated 13 November 2025 and Digital Personal Data Protection Rules 2025.
// As of 16 November 2026:
//   - 13 Nov 2025: Phase 1 provisions in force (Preliminary, Definitions, DPBI Setup)
//   - 13 Nov 2026: Phase 2 provisions in force (Sec 6(9) Consent Withdrawal, Sec 27(1)(d))
//   - 13 May 2027: Phase 3 provisions scheduled (Sec 3-5, 6(1)-(8), 7-17 Data Fiduciary Duties)
// =============================================================================

export type DpdpCommencementStatus =
  | 'IN_FORCE'
  | 'PARTIALLY_IN_FORCE'
  | 'FUTURE_COMMENCEMENT'
  | 'NOT_APPLICABLE'
  | 'LEGAL_REVIEW_REQUIRED';

export interface DpdpProvisionRecord {
  provisionSection: string;
  provisionTitle: string;
  gazetteNotificationRef: string;
  notificationDate: string;
  scheduledCommencementDate: string;
  currentStatus: DpdpCommencementStatus;
  isLegallyEnforceableNow: boolean;
  interimLegalBasis: string;
  platformImplementationStatus: 'IMPLEMENTED' | 'PROACTIVE_ADOPTION' | 'PLANNED';
  enforceabilityNotes: string;
}

export class DpdpCommencementEngine {
  public static readonly GAZETTE_REF = 'G.S.R. 843(E)';
  public static readonly NOTIFICATION_DATE = '2025-11-13';

  private static readonly PROVISIONS_CATALOG: Omit<DpdpProvisionRecord, 'currentStatus' | 'isLegallyEnforceableNow'>[] = [
    {
      provisionSection: 'Sec_1_2',
      provisionTitle: 'Short title, commencement, application, and definitions',
      gazetteNotificationRef: 'G.S.R. 843(E) Clause (a)',
      notificationDate: '2025-11-13',
      scheduledCommencementDate: '2025-11-13',
      interimLegalBasis: 'Enacted DPDP Act 2023 Statutory Baseline',
      platformImplementationStatus: 'IMPLEMENTED',
      enforceabilityNotes: 'In force since date of publication: 13 November 2025.',
    },
    {
      provisionSection: 'Sec_18_26',
      provisionTitle: 'Establishment, composition, qualification and proceedings of DPBI',
      gazetteNotificationRef: 'G.S.R. 843(E) Clause (a)',
      notificationDate: '2025-11-13',
      scheduledCommencementDate: '2025-11-13',
      interimLegalBasis: 'Statutory Body Establishment Mandate',
      platformImplementationStatus: 'IMPLEMENTED',
      enforceabilityNotes: 'In force since 13 November 2025 for institutional constitution.',
    },
    {
      provisionSection: 'Sec_6_9',
      provisionTitle: 'Right of Data Principal to withdraw consent with equivalent ease',
      gazetteNotificationRef: 'G.S.R. 843(E) Clause (b)',
      notificationDate: '2025-11-13',
      scheduledCommencementDate: '2026-11-13',
      interimLegalBasis: 'DPDP Statutory Mandate (Commenced 1 year post-publication)',
      platformImplementationStatus: 'IMPLEMENTED',
      enforceabilityNotes: 'In force as of 13 November 2026. Live statutory duty on Data Fiduciaries.',
    },
    {
      provisionSection: 'Sec_27_1_d',
      provisionTitle: 'Powers of Data Protection Board to call for info & accept voluntary undertakings',
      gazetteNotificationRef: 'G.S.R. 843(E) Clause (b)',
      notificationDate: '2025-11-13',
      scheduledCommencementDate: '2026-11-13',
      interimLegalBasis: 'DPDP Statutory Regulatory Power',
      platformImplementationStatus: 'IMPLEMENTED',
      enforceabilityNotes: 'In force as of 13 November 2026.',
    },
    {
      provisionSection: 'Sec_3_5',
      provisionTitle: 'Grounds for processing digital personal data & itemised notice',
      gazetteNotificationRef: 'G.S.R. 843(E) Clause (c)',
      notificationDate: '2025-11-13',
      scheduledCommencementDate: '2027-05-13',
      interimLegalBasis: 'Indian Contract Act 1872 & IT Act SPDI Rules 2011',
      platformImplementationStatus: 'PROACTIVE_ADOPTION',
      enforceabilityNotes: 'Scheduled to commence 18 months post-publication on 13 May 2027.',
    },
    {
      provisionSection: 'Sec_6_1_8',
      provisionTitle: 'Unbundled affirmative consent & registered Consent Managers',
      gazetteNotificationRef: 'G.S.R. 843(E) Clause (c)',
      notificationDate: '2025-11-13',
      scheduledCommencementDate: '2027-05-13',
      interimLegalBasis: 'Contractual Consent & RBI Digital Lending Guidelines 2022',
      platformImplementationStatus: 'PROACTIVE_ADOPTION',
      enforceabilityNotes: 'Scheduled to commence 18 months post-publication on 13 May 2027.',
    },
    {
      provisionSection: 'Sec_8',
      provisionTitle: 'General obligations of Data Fiduciary (accuracy, security, erasure)',
      gazetteNotificationRef: 'G.S.R. 843(E) Clause (c)',
      notificationDate: '2025-11-13',
      scheduledCommencementDate: '2027-05-13',
      interimLegalBasis: 'IT Act 2000 §43A & RBI IT Governance Directions 2023',
      platformImplementationStatus: 'PROACTIVE_ADOPTION',
      enforceabilityNotes: 'Scheduled to commence 18 months post-publication on 13 May 2027.',
    },
    {
      provisionSection: 'Sec_11',
      provisionTitle: 'Rights of Data Principal (access/DSAR, correction, grievance, nomination)',
      gazetteNotificationRef: 'G.S.R. 843(E) Clause (c)',
      notificationDate: '2025-11-13',
      scheduledCommencementDate: '2027-05-13',
      interimLegalBasis: 'Fair Practices Code & Consumer Protection Act 2019',
      platformImplementationStatus: 'PROACTIVE_ADOPTION',
      enforceabilityNotes: 'Scheduled to commence 18 months post-publication on 13 May 2027.',
    },
  ];

  /**
   * Resolves current commencement status as of the provided reference date (default: 16 Nov 2026)
   */
  public static evaluateProvision(
    section: string,
    referenceDate: Date = new Date('2026-11-16T00:00:00.000Z')
  ): DpdpProvisionRecord {
    const raw = this.PROVISIONS_CATALOG.find(p => p.provisionSection === section);
    if (!raw) {
      throw new Error(`Unknown DPDP provision section: '${section}'.`);
    }

    const commDate = new Date(raw.scheduledCommencementDate);
    const isInForce = referenceDate >= commDate;

    return {
      ...raw,
      currentStatus: isInForce ? 'IN_FORCE' : 'FUTURE_COMMENCEMENT',
      isLegallyEnforceableNow: isInForce,
    };
  }

  /**
   * Retrieves all provisions with their evaluated commencement status as of reference date
   */
  public static getAllEvaluatedProvisions(
    referenceDate: Date = new Date('2026-11-16T00:00:00.000Z')
  ): DpdpProvisionRecord[] {
    return this.PROVISIONS_CATALOG.map(p => {
      const commDate = new Date(p.scheduledCommencementDate);
      const isInForce = referenceDate >= commDate;
      return {
        ...p,
        currentStatus: isInForce ? 'IN_FORCE' : 'FUTURE_COMMENCEMENT',
        isLegallyEnforceableNow: isInForce,
      };
    });
  }

  /**
   * Validates whether a Data Principal right is an active statutory duty or a proactive feature
   */
  public static getLegalContextForFeature(feature: 'CONSENT_WITHDRAWAL' | 'DSAR_EXPORT' | 'UNBUNDLED_NOTICE'): {
    dpdpStatus: DpdpCommencementStatus;
    governingLegalBasis: string;
    isProactiveAdoption: boolean;
  } {
    switch (feature) {
      case 'CONSENT_WITHDRAWAL':
        // Commenced on 13 Nov 2026 under G.S.R. 843(E) Clause (b)
        return {
          dpdpStatus: 'IN_FORCE',
          governingLegalBasis: 'DPDP Act 2023 Section 6(9) (Commenced 13 Nov 2026)',
          isProactiveAdoption: false,
        };
      case 'DSAR_EXPORT':
        // Scheduled for 13 May 2027
        return {
          dpdpStatus: 'FUTURE_COMMENCEMENT',
          governingLegalBasis: 'Proactive Customer Transparency & RBI Fair Practices (DPDP §11 Future Obligation)',
          isProactiveAdoption: true,
        };
      case 'UNBUNDLED_NOTICE':
        // Scheduled for 13 May 2027
        return {
          dpdpStatus: 'FUTURE_COMMENCEMENT',
          governingLegalBasis: 'Indian Contract Act 1872 & RBI Digital Lending Guidelines 2022',
          isProactiveAdoption: true,
        };
    }
  }
}
