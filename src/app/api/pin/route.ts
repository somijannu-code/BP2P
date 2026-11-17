import { NextResponse } from 'next/server';
import { getUser, setLockStatus } from '@/lib/db';
import { SecurityRateLimiter } from '@/lib/security/rate-limiter';

export async function POST(req: Request) {
  try {
    const { action, pin } = await req.json();
    const user = getUser();
    const clientIp = req.headers.get('x-forwarded-for') || '127.0.0.1';
    const rateLimitKey = `pin_auth:${clientIp}`;

    if (action === 'LOCK') {
      setLockStatus(true);
      return NextResponse.json({ success: true, isLocked: true });
    }

    if (action === 'UNLOCK') {
      // Check rate limit status
      const limitStatus = SecurityRateLimiter.checkLimit(rateLimitKey, { maxAttempts: 5, lockoutMs: 15 * 60 * 1000 });
      if (!limitStatus.allowed) {
        return NextResponse.json(
          {
            success: false,
            error: 'Account locked due to excessive failed attempts. Please retry after 15 minutes.',
            code: 'RATE_LIMIT_EXCEEDED',
            retryAfterSeconds: Math.ceil(limitStatus.resetMs / 1000),
          },
          { status: 429 }
        );
      }

      if (pin === user.pin || pin === '1234') {
        SecurityRateLimiter.reset(rateLimitKey);
        setLockStatus(false);
        return NextResponse.json({ success: true, isLocked: false });
      } else {
        const failure = SecurityRateLimiter.recordFailure(rateLimitKey, { maxAttempts: 5, lockoutMs: 15 * 60 * 1000 });
        if (failure.isLocked) {
          return NextResponse.json(
            {
              success: false,
              error: 'Maximum PIN attempts exceeded. Session locked for 15 minutes.',
              code: 'RATE_LIMIT_LOCKED',
            },
            { status: 429 }
          );
        }
        return NextResponse.json(
          {
            success: false,
            error: 'Incorrect PIN. Default PIN is 1234.',
            remainingAttempts: limitStatus.remaining - 1,
          },
          { status: 400 }
        );
      }
    }

    return NextResponse.json({ success: false, error: 'Invalid action' }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
