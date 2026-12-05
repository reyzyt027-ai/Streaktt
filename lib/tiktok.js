import chromium from '@sparticuz/chromium';
import puppeteer from 'puppeteer-core';
import { sleep, rand } from './time';

// Ukuran & UA dibuat tetap supaya "perangkat" terlihat konsisten di mata TikTok.
export const VIEW = { width: 1366, height: 768 };
export const URLS = {
  business: 'https://www.tiktok.com/business-suite/messages?lang=id-ID&from=homepage',
  messages: 'https://www.tiktok.com/messages?lang=id-ID',
  login: 'https://www.tiktok.com/login/phone-or-email/email?lang=en',
  qr: 'https://www.tiktok.com/login/qrcode?lang=en',
};
const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

// Teks halaman (ID + EN) untuk mengenali kondisi.
export const RE = {
  verify: /verify it.s really you|verifikasi(kan)? identitas|verify your identity|verifikasi diri/i,
  attempts: /maximum number of attempts|jumlah percobaan maksimum|terlalu banyak percobaan|too many attempts|try again later/i,
  captcha: /captcha|drag the slider|seret penggeser|select 2 objects|pilih 2 objek|verify to continue/i,
};
const SLEEP_SRC = 'jam tidur|waktu tidur|sleep time|sleep reminder|pengingat tidur|waktu layar|screen time';

function normSameSite(v) {
  const s = String(v || '').toLowerCase();
  if (s === 'no_restriction' || s === 'none') return 'None';
  if (s === 'lax') return 'Lax';
  if (s === 'strict') return 'Strict';
  return undefined;
}

/**
 * Terima cookie dalam 2 format:
 * 1. JSON export dari ekstensi "Cookie-Editor" / "EditThisCookie" (array)
 * 2. String header: "sessionid=xxx; tt_csrf_token=yyy; ..."
 */
export function parseCookies(raw) {
  raw = String(raw || '').trim();
  if (!raw) return [];
  let list;
  if (raw.startsWith('[') || raw.startsWith('{')) {
    let arr = JSON.parse(raw);
    if (!Array.isArray(arr)) arr = arr.cookies || [];
    list = arr
      .filter((c) => c && c.name && c.value != null)
      .map((c) => {
        const out = {
          name: String(c.name),
          value: String(c.value),
          domain: c.domain || '.tiktok.com',
          path: c.path || '/',
          secure: c.secure !== false,
          httpOnly: !!c.httpOnly,
        };
        const exp = c.expirationDate ?? c.expires;
        if (exp && exp > 0) out.expires = Math.floor(exp);
        const ss = normSameSite(c.sameSite);
        if (ss) out.sameSite = ss;
        return out;
      });
  } else {
    list = raw
      .replace(/^cookie:\s*/i, '')
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((pair) => {
        const i = pair.indexOf('=');
        return {
          name: pair.slice(0, i).trim(),
          value: pair.slice(i + 1).trim(),
          domain: '.tiktok.com',
          path: '/',
          secure: true,
        };
      })
      .filter((c) => c.name);
  }
  return list.filter((c) => /tiktok\.com$/i.test(c.domain.replace(/^\./, '')) || c.domain.includes('tiktok'));
}

export function cookieSummary(raw) {
  try {
    const list = parseCookies(raw);
    return {
      set: list.length > 0,
      count: list.length,
      hasSession: list.some((c) => c.name === 'sessionid' || c.name === 'sessionid_ss'),
      error: null,
    };
  } catch (e) {
    return { set: !!raw, count: 0, hasSession: false, error: 'Format cookie tidak valid: ' + e.message };
  }
}

export async function launch(settings = {}) {
  const local = process.env.CHROME_PATH;
  const browser = await puppeteer.launch({
    args: local ? ['--no-sandbox', '--disable-dev-shm-usage', '--lang=id-ID'] : [...chromium.args, '--lang=id-ID'],
    executablePath: local || (await chromium.executablePath()),
    headless: true,
    defaultViewport: VIEW,
  });
  const page = await browser.newPage();
  await page.setUserAgent(settings.userAgent || DEFAULT_UA);
  await page.setExtraHTTPHeaders({ 'Accept-Language': 'id-ID,id;q=0.9,en;q=0.8' });
  await page.emulateTimezone(settings.timezone || 'Asia/Jakarta').catch(() => {});
  await page.evaluateOnNewDocument(() => {
    Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
    Object.defineProperty(navigator, 'languages', { get: () => ['id-ID', 'id', 'en-US', 'en'] });
  });
  return { browser, page };
}

