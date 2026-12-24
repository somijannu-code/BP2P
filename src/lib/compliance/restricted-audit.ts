// Phase 93: audit events that only ADMIN and COMPLIANCE may read. The events are kept like any other; the general
// audit screens leave them out for everyone else, so nobody learns that a case exists.
export const RESTRICTED_AUDIT_ENTITY = 'SUSPICIOUS_ACTIVITY';
const READERS: readonly string[] = ['ADMIN', 'COMPLIANCE'];
/** SQL condition for reads of audit_events. A constant: never built from input. */
export const auditVisibleTo = (role: string) => (READERS.includes(role) ? 'TRUE' : `target_entity_type <> '${RESTRICTED_AUDIT_ENTITY}'`);
