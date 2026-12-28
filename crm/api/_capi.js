// Server-side Meta Conversions API: sends a Lead event for every form submission.
// Runs only when FB_CAPI_TOKEN is set. The form's consent checkbox covers sharing with Meta,
// so this does not depend on the cookie banner. Personal data is SHA-256 hashed before sending.
import { createHash } from 'node:crypto';

const PIXEL_ID = process.env.FB_PIXEL_ID || '443827546798815';
const GRAPH = 'https://graph.facebook.com/v21.0';

const sha = (v) => createHash('sha256').update(v).digest('hex');
const norm = (v) => String(v || '').trim().toLowerCase();

// Meta wants the country code without "+" or leading zeros. Local numbers: 9 digits in Czechia,
// 0 + 9 digits in Slovakia (0903 123 456).
function normPhone(phone, market) {
  let d = String(phone || '').replace(/\D/g, '').replace(/^00/, '');
  if (market === 'SK' && d.length === 10 && d[0] === '0') d = d.slice(1);
  if (d.length === 9) d = (market === 'SK' ? '421' : '420') + d;
  return d;
}

function clientIp(req) {
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return fwd || String(req.headers['x-real-ip'] || '');
}

// fbc must look like fb.1.<ms>.<fbclid>. Prefer the browser cookie, else build it from the URL param.
function buildFbc(body, nowMs) {
  const cookie = String(body.fbc || '').trim();
  if (/^fb\.\d\.\d+\..+/.test(cookie)) return cookie.slice(0, 500);
  const fbclid = String(body.fbclid || '').trim();
  return fbclid ? `fb.1.${nowMs}.${fbclid.slice(0, 400)}` : '';
}

export async function sendLeadEvent(req, body, lead) {
  const token = process.env.FB_CAPI_TOKEN;
  if (!token) return 'skipped_no_token';

  // The consent checkbox on the Polish form covers only answering the inquiry, not sharing with Meta.
  if (String(body.market || '').trim().toUpperCase() === 'PL') return 'skipped_pl_no_consent';

  const nowMs = Date.now();
  const market = String(body.market || '').trim().toUpperCase() === 'SK' ? 'SK' : 'CZ';
  const [first, ...rest] = norm(lead.name).split(/\s+/);
  const user = {
    ph: [sha(normPhone(lead.phone, market))],
    country: [sha(market.toLowerCase())],
    client_ip_address: clientIp(req) || undefined,
    client_user_agent: String(req.headers['user-agent'] || '') || undefined,
  };
  if (lead.email) user.em = [sha(norm(lead.email))];
  if (first) user.fn = [sha(first)];
  if (rest.length) user.ln = [sha(rest.join(' '))];
  // Field holds a town or a postcode: hash letters as the city, five digits as zip.
  const city = norm(lead.city).replace(/[^\p{L}]/gu, '');
  const zip = String(lead.city || '').replace(/\s/g, '');
  if (city) user.ct = [sha(city)];
  else if (/^\d{5}$/.test(zip)) user.zp = [sha(zip)];
  const fbc = buildFbc(body, nowMs);
  if (fbc) user.fbc = fbc;
  const fbp = String(body.fbp || '').trim();
  if (/^fb\.\d\.\d+\.\d+/.test(fbp)) user.fbp = fbp.slice(0, 200);

  const event = {
    event_name: 'Lead',
    event_time: Math.floor(nowMs / 1000),
    // Same id as the browser pixel's Lead, so Meta counts the pair as one lead.
    event_id: String(body.event_id || '').slice(0, 100) || undefined,
    action_source: 'website',
    event_source_url: String(body.page || '').slice(0, 500) || undefined,
    user_data: user,
    custom_data: lead.model ? { content_name: lead.model } : undefined,
  };

  const payload = { data: [event] };
  if (process.env.FB_TEST_EVENT_CODE) payload.test_event_code = process.env.FB_TEST_EVENT_CODE;

  try {
    const r = await fetch(`${GRAPH}/${PIXEL_ID}/events?access_token=${encodeURIComponent(token)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(4000),
    });
    if (r.ok) return 'sent';
    const text = await r.text().catch(() => '');
    console.error('CAPI error', r.status, text.slice(0, 300));
    return 'error_' + r.status;
  } catch (err) {
    console.error('CAPI failed', err && err.message);
    return 'error_network';
  }
}
