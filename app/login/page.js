'use client';
import { useState } from 'react';

export default function Login() {
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setErr('');
    const r = await fetch('/api/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ password: pw }),
    });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (r.ok) window.location.href = '/';
    else setErr(j.error || 'Gagal login');
  }

  return (
    <div className="login">
      <form className="card" onSubmit={submit}>
        <div className="brand" style={{ marginBottom: 18 }}>
          <div className="logo">🔥</div>
          <div>
            Streak Keeper<small>Masuk ke dashboard</small>
          </div>
        </div>
        <div className="field">
          <label htmlFor="pw">Password</label>
          <input id="pw" type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus />
        </div>
        {err && <p style={{ color: 'var(--err)', marginTop: 0 }}>{err}</p>}
        <button className="btn primary" style={{ width: '100%', justifyContent: 'center' }} disabled={busy || !pw}>
          {busy ? 'Masuk…' : 'Masuk'}
        </button>
      </form>
    </div>
  );
}
