# pcg-seed-verifier

Prove your procedural generator can't ship a broken seed. Run thousands of
deterministic seeds, verify every generated level is **completable**, and get the
**smallest failing seed** as a ready-made repro. Zero dependencies, Node ≥ 18, ESM + CJS.

Every PCG game eventually ships the seed where the key is behind its own door,
the exit is walled off, or the loot can't pay for the boss. Players find it,
screenshot it, refund. This finds it in CI first.

## Quick start

```bash
npx pcg-seed-verifier verify --demo dungeon --seeds 5000
npx pcg-seed-verifier verify --generator ./my-generator.mjs --seeds 10000 --json
```

```
demo:dungeon: 5000/5000 seeds passed (100.00%)
path length: avg 21.06, min 7, max 48
PASS — every seed is completable.
```

Exit code `0` only if **every** seed passes (`2` for bad arguments).

Got a failing seed? Look at it:

```bash
npx pcg-seed-verifier verify --generator ./my-generator.mjs --seed 42   # prints the level + why it fails
npx pcg-seed-verifier verify --demo dungeon --min-path 10 --max-path 60  # difficulty bounds
```

## Your generator

Export a function `(seed, rng) => level` (ESM or CJS; `rng` is deterministic per seed):

```js
export default function myDungeon(seed, rng) {
  // ...generate...
  return { type: 'grid', grid: [
    '#####',
    '#S.K#',   // # wall  . floor  S start  G goal  K key  D door
    '#.D.#',   // E enemy  H heal  $ loot
    '#..G#',
    '#####',
  ], health: 30, enemyDamage: 4, healAmount: 10 };
}
```

Three level models, plus fully custom checks:

| Model | Verified |
|---|---|
| `grid` | BFS over (position × collected keys): goal reachable, **key before door**, **softlocks** (reachable cells that can't reach the goal), damage vs health+healing on the shortest path, path-length difficulty bounds |
| `platformer` | Same BFS under a gravity + jump model (`jumpHeight`, `jumpDistance`): can the player actually make every jump to the goal? Pits are death, not floor. |
| `economy` | Balance never goes negative mid-run, final balance ≥ `required`, and not absurdly over-funded (broken-easy detection) |
| custom | Return `{ checks: [{ok, code, message}] }` and/or `validate()` from any level — combine with a model or use alone |

Built-in demo generators (`--demo dungeon|platformer|loot`) show each model;
`examples/broken-generator.mjs` shows a key-behind-door failure and its repro seed.

## Library API

```js
import { verifyGenerator, verifyLevel, explainSeed, generators, rngForSeed } from 'pcg-seed-verifier';
// or: const { verifyGenerator } = require('pcg-seed-verifier');

const report = verifyGenerator(myGenerator, { seeds: 10000, startSeed: 0 });
if (!report.ok) console.log(explainSeed(myGenerator, report.smallestFailingSeed).ascii);
// { ok, passed, failed, passRate, failuresByCode, failures: [{seed, failures}],
//   smallestFailingSeed, repro, stats: { avgPathLength, minPathLength, maxPathLength } }
```

TypeScript types ship with the package (ESM and CJS).

Deterministic: same generator + same seed range = same report, every machine.
A generator that throws on some seed is reported (`generator-threw`), not fatal.

## Honest scope

It verifies the **model you give it**. If your real game has double-jumps, wall-slides,
enemy AI that blocks corridors, or physics the grid doesn't capture, encode that in
`jumpHeight`/`jumpDistance`, tile costs, or custom `checks` — the verifier can't know
your game's physics or whether a level is *fun*. Damage check: the shortest path is tried first, then the least-damage route; health is simulated in walking order (enemy once per tile, heal once per tile). It is a heuristic over those two routes, not a search over every route, so a level only a clever detour survives can still be flagged. Grid BFS treats doors as "any key
opens any door" (key bitmask state, so key ordering is exact for that rule); colored
key/door pairs need a custom check. Performance: ~1–2k grid seeds/sec for room-sized
levels in the demos; huge maps cost proportionally more.

## License

MIT
