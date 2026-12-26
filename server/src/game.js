import { randomInt } from 'node:crypto';
const r5 = [0,1,2,3,4];
export const LINES = [...r5.map(r => r5.map(c => r*5+c)), ...r5.map(c => r5.map(r => r*5+c)), r5.map(i => i*6), r5.map(i => 4+i*4)];
export function board() {
  const b = Array.from({length:25}, (_, i) => i+1);
  for (let i = 24; i > 0; i--) { const j = randomInt(i+1); [b[i], b[j]] = [b[j], b[i]]; }
  return b;
}
export const lines = (b, marked) => { const m = new Set(marked); return LINES.filter(l => l.every(i => m.has(b[i]))); };

export function start(g) {
  const a = board(); let b = board();
  while (String(a) === String(b)) b = board();
  [a, b].forEach((x, i) => Object.assign(g.players[i], { board: x, marked: [] }));
  Object.assign(g, { status:'playing', turn: randomInt(2), pending:null, called:[], winner:null, rematch:[false,false], startedAt:Date.now(), endedAt:null });
}
function check(g, i) {
  if (lines(g.players[i].board, g.players[i].marked).length >= 5) Object.assign(g, { status:'finished', winner:i, pending:null, endedAt:Date.now() });
}
// Authoritative state machine: pending === null means "calling", otherwise "marking".
export function act(g, i, type, n) {
  const fail = m => { throw new Error(m); };
  if (g.status !== 'playing') fail('No match in progress');
  const p = g.players[i];
  if (type === 'call') {
    if (i !== g.turn || g.pending !== null) fail('Not your turn to call');
    if (!Number.isInteger(n) || n < 1 || n > 25 || g.called.includes(n)) fail('Number not available');
    g.called.push(n); g.pending = n; p.marked.push(n); check(g, i);
  } else if (type === 'mark') {
    if (g.pending === null || i === g.turn) fail('Nothing for you to mark');
    if (n !== g.pending) fail(`Cross number ${g.pending}`);
    p.marked.push(n); g.pending = null; g.turn = i; check(g, i);
  } else if (type === 'undo') {
    if (i !== g.turn || g.pending === null) fail('Nothing to undo');
    g.called.pop(); p.marked.pop(); g.pending = null;
  } else fail('Unknown action');
}
// Everything a player is allowed to see. Opponent board only after the match is finished.
export function view(g, i) {
  const info = (p, full) => ({ name:p.name, online:p.online, ...(full && p.board ? { board:p.board, marked:p.marked, lines:lines(p.board, p.marked) } : {}) });
  const o = g.players[1-i];
  return { code:g.code, status:g.status, you:i, turn:g.turn, pending:g.pending, winner:g.winner, rematch:g.rematch, startedAt:g.startedAt, endedAt:g.endedAt,
    announced:g.called?.length ?? 0, me:info(g.players[i], true), opponent: o ? info(o, g.status === 'finished') : null };
}
