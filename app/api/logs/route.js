import { NextResponse } from 'next/server';
import * as db from '@/lib/store';

export const dynamic = 'force-dynamic';

export async function GET(req) {
  const limit = Math.min(1000, parseInt(new URL(req.url).searchParams.get('limit') || '200', 10));
  return NextResponse.json({ logs: await db.getLogs(limit) });
}

export async function DELETE() {
  await db.clearLogs();
  return NextResponse.json({ ok: true });
}
