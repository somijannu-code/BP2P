// =============================================================================
// Phase 82: GET /api/v1/admin/outbox — sandbox email outbox (read-only, ADMIN / COMPLIANCE).
// Emails the platform would have sent while no email provider is configured. Sandbox only:
// refuses with 404 outside the sandbox. Reset links and one-time codes were withheld at write time.
// Phase 95: every stored message can be reached (paging, dates, kind). The export leaves message texts out.
// =============================================================================
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { authErrorResponse, requireExactRole } from '@/lib/auth/route-auth';
import { PostgresConnectionManager } from '@/db/client';
import { mapOutboxRows, sandboxOutboxAllowed } from '@/lib/notifications/sandbox-outbox';
import { SecurityCrypto } from '@/lib/security/crypto';
import { LISTS } from '@/lib/admin/lists/meta';
import { listResponse, type ListSpec } from '@/lib/admin/lists/query';
import { formatIndiaDate } from '@/lib/ui/format';
import { redactInternal } from '@/lib/http/safe-error';

export const dynamic = 'force-dynamic';

const LIST: ListSpec = {
  meta: LISTS.outbox,
  select: `m.id, m.delivery_uuid, m.recipient_masked, m.template_code, m.subject, m.body_ciphertext_hex, m.body_iv_hex, m.body_auth_tag_hex,
           m.secrets_withheld, m.created_at, m.expires_at`,
  from: 'sandbox_email_outbox m',
  search: [],
  // Recipients are stored masked with a keyed hash, so only the exact address or number can be found.
  searchSql: (text, { bind }) => `m.recipient_hash = ${bind(SecurityCrypto.generateBlindIndex(text.toLowerCase()))}::text`,
  filters: { kind: (v) => (v === 'SMS' ? `left(m.template_code, 4) = 'SMS_'` : `left(m.template_code, 4) <> 'SMS_'`) },
  date: { sql: 'm.created_at', type: 'timestamp' },
  sorts: { sent: 'm.created_at' },
  tie: 'm.id',
  map: (rows) => mapOutboxRows(rows),
  csv: [
    ['Sent', (r) => formatIndiaDate(r.createdAt, { withTime: true })], ['Recipient (masked)', (r) => r.recipientMasked], ['Message', (r) => r.templateCode], ['Subject', (r) => r.subject],
    ['Links or codes withheld', (r) => (r.secretsWithheld ? 'yes' : 'no')], ['Deleted after', (r) => formatIndiaDate(r.expiresAt)],
  ],
};

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['ADMIN', 'COMPLIANCE']);
    if (!sandboxOutboxAllowed()) {
      return NextResponse.json({ success: false, code: 'NOT_AVAILABLE', error: 'The email outbox exists only in the sandbox.' }, { status: 404 });
    }
    const sp = req.nextUrl.searchParams;
    if (sp.get('recipient')) sp.set('search', String(sp.get('recipient')).slice(0, 100));
    const db = await PostgresConnectionManager.getClient();
    await db.query(`DELETE FROM sandbox_email_outbox WHERE expires_at <= NOW();`);
    return await listResponse({ req, auth, db, spec: LIST, json: (list) => ({ retentionDays: 30, emails: list.rows }) });
  } catch (err) {
    const auth = authErrorResponse(err);
    if (auth) return auth;
    return NextResponse.json({ success: false, code: 'INTERNAL_ERROR', error: redactInternal(String((err as any)?.message || err)) || 'Could not load the outbox.' }, { status: 500 });
  }
}
