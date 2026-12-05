/** URL dashboard (untuk dicantumkan di notifikasi). Set NEXT_PUBLIC_APP_URL untuk domain sendiri. */
export function dashboardUrl() {
  const v = process.env.NEXT_PUBLIC_APP_URL || process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL || '';
  if (!v) return '(buka dashboard kamu)';
  return /^https?:\/\//.test(v) ? v : `https://${v}`;
}

export async function notify(settings, kind, text) {
  const n = settings.notify || {};
  if (kind === 'success' && !n.onSuccess) return;
  if (kind === 'error' && !n.onError) return;
  if (kind === 'session' && !n.onSessionExpired) return;
  return sendNotification(n, text);
}

export async function sendNotification(n, text) {
  const jobs = [];
  if (n.telegramBotToken && n.telegramChatId) {
    jobs.push(
      fetch(`https://api.telegram.org/bot${n.telegramBotToken}/sendMessage`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ chat_id: n.telegramChatId, text, disable_web_page_preview: true }),
      }).then(async (r) => {
        if (!r.ok) throw new Error('Telegram: ' + (await r.text()));
        return 'telegram';
      })
    );
  }
  if (n.discordWebhook) {
    jobs.push(
      fetch(n.discordWebhook, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ content: text.slice(0, 1900) }),
      }).then(async (r) => {
        if (!r.ok) throw new Error('Discord: ' + (await r.text()));
        return 'discord';
      })
    );
  }
  const res = await Promise.allSettled(jobs);
  return res.map((r) => (r.status === 'fulfilled' ? { ok: true, via: r.value } : { ok: false, error: r.reason?.message }));
}
