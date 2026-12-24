// Phase 91: one mapping from complaint, payment-help and nominee-claim errors to HTTP answers.
// Known errors start with a code; anything else is logged and answered with a plain sentence.
import { NextRequest, NextResponse } from 'next/server';
import { AdminRbacService } from '@/lib/admin/admin-rbac';
import { RBACGuard, type AuthContext } from '@/lib/auth/rbac';
import { authErrorResponse } from '@/lib/auth/route-auth';
import { uploadErrorResponse } from '@/lib/documents/upload-errors';
import { internalErrorMessage, redactInternal } from '@/lib/http/safe-error';

export const NO_STORE = { 'Cache-Control': 'no-store' };
/** Shown wherever a feature needs tables that are not in the database yet. */
export const NEEDS_080 = 'CASES_SCHEMA_MISSING: This needs a database update (migration 080). Until then it is not available.';

const STATUS: Record<string, number> = {
  VALIDATION_ERROR: 400, INVALID_INPUT: 400, INVALID_STATUS_TRANSITION: 400, UNAUTHORIZED_CLOSURE: 400,
  NOT_FOUND: 404, CASE_CLOSED: 409, ALREADY_OPEN: 409, REOPEN_WINDOW_EXPIRED: 409, OUT_OF_DATE: 409,
  SAME_PERSON: 403, FORBIDDEN: 403, INAPPLICABLE_OMBUDSMAN_ROUTE: 409, TICKET_CLOSED: 409, FILE_BLOCKED: 423, CASES_SCHEMA_MISSING: 503,
};

export function caseErrorResponse(err: unknown): NextResponse {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.startsWith('ADMIN_RBAC_DENIED')) return AdminRbacService.handleError(err);
  const known = uploadErrorResponse(err);
  if (known) return known;
  const code = (/^([A-Z][A-Z0-9_]+):/.exec(raw) || [])[1] || '';
  const status = STATUS[code];
  if (status) return NextResponse.json({ success: false, code, error: redactInternal(raw.replace(/^[A-Z][A-Z0-9_]+:\s*/, '')) }, { status, headers: NO_STORE });
  return authErrorResponse(err)
    ?? NextResponse.json({ success: false, code: 'CASE_ERROR', error: internalErrorMessage(err, 'Something went wrong on our side.') }, { status: 500, headers: NO_STORE });
}

export interface CaseFile { name: string; type: string; bytes: Buffer }

/** Reads a JSON body, or a form with text fields and up to a few `files`. */
export async function readCaseBody(req: NextRequest): Promise<{ fields: Record<string, any>; files: CaseFile[] }> {
  if (!(req.headers.get('content-type') || '').toLowerCase().includes('multipart/form-data')) {
    const b = await req.json().catch(() => ({}));
    return { fields: b && typeof b === 'object' ? b : {}, files: [] };
  }
  const form = await req.formData();
  const fields: Record<string, any> = {};
  const files: CaseFile[] = [];
  for (const [k, v] of form.entries()) {
    if (typeof v === 'string') fields[k] = v;
    else if (k === 'files' && v.size > 0) files.push({ name: v.name, type: v.type, bytes: Buffer.from(await v.arrayBuffer()) });
  }
  return { fields, files };
}

/** The signed-in borrower's or lender's own customer number. */
export function ownParticipantId(auth: AuthContext): string {
  RBACGuard.requireAuthenticated(auth);
  const id = String(auth.userId || '');
  if (!/^\d+$/.test(id) || id === '0') throw new Error('Authentication Required: Sign in again.');
  return id;
}

export function text(v: unknown, min: number, max: number, message: string): string {
  const s = typeof v === 'string' ? v.trim() : '';
  if (s.length < min || s.length > max) throw new Error(`VALIDATION_ERROR: ${message}`);
  return s;
}
