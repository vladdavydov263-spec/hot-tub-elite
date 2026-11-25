// Shared helpers for the CRM functions. Files starting with "_" are not routes on Vercel.
import { put, get, list } from '@vercel/blob';
import { timingSafeEqual } from 'node:crypto';

export const STATUSES = ['new', 'contacted', 'thinking', 'agreed', 'sold', 'lost', 'junk'];

const PREFIX = 'leads/';

// Each lead is its own private blob, so updating one lead never races with a new one arriving.
export async function saveLead(lead) {
  await put(PREFIX + lead.id + '.json', JSON.stringify(lead), {
    access: 'private',
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: 'application/json',
  });
}

export async function readLead(id) {
  const res = await get(PREFIX + id + '.json', { access: 'private', useCache: false });
  if (!res || res.statusCode !== 200) return null;
  return JSON.parse(await new Response(res.stream).text());
}

export async function readAllLeads() {
  const blobs = [];
  let cursor;
  do {
    const page = await list({ prefix: PREFIX, cursor, limit: 1000 });
    blobs.push(...page.blobs);
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);

  const leads = await Promise.all(blobs.map(async (b) => {
    const id = b.pathname.slice(PREFIX.length, -'.json'.length);
    try { return await readLead(id); } catch { return null; }
  }));
  return leads.filter(Boolean).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

// Strip control characters and cap length.
export function clean(value, limit) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, limit);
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
