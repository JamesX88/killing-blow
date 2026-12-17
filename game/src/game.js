// Killing Blow core rules. Pure logic: no network, no files.
// The server owns all damage. Clients only send intents ("attack", "finisher", "upgrade").

export const RULES = {
  baseAttack: 10,
  attackSpread: 0.2,         // +/- 20% per hit
  critChance: 0.1,
  critMult: 2,
  minHitGapMs: 110,          // server-side rate limit (~9 hits/s)
  finisherMult: 6,
  executeThreshold: 0.2,     // boss at or under 20% HP = execute zone
  executeMult: 2,            // finisher in execute zone does double
  finisherCooldownMs: 10000,
  bossBaseHp: 1500,
  bossHpGrowth: 1.25,
  respawnMs: 4000,
  goldPerDamage: 0.1,
  killerGoldBonus: 0.5,      // killer gets +50% gold
  upgradeBaseCost: 20,
  upgradeCostGrowth: 1.5,
  upgradeAttack: 2,
};

const BOSS_NAMES = [
  'Grub Tyrant', 'Ashen Warden', 'Hollow Knightmare', 'Brine Colossus', 'Ember Wyrm',
  'Gloom Hydra', 'Iron Basilisk', 'Storm Revenant', 'Bone Sovereign', 'Void Leviathan',
];

const ITEMS = [
  { name: 'Chipped Dagger', atk: 2, rarity: 'common' },
  { name: 'Iron Sword', atk: 4, rarity: 'common' },
  { name: 'Hunter Axe', atk: 6, rarity: 'uncommon' },
  { name: 'Ember Blade', atk: 9, rarity: 'rare' },
  { name: 'Stormbreaker', atk: 13, rarity: 'epic' },
  { name: 'Kingslayer', atk: 20, rarity: 'legendary' },
];

export function makeBoss(level) {
  const maxHp = Math.round(RULES.bossBaseHp * Math.pow(RULES.bossHpGrowth, level - 1));
  return {
    level,
    name: BOSS_NAMES[(level - 1) % BOSS_NAMES.length],
    maxHp,
    hp: maxHp,
    alive: true,
    damageBy: {},          // playerId -> damage this fight
    killedBy: null,
    respawnAt: null,
  };
}

export function upgradeCost(upgrades) {
  return Math.round(RULES.upgradeBaseCost * Math.pow(RULES.upgradeCostGrowth, upgrades));
}

export function attackPower(p) {
  return RULES.baseAttack + p.upgrades * RULES.upgradeAttack + (p.weapon ? p.weapon.atk : 0);
}

export function newPlayer(id, name, isBot = false) {
  return {
    id, name, isBot,
    gold: 0, kb: 0, kills: 0, upgrades: 0,
    weapon: null, items: [],
    lastHitAt: 0, finisherReadyAt: 0,
    totalDamage: 0,
  };
}

export class Game {
  constructor({ rng = Math.random, now = () => Date.now() } = {}) {
    this.rng = rng;
    this.now = now;
    this.players = new Map();
    this.boss = makeBoss(1);
    this.listeners = [];
    this.feed = [];
  }

  on(fn) { this.listeners.push(fn); }
  emit(ev) {
    this.feed.push(ev);
    if (this.feed.length > 12) this.feed.shift();
    for (const fn of this.listeners) fn(ev);
  }

  join(id, name, isBot = false) {
    let p = this.players.get(id);
    if (!p) {
      p = newPlayer(id, name, isBot);
      this.players.set(id, p);
    }
    if (name) p.name = String(name).slice(0, 16);
    return p;
  }

