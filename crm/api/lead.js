// Public endpoint: the landing page POSTs a lead here.
// A repeat from the same phone number is added to the existing lead instead of creating a duplicate.
import { sendLeadEvent } from './_capi.js';
import { saveLead, readAllLeads, clean, phoneKey, parseBody, blankLead } from './_lib.js';

const ORIGINS = [
  'https://hottubelite.pl',
  'https://www.hottubelite.pl',
  'https://vladdavydov263-spec.github.io',
];

function cors(req, res) {
  const origin = req.headers.origin || '';
  res.setHeader('Access-Control-Allow-Origin', ORIGINS.includes(origin) ? origin : ORIGINS[0]);
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Vary', 'Origin');
}

export default async function handler(req, res) {
  cors(req, res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'method_not_allowed' });

  const origin = req.headers.origin || '';
  if (origin && !ORIGINS.includes(origin)) return res.status(403).json({ ok: false, error: 'forbidden_origin' });

  const body = parseBody(req);
  if (!body) return res.status(400).json({ ok: false, error: 'bad_json' });

  // Hidden trap field. Browser autofill can fill it for real people too, so the lead is kept
  // and flagged instead of dropped, and no Meta Lead is sent for it.
  const trapped = Boolean(clean(body.company, 100));
  const TRAP_NOTE = 'Заповнене приховане поле: можливо бот, можливо автозаповнення браузера. Перевірити.';

  const name = clean(body.name, 80);
  const phone = clean(body.phone, 32);
  if (!name || !phone) return res.status(422).json({ ok: false, error: 'missing_fields' });

  const utm = {};
  for (const k of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']) {
    const v = clean(body[k], 200);
    if (v) utm[k] = v;
  }
  const now = new Date().toISOString();
  const incoming = {
    name, phone,
    email: clean(body.email, 120),
    model: clean(body.model, 60),
    city: clean(body.city, 120),
    message: clean(body.message, 800),
  };

  try {
    const key = phoneKey(phone);
    const existing = key.length >= 9 ? (await readAllLeads()).find((l) => phoneKey(l.phone) === key) : null;

    if (existing) {
      const parts = [incoming.model, incoming.city, incoming.message].filter(Boolean).join(' · ');
      existing.comments = [...(existing.comments || []), {
        at: now, author: 'Сайт', text: 'Повторна заявка з сайту' + (parts ? ': ' + parts : ''),
      }];
      if (!existing.email && incoming.email) existing.email = incoming.email;
      existing.repeats = (existing.repeats || 0) + 1;
      existing.updatedAt = now;
      await saveLead(existing);
      const capi = trapped ? 'skipped_trap' : await sendLeadEvent(req, body, { ...existing, ...incoming });
      return res.status(200).json({ ok: true, repeat: true, capi });
    }

    const lead = {
      ...blankLead(now),
      ...incoming,
      market: clean(body.market, 10) || 'CZ',
      page: clean(body.page, 300),
      utm,
      fbclid: clean(body.fbclid, 300),
      gclid: clean(body.gclid, 300),
      gbraid: clean(body.gbraid, 300),
      wbraid: clean(body.wbraid, 300),
    };
    if (trapped) lead.comments = [...(lead.comments || []), { at: now, author: 'Сайт', text: TRAP_NOTE }];
    await saveLead(lead);
    const capi = trapped ? 'skipped_trap' : await sendLeadEvent(req, body, lead);
    return res.status(200).json({ ok: true, capi });
  } catch (err) {
    console.error('saveLead failed', err && err.message);
    return res.status(500).json({ ok: false, error: 'storage_failed' });
  }
}
