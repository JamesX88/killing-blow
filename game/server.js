// Killing Blow prototype server. Zero dependencies: needs only Node 20+.
// Run:  node game/server.js        (then open http://localhost:3000)
// Env:  PORT=3000  BOTS=2  (BOTS=0 for humans only)  SAVE=0 to skip saving progress

import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Game } from './src/game.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const BOTS = Number(process.env.BOTS ?? 2);
const SAVE = process.env.SAVE !== '0';
const dataFile = path.join(here, 'data', 'players.json');

export function startServer({ port = PORT, bots = BOTS, save = SAVE, quiet = false } = {}) {
  const game = new Game();
  const clients = new Map(); // res -> playerId
  const log = quiet ? () => {} : console.log;

  // ---- persistence (humans only) ----
  if (save && fs.existsSync(dataFile)) {
    try {
      for (const p of JSON.parse(fs.readFileSync(dataFile, 'utf8'))) {
        Object.assign(game.join(p.id, p.name), p, { lastHitAt: 0, finisherReadyAt: 0 });
      }
    } catch (e) { log('Could not read saved players:', e.message); }
  }
  const persist = () => {
    if (!save) return;
    const humans = [...game.players.values()].filter((p) => !p.isBot);
    fs.mkdirSync(path.dirname(dataFile), { recursive: true });
    fs.writeFileSync(dataFile, JSON.stringify(humans, null, 1));
  };

  // ---- bots so one person can feel the race ----
  const botNames = ['Grimjaw', 'Vex', 'Sable', 'Tork', 'Nim'];
  const botTimers = [];
  for (let i = 0; i < bots; i++) {
    const id = `bot-${i}`;
    game.join(id, `${botNames[i % botNames.length]} (bot)`, true);
    const loop = () => {
      const b = game.boss;
      if (b.alive) {
        const inExecute = b.hp <= b.maxHp * 0.2;
        // Bots fire the finisher in the execute zone half the time, otherwise just swing.
        const action = inExecute && Math.random() < 0.15 ? 'finisher' : 'attack';
        game.act(id, action);
      }
      botTimers[i] = setTimeout(loop, 380 + Math.random() * 420);
    };
    botTimers[i] = setTimeout(loop, 1000 + i * 300);
  }

  // ---- broadcasting ----
  const onlineIds = () => new Set(clients.values());
  const send = (res, type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
  const stateFor = () => {
    const snap = game.snapshot();
    const online = onlineIds();
    snap.players = snap.players.map((p) => ({ ...p, online: p.isBot || online.has(p.id) }));
    return snap;
  };
  game.on((ev) => {
    for (const res of clients.keys()) send(res, 'feed', ev);
    if (ev.type === 'kill') {
      log(`KILLING BLOW: ${ev.killer} killed ${ev.boss} (Lv ${ev.level}) and earned ${ev.kb} KB + ${ev.item.name}`);
      persist();
    }
  });
  const ticker = setInterval(() => {
    game.tick();
    if (clients.size) {
      const snap = stateFor();
      for (const res of clients.keys()) send(res, 'state', snap);
    }
  }, 100);
  const saver = setInterval(persist, 15000);

  // ---- http ----
  const readBody = (req) => new Promise((resolve) => {
    let raw = '';
    req.on('data', (c) => { raw += c; if (raw.length > 2000) req.destroy(); });
    req.on('end', () => { try { resolve(JSON.parse(raw || '{}')); } catch { resolve({}); } });
  });
  const json = (res, code, obj) => {
    res.writeHead(code, { 'content-type': 'application/json' });
    res.end(JSON.stringify(obj));
  };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      return fs.createReadStream(path.join(here, 'public', 'index.html')).pipe(res);
    }
    if (req.method === 'GET' && url.pathname === '/events') {
      const id = String(url.searchParams.get('id') || '').slice(0, 40);
      const name = String(url.searchParams.get('name') || 'Hero').slice(0, 16);
      if (!id) return json(res, 400, { error: 'id required' });
      game.join(id, name);
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
      clients.set(res, id);
      send(res, 'hello', { id, feed: game.feed });
      send(res, 'state', stateFor());
      log(`${name} joined (${clients.size} connected)`);
      req.on('close', () => clients.delete(res));
      return;
    }
    if (req.method === 'POST' && url.pathname === '/act') {
      const body = await readBody(req);
      const result = game.act(String(body.id || ''), String(body.action || ''));
      return json(res, 200, result);
    }
    if (req.method === 'GET' && url.pathname === '/state') return json(res, 200, stateFor());
    res.writeHead(404); res.end('not found');
  });

  return new Promise((resolve) => {
    server.listen(port, '0.0.0.0', () => {
      const actual = server.address().port;
      log(`\nKilling Blow is running.\n  This PC:   http://localhost:${actual}`);
      for (const addrs of Object.values(os.networkInterfaces())) {
        for (const a of addrs || []) if (a.family === 'IPv4' && !a.internal) log(`  Same Wi-Fi: http://${a.address}:${actual}`);
      }
      log(`  Bots: ${bots}   (start with BOTS=0 for humans only)\n`);
      resolve({
        port: actual, game,
        close: () => new Promise((r) => {
          clearInterval(ticker); clearInterval(saver); botTimers.forEach(clearTimeout);
          persist();
          for (const c of clients.keys()) c.end();
          server.close(() => r());
        }),
      });
    });
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  startServer();
}
