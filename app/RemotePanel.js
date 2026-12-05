'use client';
import { useCallback, useEffect, useRef, useState } from 'react';

const STAGES = {
  launch: 'Menyalakan browser',
  login: 'Mengisi login',
  verify: 'Verifikasi identitas',
  captcha: 'Captcha',
  qr: 'Menunggu scan QR',
  assist: 'Layar remote aktif',
  done: 'Selesai',
};

async function call(body) {
  const r = await fetch('/api/remote', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (r.status === 401) {
    window.location.href = '/login';
    throw new Error('Unauthorized');
  }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
}

export default function RemotePanel({ settings, notify, load }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [method, setMethod] = useState(settings.verifyMethod || 'email');
  const [snap, setSnap] = useState({ state: null, frame: null, now: 0 });
  const [starting, setStarting] = useState(false);
  const [tap, setTap] = useState(null);
  const [text, setText] = useState('');
  const [code, setCode] = useState('');
  const activeRef = useRef(false);
  const doneRef = useRef(null);
  const timer = useRef(null);

  const { state, frame, now } = snap;
  const fresh = state && now - state.at < 20000;
  const active = !!state && !state.done && fresh;
  const stale = !!state && !state.done && !fresh;
  activeRef.current = active || starting;

  useEffect(() => {
    try {
      setUsername(localStorage.getItem('tsk-user') || '');
    } catch {}
  }, []);

  const poll = useCallback(async () => {
    try {
      const r = await fetch('/api/remote', { cache: 'no-store' });
      if (r.status === 401) return (window.location.href = '/login');
      const j = await r.json();
      if (!j.error) setSnap(j);
    } catch {}
  }, []);

  useEffect(() => {
    let alive = true;
    const loop = async () => {
      await poll();
      if (alive) timer.current = setTimeout(loop, activeRef.current ? 1100 : 5000);
    };
    loop();
    return () => {
      alive = false;
      clearTimeout(timer.current);
    };
  }, [poll]);

  useEffect(() => {
    if (active) setStarting(false);
  }, [active]);

  // Beri tahu saat sesi selesai (sekali per sesi)
  useEffect(() => {
    if (state?.done && doneRef.current !== state.startedAt) {
      if (doneRef.current !== null) {
        notify(state.ok ? state.info || 'Selesai' : state.error || 'Gagal', state.ok ? 'ok' : 'err');
        load();
      }
      doneRef.current = state.startedAt;
    }
    if (state && !state.done && doneRef.current === null) doneRef.current = 0;
  }, [state, notify, load]);

  async function start(mode) {
    if (mode === 'login') {
      try { localStorage.setItem('tsk-user', username.trim()); } catch {}
    }
    setStarting(true);
    try {
      await call({ action: 'start', mode, username, password, method });
      setPassword('');
      doneRef.current = 0;
      setTimeout(poll, 600);
      setTimeout(() => setStarting(false), 12000); // cadangan kalau status tak kunjung muncul
    } catch (e) {
      notify(e.message, 'err');
      setStarting(false);
    }
  }

  const send = (cmd, quick = true) =>
    call({ action: 'cmd', cmd })
      .then(() => quick && setTimeout(poll, 700))
      .catch((e) => notify(e.message, 'err'));

  function onTap(e) {
    if (!active) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width;
    const y = (e.clientY - r.top) / r.height;
    setTap({ x, y });
    setTimeout(() => setTap(null), 700);
    send({ type: 'click', x, y });
  }

  const typeIt = (enter) => {
    if (!text) return enter ? send({ type: 'key', key: 'Enter' }) : null;
    send({ type: 'type', text }, false).then(() => {
      if (enter) send({ type: 'key', key: 'Enter' });
      else setTimeout(poll, 700);
    });
    setText('');
  };

  const submitCode = () => {
    if (!code.trim()) return;
    send({ type: 'code', code: code.trim() }, false).then(() => {
      notify('Kode dikirim ke bot…');
      setTimeout(poll, 1500);
    });
    setCode('');
  };

  const busy = active || starting;

  return (
    <div className="card" style={{ gridColumn: '1 / -1' }}>
      <h3>Login TikTok & layar remote</h3>
      <p className="sub">
        Login langsung dari dashboard (tanpa cookie manual). Kalau TikTok minta kode verifikasi atau captcha, selesaikan di
        sini. Password <b>tidak disimpan</b>; hanya dipakai selama proses login.
      </p>

      {!busy && (
        <>
          <div className="grid g2">
            <div className="field">
              <label htmlFor="tt-user">Email / username TikTok</label>
              <input id="tt-user" type="text" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="tt-pass">Password</label>
              <input id="tt-pass" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </div>
          </div>
          <div className="field" style={{ maxWidth: 320 }}>
            <label htmlFor="tt-method">Kalau diminta verifikasi, kirim kode lewat</label>
            <select id="tt-method" value={method} onChange={(e) => setMethod(e.target.value)}>
              <option value="email">Email</option>
              <option value="sms">SMS / nomor HP</option>
            </select>
          </div>
          <div className="row">
            <button className="btn primary" disabled={!username.trim() || !password} onClick={() => start('login')}>
              Login (otomatis + kode)
            </button>
            <button className="btn" onClick={() => start('qr')}>Login via QR</button>
            <button className="btn" onClick={() => start('assist')}>Buka layar remote (sesi tersimpan)</button>
          </div>
          <p className="hint muted">
            ⚠️ Jangan klik berkali-kali. Kalau TikTok menampilkan &quot;Maximum number of attempts reached&quot;, berhenti dulu
            beberapa jam sampai sehari, lalu coba satu kali saja.
          </p>
        </>
      )}

      {stale && <div className="alert warn">Sesi remote sebelumnya berhenti mendadak. Kamu bisa mulai lagi.</div>}
      {state?.done && !busy && (
        <div className={`alert ${state.ok ? '' : 'err'}`}>
          {state.ok ? '✅ ' : '❌ '}
          {state.ok ? state.info : state.error}
        </div>
      )}

      {(busy || (state?.done && frame)) && (
        <div className="remote">
          {state && (
            <div className="row" style={{ marginBottom: 8 }}>
              <span className={`pill ${state.done ? (state.ok ? 'ok' : 'err') : state.need ? 'warn' : 'mute'}`}>
                {STAGES[state.stage] || state.stage}
              </span>
              <span className="muted" style={{ flex: 1 }}>{state.info}</span>
              {active && <button className="btn sm danger" onClick={() => call({ action: 'stop' }).then(() => setTimeout(poll, 800))}>Stop</button>}
            </div>
          )}

          {frame ? (
            <div className="remote-frame" onClick={onTap} style={{ cursor: active ? 'crosshair' : 'default' }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`data:image/jpeg;base64,${frame}`} alt="Layar browser di server" draggable={false} />
              {tap && <span className="tap" style={{ left: `${tap.x * 100}%`, top: `${tap.y * 100}%` }} />}
            </div>
          ) : (
            <p className="muted">Menunggu gambar pertama…</p>
          )}

          {active && (
            <>
              {state.need === 'code' && (
                <div className="alert" style={{ marginTop: 10 }}>
                  <b>Masukkan kode verifikasi</b> dari email/SMS:
                  <div className="row" style={{ marginTop: 8 }}>
                    <input
                      style={{ flex: '1 1 160px' }}
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      placeholder="123456"
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && submitCode()}
                    />
                    <button className="btn primary" disabled={!code.trim()} onClick={submitCode}>Kirim kode</button>
                  </div>
                </div>
              )}

              <div className="row" style={{ marginTop: 10 }}>
                <input
                  style={{ flex: '1 1 200px' }}
                  placeholder="Ketik teks ke kolom yang sedang aktif…"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && typeIt(true)}
                />
                <button className="btn sm" onClick={() => typeIt(false)}>Ketik</button>
                <button className="btn sm" onClick={() => typeIt(true)}>Ketik + Enter</button>
              </div>
              <div className="row" style={{ marginTop: 8 }}>
                <button className="btn sm" onClick={() => send({ type: 'key', key: 'Enter' })}>Enter</button>
                <button className="btn sm" onClick={() => send({ type: 'key', key: 'Backspace' })}>⌫</button>
                <button className="btn sm" onClick={() => send({ type: 'clear' })}>Kosongkan kolom</button>
                <button className="btn sm" onClick={() => send({ type: 'key', key: 'Tab' })}>Tab</button>
                <button className="btn sm" onClick={() => send({ type: 'key', key: 'Escape' })}>Esc</button>
                <button className="btn sm" onClick={() => send({ type: 'scroll', dy: -500 })}>↑</button>
                <button className="btn sm" onClick={() => send({ type: 'scroll', dy: 500 })}>↓</button>
              </div>
              {state.mode === 'assist' && (
                <div className="row" style={{ marginTop: 8 }}>
                  <button className="btn sm" onClick={() => send({ type: 'goto', url: 'https://www.tiktok.com/business-suite/messages?lang=id-ID&from=homepage' })}>Buka Business Suite</button>
                  <button className="btn sm" onClick={() => send({ type: 'goto', url: 'https://www.tiktok.com/messages?lang=id-ID' })}>Buka Pesan biasa</button>
                  <button className="btn primary sm" onClick={() => send({ type: 'finish' })}>Selesai & simpan sesi</button>
                </div>
              )}
              <p className="hint muted">Ketuk gambar untuk mengklik. Gambar diperbarui sekitar tiap 1–2 detik. Sesi otomatis berhenti setelah ±4,5 menit.</p>
            </>
          )}
        </div>
      )}
    </div>
  );
}
