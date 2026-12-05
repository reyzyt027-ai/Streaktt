import { NextResponse } from 'next/server';
import * as db from '@/lib/store';
import { nowParts, shiftDate } from '@/lib/time';

export const dynamic = 'force-dynamic';

// Riwayat status kirim N hari terakhir
export async function GET(req) {
  const days = Math.min(30, parseInt(new URL(req.url).searchParams.get('days') || '14', 10));
  const s = await db.getSettings();
  const today = nowParts(s.timezone).date;
  const dates = Array.from({ length: days }, (_, i) => shiftDate(today, -i));
  const states = await Promise.all(dates.map((d) => db.getDay(d)));
  return NextResponse.json({ history: dates.map((d, i) => ({ date: d, state: states[i] })) });
}

// Reset status hari ini (semua atau 1 teman)
export async function DELETE(req) {
  const friendId = new URL(req.url).searchParams.get('friendId');
  const s = await db.getSettings();
  const date = nowParts(s.timezone).date;
  if (friendId) {
    const day = await db.getDay(date);
    delete day[friendId];
    await db.setDay(date, day);
  } else {
    await db.resetDay(date);
  }
  return NextResponse.json({ ok: true });
}
