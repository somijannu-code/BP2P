// =============================================================================
// Phase 68: Deepvue workflow lifecycle webhook.
// Deepvue does not document a signature for this webhook, so the body is never trusted:
// only a run id is taken from it, it must be a run Bankscart started, and the run's real
// state is re-read from Deepvue with our own credentials. Always answers 202 quickly.
// No session cookie is involved, so the cookie-CSRF check does not apply.
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { throttle, THROTTLE_RULES } from '@/lib/security/request-throttle';
import { IdentityWorkflowService } from '@/lib/kyc/identity/identity-workflow-service';
import { StructuredLogger } from '@/lib/infra/structured-logger';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  // Unsigned webhook: the body is never trusted (see above), and callers are throttled per IP.
  const limited = await throttle(req, THROTTLE_RULES.providerWebhook);
  if (limited) return limited;
  let body: unknown = null;
  try {
    const text = await req.text();
    body = text.length <= 64 * 1024 ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  try {
    await IdentityWorkflowService.handleWebhook(body);
  } catch (err: any) {
    // A failed re-read is picked up later by the customer's or staff's next status check.
    StructuredLogger.warn('Deepvue workflow webhook refresh failed', { reason: String(err?.code || err?.message || err).slice(0, 120) });
  }
  return NextResponse.json({ received: true }, { status: 202 });
}
