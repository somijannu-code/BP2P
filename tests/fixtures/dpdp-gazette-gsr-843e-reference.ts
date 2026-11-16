// =============================================================================
// Statutory Benchmark Reference Fixture: DPDP Gazette Notification G.S.R. 843(E)
// Gazette Notification: Ministry of Electronics and Information Technology (MeitY)
// New Delhi, 13 November 2025 | Published in The Gazette of India, Extraordinary, Part II - Sec. 3(i)
// Exercising powers conferred by sub-section (2) of Section 1 of the DPDP Act, 2023 (22 of 2023)
// =============================================================================

export interface StatutoryGazetteProvision {
  sectionKey: string;
  coveredSections: string[];
  gazetteClause: 'Clause (a)' | 'Clause (b)' | 'Clause (c)';
  notificationDate: string; // YYYY-MM-DD
  statutoryEffectiveDate: string; // YYYY-MM-DD
  category: 'PUBLICATION_DATE' | 'ONE_YEAR' | 'EIGHTEEN_MONTHS';
  provisionSubject: string;
}

export const GAZETTE_GSR_843E_STATUTORY_REFERENCE: StatutoryGazetteProvision[] = [
  // Clause (a): Date of publication (13 November 2025)
  {
    sectionKey: 'Sec_1_2',
    coveredSections: ['1', '2'],
    gazetteClause: 'Clause (a)',
    notificationDate: '2025-11-13',
    statutoryEffectiveDate: '2025-11-13',
    category: 'PUBLICATION_DATE',
    provisionSubject: 'Short title, extent, commencement, application and definitions',
  },
  {
    sectionKey: 'Sec_18_26',
    coveredSections: ['18', '19', '20', '21', '22', '23', '24', '25', '26'],
    gazetteClause: 'Clause (a)',
    notificationDate: '2025-11-13',
    statutoryEffectiveDate: '2025-11-13',
    category: 'PUBLICATION_DATE',
    provisionSubject: 'Data Protection Board of India establishment, composition, qualifications, terms, proceedings',
  },
  {
    sectionKey: 'Sec_40_42_43',
    coveredSections: ['40', '42', '43'],
    gazetteClause: 'Clause (a)',
    notificationDate: '2025-11-13',
    statutoryEffectiveDate: '2025-11-13',
    category: 'PUBLICATION_DATE',
    provisionSubject: 'Rule-making powers of Central Government, Schedule amendments, and power to remove difficulties',
  },

  // Clause (b): Expiry of one year from publication (13 November 2026)
  {
    sectionKey: 'Sec_6_9',
    coveredSections: ['6(9)'],
    gazetteClause: 'Clause (b)',
    notificationDate: '2025-11-13',
    statutoryEffectiveDate: '2026-11-13',
    category: 'ONE_YEAR',
    provisionSubject: 'Registration of Consent Managers with Data Protection Board under Section 6(9)',
  },
  {
    sectionKey: 'Sec_27_1_d',
    coveredSections: ['27(1)(d)'],
    gazetteClause: 'Clause (b)',
    notificationDate: '2025-11-13',
    statutoryEffectiveDate: '2026-11-13',
    category: 'ONE_YEAR',
    provisionSubject: 'Powers of Data Protection Board to call for information and accept voluntary undertakings',
  },

  // Clause (c): Expiry of eighteen months from publication (13 May 2027)
  {
    sectionKey: 'Sec_3_4',
    coveredSections: ['3', '4'],
    gazetteClause: 'Clause (c)',
    notificationDate: '2025-11-13',
    statutoryEffectiveDate: '2027-05-13',
    category: 'EIGHTEEN_MONTHS',
    provisionSubject: 'Application of Act and grounds for processing digital personal data',
  },
  {
    sectionKey: 'Sec_5',
    coveredSections: ['5'],
    gazetteClause: 'Clause (c)',
    notificationDate: '2025-11-13',
    statutoryEffectiveDate: '2027-05-13',
    category: 'EIGHTEEN_MONTHS',
    provisionSubject: 'Notice requirements preceding or accompanying request for consent',
  },
  {
    sectionKey: 'Sec_6_4_6',
    coveredSections: ['6(4)', '6(5)', '6(6)'],
    gazetteClause: 'Clause (c)',
    notificationDate: '2025-11-13',
    statutoryEffectiveDate: '2027-05-13',
    category: 'EIGHTEEN_MONTHS',
    provisionSubject: 'Right of Data Principal to withdraw consent (Sec 6(4)), consequences (Sec 6(5)), and cessation of processing with processor propagation (Sec 6(6))',
  },
  {
    sectionKey: 'Sec_6_1_8',
    coveredSections: ['6(1)', '6(2)', '6(3)', '6(7)', '6(8)', '6(10)'],
    gazetteClause: 'Clause (c)',
    notificationDate: '2025-11-13',
    statutoryEffectiveDate: '2027-05-13',
    category: 'EIGHTEEN_MONTHS',
    provisionSubject: 'Consent validity, unbundling, and registered Consent Manager framework (except Sec 6(4)-(6) & 6(9))',
  },
  {
    sectionKey: 'Sec_7',
    coveredSections: ['7'],
    gazetteClause: 'Clause (c)',
    notificationDate: '2025-11-13',
    statutoryEffectiveDate: '2027-05-13',
    category: 'EIGHTEEN_MONTHS',
    provisionSubject: 'Certain legitimate uses for processing without consent',
  },
  {
    sectionKey: 'Sec_8',
    coveredSections: ['8'],
    gazetteClause: 'Clause (c)',
    notificationDate: '2025-11-13',
    statutoryEffectiveDate: '2027-05-13',
    category: 'EIGHTEEN_MONTHS',
    provisionSubject: 'General obligations of Data Fiduciary (security, breach reporting, accuracy, erasure)',
  },
  {
    sectionKey: 'Sec_9',
    coveredSections: ['9'],
    gazetteClause: 'Clause (c)',
    notificationDate: '2025-11-13',
    statutoryEffectiveDate: '2027-05-13',
    category: 'EIGHTEEN_MONTHS',
    provisionSubject: 'Processing of personal data of children and persons with disabilities',
  },
  {
    sectionKey: 'Sec_10',
    coveredSections: ['10'],
    gazetteClause: 'Clause (c)',
    notificationDate: '2025-11-13',
    statutoryEffectiveDate: '2027-05-13',
    category: 'EIGHTEEN_MONTHS',
    provisionSubject: 'Additional obligations of Significant Data Fiduciaries',
  },
  {
    sectionKey: 'Sec_11',
    coveredSections: ['11'],
    gazetteClause: 'Clause (c)',
    notificationDate: '2025-11-13',
    statutoryEffectiveDate: '2027-05-13',
    category: 'EIGHTEEN_MONTHS',
    provisionSubject: 'Right to access information about personal data (DSAR access)',
  },
  {
    sectionKey: 'Sec_12',
    coveredSections: ['12'],
    gazetteClause: 'Clause (c)',
    notificationDate: '2025-11-13',
    statutoryEffectiveDate: '2027-05-13',
    category: 'EIGHTEEN_MONTHS',
    provisionSubject: 'Right to correction and erasure of personal data',
  },
  {
    sectionKey: 'Sec_13',
    coveredSections: ['13'],
    gazetteClause: 'Clause (c)',
    notificationDate: '2025-11-13',
    statutoryEffectiveDate: '2027-05-13',
    category: 'EIGHTEEN_MONTHS',
    provisionSubject: 'Right of grievance redressal against Data Fiduciary',
  },
  {
    sectionKey: 'Sec_14',
    coveredSections: ['14'],
    gazetteClause: 'Clause (c)',
    notificationDate: '2025-11-13',
    statutoryEffectiveDate: '2027-05-13',
    category: 'EIGHTEEN_MONTHS',
    provisionSubject: 'Right to nominate representative in event of death or incapacity',
  },
  {
    sectionKey: 'Sec_15',
    coveredSections: ['15'],
    gazetteClause: 'Clause (c)',
    notificationDate: '2025-11-13',
    statutoryEffectiveDate: '2027-05-13',
    category: 'EIGHTEEN_MONTHS',
    provisionSubject: 'Duties of Data Principal (furnishing authentic info, no frivolous complaints)',
  },
  {
    sectionKey: 'Sec_16',
    coveredSections: ['16'],
    gazetteClause: 'Clause (c)',
    notificationDate: '2025-11-13',
    statutoryEffectiveDate: '2027-05-13',
    category: 'EIGHTEEN_MONTHS',
    provisionSubject: 'Processing of personal data outside India (cross-border transfers)',
  },
  {
    sectionKey: 'Sec_17',
    coveredSections: ['17'],
    gazetteClause: 'Clause (c)',
    notificationDate: '2025-11-13',
    statutoryEffectiveDate: '2027-05-13',
    category: 'EIGHTEEN_MONTHS',
    provisionSubject: 'Statutory Exemptions (legal claims, court orders, prevention of financial crime)',
  },
  {
    sectionKey: 'Sec_27_28',
    coveredSections: ['27(except 1d)', '28'],
    gazetteClause: 'Clause (c)',
    notificationDate: '2025-11-13',
    statutoryEffectiveDate: '2027-05-13',
    category: 'EIGHTEEN_MONTHS',
    provisionSubject: 'Comprehensive powers, functions, and inquiry procedures of Data Protection Board',
  },
  {
    sectionKey: 'Sec_29_32',
    coveredSections: ['29', '30', '31', '32'],
    gazetteClause: 'Clause (c)',
    notificationDate: '2025-11-13',
    statutoryEffectiveDate: '2027-05-13',
    category: 'EIGHTEEN_MONTHS',
    provisionSubject: 'Appeals to TDSAT, Alternative Dispute Resolution, voluntary undertakings execution',
  },
  {
    sectionKey: 'Sec_33_34',
    coveredSections: ['33', '34'],
    gazetteClause: 'Clause (c)',
    notificationDate: '2025-11-13',
    statutoryEffectiveDate: '2027-05-13',
    category: 'EIGHTEEN_MONTHS',
    provisionSubject: 'Penalties for statutory breaches and crediting to Consolidated Fund of India',
  },
  {
    sectionKey: 'Sec_35_39',
    coveredSections: ['35', '36', '37', '38', '39'],
    gazetteClause: 'Clause (c)',
    notificationDate: '2025-11-13',
    statutoryEffectiveDate: '2027-05-13',
    category: 'EIGHTEEN_MONTHS',
    provisionSubject: 'Powers of Central Government (calling info, directions, blocking orders, overriding effect)',
  },
  {
    sectionKey: 'Sec_44_Schedule',
    coveredSections: ['44', 'Schedule'],
    gazetteClause: 'Clause (c)',
    notificationDate: '2025-11-13',
    statutoryEffectiveDate: '2027-05-13',
    category: 'EIGHTEEN_MONTHS',
    provisionSubject: 'Consequential amendments (repeal of IT Act Section 43A) and Schedule of monetary penalties',
  },
];
