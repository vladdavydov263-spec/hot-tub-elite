// Where a visitor came from, kept for the browser session so the lead form can send it to the CRM.
// Loaded on the Polish home page, /sk, /cz and every Czech article page: a visitor from Google or Seznam often lands on an
// article and only then goes to the form. Nothing leaves the browser until the form is submitted.
// A new outside touch (an external referrer, an ad click with UTM/fbclid) replaces the stored one.
(function () {
  var KEY = 'hte_src';
  var UTM = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'];
  var q = new URLSearchParams(location.search);
  var ref = '';
  try { if (document.referrer && new URL(document.referrer).host !== location.host) ref = document.referrer; } catch (e) {}
  var utm = {}, hasUtm = false;
  UTM.forEach(function (k) { var v = q.get(k); if (v) { utm[k] = v; hasUtm = true; } });
  var fbclid = q.get('fbclid') || '';
  var stored = null;
  try { stored = JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch (e) {}
  if (ref || hasUtm || fbclid || !stored) {
    stored = {
      referrer: ref.slice(0, 300),
      landing: (location.pathname + location.search).slice(0, 300),
      utm: utm,
      fbclid: fbclid.slice(0, 300)
    };
    try { sessionStorage.setItem(KEY, JSON.stringify(stored)); } catch (e) {}
  }
  window.hteSource = function () { return stored || { referrer: '', landing: '', utm: {}, fbclid: '' }; };
})();
