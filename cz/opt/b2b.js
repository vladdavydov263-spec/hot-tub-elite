// Form, calculator and pixel for the two B2B pages. Each page sets window.B2B = { segment, crmModel }.
// The lead goes to the same CRM and Telegram group as retail; the "B2B" prefix in the model marks it.
const CONFIG = {
  leadEndpoint: 'https://hte-crm.vercel.app/api/notify',
  crmEndpoint: 'https://hte-crm.vercel.app/api/lead',
  metaPixelId: '443827546798815'
};
const $ = id => document.getElementById(id);
$('year').textContent = new Date().getFullYear();
new IntersectionObserver(([e]) => document.body.classList.toggle('past-hero', !e.isIntersecting)).observe(document.querySelector('.hero .cta-row'));
document.querySelectorAll('.js-wa').forEach(a => a.addEventListener('click', () => { if (window.fbq) window.fbq('track', 'Contact', { content_name: 'whatsapp_b2b' }); }));

/* Payback calculator (accommodation page only) */
if ($('calc')) {
  const nf = new Intl.NumberFormat('cs-CZ');
  const plural = (n, one, few, many) => n === 1 ? one : n >= 2 && n <= 4 ? few : many;
  const draw = () => {
    const price = Number($('c-model').value), fee = Number($('c-fee').value), stays = Number($('c-stays').value);
    const n = Math.ceil(price / fee), months = Math.ceil(n / stays);
    $('c-fee-o').textContent = nf.format(fee) + ' Kč';
    $('c-stays-o').textContent = stays;
    $('c-n').textContent = n + ' ' + plural(n, 'pobyt', 'pobyty', 'pobytů');
    $('c-m').textContent = 'Při tomto tempu asi ' + months + ' ' + plural(months, 'měsíc', 'měsíce', 'měsíců') + '.';
  };
  ['c-model', 'c-fee', 'c-stays'].forEach(id => $(id).addEventListener('input', draw));
  draw();
}

const form = $('leadForm'), btn = $('lf-submit'), msg = $('lf-msg');
function setMsg(text, kind) { msg.textContent = text; msg.className = 'form-msg' + (text ? ' show ' + kind : ''); }

form.addEventListener('submit', async e => {
  e.preventDefault();
  const f = form.elements, v = n => f[n] ? f[n].value.trim() : '';
  form.querySelectorAll('input').forEach(i => i.removeAttribute('aria-invalid'));
  const bad = (n, text) => { f[n].setAttribute('aria-invalid', 'true'); f[n].focus(); setMsg(text, 'err'); };
  if (v('name').length < 2) return bad('name', 'Vyplňte prosím jméno.');
  if (v('company_name').length < 2) return bad('company_name', 'Vyplňte prosím název firmy nebo ubytování.');
  if (v('phone').replace(/\D/g, '').length < 9) return bad('phone', 'Zadejte prosím platné telefonní číslo.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v('email'))) return bad('email', 'Zadejte prosím platný e-mail.');
  if (!$('lf-consent').checked) return setMsg('Potvrďte prosím souhlas se zpracováním údajů.', 'err');

  const details = ['Firma: ' + v('company_name'), 'Typ: ' + v('kind'), 'Počet: ' + v('qty'), v('message')].filter(Boolean).join(' | ');
  const base = { name: v('name'), phone: v('phone'), email: v('email'), company: '', page: location.href };
  btn.disabled = true; const label = btn.textContent; btn.textContent = 'Odesílám…'; setMsg('', '');
  try {
    const qs = new URLSearchParams(location.search);
    const eventId = 'lead-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
    const cookie = n => (document.cookie.match('(?:^|; )' + n + '=([^;]*)') || [])[1] || '';
    const src = window.hteSource ? window.hteSource() : { referrer: '', landing: '', utm: {}, fbclid: '' };
    const crmPayload = { ...base, model: window.B2B.crmModel, city: v('city'), message: details, market: 'CZ',
      fbclid: qs.get('fbclid') || src.fbclid || '', referrer: src.referrer, landing: src.landing,
      event_id: eventId, fbc: cookie('_fbc'), fbp: cookie('_fbp') };
    for (const k of ['gclid', 'gbraid', 'wbraid']) crmPayload[k] = qs.get(k) || '';
    for (const k of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']) crmPayload[k] = qs.get(k) || src.utm[k] || '';
    const post = (url, body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(r => r.json().then(d => (r.ok && d.ok ? d : false), () => false), () => false);
    const crm = await Promise.race([post(CONFIG.crmEndpoint, { ...crmPayload, notify: true }), new Promise(r => setTimeout(r, 10000, false))]);
    let sent = Boolean(crm.telegram);
    const direct = { ...base, model: 'CZ · ' + window.B2B.crmModel, message: [v('city') && 'Obec/PSČ: ' + v('city'), details].filter(Boolean).join(' | ') };
    for (let i = 0; i < 3 && !sent; i++) {
      if (i) await new Promise(r => setTimeout(r, 1200 * i));
      sent = Boolean(await post(CONFIG.leadEndpoint, direct));
    }
    if (!crm && !sent) { setMsg('Odeslání se nepovedlo. Zkuste to prosím znovu, nebo zavolejte na +420 721 439 444.', 'err'); return; }
    if (window.fbq) window.fbq('track', 'Lead', { content_category: 'b2b_' + window.B2B.segment }, { eventID: eventId });
    form.hidden = true; $('done').hidden = false; $('done').focus();
  } catch (err) {
    setMsg('Chybí připojení k internetu. Zkuste to prosím znovu.', 'err');
  } finally { btn.disabled = false; btn.textContent = label; }
});

/* Meta Pixel only after consent. Same storage key as /cz, so visitors are asked once. */
function loadPixel() {
  if (window.fbq) return;
  !function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?
  n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;
  n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;
  t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}
  (window,document,'script','https://connect.facebook.net/en_US/fbevents.js');
  window.fbq('init', CONFIG.metaPixelId);
  window.fbq('track', 'PageView');
}
const KEY = 'hte_cookie_consent', banner = $('cookieBanner');
let saved = null; try { saved = localStorage.getItem(KEY); } catch (e) {}
if (saved === 'accepted') loadPixel(); else if (saved !== 'rejected') banner.classList.add('show');
function choose(c) { try { localStorage.setItem(KEY, c); } catch (e) {} banner.classList.remove('show'); if (c === 'accepted') loadPixel(); }
$('ckAccept').addEventListener('click', () => choose('accepted'));
$('ckReject').addEventListener('click', () => choose('rejected'));
