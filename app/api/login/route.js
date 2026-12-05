import { NextResponse } from 'next/server';
import { AUTH_COOKIE, makeToken, safeEqual } from '@/lib/auth';

export async function POST(req) {
  const { password } = await req.json().catch(() => ({}));
  const pw = process.env.ADMIN_PASSWORD;
  if (!pw) return NextResponse.json({ error: 'ADMIN_PASSWORD belum di-set di Environment Variables' }, { status: 500 });
  if (!password || !safeEqual(String(password), pw)) {
    await new Promise((r) => setTimeout(r, 800));
    return NextResponse.json({ error: 'Password salah' }, { status: 401 });
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.set(AUTH_COOKIE, await makeToken(), {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 24 * 30,
  });
  return res;
}
