// Lead form at the bottom of the Czech article pages. Same intake as /cz/: the CRM saves the lead, posts it to
// Telegram and sends the server Lead to Meta. No pixel is loaded here, so there is no cookie banner on articles.
// If you change the payload in cz/index.html, change it here too.
(function () {
  var form = document.getElementById('leadForm');
  if (!form) return;
  var PREVIEW = ['localhost', '127.0.0.1'].includes(location.hostname); // local draft: no real leads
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
    location.href = '../dekujeme/' + location.search;
  });
})();
