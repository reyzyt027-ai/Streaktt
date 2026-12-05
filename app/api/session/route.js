import { NextResponse } from 'next/server';
import * as db from '@/lib/store';

export const dynamic = 'force-dynamic';

// Unduh backup sesi (cookie) sebagai file JSON. ?which=prev untuk versi sebelumnya.
export async function GET(req) {
  const prev = new URL(req.url).searchParams.get('which') === 'prev';
  const raw = prev ? await db.getCookiesBackup() : await db.getCookies();
  if (!raw) return NextResponse.json({ error: 'Tidak ada sesi tersimpan' }, { status: 404 });
  let pretty = raw;
  try {
    pretty = JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    // string cookie biasa
  }
  const day = new Date().toISOString().slice(0, 10);
  return new Response(pretty, {
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'content-disposition': `attachment; filename="tiktok-session-${prev ? 'prev-' : ''}${day}.json"`,
      'cache-control': 'no-store',
    },
  });
}
