import { NextRequest, NextResponse } from 'next/server';
import { UnderwritingEngine } from '@/lib/underwriting/engine';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const taskId = BigInt(params.id);
    const body = await req.json();
    const action = body.action; // 'APPROVE' | 'REJECT' | 'REQUEST_INFO'
    const reviewerId = req.headers.get('x-admin-id') || body.reviewerId || 'ops_manager_01';
    const notes = body.notes || 'Reviewed by operations';

    if (!['APPROVE', 'REJECT', 'REQUEST_INFO'].includes(action)) {
      return NextResponse.json({ success: false, error: 'Invalid action. Must be APPROVE, REJECT, or REQUEST_INFO' }, { status: 400 });
    }

    const result = await UnderwritingEngine.resolveManualReview(
      taskId,
      action as any,
      reviewerId,
      notes
    );

    return NextResponse.json({
      success: true,
      newStatus: result.newStatus,
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 400 });
  }
}
