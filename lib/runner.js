import * as db from './store';
import * as tt from './tiktok';
import { notify, dashboardUrl } from './notify';
import { nowParts, shiftDate, timeToMinutes, minutesToTime, dailyJitter, sleep, rand } from './time';

const TIME_BUDGET_MS = 250_000; // sisakan waktu sebelum batas 300 detik Vercel

/** TikTok merotasi cookie: simpan versi terbaru dari browser supaya sesi awet. */
async function refreshCookies(page) {
  try {
    const snap = await tt.snapshotCookies(page);
    if (snap) await db.setCookies(snap, { backup: false });
  } catch {
    // abaikan
  }
}

export function scheduleInfo(settings) {
  const now = nowParts(settings.timezone);
  const jitter = dailyJitter(now.date, settings.jitterMinutes);
  const target = timeToMinutes(settings.sendTime) + jitter;
  return {
    now,
    jitter,
    targetTime: minutesToTime(target),
    dayActive: settings.activeDays.includes(now.weekday),
    due: now.minutesOfDay >= target,
  };
}

function fillTemplate(msg, vars) {
  return msg.replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? String(vars[k]) : m));
}

function chooseMessage(friend, settings, streakCount, date, time) {
  const pool = friend.messages?.length ? friend.messages : settings.messages;
  const raw =
    settings.messageMode === 'sequential'
      ? pool[(Math.max(streakCount, 1) - 1) % pool.length]
      : pool[Math.floor(Math.random() * pool.length)];
  return fillTemplate(raw, { name: friend.name, streak: streakCount, date, time });
}

function nextStreak(prev, date) {
  if (!prev) return 1;
  if (prev.lastDate === date) return prev.count;
  if (prev.lastDate === shiftDate(date, -1)) return prev.count + 1;
  return 1;
}

/**
 * @param {object} opts
 * @param {'cron'|'manual'} opts.trigger
 * @param {string} [opts.friendId] kirim hanya ke 1 teman
 * @param {boolean} [opts.resend] kirim ulang walau hari ini sudah terkirim
 */
