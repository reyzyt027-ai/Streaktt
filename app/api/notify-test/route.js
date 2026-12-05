import { NextResponse } from 'next/server';
import { sendNotification } from '@/lib/notify';
import * as db from '@/lib/store';

export async function POST(req) {
  const body = await req.json().catch(() => ({}));
  const n = body.notify || (await db.getSettings()).notify;
  if (!n.discordWebhook && !(n.telegramBotToken && n.telegramChatId))
    return NextResponse.json({ error: 'Belum ada Telegram atau Discord yang diisi' }, { status: 400 });
  const r = await sendNotification(n, '✅ Tes notifikasi dari TikTok Streak Keeper');
  return NextResponse.json({ results: r });
}