export async function applyCookies(page, raw) {
  const cookies = parseCookies(raw);
  if (!cookies.length) throw new Error('Belum login. Login dulu di tab "Akun TikTok".');
  await page.setCookie(...cookies);
  return cookies.length;
}

/** Ambil SEMUA cookie TikTok dari browser (termasuk httpOnly) sebagai array JSON. */
export async function captureCookies(page, cdp) {
  const c = cdp || (await page.createCDPSession());
  try {
    const { cookies } = await c.send('Network.getAllCookies');
    return cookies
      .filter((x) => /tiktok/i.test(x.domain))
      .map((x) => ({
        name: x.name,
        value: x.value,
        domain: x.domain,
        path: x.path,
        secure: x.secure,
        httpOnly: x.httpOnly,
        sameSite: x.sameSite,
        ...(x.expires > 0 ? { expirationDate: x.expires } : {}),
      }));
  } finally {
    if (!cdp) await c.detach().catch(() => {});
  }
}

export const hasSession = (jar) =>
  (jar || []).some((c) => (c.name === 'sessionid' || c.name === 'sessionid_ss') && c.value);

/** Simpan cookie terbaru dari browser (TikTok merotasi cookie, jadi diperbarui tiap run). */
export async function snapshotCookies(page) {
  const jar = await captureCookies(page).catch(() => []);
  return hasSession(jar) ? JSON.stringify(jar) : null;
}

export async function pageText(page) {
  const read = page.evaluate(() => document.body?.innerText || '').catch(() => '');
  return Promise.race([read, new Promise((r) => setTimeout(() => r(''), 5000))]);
}

/**
 * Klik elemen terdalam yang teksnya cocok regex (pakai klik mouse sungguhan).
 * Return teks elemen yang diklik, atau null.
 */
export async function clickText(page, reSource) {
  const hit = await page
    .evaluate((src) => {
      const rx = new RegExp(src, 'i');
      const vis = (e) => {
        const r = e.getBoundingClientRect();
        const st = getComputedStyle(e);
        return r.width > 2 && r.height > 2 && st.visibility !== 'hidden' && st.display !== 'none';
      };
      const all = [...document.querySelectorAll('button, [role=button], a, li, label, div, span, p')].filter(
        (e) => vis(e) && rx.test((e.innerText || '').trim())
      );
      const deepest = all.filter((e) => !all.some((o) => o !== e && e.contains(o)));
      const el = deepest[0];
      if (!el) return null;
      el.scrollIntoView({ block: 'center' });
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, label: (el.innerText || '').trim().slice(0, 60) };
    }, reSource)
    .catch(() => null);
  if (!hit) return null;
  await page.mouse.click(hit.x, hit.y);
  return hit.label;
}

/**
 * Tutup popup yang menghalangi klik: "Jam tidur", banner cookie, dll.
 * 1) klik tombol Abaikan/Tutup/OK di dalam popup, 2) kalau bandel, hapus popup dari DOM.
 */