export async function runStreak({ trigger = 'cron', friendId = null, resend = false } = {}) {
  const started = Date.now();
  const settings = await db.getSettings();
  const ret = settings.logRetention;
  const sched = scheduleInfo(settings);
  const { date, time } = sched.now;

  if (trigger === 'cron') {
    if (settings.paused) return { skipped: 'Bot sedang di-pause' };
    if (!sched.dayActive) return { skipped: 'Hari ini tidak aktif' };
    if (settings.scheduleMode === 'hourly' && !sched.due)
      return { skipped: `Belum waktunya (target ${sched.targetTime})` };
  }

  const day = await db.getDay(date);
  let friends = settings.friends.filter((f) => (friendId ? f.id === friendId : f.enabled));
  if (!friends.length) return { skipped: friendId ? 'Teman tidak ditemukan' : 'Belum ada teman aktif' };

  const pending = friends.filter((f) => {
    const st = day[f.id];
    if (resend) return true;
    if (st?.status === 'sent') return false;
    if (trigger === 'cron' && (st?.attempts || 0) >= settings.maxDailyAttempts) return false;
    // jeda minimum sebelum mencoba lagi yang gagal (cron sering, jangan spam)
    if (trigger === 'cron' && st?.status === 'failed' && st.at && Date.now() - Date.parse(st.at) < settings.retryGapMinutes * 60_000)
      return false;
    return true;
  });
  if (!pending.length) return { skipped: 'Semua teman sudah dikirimi hari ini ✅' };

  const lock = await db.acquireLock();
  if (!lock) return { skipped: 'Masih ada proses lain yang berjalan' };

  const results = [];
  let browser;
  try {
    await db.addLog({ level: 'info', msg: `Mulai (${trigger}) → ${pending.map((f) => f.name).join(', ')}` }, ret);
    const cookies = await db.getCookies();
    const launched = await tt.launch(settings);
    browser = launched.browser;
    const page = launched.page;
    await tt.applyCookies(page, cookies);

    const opened = await tt.openMessages(page, settings);
    if (!opened.ok) {
      await db.updateMeta({ sessionOk: false, sessionState: opened.state, sessionCheckedAt: new Date().toISOString() });
      let shotId = null;
      if (settings.screenshotOnError) shotId = await db.saveShot(await tt.screenshot(page)).catch(() => null);
      const help = opened.state === 'verify' || opened.state === 'captcha';
      const msg = help
        ? `TikTok minta ${opened.state === 'verify' ? 'verifikasi identitas' : 'captcha'}. Buka tab Akun TikTok → Layar remote untuk menyelesaikannya.`
        : 'Sesi TikTok habis. Login lagi di tab Akun TikTok.';
      await db.addLog({ level: 'error', msg, shotId }, ret);
      await notify(settings, 'session', `⚠️ Streak Keeper: ${msg}\n${dashboardUrl()}`);
      return { error: msg, results };
    }
    await db.updateMeta({ sessionOk: true, sessionState: 'ok', sessionCheckedAt: new Date().toISOString() });
    await refreshCookies(page);

    const streaks = await db.getStreaks();
    const batch = pending.slice(0, settings.maxPerRun);

    for (let i = 0; i < batch.length; i++) {
      const f = batch[i];
      if (Date.now() - started > TIME_BUDGET_MS) {
        await db.addLog({ level: 'warn', msg: 'Waktu habis, sisanya dilanjut di run berikutnya' }, ret);
        break;
      }
      const streakCount = nextStreak(streaks[f.id], date);
      const prev = day[f.id] || {};
      let attempt = 0;
      let lastErr = null;
      let msg = '';

      while (attempt <= settings.retries) {
        attempt++;
        msg = chooseMessage(f, settings, streakCount, date, time);
        try {
          await tt.sendToFriend(page, f.name, msg, settings);
          lastErr = null;
          break;
        } catch (e) {
          lastErr = e;
          if (attempt <= settings.retries) {
            await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
            await sleep(rand(2500, 4500));
            await tt.dismissOverlays(page);
          }
        }
      }

      if (!lastErr) {
        streaks[f.id] = { count: streakCount, lastDate: date };
        day[f.id] = { status: 'sent', msg, at: new Date().toISOString(), attempts: (prev.attempts || 0) + 1 };
        results.push({ friend: f.name, ok: true, msg });
        await db.addLog({ level: 'success', friend: f.name, msg: `Terkirim: "${msg}" (streak ${streakCount})` }, ret);
      } else {
        let shotId = null;
        if (settings.screenshotOnError) shotId = await db.saveShot(await tt.screenshot(page).catch(() => '')).catch(() => null);
        day[f.id] = {
          status: 'failed',
          error: lastErr.message,
          at: new Date().toISOString(),
          attempts: (prev.attempts || 0) + 1,
          shotId,
        };
        results.push({ friend: f.name, ok: false, error: lastErr.message });
        await db.addLog({ level: 'error', friend: f.name, msg: lastErr.message, shotId }, ret);
      }
      await db.setDay(date, day);
      await db.setStreaks(streaks);

      if (i < batch.length - 1) await sleep(rand(settings.delayBetween.min, settings.delayBetween.max) * 1000);
    }
    await refreshCookies(page);
  } catch (e) {
    await db.addLog({ level: 'error', msg: 'Run gagal: ' + e.message }, ret);
    await notify(settings, 'error', `❌ TikTok Streak gagal: ${e.message}`);
    return { error: e.message, results };
  } finally {
    if (browser) await browser.close().catch(() => {});
    await db.releaseLock();
    await db.updateMeta({ lastRun: new Date().toISOString(), lastTrigger: trigger, lastResults: results });
  }

  const ok = results.filter((r) => r.ok);
  const bad = results.filter((r) => !r.ok);
  if (ok.length) await notify(settings, 'success', `🔥 Streak terkirim (${date}): ${ok.map((r) => r.friend).join(', ')}`);
  if (bad.length)
    await notify(settings, 'error', `❌ Gagal kirim streak: ${bad.map((r) => `${r.friend} (${r.error})`).join('; ')}`);
  await db.addLog({ level: 'info', msg: `Selesai: ${ok.length} sukses, ${bad.length} gagal` }, ret);
  return { results, durationMs: Date.now() - started };
}

export async function testSession() {
  const settings = await db.getSettings();
  const cookies = await db.getCookies();
  let browser;
  try {
    const l = await tt.launch(settings);
    browser = l.browser;
    await tt.applyCookies(l.page, cookies);
    const opened = await tt.openMessages(l.page, settings);
    const ok = opened.ok;
    const shot = await tt.screenshot(l.page);
    const shotId = await db.saveShot(shot);
    const conversations = ok ? await tt.listConversations(l.page) : [];
    if (ok) await refreshCookies(l.page);
    await db.updateMeta({
      sessionOk: ok,
      sessionState: opened.state,
      sessionCheckedAt: new Date().toISOString(),
      ...(conversations.length ? { conversations } : {}),
    });
    const hint =
      opened.state === 'verify' || opened.state === 'captcha'
        ? 'TikTok minta verifikasi/captcha. Selesaikan lewat Layar remote.'
        : ok
          ? null
          : 'Belum login / sesi habis.';
    return { ok, state: opened.state, error: hint, conversations, shotId };
  } finally {
    if (browser) await browser.close().catch(() => {});
  }
}
