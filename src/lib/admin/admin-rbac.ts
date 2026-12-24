// =============================================================================
// Phase 21 Admin, Operations & Compliance Portal — Deny-By-Default RBAC Matrix
// Strict Server-Side Authorization (Zero wildcard bypasses, zero client trust)
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { AuthContext, RBACGuard, UserRole } from '@/lib/auth/rbac';
import { internalErrorMessage, redactInternal } from '@/lib/http/safe-error';

export type AdminPermission =
  | 'VIEW_EXECUTIVE_OVERVIEW'
  | 'VIEW_BORROWERS'
  | 'VIEW_BORROWER_DOCUMENTS'
  | 'ADD_BORROWER_NOTE'
  | 'VIEW_LENDERS'
  | 'ADD_LENDER_NOTE'
  | 'SUBMIT_CA_CERT_MAKER'
  | 'DECIDE_CA_CERT_CHECKER'
  | 'VIEW_KYC_QUEUE'
  | 'ASSIGN_KYC_CASE'
  | 'RECOMMEND_KYC_CASE'
  | 'DECIDE_KYC_CASE'
  | 'VIEW_UNDERWRITING_QUEUE'
  | 'PERFORM_UNDERWRITING_REVIEW'
  | 'DECIDE_UNDERWRITING_CHECKER'
  | 'VIEW_MARKETPLACE_OVERSIGHT'
  | 'MODERATE_MARKETPLACE_LISTING'
  | 'VIEW_LOAN_OPERATIONS'
  | 'MANAGE_LOAN_FORMATION_MAKER'
  | 'DECIDE_LOAN_FORMATION_CHECKER'
  | 'PUBLISH_AGREEMENT'
  | 'VIEW_SERVICING_OVERSIGHT'
  | 'EXECUTE_SIMULATED_SERVICING'
  | 'VIEW_DELINQUENCY_COLLECTIONS'
  | 'MANAGE_COLLECTIONS'
  | 'VIEW_GRIEVANCES'
  | 'MANAGE_GRIEVANCES'
  | 'ESCALATE_GRIEVANCE'
  | 'VIEW_COMPLIANCE_CENTRE'
  | 'MANAGE_COMPLIANCE_TASKS'
  | 'APPROVE_COMPLIANCE_TASK'
  | 'VIEW_PRIVACY_GOVERNANCE'
  | 'RECOMMEND_PRIVACY_GOVERNANCE'
  | 'MANAGE_PRIVACY_GOVERNANCE'
  | 'VIEW_AUDIT_LOGS'
  | 'VIEW_DOCUMENT_VAULT'
  | 'VIEW_REPORTS_ANALYTICS'
  | 'VIEW_STAFF_DIRECTORY'
  | 'MANAGE_STAFF_ROLES'
  | 'VIEW_SYSTEM_CONFIG'
  | 'UPDATE_SYSTEM_CONFIG';

export interface StaffRoleDefinition {
  role: UserRole;
  label: string;
  description: string;
  readOnly: boolean;
  permissions: readonly AdminPermission[];
}

