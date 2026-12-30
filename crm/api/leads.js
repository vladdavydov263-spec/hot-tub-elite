// Password-protected lead management.
//   GET     list all leads
//   POST    add a lead by hand (phone call, WhatsApp, walk-in)
//   PATCH   update one lead's working fields, or add a comment
//   DELETE  remove a lead (duplicates, tests)
import {
  readAllLeads, rebuildIndex, mirrorToSheet, readLead, saveLead, deleteLead, clean, cleanText, cleanMonth, isAuthorized,
  parseBody, blankLead, phoneKey, STATUSES,
} from './_lib.js';

const DEAL_FIELDS = { size: 20, kit: 30, color: 30, stove: 30, cladding: 60, delivery: 10, paid: 20, basePrice: 12 };
// Configurator extras: { id: quantity }. Ids and prices live in index.html (EXTRAS).
const cleanExtras = (x) => Object.fromEntries(Object.entries(x && typeof x === 'object' ? x : {}).slice(0, 40)
  .map(([id, n]) => [id, Math.min(20, Math.floor(Number(n)) || 0)]).filter(([id, n]) => /^[a-z0-9_]{1,30}$/.test(id) && n > 0));

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!isAuthorized(req)) return res.status(401).json({ ok: false, error: 'unauthorized' });

  // Who is working: the name typed at login, sent URL-encoded (headers are ASCII-only).
  let author = '';
  try { author = clean(decodeURIComponent(String(req.headers['x-crm-user'] || '')), 40); } catch { /* bad encoding */ }
  const now = new Date().toISOString();

  if (req.method === 'GET') {
    // ?rebuild=1 re-reads every lead file into the index (repair only, costs one read per lead).
    const leads = req.query && req.query.rebuild === '1' ? await rebuildIndex() : await readAllLeads();
    // ?sheet=1 copies every lead to the Google Sheet (first fill or repair).
    if (req.query && req.query.sheet === '1') return res.status(200).json({ ok: true, sheet: await mirrorToSheet(leads), count: leads.length });
    return res.status(200).json({ ok: true, leads });
  }

  const body = parseBody(req);
  if (!body) return res.status(400).json({ ok: false, error: 'bad_json' });

  if (req.method === 'POST') {
    const name = clean(body.name, 80);
    const phone = clean(body.phone, 32);
    if (!name || !phone) return res.status(422).json({ ok: false, error: 'missing_fields' });
    const key = phoneKey(phone);
    if (key.length >= 9) {
      const dup = (await readAllLeads()).find((l) => phoneKey(l.phone) === key);
      if (dup) return res.status(409).json({ ok: false, error: 'duplicate', id: dup.id, name: dup.name });
    }
    const lead = {
      ...blankLead(now),
      source: clean(body.source, 30) || 'manual',
      name, phone,
      email: clean(body.email, 120),
      model: clean(body.model, 60),
      city: clean(body.city, 120),
      wantMonth: cleanMonth(body.wantMonth),
    };
    const text = cleanText(body.comment, 4000);
    if (text) lead.comments.push({ at: now, author, text });
    lead.history[0].by = author;
    await saveLead(lead);
    return res.status(200).json({ ok: true, lead });
  }

  const id = clean(body.id, 40);
  if (!id || !/^[a-z0-9-]+$/.test(id)) return res.status(400).json({ ok: false, error: 'bad_id' });

  if (req.method === 'DELETE') {
    const ok = await deleteLead(id);
    return res.status(ok ? 200 : 404).json({ ok });
  }

  if (req.method !== 'PATCH') return res.status(405).json({ ok: false, error: 'method_not_allowed' });

  const lead = await readLead(id);
  if (!lead) return res.status(404).json({ ok: false, error: 'not_found' });
  lead.comments = lead.comments || [];
  lead.deal = lead.deal || {};

  if (body.status !== undefined) {
    if (!STATUSES.includes(body.status)) return res.status(400).json({ ok: false, error: 'bad_status' });
    if (body.status !== lead.status) {
      lead.status = body.status;
      lead.history = [...(lead.history || []), { at: now, status: body.status, by: author }];
    }
  }
  for (const [field, limit] of [['name', 80], ['phone', 32], ['email', 120], ['model', 60], ['city', 120],
    ['amount', 20], ['nextContact', 10], ['nextAction', 200], ['lostReason', 60]]) {
    if (body[field] !== undefined) lead[field] = clean(body[field], limit);
  }
  if (body.wantMonth !== undefined) lead.wantMonth = cleanMonth(body.wantMonth);
  if (body.deal && typeof body.deal === 'object') {
    for (const [k, limit] of Object.entries(DEAL_FIELDS)) {
      if (body.deal[k] !== undefined) lead.deal[k] = clean(body.deal[k], limit);
    }
    if (body.deal.extras !== undefined) lead.deal.extras = cleanExtras(body.deal.extras);
  }
  const text = cleanText(body.comment, 4000);
  if (text) lead.comments.push({ at: now, author, text });

  lead.updatedAt = now;
  await saveLead(lead);
  return res.status(200).json({ ok: true, lead });
}