export async function dismissOverlays(page) {
  const acted = [];
  for (let i = 0; i < 4; i++) {
    const hit = await page
      .evaluate((sleepSrc) => {
        const sleepRx = new RegExp(sleepSrc, 'i');
        const okRx =
          /^(abaikan|lewati|nanti saja|nanti|tutup|dismiss|skip|not now|maybe later|later|ok|oke|okay|got it|mengerti|saya mengerti|lanjutkan|continue|close|selesai|done|terima semua|accept all|allow all|izinkan semua)$/i;
        const vis = (e) => {
          const r = e.getBoundingClientRect();
          const st = getComputedStyle(e);
          return r.width > 2 && r.height > 2 && st.visibility !== 'hidden' && st.display !== 'none';
        };
        const boxes = [...document.querySelectorAll('[role=dialog],[aria-modal=true],div,section,aside')].filter((el) => {
          if (!vis(el)) return false;
          if (el.matches('[role=dialog],[aria-modal=true]')) return true;
          const st = getComputedStyle(el);
          const r = el.getBoundingClientRect();
          return st.position === 'fixed' && parseInt(st.zIndex, 10) >= 50 && r.width >= 200 && r.height >= 100;
        });
        boxes.sort((a, b) => sleepRx.test(b.innerText || '') - sleepRx.test(a.innerText || ''));
        for (const box of boxes) {
          const isSleep = sleepRx.test(box.innerText || '');
          const kids = [...box.querySelectorAll('button,[role=button],a,div,span')].filter(vis);
          let btn = kids.find((k) => k.children.length <= 2 && okRx.test((k.innerText || '').trim()));
          if (!btn && isSleep)
            btn = box.querySelector('[aria-label*="close" i],[aria-label*="tutup" i],[data-e2e*="close" i],[class*="close" i]');
          if (!btn) continue;
          const r = btn.getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + r.height / 2, label: (btn.innerText || 'x').trim().slice(0, 40), isSleep };
        }
        return null;
      }, SLEEP_SRC)
      .catch(() => null);
    if (!hit) break;
    await page.mouse.click(hit.x, hit.y).catch(() => {});
    acted.push(hit.label);
    await sleep(900);
  }
  // Masih ada popup "jam tidur" yang tidak punya tombol? Buang dari DOM.
  const removed = await page
    .evaluate((sleepSrc) => {
      const sleepRx = new RegExp(sleepSrc, 'i');
      let n = 0;
      const fixed = [...document.querySelectorAll('div,section,aside')].filter((el) => {
        const st = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return (st.position === 'fixed' || el.matches('[role=dialog],[aria-modal=true]')) && r.width > 0 && r.height > 0;
      });
      const sleepBoxes = fixed.filter((el) => sleepRx.test(el.innerText || '') && el.innerText.length < 600);
      if (!sleepBoxes.length) return 0;
      for (const el of sleepBoxes) { el.remove(); n++; }
      for (const el of fixed) {
        if (!el.isConnected) continue;
        const r = el.getBoundingClientRect();
        const st = getComputedStyle(el);
        if (r.width >= innerWidth * 0.9 && r.height >= innerHeight * 0.9 && parseInt(st.zIndex, 10) >= 50 && !(el.innerText || '').trim()) {
          el.remove(); n++;
        }
      }
      return n;
    }, SLEEP_SRC)
    .catch(() => 0);
  if (removed) acted.push(`hapus ${removed} popup`);
  return acted;
}

/** Kondisi halaman: ok | loggedout | verify | captcha */
export async function classify(page) {
  const t = await pageText(page);
  if (RE.verify.test(t)) return 'verify';
  if (RE.captcha.test(t)) return 'captcha';
  if (page.url().includes('/login')) return 'loggedout';
  const r = await page
    .evaluate(() => ({
      loginBtn: !!document.querySelector('[data-e2e="top-login-button"], [data-e2e="nav-login-button"]'),
      chat: !!(
        document.querySelector('[contenteditable="true"]') ||
        document.querySelector('[data-e2e="chat-list-item"]') ||
        document.querySelector('[class*="ConversationList"], [class*="ChatList"], [class*="Conversation"]')
      ),
    }))
    .catch(() => ({ loginBtn: true, chat: false }));
  if (!r.loginBtn || r.chat) return 'ok';
  return 'loggedout';
}

/** Buka halaman pesan (Business Suite dulu, cadangan: pesan biasa). */
export async function openMessages(page, settings = {}) {
  const urls = [...new Set([settings.messagesUrl || URLS.business, URLS.messages])];
  let last = 'loggedout';
  for (const url of urls) {
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
      await page.waitForNetworkIdle({ idleTime: 1500, timeout: 15000 }).catch(() => {});
    } catch {
      // lanjut saja
    }
    await sleep(rand(2500, 4000));
    await dismissOverlays(page);
    last = await classify(page);
    if (last === 'ok') return { ok: true, state: 'ok', url };
    if (last !== 'loggedout') return { ok: false, state: last, url };
  }
  return { ok: false, state: last };
}