const ALL_ADMIN_PERMISSIONS: readonly AdminPermission[] = [
  'VIEW_EXECUTIVE_OVERVIEW',
  'VIEW_BORROWERS',
  'VIEW_BORROWER_DOCUMENTS',
  'ADD_BORROWER_NOTE',
  'VIEW_LENDERS',
  'ADD_LENDER_NOTE',
  'SUBMIT_CA_CERT_MAKER',
  'DECIDE_CA_CERT_CHECKER',
  'VIEW_KYC_QUEUE',
  'ASSIGN_KYC_CASE',
  'RECOMMEND_KYC_CASE',
  'DECIDE_KYC_CASE',
  'VIEW_UNDERWRITING_QUEUE',
  'PERFORM_UNDERWRITING_REVIEW',
  'DECIDE_UNDERWRITING_CHECKER',
  'VIEW_MARKETPLACE_OVERSIGHT',
  'MODERATE_MARKETPLACE_LISTING',
  'VIEW_LOAN_OPERATIONS',
  'MANAGE_LOAN_FORMATION_MAKER',
  'DECIDE_LOAN_FORMATION_CHECKER',
  'PUBLISH_AGREEMENT',
  'VIEW_SERVICING_OVERSIGHT',
  'EXECUTE_SIMULATED_SERVICING',
  'VIEW_DELINQUENCY_COLLECTIONS',
  'MANAGE_COLLECTIONS',
  'VIEW_GRIEVANCES',
  'MANAGE_GRIEVANCES',
  'ESCALATE_GRIEVANCE',
  'VIEW_COMPLIANCE_CENTRE',
  'MANAGE_COMPLIANCE_TASKS',
  'APPROVE_COMPLIANCE_TASK',
  'VIEW_PRIVACY_GOVERNANCE',
  'RECOMMEND_PRIVACY_GOVERNANCE',
  'MANAGE_PRIVACY_GOVERNANCE',
  'VIEW_AUDIT_LOGS',
  'VIEW_DOCUMENT_VAULT',
  'VIEW_REPORTS_ANALYTICS',
  'VIEW_STAFF_DIRECTORY',
  'MANAGE_STAFF_ROLES',
  'VIEW_SYSTEM_CONFIG',
  'UPDATE_SYSTEM_CONFIG',
];

