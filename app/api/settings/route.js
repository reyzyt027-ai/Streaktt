import { NextResponse } from 'next/server';
import * as db from '@/lib/store';
import { cookieSummary } from '@/lib/tiktok';
import { scheduleInfo } from '@/lib/runner';

export const dynamic = 'force-dynamic';

export async function GET() {
  const env = { db: db.hasDb(), cronSecret: !!process.env.CRON_SECRET };
  if (!env.db) return NextResponse.json({ env, error: 'Database belum dikonfigurasi' }, { status: 500 });
  try {
    const [settings, cookies, meta, streaks] = await Promise.all([
      db.getSettings(),
      db.getCookies(),
      db.getMeta(),
      db.getStreaks(),
    ]);
    const sched = scheduleInfo(settings);
    const today = await db.getDay(sched.now.date);
    return NextResponse.json({ settings, cookies: cookieSummary(cookies), meta, streaks, today, schedule: sched, env });
  } catch (e) {
    return NextResponse.json({ env, error: e.message }, { status: 500 });
  }
}

export async function PUT(req) {
  try {
    const body = await req.json();
    const out = {};
    if (body.settings) out.settings = await db.saveSettings(body.settings);
    if ('cookies' in body) {
      const raw = String(body.cookies || '').trim();
      const sum = cookieSummary(raw);
      if (raw && sum.error) return NextResponse.json({ error: sum.error }, { status: 400 });
      await db.setCookies(raw);
      out.cookies = sum;
    }
    return NextResponse.json({ ok: true, ...out });
  } catch (e) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}
