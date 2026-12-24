// Phase 79: one source of truth for which staff page a role can open.
//
// The staff menu, the overview tiles and the tests all read this table. Each page lists the
// rule its main API enforces: a permission (`permission`, for AdminRbacService.authorize) or an
// exact role list (`roles`, for requireExactRole). The server still enforces every rule; this table only keeps
// the screens from offering a page whose API would answer 403.
//
// Display only: nothing here grants access.

export interface AdminPageAccess {
  /** Admin permission the page's main API requires (APIs that call AdminRbacService.authorize). */
  permission?: string;
  /** Exact roles the page's main API admits (APIs that call requireExactRole / isOperations). */
  roles?: readonly string[];
  /** Main API the page loads, for documentation and tests. */
  api: string;
  /** Why the rule is what it is, where it is not obvious. */
  note?: string;
}

export const ADMIN_PAGE_ACCESS: Record<string, AdminPageAccess> = {
  '/admin': { permission: 'VIEW_EXECUTIVE_OVERVIEW', api: '/api/v1/admin/overview' },
  '/admin/borrowers': { permission: 'VIEW_BORROWERS', api: '/api/v1/admin/borrowers' },
  '/admin/lenders': { permission: 'VIEW_LENDERS', api: '/api/v1/admin/lenders' },
  '/admin/kyc': { permission: 'VIEW_KYC_QUEUE', api: '/api/v1/admin/kyc' },
  '/admin/underwriting': { permission: 'VIEW_UNDERWRITING_QUEUE', api: '/api/v1/admin/underwriting' },
  '/admin/marketplace': {
    permission: 'VIEW_MARKETPLACE_OVERSIGHT',
    api: '/api/v1/admin/marketplace-oversight',
    note: 'The "To list" and "Funding deadlines" queues on this page are operations-only; other roles see a no-access note there.',
  },
  '/admin/commitments': { permission: 'VIEW_MARKETPLACE_OVERSIGHT', api: '/api/v1/admin/marketplace-oversight' },
  '/admin/loans': { permission: 'VIEW_LOAN_OPERATIONS', api: '/api/v1/admin/loan-operations' },
  '/admin/agreements': { permission: 'VIEW_LOAN_OPERATIONS', api: '/api/v1/admin/loan-operations' },
  '/admin/disbursement-readiness': { roles: ['OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'ADMIN'], api: '/api/v1/operations/loan-formation/evaluations', note: 'API checks isOperations.' },
  '/admin/disbursements': { roles: ['OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'OPERATIONS', 'ADMIN', 'COMPLIANCE', 'AUDITOR', 'FINANCE_OPERATOR'], api: '/api/v1/operations/disbursement-desk' },
  '/admin/reconciliation': { roles: ['OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'OPERATIONS', 'ADMIN', 'COMPLIANCE', 'AUDITOR', 'FINANCE_OPERATOR'], api: '/api/v1/operations/reconciliation/accounts' },
  '/admin/ledger': { roles: ['OPERATIONS_CHECKER', 'ADMIN', 'COMPLIANCE', 'AUDITOR'], api: '/api/v1/operations/ledger/trial-balance' },
  '/admin/servicing': { permission: 'VIEW_SERVICING_OVERSIGHT', api: '/api/v1/admin/servicing' },
  '/admin/delinquency': {
    roles: ['OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'ADMIN'],
    api: '/api/v1/admin/operations/stats',
    note: 'The overdue stats API admits these exact roles only. COLLECTIONS, COMPLIANCE and AUDITOR hold VIEW_DELINQUENCY_COLLECTIONS but the API refuses them: an open owner decision (widen the API) — the menu follows the API, never the other way round.',
  },
  '/admin/grievances': { permission: 'VIEW_GRIEVANCES', api: '/api/v1/admin/grievances' },
  '/admin/compliance': { permission: 'VIEW_COMPLIANCE_CENTRE', api: '/api/v1/admin/compliance-centre' },
  '/admin/privacy': { permission: 'VIEW_PRIVACY_GOVERNANCE', api: '/api/v1/admin/privacy' },
  '/admin/audit-logs': { permission: 'VIEW_AUDIT_LOGS', api: '/api/v1/admin/audit-logs' },
  '/admin/documents': { permission: 'VIEW_DOCUMENT_VAULT', api: '/api/v1/admin/documents' },
  '/admin/analytics': { permission: 'VIEW_REPORTS_ANALYTICS', api: '/api/v1/admin/analytics' },
  '/admin/staff': { permission: 'VIEW_STAFF_DIRECTORY', api: '/api/v1/admin/staff' },
  '/admin/settings': { permission: 'VIEW_SYSTEM_CONFIG', api: '/api/v1/admin/config' },
  // Phase 92: two-person changes (each role sees only the kinds it may ask for or decide), own sign-in security, customer blocks.
  '/admin/access-requests': { roles: ['ADMIN', 'COMPLIANCE', 'OPERATIONS_CHECKER', 'AUDITOR'], api: '/api/v1/admin/access-requests' },
  '/admin/my-security': { roles: ['ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'KYC_OFFICER', 'UNDERWRITER', 'COMPLIANCE', 'FINANCE_OPERATOR', 'GRO', 'COLLECTIONS', 'AUDITOR'], api: '/api/v1/admin/me/security', note: 'Every staff role; only ever the signed-in person\'s own account.' },
  '/admin/account-blocks': { roles: ['ADMIN', 'COMPLIANCE', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'AUDITOR'], api: '/api/v1/admin/account-blocks', note: 'Auditors read only. Restricted reasons are hidden from operations by the API.' },
  // Phase 93: ongoing customer checks and registers. Suspicious activity is never offered to any other role; every staff role may submit a concern.
  '/admin/rescreening': { roles: ['ADMIN', 'COMPLIANCE'], api: '/api/v1/admin/rescreening' },
  '/admin/kyc-refresh': { roles: ['ADMIN', 'COMPLIANCE', 'KYC_OFFICER', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'AUDITOR'], api: '/api/v1/admin/kyc-refresh' },
  '/admin/suspicious-activity': { roles: ['ADMIN', 'COMPLIANCE'], api: '/api/v1/admin/suspicious-activity' },
  '/admin/report-concern': { roles: ['ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'KYC_OFFICER', 'UNDERWRITER', 'COMPLIANCE', 'FINANCE_OPERATOR', 'GRO', 'COLLECTIONS', 'AUDITOR'], api: '/api/v1/admin/concerns', note: 'Submit only: the person who submits cannot see the case.' },
  '/admin/providers-register': { roles: ['ADMIN', 'COMPLIANCE', 'AUDITOR'], api: '/api/v1/admin/providers-register', note: 'Auditors read only.' },
  // Phase 82 (K1): screens for routes that were API-only. Roles copied from each route's requireExactRole.
  '/admin/servicing-reconciliation': {
    roles: ['OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'OPERATIONS', 'ADMIN'],
    api: '/api/v1/servicing/reconciliation/cases',
    note: 'Sections are narrower: run (ADMIN, OPERATIONS, maker, checker), daily batches (OPERATIONS, ADMIN), review and chronology (checker, ADMIN), verify evidence (checker, ADMIN, COMPLIANCE).',
  },
  '/admin/servicing-cases': {
    roles: ['ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER'],
    api: '/api/v1/servicing/operations/dashboard',
    note: 'Notes use the same roles; the evidence list needs VIEW_SERVICING_OVERSIGHT or VIEW_DOCUMENT_VAULT and is hidden otherwise.',
  },
  '/admin/tasks': {
    roles: ['ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER'],
    api: '/api/v1/admin/tasks',
    note: 'Decisions (POST /api/v1/admin/tasks/[id]) admit ADMIN, OPERATIONS and OPERATIONS_CHECKER only.',
  },
  '/admin/integrations': { roles: ['ADMIN', 'OPERATIONS', 'COMPLIANCE'], api: '/api/v1/admin/integrations' },
  '/admin/outbox': { roles: ['ADMIN', 'COMPLIANCE'], api: '/api/v1/admin/outbox', note: 'Sandbox only (Phase 82); listed under Settings.' },
  // Phase 87: requests (ADMIN, COMPLIANCE), approvals (ADMIN, COMPLIANCE, OPERATIONS_CHECKER, never the requester), downloads (requester only).
  '/admin/business-continuity': { roles: ['ADMIN', 'COMPLIANCE', 'OPERATIONS_CHECKER', 'AUDITOR'], api: '/api/v1/admin/bcp-register', note: 'Auditors see counts, totals and fingerprints only; they cannot request, approve or download.' },
  // Phase 90: how the paid-out loans are doing (counts and amounts only, read only).
  '/admin/credit-quality': { permission: 'VIEW_REPORTS_ANALYTICS', api: '/api/v1/admin/credit-quality' },
  // Phase 88: the para 75 quarterly return (read only; nothing is filed from the platform).
  // Phase 91: complaints report for the Board; borrowers with trouble paying; nominee claims.
  '/admin/complaint-report': { roles: ['ADMIN', 'COMPLIANCE', 'GRO', 'AUDITOR'], api: '/api/v1/admin/complaint-report', note: 'Observations and Board reviews are written by ADMIN and COMPLIANCE only.' },
  '/admin/payment-help': { roles: ['ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'COLLECTIONS', 'COMPLIANCE', 'GRO', 'AUDITOR'], api: '/api/v1/admin/payment-help', note: 'COMPLIANCE, GRO and AUDITOR read only.' },
  '/admin/nominee-claims': { roles: ['ADMIN', 'COMPLIANCE', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'GRO', 'AUDITOR'], api: '/api/v1/admin/nominee-claims', note: 'A different person decides: ADMIN, COMPLIANCE or OPERATIONS_CHECKER.' },
  '/admin/regulatory-returns': { roles: ['ADMIN', 'COMPLIANCE', 'AUDITOR', 'FINANCE_OPERATOR'], api: '/api/v1/admin/regulatory-returns/quarterly' },
  // Phase 93: permission-scoped staff alerts summary (header notification bell destination).
  '/admin/alerts': { permission: 'VIEW_EXECUTIVE_OVERVIEW', api: '/api/v1/admin/alerts' },
};

export interface StaffViewerLike {
  role: string;
  permissions: readonly string[];
}

/** True when the viewer's role can open the page (its main API would not answer 403). */
export function canOpenAdminPage(href: string, viewer: StaffViewerLike | null | undefined): boolean {
  if (!viewer) return false;
  const rule = ADMIN_PAGE_ACCESS[href];
  if (!rule) return false;
  if (rule.roles) return rule.roles.includes(viewer.role);
  return Boolean(rule.permission && viewer.permissions.includes(rule.permission));
}

/** The same check for a link to one record or a filtered list, e.g. "/admin/borrowers/12" or "/admin/loans?search=X". */
export function canOpenAdminHref(href: string, viewer: StaffViewerLike | null | undefined): boolean {
  const path = href.split(/[?#]/)[0];
  const page = Object.keys(ADMIN_PAGE_ACCESS).filter((k) => path === k || (k !== '/admin' && path.startsWith(`${k}/`))).sort((a, b) => b.length - a.length)[0];
  return Boolean(page && canOpenAdminPage(page, viewer));
}
