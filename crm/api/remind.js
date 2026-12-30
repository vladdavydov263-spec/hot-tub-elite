// Telegram reminders for the sales group, started by the crons in vercel.json: 8:00 and 14:00 Prague time.
// Cron runs in UTC, so each slot has a summer and a winter entry and the Prague hour decides which one sends.
// Each slot goes out once a day (remembered in Blob), so a stray call can't repeat a message.
//   GET ?preview=morning|day with the CRM password: returns the text, sends nothing.
import { readAllLeads, isAuthorized, readBlob, writeBlob } from './_lib.js';
import { postTelegram } from './_telegram.js';
import { buildDigest } from './_digest.js';

const SLOTS = { 8: 'morning', 14: 'day' };
const MARK = 'remind/last.json';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') return res.status(405).json({ ok: false });
  const now = new Date(), preview = req.query && req.query.preview;
  if (preview) {
    if (!isAuthorized(req)) return res.status(401).json({ ok: false, error: 'unauthorized' });
    return res.status(200).json({ ok: true, text: buildDigest(await readAllLeads(), now, preview === 'day' ? 'day' : 'morning') });
  }
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.authorization !== 'Bearer ' + secret) return res.status(401).json({ ok: false });
  const part = SLOTS[Number(now.toLocaleString('en-GB', { timeZone: 'Europe/Prague', hour: '2-digit', hour12: false }))];
  if (!part) return res.status(200).json({ ok: true, skipped: 'hour' });

  const today = now.toLocaleDateString('sv-SE', { timeZone: 'Europe/Prague' });
  const mark = (await readBlob(MARK).catch(() => null)) || {};
  if (mark[part] === today) return res.status(200).json({ ok: true, skipped: 'done' });
  await writeBlob(MARK, { ...mark, [part]: today }); // before sending: a missed reminder is better than a repeated one
  const text = buildDigest(await readAllLeads(), now, part);
  const sent = text ? await postTelegram(text, 3) : false;
  if (text && !sent) console.error('reminder not sent', part);
  return res.status(200).json({ ok: true, sent });
}