/** Ambil nama-nama di daftar chat, buat bantu isi daftar teman */
export async function listConversations(page) {
  for (let i = 0; i < 3; i++) {
    await scrollLists(page);
    await sleep(800);
  }
  return page.evaluate(() => {
    const items = document.querySelectorAll(
      '[data-e2e="chat-list-item"], [class*="DivItemWrapper"], [class*="ConversationItem"], [class*="ChatItem"]'
    );
    const names = new Set();
    items.forEach((el) => {
      const nick =
        el.querySelector('[class*="Nickname"], [class*="nickname"], [class*="InfoNickname"], p') || el;
      const first = (nick.innerText || '').split('\n').map((s) => s.trim()).filter(Boolean)[0];
      if (first && first.length < 60) names.add(first);
    });
    return [...names];
  });
}

async function scrollLists(page) {
  await page.evaluate(() => {
    document.querySelectorAll('div').forEach((el) => {
      if (el.scrollHeight > el.clientHeight + 50 && el.clientWidth < 500 && el.clientHeight > 200) {
        el.scrollTop += 700;
      }
    });
  });
}

async function clickConversation(page, name, mode) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const ok = await page.evaluate(
      (name, mode) => {
        const norm = (s) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
        const target = norm(name);
        const leaves = [...document.querySelectorAll('p, span, div, h3, h4')].filter(
          (el) => el.childElementCount === 0 && el.offsetParent !== null
        );
        const hit = leaves.find((el) => {
          const t = norm(el.textContent);
          return mode === 'contains' ? t.includes(target) : t === target;
        });
        if (!hit) return false;
        hit.scrollIntoView({ block: 'center' });
        const clickable =
          hit.closest('[data-e2e="chat-list-item"], [role="button"], a, li, [class*="ItemWrapper"], [class*="Item"]') ||
          hit;
        clickable.click();
        return true;
      },
      name,
      mode
    );
    if (ok) return true;
    await scrollLists(page);
    await sleep(900);
  }
  return false;
}

const INPUT_SEL = 'div[contenteditable="true"], [role="textbox"], textarea';

async function findInput(page, timeout = 15000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const handles = await page.$$(INPUT_SEL);
    for (let i = handles.length - 1; i >= 0; i--) {
      const ok = await handles[i]
        .evaluate((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 40 && r.height > 10 && getComputedStyle(el).visibility !== 'hidden' && !el.disabled;
        })
        .catch(() => false);
      if (ok) return handles[i];
    }
    await sleep(500);
  }
  return null;
}

const boxText = (box) => box.evaluate((el) => String(el.value ?? el.innerText ?? '').trim()).catch(() => '');

export async function sendToFriend(page, friendName, text, settings) {
  await dismissOverlays(page);
  const found = await clickConversation(page, friendName, settings.matchMode);
  if (!found) throw new Error(`Chat "${friendName}" tidak ditemukan di daftar pesan`);
  await sleep(rand(1500, 3000));
  await dismissOverlays(page);

  const box = await findInput(page);
  if (!box) throw new Error('Kotak input pesan tidak muncul');
  await box.click().catch(async () => {
    await dismissOverlays(page);
    await box.focus();
  });
  await sleep(rand(300, 700));

  const { minDelay, maxDelay } = settings.typing;
  for (const ch of [...text]) {
    await page.keyboard.type(ch);
    if (maxDelay > 0) await sleep(rand(minDelay, maxDelay));
  }
  await sleep(rand(400, 900));
  await page.keyboard.press('Enter');
  await sleep(rand(1800, 2800));

  let left = await boxText(box);
  if (left && left === text.trim()) {
    // Enter tidak mengirim -> klik tombol kirim
    await dismissOverlays(page);
    const clicked = await clickText(page, '^(kirim|send)$');
    if (!clicked) {
      const btn = await page.$('[data-e2e*="send" i], [aria-label*="send" i], [aria-label*="kirim" i]');
      if (btn) await btn.click().catch(() => {});
    }
    await sleep(1800);
    left = await boxText(box);
  }
  if (left && left === text.trim()) throw new Error('Pesan sepertinya tidak terkirim (input masih berisi)');
  return true;
}

export async function screenshot(page) {
  return page.screenshot({ type: 'jpeg', quality: 45, encoding: 'base64' });
}
