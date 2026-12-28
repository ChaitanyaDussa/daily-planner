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
  const name = kind === 'tasks' ? 'Task' : 'Topic', when = kind === 'tasks' ? 'Date' : 'Target_Date';
  const add = async e => { e.preventDefault(); if (await act(kind, { title: text, date, priority })) setText(''); };
  const sorted = [...rows].sort((a, b) => (a.Status === 'Done') - (b.Status === 'Done') || a[when].localeCompare(b[when]));
  return <section>
    <h2>{title}</h2>
    <form onSubmit={add}>
      <input required placeholder={'New ' + name.toLowerCase()} value={text} onChange={e => setText(e.target.value)} />
      <input type="date" required value={date} onChange={e => setDate(e.target.value)} />
      <select value={priority} onChange={e => setPriority(e.target.value)}><option>High</option><option>Medium</option><option>Low</option></select>
      <button>Add</button>
    </form>
    {!sorted.length && <p>Nothing here yet. Add your first {name.toLowerCase()}.</p>}
    <ul>{sorted.map(r => <li key={r.ID} className={r.Status === 'Done' ? 'done' : ''}>
      <span>{r[name]}<small>{r[when]}, {r.Priority} priority</small></span>
      <select value={r.Status} onChange={e => act(kind, { id: r.ID, status: e.target.value })}>
        <option>Not Started</option><option>In Progress</option><option>Done</option>
      </select>
    </li>)}</ul>
  </section>;
}

export default function App() {
  const [data, setData] = useState(null), [out, setOut] = useState(false), [error, setError] = useState('');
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
  const todays = data.tasks.filter(t => t.Date === data.today);
  const done = todays.filter(t => t.Status === 'Done').length;
  return <main>
    <header>
      <h1>{data.quote}</h1>
      <p>{data.email} <button onClick={async () => { await api('logout', {}); setData(null); setOut(true); }}>Log out</button></p>
    </header>
    {error && <p role="alert">{error}</p>}
    <p>Today: <b>{done} of {todays.length}</b> done. Streak: <b>{data.streak}</b> day(s). Overdue: <b>{data.overdue}</b>.</p>
    <div className="week">{data.days.map(d => <div key={d.date}>
      <div className="bar"><i style={{ height: d.total ? d.done / d.total * 100 + '%' : 0 }} /></div>
      {d.date.slice(8)}<small>{d.done}/{d.total}</small>
    </div>)}</div>
    <Section title="Tasks" kind="tasks" rows={data.tasks} today={data.today} act={act} />
    <Section title="Next topics" kind="topics" rows={data.topics} today={data.today} act={act} />
  </main>;
}
