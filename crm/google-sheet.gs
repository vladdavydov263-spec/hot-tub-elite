// Google Sheet copy of the CZ CRM leads.
// Setup: Extensions → Apps Script in the sheet, paste this file, Deploy → New deployment →
// Web app, Execute as: Me, Who has access: Anyone. Put the /exec URL into Vercel (project hte-crm)
// as SHEETS_WEBHOOK_URL, then redeploy.
// Each POST { leads: [...] } adds new rows or updates the row with the same id.

const SHEET = 'Заявки';
const COLUMNS = [
  ['id', (l) => l.id],
  ['Створено', (l) => fmt(l.createdAt)],
  ['Оновлено', (l) => fmt(l.updatedAt)],
  ['Статус', (l) => STATUS[l.status] || l.status],
  ["Ім'я", (l) => l.name],
  ['Телефон', (l) => l.phone],
  ['Email', (l) => l.email],
  ['Модель', (l) => l.model],
  ['Місто', (l) => l.city],
  ['Сума', (l) => l.amount],
  ['Наступний контакт', (l) => l.nextContact],
  ['Наступна дія', (l) => l.nextAction],
  ['Причина відмови', (l) => l.lostReason],
  ['Коментарі', (l) => (l.comments || []).map((c) => fmt(c.at) + ' ' + (c.author ? c.author + ': ' : '') + c.text).join('\n')],
  ['Джерело', (l) => l.source],
  ['utm_source', (l) => (l.utm || {}).utm_source],
  ['utm_medium', (l) => (l.utm || {}).utm_medium],
  ['utm_campaign', (l) => (l.utm || {}).utm_campaign],
  ['utm_content', (l) => (l.utm || {}).utm_content],
  ['utm_term', (l) => (l.utm || {}).utm_term],
  ['Сторінка', (l) => l.page],
  ['Повторів', (l) => l.repeats || ''],
  ['Угода', (l) => l.deal && Object.keys(l.deal).length ? JSON.stringify(l.deal) : ''],
  ['На місяць', (l) => ((l.deal || {}).delivery || l.wantMonth || '').slice(0, 7)],
];
const STATUS = { new: 'Нова', contacted: "Зв'язались", thinking: 'Думає', agreed: 'Домовились', sold: 'Продано', lost: 'Відмова', junk: 'Нецільова' };

function fmt(iso) {
  return iso ? Utilities.formatDate(new Date(iso), 'Europe/Prague', 'yyyy-MM-dd HH:mm') : '';
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const leads = JSON.parse(e.postData.contents).leads || [];
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sh = ss.getSheetByName(SHEET) || ss.insertSheet(SHEET);
    if (sh.getLastRow() === 0) {
      sh.appendRow(COLUMNS.map((c) => c[0]));
      sh.setFrozenRows(1);
    }
    const last = sh.getLastRow();
    const ids = last > 1 ? sh.getRange(2, 1, last - 1, 1).getValues().map((r) => String(r[0])) : [];
    for (const l of leads) {
      if (!l || !l.id) continue;
      // Leading apostrophe keeps phone numbers as text.
      const row = COLUMNS.map((c, i) => {
        const v = c[1](l);
        return v === undefined || v === null ? '' : (i === 5 && v ? "'" + v : v);
      });
      const at = ids.indexOf(String(l.id));
      if (at >= 0) sh.getRange(at + 2, 1, 1, row.length).setValues([row]);
      else { sh.appendRow(row); ids.push(String(l.id)); }
    }
    return ContentService.createTextOutput(JSON.stringify({ ok: true, count: leads.length })).setMimeType(ContentService.MimeType.JSON);
  } finally {
    lock.releaseLock();
  }
}
