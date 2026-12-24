import express from 'express';
import { createServer } from 'node:http';
import { Server } from 'socket.io';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, randomInt } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { start, act, view } from './game.js';

export function createApp({ dbPath = process.env.DB_PATH || 'bingo.db', grace = 120000, origin = process.env.CLIENT_ORIGIN } = {}) {
  const app = express(), http = createServer(app);
  const io = new Server(http, { maxHttpBufferSize: 2000, cors: origin ? { origin } : undefined });
  app.use(express.static(fileURLToPath(new URL('../../client/dist', import.meta.url))));
  const db = new DatabaseSync(dbPath);
  db.exec('CREATE TABLE IF NOT EXISTS rooms(code TEXT PRIMARY KEY, data TEXT NOT NULL, updated INTEGER NOT NULL)');
  db.prepare('DELETE FROM rooms WHERE updated < ?').run(Date.now() - 86400000);
  const rooms = new Map(), timers = new Map(), hits = new Map();
  const save = g => db.prepare('INSERT OR REPLACE INTO rooms VALUES(?,?,?)').run(g.code, JSON.stringify(g), Date.now());
  const send = g => g.players.forEach((p, i) => p.socket && io.to(p.socket).emit('state', view(g, i)));
  const commit = g => { save(g); send(g); };
  function watch(g, i) {
    const key = g.code + i; clearTimeout(timers.get(key));
    timers.set(key, setTimeout(() => {
      if (g.players[i].online || !['waiting','playing'].includes(g.status)) return;
      Object.assign(g, { status:'abandoned', pending:null, endedAt:Date.now() }); commit(g);
    }, grace).unref());
  }
  for (const { data } of db.prepare('SELECT data FROM rooms').all()) {
    const g = JSON.parse(data); rooms.set(g.code, g);
    g.players.forEach((p, i) => { p.online = false; p.socket = null; watch(g, i); });
  }
  function limit(key, max) {
    const now = Date.now(); let h = hits.get(key);
    if (!h || now > h.reset) hits.set(key, h = { n:0, reset: now + 60000 });
    if (++h.n > max) throw new Error('Too many requests. Wait a minute.');
  }
  const clean = s => { const t = String(s ?? '').trim().slice(0, 20); if (!t) throw new Error('Enter a name'); return t; };

  io.on('connection', s => {
    let g, i;
    const seat = (room, idx) => {
      g = room; i = idx; const p = g.players[i];
      if (p.socket && p.socket !== s.id) io.to(p.socket).emit('replaced');
      p.socket = s.id; p.online = true; clearTimeout(timers.get(g.code + i)); commit(g);
    };
    const current = () => { if (!g || g.players[i].socket !== s.id) throw new Error('You are not in a room'); };
    const on = (name, fn) => s.on(name, (data, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      try { limit(s.id, 120); reply({ ok:true, ...fn(data ?? {}) }); } catch (e) { reply({ error:e.message }); }
    });
    const player = name => ({ name, token: randomBytes(24).toString('hex') });
    function leave() {
      if (!g || g.players[i].socket !== s.id) return;
      g.players[i].online = false; g.players[i].socket = null; g.rematch = [false,false]; watch(g, i); commit(g);
    }
    on('leave', () => { leave(); g = undefined; });
    on('create', ({ name }) => {
      limit('create' + s.handshake.address, 10);
      const n = clean(name); leave();
      let code; do code = Array.from({length:6}, () => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[randomInt(31)]).join(''); while (rooms.has(code));
      const room = { code, status:'waiting', players:[player(n)], rematch:[false,false] };
      rooms.set(code, room); seat(room, 0); return { code, token: room.players[0].token };
    });
    on('join', ({ name, code }) => {
      limit('join' + s.handshake.address, 20);
      const room = rooms.get(String(code).trim().toUpperCase()), n = clean(name);
      if (!room || room.status !== 'waiting' || !room.players[0].online) throw new Error('Room not found, expired or full');
      leave(); room.players.push(player(n)); start(room); seat(room, 1);
      return { code: room.code, token: room.players[1].token };
    });
    on('resume', ({ code, token }) => {
      const room = rooms.get(code), idx = room?.players.findIndex(p => p.token === token) ?? -1;
      if (idx < 0) throw new Error('Session expired');
      seat(room, idx);
    });
    on('call', ({ n }) => { current(); act(g, i, 'call', n); commit(g); });
    on('mark', ({ n }) => { current(); act(g, i, 'mark', n); commit(g); });
    on('undo', () => {
      current(); const n = g.pending; act(g, i, 'undo'); commit(g);
      const o = g.players[1-i].socket; if (o) io.to(o).emit('cancelled', n);
    });
    on('rematch', ({ accept }) => {
      current(); if (g.status !== 'finished') throw new Error('Match is not finished');
      if (accept) g.rematch[i] = true; else g.rematch = [false,false];
      if (g.rematch.every(Boolean)) start(g);
      commit(g);
    });
    s.on('disconnect', () => { leave(); hits.delete(s.id); });
  });
  return { http, io, db };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = process.env.PORT || 3001;
  createApp().http.listen(port, () => console.log(`Bingo on http://localhost:${port}`));
}