export const ADMIN_ROLE_DEFINITIONS: Record<string, StaffRoleDefinition> = {
  ADMIN: {
    role: 'ADMIN',
    label: 'Platform Super Administrator',
    description: 'Full administrative oversight, staff governance, and system configuration (dual-control & audit preserved).',
    readOnly: false,
    permissions: ALL_ADMIN_PERMISSIONS,
  },
  OPERATIONS: {
    role: 'OPERATIONS',
    label: 'Operations Administrator',
    description: 'Day-to-day lending, underwriting, marketplace, servicing, and operations coordination without staff role mutation.',
    readOnly: false,
    permissions: [
      'VIEW_EXECUTIVE_OVERVIEW',
      'VIEW_BORROWERS',
      'VIEW_BORROWER_DOCUMENTS',
      'ADD_BORROWER_NOTE',
      'VIEW_LENDERS',
      'ADD_LENDER_NOTE',
      'SUBMIT_CA_CERT_MAKER',
      'VIEW_KYC_QUEUE',
      'ASSIGN_KYC_CASE',
      'RECOMMEND_KYC_CASE',
      'VIEW_UNDERWRITING_QUEUE',
      'PERFORM_UNDERWRITING_REVIEW',
      'VIEW_MARKETPLACE_OVERSIGHT',
      'MODERATE_MARKETPLACE_LISTING',
      'VIEW_LOAN_OPERATIONS',
      'MANAGE_LOAN_FORMATION_MAKER',
      'PUBLISH_AGREEMENT',
      'VIEW_SERVICING_OVERSIGHT',
      'EXECUTE_SIMULATED_SERVICING',
      'VIEW_DELINQUENCY_COLLECTIONS',
      'VIEW_GRIEVANCES',
      'VIEW_COMPLIANCE_CENTRE',
      'MANAGE_COMPLIANCE_TASKS',
      'VIEW_PRIVACY_GOVERNANCE',
      'RECOMMEND_PRIVACY_GOVERNANCE',
      'VIEW_DOCUMENT_VAULT',
      'VIEW_REPORTS_ANALYTICS',
      'VIEW_STAFF_DIRECTORY',
      'VIEW_SYSTEM_CONFIG',
    ],
  },
  OPERATIONS_MAKER: {
    role: 'OPERATIONS_MAKER',
    label: 'Operations Maker',
    description: 'First-line verification & readiness Maker; prohibited from approving Checker decisions.',
    readOnly: false,
    permissions: [
      'VIEW_EXECUTIVE_OVERVIEW',
      'VIEW_BORROWERS',
      'ADD_BORROWER_NOTE',
      'VIEW_LENDERS',
      'ADD_LENDER_NOTE',
      'SUBMIT_CA_CERT_MAKER',
      'VIEW_KYC_QUEUE',
      'ASSIGN_KYC_CASE',
      'RECOMMEND_KYC_CASE',
      'VIEW_MARKETPLACE_OVERSIGHT',
      'VIEW_LOAN_OPERATIONS',
      'MANAGE_LOAN_FORMATION_MAKER',
      'VIEW_SERVICING_OVERSIGHT',
      'VIEW_COMPLIANCE_CENTRE',
      'VIEW_PRIVACY_GOVERNANCE',
      'RECOMMEND_PRIVACY_GOVERNANCE',
      'VIEW_DOCUMENT_VAULT',
    ],
  },
  OPERATIONS_CHECKER: {
    role: 'OPERATIONS_CHECKER',
    label: 'Operations Checker',
    description: 'Independent second-line Checker for Maker-Checker approvals; cannot self-approve own submissions.',
    readOnly: false,
    permissions: [
      'VIEW_EXECUTIVE_OVERVIEW',
      'VIEW_BORROWERS',
      'VIEW_BORROWER_DOCUMENTS',
      'VIEW_LENDERS',
      'DECIDE_CA_CERT_CHECKER',
      'VIEW_KYC_QUEUE',
      // Underwriting: sees the queue and gives the checker decision only (never starts a review or acts as maker).
      'VIEW_UNDERWRITING_QUEUE',
      'DECIDE_UNDERWRITING_CHECKER',
      'VIEW_MARKETPLACE_OVERSIGHT',
      'MODERATE_MARKETPLACE_LISTING',
      'VIEW_LOAN_OPERATIONS',
      'DECIDE_LOAN_FORMATION_CHECKER',
      'PUBLISH_AGREEMENT',
      'VIEW_SERVICING_OVERSIGHT',
      'VIEW_COMPLIANCE_CENTRE',
      'VIEW_PRIVACY_GOVERNANCE',
      'MANAGE_PRIVACY_GOVERNANCE',
      'VIEW_AUDIT_LOGS',
      'VIEW_DOCUMENT_VAULT',
      'VIEW_REPORTS_ANALYTICS',
    ],
  },
  KYC_OFFICER: {
    role: 'KYC_OFFICER',
    label: 'KYC Officer',
    description: 'Scoped to borrower/lender KYC verification cases and permitted document metadata inspection.',
    readOnly: false,
    permissions: [
      'VIEW_EXECUTIVE_OVERVIEW',
      'VIEW_BORROWERS',
      'VIEW_BORROWER_DOCUMENTS',
      'ADD_BORROWER_NOTE',
      'VIEW_LENDERS',
      'ADD_LENDER_NOTE',
      'VIEW_KYC_QUEUE',
      'ASSIGN_KYC_CASE',
      'RECOMMEND_KYC_CASE',
      'VIEW_DOCUMENT_VAULT',
    ],
  },
  UNDERWRITER: {
    role: 'UNDERWRITER',
    label: 'Underwriter',
    description: 'Scoped to credit underwriting queue, FOIR/eligibility assessment, and listing handoff.',
    readOnly: false,
    permissions: [
      'VIEW_EXECUTIVE_OVERVIEW',
      'VIEW_BORROWERS',
      'VIEW_BORROWER_DOCUMENTS',
      'ADD_BORROWER_NOTE',
      'VIEW_UNDERWRITING_QUEUE',
      'PERFORM_UNDERWRITING_REVIEW',
      'VIEW_MARKETPLACE_OVERSIGHT',
      'VIEW_DOCUMENT_VAULT',
      'VIEW_REPORTS_ANALYTICS',
    ],
  },
  COMPLIANCE: {
    role: 'COMPLIANCE',
    label: 'Compliance Officer',
    description: 'Regulatory monitoring, independent KYC/AML checker decisions, CA cert approvals, audit logs, and compliance evidence.',
    readOnly: false,
    permissions: [
      'VIEW_EXECUTIVE_OVERVIEW',
      'VIEW_BORROWERS',
      'VIEW_BORROWER_DOCUMENTS',
      'VIEW_LENDERS',
      'DECIDE_CA_CERT_CHECKER',
      'VIEW_KYC_QUEUE',
      'DECIDE_KYC_CASE',
      'VIEW_UNDERWRITING_QUEUE',
      'VIEW_MARKETPLACE_OVERSIGHT',
      'VIEW_LOAN_OPERATIONS',
      'DECIDE_LOAN_FORMATION_CHECKER',
      'VIEW_SERVICING_OVERSIGHT',
      'VIEW_DELINQUENCY_COLLECTIONS',
      'VIEW_GRIEVANCES',
      'VIEW_COMPLIANCE_CENTRE',
      'MANAGE_COMPLIANCE_TASKS',
      'APPROVE_COMPLIANCE_TASK',
      'VIEW_PRIVACY_GOVERNANCE',
      'RECOMMEND_PRIVACY_GOVERNANCE',
      'MANAGE_PRIVACY_GOVERNANCE',
      'VIEW_AUDIT_LOGS',
      'VIEW_DOCUMENT_VAULT',
      'VIEW_REPORTS_ANALYTICS',
      'VIEW_STAFF_DIRECTORY', // Phase 92: asks for and approves staff access changes
      'VIEW_SYSTEM_CONFIG',
    ],
  },
  FINANCE_OPERATOR: {
    role: 'FINANCE_OPERATOR',
    label: 'Finance / Settlement Operator',
    description: 'Scoped to loan formation readiness, agreements, repayment servicing, simulated settlements, and analytics.',
    readOnly: false,
    permissions: [
      'VIEW_EXECUTIVE_OVERVIEW',
      'VIEW_LENDERS',
      'VIEW_MARKETPLACE_OVERSIGHT',
      'VIEW_LOAN_OPERATIONS',
      'MANAGE_LOAN_FORMATION_MAKER',
      'PUBLISH_AGREEMENT',
      'VIEW_SERVICING_OVERSIGHT',
      'EXECUTE_SIMULATED_SERVICING',
      'VIEW_REPORTS_ANALYTICS',
    ],
  },
  GRO: {
    role: 'GRO',
    label: 'Grievance Redressal Officer (GRO)',
    description: 'Scoped to institutional grievance ticket management, SLA tracking, and RB-IOS escalations.',
    readOnly: false,
    permissions: [
      'VIEW_EXECUTIVE_OVERVIEW',
      'VIEW_BORROWERS',
      'VIEW_LENDERS',
      'VIEW_GRIEVANCES',
      'MANAGE_GRIEVANCES',
      'ESCALATE_GRIEVANCE',
      'VIEW_COMPLIANCE_CENTRE',
      'VIEW_PRIVACY_GOVERNANCE',
    ],
  },
  COLLECTIONS: {
    role: 'COLLECTIONS',
    label: 'Collections Recovery Operator',
    description: 'Strictly scoped to delinquency monitoring and fair-practices collection follow-ups (prohibited from ledger mutations).',
    readOnly: false,
    permissions: [
      'VIEW_EXECUTIVE_OVERVIEW',
      'VIEW_DELINQUENCY_COLLECTIONS',
      'MANAGE_COLLECTIONS',
    ],
  },
  AUDITOR: {
    role: 'AUDITOR',
    label: 'Auditor / Read-Only Reviewer',
    description: 'Strict read-only oversight across operational queues, compliance register, audit trail, and reports.',
    readOnly: true,
    permissions: [
      'VIEW_EXECUTIVE_OVERVIEW',
      'VIEW_BORROWERS',
      'VIEW_LENDERS',
      'VIEW_KYC_QUEUE',
      'VIEW_UNDERWRITING_QUEUE',
      'VIEW_MARKETPLACE_OVERSIGHT',
      'VIEW_LOAN_OPERATIONS',
      'VIEW_SERVICING_OVERSIGHT',
      'VIEW_DELINQUENCY_COLLECTIONS',
      'VIEW_GRIEVANCES',
      'VIEW_COMPLIANCE_CENTRE',
      'VIEW_PRIVACY_GOVERNANCE',
      'VIEW_AUDIT_LOGS',
      'VIEW_DOCUMENT_VAULT',
      'VIEW_REPORTS_ANALYTICS',
      'VIEW_STAFF_DIRECTORY',
      'VIEW_SYSTEM_CONFIG',
    ],
  },
};

