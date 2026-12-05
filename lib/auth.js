// Dipakai di middleware (Edge) dan route handler (Node). Hanya pakai Web Crypto.
export const AUTH_COOKIE = 'tsk_auth';
const enc = new TextEncoder();

export async function makeToken() {
  const pw = process.env.ADMIN_PASSWORD;
  if (!pw) return null;
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(pw),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode('tsk-auth-v1'));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function safeEqual(a = '', b = '') {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function isAuthed(req) {
  const token = req.cookies.get(AUTH_COOKIE)?.value;
  const expected = await makeToken();
  return !!token && !!expected && safeEqual(token, expected);
}

export function isCronAuthorized(req) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const header = req.headers.get('authorization') || '';
  const key = new URL(req.url).searchParams.get('key') || '';
  return safeEqual(header, `Bearer ${secret}`) || safeEqual(key, secret);
}
