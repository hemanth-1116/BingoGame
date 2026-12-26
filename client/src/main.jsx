import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { io } from 'socket.io-client';
import './styles.css';

const socket = io(import.meta.env.VITE_SERVER_URL || undefined);
const read = (k, d, s = localStorage) => { try { return JSON.parse(s.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v, s = localStorage) => { try { s.setItem(k, JSON.stringify(v)); } catch {} };
let audio;
const beep = f => { if (!read('sound', true)) return; try { audio ??= new AudioContext(); const o = audio.createOscillator(), g = audio.createGain(); g.gain.value = .05; o.frequency.value = f; o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime + .12); } catch {} };

function Card({ p, onPick, can, target }) {
  const won = new Set(p.lines.flat());
  return <div className="card">
    <div className="word">{[...'BINGO'].map((c, i) => <span key={i} className={i < p.lines.length ? 'done' : ''}>{c}</span>)}</div>
    <div className="grid">{p.board.map((n, i) => { const m = p.marked.includes(n);
      return <button key={n} disabled={!onPick || m || !can(n)} onClick={() => onPick(n)}
        className={[m && 'marked', won.has(i) && 'line', n === target && 'target'].filter(Boolean).join(' ')} aria-label={`${n}${m ? ', crossed' : ''}`}>{n}</button>; })}</div>
    <p>{Math.min(p.lines.length, 5)} of 5 lines</p>
  </div>;
}
const score = p => Math.min(p.lines.length, 5);
const Result = ({ r }) => <div className="boards">{[r.me, r.opponent].map((p, i) => <div key={i}><h3>{p.name}</h3><Card p={p}/></div>)}</div>;

function History() {
  const [all, setAll] = useState(read('history', []));
  const [q, setQ] = useState(''), [f, setF] = useState('all'), [asc, setAsc] = useState(false), [open, setOpen] = useState(null);
  const count = r => all.filter(m => m.result === r).length;
  const names = all.map(m => m.opp);
  const top = names.slice().sort((a, b) => names.filter(x => x === b).length - names.filter(x => x === a).length)[0];
  const list = all.filter(m => (f === 'all' || m.result === f) && `${m.name} ${m.opp}`.toLowerCase().includes(q.toLowerCase())).sort((a, b) => asc ? a.at - b.at : b.at - a.at);
  return <section>
    <h2>History and statistics</h2>
    <p>Played {count('win') + count('loss')}, won {count('win')}, lost {count('loss')}, abandoned {count('abandoned')}. Win rate {Math.round(100 * count('win') / (count('win') + count('loss') || 1))}%.{top && ` Most frequent opponent: ${top}.`}</p>
    <div className="row"><input placeholder="Search by name" value={q} onChange={e => setQ(e.target.value)}/>
      <select value={f} onChange={e => setF(e.target.value)}><option value="all">All results</option><option value="win">Wins</option><option value="loss">Losses</option></select>
      <button onClick={() => setAsc(!asc)}>{asc ? 'Oldest first' : 'Newest first'}</button></div>
    {!list.length && <p>No matches here yet.</p>}
    {list.map(m => <div key={m.id}><button className="item" onClick={() => setOpen(open === m.id ? null : m.id)}>{m.name} vs {m.opp}: {m.result}, {m.score}. {new Date(m.at).toLocaleString()}, {Math.round(m.secs / 60)} min</button>
      {open === m.id && m.view && <Result r={m.view}/>}</div>)}
    {!!all.length && <button onClick={() => { if (confirm('Delete all history and statistics on this device?')) { write('history', []); setAll([]); } }}>Clear history</button>}
  </section>;
}

let installEvent = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvent = e; window.dispatchEvent(new Event('installable')); });
if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register('/sw.js').catch(() => {});