export const PRIVILEGED_STAFF_ROLES: ReadonlySet<UserRole> = new Set(
  Object.keys(ADMIN_ROLE_DEFINITIONS) as UserRole[]
);

export class AdminRbacService {
  public static isPrivilegedStaffRole(role: string): boolean {
    return PRIVILEGED_STAFF_ROLES.has(role as UserRole);
  }

  public static getPermissionsForRole(role: string): AdminPermission[] {
    const def = ADMIN_ROLE_DEFINITIONS[role];
    return def ? [...def.permissions] : [];
  }

  public static hasPermission(auth: AuthContext, permission: AdminPermission): boolean {
    if (!auth.isAuthenticated || !auth.userId) return false;
    if (auth.role === 'BORROWER' || auth.role === 'LENDER' || auth.role === 'ANONYMOUS') {
      return false;
    }
    const perms = ADMIN_ROLE_DEFINITIONS[auth.role]?.permissions;
    return Boolean(perms && perms.includes(permission));
  }

  /**
   * Strict verified authentication + deny-by-default permission + CSRF enforcement.
   * Never trusts client-supplied role/staff headers and never bypasses role checks via isOperations.
   */
  public static async authorize(
    req: NextRequest,
    permission: AdminPermission,
    options?: { isMutation?: boolean }
  ): Promise<AuthContext> {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireAuthenticated(auth);

    const method = (req.method || 'GET').toUpperCase();
    const isMut = options?.isMutation ?? ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method);
    if (isMut) {
      RBACGuard.requireCsrfForCookieMutation(req, auth);
    }

