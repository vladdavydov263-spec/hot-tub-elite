// Sends an e-mail to a lead from the company mailbox and writes it into the lead's comments.
//   GET   is the mailbox connected, and which address it is
//   POST  { id, subject, text, files: [name] }
// The recipient is always the address saved in the lead, so this can't be used to mail anyone else.
// Environment: MAIL_USER (Gmail address), MAIL_APP_PASSWORD (Google app password, secret).
import nodemailer from 'nodemailer';
import { fileURLToPath } from 'node:url';
import { readLead, saveLead, clean, cleanText, isAuthorized, parseBody } from './_lib.js';

const FILES = ['nabidka', 'Hydro-Air-205', 'Hydro-Air-225', 'Hydro-205', 'Hydro-225',
  'SK-ponuka', 'SK-Hydro-Air-205', 'SK-Hydro-Air-225', 'SK-Hydro-205', 'SK-Hydro-225'].map((n) => `HotTubElite-${n}.pdf`);

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!isAuthorized(req)) return res.status(401).json({ ok: false, error: 'unauthorized' });
  const user = (process.env.MAIL_USER || '').trim();
  const pass = (process.env.MAIL_APP_PASSWORD || '').replace(/\s/g, ''); // Google shows it in groups of four
  const configured = Boolean(user && pass);
  if (req.method === 'GET') return res.status(200).json({ ok: true, configured, from: configured ? user : '' });
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'method_not_allowed' });
  if (!configured) return res.status(503).json({ ok: false, error: 'not_configured' });

  const body = parseBody(req);
  if (!body) return res.status(400).json({ ok: false, error: 'bad_json' });
  const id = clean(body.id, 40), subject = clean(body.subject, 200), text = cleanText(body.text, 10000);
  const files = Array.isArray(body.files) ? [...new Set(body.files)] : [];
  if (!subject || !text) return res.status(422).json({ ok: false, error: 'missing_fields' });
  if (files.length > 3 || files.some((f) => !FILES.includes(f))) return res.status(422).json({ ok: false, error: 'bad_file' });
  const lead = await readLead(id);
  if (!lead) return res.status(404).json({ ok: false, error: 'not_found' });
  if (!/^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/.test(lead.email || '')) return res.status(422).json({ ok: false, error: 'bad_email' });

  try {
    const transport = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user, pass }, connectionTimeout: 10000, socketTimeout: 20000 });
    await transport.sendMail({
      from: { name: 'Hot Tub Elite', address: user }, to: lead.email, subject, text,
      attachments: files.map((f) => ({ filename: f, path: fileURLToPath(new URL('../files/' + f, import.meta.url)), contentType: 'application/pdf' })),
    });
  } catch (err) {
    console.error('mail failed', err && err.code, err && err.responseCode);
    return res.status(502).json({ ok: false, error: err && err.code === 'EAUTH' ? 'mail_auth' : 'mail_failed' });
  }

  // The letter is out: a failed note must not look like a failed send, or it would be sent twice.
  try {
    let author = '';
    try { author = clean(decodeURIComponent(String(req.headers['x-crm-user'] || '')), 40); } catch { /* bad encoding */ }
    const now = new Date().toISOString();
    const fresh = (await readLead(id)) || lead;
    fresh.comments = [...(fresh.comments || []), { at: now, author, text: `✉️ Лист на ${fresh.email}: ${subject}${files.length ? `\n📎 ${files.join(', ')}` : ''}\n\n${text}` }];
    fresh.updatedAt = now;
    await saveLead(fresh);
    return res.status(200).json({ ok: true, lead: fresh });
  } catch (err) {
    console.error('mail sent, note failed', err && err.message);
    return res.status(200).json({ ok: true, lead: null });
  }
}
