import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import { randomInt } from 'node:crypto';

const { SHEET_URL, SHEET_KEY, JWT_SECRET } = process.env;
if (!SHEET_URL || !SHEET_KEY || !JWT_SECRET ) throw new Error('Fill in the environment variables');

async function sheet(body) {
  const res = await fetch(SHEET_URL, { method: 'POST', body: JSON.stringify({ key: SHEET_KEY, ...body }) });
  const json = await res.json();
  if (json.error) throw new Error(json.error);
  return json.data;
}
const send = (to, subject, text) => sheet({ action: 'mail', to, subject, text });

const ymd = d => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
const clean = row => {
  for (const k of ['Date', 'Target_Date', 'Completed_On'])
    if (row[k]) row[k] = ymd(new Date(row[k]));
  return row;
};
const list = async (email, tab) => (await sheet({ action: 'list', email, tab })).map(clean);
const quote = async () => {
  const q = await sheet({ action: 'quotes' });
  return q.length ? q[Math.floor(Date.now() / 864e5) % q.length].Message : 'Start with one small task.';
};
function report(tasks) {
  const today = ymd(new Date());
  const days = [...Array(7)].map((_, i) => {
    const date = ymd(Date.now() - (6 - i) * 864e5);
    const all = tasks.filter(t => t.Date === date);
    return { date, total: all.length, done: all.filter(t => t.Status === 'Done').length };
  });
  let streak = 0;
  for (let i = 0; i < 365; i++) {
    const date = ymd(Date.now() - i * 864e5);
    const all = tasks.filter(t => t.Date === date);
    if (all.length && all.every(t => t.Status === 'Done')) streak++;
    else if (date !== today) break;
  }
  const overdue = tasks.filter(t => t.Date && t.Date < today && t.Status !== 'Done').length;
  return { today, days, streak, overdue };
}

async function logDay(email, tasks) {
  const { today, streak } = report(tasks);
  const mine = tasks.filter(t => t.Date === today);
  const done = mine.filter(t => t.Status === 'Done').length;
  await sheet({ action: 'log', item: { Date: today, User_Email: email, Total_Tasks: mine.length, Completed: done,
    Pending: mine.length - done, Completion_Percent: mine.length ? Math.round(done * 100 / mine.length) : 0, Streak: streak } });
}

const app = express();
app.use(express.json(), cookieParser());
const codes = new Map();
const emailOf = req => String(req.body.email || '').trim().toLowerCase();

app.post('/api/code', async (req, res) => {
  const email = emailOf(req);
  if (!/^[a-z0-9][^\s@,;]*@[^\s@,;]+\.[^\s@,;]+$/.test(email)) return res.status(400).json({ error: 'Enter a valid email.' });
  if (codes.get(email)?.sent > Date.now() - 60000) return res.status(429).json({ error: 'Wait a minute before asking again.' });
  const code = String(randomInt(100000, 1000000));
  codes.set(email, { code, sent: Date.now(), tries: 0 });
  await send(email, 'Your login code', `Your code is ${code}. It works for 10 minutes.`);
  res.json({ ok: true });
});

app.post('/api/login', async (req, res) => {
  const email = emailOf(req), c = codes.get(email);
  if (!c || Date.now() - c.sent > 600000 || ++c.tries > 5 || c.code !== req.body.code)
    return res.status(401).json({ error: 'Wrong or expired code.' });
  codes.delete(email);
  await sheet({ action: 'saveUser', item: { Email: email, Name: email.split('@')[0], Reminder_Time: '08:00', Evening_Check_Time: '21:00', Timezone: 'Asia/Kolkata', Created_On: ymd(new Date()) } });
  res.cookie('token', jwt.sign({ email }, JWT_SECRET, { expiresIn: '7d' }),
    { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 6048e5 });
  res.json({ ok: true });
});

// Called every 5 minutes by the Apps Script timer
const sent = new Set();
app.post('/api/cron', async (req, res) => {
  if (req.get('x-key') !== SHEET_KEY) return res.sendStatus(401);
    const [h, m] = new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata' }).split(':').map(Number);
    const nowMin = h * 60 + m;
    for (const u of await sheet({ action: 'users' })) {
      const due = (t, kind) => {
        const [h, m] = String(t).split(':').map(Number);
        const diff = nowMin - (h * 60 + m), id = `${ymd(new Date())}|${u.Email}|${kind}`;
        if (!(diff >= 0 && diff < 15) || sent.has(id)) return false;
        sent.add(id);
        return true;
      };
      const morning = due(u.Reminder_Time, 'am');
      const evening = due(u.Evening_Check_Time, 'pm');
      if (!morning && !evening) continue;
      const tasks = await list(u.Email, 'Tasks');
      const { today, streak } = report(tasks);
      const mine = tasks.filter(t => t.Date === today);
      const open = tasks.filter(t => t.Date && t.Date <= today && t.Status !== 'Done');
      const done = mine.filter(t => t.Status === 'Done').length;
      await send(u.Email, morning ? 'Your tasks for today' : `Today: ${done}/${mine.length} done`,
        `${await quote()}\n\nPending:\n${open.map(t => '- ' + t.Task).join('\n') || 'Nothing pending.'}\n\nStreak: ${streak} day(s)`);
      if (evening) await logDay(u.Email, tasks);
    }
  res.json({ ok: true });
});

app.post('/api/logout', (req, res) => res.clearCookie('token').json({ ok: true }));
app.use('/api', (req, res, next) => {
  try { req.email = jwt.verify(req.cookies.token, JWT_SECRET).email; next(); }
  catch { res.status(401).json({ error: 'Please log in.' }); }
});

app.get('/api/dashboard', async (req, res) => {
  const [tasks, topics, q] = await Promise.all([list(req.email, 'Tasks'), list(req.email, 'Topics'), quote()]);
  res.json({ email: req.email, tasks, topics, quote: q, ...report(tasks) });
});

app.post('/api/:tab', async (req, res) => {
  const tab = { tasks: 'Tasks', topics: 'Topics' }[req.params.tab];
  if (!tab) return res.sendStatus(404);
  const { id, title, date, priority, status, notes = '' } = req.body;
  if (id) {
    const item = {};
    if (status) Object.assign(item, { Status: status, Completed_On: status === 'Done' ? ymd(new Date()) : '' });
    if (req.body.notes !== undefined) item.Notes = notes;
    await sheet({ action: 'update', tab, email: req.email, id, item });
  } else {
    if (!title?.trim()) return res.status(400).json({ error: 'Type a title first.' });
    const item = { Priority: priority, Status: 'Not Started', Notes: notes,
      ...(tab === 'Tasks' ? { Task: title, Date: date } : { Topic: title, Target_Date: date }) };
    await sheet({ action: 'add', tab, email: req.email, item });
  }
  if (tab === 'Tasks') await list(req.email, 'Tasks').then(t => logDay(req.email, t)).catch(e => console.error('Log failed:', e.message));
  res.json({ ok: true });
});

app.use((err, req, res, next) => { console.error(err.message); res.status(500).json({ error: 'Something failed. Check the server terminal.' }); });
const port = process.env.PORT || 5000;
app.listen(port, () => console.log('Server on port ' + port));
