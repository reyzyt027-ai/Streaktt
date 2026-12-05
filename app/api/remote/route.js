import { NextResponse, after } from 'next/server';
import * as db from '@/lib/store';
import { runRemote, sanitizeCmd } from '@/lib/remote';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

// Status + frame terbaru layar remote (di-poll dashboard)
export async function GET() {
  try {
    const r = await db.getRemote();
    return NextResponse.json({ ...r, now: Date.now() }, { headers: { 'cache-control': 'no-store' } });
  } catch (e) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}

export async function POST(req) {
  const b = await req.json().catch(() => ({}));
  try {
    if (b.action === 'start') {
      const mode = ['login', 'qr', 'assist'].includes(b.mode) ? b.mode : null;
      if (!mode) return NextResponse.json({ error: 'Mode tidak dikenal' }, { status: 400 });
      if (mode === 'login' && (!String(b.username || '').trim() || !b.password))
        return NextResponse.json({ error: 'Isi username/email dan password dulu' }, { status: 400 });
      if (mode === 'assist' && !(await db.getCookies()))
        return NextResponse.json({ error: 'Belum ada sesi tersimpan. Login dulu.' }, { status: 400 });

      const cur = (await db.getRemote()).state;
      if (cur && !cur.done && Date.now() - cur.at < 20000)
        return NextResponse.json({ error: 'Sesi remote masih berjalan' }, { status: 409 });

      await db.clearRemote();
      const job = {
        mode,
        username: String(b.username || '').trim(),
        password: String(b.password || ''),
        method: b.method === 'sms' ? 'sms' : 'email',
      };
      // Jalan di belakang layar sampai maxDuration; dashboard cukup polling.
      after(() => runRemote(job));
      return NextResponse.json({ ok: true });
    }

    if (b.action === 'cmd') {
      if (b.cmd?.type === 'code') {
        const code = String(b.cmd.code || '').replace(/\s/g, '');
        if (!/^[A-Za-z0-9]{3,12}$/.test(code)) return NextResponse.json({ error: 'Kode tidak valid' }, { status: 400 });
        await db.setCode(code);
        return NextResponse.json({ ok: true });
      }
      const cmd = sanitizeCmd(b.cmd);
      if (!cmd) return NextResponse.json({ error: 'Perintah tidak valid' }, { status: 400 });
      await db.pushCmd(cmd);
      return NextResponse.json({ ok: true });
    }

    if (b.action === 'stop') {
      await db.pushCmd({ type: 'stop' });
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: 'Aksi tidak dikenal' }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
