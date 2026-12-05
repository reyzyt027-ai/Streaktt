import { NextResponse } from 'next/server';
import { runStreak } from '@/lib/runner';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export async function POST(req) {
  const body = await req.json().catch(() => ({}));
  try {
    const r = await runStreak({ trigger: 'manual', friendId: body.friendId || null, resend: !!body.resend });
    return NextResponse.json(r);
  } catch (e) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
