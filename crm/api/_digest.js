// Who needs a call or a message today. Pure function: leads + time in, Telegram text out ('' = nothing to say).
import { escapeHtml } from './_telegram.js';

const CRM = 'https://hte-crm.vercel.app/';
const DAY = 864e5;
const QUIET_DAYS = 2; // silent this long without a next step = forgotten
const MAX_QUIET = 7, MAX_ROWS = 10;
const dayOf = (d) => new Date(d).toLocaleDateString('sv-SE', { timeZone: 'Europe/Prague' });
const diff = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / DAY);
const dm = (s) => s.slice(8, 10) + '.' + s.slice(5, 7);
const days = (n) => n + ' ' + (n % 10 === 1 && n % 100 !== 11 ? 'день' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'дні' : 'днів');

// Last real contact: bulk notes (order check of 27.12, edits by Claude) are not one.
function lastTouch(l) {
  const talk = (l.comments || []).filter((c) => c.author !== 'Claude' && !/^Комплектація \(звірка/.test(c.text || ''));
  return dayOf([l.createdAt, ...talk.map((c) => c.at), ...(l.history || []).map((h) => h.at)].filter(Boolean).sort().pop());
}

export function buildDigest(leads, now = new Date(), part = 'morning') {
  const today = dayOf(now), morning = part === 'morning';
  const weekend = [0, 6].includes(new Date(today + 'T12:00:00Z').getUTCDay());
  const nextMonth = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 1)).toISOString().slice(0, 7);
  const open = leads.filter((l) => !['sold', 'lost', 'junk'].includes(l.status));
  const row = (l, note) => `• <a href="${CRM}#lead=${encodeURIComponent(l.id)}">${escapeHtml(l.name)}</a> ${escapeHtml(String(l.phone || '').replace(/[^\d+ ]/g, ''))}${note ? ' · ' + escapeHtml(note) : ''}`;
  const out = [];
  const add = (title, rows, max = MAX_ROWS) => {
    if (rows.length) out.push(`<b>${title}: ${rows.length}</b>\n${rows.slice(0, max).join('\n')}${rows.length > max ? `\n…і ще ${rows.length - max} у CRM` : ''}`);
  };

  const due = open.filter((l) => l.nextContact && l.nextContact <= today).sort((a, b) => a.nextContact.localeCompare(b.nextContact));
  const fresh = open.filter((l) => l.status === 'new' && !l.nextContact).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  add('🆕 Нові, ще ніхто не зв\'язався', fresh.map((l) => { const n = diff(today, dayOf(l.createdAt)); return row(l, n ? `чекає ${days(n)}` : 'сьогодні'); }));
  add('📞 Заплановано на сьогодні', due.filter((l) => l.nextContact === today).map((l) => row(l, l.nextAction || "Зв'язатися")));
  add('🔴 Прострочено', due.filter((l) => l.nextContact < today).map((l) => row(l, `${l.nextAction || "Зв'язатися"}, з ${dm(l.nextContact)}`)));

  if (morning) {
    // Warmest first: closest to a deal, then the most recent talk. Clients who named a later month are left alone until then.
    const rank = { agreed: 0, thinking: 1, contacted: 2 };
    const quiet = weekend ? [] : open.filter((l) => l.status in rank && !l.nextContact && !((l.wantMonth || '') > nextMonth))
      .map((l) => ({ l, n: diff(today, lastTouch(l)) })).filter((x) => x.n >= QUIET_DAYS)
      .sort((a, b) => rank[a.l.status] - rank[b.l.status] || a.n - b.n);
    const label = { agreed: 'домовились', thinking: 'думає', contacted: "зв'язались" };
    add('💤 Без наступного кроку', quiet.map(({ l, n }) => row(l, `${label[l.status]}, тиша ${days(n)}`)), MAX_QUIET);

    const sold = leads.filter((l) => l.status === 'sold');
    const soon = sold.filter((l) => { const d = l.deal?.delivery; return d && d >= today && diff(d, today) <= 7; }).sort((a, b) => a.deal.delivery.localeCompare(b.deal.delivery));
    add('🚚 Доставка найближчі 7 днів', soon.map((l) => row(l, dm(l.deal.delivery) + (l.deal.paid === 'Оплачено' ? ', оплачено' : ''))));
    const noDate = weekend ? [] : sold.filter((l) => !l.deal?.delivery && l.wantMonth === today.slice(0, 7));
    add('📅 Продано на цей місяць, дати доставки немає', noDate.map((l) => row(l)));
  }
  if (!out.length) return '';
  return `<b>${morning ? 'Кому сьогодні написати й подзвонити' : 'Ще не закрито сьогодні'}</b>\n\n${out.join('\n\n')}${morning ? '\n\nПісля розмови поставте в заявці «Наступний крок» і дату.' : ''}`;
}
