import * as db from './store';
import * as tt from './tiktok';
import { notify, dashboardUrl } from './notify';
import { sleep, rand } from './time';

/**
 * Sesi browser interaktif yang jalan di server (maks ~4,5 menit) dan dikendalikan
 * dari dashboard lewat Redis (polling):
 *   - mode 'login'  : isi email/username + password, tangani "Verifikasi identitas"
 *                     (kode email/SMS diketik dari dashboard), captcha bisa diselesaikan
 *                     dengan mengetuk layar.
 *   - mode 'qr'     : tampilkan halaman QR login, tunggu discan dari app TikTok.
 *   - mode 'assist' : buka TikTok pakai sesi tersimpan; kamu bisa klik/ketik manual
 *                     (selesaikan captcha, tutup popup, dst), lalu "Selesai & simpan".
 * Password TIDAK disimpan di mana pun; hanya hidup di memori function selama login.
 */

const MAX_MS = 270_000; // function dibatasi 300 dtk
const FRAME_SCALE = 0.6;
const KEYS = new Set(['Enter', 'Backspace', 'Tab', 'Escape', 'Delete', 'ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight']);
const GOTO_OK = /^https:\/\/([a-z0-9-]+\.)*tiktok\.com(\/|$)/i;

// Jangan sampai satu panggilan browser yang menggantung (mis. saat halaman berpindah) membekukan loop.
const withTimeout = (p, ms, fallback = null) =>
  Promise.race([p, new Promise((resolve) => setTimeout(() => resolve(fallback), ms))]);

const clamp01 = (n) => Math.min(1, Math.max(0, Number(n) || 0));

/** Bersihkan perintah dari klien sebelum masuk antrean. */
export function sanitizeCmd(c) {
  if (!c || typeof c !== 'object') return null;
  switch (c.type) {
    case 'click':
    case 'dblclick':
      return { type: c.type, x: clamp01(c.x), y: clamp01(c.y) };
    case 'type':
      return { type: 'type', text: String(c.text || '').slice(0, 300) };
    case 'key':
      return KEYS.has(c.key) ? { type: 'key', key: c.key } : null;
    case 'clear':
      return { type: 'clear' };
    case 'scroll':
      return { type: 'scroll', dy: Math.max(-1500, Math.min(1500, Number(c.dy) || 400)) };
    case 'goto':
      return GOTO_OK.test(String(c.url || '')) ? { type: 'goto', url: String(c.url).slice(0, 500) } : null;
    case 'finish':
    case 'stop':
      return { type: c.type };
    default:
      return null;
  }
}

async function exec(page, c) {
  const { width, height } = tt.VIEW;
  switch (c.type) {
    case 'click':
      return page.mouse.click(c.x * width, c.y * height);
    case 'dblclick':
      return page.mouse.click(c.x * width, c.y * height, { clickCount: 2 });
    case 'type':
      for (const ch of [...c.text]) {
        await page.keyboard.type(ch);
        await sleep(rand(30, 90));
      }
      return;
    case 'key':
      return page.keyboard.press(c.key);
    case 'clear':
      return clearFocused(page);
    case 'scroll':
      await page.mouse.move(width / 2, height / 2);
      return page.mouse.wheel({ deltaY: c.dy });
    case 'goto':
      return page.goto(c.url, { waitUntil: 'domcontentloaded', timeout: 30000 });
  }
}

/** Kosongkan kolom yang sedang fokus (Ctrl+A lalu Backspace). */
async function clearFocused(page) {
  await page.keyboard.down('Control');
  await page.keyboard.press('KeyA');
  await page.keyboard.up('Control');
  await page.keyboard.press('Backspace');
}

async function typeLikeHuman(page, text) {
  for (const ch of [...text]) {
    await page.keyboard.type(ch);
    await sleep(rand(50, 130));
  }
}

