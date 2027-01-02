// Shared helpers for the CRM functions. Files starting with "_" are not routes on Vercel.
import { put, get, list, del } from '@vercel/blob';
import { timingSafeEqual } from 'node:crypto';

export const STATUSES = ['new', 'contacted', 'thinking', 'agreed', 'sold', 'lost', 'junk'];

const PREFIX = 'leads/';
const INDEX = 'index/leads.json';
const pathOf = (id) => PREFIX + id + '.json';
const sortLeads = (leads) => leads.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

async function getJson(path) {
  const res = await get(path, { access: 'private', useCache: false });
  if (!res || res.statusCode !== 200) return null;
  return JSON.parse(await new Response(res.stream).text());
}

async function putJson(path, data) {
  await put(path, JSON.stringify(data), {
    access: 'private', addRandomSuffix: false, allowOverwrite: true, contentType: 'application/json',
  });
}

export const readBlob = getJson, writeBlob = putJson;

// Every lead is kept twice: its own file leads/<id>.json (the source of truth) and one combined
// index/leads.json that the CRM reads. Reading one index costs one Blob operation instead of one per
// lead; reading file by file every minute used up the free Blob quota on 03.12.2026.

// Rebuild the index from the per-lead files. Costs one list plus one read per lead: only when the
// index is missing or someone presses reload with ?rebuild=1.
export async function rebuildIndex() {
  const blobs = [];
  let cursor;
  do {
    const page = await list({ prefix: PREFIX, cursor, limit: 1000 });
    blobs.push(...page.blobs);
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  const leads = (await Promise.all(blobs.map(async (b) => {
    try { return await getJson(b.pathname); } catch { return null; }
  }))).filter(Boolean);
  await putJson(INDEX, sortLeads(leads));
  return leads;
}

export async function readAllLeads() {
  let leads = null;
  try { leads = await getJson(INDEX); } catch { leads = null; }
  if (!Array.isArray(leads)) leads = await rebuildIndex();
  return sortLeads(leads);
}

export async function readLead(id) {
  return (await readAllLeads()).find((l) => l.id === id) || null;
}

async function updateIndex(change) {
  const leads = await readAllLeads();
  await putJson(INDEX, sortLeads(change(leads)));
}

// Copy of every lead in a Google Sheet (Apps Script web app from crm/google-sheet.gs), in case Blob
// is down again. Runs alongside the Blob write so the copy lands even when Blob fails.
export async function mirrorToSheet(leads) {
  const url = process.env.SHEETS_WEBHOOK_URL;
  if (!url) return 'off';
  try {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify({ leads }),
      redirect: 'follow',
      signal: AbortSignal.timeout(8000),
    });
    return r.ok ? 'ok' : 'http_' + r.status;
  } catch (err) {
    console.error('sheet mirror failed', err && err.message);
    return 'error';
  }
}

export async function saveLead(lead) {
  const [blob] = await Promise.allSettled([putJson(pathOf(lead.id), lead), mirrorToSheet([lead])]);
  if (blob.status === 'rejected') throw blob.reason;
  await updateIndex((leads) => [lead, ...leads.filter((l) => l.id !== lead.id)]);
}

export async function deleteLead(id) {
  const res = await get(pathOf(id), { access: 'private', useCache: false });
  if (!res || res.statusCode !== 200) return false;
  await del(res.blob.url);
  await updateIndex((leads) => leads.filter((l) => l.id !== id));
  return true;
}

// Strip control characters and cap length.
export function clean(value, limit) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, limit);
}

// Like clean, but keeps line breaks (for comments).
export function cleanText(value, limit) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim().slice(0, limit);
}

// One readable channel per lead, from ad parameters first, then the referrer the page saw.
// Search engines send only their origin (https://www.google.com/), so the search words are never known.
export function channelOf({ referrer = '', utm = {}, fbclid = '', gclid = '', gbraid = '', wbraid = '' }) {
  const src = String(utm.utm_source || '').toLowerCase();
  if (fbclid || /^(cz|sk|pl)_|facebook|instagram|^fb$|^ig$|meta/.test(src)) return 'Meta реклама';
  if (gclid || gbraid || wbraid) return 'Google Ads';
  if (src) return 'UTM: ' + utm.utm_source;
  if (!referrer) return 'Прямий захід / невідомо';
  if (referrer.startsWith('android-app://com.google.android.googlequicksearchbox')) return 'Google пошук';
  let host = '';
  try { host = new URL(referrer).hostname.toLowerCase().replace(/^www\./, ''); } catch { return 'Інше: ' + referrer.slice(0, 60); }
  if (/^email\.seznam\.cz$/.test(host)) return 'Пошта (Seznam)';
  if (/(^|\.)seznam\.cz$/.test(host)) return 'Seznam пошук';
  if (/(^|\.)google\.[a-z.]+$/.test(host)) return host.startsWith('mail.') ? 'Пошта (Gmail)' : 'Google пошук';
  if (/(^|\.)(bing\.com|duckduckgo\.com|yahoo\.com|ecosia\.org|yandex\.[a-z]+)$/.test(host)) return 'Інший пошук (' + host + ')';
  if (/(^|\.)(facebook\.com|fb\.com|instagram\.com|messenger\.com)$/.test(host)) return 'Facebook / Instagram без реклами';
  if (/(^|\.)(chatgpt\.com|openai\.com|perplexity\.ai|gemini\.google\.com|claude\.ai|copilot\.microsoft\.com)$/.test(host)) return 'ШІ-чат (' + host + ')';
  if (/^(mail|webmail|outlook)\.|(^|\.)outlook\.(live\.)?com$/.test(host)) return 'Пошта (' + host + ')';
  if (/(^|\.)hottubelite\./.test(host)) return 'Сайт ' + host;
  if (/(^|\.)firmy\.cz$/.test(host)) return 'Firmy.cz';
  return 'Інше: ' + host;
}

// Ad tags in one line: campaign / ad set / ad / placement (our ads put them into utm_source, _medium, _campaign, _content).
// A Facebook click id without UTM is said out loud: an ordinary post or profile link gives the same picture.
export function tagsOf({ utm = {}, fbclid = '' }) {
  const tags = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'].map((k) => utm[k]).filter(Boolean);
  if (tags.length) return tags.join(' / ');
  return fbclid ? 'немає, видно лише перехід із Facebook або Instagram' : '';
}

// "2027-03" or empty.
export const cleanMonth = (value) => (/^20\d{2}-(0[1-9]|1[0-2])$/.test(value) ? value : '');

// Last 9 digits: Czech numbers are 9 digits, with or without +420.
export function phoneKey(phone) {
  return String(phone || '').replace(/\D/g, '').slice(-9);
}

export function isAuthorized(req) {
  const expected = process.env.CRM_PASSWORD || '';
  const given = String(req.headers['x-crm-key'] || '');
  if (!expected || given.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}

export function newId() {
  // Sortable by time, random tail so ids cannot be guessed from each other.
  return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

export function parseBody(req) {
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = null; } }
  return body && typeof body === 'object' ? body : null;
}

export function blankLead(now) {
  return {
    id: newId(),
    createdAt: now,
    updatedAt: now,
    market: 'CZ',
    source: 'landing',
    name: '', phone: '', email: '', model: '', city: '', message: '', page: '',
    utm: {}, fbclid: '',
    status: 'new',
    amount: '',
    nextContact: '', nextAction: '',
    wantMonth: '', // YYYY-MM the client wants the tub; deal.delivery wins once a date is set
    lostReason: '',
    deal: {},
    comments: [],
    history: [{ at: now, status: 'new' }],
  };
}
