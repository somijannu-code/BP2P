import { NextResponse } from 'next/server';
import { switchRole } from '@/lib/db';
import { SessionManager } from '@/lib/auth/session';
import { UserRole } from '@/lib/auth/rbac';

export async function POST(req: Request) {
  try {
    const { role } = await req.json();
    const validRoles: UserRole[] = [
      'LENDER',
      'BORROWER',
      'ADMIN',
      'OPERATIONS',
      'COMPLIANCE',
      'GRO',
      'COLLECTIONS',
    ];

    if (!validRoles.includes(role as UserRole)) {
      return NextResponse.json({ success: false, error: 'Invalid role' }, { status: 400 });
    }

    let userId = '1';
    if (role === 'BORROWER') {
      userId = '101';
    } else if (role === 'LENDER') {
      userId = '201';
    }

    const token = SessionManager.createSessionToken(userId, role as UserRole);
    const user = role === 'LENDER' || role === 'BORROWER' || role === 'ADMIN'
      ? switchRole(role as any)
      : switchRole('ADMIN');

    const res = NextResponse.json({ success: true, user, token });

    res.cookies.set('ldc_session', token, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 86400,
    });

    return res;
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
