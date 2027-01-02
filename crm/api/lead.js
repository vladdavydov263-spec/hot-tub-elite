// Public endpoint: the landing page POSTs a lead here.
// A repeat from the same phone number is added to the existing lead instead of creating a duplicate.
import { sendLeadEvent } from './_capi.js';
import { saveLead, readAllLeads, clean, phoneKey, parseBody, blankLead, channelOf, tagsOf } from './_lib.js';
import { sendTelegram } from './_telegram.js';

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

// The page sends notify: true and leaves the Telegram message to us, so a lead cannot reach the CRM
// and miss the group. Older cached copies of the page omit the flag and call /api/notify themselves.
async function forwardToTelegram(body, saved, incoming, channel, tags) {
  const sent = await sendTelegram({
    ...incoming,
    model: [clean(body.market, 10) || 'CZ', incoming.model].filter(Boolean).join(' · '),
    message: [incoming.city && 'Obec/PSČ: ' + incoming.city, incoming.message].filter(Boolean).join(' | '),
    page: clean(body.page, 300),
    channel,
    tags,
    landing: clean(body.landing, 300).split('?')[0],
  }, 2);
  if (!sent) {
    saved.comments = [...(saved.comments || []), {
      at: new Date().toISOString(), author: 'Сайт',
      text: 'CRM не змогла надіслати заявку в Telegram-чат. Перевірити, чи вона там є.',
    }];
    try { await saveLead(saved); } catch (err) { console.error('saveLead note failed', err && err.message); }
  }
  return sent;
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
  // Where the visit came from (the page sends it since 19.12; older cached pages send nothing).
  const source = {
    referrer: clean(body.referrer, 300),
    landing: clean(body.landing, 300),
    fbclid: clean(body.fbclid, 300),
    gclid: clean(body.gclid, 300),
    gbraid: clean(body.gbraid, 300),
    wbraid: clean(body.wbraid, 300),
  };
  const channel = channelOf({ ...source, utm });
  const tags = tagsOf({ ...source, utm });
  const notify = body.notify === true && !trapped;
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
        at: now, author: 'Сайт', text: 'Повторна заявка з сайту' + (parts ? ': ' + parts : '') + '. Джерело: ' + channel
          + (tags ? ' · мітки: ' + tags : '')
          + (source.landing ? ' · перша сторінка ' + source.landing.split('?')[0] : ''),
      }];
      if (!existing.email && incoming.email) existing.email = incoming.email;
      existing.repeats = (existing.repeats || 0) + 1;
      existing.updatedAt = now;
      await saveLead(existing);
      const [telegram, capi] = await Promise.all([
        notify ? forwardToTelegram(body, existing, incoming, 'повторна заявка · ' + channel, tags) : false,
        trapped ? 'skipped_trap' : sendLeadEvent(req, body, { ...existing, ...incoming }),
      ]);
      return res.status(200).json({ ok: true, repeat: true, telegram, capi });
    }

    const lead = {
      ...blankLead(now),
      ...incoming,
      market: clean(body.market, 10) || 'CZ',
      page: clean(body.page, 300),
      utm,
      ...source,
      channel,
    };
    if (trapped) lead.comments = [...(lead.comments || []), { at: now, author: 'Сайт', text: TRAP_NOTE }];
    await saveLead(lead);
    const [telegram, capi] = await Promise.all([
      notify ? forwardToTelegram(body, lead, incoming, channel, tags) : false,
      trapped ? 'skipped_trap' : sendLeadEvent(req, body, lead),
    ]);
    return res.status(200).json({ ok: true, telegram, capi });
  } catch (err) {
    console.error('saveLead failed', err && err.message);
    return res.status(500).json({ ok: false, error: 'storage_failed' });
  }
}
