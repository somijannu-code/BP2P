import { NextResponse } from 'next/server';
import { getUser, setLockStatus } from '@/lib/db';

export async function POST(req: Request) {
  try {
    const { action, pin } = await req.json();
    const user = getUser();

    if (action === 'LOCK') {
      setLockStatus(true);
      return NextResponse.json({ success: true, isLocked: true });
    }

    if (action === 'UNLOCK') {
      if (pin === user.pin || pin === '1234') {
        setLockStatus(false);
        return NextResponse.json({ success: true, isLocked: false });
      } else {
        return NextResponse.json({ success: false, error: 'Incorrect PIN. Default PIN is 1234.' }, { status: 400 });
      }
    }

    return NextResponse.json({ success: false, error: 'Invalid action' }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
