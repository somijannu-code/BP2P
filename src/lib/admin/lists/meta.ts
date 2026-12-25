// Phase 95: what each staff list can be searched, filtered and sorted by.
//
// One definition shared by the screen (search box, filters, sort headers) and the API (which accepts only these
// values). No SQL here: this file is sent to the browser. The SQL behind each key is in the list's API route.

/** Without a label, the screen shows the usual plain words for the code (adminLabel). */
export interface ListOption { value: string; label?: string }
export interface ListFilterMeta { key: string; label: string; options: ListOption[]; /** Name of the choice that sets no filter (default "All"). */ blank?: string }
export interface ListMeta {
  /** Short name: the export address (/api/v1/admin/exports/<key>), its file name and its audit record. */
  key: string;
  /** Plural noun: "312 borrowers". */
  noun: string;
  searchLabel: string;
  searchHint: string;
  /** The search text is personal (an exact email or mobile): keep it out of the page address. */
  privateSearch?: boolean;
  filters: ListFilterMeta[];
  /** Whole-number filters set by a link from another screen, e.g. ?borrower=12. */
  ids?: Array<{ key: string; label: string }>;
  dateLabel?: string;
  sorts: Array<{ key: string; label: string }>;
  defaultSort: string;
  defaultDir: 'asc' | 'desc';
}

export const PAGE_SIZES = [25, 50, 100] as const;
export const EXPORT_ROW_CAP = 5000;
export const MAX_SEARCH_LENGTH = 100;

const opts = (...codes: string[]): ListOption[] => codes.map((value) => ({ value }));

export const DPD_BUCKET_LABELS: Record<string, string> = {
  NOT_DUE: 'Not due yet', DUE_TODAY: 'Due today', OVERDUE_1_7_DAYS: '1 to 7 days late', OVERDUE_8_30_DAYS: '8 to 30 days late',
  OVERDUE_31_60_DAYS: '31 to 60 days late', OVERDUE_61_90_DAYS: '61 to 90 days late', OVERDUE_90_PLUS_DAYS: 'More than 90 days late', SETTLED: 'Paid',
};
const dpd = (...codes: string[]): ListOption[] => codes.map((value) => ({ value, label: DPD_BUCKET_LABELS[value] }));
const LATE = dpd('OVERDUE_1_7_DAYS', 'OVERDUE_8_30_DAYS', 'OVERDUE_31_60_DAYS', 'OVERDUE_61_90_DAYS', 'OVERDUE_90_PLUS_DAYS');

const KYC_STATES: ListOption[] = [
  { value: 'VERIFIED', label: 'Verified' }, { value: 'IN_PROGRESS', label: 'In progress' },
  { value: 'NEEDS_REVIEW', label: 'Needs staff review' }, { value: 'REJECTED', label: 'Rejected' },
];
const ACCOUNT = opts('PENDING_VERIFICATION', 'ACTIVE', 'SUSPENDED', 'BLOCKED', 'DEACTIVATED');

