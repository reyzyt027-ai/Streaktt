import * as db from '@/lib/store';

export const dynamic = 'force-dynamic';

export async function GET(_req, { params }) {
  const { id } = await params;
  const b64 = await db.getShot(id);
  if (!b64) return new Response('Screenshot tidak ada / sudah kedaluwarsa', { status: 404 });
  return new Response(Buffer.from(b64, 'base64'), {
    headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=86400' },
  });
}
