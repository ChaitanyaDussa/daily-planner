import { useEffect, useState } from 'react';

async function api(path, body) {
  const res = await fetch('/api/' + path, body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Server is not reachable.'), { status: res.status });
  return data;
}

function Login({ onDone }) {
  const [email, setEmail] = useState(''), [code, setCode] = useState('');
  const [sent, setSent] = useState(false), [msg, setMsg] = useState('');
  const submit = async e => {
    e.preventDefault(); setMsg('Please wait…');
    try {
      if (!sent) { await api('code', { email }); setSent(true); setMsg('Code sent. Check your email.'); }
      else { await api('login', { email, code }); onDone(); }
    } catch (err) { setMsg(err.message); }
  };
  return <form className="login" onSubmit={submit}>
    <h1>Daily planner</h1>
    <input type="email" required placeholder="Your email" value={email} onChange={e => setEmail(e.target.value)} />
    {sent && <input required inputMode="numeric" placeholder="6-digit code" value={code} onChange={e => setCode(e.target.value)} />}
    <button>{sent ? 'Log in' : 'Send code'}</button>
    <p>{msg}</p>
  </form>;
}

function Section({ title, kind, rows, today, act }) {
  const [text, setText] = useState(''), [date, setDate] = useState(today), [priority, setPriority] = useState('Medium');
  const [notes, setNotes] = useState(''), [filter, setFilter] = useState('All');
  const name = kind === 'tasks' ? 'Task' : 'Topic', when = kind === 'tasks' ? 'Date' : 'Target_Date';
  const add = async e => { e.preventDefault(); if (await act(kind, { title: text, date, priority, notes })) { setText(''); setNotes(''); } };
  const shown = rows.filter(r => filter === 'All' || r.Status === filter)
    .sort((a, b) => (a.Status === 'Done') - (b.Status === 'Done') || a[when].localeCompare(b[when]));
  return <section>
    <h2>{title}</h2>
    <form onSubmit={add}>
      <input required placeholder={'New ' + name.toLowerCase()} value={text} onChange={e => setText(e.target.value)} />
      <input type="date" required value={date} onChange={e => setDate(e.target.value)} />
      <select value={priority} onChange={e => setPriority(e.target.value)}><option>High</option><option>Medium</option><option>Low</option></select>
      <textarea placeholder="Notes (optional)" value={notes} onChange={e => setNotes(e.target.value)} />
      <button>Add</button>
    </form>
    <p>Show <select value={filter} onChange={e => setFilter(e.target.value)}><option>All</option>{STATUSES.map(s => <option key={s}>{s}</option>)}</select></p>
    {!shown.length && <p>Nothing to show.</p>}
    <ul>{shown.map(r => <li key={r.ID} className={r.Status === 'Done' ? 'done' : ''}>
      <div className="row"><span>{r[name]}<small>{r[when]}, {r.Priority} priority</small></span>
        <select value={r.Status} onChange={e => act(kind, { id: r.ID, status: e.target.value })}>{STATUSES.map(s => <option key={s}>{s}</option>)}</select></div>
      <textarea placeholder="Add notes. Saved when you click outside." defaultValue={r.Notes}
        onBlur={e => e.target.value !== String(r.Notes ?? '') && act(kind, { id: r.ID, notes: e.target.value })} />
    </li>)}</ul>
  </section>;
}

const STATUSES = ['Not Started', 'In Progress', 'Done'];
const percent = (a, b) => b ? Math.round(a * 100 / b) : 0;
const doneIn = list => list.filter(t => t.Status === 'Done').length;

function Meter({ label, value, total }) {
  return <div className="meter"><span>{label}</span><div><i style={{ width: percent(value, total) + '%' }} /></div><b>{value}/{total}</b></div>;
}

function Dashboard({ data }) {
  const todays = data.tasks.filter(t => t.Date === data.today);
  const cards = [['Done today', `${doneIn(todays)}/${todays.length}`], ['Completion', percent(doneIn(data.tasks), data.tasks.length) + '%'],
    ['Streak (days)', data.streak], ['Overdue', data.overdue]];
  return <>
    <div className="cards">{cards.map(([k, v]) => <div key={k}><b>{v}</b>{k}</div>)}</div>
    <h2>Last 7 days</h2>
    <div className="week">{data.days.map(d => <div key={d.date}>
      <div className="bar"><i style={{ height: percent(d.done, d.total) + '%' }} /></div>
      {d.date.slice(8)}<small>{d.done}/{d.total}</small>
    </div>)}</div>
    <h2>Today</h2>
    {!todays.length && <p>No tasks for today. Add one in the Tasks tab.</p>}
    <ul>{todays.map(t => <li key={t.ID} className={t.Status === 'Done' ? 'done' : ''}><span>{t.Task}<small>{t.Status}</small></span></li>)}</ul>
  </>;
}

function Analytics({ data }) {
  const { tasks, topics } = data;
  return <>
    <h2>Tasks by status</h2>
    {STATUSES.map(s => <Meter key={s} label={s} value={tasks.filter(t => t.Status === s).length} total={tasks.length} />)}
    <h2>Completed by priority</h2>
    {['High', 'Medium', 'Low'].map(p => { const l = tasks.filter(t => t.Priority === p); return <Meter key={p} label={p} value={doneIn(l)} total={l.length} />; })}
    <h2>Topic progress</h2>
    <Meter label="Topics done" value={doneIn(topics)} total={topics.length} />
  </>;
}

function Report({ data }) {
  const [days, setDays] = useState(7);
  const from = new Date(Date.parse(data.today) - (days - 1) * 864e5).toISOString().slice(0, 10);
  const rows = data.tasks.filter(t => t.Date >= from && t.Date <= data.today).sort((a, b) => b.Date.localeCompare(a.Date));
  const download = () => {
    const cell = v => '"' + String(v ?? '').replace(/^[=+\-@]/, "'$&").replace(/"/g, '""') + '"';
    const csv = [['Date', 'Task', 'Priority', 'Status', 'Completed_On', 'Notes'], ...rows.map(t => [t.Date, t.Task, t.Priority, t.Status, t.Completed_On, t.Notes])]
      .map(r => r.map(cell).join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv' }));
    a.download = `report-${data.today}.csv`;
    a.click();
  };
  return <>
    <h2>Report</h2>
    <p><select value={days} onChange={e => setDays(+e.target.value)}><option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={365}>Last year</option></select>{' '}
      <button onClick={download}>Download CSV</button></p>
    <p>{rows.length} tasks, {doneIn(rows)} done, {rows.length - doneIn(rows)} pending ({percent(doneIn(rows), rows.length)}% complete).</p>
    <div className="scroll"><table><thead><tr><th>Date</th><th>Task</th><th>Status</th><th>Notes</th></tr></thead>
      <tbody>{rows.map(t => <tr key={t.ID}><td>{t.Date}</td><td>{t.Task}</td><td>{t.Status}</td><td>{t.Notes}</td></tr>)}</tbody></table></div>
  </>;
}

const TABS = ['Dashboard', 'Tasks', 'Topics', 'Analytics', 'Report'];

export default function App() {
  const [data, setData] = useState(null), [out, setOut] = useState(false), [error, setError] = useState(''), [tab, setTab] = useState('Dashboard');
  const load = async () => {
    try { setData(await api('dashboard')); setOut(false); setError(''); }
    catch (e) { e.status === 401 ? setOut(true) : setError(e.message); }
  };
  useEffect(() => { load(); }, []);
  const act = async (kind, body) => {
    try { await api(kind, body); await load(); return true; }
    catch (e) { setError(e.message); return false; }
  };
  if (out) return <Login onDone={load} />;
  if (!data) return <main><p>{error || 'Loading your plan…'}</p></main>;
  return <main>
    <header>
      <h1>{data.quote}</h1>
      <p>{data.email} <button onClick={async () => { await api('logout', {}); setData(null); setOut(true); }}>Log out</button></p>
    </header>
    {error && <p role="alert">{error}</p>}
    <nav>{TABS.map(t => <button key={t} className={t === tab ? 'on' : ''} onClick={() => setTab(t)}>{t}</button>)}</nav>
    {tab === 'Dashboard' && <Dashboard data={data} />}
    {tab === 'Tasks' && <Section key="tasks" title="Tasks" kind="tasks" rows={data.tasks} today={data.today} act={act} />}
    {tab === 'Topics' && <Section key="topics" title="Next topics" kind="topics" rows={data.topics} today={data.today} act={act} />}
    {tab === 'Analytics' && <Analytics data={data} />}
    {tab === 'Report' && <Report data={data} />}
  </main>;
}
