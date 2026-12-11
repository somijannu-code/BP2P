// =============================================================================
// GET /api/v1/marketplace/listings/[id]/borrower-identity — RBI borrower disclosure to a lender.
// Phase 65P (F65-23): real Model A listings (borrower_id set, no legacy loans row) are served by
// discloseBorrowerToLender (entitlement from lender_commitments / agreement participation, borrower
// consent, minimum data, every attempt logged). Legacy loans-based listings keep the legacy service.
// Signed out → 401; signed in but not a lender → 403; both attempts are logged. Responses are no-store.
// =============================================================================

import { redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { MarketplaceService } from '@/lib/marketplace/service';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole, resolveActorUserId } from '@/lib/auth/route-auth';
import { PostgresConnectionManager } from '@/db/client';
import { discloseBorrowerToLender, loadListingForDisclosure } from '@/lib/marketplace/borrower-disclosure';
import { requireLenderParticipantId } from '@/lib/funding/lender-identity';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: NO_STORE });

async function logRefusal(listingId: string | null, actor: string, reason: string, ip: string, ua: string) {
  try {
    const db = await PostgresConnectionManager.getClient();
    const listing = listingId ? await loadListingForDisclosure(listingId, db) : null;
    await db.query(
      `INSERT INTO borrower_identity_access_logs (lender_id, borrower_id, loan_id, marketplace_listing_id, authenticated_actor, access_type, access_status,
          rejection_reason, purpose, consent_reference, ip_address, user_agent)
       VALUES (NULL, (SELECT participant_id FROM borrower_profiles WHERE participant_id = $1::bigint), $2, $3, $4, 'COMMITTED_LENDER_DISCLOSURE', 'REJECTED_UNAUTHORIZED', $5, 'BORROWER_IDENTITY_DISCLOSURE', NULL, $6, $7);`,
      [listing?.borrower_id ?? null, listing?.loan_id ?? null, listing ? listing.id : null, actor.slice(0, 100), reason, ip.slice(0, 45), ua]
    );
  } catch {
    // Logging must never turn a refusal into a disclosure.
  }
}

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const ipAddress = (req.headers.get('x-forwarded-for') || '127.0.0.1').split(',')[0].trim();
  const userAgent = req.headers.get('user-agent') || 'unknown';
  if (!/^\d+$/.test(id)) return json({ success: false, code: 'INVALID_ID' }, 400);

  let auth: any = null;
  try { auth = await RBACGuard.extractAuthVerified(req); } catch { auth = null; }
  if (!auth?.isAuthenticated) {
    await logRefusal(id, 'unauthenticated', 'Access Denied: no authenticated session.', ipAddress, userAgent);
    return json({ success: false, code: 'AUTHENTICATION_REQUIRED', error: 'Sign in as a lender to view borrower details.' }, 401);
  }
  const actor = `${auth.role}:${auth.userId}`;
  try {
    requireExactRole(auth, ['LENDER']);
  } catch (e: any) {
    await logRefusal(id, actor, `Access Denied: role '${auth.role}' is not a lender.`, ipAddress, userAgent);
    const code = /^EMAIL_VERIFICATION_REQUIRED/.test(String(e?.message)) ? 'EMAIL_VERIFICATION_REQUIRED' : 'IDENTITY_ACCESS_DENIED';
    return json({ success: false, code, error: e?.message || 'Access denied.' }, 403);
  }

  try {
    const listing = await loadListingForDisclosure(id);
    if (!listing) return json({ success: false, code: 'LISTING_NOT_FOUND' }, 404);

    if (!listing.borrower_id && listing.loan_id) {
      // Legacy loans-based listing: unchanged legacy rule (loan_allocations + consent).
      const lenderId = RBACGuard.assertLenderInvestmentAuthority(auth);
      const identity = await MarketplaceService.getDisclosedBorrowerIdentity(BigInt(id), lenderId, { ipAddress, userAgent, authenticatedActor: actor });
      return json({ success: true, borrowerIdentity: identity });
    }

    const lenderParticipantId = await requireLenderParticipantId(resolveActorUserId(auth));
    const disclosure = await discloseBorrowerToLender({ listingId: id, lenderParticipantId, meta: { ipAddress, userAgent, authenticatedActor: actor } });
    return json({ success: true, disclosure });
  } catch (err: any) {
    const msg = String(err?.message || err);
    if (/^LISTING_NOT_FOUND|not found/i.test(msg)) return json({ success: false, code: 'LISTING_NOT_FOUND' }, 404);
    if (/^BORROWER_CONSENT_NOT_GRANTED/.test(msg)) return json({ success: false, code: 'BORROWER_CONSENT_NOT_GRANTED', error: redactInternal(msg) }, 403);
    if (/Access Denied|Unauthorized|BOLA_IDOR_VIOLATION|Authentication Required/.test(msg)) return json({ success: false, code: 'IDENTITY_ACCESS_DENIED', error: redactInternal(msg) }, 403);
    if (/^BORROWER_IDENTITY_UNAVAILABLE/.test(msg)) return json({ success: false, code: 'BORROWER_IDENTITY_UNAVAILABLE', error: redactInternal(msg) }, 409);
    return json({ success: false, code: 'DISCLOSURE_ERROR', error: 'Borrower details could not be loaded.' }, 500);
  }
}
