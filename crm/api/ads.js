// Ad spend for the dashboard.
//   GET  daily rows from the Meta Marketing API when META_TOKEN and META_AD_ACCOUNT are set
//        (cached for 30 minutes), otherwise the spend typed in by hand.
//   PUT  { date: 'YYYY-MM-DD', spend: number|null }  set or clear a hand-typed daily spend.
import { put, get } from '@vercel/blob';
import { isAuthorized, parseBody } from './_lib.js';

const MANUAL = 'ads/manual.json';
const CACHE = 'ads/meta-cache.json';
const CACHE_MS = 30 * 60 * 1000;
const SINCE = '2026-11-20'; // first CZ ads ran on 25.11
const FX = 'ads/fx.json';
const FX_MS = 12 * 60 * 60 * 1000;

async function readJson(path) {
  try {
    const res = await get(path, { access: 'private', useCache: false });
    if (!res || res.statusCode !== 200) return null;
    return JSON.parse(await new Response(res.stream).text());
  } catch { return null; }
}

async function writeJson(path, data) {
  await put(path, JSON.stringify(data), {
    access: 'private', addRandomSuffix: false, allowOverwrite: true, contentType: 'application/json',
  });
}

const pragueDay = (d) => d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Prague' });

async function fetchMeta() {
  const token = process.env.META_TOKEN;
  const account = String(process.env.META_AD_ACCOUNT || '').replace(/^act_/, '');
  const params = new URLSearchParams({
    level: 'ad',
    time_increment: '1',
    time_range: JSON.stringify({ since: SINCE, until: pragueDay(new Date()) }),
    fields: 'date_start,campaign_name,adset_name,ad_name,spend,impressions,inline_link_clicks,actions',
    limit: '500',
    access_token: token,
  });
  let url = `https://graph.facebook.com/v21.0/act_${account}/insights?${params}`;
  const rows = [];
  while (url) {
    const r = await fetch(url);
    const data = await r.json();
    if (!r.ok || data.error) throw new Error((data.error && data.error.message) || 'meta_error');
    for (const x of data.data || []) {
      const lead = (x.actions || []).find((a) => a.action_type === 'offsite_conversion.fb_pixel_lead' || a.action_type === 'lead');
      rows.push({
        date: x.date_start,
        campaign: x.campaign_name || '',
        adset: x.adset_name || '',
        ad: x.ad_name || '',
        spend: Number(x.spend) || 0,
        impressions: Number(x.impressions) || 0,
        clicks: Number(x.inline_link_clicks) || 0,
        metaLeads: lead ? Number(lead.value) || 0 : 0,
      });
    }
    url = data.paging && data.paging.next;
  }
  return rows;
}

// CZK and EUR to USD (ECB rates via frankfurter.dev), cached for 12 hours, last good value on errors.
async function fxRates() {
  const cached = await readJson(FX);
  if (cached && Date.now() - cached.at < FX_MS) return cached;
  try {
    const r = await fetch('https://api.frankfurter.dev/v1/latest?base=USD&symbols=CZK,EUR');
    const d = await r.json();
    if (!r.ok || !d.rates || !d.rates.CZK) throw new Error('fx');
    const fx = { at: Date.now(), date: d.date, usdPerCzk: 1 / d.rates.CZK, usdPerEur: 1 / d.rates.EUR };
    await writeJson(FX, fx);
    return fx;
  } catch { return cached; }
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!isAuthorized(req)) return res.status(401).json({ ok: false, error: 'unauthorized' });

  if (req.method === 'PUT') {
    const body = parseBody(req);
    const date = String(body && body.date || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return res.status(422).json({ ok: false, error: 'bad_date' });
    const manual = (await readJson(MANUAL)) || {};
    const spend = body.spend === null || body.spend === '' ? null : Number(String(body.spend).replace(',', '.'));
    if (spend === null) delete manual[date];
    else if (Number.isFinite(spend) && spend >= 0 && spend < 100000) manual[date] = Math.round(spend * 100) / 100;
    else return res.status(422).json({ ok: false, error: 'bad_spend' });
    await writeJson(MANUAL, manual);
    return res.status(200).json({ ok: true, manual });
  }

  if (req.method !== 'GET') return res.status(405).json({ ok: false, error: 'method' });

  const [manualRaw, fx] = await Promise.all([readJson(MANUAL), fxRates()]);
  const manual = manualRaw || {};
  if (!process.env.META_TOKEN || !process.env.META_AD_ACCOUNT) {
    return res.status(200).json({ ok: true, source: 'manual', manual, rows: [], fx });
  }

  const fresh = req.query && req.query.fresh === '1';
  const cache = await readJson(CACHE);
  if (!fresh && cache && Date.now() - cache.at < CACHE_MS) {
    return res.status(200).json({ ok: true, source: 'meta', manual, rows: cache.rows, fetchedAt: cache.at, fx });
  }
  try {
    const rows = await fetchMeta();
    const at = Date.now();
    await writeJson(CACHE, { at, rows });
    return res.status(200).json({ ok: true, source: 'meta', manual, rows, fetchedAt: at, fx });
  } catch (err) {
    // Meta down or token expired: show the last good data, or fall back to hand-typed spend.
    if (cache) return res.status(200).json({ ok: true, source: 'meta', stale: true, error: err.message, manual, rows: cache.rows, fetchedAt: cache.at, fx });
    return res.status(200).json({ ok: true, source: 'manual', error: err.message, manual, rows: [], fx });
  }
}
