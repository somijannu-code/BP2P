// Phase 87: shared request helpers and error mapping for the business-continuity register routes.
import { NextRequest, NextResponse } from 'next/server';
import { authErrorResponse, resolveActorUserId } from '@/lib/auth/route-auth';
import { redactInternal } from '@/lib/http/safe-error';
import { clientIp } from '@/lib/security/request-throttle';
import type { AuthContext } from '@/lib/auth/rbac';
import type { Actor } from '@/lib/bcp/register-exports';

export function actorFrom(req: NextRequest, auth: AuthContext): Actor {
  return { auth, userId: resolveActorUserId(auth), ipAddress: clientIp(req), userAgent: (req.headers.get('user-agent') || '').slice(0, 300) || undefined };
}

export function bcpErrorResponse(err: unknown): NextResponse {
  const denied = authErrorResponse(err);
  if (denied) return denied;
  const raw = err instanceof Error ? err.message : String(err);
  // Two people deciding at the same moment: the second one's snapshot is stale (REPEATABLE READ).
  const msg = /could not serialize access/i.test(raw) ? 'BCP_EXPORT_NOT_PENDING: Someone else has just decided this request. Refresh the page.' : raw;
  const code = (/^([A-Z][A-Z0-9_]+):/.exec(msg) || [])[1] || 'BCP_REGISTER_ERROR';
  const status =
    code === 'VALIDATION_ERROR' ? 400 :
    code === 'BCP_DOWNLOAD_NOT_ALLOWED' || code === 'BCP_SELF_APPROVAL_BLOCKED' || code === 'BCP_HANDOVER_NOT_AUTHORISED' ? 403 :
    /NOT_FOUND$/.test(code) ? 404 :
    code === 'BCP_REQUEST_ALREADY_PENDING' || code === 'BCP_EXPORT_NOT_PENDING' || code === 'BCP_FILE_NOT_AVAILABLE' ? 409 :
    code === 'BCP_SCHEMA_MISSING' ? 503 :
    500;
  return NextResponse.json(
    { success: false, code, error: status === 500 ? 'Something went wrong. Please try again.' : redactInternal(msg.replace(/^[A-Z][A-Z0-9_]+:\s*/, '')) },
    { status, headers: { 'Cache-Control': 'no-store' } }
  );
}

/** Rows as JSON: big integers and byte arrays never leave as raw values. */
export function exportRowJson(r: any) {
  return {
    id: String(r.id),
    exportUuid: String(r.export_uuid),
    purpose: r.purpose,
    recipient: r.recipient,
    status: r.status,
    makerUserId: String(r.maker_user_id),
    makerRole: r.maker_role,
    makerNotes: r.maker_notes,
    requestedAt: r.requested_at ? new Date(r.requested_at).toISOString() : null,
    checkerUserId: r.checker_user_id === null || r.checker_user_id === undefined ? null : String(r.checker_user_id),
    checkerRole: r.checker_role || null,
    checkerNotes: r.checker_notes || null,
    decidedAt: r.decided_at ? new Date(r.decided_at).toISOString() : null,
    asOfDate: r.as_of_date ? (r.as_of_date instanceof Date ? r.as_of_date.toISOString().slice(0, 10) : String(r.as_of_date).slice(0, 10)) : null,
    liveLoans: r.live_loans_count ?? null,
    closedLoans: r.closed_loans_count ?? null,
    participants: r.participants_count ?? null,
    installments: r.installments_count ?? null,
    outstandingPrincipalPaise: r.outstanding_principal_paise === null || r.outstanding_principal_paise === undefined ? null : String(r.outstanding_principal_paise),
    outstandingTotalPaise: r.outstanding_total_paise === null || r.outstanding_total_paise === undefined ? null : String(r.outstanding_total_paise),
    moneyInTransitPaise: r.money_in_transit_paise === null || r.money_in_transit_paise === undefined ? null : String(r.money_in_transit_paise),
    reconciled: r.reconciled ?? null,
    reconciliationIssues: r.reconciliation_issues ?? null,
    plaintextSha256: r.plaintext_sha256 || null,
    ciphertextSha256: r.ciphertext_sha256 || null,
    keyFingerprint: r.key_fingerprint || null,
    fileBytes: r.ciphertext_bytes ?? null,
    expiresAt: r.expires_at ? new Date(r.expires_at).toISOString() : null,
    firstDownloadedAt: r.first_downloaded_at ? new Date(r.first_downloaded_at).toISOString() : null,
    downloadCount: Number(r.download_count || 0),
    fileAvailable: Boolean(r.file_available),
  };
}