function App() {
  const [canInstall, setCanInstall] = useState(!!installEvent), [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const ready = () => setCanInstall(true), net = () => setOnline(navigator.onLine);
    const events = [['installable', ready], ['online', net], ['offline', net]];
    events.forEach(([n, f]) => window.addEventListener(n, f));
    return () => events.forEach(([n, f]) => window.removeEventListener(n, f));
  }, []);
  const [g, setG] = useState(null), [tab, setTab] = useState('play'), [msg, setMsg] = useState('');
  const [name, setName] = useState(read('name', '')), [code, setCode] = useState(new URLSearchParams(location.search).get('room') || '');
  const [dark, setDark] = useState(read('dark', false)), [sound, setSound] = useState(read('sound', true)), [hide, setHide] = useState(false);
  useEffect(() => { document.documentElement.dataset.theme = dark ? 'dark' : ''; write('dark', dark); }, [dark]);
  const send = (e, d, after) => socket.timeout(5000).emit(e, d, (err, r) => { if (err) return setMsg('No response from the server. Try again.'); setMsg(r.error || ''); if (!r.error) after?.(r); });
  const reset = () => { socket.emit('leave'); write('session', null, sessionStorage); setG(null); };
  useEffect(() => {
    const resume = () => { const s = read('session', null, sessionStorage); if (s) socket.emit('resume', s, r => r.error && reset()); };
    socket.on('connect', resume); if (socket.connected) resume();
    socket.on('state', setG);
    socket.on('cancelled', n => setMsg(`Your opponent cancelled ${n}.`));
    socket.on('replaced', () => { write('session', null, sessionStorage); setG(null); setMsg('This game was opened somewhere else.'); });
    return () => socket.removeAllListeners();
  }, []);
  useEffect(() => {
    if (!g) return;
    if (g.status === 'playing') setHide(false);
    if (g.pending !== null) beep(520);
    if (!['finished', 'abandoned'].includes(g.status) || !g.opponent) return;
    const id = g.code + g.startedAt, h = read('history', []);
    if (h.some(m => m.id === id)) return;
    const result = g.status === 'abandoned' ? 'abandoned' : g.winner === g.you ? 'win' : 'loss';
    beep(result === 'win' ? 880 : 220);
    write('history', [{ id, at: g.startedAt, secs: (g.endedAt - g.startedAt) / 1000, name: g.me.name, opp: g.opponent.name, result,
      score: g.status === 'finished' ? `${score(g.me)}–${score(g.opponent)}` : 'no score', view: g.status === 'finished' ? { me: g.me, opponent: g.opponent } : null }, ...h].slice(0, 100));
  }, [g]);
  const enter = (e, d) => { write('name', name); send(e, d, r => write('session', { code: r.code, token: r.token }, sessionStorage)); };

  let body;
  if (!g) body = <section className="lobby">
    <input placeholder="Your name" maxLength={20} value={name} onChange={e => setName(e.target.value)}/>
    <button className="primary" onClick={() => enter('create', { name })}>New game</button>
    <input placeholder="Room code" maxLength={6} value={code} onChange={e => setCode(e.target.value.toUpperCase())}/>
    <button onClick={() => enter('join', { name, code })}>Join game</button>
    <details><summary>How to play</summary><p>Take turns calling a number. Both players cross it on their own card by hand. Complete five rows, columns or diagonals to win. You can undo a call until your opponent crosses it.</p></details>
  </section>;
  else if (!g.opponent && g.status === 'abandoned') body = <section><p>This room expired.</p><button onClick={reset}>Back to home</button></section>;
  else if (g.status === 'waiting') body = <section className="lobby"><p>Send this code to your friend</p><div className="code">{g.code}</div>
    <button onClick={() => navigator.clipboard.writeText(g.code).then(() => setMsg('Code copied.'))}>Copy code</button>
    <button onClick={() => { const url = `${location.origin}?room=${g.code}`; navigator.share ? navigator.share({ url }) : navigator.clipboard.writeText(url).then(() => setMsg('Invite link copied.')); }}>Share invite</button>
    <p>Waiting for your opponent…</p></section>;
  else {
    const mine = g.turn === g.you, over = g.status !== 'playing', n = g.pending;
    const banner = g.status === 'abandoned' ? 'Match abandoned. No winner.' : over ? (g.winner === g.you ? 'You win!' : `${g.opponent.name} wins`)
      : n === null ? (mine ? 'Your turn. Select a number.' : `Waiting for ${g.opponent.name} to call`)
      : mine ? `Waiting for ${g.opponent.name} to cross ${n}` : `${g.opponent.name} selected ${n}. Cross it on your card.`;
    body = <section>
      <p>{g.me.name} vs {g.opponent.name}{!g.opponent.online && !over && ' (disconnected, 2 minutes to return)'}</p>
      <h2 className="banner" aria-live="polite">{banner}</h2>
      {g.status === 'finished' && !hide ? <>
        <button aria-label="Close results" onClick={() => setHide(true)}>✕ Close</button>
        <p>{g.announced} numbers called in {Math.round((g.endedAt - g.startedAt) / 1000)} seconds.</p>
        <Result r={g}/>
        {g.rematch[1 - g.you] && <p>{g.opponent.name} wants a rematch.</p>}
        <button className="primary" disabled={g.rematch[g.you]} onClick={() => send('rematch', { accept: true })}>{g.rematch[g.you] ? 'Waiting for opponent' : 'Play again'}</button>
        {g.rematch.some(Boolean) && <button onClick={() => send('rematch', { accept: false })}>Decline rematch</button>}
      </> : <Card p={g.me} target={!mine ? n : null} can={k => mine ? n === null : k === n}
        onPick={over ? null : k => { beep(660); send(mine ? 'call' : 'mark', { n: k }); }}/>}
      {!over && mine && n !== null && <button onClick={() => send('undo')}>Undo {n}</button>}
      {over && <button onClick={reset}>Back to home</button>}
    </section>;
  }
  return <main>
    <header><h1>Bingo</h1><nav>
      <button onClick={() => setTab(tab === 'play' ? 'history' : 'play')}>{tab === 'play' ? 'History' : 'Back to game'}</button>
      <button onClick={() => setDark(!dark)}>{dark ? 'Light' : 'Dark'}</button>
      <button onClick={() => { write('sound', !sound); setSound(!sound); }}>Sound {sound ? 'on' : 'off'}</button>
    </nav></header>
    {canInstall && <button onClick={() => { installEvent.prompt(); installEvent = null; setCanInstall(false); }}>Install app</button>}
    {!online && <p>You are offline. Playing needs a connection to the server.</p>}
    <p role="status">{msg}</p>
    {tab === 'history' ? <History/> : body}
  </main>;
}
createRoot(document.getElementById('root')).render(<App/>);
