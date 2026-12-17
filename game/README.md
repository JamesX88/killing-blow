# Killing Blow: playable prototype

The smallest version of Killing Blow you can actually play. Everyone hits the same boss. Only the hit that takes it to 0 HP wins the **KB currency** and an **equipment drop**. Everyone who hit it gets **gold** for their damage.

No install, no database, no accounts. Needs only Node 20 or newer. The old `packages/` app is left untouched.

## Launch

```sh
node game/server.js
```

Open http://localhost:3000. The console also prints a "Same Wi-Fi" link so a phone or a friend's laptop can join the same boss (allow Node through the Windows firewall if it asks).

Options: `PORT=4000`, `BOTS=0` (humans only, default is 2 bots), `SAVE=0` (don't save progress). On Windows PowerShell: `$env:BOTS=0; node game/server.js`.

## Controls

| Input | Action |
| --- | --- |
| Space, or click the boss | Attack. One hit per press; holding the key does nothing extra. |
| F | Finisher: 6x damage, 10 s cooldown. Inside the dashed **execute zone** (last 20% HP) it does double. |
| U | Spend gold on +2 ATK. |
| M | Mute. |

## The decision

When do you spend your Finisher? Fire it early and you just help everyone else get the boss low. Hold it until the button says **KILLS NOW** and you can snipe the last hit before the bots (or your friends) do. Missing it is fine: the next, stronger boss spawns 4 seconds later.

## Test it twice

1. **Take 1:** mash Space and press F as soon as the bar enters the dashed zone. Usually a bot or friend steals the kill and you only get gold.
2. **Take 2:** mash Space but hold F until the Finisher button reads `KILLS NOW`, then press it. You should get the gold **KILLING BLOW!** banner, KB and a weapon (your ATK goes up).

Multiplayer on one PC: open a second tab at `http://localhost:3000/?name=Friend`. Each name is its own player.

## Automated checks

```sh
cd game && node --test test/game.test.js
```

Covers: exactly one killing blow even when three players hit at the same moment over HTTP; no negative HP; rate limit; finisher cooldown and execute bonus; respawn; and the two takes above (same seed, only the finisher timing changes, different winner).

## How it is built

- `src/game.js`: rules. The server computes all damage; the browser only sends intents (`attack`, `finisher`, `upgrade`), so a player can't send a fake damage number.
- `server.js`: plain Node `http` + Server-Sent Events. Saves human players to `game/data/players.json`.
- `public/index.html`: the whole client, shapes drawn in SVG, sounds generated in the browser. No art files yet, so fal boss art (PR #1) can drop in later.
