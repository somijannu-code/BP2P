// =============================================================================
// DPDP Act Phased Commencement & Regulatory Applicability Engine
// Implements: Official phased commencement matrix pursuant to Ministry of Electronics
//             and Information Technology (MeitY) Gazette Notification G.S.R. 843(E)
//             dated 13 November 2025 and Digital Personal Data Protection Rules 2025.
// As of 16 November 2026:
//   - 13 Nov 2025: Phase 1 provisions in force (Preliminary, Definitions, DPBI Setup)
//   - 13 Nov 2026: Phase 2 provisions in force (Sec 6(9) Consent Manager Registration, Sec 27(1)(d))
//   - 13 May 2027: Phase 3 provisions scheduled (Sec 3-5, 6(1)-(8) including Sec 6(4)-(6) Consent Withdrawal, 7-17 Data Fiduciary Duties)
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
    // --- Phase 1: Notified & Commenced 13 November 2025 (G.S.R. 843(E) Clause (a)) ---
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
      provisionSection: 'Sec_40_42_43',
      provisionTitle: 'Powers of Central Government: Rule-making, Schedule amendments, and Removing difficulties',
      gazetteNotificationRef: 'G.S.R. 843(E) Clause (a)',
      notificationDate: '2025-11-13',
      scheduledCommencementDate: '2025-11-13',
      interimLegalBasis: 'Subordinate Legislation Authority',
      platformImplementationStatus: 'IMPLEMENTED',
      enforceabilityNotes: 'In force since 13 November 2025 enabling Central Government rule-making.',
    },

    // --- Phase 2: Commenced 13 November 2026 (1 Year Post-Notification - G.S.R. 843(E) Clause (b)) ---
    {
      provisionSection: 'Sec_6_9',
      provisionTitle: 'Registration of Consent Managers with Data Protection Board under Section 6(9)',
      gazetteNotificationRef: 'G.S.R. 843(E) Clause (b)',
      notificationDate: '2025-11-13',
      scheduledCommencementDate: '2026-11-13',
      interimLegalBasis: 'DPDP Act 2023 Gazette Notification G.S.R. 843(E) Clause (b)',
      platformImplementationStatus: 'IMPLEMENTED',
      enforceabilityNotes: 'In force since 13 November 2026. Mandates registration and technical/operational conditions for Consent Managers with the Board under Section 6(9).',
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

    // --- Phase 3: Scheduled for Future Commencement (13 May 2027 - G.S.R. 843(E) Clause (c)) ---
    {
      provisionSection: 'Sec_3_4',
      provisionTitle: 'General application of the Act and grounds for processing digital personal data',
      gazetteNotificationRef: 'G.S.R. 843(E) Clause (c)',
      notificationDate: '2025-11-13',
      scheduledCommencementDate: '2027-05-13',
      interimLegalBasis: 'IT Act 2000 & Indian Contract Act 1872',
      platformImplementationStatus: 'PROACTIVE_ADOPTION',
      enforceabilityNotes: 'Scheduled to commence 18 months post-publication on 13 May 2027.',
    },
    {
      provisionSection: 'Sec_5',
      provisionTitle: 'Notice requirements preceding or accompanying consent',
      gazetteNotificationRef: 'G.S.R. 843(E) Clause (c)',
      notificationDate: '2025-11-13',
      scheduledCommencementDate: '2027-05-13',
      interimLegalBasis: 'IT Act SPDI Rules 2011 & RBI Fair Practices',
      platformImplementationStatus: 'PROACTIVE_ADOPTION',
      enforceabilityNotes: 'Scheduled to commence 18 months post-publication on 13 May 2027.',
    },
    {
      provisionSection: 'Sec_6_4_6',
      provisionTitle: 'Data Principal right to withdraw consent (Sec 6(4)), consequences (Sec 6(5)), and cessation of processing with processor propagation (Sec 6(6))',
      gazetteNotificationRef: 'G.S.R. 843(E) Clause (c)',
      notificationDate: '2025-11-13',
      scheduledCommencementDate: '2027-05-13',
      interimLegalBasis: 'Internal Privacy Control & Proactive Implementation (IT Act SPDI Rules 2011)',
      platformImplementationStatus: 'PROACTIVE_ADOPTION',
      enforceabilityNotes: 'Scheduled to commence 18 months post-publication on 13 May 2027 under Clause (c). Operates proactively on the platform as an internal privacy control.',
    },
    {
      provisionSection: 'Sec_6_1_8',
      provisionTitle: 'Requirements for valid unbundled consent & registered Consent Manager framework (Sec 6(1)-(3), 6(7)-(8), 6(10))',
      gazetteNotificationRef: 'G.S.R. 843(E) Clause (c)',
      notificationDate: '2025-11-13',
      scheduledCommencementDate: '2027-05-13',
      interimLegalBasis: 'Contractual Consent & RBI Digital Lending Guidelines 2022',
      platformImplementationStatus: 'PROACTIVE_ADOPTION',
      enforceabilityNotes: 'Scheduled to commence 18 months post-publication on 13 May 2027 under Clause (c).',
    },
    {
      provisionSection: 'Sec_7',
      provisionTitle: 'Certain legitimate uses for processing personal data without consent',
      gazetteNotificationRef: 'G.S.R. 843(E) Clause (c)',
      notificationDate: '2025-11-13',
      scheduledCommencementDate: '2027-05-13',
      interimLegalBasis: 'Contract Performance & Statutory Compliance',
      platformImplementationStatus: 'PROACTIVE_ADOPTION',
      enforceabilityNotes: 'Scheduled to commence 18 months post-publication on 13 May 2027.',
    },
    {
      provisionSection: 'Sec_8',
      provisionTitle: 'General obligations of Data Fiduciary (accuracy, security safeguards, breach reporting)',
      gazetteNotificationRef: 'G.S.R. 843(E) Clause (c)',
      notificationDate: '2025-11-13',
      scheduledCommencementDate: '2027-05-13',
      interimLegalBasis: 'IT Act 2000 §43A & RBI IT Governance Directions 2023',
      platformImplementationStatus: 'PROACTIVE_ADOPTION',
      enforceabilityNotes: 'Scheduled to commence 18 months post-publication on 13 May 2027.',
    },
    {
      provisionSection: 'Sec_9',
      provisionTitle: 'Processing of personal data of children and persons with disabilities',
      gazetteNotificationRef: 'G.S.R. 843(E) Clause (c)',
      notificationDate: '2025-11-13',
      scheduledCommencementDate: '2027-05-13',
      interimLegalBasis: 'Indian Majority Act 1875 & Platform 18+ Eligibility Rule',
      platformImplementationStatus: 'IMPLEMENTED',
      enforceabilityNotes: 'Platform strictly restricts P2P lending/borrowing to age 18+. Commences 13 May 2027.',
    },
    {
      provisionSection: 'Sec_10',
      provisionTitle: 'Additional obligations of Significant Data Fiduciaries (DPO, Data Audit, DPIA)',
      gazetteNotificationRef: 'G.S.R. 843(E) Clause (c)',
      notificationDate: '2025-11-13',
      scheduledCommencementDate: '2027-05-13',
      interimLegalBasis: 'Pending Central Government SDF notification',
      platformImplementationStatus: 'PLANNED',
      enforceabilityNotes: 'Scheduled for 13 May 2027. Applicable only upon government designation as SDF.',
    },
    {
      provisionSection: 'Sec_11',
      provisionTitle: 'Right of Data Principal to access information about personal data (DSAR)',
      gazetteNotificationRef: 'G.S.R. 843(E) Clause (c)',
      notificationDate: '2025-11-13',
      scheduledCommencementDate: '2027-05-13',
      interimLegalBasis: 'Fair Practices Code & Consumer Transparency',
      platformImplementationStatus: 'PROACTIVE_ADOPTION',
      enforceabilityNotes: 'Scheduled to commence 18 months post-publication on 13 May 2027.',
    },
    {
      provisionSection: 'Sec_12',
      provisionTitle: 'Right of Data Principal to correction and erasure of personal data',
      gazetteNotificationRef: 'G.S.R. 843(E) Clause (c)',
      notificationDate: '2025-11-13',
      scheduledCommencementDate: '2027-05-13',
      interimLegalBasis: 'PMLA 2002 §12 & RBI KYC Directions (Statutory Override)',
      platformImplementationStatus: 'PROACTIVE_ADOPTION',
      enforceabilityNotes: 'Commences 13 May 2027. Subordinated to statutory PMLA retention obligations.',
    },
    {
      provisionSection: 'Sec_13',
      provisionTitle: 'Right of Data Principal of grievance redressal against Data Fiduciary',
      gazetteNotificationRef: 'G.S.R. 843(E) Clause (c)',
      notificationDate: '2025-11-13',
      scheduledCommencementDate: '2027-05-13',
      interimLegalBasis: 'RBI NBFC-P2P Directions 2025 Paragraphs 51–53',
      platformImplementationStatus: 'PROACTIVE_ADOPTION',
      enforceabilityNotes: 'Commences 13 May 2027. Grievance redressal currently enforced via RBI directions.',
    },
    {
      provisionSection: 'Sec_14',
      provisionTitle: 'Right of Data Principal to nominate upon death or incapacity',
      gazetteNotificationRef: 'G.S.R. 843(E) Clause (c)',
      notificationDate: '2025-11-13',
      scheduledCommencementDate: '2027-05-13',
      interimLegalBasis: 'Banking Regulation Act 1949 & Indian Succession Act',
      platformImplementationStatus: 'PROACTIVE_ADOPTION',
      enforceabilityNotes: 'Commences 13 May 2027. Platform captures lender nominee during onboarding.',
    },
    {
      provisionSection: 'Sec_15',
      provisionTitle: 'Duties of Data Principal (furnishing authentic information, no false claims)',
      gazetteNotificationRef: 'G.S.R. 843(E) Clause (c)',
      notificationDate: '2025-11-13',
      scheduledCommencementDate: '2027-05-13',
      interimLegalBasis: 'Indian Penal Code / BNS & Indian Contract Act',
      platformImplementationStatus: 'PROACTIVE_ADOPTION',
      enforceabilityNotes: 'Commences 13 May 2027.',
    },
    {
      provisionSection: 'Sec_16',
      provisionTitle: 'Processing of personal data outside India (Cross-border data transfers)',
      gazetteNotificationRef: 'G.S.R. 843(E) Clause (c)',
      notificationDate: '2025-11-13',
      scheduledCommencementDate: '2027-05-13',
      interimLegalBasis: 'RBI Localization Mandate (Local-Only Storage)',
      platformImplementationStatus: 'IMPLEMENTED',
      enforceabilityNotes: 'Commences 13 May 2027. Platform strictly enforces local India data residency.',
    },
    {
      provisionSection: 'Sec_17',
      provisionTitle: 'Statutory Exemptions (Enforcement of legal rights, Court orders, Prevention of financial crime)',
      gazetteNotificationRef: 'G.S.R. 843(E) Clause (c)',
      notificationDate: '2025-11-13',
      scheduledCommencementDate: '2027-05-13',
      interimLegalBasis: 'PMLA 2002 §12, Income Tax Act, and RBI KYC Directions',
      platformImplementationStatus: 'IMPLEMENTED',
      enforceabilityNotes: 'Commences 13 May 2027. Provides legal basis for refusing unlawful erasure requests.',
    },
    {
      provisionSection: 'Sec_27_28',
      provisionTitle: 'Comprehensive powers, functions, and inquiry procedures of Data Protection Board',
      gazetteNotificationRef: 'G.S.R. 843(E) Clause (c)',
      notificationDate: '2025-11-13',
      scheduledCommencementDate: '2027-05-13',
      interimLegalBasis: 'Statutory Regulatory Authority',
      platformImplementationStatus: 'PLANNED',
      enforceabilityNotes: 'Commences 13 May 2027 when Board commences full private complaint adjudication.',
    },
    {
      provisionSection: 'Sec_29_32',
      provisionTitle: 'Appeals to Appellate Tribunal (TDSAT), Alternative Dispute Resolution, and Voluntary Undertakings',
      gazetteNotificationRef: 'G.S.R. 843(E) Clause (c)',
      notificationDate: '2025-11-13',
      scheduledCommencementDate: '2027-05-13',
      interimLegalBasis: 'Statutory Judicial & ADR Oversight',
      platformImplementationStatus: 'PLANNED',
      enforceabilityNotes: 'Commences 13 May 2027.',
    },
    {
      provisionSection: 'Sec_33_34',
      provisionTitle: 'Penalties for statutory breaches and crediting to Consolidated Fund of India',
      gazetteNotificationRef: 'G.S.R. 843(E) Clause (c)',
      notificationDate: '2025-11-13',
      scheduledCommencementDate: '2027-05-13',
      interimLegalBasis: 'Statutory Penalty Regime',
      platformImplementationStatus: 'PLANNED',
      enforceabilityNotes: 'Commences 13 May 2027.',
    },
    {
      provisionSection: 'Sec_35_39',
      provisionTitle: 'Powers of Central Government: Calling info, issuing directions, blocking orders, overriding effect',
      gazetteNotificationRef: 'G.S.R. 843(E) Clause (c)',
      notificationDate: '2025-11-13',
      scheduledCommencementDate: '2027-05-13',
      interimLegalBasis: 'Sovereign Administrative Powers',
      platformImplementationStatus: 'IMPLEMENTED',
      enforceabilityNotes: 'Commences 13 May 2027.',
    },
    {
      provisionSection: 'Sec_44_Schedule',
      provisionTitle: 'Consequential amendments (IT Act §43A omission, RTI Act) and Schedule of Penalties',
      gazetteNotificationRef: 'G.S.R. 843(E) Clause (c)',
      notificationDate: '2025-11-13',
      scheduledCommencementDate: '2027-05-13',
      interimLegalBasis: 'Legislative Enactment',
      platformImplementationStatus: 'PLANNED',
      enforceabilityNotes: 'Commences 13 May 2027. Repeals IT Act Section 43A simultaneously with full enforcement.',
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
  public static getLegalContextForFeature(feature: 'CONSENT_WITHDRAWAL' | 'CONSENT_MANAGER_REGISTRATION' | 'DSAR_EXPORT' | 'UNBUNDLED_NOTICE'): {
    dpdpStatus: DpdpCommencementStatus;
    governingLegalBasis: string;
    isProactiveAdoption: boolean;
  } {
    switch (feature) {
      case 'CONSENT_WITHDRAWAL':
        // Scheduled for 13 May 2027 under G.S.R. 843(E) Clause (c) (Sec 6(4)-(6)). Operates proactively as internal privacy control.
        return {
          dpdpStatus: 'FUTURE_COMMENCEMENT',
          governingLegalBasis: 'Internal Privacy Control & DPDP Act 2023 Section 6(4)–(6) Proactive Implementation (Statutory commencement 13 May 2027)',
          isProactiveAdoption: true,
        };
      case 'CONSENT_MANAGER_REGISTRATION':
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
