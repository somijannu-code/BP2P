// POST /api/v1/auth/staff-setup — Phase 92, no session: the person holding a staff set-up link.
//   { action: 'OPEN', token }                      → who it is for, and the authenticator key to add
//   { action: 'COMPLETE', token, password, code }  → new staff: creates the account with their own password;
//                                                    authenticator reset: needs their current password
// The token is a 256-bit single-use secret sent in the body, never in a URL. Limited per IP; ten wrong tries on
// one link cancel it. Every "not valid" answer is the same, whether the link never existed, was used or expired.
import { NextRequest, NextResponse } from 'next/server';
import { clientIp, throttle, THROTTLE_RULES } from '@/lib/security/request-throttle';
import { accessSchemaReady } from '@/lib/staff/access-requests';
import { accessErrorResponse, NO_STORE } from '@/lib/staff/http';
import { StaffSetupLinks } from '@/lib/staff/setup-links';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const limited = await throttle(req, THROTTLE_RULES.staffSetup);
    if (limited) return limited;
    const b = await req.json().catch(() => ({}));
    const token = typeof b?.token === 'string' ? b.token : '';
    if (!(await accessSchemaReady())) throw new Error('LINK_NOT_VALID: This link has expired or has already been used. Ask your administrator to send a new one.');
    if (b?.action === 'OPEN') return NextResponse.json({ success: true, ...(await StaffSetupLinks.open(token)) }, { headers: NO_STORE });
    if (b?.action === 'COMPLETE') {
      const done = await StaffSetupLinks.complete({
        token, password: typeof b.password === 'string' ? b.password : '', code: typeof b.code === 'string' ? b.code : '',
        ipAddress: clientIp(req), userAgent: (req.headers.get('user-agent') || '').slice(0, 300) || undefined,
      });
      return NextResponse.json({ success: true, email: done.email }, { headers: NO_STORE });
    }
    throw new Error('VALIDATION_ERROR: Unknown action.');
  } catch (err) {
    return accessErrorResponse(err);
  }
}