/** Isi form login email/username + password lalu klik Masuk. */
async function fillCredentials(page, username, password) {
  await page.goto(tt.URLS.login, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForSelector('input[name="username"], input[type="text"]', { timeout: 20000 });
  await sleep(rand(800, 1500));
  await tt.dismissOverlays(page);
  await page.click('input[name="username"], input[type="text"]');
  await typeLikeHuman(page, username);
  await sleep(rand(300, 700));
  await page.click('input[type="password"]');
  await typeLikeHuman(page, password);
  await sleep(rand(600, 1200));
  const btn = await page.$('[data-e2e="login-button"], button[type="submit"]');
  if (btn) await btn.click();
  else await page.keyboard.press('Enter');
}

/** Di layar "Verifikasi identitas": pilih email/SMS lalu minta kode dikirim. */
async function requestCode(page, method) {
  const emailRe = 'e-?mail|surel|\\*{2,}@|@[a-z0-9.-]+\\.[a-z]+';
  const smsRe = 'sms|pesan teks|text message|telepon|phone|nomor|\\+\\d{1,3}[\\s\\d*-]{4,}';
  const order = method === 'sms' ? [smsRe, emailRe] : [emailRe, smsRe];
  let picked = null;
  for (const re of order) {
    picked = await tt.clickText(page, re);
    if (picked) break;
  }
  await sleep(2200);
  await tt.clickText(page, '^(kirim kode|send code|kirim|send|dapatkan kode|get code)$');
  await sleep(2200);
  return picked;
}

/** Ketik kode verifikasi ke kolom kode dan kirim. */
async function submitCode(page, code) {
  const sel =
    'input[inputmode="numeric"], input[type="tel"], input[autocomplete="one-time-code"], input[maxlength="6"], input[type="text"]';
  const handles = await page.$$(sel);
  let inp = null;
  for (const h of handles) {
    const ok = await h
      .evaluate((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 20 && r.height > 10 && getComputedStyle(el).visibility !== 'hidden' && !el.disabled;
      })
      .catch(() => false);
    if (ok) {
      inp = h;
      break;
    }
  }
  if (!inp) return false;
  await inp.click().catch(() => {});
  await clearFocused(page); // buang kode lama kalau sebelumnya salah
  await typeLikeHuman(page, code);
  await sleep(600);
  const clicked = await tt.clickText(
    page,
    '^(kirim|verifikasi|verify|konfirmasi|confirm|lanjut|next|submit|selesai|continue|masuk|log in)$'
  );
  if (!clicked) await page.keyboard.press('Enter');
  return true;
}

export async function runRemote({ mode = 'login', username = '', password = '', method = 'email' } = {}) {
  const started = Date.now();
  const deadline = started + MAX_MS;
  const settings = await db.getSettings();

  const st = {
    mode,
    stage: 'launch',
    info: 'Menyalakan browser…',
    need: null, // 'code' | 'captcha' | null
    rev: 0,
    startedAt: started,
    at: started,
    done: false,
    ok: null,
    error: null,
  };
  const push = async (patch = {}) => {
    Object.assign(st, patch, { rev: st.rev + 1, at: Date.now() });
    await db.setRemoteState(st).catch(() => {});
  };

  await push();
  const lock = await db.acquireLock(320);
  if (!lock) {
    await push({ done: true, ok: false, error: 'Masih ada proses lain yang berjalan (kirim streak?). Tunggu sebentar lalu coba lagi.' });
    return;
  }

  let browser;
  const finish = async (ok, info, error = null) => {
    await push({ done: true, ok, stage: 'done', info, error, need: null });
    return ok;
  };

  try {
    const l = await tt.launch(settings);
    browser = l.browser;
    const page = l.page;
    const cdp = await page.createCDPSession();

    // --- persiapan awal per mode ---
    if (mode === 'login') {
      if (!username || !password) return void (await finish(false, '', 'Username/email dan password wajib diisi'));
      await push({ stage: 'login', info: 'Membuka halaman login & mengisi akun…' });
      await fillCredentials(page, username, password);
    } else if (mode === 'qr') {
      await push({ stage: 'qr', info: 'Membuka halaman QR…' });
      await page.goto(tt.URLS.qr, { waitUntil: 'domcontentloaded', timeout: 30000 });
    } else {
      const raw = await db.getCookies();
      await tt.applyCookies(page, raw);
      await push({ stage: 'assist', info: 'Membuka TikTok dengan sesi tersimpan…' });
      await page.goto(settings.messagesUrl, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
    }
    username = password = ''; // jangan simpan lebih lama dari perlu

    const frame = async () => {
      const b64 = await withTimeout(
        page
          .screenshot({
            type: 'jpeg',
            quality: 50,
            encoding: 'base64',
            captureBeyondViewport: false,
            clip: { x: 0, y: 0, width: tt.VIEW.width, height: tt.VIEW.height, scale: FRAME_SCALE },
          })
          .catch(() => null),
        6000
      );
      if (b64) await db.setRemoteFrame(b64).catch(() => {});
    };

    let verify = 'none'; // none | asked | submitted
    let submittedAt = 0;
    let sessionSeenAt = 0;
    let tick = 0;

    while (Date.now() < deadline) {
      tick++;

      // 1) perintah dari dashboard
      const cmds = await db.popCmds(30);
      for (const c of cmds) {
        if (c.type === 'stop') return void (await finish(false, 'Dihentikan.', 'Dihentikan oleh kamu'));
        if (c.type === 'finish' && mode === 'assist') {
          const snap = await tt.snapshotCookies(page);
          if (snap) {
            await db.setCookies(snap);
            await db.updateMeta({ sessionOk: true, sessionState: 'ok', sessionCheckedAt: new Date().toISOString() });
            return void (await finish(true, 'Sesi disimpan dari layar remote.'));
          }
          await push({ info: 'Belum ada sesi login di browser ini (sessionid tidak ditemukan).' });
          continue;
        }
        await exec(page, c).catch(() => {});
      }

      // 2) sudah login? (mode login/qr)
      if (mode !== 'assist') {
        const jar = await withTimeout(tt.captureCookies(page, cdp).catch(() => []), 5000, []);
        if (tt.hasSession(jar)) {
          sessionSeenAt ||= Date.now();
          const text = await tt.pageText(page);
          const away = !page.url().includes('/login');
          if (!tt.RE.verify.test(text) && (away || Date.now() - sessionSeenAt > 5000)) {
            await push({ stage: 'done', need: null, info: 'Login berhasil, memeriksa halaman pesan…' });
            const opened = await tt.openMessages(page, settings).catch(() => ({ ok: false, state: 'unknown' }));
            const snap = (await tt.snapshotCookies(page)) || JSON.stringify(await tt.captureCookies(page, cdp));
            await db.setCookies(snap);
            await db.updateMeta({
              sessionOk: true,
              sessionState: 'ok',
              sessionCheckedAt: new Date().toISOString(),
              loginAt: new Date().toISOString(),
            });
            await frame();
            await notify(settings, 'success', '✅ Streak Keeper: login TikTok berhasil, sesi tersimpan.');
            const warn = opened.ok ? '' : ' (halaman pesan belum terbuka normal, cek dengan "Tes sesi")';
            return void (await finish(true, `Login berhasil, sesi tersimpan${warn}.`));
          }
        }
      }

      // 3) deteksi layar khusus tiap ~2 tick
      if (mode === 'login' || mode === 'qr') {
        if (tick % 2 === 0) {
          const text = await tt.pageText(page);

          if (tt.RE.attempts.test(text) && mode === 'login') {
            await frame();
            return void (await finish(
              false,
              '',
              'TikTok menolak: batas percobaan login tercapai. Berhenti dulu beberapa jam sampai 1 hari, lalu coba lagi sekali saja.'
            ));
          }

          if (tt.RE.verify.test(text)) {
            if (verify === 'none') {
              const picked = await requestCode(page, method);
              verify = 'asked';
              await push({
                stage: 'verify',
                need: 'code',
                info: picked
                  ? `TikTok minta verifikasi identitas. Kode dikirim lewat "${picked}". Ketik kodenya di bawah.`
                  : 'TikTok minta verifikasi identitas. Pilih metode di layar (ketuk), lalu ketik kodenya di bawah.',
              });
              await notify(settings, 'session', `🔐 Streak Keeper butuh kode verifikasi TikTok.\nBuka dashboard: ${dashboardUrl()}`);
            } else if (verify === 'asked') {
              const code = await db.takeCode();
              if (code) {
                const ok = await submitCode(page, code.replace(/\s/g, ''));
                verify = 'submitted';
                submittedAt = Date.now();
                await push({
                  stage: 'verify',
                  need: ok ? null : 'code',
                  info: ok ? 'Kode dikirim, menunggu TikTok…' : 'Kolom kode tidak ketemu. Ketuk kolomnya di layar lalu ketik manual.',
                });
              }
            } else if (verify === 'submitted' && Date.now() - submittedAt > 15000) {
              verify = 'asked'; // masih di layar verifikasi: kode salah/kedaluwarsa
              await push({ need: 'code', info: 'Masih di layar verifikasi. Kode salah/kedaluwarsa? Masukkan kode terbaru.' });
            }
          } else if (tt.RE.captcha.test(text)) {
            if (st.need !== 'captcha') {
              await push({
                stage: 'captcha',
                need: 'captcha',
                info: 'Ada captcha. Selesaikan dengan mengetuk/menggeser lewat layar di bawah.',
              });
              await notify(settings, 'session', `🧩 Streak Keeper butuh bantuan captcha TikTok.\nBuka dashboard: ${dashboardUrl()}`);
            }
          } else if (st.need === 'captcha') {
            await push({ need: null, stage: mode === 'qr' ? 'qr' : 'login', info: 'Captcha selesai, melanjutkan…' });
          }
        }
      }

      // 4) kirim frame + heartbeat
      await frame();
      await push();
      await sleep(rand(700, 1100));
    }

    await finish(false, '', 'Waktu habis (sekitar 4,5 menit). Coba lagi.');
  } catch (e) {
    await finish(false, '', e.message);
  } finally {
    if (browser) await browser.close().catch(() => {});
    await db.releaseLock().catch(() => {});
  }
}
