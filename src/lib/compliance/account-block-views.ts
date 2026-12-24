// Phase 92: what staff see about customer blocks. Restricted reasons (suspicious activity, authority orders) are shown
// only to administrators, compliance and auditors, and to the person who placed that block.
import { PostgresConnectionManager, type DatabaseClient } from '@/db/client';
import { staffLabel } from '@/lib/admin/staff-names';
import { RESTRICTED_APPROVERS, RESTRICTED_VIEWERS } from '@/lib/staff/access-policy';
import { AccessRequests, eligibleApprovers } from '@/lib/staff/access-requests';
import type { StaffActor } from '@/lib/staff/tx';
import { BLOCK_CATEGORIES, BLOCK_LEVELS, BLOCK_ROLES, isRestrictedCategory, type BlockCategory, type BlockLevel } from './account-block-policy';
import { blocksSchemaReady } from './account-blocks';

const SELECT = `SELECT b.*, p.participant_type, i.full_legal_name, a.display_name AS by_name, a.role AS by_role, e.display_name AS end_name, e.role AS end_role
  FROM customer_account_blocks b
  JOIN participants p ON p.id = b.participant_id
  LEFT JOIN identity_records i ON i.participant_id = b.participant_id
  LEFT JOIN auth_users a ON a.id = b.blocked_by_user_id
  LEFT JOIN auth_users e ON e.id = b.ended_by_user_id`;

const isLenderType = (t: unknown) => String(t).includes('LENDER');

function blockJson(viewer: StaffActor, b: any) {
  const restricted = isRestrictedCategory(b.category);
  const full = !restricted || RESTRICTED_VIEWERS.includes(viewer.auth.role) || String(b.blocked_by_user_id) === String(viewer.userId);
  return {
    id: String(b.id), participantId: String(b.participant_id),
    customerName: (b.full_legal_name as string | null) || null,
    customerKind: isLenderType(b.participant_type) ? 'LENDER' : 'BORROWER',
    level: b.level as BlockLevel, levelLabel: BLOCK_LEVELS[b.level as BlockLevel]?.label || b.level,
    category: full ? (b.category as BlockCategory) : null,
    categoryLabel: full ? BLOCK_CATEGORIES[b.category as BlockCategory] : 'Held by compliance',
    reason: full ? (b.reason as string) : null, restricted, sensitive: restricted && full,
    status: b.status as string,
    blockedBy: staffLabel(b.blocked_by_user_id, b.by_role, viewer.userId, b.by_name), blockedAt: new Date(b.blocked_at).toISOString(),
    endedBy: staffLabel(b.ended_by_user_id, b.end_role, viewer.userId, b.end_name), endedAt: b.ended_at ? new Date(b.ended_at).toISOString() : null,
  };
}

export async function listBlocks(viewer: StaffActor) {
  const db: DatabaseClient = await PostgresConnectionManager.getClient();
  const [active, ended] = [
    (await db.query<any>(`${SELECT} WHERE b.status = 'ACTIVE' ORDER BY b.blocked_at DESC, b.id DESC LIMIT 200;`)).rows,
    (await db.query<any>(`${SELECT} WHERE b.status <> 'ACTIVE' ORDER BY b.ended_at DESC, b.id DESC LIMIT 50;`)).rows,
  ];
  return { active: active.map((b) => blockJson(viewer, b)), ended: ended.map((b) => blockJson(viewer, b)) };
}

export async function customerBlockView(viewer: StaffActor, participantId: string) {
  if (!/^\d{1,18}$/.test(participantId)) throw new Error('VALIDATION_ERROR: Enter a customer number.');
  const db = await PostgresConnectionManager.getClient();
  const person = (await db.query<any>(
    `SELECT p.id, p.participant_type, i.full_legal_name FROM participants p LEFT JOIN identity_records i ON i.participant_id = p.id WHERE p.id = $1;`, [participantId]
  )).rows[0];
  if (!person) throw new Error('CUSTOMER_NOT_FOUND: No customer has that number.');
  const customer = { participantId: String(person.id), name: (person.full_legal_name as string | null) || null, kind: isLenderType(person.participant_type) ? 'LENDER' : 'BORROWER' };
  if (!(await blocksSchemaReady(db))) return { schemaReady: false, customer, current: null, history: [], request: null, approvers: [], canBlock: false, canAskToLift: false };

  const rows = (await db.query<any>(`${SELECT} WHERE b.participant_id = $1 ORDER BY b.id DESC LIMIT 50;`, [participantId])).rows;
  const now = rows.find((b) => b.status === 'ACTIVE');
  const restricted = now ? isRestrictedCategory(now.category) : false;
  const canAct = BLOCK_ROLES.includes(viewer.auth.role);
  return {
    schemaReady: true, customer,
    current: now ? blockJson(viewer, now) : null,
    history: rows.filter((b) => b.status !== 'ACTIVE').map((b) => blockJson(viewer, b)),
    request: (await AccessRequests.list(viewer, { kind: 'CUSTOMER_UNBLOCK', participantId })).find((r) => r.status === 'PENDING') || null,
    approvers: now ? (await eligibleApprovers(db, 'CUSTOMER_UNBLOCK', [viewer.userId], restricted, viewer.userId)).map((a) => a.label) : [],
    canBlock: canAct,
    canAskToLift: Boolean(now) && canAct && (!restricted || RESTRICTED_APPROVERS.includes(viewer.auth.role)),
  };
}
