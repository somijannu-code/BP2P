import { NextRequest, NextResponse } from 'next/server';
import { reviewNoteText, missingReviewNoteResponse } from '@/lib/http/review-note';
import { redactInternal } from '@/lib/http/safe-error';
import { UnderwritingEngine } from '@/lib/underwriting/engine';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole } from '@/lib/auth/route-auth';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }) {
  const params = await context.params;
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['ADMIN', 'OPERATIONS', 'OPERATIONS_CHECKER']);
    RBACGuard.requireCsrfForCookieMutation(req, auth);

    const taskId = BigInt(params.id);
    const body = await req.json();
    const action = body.action; // 'APPROVE' | 'REJECT' | 'REQUEST_INFO'
    const reviewerId = String(auth.userId);
    const notes = reviewNoteText(body.notes);

    if (!['APPROVE', 'REJECT', 'REQUEST_INFO'].includes(action)) {
      return NextResponse.json({ success: false, error: 'Invalid action. Must be APPROVE, REJECT, or REQUEST_INFO' }, { status: 400 });
    }
    const noteError = missingReviewNoteResponse(notes);
    if (noteError) return noteError;

    const result = await UnderwritingEngine.resolveManualReview(
      taskId,
      action as any,
      reviewerId,
      notes,
      undefined,
      { incomeExceptionReason: reviewNoteText(body.incomeExceptionReason) || undefined, reviewerRole: auth.role }
    );

    return NextResponse.json({
      success: true,
      newStatus: result.newStatus,
    });
  } catch (err: any) {
    if (err.message?.includes('Authentication Required') ||
      err.message?.includes('EMAIL_VERIFICATION_REQUIRED') || err.message?.includes('Unauthorized') || err.message?.includes('CSRF_')) {
      return RBACGuard.handleAuthError(err);
    }
    if (err.message?.startsWith('INCOME_NOT_CHECKED:')) {
      return NextResponse.json({ success: false, code: 'INCOME_NOT_CHECKED', error: redactInternal(err.message.replace(/^INCOME_NOT_CHECKED:\s*/, '')) }, { status: 409 });
    }
    return NextResponse.json({ success: false, error: redactInternal(err.message) }, { status: 400 });
  }
}
