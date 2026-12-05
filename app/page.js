'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import RemotePanel from './RemotePanel';

const TABS = [
  ['overview', 'Ringkasan'],
  ['friends', 'Teman'],
  ['messages', 'Pesan'],
  ['schedule', 'Jadwal'],
  ['account', 'Akun TikTok'],
  ['notify', 'Notifikasi'],
  ['logs', 'Log'],
  ['advanced', 'Lanjutan'],
];
const DAY_NAMES = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
const TIMEZONES = ['Asia/Jakarta', 'Asia/Makassar', 'Asia/Jayapura', 'Asia/Singapore', 'Asia/Kuala_Lumpur', 'UTC'];

const api = async (url, opts = {}) => {
  const r = await fetch(url, {
    ...opts,
    headers: { 'content-type': 'application/json', ...(opts.headers || {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  if (r.status === 401) {
    window.location.href = '/login';
    throw new Error('Unauthorized');
  }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
};

const uid = () => Math.random().toString(36).slice(2, 10);
const fmtTime = (iso) => (iso ? new Date(iso).toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' }) : '—');

function Switch({ checked, onChange }) {
  return (
    <label className="switch">
      <input type="checkbox" checked={!!checked} onChange={(e) => onChange(e.target.checked)} />
      <span />
    </label>
  );
}

function Field({ label, hint, children }) {
  return (
    <div className="field">
      {label && <label>{label}</label>}
      {children}
      {hint && <div className="hint">{hint}</div>}
    </div>
  );
}

export default function Dashboard() {
  const [tab, setTab] = useState('overview');
  const [data, setData] = useState(null);
  const [draft, setDraft] = useState(null);
  const [loadErr, setLoadErr] = useState('');
  const [toast, setToast] = useState(null);
  const [busy, setBusy] = useState('');

  const notify = (msg, kind = 'ok') => {
    setToast({ msg, kind });
    setTimeout(() => setToast(null), 4000);
  };

  const load = useCallback(async () => {
    try {
      const j = await api('/api/settings');
      setData(j);
      setDraft((d) => d ?? structuredClone(j.settings));
      setLoadErr('');
    } catch (e) {
      setLoadErr(e.message);
    }
  }, []);

  useEffect(() => {
    try {
      const t = localStorage.getItem('tsk-tab');
      if (t) setTab(t);
    } catch {}
    load();
    const id = setInterval(load, 30000);
    return () => clearInterval(id);
  }, [load]);

  useEffect(() => {
    try { localStorage.setItem('tsk-tab', tab); } catch {}
  }, [tab]);

  const dirty = useMemo(
    () => data && draft && JSON.stringify(data.settings) !== JSON.stringify(draft),
    [data, draft]
  );

  const set = (path, value) =>
    setDraft((d) => {
      const n = structuredClone(d);
      const keys = path.split('.');
      let o = n;
      keys.slice(0, -1).forEach((k) => (o = o[k]));
      o[keys.at(-1)] = value;
      return n;
    });

  async function save() {
    setBusy('save');
    try {
      const j = await api('/api/settings', { method: 'PUT', body: { settings: draft } });
      setDraft(structuredClone(j.settings));
      await load();
      setData((d) => ({ ...d, settings: j.settings }));
      notify('Pengaturan disimpan');
    } catch (e) {
      notify(e.message, 'err');
    }
    setBusy('');
  }

  async function run(body = {}, label = 'run') {
    setBusy(label);
    notify('Bot jalan… bisa makan waktu 1–4 menit', 'ok');
    try {
      const r = await api('/api/run', { method: 'POST', body });
      if (r.skipped) notify(r.skipped);
      else if (r.error) notify(r.error, 'err');
      else {
        const ok = r.results.filter((x) => x.ok).length;
        notify(`Selesai: ${ok} terkirim, ${r.results.length - ok} gagal`, ok === r.results.length ? 'ok' : 'err');
      }
    } catch (e) {
      notify(e.message, 'err');
    }
    setBusy('');
    load();
  }

  async function logout() {
    await fetch('/api/logout', { method: 'POST' });
    window.location.href = '/login';
  }

  if (loadErr && !data)
    return (
      <div className="wrap">
        <div className="alert err">
          <b>Gagal memuat:</b> {loadErr}
          <p className="muted" style={{ marginBottom: 0 }}>
            Cek Environment Variables di Vercel: <code>UPSTASH_REDIS_REST_URL</code>, <code>UPSTASH_REDIS_REST_TOKEN</code>,{' '}
            <code>ADMIN_PASSWORD</code>, <code>CRON_SECRET</code>. Setelah diubah, redeploy.
          </p>
        </div>
      </div>
    );
  if (!data || !draft) return <div className="wrap muted">Memuat…</div>;

  const props = { data, draft, set, setDraft, run, busy, setBusy, notify, load };

  return (
    <div className="wrap">
      <div className="top">
        <div className="brand">
          <div className="logo">🔥</div>
          <div>
            Streak Keeper
            <small>
              {data.settings.paused ? '⏸ Di-pause' : '● Aktif'} · {data.schedule.now.date} {data.schedule.now.time} (
              {data.settings.timezone})
            </small>
          </div>
        </div>
        <div className="row">
          <button className="btn primary" disabled={!!busy} onClick={() => run({}, 'run')}>
            {busy === 'run' ? 'Mengirim…' : '🔥 Kirim sekarang'}
          </button>
          <button className="btn" onClick={logout}>Keluar</button>
        </div>
      </div>

      <nav className="tabs">
        {TABS.map(([k, l]) => (
          <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
            {l}
          </button>
        ))}
      </nav>

      {tab === 'overview' && <Overview {...props} />}
      {tab === 'friends' && <Friends {...props} />}
      {tab === 'messages' && <Messages {...props} />}
      {tab === 'schedule' && <Schedule {...props} />}
      {tab === 'account' && <Account {...props} />}
      {tab === 'notify' && <Notify {...props} />}
      {tab === 'logs' && <Logs {...props} />}
      {tab === 'advanced' && <Advanced {...props} />}

      {dirty && (
        <div className="savebar">
          <span>Ada perubahan belum disimpan</span>
          <button className="btn sm" onClick={() => setDraft(structuredClone(data.settings))}>Batal</button>
          <button className="btn primary sm" disabled={busy === 'save'} onClick={save}>
            {busy === 'save' ? 'Menyimpan…' : 'Simpan'}
          </button>
        </div>
      )}
      {toast && <div className={`toast ${toast.kind}`}>{toast.msg}</div>}
    </div>
  );
}

/* ---------------- RINGKASAN ---------------- */
function Overview({ data, run, busy, notify, load }) {
  const { settings, today, streaks, meta, schedule, cookies, env } = data;
  const active = settings.friends.filter((f) => f.enabled);
  const sent = active.filter((f) => today[f.id]?.status === 'sent').length;
  const [history, setHistory] = useState([]);

  useEffect(() => {
    api('/api/state?days=14').then((j) => setHistory(j.history.reverse())).catch(() => {});
  }, [data]);

  async function resetFriend(id) {
    await api('/api/state' + (id ? `?friendId=${id}` : ''), { method: 'DELETE' });
    notify('Status hari ini direset');
    load();
  }

  return (
    <div className="grid">
      {!env.cronSecret && <div className="alert warn">⚠️ <code>CRON_SECRET</code> belum di-set, jadi cron otomatis tidak akan jalan.</div>}
      {!cookies.set && <div className="alert warn">⚠️ Belum login TikTok. Buka tab <b>Akun TikTok</b> lalu login.</div>}
      {meta.sessionOk === false && (
        <div className="alert err">
          ❌ {meta.sessionState === 'verify' || meta.sessionState === 'captcha'
            ? 'TikTok minta verifikasi/captcha.'
            : 'Sesi TikTok terakhir tidak valid.'}{' '}
          Buka tab <b>Akun TikTok</b> untuk login / selesaikan lewat layar remote.
        </div>
      )}

      <div className="grid g4">
        <div className="card stat"><div className="label">Hari ini</div><div className="val">{sent}/{active.length}</div></div>
        <div className="card stat">
          <div className="label">Jadwal berikutnya</div>
          <div className="val" style={{ fontSize: 20 }}>
            {settings.scheduleMode === 'hourly' ? schedule.targetTime : 'Ikut cron'}
          </div>
        </div>
        <div className="card stat">
          <div className="label">Sesi TikTok</div>
          <div className="val" style={{ fontSize: 18 }}>
            {meta.sessionOk === true ? <span className="pill ok">Valid</span> : meta.sessionOk === false ? <span className="pill err">Habis</span> : <span className="pill mute">Belum dicek</span>}
          </div>
        </div>
        <div className="card stat"><div className="label">Run terakhir</div><div className="val" style={{ fontSize: 15 }}>{fmtTime(meta.lastRun)}</div></div>
      </div>

      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
          <div>
            <h3>Status hari ini</h3>
            <p className="sub" style={{ margin: 0 }}>{schedule.now.date}{!schedule.dayActive && ' · hari ini tidak aktif'}</p>
          </div>
          <button className="btn sm" onClick={() => resetFriend()}>Reset semua hari ini</button>
        </div>
        {!settings.friends.length && <p className="muted">Belum ada teman. Tambahkan di tab Teman.</p>}
        <div className="list">
          {settings.friends.map((f) => {
            const st = today[f.id];
            const sk = streaks[f.id];
            return (
              <div className="item" key={f.id}>
                <div className="fire">🔥 {sk?.count || 0}</div>
                <div className="grow" style={{ flex: 1, minWidth: 140 }}>
                  <div className="name">{f.name} {!f.enabled && <span className="pill mute">nonaktif</span>}</div>
                  <div className="meta">
                    {st?.status === 'sent' && `"${st.msg}" · ${fmtTime(st.at)}`}
                    {st?.status === 'failed' && <>Gagal: {st.error} · percobaan {st.attempts}{st.shotId && <> · <a href={`/api/shot/${st.shotId}`} target="_blank">screenshot</a></>}</>}
                    {!st && 'Belum dikirim'}
                  </div>
                </div>
                {st?.status === 'sent' ? <span className="pill ok">Terkirim</span> : st?.status === 'failed' ? <span className="pill err">Gagal</span> : <span className="pill mute">Menunggu</span>}
                <button className="btn sm" disabled={!!busy} onClick={() => run({ friendId: f.id, resend: st?.status === 'sent' }, 'f' + f.id)}>
                  {busy === 'f' + f.id ? '…' : st?.status === 'sent' ? 'Kirim ulang' : 'Kirim'}
                </button>
                {st && <button className="btn sm" onClick={() => resetFriend(f.id)}>Reset</button>}
              </div>
            );
          })}
        </div>
      </div>

      <div className="card">
        <h3>14 hari terakhir</h3>
        <p className="sub">Oranye = semua terkirim, pudar = sebagian, merah = ada yang gagal</p>
        <div className="heat">
          {history.map(({ date, state }) => {
            const v = Object.values(state);
            const okN = v.filter((x) => x.status === 'sent').length;
            const fail = v.some((x) => x.status === 'failed');
            const cls = !v.length ? '' : fail && !okN ? 'fail' : okN >= active.length && active.length ? 'full' : 'part';
            return <div key={date} className={cls} title={`${date}: ${okN} terkirim`} />;
          })}
        </div>
      </div>
    </div>
  );
}

/* ---------------- TEMAN ---------------- */
function Friends({ draft, setDraft, data }) {
  const [name, setName] = useState('');
  const [open, setOpen] = useState(null);
  const upd = (id, patch) =>
    setDraft((d) => ({ ...d, friends: d.friends.map((f) => (f.id === id ? { ...f, ...patch } : f)) }));
  const add = (n) => {
    n = n.trim();
    if (!n || draft.friends.some((f) => f.name === n)) return;
    setDraft((d) => ({ ...d, friends: [...d.friends, { id: uid(), name: n, enabled: true, note: '', messages: [] }] }));
    setName('');
  };
  const move = (i, dir) =>
    setDraft((d) => {
      const fr = [...d.friends];
      const j = i + dir;
      if (j < 0 || j >= fr.length) return d;
      [fr[i], fr[j]] = [fr[j], fr[i]];
      return { ...d, friends: fr };
    });
  const suggestions = (data.meta.conversations || []).filter((c) => !draft.friends.some((f) => f.name === c));

  return (
    <div className="grid">
      <div className="card">
        <h3>Tambah teman</h3>
        <p className="sub">Tulis <b>nama yang tampil di daftar chat TikTok</b> (nickname, bukan @username). Urutan daftar = urutan kirim.</p>
        <div className="row">
          <input className="grow" type="text" placeholder="Nickname teman" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add(name)} />
          <button className="btn primary" onClick={() => add(name)}>Tambah</button>
        </div>
        {suggestions.length > 0 && (
          <>
            <p className="hint muted" style={{ margin: '12px 0 6px' }}>Dari daftar chat kamu (klik untuk menambahkan):</p>
            <div className="chips">{suggestions.map((c) => <button key={c} className="chip" onClick={() => add(c)}>+ {c}</button>)}</div>
          </>
        )}
      </div>

      <div className="card">
        <h3>Daftar teman ({draft.friends.length})</h3>
        <p className="sub">Matikan toggle untuk skip sementara. Klik "Atur" untuk pesan khusus per teman.</p>
        <div className="list">
          {draft.friends.map((f, i) => (
            <div key={f.id}>
              <div className="item">
                <Switch checked={f.enabled} onChange={(v) => upd(f.id, { enabled: v })} />
                <div style={{ flex: 1, minWidth: 140 }}>
                  <div className="name">{f.name}</div>
                  <div className="meta">
                    🔥 {data.streaks[f.id]?.count || 0} hari{f.messages.length ? ` · ${f.messages.length} pesan khusus` : ''}{f.note ? ` · ${f.note}` : ''}
                  </div>
                </div>
                <button className="btn sm" onClick={() => move(i, -1)} aria-label="Naik">↑</button>
                <button className="btn sm" onClick={() => move(i, 1)} aria-label="Turun">↓</button>
                <button className="btn sm" onClick={() => setOpen(open === f.id ? null : f.id)}>Atur</button>
                <button className="btn sm danger" onClick={() => confirm(`Hapus ${f.name}?`) && setDraft((d) => ({ ...d, friends: d.friends.filter((x) => x.id !== f.id) }))}>Hapus</button>
              </div>
              {open === f.id && (
                <div className="card" style={{ marginTop: 6 }}>
                  <div className="grid g2">
                    <Field label="Nama di chat"><input type="text" value={f.name} onChange={(e) => upd(f.id, { name: e.target.value })} /></Field>
                    <Field label="Catatan"><input type="text" value={f.note} onChange={(e) => upd(f.id, { note: e.target.value })} placeholder="misal: temen kampus" /></Field>
                  </div>
                  <Field label="Pesan khusus (1 baris = 1 pesan)" hint="Kosongkan untuk pakai pesan umum. Variabel: {name} {streak} {date} {time}">
                    <textarea value={f.messages.join('\n')} onChange={(e) => upd(f.id, { messages: e.target.value.split('\n') })} />
                  </Field>
                </div>
              )}
            </div>
          ))}
          {!draft.friends.length && <p className="muted">Belum ada teman.</p>}
        </div>
      </div>
    </div>
  );
}

/* ---------------- PESAN ---------------- */
function Messages({ draft, set }) {
  const sample = (m) =>
    m.replace(/\{name\}/g, 'Budi').replace(/\{streak\}/g, '42').replace(/\{date\}/g, '2026-12-05').replace(/\{time\}/g, '09:12');
  const msgs = draft.messages;
  return (
    <div className="grid g2">
      <div className="card">
        <h3>Pesan umum</h3>
        <p className="sub">1 baris = 1 pesan. Dipakai untuk semua teman yang tidak punya pesan khusus.</p>
        <textarea style={{ minHeight: 220 }} value={msgs.join('\n')} onChange={(e) => set('messages', e.target.value.split('\n'))} />
        <p className="hint muted">Variabel: <code>{'{name}'}</code> nama teman, <code>{'{streak}'}</code> hari ke-, <code>{'{date}'}</code>, <code>{'{time}'}</code></p>
      </div>
      <div className="card">
        <h3>Cara memilih pesan</h3>
        <Field>
          <select value={draft.messageMode} onChange={(e) => set('messageMode', e.target.value)}>
            <option value="random">Acak setiap hari</option>
            <option value="sequential">Berurutan (hari ke-1 pesan 1, dst)</option>
          </select>
        </Field>
        <h3 style={{ marginTop: 8 }}>Pratinjau</h3>
        <div className="list">
          {msgs.filter((m) => m.trim()).map((m, i) => (
            <div className="item" key={i} style={{ padding: 8 }}>
              <span className="muted mono">{i + 1}.</span> {sample(m)}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ---------------- JADWAL ---------------- */
function Schedule({ draft, set, data }) {
  const toggleDay = (d) =>
    set('activeDays', draft.activeDays.includes(d) ? draft.activeDays.filter((x) => x !== d) : [...draft.activeDays, d].sort());
  return (
    <div className="grid g2">
      <div className="card">
        <h3>Status bot</h3>
        <div className="row" style={{ marginBottom: 16 }}>
          <Switch checked={!draft.paused} onChange={(v) => set('paused', !v)} />
          <span>{draft.paused ? 'Di-pause (cron tidak mengirim)' : 'Aktif'}</span>
        </div>

        <Field label="Mode jadwal">
          <select value={draft.scheduleMode} onChange={(e) => set('scheduleMode', e.target.value)}>
            <option value="daily">Harian — kirim setiap kali cron Vercel jalan</option>
            <option value="hourly">Ikut jam di bawah — butuh cron per jam</option>
          </select>
        </Field>
        {draft.scheduleMode === 'daily' ? (
          <div className="alert">
            Jam kirim ditentukan oleh <code>vercel.json</code> (default <code>0 2 * * *</code> = 09:00 WIB). Vercel Hobby
            hanya mengizinkan cron 1x sehari.
          </div>
        ) : (
          <div className="alert">
            Pasang cron eksternal (misal <a href="https://cron-job.org" target="_blank">cron-job.org</a>) tiap 15–60 menit ke:
            <br />
            <code style={{ wordBreak: 'break-all' }}>{typeof window !== 'undefined' ? window.location.origin : ''}/api/cron?key=CRON_SECRET</code>
            <br />Bot kirim begitu lewat jam target, dan otomatis mencoba lagi untuk yang gagal.
          </div>
        )}
      </div>

      <div className="card">
        <h3>Waktu</h3>
        <div className="grid g2">
          <Field label="Jam kirim" hint={draft.scheduleMode === 'daily' ? 'Dipakai di mode per jam' : `Target hari ini: ${data.schedule.targetTime}`}>
            <input type="time" value={draft.sendTime} onChange={(e) => set('sendTime', e.target.value)} />
          </Field>
          <Field label="Acak + menit" hint="Jam digeser acak 0–N menit tiap hari">
            <input type="number" min="0" max="180" value={draft.jitterMinutes} onChange={(e) => set('jitterMinutes', e.target.value)} />
          </Field>
        </div>
        <Field label="Zona waktu">
          <select value={draft.timezone} onChange={(e) => set('timezone', e.target.value)}>
            {[...new Set([draft.timezone, ...TIMEZONES])].map((t) => <option key={t}>{t}</option>)}
          </select>
        </Field>
        <Field label="Hari aktif">
          <div className="days">
            {DAY_NAMES.map((n, i) => (
              <button key={i} className={draft.activeDays.includes(i) ? 'on' : ''} onClick={() => toggleDay(i)}>{n}</button>
            ))}
          </div>
        </Field>
        <Field label="Maks. percobaan per teman per hari" hint="Berlaku untuk cron. Kirim manual selalu jalan.">
          <input type="number" min="1" max="24" value={draft.maxDailyAttempts} onChange={(e) => set('maxDailyAttempts', e.target.value)} />
        </Field>
      </div>
    </div>
  );
}

/* ---------------- AKUN ---------------- */
function Account({ data, draft, notify, load, busy, setBusy }) {
  const [raw, setRaw] = useState('');
  const [test, setTest] = useState(null);
  const c = data.cookies;
  const m = data.meta;

  async function saveCookies(value) {
    try {
      const j = await api('/api/settings', { method: 'PUT', body: { cookies: value } });
      notify(value ? `Sesi dipulihkan (${j.cookies.count} cookie)` : 'Sesi dihapus');
      setRaw('');
      load();
    } catch (e) {
      notify(e.message, 'err');
    }
  }

  function restoreFile(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    file.text().then((t) => saveCookies(t.trim())).catch(() => notify('File tidak bisa dibaca', 'err'));
  }

  async function runTest() {
    setBusy('test');
    setTest(null);
    try {
      const j = await api('/api/session-test', { method: 'POST' });
      setTest(j);
      notify(j.ok ? 'Login valid ✅' : j.error || 'Sesi tidak valid ❌', j.ok ? 'ok' : 'err');
    } catch (e) {
      setTest({ ok: false, error: e.message });
      notify(e.message, 'err');
    }
    setBusy('');
    load();
  }

  const stateLabel = { ok: 'valid', loggedout: 'habis / belum login', verify: 'minta verifikasi', captcha: 'minta captcha' };

  return (
    <div className="grid g2">
      <RemotePanel settings={draft} notify={notify} load={load} />

      <div className="card">
        <h3>Status sesi</h3>
        <p className="sub">
          {c.set ? <span className="pill ok">{c.count} cookie tersimpan</span> : <span className="pill warn">Belum login</span>}{' '}
          {c.set && !c.hasSession && <span className="pill err">sessionid tidak ada</span>}{' '}
          {m.sessionState && <span className={`pill ${m.sessionState === 'ok' ? 'ok' : 'err'}`}>{stateLabel[m.sessionState] || m.sessionState}</span>}
        </p>
        <p className="hint muted" style={{ marginTop: 0 }}>
          Login terakhir: {fmtTime(m.loginAt)} · Dicek terakhir: {fmtTime(m.sessionCheckedAt)}
        </p>
        <div className="row">
          <button className="btn" disabled={!c.set || !!busy} onClick={runTest}>{busy === 'test' ? 'Mengetes… (±30 dtk)' : 'Tes sesi'}</button>
        </div>
        <p className="hint muted">
          Sesi diperbarui otomatis tiap bot jalan (TikTok merotasi cookie), jadi bisa awet berminggu-minggu.
        </p>
        {test && (
          <div style={{ marginTop: 10 }}>
            {test.ok ? <span className="pill ok">Login valid</span> : <span className="pill err">{test.error || 'Tidak login'}</span>}
            {test.conversations?.length > 0 && (
              <>
                <p className="muted" style={{ margin: '10px 0 6px' }}>Chat yang terdeteksi:</p>
                <div className="chips">{test.conversations.map((n) => <span className="chip" key={n}>{n}</span>)}</div>
              </>
            )}
            {test.shotId && <img className="shot" src={`/api/shot/${test.shotId}`} alt="Tampilan TikTok saat tes" />}
          </div>
        )}
      </div>

      <div className="card">
        <h3>Backup & restore sesi</h3>
        <p className="sub">Seperti backup di bot Telegram: simpan file JSON, pulihkan kapan saja tanpa login ulang.</p>
        <div className="row">
          <a className={`btn ${c.set ? '' : 'disabled'}`} href="/api/session" download>⬇ Unduh backup</a>
          <label className="btn">⬆ Restore dari file<input type="file" accept="application/json,.json,.txt" hidden onChange={restoreFile} /></label>
          {c.set && <button className="btn danger" onClick={() => confirm('Hapus sesi tersimpan?') && saveCookies('')}>Hapus sesi</button>}
        </div>
        <details style={{ marginTop: 12 }}>
          <summary className="muted" style={{ cursor: 'pointer' }}>Tempel cookie manual (opsional)</summary>
          <Field label="Cookie" hint="JSON dari Cookie-Editor, atau string 'sessionid=...; tt_csrf_token=...'">
            <textarea value={raw} onChange={(e) => setRaw(e.target.value)} placeholder='[{"name":"sessionid","value":"...","domain":".tiktok.com"}, ...]' />
          </Field>
          <button className="btn primary" disabled={!raw.trim()} onClick={() => saveCookies(raw)}>Simpan cookie</button>
        </details>
        <p className="hint muted">⚠️ File backup = akses penuh ke akunmu. Simpan rapi, jangan dibagikan.</p>
      </div>
    </div>
  );
}

/* ---------------- NOTIFIKASI ---------------- */
function Notify({ draft, set, notify }) {
  const n = draft.notify;
  async function test() {
    try {
      const j = await api('/api/notify-test', { method: 'POST', body: { notify: n } });
      const bad = j.results.filter((r) => !r.ok);
      notify(bad.length ? bad.map((b) => b.error).join('; ') : 'Notifikasi terkirim ✅', bad.length ? 'err' : 'ok');
    } catch (e) {
      notify(e.message, 'err');
    }
  }
  return (
    <div className="grid g2">
      <div className="card">
        <h3>Telegram</h3>
        <p className="sub">Bikin bot di @BotFather, lalu ambil chat ID dari @userinfobot.</p>
        <Field label="Bot token"><input type="password" value={n.telegramBotToken} onChange={(e) => set('notify.telegramBotToken', e.target.value)} placeholder="123456:ABC-..." /></Field>
        <Field label="Chat ID"><input type="text" value={n.telegramChatId} onChange={(e) => set('notify.telegramChatId', e.target.value)} /></Field>
        <h3 style={{ marginTop: 18 }}>Discord</h3>
        <Field label="Webhook URL"><input type="password" value={n.discordWebhook} onChange={(e) => set('notify.discordWebhook', e.target.value)} placeholder="https://discord.com/api/webhooks/..." /></Field>
        <button className="btn" onClick={test}>Kirim tes</button>
      </div>
      <div className="card">
        <h3>Kapan kirim notifikasi</h3>
        {[
          ['onSuccess', 'Streak berhasil terkirim'],
          ['onError', 'Ada yang gagal'],
          ['onSessionExpired', 'Sesi / cookie TikTok habis'],
        ].map(([k, l]) => (
          <div className="row" key={k} style={{ marginBottom: 12 }}>
            <Switch checked={n[k]} onChange={(v) => set(`notify.${k}`, v)} />
            <span>{l}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ---------------- LOG ---------------- */
function Logs({ notify }) {
  const [logs, setLogs] = useState([]);
  const [filter, setFilter] = useState('all');
  const load = () => api('/api/logs?limit=300').then((j) => setLogs(j.logs)).catch((e) => notify(e.message, 'err'));
  useEffect(() => { load(); }, []);
  const shown = logs.filter((l) => filter === 'all' || l.level === filter);
  return (
    <div className="card">
      <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
        <h3>Log aktivitas</h3>
        <div className="row">
          <select value={filter} onChange={(e) => setFilter(e.target.value)} style={{ width: 'auto' }}>
            <option value="all">Semua</option>
            <option value="success">Sukses</option>
            <option value="error">Error</option>
            <option value="warn">Peringatan</option>
            <option value="info">Info</option>
          </select>
          <button className="btn sm" onClick={load}>Refresh</button>
          <button className="btn sm danger" onClick={async () => { if (confirm('Hapus semua log?')) { await api('/api/logs', { method: 'DELETE' }); load(); } }}>Hapus</button>
        </div>
      </div>
      <div className="log">
        {shown.map((l, i) => (
          <div className="line" key={i}>
            <span className="muted">{fmtTime(l.at)}</span>
            <span className={`lv-${l.level}`}>{l.level}</span>
            <span>
              {l.friend && <b>{l.friend}: </b>}
              {l.msg}
              {l.shotId && <> · <a href={`/api/shot/${l.shotId}`} target="_blank">screenshot</a></>}
            </span>
          </div>
        ))}
        {!shown.length && <p className="muted">Belum ada log.</p>}
      </div>
    </div>
  );
}

/* ---------------- LANJUTAN ---------------- */
function Advanced({ draft, set, setDraft, notify }) {
  function exportJson() {
    const blob = new Blob([JSON.stringify(draft, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'streak-keeper-settings.json';
    a.click();
  }
  function importJson(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    file.text().then((t) => {
      try {
        setDraft({ ...draft, ...JSON.parse(t) });
        notify('Pengaturan dimuat. Klik Simpan untuk menerapkan.');
      } catch {
        notify('File JSON tidak valid', 'err');
      }
    });
  }
  return (
    <div className="grid g2">
      <div className="card">
        <h3>Perilaku manusia</h3>
        <p className="sub">Biar gak terlalu keliatan bot.</p>
        <div className="grid g2">
          <Field label="Jeda ketik min (ms)"><input type="number" value={draft.typing.minDelay} onChange={(e) => set('typing.minDelay', e.target.value)} /></Field>
          <Field label="Jeda ketik maks (ms)"><input type="number" value={draft.typing.maxDelay} onChange={(e) => set('typing.maxDelay', e.target.value)} /></Field>
          <Field label="Jeda antar teman min (dtk)"><input type="number" value={draft.delayBetween.min} onChange={(e) => set('delayBetween.min', e.target.value)} /></Field>
          <Field label="Jeda antar teman maks (dtk)"><input type="number" value={draft.delayBetween.max} onChange={(e) => set('delayBetween.max', e.target.value)} /></Field>
        </div>
        <Field label="User-Agent browser" hint="Kosongkan untuk default (Chrome Windows)">
          <input type="text" value={draft.userAgent} onChange={(e) => set('userAgent', e.target.value)} />
        </Field>
      </div>

      <div className="card">
        <h3>Eksekusi</h3>
        <div className="grid g2">
          <Field label="Maks. teman per run" hint="Sisanya dilanjut di run berikutnya">
            <input type="number" min="1" max="100" value={draft.maxPerRun} onChange={(e) => set('maxPerRun', e.target.value)} />
          </Field>
          <Field label="Retry per teman"><input type="number" min="0" max="5" value={draft.retries} onChange={(e) => set('retries', e.target.value)} /></Field>
        </div>
        <Field label="Halaman pesan TikTok" hint="Business Suite biasanya paling stabil. Bot otomatis mencoba halaman Pesan biasa kalau gagal.">
          <select
            value={draft.messagesUrl.includes('business-suite') ? 'business' : 'plain'}
            onChange={(e) =>
              set('messagesUrl', e.target.value === 'business'
                ? 'https://www.tiktok.com/business-suite/messages?lang=id-ID&from=homepage'
                : 'https://www.tiktok.com/messages?lang=id-ID')
            }
          >
            <option value="business">TikTok Business Suite (disarankan)</option>
            <option value="plain">Pesan biasa (tiktok.com/messages)</option>
          </select>
        </Field>
        <Field label="Jeda retry teman yang gagal (menit)" hint="Untuk cron yang sering. Teman gagal baru dicoba lagi setelah jeda ini.">
          <input type="number" min="0" max="180" value={draft.retryGapMinutes} onChange={(e) => set('retryGapMinutes', e.target.value)} />
        </Field>
        <Field label="Pencocokan nama chat">
          <select value={draft.matchMode} onChange={(e) => set('matchMode', e.target.value)}>
            <option value="exact">Persis sama</option>
            <option value="contains">Mengandung kata (lebih longgar)</option>
          </select>
        </Field>
        <div className="row" style={{ marginBottom: 14 }}>
          <Switch checked={draft.screenshotOnError} onChange={(v) => set('screenshotOnError', v)} />
          <span>Simpan screenshot saat gagal (7 hari)</span>
        </div>
        <Field label="Jumlah log disimpan"><input type="number" min="50" max="5000" value={draft.logRetention} onChange={(e) => set('logRetention', e.target.value)} /></Field>
      </div>

      <div className="card">
        <h3>Backup pengaturan</h3>
        <p className="sub">Cookie tidak ikut di-export.</p>
        <div className="row">
          <button className="btn" onClick={exportJson}>Export JSON</button>
          <label className="btn">Import JSON<input type="file" accept="application/json" hidden onChange={importJson} /></label>
        </div>
      </div>
    </div>
  );
}