export const LISTS = {
  borrowers: {
    key: 'borrowers', noun: 'borrowers', searchLabel: 'Search borrowers', searchHint: 'Name, email or customer number',
    filters: [{ key: 'kyc', label: 'Identity check', options: KYC_STATES }, { key: 'status', label: 'Account', options: ACCOUNT }],
    dateLabel: 'Joined',
    sorts: [{ key: 'joined', label: 'Joined' }, { key: 'name', label: 'Name' }, { key: 'requests', label: 'Loan requests' }],
    defaultSort: 'joined', defaultDir: 'desc',
  },
  lenders: {
    key: 'lenders', noun: 'lenders', searchLabel: 'Search lenders', searchHint: 'Name, email or customer number',
    filters: [
      { key: 'kyc', label: 'Identity check', options: KYC_STATES },
      { key: 'caStatus', label: 'Net-worth certificate', options: opts('UNVERIFIED', 'PENDING_REVIEW', 'VERIFIED', 'REJECTED', 'REVOKED', 'EXPIRED') },
      { key: 'status', label: 'Account', options: ACCOUNT },
    ],
    dateLabel: 'Joined',
    sorts: [{ key: 'joined', label: 'Joined' }, { key: 'name', label: 'Name' }, { key: 'committed', label: 'Committed' }],
    defaultSort: 'joined', defaultDir: 'desc',
  },
  kyc: {
    key: 'identity-checks', noun: 'identity checks', searchLabel: 'Search identity checks', searchHint: 'Customer name, email or number',
    filters: [
      { key: 'status', label: 'Result', options: opts('PENDING', 'MANUAL_REVIEW', 'VERIFIED', 'REJECTED', 'FAILED', 'INITIATED', 'SUBMITTED', 'PROCESSING', 'EXPIRED', 'CANCELLED') },
      { key: 'verificationType', label: 'Check', options: opts('PAN', 'BANK_ACCOUNT', 'CKYC', 'AADHAAR_OFFLINE', 'DOCUMENT') },
    ],
    ids: [{ key: 'customer', label: 'Customer' }], dateLabel: 'Started',
    sorts: [{ key: 'waiting', label: 'Needs work first' }, { key: 'started', label: 'Started' }, { key: 'updated', label: 'Last updated' }],
    defaultSort: 'waiting', defaultDir: 'asc',
  },
  documents: {
    key: 'documents', noun: 'documents', searchLabel: 'Search documents', searchHint: 'Customer name, number or file name',
    filters: [
      { key: 'documentType', label: 'Document', options: opts('PAN_CARD', 'AADHAAR_FRONT', 'AADHAAR_BACK', 'PASSPORT', 'VOTER_ID', 'DRIVING_LICENSE', 'BANK_STATEMENT', 'SALARY_SLIP', 'ITR_V', 'CA_NETWORTH_CERTIFICATE', 'BOARD_RESOLUTION', 'GST_CERTIFICATE', 'PARTNERSHIP_DEED') },
      { key: 'status', label: 'Status', options: opts('PENDING', 'VERIFIED', 'REJECTED', 'EXPIRED') },
      { key: 'scan', label: 'Virus scan', options: [{ value: 'CLEAN', label: 'Clean' }, { value: 'PENDING', label: 'Waiting' }, { value: 'SKIPPED', label: 'Not scanned' }, { value: 'INFECTED', label: 'Virus found' }, { value: 'QUARANTINED', label: 'Held back' }] },
    ],
    ids: [{ key: 'customer', label: 'Customer' }], dateLabel: 'Uploaded',
    sorts: [{ key: 'uploaded', label: 'Uploaded' }, { key: 'type', label: 'Document' }],
    defaultSort: 'uploaded', defaultDir: 'desc',
  },
  underwriting: {
    key: 'loan-requests', noun: 'loan requests', searchLabel: 'Search loan requests', searchHint: 'Reference, borrower name or number',
    filters: [
      { key: 'status', label: 'Status', options: opts('SUBMITTED', 'RESUBMITTED', 'UNDER_OPERATIONS_REVIEW', 'ADDITIONAL_INFORMATION_REQUIRED', 'RETURNED_TO_BORROWER', 'APPROVED_FOR_NEXT_STAGE', 'REJECTED', 'WITHDRAWN', 'READY_FOR_SUBMISSION', 'DRAFT') },
    ],
    ids: [{ key: 'borrower', label: 'Borrower' }], dateLabel: 'Created',
    sorts: [{ key: 'waiting', label: 'Needs work first' }, { key: 'created', label: 'Created' }, { key: 'amount', label: 'Amount' }],
    defaultSort: 'waiting', defaultDir: 'asc',
  },
  tasks: {
    key: 'review-tasks', noun: 'tasks', searchLabel: 'Search review tasks', searchHint: 'Task, application or borrower number',
    filters: [
      { key: 'state', label: 'Show', blank: 'Open and decided', options: [{ value: 'OPEN', label: 'Waiting for a decision' }, { value: 'DONE', label: 'Decided' }] },
      { key: 'status', label: 'Status', options: opts('PENDING', 'IN_REVIEW', 'INFO_REQUESTED', 'APPROVED', 'REJECTED') },
      { key: 'work', label: 'With', blank: 'Anyone', options: [{ value: 'MINE', label: 'With me' }, { value: 'NOBODY', label: 'Nobody yet' }, { value: 'LATE', label: 'Past its date' }] },
    ],
    ids: [{ key: 'borrower', label: 'Borrower' }], dateLabel: 'Raised',
    sorts: [{ key: 'waiting', label: 'Needs work first' }, { key: 'due', label: 'Finish by' }, { key: 'raised', label: 'Raised' }, { key: 'amount', label: 'Amount' }],
    defaultSort: 'waiting', defaultDir: 'asc',
  },
  listings: {
    key: 'listings', noun: 'listings', searchLabel: 'Search listings', searchHint: 'Listing number, code or request reference',
    filters: [
      { key: 'status', label: 'Status', options: opts('ACTIVE', 'FUNDING_IN_PROGRESS', 'PAUSED', 'FULLY_FUNDED', 'PENDING_LISTING_REVIEW', 'APPROVED_FOR_LISTING', 'DRAFT', 'EXPIRED', 'WITHDRAWN', 'REJECTED', 'CLOSED', 'CANCELLED') },
      { key: 'grade', label: 'Risk grade', options: opts('GRADE_A', 'GRADE_B', 'GRADE_C', 'GRADE_D') },
    ],
    ids: [{ key: 'borrower', label: 'Borrower' }], dateLabel: 'Created',
    sorts: [{ key: 'created', label: 'Created' }, { key: 'amount', label: 'Loan amount' }, { key: 'remaining', label: 'Still to fund' }, { key: 'closes', label: 'Closing date' }],
    defaultSort: 'created', defaultDir: 'desc',
  },
  commitments: {
    key: 'commitments', noun: 'commitments', searchLabel: 'Search commitments', searchHint: 'Lender name or number, listing number or code',
    filters: [{ key: 'status', label: 'Status', options: opts('COMMITTED', 'PENDING_CONFIRMATION', 'WITHDRAWN', 'CANCELLED', 'EXPIRED', 'CLOSED', 'DRAFT') }],
    ids: [{ key: 'lender', label: 'Lender' }, { key: 'listing', label: 'Listing' }], dateLabel: 'Made',
    sorts: [{ key: 'made', label: 'Made' }, { key: 'amount', label: 'Amount' }],
    defaultSort: 'made', defaultDir: 'desc',
  },
  agreements: {
    key: 'agreements', noun: 'agreements', searchLabel: 'Search agreements', searchHint: 'Agreement number, or borrower name or number',
    filters: [
      { key: 'status', label: 'Status', options: opts('AGREEMENT_DRAFT', 'AGREEMENT_PENDING_ACCEPTANCE', 'PARTIAL_ACCEPTANCE', 'ALL_PARTIES_ACCEPTED', 'PRE_DISBURSEMENT_READY', 'DISBURSED', 'CANCELLED', 'EXPIRED', 'INVALIDATED', 'REJECTED', 'SUPERSEDED') },
    ],
    ids: [{ key: 'borrower', label: 'Borrower' }, { key: 'lender', label: 'Lender' }], dateLabel: 'Created',
    sorts: [{ key: 'created', label: 'Created' }, { key: 'amount', label: 'Amount' }, { key: 'number', label: 'Agreement number' }],
    defaultSort: 'created', defaultDir: 'desc',
  },
  readiness: {
    key: 'readiness-checks', noun: 'readiness checks', searchLabel: 'Search readiness checks', searchHint: 'Listing number, code or borrower number',
    filters: [{ key: 'status', label: 'Result', options: opts('FORMATION_READY', 'FORMATION_BLOCKED', 'EVALUATING', 'REVOKED') }],
    ids: [{ key: 'borrower', label: 'Borrower' }], dateLabel: 'Checked',
    sorts: [{ key: 'checked', label: 'Checked' }, { key: 'amount', label: 'Loan amount' }],
    defaultSort: 'checked', defaultDir: 'desc',
  },
  desk: {
    key: 'disbursement-desk', noun: 'agreements', searchLabel: 'Search the disbursement desk', searchHint: 'Agreement number or borrower number',
    filters: [
      { key: 'stage', label: 'Next step', options: [
        { value: 'OPEN_FUNDING_CALL', label: 'Open funding call' }, { value: 'AWAITING_LENDER_PAYMENTS', label: 'Waiting for lenders to pay' },
        { value: 'REQUEST_DISBURSEMENT', label: 'Ready to request disbursement' }, { value: 'AWAITING_CHECKER_APPROVAL', label: 'Waiting for checker approval' },
        { value: 'READY_TO_EXECUTE', label: 'Approved, ready to execute' }, { value: 'DISBURSED', label: 'Disbursed' }, { value: 'FUNDING_CLOSED', label: 'Funding closed, lenders refunded' },
      ] },
    ],
    dateLabel: 'Last changed',
    sorts: [{ key: 'waiting', label: 'Needs work first' }, { key: 'changed', label: 'Last changed' }, { key: 'amount', label: 'Amount' }],
    defaultSort: 'waiting', defaultDir: 'asc',
  },
  schedules: {
    key: 'repayment-schedules', noun: 'loans', searchLabel: 'Search loans being repaid', searchHint: 'Agreement number, or borrower name or number',
    filters: [{ key: 'status', label: 'Status', options: opts('ACTIVE', 'COMPLETED', 'SETTLED', 'WRITTEN_OFF', 'IN_DEFAULT', 'CANCELLED') }],
    ids: [{ key: 'borrower', label: 'Borrower' }], dateLabel: 'Started',
    sorts: [{ key: 'started', label: 'Started' }, { key: 'outstanding', label: 'Still to pay' }, { key: 'principal', label: 'Loan amount' }],
    defaultSort: 'started', defaultDir: 'desc',
  },
  installments: {
    key: 'instalments', noun: 'instalments', searchLabel: 'Search instalments', searchHint: 'Agreement number, or borrower name or number',
    filters: [
      { key: 'status', label: 'Status', options: opts('OVERDUE', 'DUE', 'PARTIALLY_PAID', 'SCHEDULED', 'PAID', 'WAIVED', 'CANCELLED') },
      { key: 'late', label: 'How late', options: LATE },
    ],
    ids: [{ key: 'borrower', label: 'Borrower' }, { key: 'agreement', label: 'Agreement' }], dateLabel: 'Due',
    sorts: [{ key: 'due', label: 'Due date' }, { key: 'late', label: 'Days late' }, { key: 'outstanding', label: 'Still to pay' }],
    defaultSort: 'due', defaultDir: 'desc',
  },
  grievances: {
    key: 'grievances', noun: 'complaints', searchLabel: 'Search complaints', searchHint: 'Complaint number, subject or customer number',
    filters: [
      { key: 'status', label: 'Status', options: opts('SUBMITTED', 'ACKNOWLEDGED', 'IN_INVESTIGATION', 'REOPENED', 'ESCALATED_TO_GRO', 'ESCALATED_OMBUDSMAN', 'ESCALATED_TO_OMBUDSMAN', 'RESOLVED', 'CLOSED') },
      { key: 'priority', label: 'Priority', options: opts('NORMAL', 'HIGH', 'URGENT') },
      // The buttons of the complaints screen.
      { key: 'open', label: 'Open only', options: [{ value: '1', label: 'Yes' }] },
      { key: 'overdue', label: 'Overdue only', options: [{ value: '1', label: 'Yes' }] },
      { key: 'mine', label: 'Assigned to me', options: [{ value: '1', label: 'Yes' }] },
    ],
    ids: [{ key: 'customer', label: 'Customer' }], dateLabel: 'Raised',
    sorts: [{ key: 'raised', label: 'Raised' }], defaultSort: 'raised', defaultDir: 'desc',
  },
  overdue: {
    key: 'overdue-loans', noun: 'overdue loans', searchLabel: 'Search overdue loans', searchHint: 'Agreement number, or borrower name or number',
    filters: [
      { key: 'late', label: 'How late', options: LATE },
      { key: 'caseStatus', label: 'Case', options: opts('WATCHLIST', 'DELINQUENT_ACTIVE', 'ESCALATED', 'STANDARD_SERVICING') },
      { key: 'who', label: 'Assigned to', options: [{ value: 'ME', label: 'My cases' }, { value: 'NOBODY', label: 'Nobody yet' }] },
      { key: 'next', label: 'Follow-up', options: [{ value: 'DUE', label: 'Due today or earlier' }, { value: 'NEVER_CONTACTED', label: 'Never contacted' }, { value: 'BROKEN', label: 'Broken promise' }, { value: 'OPEN', label: 'Promise still open' }] },
    ],
    ids: [{ key: 'borrower', label: 'Borrower' }], dateLabel: 'Late since',
    sorts: [{ key: 'late', label: 'Days late' }, { key: 'amount', label: 'Overdue amount' }, { key: 'nextAction', label: 'Next action date' }],
    defaultSort: 'late', defaultDir: 'desc',
  },
  audit: {
    key: 'audit-logs', noun: 'entries', searchLabel: 'Search the audit log', searchHint: 'Action or record number',
    filters: [
      { key: 'source', label: 'Log', blank: 'Actions on the platform', options: [{ value: 'auth', label: 'Sign-ins and security' }] },
      { key: 'role', label: 'Done by', options: opts('BORROWER', 'LENDER', 'ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'KYC_OFFICER', 'UNDERWRITER', 'COMPLIANCE', 'FINANCE_OPERATOR', 'GRO', 'COLLECTIONS', 'AUDITOR', 'SYSTEM') },
    ],
    ids: [{ key: 'actorId', label: 'Sign-in number' }], dateLabel: 'Recorded',
    sorts: [{ key: 'recorded', label: 'Time' }], defaultSort: 'recorded', defaultDir: 'desc',
  },
  activity: {
    key: 'customer-activity', noun: 'entries', searchLabel: 'Search this customer’s activity', searchHint: 'Action',
    filters: [], dateLabel: 'Recorded',
    sorts: [{ key: 'recorded', label: 'Time' }], defaultSort: 'recorded', defaultDir: 'desc',
  },
  outbox: {
    key: 'email-outbox', noun: 'messages', searchLabel: 'Find a recipient', searchHint: 'Exact email address or mobile number', privateSearch: true,
    filters: [{ key: 'kind', label: 'Kind', options: [{ value: 'EMAIL', label: 'Emails' }, { value: 'SMS', label: 'Text messages' }] }],
    dateLabel: 'Sent',
    sorts: [{ key: 'sent', label: 'Sent' }], defaultSort: 'sent', defaultDir: 'desc',
  },
} satisfies Record<string, ListMeta>;

const ID_NUMBER = /^(?:[A-Z]{5}\d{4}[A-Z]|(?:\+?91)?[6-9]\d{9}|\d{12})$/i;
/** A full PAN, mobile or Aadhaar number: these must not end up in a page address, so lists do not take them. */
export function looksLikeIdNumber(text: string): boolean {
  return ID_NUMBER.test(text.replace(/[\s-]/g, ''));
}
export const ID_NUMBER_HINT = 'To find someone by PAN or mobile number, use Search at the top of the page. It keeps the number out of the page address.';
