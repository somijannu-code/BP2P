import { NextResponse } from 'next/server';
import { switchRole } from '@/lib/db';

export async function POST(req: Request) {
  try {
    const { role } = await req.json();
    if (role !== 'LENDER' && role !== 'BORROWER' && role !== 'ADMIN') {
      return NextResponse.json({ success: false, error: 'Invalid role' }, { status: 400 });
    }
    const user = switchRole(role);
    return NextResponse.json({ success: true, user });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
