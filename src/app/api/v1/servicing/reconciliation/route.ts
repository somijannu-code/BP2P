import { NextRequest, NextResponse } from 'next/server';
import { ServicingReconciliationEngine } from '@/lib/servicing/reconciliation';

export async function GET(request: NextRequest) {
  try {
    const batches = await ServicingReconciliationEngine.listBatches(20);
    const safeBatches = JSON.parse(
      JSON.stringify(batches, (_, v) => (typeof v === 'bigint' ? v.toString() : v))
    );
    return NextResponse.json({
      success: true,
      count: safeBatches.length,
      data: safeBatches
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to list reconciliation batches' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const reconciliationDate = body.reconciliationDate || new Date().toISOString().split('T')[0];

    const result = await ServicingReconciliationEngine.run5WayReconciliation(reconciliationDate);
    const safeResult = JSON.parse(
      JSON.stringify(result, (_, v) => (typeof v === 'bigint' ? v.toString() : v))
    );

    return NextResponse.json({
      success: true,
      message: safeResult.is_5way_balanced
        ? '5-Way Servicing Reconciliation balanced successfully'
        : 'Reconciliation completed with discrepancies flagged',
      data: safeResult
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || 'Reconciliation execution failed' },
      { status: 500 }
    );
  }
}
