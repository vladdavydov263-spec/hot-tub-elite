// Posts a lead to the sales Telegram group. Used by /api/lead and /api/notify.
// Environment: TELEGRAM_BOT_TOKEN (required, secret, from @BotFather), TELEGRAM_CHAT_ID (optional).
// Files starting with "_" are not routes on Vercel.

// Bot: @loghottube_bot. A chat id is inert without the token, so it is not a secret.
const DEFAULT_CHAT_ID = '-1003956851336';

export function escapeHtml(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// Expects already cleaned and length-capped fields. Returns true once Telegram accepted the message.
export async function sendTelegram(lead, tries = 1) {
  const lines = [
    '\u{1F6C1} <b>Nowe zapytanie — Hot Tub Elite</b>',
    '',
    `<b>Imię:</b> ${escapeHtml(lead.name)}`,
    `<b>Telefon:</b> ${escapeHtml(lead.phone)}`,
  ];
  if (lead.email) lines.push(`<b>E-mail:</b> ${escapeHtml(lead.email)}`);
  if (lead.model) lines.push(`<b>Model:</b> ${escapeHtml(lead.model)}`);
  if (lead.message) lines.push('', `<b>Wiadomość:</b> ${escapeHtml(lead.message)}`);
  if (lead.channel) lines.push('', `<b>Джерело:</b> ${escapeHtml(lead.channel)}`);
  if (lead.tags) lines.push(`<b>Мітки:</b> ${escapeHtml(lead.tags)}`);
  if (lead.landing) lines.push(`<b>Перша сторінка:</b> ${escapeHtml(lead.landing)}`);
  lines.push('', `<i>${escapeHtml(lead.page || 'strona główna')}</i>`);
  lines.push(`<i>${new Date().toLocaleString('pl-PL', { timeZone: 'Europe/Warsaw' })}</i>`);
  return postTelegram(lines.join('\n'), tries);
}

// Sends ready HTML text to the group.
export async function postTelegram(text, tries = 1) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) {
    console.error('TELEGRAM_BOT_TOKEN is not set');
    return false;
  }

  for (let i = 0; i < tries; i++) {
    if (i) await new Promise((resolve) => setTimeout(resolve, 500));
    try {
      const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: process.env.TELEGRAM_CHAT_ID || DEFAULT_CHAT_ID,
          text,
          parse_mode: 'HTML',
          disable_web_page_preview: true,
        }),
        signal: AbortSignal.timeout(4000),
      });
      if (res.ok) return true;
      // Never log the token: the URL contains it, so log only the status and body.
      console.error('telegram sendMessage failed', res.status, await res.text());
    } catch (err) {
      console.error('telegram sendMessage failed', err && err.name);
    }
  }
  return false;
}
