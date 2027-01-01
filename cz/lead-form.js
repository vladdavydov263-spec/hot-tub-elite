// Lead form at the bottom of the Czech article pages. Same intake as /cz/: the CRM saves the lead, posts it to
// Telegram and sends the server Lead to Meta. The Meta Pixel loads only after cookie consent, shared with /cz/.
// If you change the payload in cz/index.html, change it here too.
(function () {
  var PREVIEW = ['localhost', '127.0.0.1'].includes(location.hostname); // local draft: no real leads, no pixel

  /* Meta Pixel only after consent; same storage key as /cz/, so the visitor is asked once */
  var KEY = 'hte_cookie_consent', saved = null;
  function loadPixel() {
    if (PREVIEW || window.fbq) return;
    !function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?
    n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;
    n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;
    t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}
    (window,document,'script','https://connect.facebook.net/en_US/fbevents.js');
    window.fbq('init', '443827546798815');
    window.fbq('track', 'PageView');
  }
  try { saved = localStorage.getItem(KEY); } catch (e) {}
  if (saved === 'accepted') loadPixel();
  else if (saved !== 'rejected') {
    var banner = document.createElement('div');
    banner.className = 'cookie';
    banner.setAttribute('role', 'dialog');
    banner.setAttribute('aria-label', 'Cookies');
    banner.innerHTML = 'Používáme cookies pro měření reklamy (Meta Pixel). Spustíme je jen s vaším souhlasem.' +
      '<div class="btns"><button class="btn btn-main" id="ckAccept" type="button">Souhlasím</button>' +
      '<button class="btn btn-ghost" id="ckReject" type="button">Odmítnout</button></div>';
    document.body.appendChild(banner);
    var choose = function (v) {
      try { localStorage.setItem(KEY, v); } catch (e) {}
      banner.remove();
      if (v === 'accepted') loadPixel();
    };
    document.getElementById('ckAccept').addEventListener('click', function () { choose('accepted'); });
    document.getElementById('ckReject').addEventListener('click', function () { choose('rejected'); });
  }
  // WhatsApp clicks: Contact, not Lead, so the Lead optimisation stays clean.
  document.querySelectorAll('a[href*="wa.me"]').forEach(function (a) {
    a.addEventListener('click', function () { if (window.fbq) window.fbq('track', 'Contact', { content_name: 'whatsapp' }); });
  });

  var form = document.getElementById('leadForm');
  if (!form) return;
  // Buttons next to the prices open the form with that model already chosen.
  document.querySelectorAll('a[data-model]').forEach(function (a) {
    a.addEventListener('click', function () { form.elements.model.value = a.dataset.model; });
  });
  var CRM = 'https://hte-crm.vercel.app/api/lead';
  var RELAY = 'https://hte-crm.vercel.app/api/notify'; // Telegram fallback
  var btn = document.getElementById('lf-submit');
  var msg = document.getElementById('lf-msg');
  var qs = new URLSearchParams(location.search);

  // Google click ids live for the browser session, same keys as on /cz/.
  var clicks = {};
  ['gclid', 'gbraid', 'wbraid'].forEach(function (k) {
    var v = qs.get(k) || '';
    try { if (v) sessionStorage.setItem('hte_' + k, v); else v = sessionStorage.getItem('hte_' + k) || ''; } catch (e) {}
    clicks[k] = v;
  });

  function say(text, kind) { msg.textContent = text; msg.className = 'form-msg' + (text ? ' show ' + kind : ''); }
  function bad(input, text) { input.setAttribute('aria-invalid', 'true'); input.focus(); say(text, 'err'); }
  function cookie(n) { return (document.cookie.match('(?:^|; )' + n + '=([^;]*)') || [])[1] || ''; }
  function post(url, body) {
    return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (d) { return r.ok && d.ok ? d : false; }); })
      .catch(function () { return false; });
  }
  async function postRetry(url, body, tries) {
    for (var i = 0; i < tries; i++) {
      if (i) await new Promise(function (r) { setTimeout(r, 1200 * i); });
      if (await post(url, body)) return true;
    }
    return false;
  }

  form.addEventListener('submit', async function (e) {
    e.preventDefault();
    var f = form.elements;
    var name = f.name.value.trim(), phone = f.phone.value.trim(), email = f.email.value.trim();
    form.querySelectorAll('input').forEach(function (i) { i.removeAttribute('aria-invalid'); });
    if (name.length < 2) return bad(f.name, 'Vyplňte prosím jméno.');
    if (phone.replace(/\D/g, '').length < 9) return bad(f.phone, 'Zadejte prosím platné telefonní číslo.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return bad(f.email, 'Zadejte prosím platný e-mail.');
    if (!document.getElementById('lf-consent').checked) return say('Potvrďte prosím souhlas se zpracováním údajů.', 'err');
    if (PREVIEW) return say('Náhled: formulář je v pořádku, nic se neodeslalo.', 'ok');

    var city = f.city.value.trim(), model = f.model.value;
    var src = window.hteSource ? window.hteSource() : { referrer: '', landing: '', utm: {}, fbclid: '' };
    var base = { name: name, phone: phone, email: email, company: '', page: location.href };
    var lead = Object.assign({}, base, clicks, {
      model: model, city: city, message: '', market: 'CZ', notify: true,
      fbclid: qs.get('fbclid') || src.fbclid || '', referrer: src.referrer, landing: src.landing,
      event_id: 'lead-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10),
      fbc: cookie('_fbc'), fbp: cookie('_fbp')
    });
    ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'].forEach(function (k) { lead[k] = qs.get(k) || src.utm[k] || ''; });

    var label = btn.textContent;
    btn.disabled = true; btn.textContent = 'Odesílám…'; say('', '');
    // The page messages Telegram itself only when the CRM did not confirm it (error, or silent for 10 s).
    var crm = await Promise.race([post(CRM, lead), new Promise(function (r) { setTimeout(r, 10000, false); })]);
    var ok = Boolean(crm && crm.telegram) || await postRetry(RELAY, Object.assign({}, base, {
      model: 'CZ · ' + model, message: city ? 'Obec/PSČ: ' + city : ''
    }), 3);
    btn.disabled = false; btn.textContent = label;
    if (!crm && !ok) return say('Odeslání se nepovedlo. Zkuste to prosím za chvíli znovu, nebo nám zavolejte.', 'err');
    form.reset();
    say('Děkujeme! Poptávku jsme přijali a brzy se vám ozveme.', 'ok');
    // Same event id as the server Lead, so Meta counts them once. Short pause so the request leaves first.
    if (window.fbq) window.fbq('track', 'Lead', {}, { eventID: lead.event_id });
    setTimeout(function () { location.href = '../dekujeme/' + location.search; }, 600);
  });
})();
