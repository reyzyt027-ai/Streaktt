import { Redis } from '@upstash/redis';

let _redis;
export function redis() {
  if (_redis) return _redis;
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  if (!url || !token) {
    throw new Error(
      'Database belum dikonfigurasi. Set UPSTASH_REDIS_REST_URL & UPSTASH_REDIS_REST_TOKEN, atau hubungkan Upstash Redis di Vercel.'
    );
  }
  _redis = new Redis({ url, token });
  return _redis;
}

export function hasDb() {
  return !!(
    (process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL) &&
    (process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN)
  );
}

const K = {
  settings: 'tsk:settings',
  cookies: 'tsk:cookies',
  cookiesBak: 'tsk:cookies:bak',
  rstate: 'tsk:r:state',
  rframe: 'tsk:r:frame',
  rcmd: 'tsk:r:cmd',
  rcode: 'tsk:r:code',
  logs: 'tsk:logs',
  meta: 'tsk:meta',
  lock: 'tsk:lock',
  streaks: 'tsk:streaks',
  day: (d) => `tsk:day:${d}`,
  shot: (id) => `tsk:shot:${id}`,
};

export const DEFAULTS = {
  paused: false,
  timezone: 'Asia/Jakarta',
  scheduleMode: 'daily', // 'daily' = jalan tiap cron masuk | 'hourly' = ikuti jam kirim (butuh cron per jam)
  sendTime: '09:00',
  jitterMinutes: 20,
  activeDays: [0, 1, 2, 3, 4, 5, 6],
  friends: [],
  messages: ['🔥', 'streak 🔥', 'pagi {name}', 'hehe', '👋', 'jaga api 🔥 hari ke-{streak}'],
  messageMode: 'random', // random | sequential
  matchMode: 'exact', // exact | contains
  typing: { minDelay: 60, maxDelay: 180 },
  delayBetween: { min: 5, max: 12 },
  maxPerRun: 15,
  retries: 1,
  maxDailyAttempts: 6,
  retryGapMinutes: 10, // jeda minimum sebelum teman yang gagal dicoba lagi (untuk cron)
  messagesUrl: 'https://www.tiktok.com/business-suite/messages?lang=id-ID&from=homepage',
  verifyMethod: 'email', // email | sms (untuk login otomatis + kode verifikasi)
  screenshotOnError: true,
  userAgent: '',
  logRetention: 500,
  notify: {
    telegramBotToken: '',
    telegramChatId: '',
    discordWebhook: '',
    onSuccess: true,
    onError: true,
    onSessionExpired: true,
  },
};

function isObj(v) {
  return v && typeof v === 'object' && !Array.isArray(v);
}
function deepMerge(base, over) {
  const out = { ...base };
  for (const [k, v] of Object.entries(over || {})) {
    out[k] = isObj(v) && isObj(base[k]) ? deepMerge(base[k], v) : v;
  }
  return out;
}

const clampInt = (v, min, max, def) => {
  const n = parseInt(v, 10);
  if (Number.isNaN(n)) return def;
  return Math.min(max, Math.max(min, n));
};

export function sanitizeSettings(input) {
  const s = deepMerge(DEFAULTS, input || {});
  s.paused = !!s.paused;
  s.scheduleMode = s.scheduleMode === 'hourly' ? 'hourly' : 'daily';
  s.sendTime = /^\d{2}:\d{2}$/.test(s.sendTime) ? s.sendTime : '09:00';
  try {
    new Intl.DateTimeFormat('en', { timeZone: s.timezone });
  } catch {
    s.timezone = 'Asia/Jakarta';
  }
  s.jitterMinutes = clampInt(s.jitterMinutes, 0, 180, 20);
  s.activeDays = (Array.isArray(s.activeDays) ? s.activeDays : [])
    .map(Number)
    .filter((d) => d >= 0 && d <= 6);
  s.messages = (s.messages || []).map((m) => String(m)).filter((m) => m.trim());
  if (!s.messages.length) s.messages = ['🔥'];
  s.messageMode = s.messageMode === 'sequential' ? 'sequential' : 'random';
  s.matchMode = s.matchMode === 'contains' ? 'contains' : 'exact';
  s.friends = (s.friends || [])
    .filter((f) => f && String(f.name || '').trim())
    .map((f) => ({
      id: String(f.id || Math.random().toString(36).slice(2, 10)),
      name: String(f.name).trim(),
      enabled: f.enabled !== false,
      note: String(f.note || ''),
      messages: (f.messages || []).map(String).filter((m) => m.trim()),
    }));
  s.typing.minDelay = clampInt(s.typing.minDelay, 0, 1000, 60);
  s.typing.maxDelay = clampInt(s.typing.maxDelay, s.typing.minDelay, 2000, 180);
  s.delayBetween.min = clampInt(s.delayBetween.min, 0, 120, 5);
  s.delayBetween.max = clampInt(s.delayBetween.max, s.delayBetween.min, 180, 12);
  s.maxPerRun = clampInt(s.maxPerRun, 1, 100, 15);
  s.retries = clampInt(s.retries, 0, 5, 1);
  s.maxDailyAttempts = clampInt(s.maxDailyAttempts, 1, 48, 6);
  s.retryGapMinutes = clampInt(s.retryGapMinutes, 0, 180, 10);
  s.verifyMethod = s.verifyMethod === 'sms' ? 'sms' : 'email';
  s.messagesUrl = /^https:\/\/(www|business)\.tiktok\.com\//i.test(String(s.messagesUrl || ''))
    ? String(s.messagesUrl).trim()
    : DEFAULTS.messagesUrl;
  s.logRetention = clampInt(s.logRetention, 50, 5000, 500);
  s.screenshotOnError = !!s.screenshotOnError;
  s.userAgent = String(s.userAgent || '');
  return s;
}

