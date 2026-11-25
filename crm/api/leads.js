// Password-protected: GET lists all leads, PATCH updates one lead's working fields.
import { readAllLeads, readLead, saveLead, clean, isAuthorized, STATUSES } from './_lib.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!isAuthorized(req)) return res.status(401).json({ ok: false, error: 'unauthorized' });

  if (req.method === 'GET') {
    const leads = await readAllLeads();
    return res.status(200).json({ ok: true, leads });
  }

  if (req.method === 'PATCH') {
    let body = req.body;
    if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = null; } }
    const id = clean(body && body.id, 40);
    if (!id || !/^[a-z0-9-]+$/.test(id)) return res.status(400).json({ ok: false, error: 'bad_id' });

    const lead = await readLead(id);
    if (!lead) return res.status(404).json({ ok: false, error: 'not_found' });

    const now = new Date().toISOString();
    if (body.status !== undefined) {
      if (!STATUSES.includes(body.status)) return res.status(400).json({ ok: false, error: 'bad_status' });
      if (body.status !== lead.status) {
        lead.status = body.status;
        lead.history = [...(lead.history || []), { at: now, status: body.status }];
      }
    }
    // Notes keep line breaks; every other control character goes.
    if (body.note !== undefined) {
      lead.note = typeof body.note === 'string'
        ? body.note.replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').slice(0, 4000)
        : '';
    }
    if (body.amount !== undefined) lead.amount = clean(body.amount, 20);
    if (body.nextContact !== undefined) lead.nextContact = clean(body.nextContact, 10);
    if (body.model !== undefined) lead.model = clean(body.model, 60);
    if (body.city !== undefined) lead.city = clean(body.city, 120);
    lead.updatedAt = now;

    await saveLead(lead);
    return res.status(200).json({ ok: true, lead });
  }

  return res.status(405).json({ ok: false, error: 'method_not_allowed' });
}
