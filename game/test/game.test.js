// Run: node --test game/test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game, RULES, makeBoss } from '../src/game.js';
import { startServer } from '../server.js';

function seeded(seed = 1) {
  return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
}
function fakeClock() {
  let t = 1_000_000;
  const now = () => t;
  now.advance = (ms) => { t += ms; };
  return now;
}

test('only one player lands the killing blow and the boss never goes negative', () => {
  const now = fakeClock();
  const g = new Game({ rng: seeded(7), now });
  ['a', 'b', 'c'].forEach((id) => g.join(id, id));
  const kills = [];
  g.on((e) => e.type === 'kill' && kills.push(e));
  while (g.boss.alive) {
    for (const id of ['a', 'b', 'c']) g.act(id, 'attack');
    now.advance(RULES.minHitGapMs);
  }
  assert.equal(g.boss.hp, 0);
  assert.equal(kills.length, 1);
  // a hit after death is refused, so nobody steals a second kill
  assert.equal(g.act('a', 'attack').ok, false);
  const winner = g.players.get(kills[0].killerId);
  assert.equal(winner.kb, 1);
  assert.ok(winner.weapon, 'killer gets an item');
  const others = [...g.players.values()].filter((p) => p !== winner);
  others.forEach((p) => { assert.equal(p.kb, 0); assert.ok(p.gold > 0, 'helpers still get gold'); });
});

test('server ignores spam faster than the rate limit', () => {
  const now = fakeClock();
  const g = new Game({ now });
  g.join('a', 'a');
  assert.equal(g.act('a', 'attack').ok, true);
  assert.equal(g.act('a', 'attack').reason, 'too fast');
});

test('finisher: cooldown, and double damage inside the execute zone', () => {
  const now = fakeClock();
  const g = new Game({ now });
  g.join('a', 'a');
  const r1 = g.act('a', 'finisher');
  assert.equal(r1.dmg, 10 * RULES.finisherMult);
  assert.equal(r1.execute, false);
  now.advance(1000);
  assert.equal(g.act('a', 'finisher').reason, 'finisher cooling down');
  now.advance(RULES.finisherCooldownMs);
  g.boss.hp = Math.floor(g.boss.maxHp * 0.15);
  const r2 = g.act('a', 'finisher');
  assert.equal(r2.execute, true);
  assert.equal(r2.dmg, 10 * RULES.finisherMult * RULES.executeMult);
});

test('boss respawns stronger after the countdown', () => {
  const now = fakeClock();
  const g = new Game({ now });
  g.join('a', 'a');
  g.boss.hp = 1;
  assert.equal(g.act('a', 'attack').killingBlow, true);
  g.tick();
  assert.equal(g.boss.alive, false);
  now.advance(RULES.respawnMs);
  g.tick();
  assert.equal(g.boss.level, 2);
  assert.ok(g.boss.maxHp > makeBoss(1).maxHp);
});

test('two takes from the same start: saving the finisher wins the kill, spending it early loses it', () => {
  // Same seed, same rival. Only the human's choice changes.
  function take(strategy) {
    const now = fakeClock();
    const g = new Game({ rng: seeded(42), now });
    g.join('me', 'me'); g.join('rival', 'rival');
    let usedFin = false;
    while (g.boss.alive) {
      const inExec = g.boss.hp <= g.boss.maxHp * RULES.executeThreshold;
      let action = 'attack';
      if (strategy === 'early' && !usedFin) { action = 'finisher'; usedFin = true; }
      // "wait" means: hold the finisher until it can finish the boss
      if (strategy === 'wait' && inExec && g.boss.hp <= 10 * RULES.finisherMult * RULES.executeMult) action = 'finisher';
      g.act('me', action);
      // rival swings twice as often but never uses a finisher
      g.act('rival', 'attack'); now.advance(RULES.minHitGapMs);
      g.act('rival', 'attack'); now.advance(RULES.minHitGapMs);
    }
    return g.boss.killedBy;
  }
  assert.equal(take('wait'), 'me');
  assert.equal(take('early'), 'rival');
});

test('real server: three players over HTTP, exactly one killing blow, next boss spawns', async () => {
  const srv = await startServer({ port: 0, bots: 0, save: false, quiet: true });
  const base = `http://127.0.0.1:${srv.port}`;
  try {
    srv.game.boss.hp = 300; // shorten the fight
    const ids = ['p1', 'p2', 'p3'];
    ids.forEach((id) => srv.game.join(id, id.toUpperCase()));
    const kills = [];
    srv.game.on((e) => e.type === 'kill' && kills.push(e));
    const post = (id, action) => fetch(`${base}/act`, { method: 'POST', body: JSON.stringify({ id, action }) }).then((r) => r.json());
    let killResults = 0;
    while (srv.game.boss.alive) {
      // all three fire at once to race the last hit
      const rs = await Promise.all(ids.map((id) => post(id, 'attack')));
      killResults += rs.filter((r) => r.killingBlow).length;
      await new Promise((r) => setTimeout(r, RULES.minHitGapMs + 5));
    }
    assert.equal(killResults, 1);
    assert.equal(kills.length, 1);
    const state = await fetch(`${base}/state`).then((r) => r.json());
    assert.equal(state.boss.hp, 0);
    assert.equal(state.players.reduce((s, p) => s + p.kb, 0), 1);
    const html = await fetch(base).then((r) => r.text());
    assert.match(html, /KILLING BLOW/);
  } finally {
    await srv.close();
  }
});
