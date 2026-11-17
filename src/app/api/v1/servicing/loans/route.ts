import { NextRequest, NextResponse } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const status = searchParams.get('status');
    const dpdBucket = searchParams.get('dpd_bucket');
    const borrowerId = searchParams.get('borrower_id');

    const db = await PostgresConnectionManager.getClient();
    let query = `
      SELECT 
        lsa.*,
        l.borrower_id,
        l.interest_rate_bps,
        l.tenure_months,
        l.monthly_emi_paise as emi_amount_paise,
        COALESCE(bp.employer_name, 'Salaried Individual') as borrower_name
      FROM loan_servicing_accounts lsa
      JOIN loans l ON lsa.loan_id = l.id
      LEFT JOIN borrower_profiles bp ON l.borrower_id = bp.participant_id
      WHERE 1=1
    `;
    const params: any[] = [];

    if (status) {
      params.push(status);
      query += ` AND lsa.status = $${params.length}`;
    }
    if (dpdBucket) {
      params.push(dpdBucket);
      query += ` AND lsa.dpd_bucket = $${params.length}`;
    }
    if (borrowerId) {
      params.push(borrowerId);
      query += ` AND l.borrower_id = $${params.length}`;
    }

    query += ` ORDER BY lsa.current_dpd DESC, lsa.id DESC`;

    const res = await db.query(query, params);

    const safeRows = JSON.parse(
      JSON.stringify(res.rows, (_, v) => (typeof v === 'bigint' ? v.toString() : v))
    );

    return NextResponse.json({
      success: true,
      count: safeRows.length,
      data: safeRows
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to fetch servicing loans' },
      { status: 500 }
    );
  }
}
