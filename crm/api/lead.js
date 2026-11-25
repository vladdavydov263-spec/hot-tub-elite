// Public endpoint: the landing page POSTs a lead here. Stores it as status "new".
import { saveLead, clean, newId } from './_lib.js';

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

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = null; } }
  if (!body || typeof body !== 'object') return res.status(400).json({ ok: false, error: 'bad_json' });

  // Honeypot: bots fill it, people never see it.
  if (clean(body.company, 100)) return res.status(200).json({ ok: true });

  const name = clean(body.name, 80);
  const phone = clean(body.phone, 32);
  if (!name || !phone) return res.status(422).json({ ok: false, error: 'missing_fields' });

  const utm = {};
  for (const k of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']) {
    const v = clean(body[k], 200);
    if (v) utm[k] = v;
  }

  const now = new Date().toISOString();
  const lead = {
    id: newId(),
    createdAt: now,
    updatedAt: now,
    market: clean(body.market, 10) || 'CZ',
    name,
    phone,
    email: clean(body.email, 120),
    model: clean(body.model, 60),
    city: clean(body.city, 120),
    message: clean(body.message, 800),
    page: clean(body.page, 300),
    utm,
    fbclid: clean(body.fbclid, 300),
    status: 'new',
    note: '',
    amount: '',
    nextContact: '',
    history: [{ at: now, status: 'new' }],
  };

  try {
    await saveLead(lead);
  } catch (err) {
    console.error('saveLead failed', err && err.message);
    return res.status(500).json({ ok: false, error: 'storage_failed' });
  }
  return res.status(200).json({ ok: true });
}
