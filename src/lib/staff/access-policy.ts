// Phase 92: who may ask for, and who may approve, each change that needs two people.
// Pure data (no server imports) so the staff screens and the server read the same table. The server enforces it.

export type AccessRequestKind =
  | 'STAFF_INVITE'
  | 'STAFF_ROLE_CHANGE'
  | 'STAFF_REACTIVATE'
  | 'AUTHENTICATOR_RESET'
  | 'SYSTEM_SETTING'
  | 'CUSTOMER_UNBLOCK';

export interface AccessRequestRule {
  label: string;
  request: readonly string[];
  approve: readonly string[];
}

export const ACCESS_REQUEST_RULES: Record<AccessRequestKind, AccessRequestRule> = {
  STAFF_INVITE: { label: 'New staff member', request: ['ADMIN'], approve: ['ADMIN', 'COMPLIANCE'] },
  STAFF_ROLE_CHANGE: { label: 'Role change', request: ['ADMIN'], approve: ['ADMIN', 'COMPLIANCE'] },
  STAFF_REACTIVATE: { label: 'Turn a staff account back on', request: ['ADMIN'], approve: ['ADMIN', 'COMPLIANCE'] },
  AUTHENTICATOR_RESET: { label: 'Reset an authenticator', request: ['ADMIN', 'COMPLIANCE'], approve: ['ADMIN', 'COMPLIANCE'] },
  SYSTEM_SETTING: { label: 'System setting', request: ['ADMIN'], approve: ['ADMIN', 'COMPLIANCE'] },
  CUSTOMER_UNBLOCK: {
    label: 'Lift a customer block',
    request: ['ADMIN', 'COMPLIANCE', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER'],
    approve: ['ADMIN', 'COMPLIANCE', 'OPERATIONS_CHECKER'],
  },
};

/** Blocks for these reasons are handled, and seen in full, by compliance and administrators only. */
export const RESTRICTED_APPROVERS: readonly string[] = ['ADMIN', 'COMPLIANCE'];
export const RESTRICTED_VIEWERS: readonly string[] = ['ADMIN', 'COMPLIANCE', 'AUDITOR'];

export const ACCESS_REQUEST_DAYS = 7;
export const SETUP_LINK_HOURS = 24;
export const MIN_ACCESS_REASON = 10;
export const MAX_ACCESS_REASON = 1000;

export function approverRoles(kind: AccessRequestKind, restricted = false): readonly string[] {
  return restricted ? RESTRICTED_APPROVERS : ACCESS_REQUEST_RULES[kind].approve;
}
