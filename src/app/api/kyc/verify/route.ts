import { NextResponse } from 'next/server';
import { getUser, updateKyc } from '@/lib/db';

export async function POST(req: Request) {
  try {
    const data = await req.json();
    const user = getUser();
    const updatedUser = updateKyc(user.id, data);

    return NextResponse.json({
      success: true,
      user: updatedUser,
      message: 'KYC & nominee details updated and verified successfully.',
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