    if (!this.hasPermission(auth, permission)) {
      throw new Error(
        `ADMIN_RBAC_DENIED: Role '${auth.role}' is not permitted to perform '${permission}'.`
      );
    }

    return auth;
  }

  public static handleError(err: any): NextResponse {
    const msg = String(err?.message || 'Access Denied');
    if (msg.includes('Authentication Required') || msg.includes('AUTH_REQUIRED')) {
      return NextResponse.json(
        { success: false, code: 'AUTHENTICATION_REQUIRED', error: redactInternal(msg) },
        { status: 401 }
      );
    }
    if (msg.includes('CSRF_')) {
      return NextResponse.json(
        { success: false, code: 'CSRF_VALIDATION_FAILED', error: redactInternal(msg) },
        { status: 403 }
      );
    }
    if (
      msg.includes('ADMIN_RBAC_DENIED') ||
      msg.includes('Unauthorized') ||
      msg.includes('MAKER_CHECKER') ||
      msg.includes('SEGREGATION_OF_DUTIES')
    ) {
      return NextResponse.json(
        { success: false, code: 'FORBIDDEN_ADMIN_ACTION', error: redactInternal(msg) },
        { status: 403 }
      );
    }
    if (msg.includes('EMAIL_ALREADY_EXISTS')) {
      return NextResponse.json(
        { success: false, code: 'EMAIL_ALREADY_EXISTS', error: redactInternal(msg) },
        { status: 409 }
      );
    }
    if (
      msg.includes('INVALID_') ||
      msg.includes('MISSING_') ||
      msg.includes('NOT_FOUND') ||
      msg.includes('SELF_ROLE') ||
      msg.includes('CONFLICT') ||
      msg.includes('AADHAAR_STORAGE_PROHIBITED')
    ) {
      const status = msg.includes('NOT_FOUND') ? 404 : 400;
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', error: redactInternal(msg) },
        { status }
      );
    }
    return NextResponse.json(
      { success: false, code: 'ADMIN_OPERATION_ERROR', error: internalErrorMessage(err) },
      { status: 500 }
    );
  }
}
