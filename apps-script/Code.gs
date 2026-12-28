function doPost(e) {
  const req = JSON.parse(e.postData.contents);
  const key = PropertiesService.getScriptProperties().getProperty('API_KEY');
  if (!key || req.key !== key) return reply({ error: 'Unauthorized' });
  const x = extra(req);
  if (x) return reply(x);
  if (!['Tasks', 'Topics'].includes(req.tab) || !req.email) return reply({ error: 'Bad request' });

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(req.tab);
    const [head, ...rows] = sh.getDataRange().getValues();
    const toObj = r => Object.fromEntries(head.map((h, i) => [h, r[i]]));
    const safe = v => typeof v === 'string' && v.startsWith('=') ? "'" + v : v;
    const mine = r => r[head.indexOf('User_Email')] === req.email;
    if (req.action === 'list') return reply({ data: rows.filter(mine).map(toObj) });
    if (req.action === 'add') {
      const item = { ...req.item, ID: Utilities.getUuid(), User_Email: req.email };
      sh.appendRow(head.map(h => safe(item[h] ?? '')));
      return reply({ data: item });
    }
    if (req.action === 'update') {
      const i = rows.findIndex(r => mine(r) && r[0] === req.id);
      if (i < 0) return reply({ error: 'Not found' });
      const row = head.map((h, c) =>
        h !== 'ID' && h !== 'User_Email' && h in req.item ? safe(req.item[h]) : rows[i][c]);
      sh.getRange(i + 2, 1, 1, head.length).setValues([row]);
      return reply({ data: toObj(row) });
    }
    return reply({ error: 'Unknown action' });
  } finally {
    lock.releaseLock();
  }
}

function reply(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// Run once from the editor: grants email permission and starts the reminder timer
function install() {
  MailApp.getRemainingDailyQuota();
  ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('tick').timeBased().everyMinutes(5).create();
}

function tick() {
  const p = PropertiesService.getScriptProperties();
  const url = p.getProperty('BACKEND_URL');
  if (url) UrlFetchApp.fetch(url + '/api/cron', { method: 'post', headers: { 'x-key': p.getProperty('API_KEY') }, muteHttpExceptions: true });
}

function extra(req) {
  if (req.action === 'mail') {
    MailApp.sendEmail(req.to, req.subject, req.text);
    return { data: true };
  }
  if (!['users', 'quotes', 'saveUser', 'log'].includes(req.action)) return null;
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (req.action === 'users' || req.action === 'quotes') {
    const [h, ...rows] = ss.getSheetByName(req.action === 'users' ? 'Users' : 'Quotes').getDataRange().getDisplayValues();
    return { data: rows.filter(r => r[0]).map(r => Object.fromEntries(h.map((k, i) => [k, r[i]]))) };
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sh = ss.getSheetByName(req.action === 'log' ? 'Daily_Log' : 'Users');
    const [head, ...rows] = sh.getDataRange().getValues();
    const day = v => v instanceof Date ? Utilities.formatDate(v, ss.getSpreadsheetTimeZone(), 'yyyy-MM-dd') : v;
    const i = rows.findIndex(r => req.action === 'log'
      ? day(r[0]) === req.item.Date && r[1] === req.item.User_Email
      : r[0] === req.item.Email);
    if (req.action === 'saveUser' && i >= 0) return { data: true };
    const row = head.map(k => {
      const v = String(req.item[k] ?? '');
      return /^[=+]/.test(v) || /_Time$/.test(k) ? "'" + v : v;
    });
    sh.getRange(i >= 0 ? i + 2 : sh.getLastRow() + 1, 1, 1, head.length).setValues([row]);
    return { data: true };
  } finally { lock.releaseLock(); }
}