  // One intent from a player. Returns { ok, reason?, dmg?, crit?, execute?, killingBlow? }
  act(id, action) {
    const p = this.players.get(id);
    if (!p) return { ok: false, reason: 'unknown player' };
    const t = this.now();

    if (action === 'upgrade') {
      const cost = upgradeCost(p.upgrades);
      if (p.gold < cost) return { ok: false, reason: 'not enough gold' };
      p.gold -= cost;
      p.upgrades += 1;
      return { ok: true };
    }

    const b = this.boss;
    if (!b.alive) return { ok: false, reason: 'boss is dead' };
    if (action !== 'attack' && action !== 'finisher') return { ok: false, reason: 'bad action' };
    if (t - p.lastHitAt < RULES.minHitGapMs) return { ok: false, reason: 'too fast' };

    let dmg;
    let crit = false;
    let execute = false;
    const atk = attackPower(p);
    if (action === 'finisher') {
      if (t < p.finisherReadyAt) return { ok: false, reason: 'finisher cooling down' };
      execute = b.hp <= b.maxHp * RULES.executeThreshold;
      dmg = atk * RULES.finisherMult * (execute ? RULES.executeMult : 1);
      p.finisherReadyAt = t + RULES.finisherCooldownMs;
    } else {
      const spread = 1 + (this.rng() * 2 - 1) * RULES.attackSpread;
      dmg = atk * spread;
      if (this.rng() < RULES.critChance) { dmg *= RULES.critMult; crit = true; }
    }
    dmg = Math.max(1, Math.round(dmg));
    p.lastHitAt = t;

    // Node runs this synchronously, so exactly one hit can take HP to 0.
    const dealt = Math.min(dmg, b.hp);
    b.hp -= dealt;
    b.damageBy[id] = (b.damageBy[id] || 0) + dealt;
    p.totalDamage += dealt;

    const result = { ok: true, dmg, crit, execute, killingBlow: false };
    this.emit({ type: 'hit', by: p.name, id, dmg, crit, execute, finisher: action === 'finisher' });

    if (b.hp === 0) {
      result.killingBlow = true;
      this.resolveKill(p);
    }
    return result;
  }

  resolveKill(killer) {
    const b = this.boss;
    b.alive = false;
    b.killedBy = killer.name;
    b.respawnAt = this.now() + RULES.respawnMs;

    const kbEarned = b.level;
    killer.kb += kbEarned;
    killer.kills += 1;

    const roll = this.rng();
    // Higher boss levels shift the drop table upward.
    const idx = Math.min(ITEMS.length - 1, Math.floor(roll * 3 + (b.level - 1) * 0.5));
    const item = { ...ITEMS[idx] };
    killer.items.push(item);
    if (!killer.weapon || item.atk > killer.weapon.atk) killer.weapon = item;

    const rewards = [];
    for (const [pid, dmg] of Object.entries(b.damageBy)) {
      const p = this.players.get(pid);
      if (!p) continue;
      let gold = Math.round(dmg * RULES.goldPerDamage);
      if (pid === killer.id) gold = Math.round(gold * (1 + RULES.killerGoldBonus));
      p.gold += gold;
      rewards.push({ id: pid, name: p.name, dmg, gold });
    }
    rewards.sort((a, b2) => b2.dmg - a.dmg);
    this.emit({ type: 'kill', boss: b.name, level: b.level, killer: killer.name, killerId: killer.id, kb: kbEarned, item, rewards });
  }

  tick() {
    const b = this.boss;
    if (!b.alive && this.now() >= b.respawnAt) {
      this.boss = makeBoss(b.level + 1);
      this.emit({ type: 'spawn', boss: this.boss.name, level: this.boss.level });
    }
  }

  snapshot() {
    const b = this.boss;
    const t = this.now();
    return {
      boss: {
        level: b.level, name: b.name, hp: b.hp, maxHp: b.maxHp, alive: b.alive,
        killedBy: b.killedBy, respawnInMs: b.alive ? 0 : Math.max(0, b.respawnAt - t),
        executeAt: Math.round(b.maxHp * RULES.executeThreshold),
      },
      players: [...this.players.values()]
        .map((p) => ({
          id: p.id, name: p.name, isBot: p.isBot, kb: p.kb, kills: p.kills, gold: p.gold,
          atk: attackPower(p), weapon: p.weapon, upgrades: p.upgrades,
          fightDamage: b.damageBy[p.id] || 0,
          upgradeCost: upgradeCost(p.upgrades),
          finisherInMs: Math.max(0, p.finisherReadyAt - t),
        }))
        .sort((a, c) => c.kb - a.kb || c.fightDamage - a.fightDamage),
    };
  }
}