export async function getSettings() {
  const raw = await redis().get(K.settings);
  return sanitizeSettings(raw || {});
}
export async function saveSettings(s) {
  const clean = sanitizeSettings(s);
  await redis().set(K.settings, clean);
  return clean;
}

// Upstash otomatis mem-parse string JSON jadi objek/array, jadi kembalikan lagi ke string.
const asText = (v) => (!v ? '' : typeof v === 'string' ? v : JSON.stringify(v));

export async function getCookies() {
  return asText(await redis().get(K.cookies));
}
export async function getCookiesBackup() {
  return asText(await redis().get(K.cookiesBak));
}
export async function setCookies(raw, { backup = true } = {}) {
  if (!raw) return redis().del(K.cookies);
  const next = String(raw);
  if (backup) {
    const old = asText(await redis().get(K.cookies));
    if (old && old !== next) await redis().set(K.cookiesBak, old);
  }
  return redis().set(K.cookies, next);
}

/* ---- Layar remote / login (state dibagi lewat Redis antar request) ---- */
export async function getRemote() {
  const [state, frame] = await redis().mget(K.rstate, K.rframe);
  return { state: state || null, frame: frame || null };
}
export async function setRemoteState(st) {
  return redis().set(K.rstate, st, { ex: 900 });
}
export async function setRemoteFrame(b64) {
  return redis().set(K.rframe, b64, { ex: 900 });
}
export async function clearRemote() {
  return redis().del(K.rstate, K.rframe, K.rcmd, K.rcode);
}
export async function pushCmd(cmd) {
  await redis().rpush(K.rcmd, JSON.stringify(cmd));
  await redis().expire(K.rcmd, 600);
}
export async function popCmds(max = 30) {
  const rows = await redis().lpop(K.rcmd, max);
  if (!rows) return [];
  return (Array.isArray(rows) ? rows : [rows]).map((r) => (typeof r === 'string' ? JSON.parse(r) : r));
}
export async function setCode(code) {
  return redis().set(K.rcode, String(code), { ex: 300 });
}
export async function takeCode() {
  const v = await redis().getdel(K.rcode);
  return v == null ? null : String(v);
}

export async function getMeta() {
  return (await redis().get(K.meta)) || {};
}
export async function updateMeta(patch) {
  const m = { ...(await getMeta()), ...patch };
  await redis().set(K.meta, m);
  return m;
}

export async function addLog(entry, retention = 500) {
  const r = redis();
  const e = { at: new Date().toISOString(), level: 'info', ...entry };
  await r.lpush(K.logs, JSON.stringify(e));
  await r.ltrim(K.logs, 0, retention - 1);
  return e;
}
export async function getLogs(limit = 200) {
  const rows = await redis().lrange(K.logs, 0, limit - 1);
  return rows.map((r) => (typeof r === 'string' ? JSON.parse(r) : r));
}
export async function clearLogs() {
  return redis().del(K.logs);
}

export async function getDay(date) {
  return (await redis().get(K.day(date))) || {};
}
export async function setDay(date, state) {
  return redis().set(K.day(date), state, { ex: 60 * 60 * 24 * 45 });
}
export async function resetDay(date) {
  return redis().del(K.day(date));
}

export async function getStreaks() {
  return (await redis().get(K.streaks)) || {};
}
export async function setStreaks(s) {
  return redis().set(K.streaks, s);
}

export async function acquireLock(seconds = 330) {
  const id = Math.random().toString(36).slice(2);
  const ok = await redis().set(K.lock, id, { nx: true, ex: seconds });
  return ok ? id : null;
}
export async function releaseLock() {
  return redis().del(K.lock);
}

export async function saveShot(base64) {
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  await redis().set(K.shot(id), base64, { ex: 60 * 60 * 24 * 7 });
  return id;
}
export async function getShot(id) {
  return redis().get(K.shot(id));
}
