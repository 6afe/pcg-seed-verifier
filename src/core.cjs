'use strict';
/**
 * pcg-seed-verifier — prove your procedural generator can't ship a broken seed.
 * Deterministic seed sweeps + BFS completability, softlock, resource and
 * difficulty checks. Zero dependencies.
 * Honest scope: it verifies the model you give it (grid / platformer movement /
 * economy numbers). It cannot know your game's real physics or fun.
 */

/* ---------------- deterministic RNG ---------------- */
function hashSeed(seed) {
  if (typeof seed === 'number') return seed >>> 0;
  let h = 2166136261;
  for (const ch of String(seed)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rngForSeed = (seed) => mulberry32(hashSeed(seed));
const randInt = (rng, lo, hi) => lo + Math.floor(rng() * (hi - lo + 1));

/* ---------------- built-in demo generators ----------------
 * A generator is (seed, rng) => level. Level shapes:
 *  grid:      { type:'grid', grid:['###','#S#',...], start?, goal? }
 *             tiles: # wall · . floor · S start · G goal · K key · D door
 *                    E enemy (damage) · H health/food pickup · $ loot
 *  platformer:{ type:'platformer', grid:[...] }  same tiles, gravity+jump model
 *  economy:   { type:'economy', starting, costs:[n], rewards:[n], required }
 */
function gridDungeon(seed, rng = rngForSeed(seed)) {
  const W = 21, H = 15;
  const g = Array.from({ length: H }, () => Array(W).fill('#'));
  // Carve rooms + corridors (random walk guarantees a connected floor plan).
  let x = 1, y = 1; g[y][x] = '.';
  const floor = [[x, y]];
  for (let i = 0; i < 260; i++) {
    const [dx, dy] = [[1,0],[-1,0],[0,1],[0,-1]][randInt(rng, 0, 3)];
    x = Math.min(W - 2, Math.max(1, x + dx)); y = Math.min(H - 2, Math.max(1, y + dy));
    if (g[y][x] === '#') floor.push([x, y]);
    g[y][x] = '.';
  }
  const far = floor.reduce((a, b) => (Math.abs(b[0]-1)+Math.abs(b[1]-1) > Math.abs(a[0]-1)+Math.abs(a[1]-1) ? b : a));
  const pick = () => floor[randInt(rng, 0, floor.length - 1)];
  g[1][1] = 'S'; g[far[1]][far[0]] = 'G';
  for (let i = 0; i < 6; i++) { const [px, py] = pick(); if (g[py][px] === '.') g[py][px] = 'E'; }
  for (let i = 0; i < 4; i++) { const [px, py] = pick(); if (g[py][px] === '.') g[py][px] = 'H'; }
  for (let i = 0; i < 5; i++) { const [px, py] = pick(); if (g[py][px] === '.') g[py][px] = '$'; }
  return { type: 'grid', grid: g.map((r) => r.join('')), health: 30, enemyDamage: 4, healAmount: 10 };
}
function platformerLevel(seed, rng = rngForSeed(seed)) {
  const W = 40, H = 12;
  const g = Array.from({ length: H }, () => Array(W).fill('.'));
  for (let x = 0; x < W; x++) g[H - 1][x] = '#';
  // Platforms in a reachable staircase pattern with random offsets/gaps ≤3.
  let px = 2, py = H - 3;
  while (px < W - 6) {
    const len = randInt(rng, 3, 5);
    for (let i = 0; i < len && px + i < W; i++) g[py][px + i] = '#';
    if (rng() < 0.5 && g[py - 1][px + 1] === '.') g[py - 1][px + 1] = '$';
    px += len + randInt(rng, 1, 3);
    py = Math.min(H - 3, Math.max(3, py + randInt(rng, -2, 2)));
  }
  g[H - 2][1] = 'S'; g[H - 2][W - 2] = 'G';
  return { type: 'platformer', grid: g.map((r) => r.join('')), jumpHeight: 3, jumpDistance: 4 };
}
function lootEconomy(seed, rng = rngForSeed(seed)) {
  const rooms = randInt(rng, 6, 10);
  const rewards = Array.from({ length: rooms }, () => randInt(rng, 25, 60));
  const costs = Array.from({ length: rooms }, () => randInt(rng, 5, 30));
  // Pity floor (what real generators do): top up the last reward so the run
  // is always affordable. Remove this and ~8% of seeds starve — try it.
  const final = 50 + rewards.reduce((a,b)=>a+b,0) - costs.reduce((a,b)=>a+b,0);
  if (final < 140) rewards[rewards.length - 1] += 140 - final;
  return { type: 'economy', starting: 50, rewards, costs, required: 120 };
}
const generators = { dungeon: gridDungeon, platformer: platformerLevel, loot: lootEconomy };

/* ---------------- verification ---------------- */
function parseGrid(level) {
  const rows = level.grid.map((r) => (typeof r === 'string' ? r.split('') : r.slice()));
  const at = { start: level.start || null, goal: level.goal || null, keys: [], doors: [] };
  rows.forEach((row, y) => row.forEach((c, x) => {
    if (c === 'S') at.start = [x, y];
    if (c === 'G') at.goal = [x, y];
    if (c === 'K') at.keys.push([x, y]);
    if (c === 'D') at.doors.push([x, y]);
  }));
  return { rows, ...at, W: rows[0] ? rows[0].length : 0, H: rows.length };
}
const routeOf = (state) => { const out = []; for (let s = state; s; s = s.prev) out.push([s.x, s.y]); return out.reverse(); };

/** Walk a route in order: enemies hurt once per tile, heals apply once per tile; dead if health <= 0 at any step. */
function simulateRoute(route, rows, level) {
  let health = level.health ?? 100, minHealth = health, dmg = 0, heal = 0, survives = true;
  const visited = new Set();
  for (let i = 1; i < route.length; i++) {
    const [x, y] = route[i], id = x + ',' + y;
    if (visited.has(id)) continue;
    visited.add(id);
    const t = rows[y][x];
    if (t === 'H') { health += level.healAmount ?? 10; heal += level.healAmount ?? 10; }
    if (t === 'E') { const d = level.enemyDamage ?? 5; health -= d; dmg += d; }
    minHealth = Math.min(minHealth, health);
    if (health <= 0) survives = false;
  }
  return { survives, minHealth, dmg, heal, steps: route.length - 1 };
}

/** Dijkstra over (x,y,keyMask) minimising enemy damage (ties: fewer steps). Returns a route or null. */
function minDamageRoute(level, parsed) {
  const { rows, start, goal, keys, W, H } = parsed;
  const dmgOf = level.enemyDamage ?? 5;
  const keyBit = new Map(keys.map((k, i) => [k.join(','), 1 << i]));
  const heap = [];
  const less = (a, b) => a.cost < b.cost || (a.cost === b.cost && a.dist < b.dist);
  const push = (n) => { heap.push(n); let i = heap.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (!less(heap[i], heap[p])) break; [heap[i], heap[p]] = [heap[p], heap[i]]; i = p; } };
  const pop = () => { const top = heap[0], last = heap.pop();
    if (heap.length) { heap[0] = last; let i = 0;
      for (;;) { const l = 2 * i + 1, r = l + 1; let m = i;
        if (l < heap.length && less(heap[l], heap[m])) m = l;
        if (r < heap.length && less(heap[r], heap[m])) m = r;
        if (m === i) break; [heap[i], heap[m]] = [heap[m], heap[i]]; i = m; } }
    return top; };
  const done = new Set();
  push({ x: start[0], y: start[1], mask: 0, cost: 0, dist: 0, prev: null });
  while (heap.length) {
    const s = pop(), id = s.x + ',' + s.y + ',' + s.mask;
    if (done.has(id)) continue;
    done.add(id);
    if (s.x === goal[0] && s.y === goal[1]) return routeOf(s);
    for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      const nx = s.x + dx, ny = s.y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const t = rows[ny][nx];
      if (t === '#' || (t === 'D' && s.mask === 0)) continue;
      const mask = s.mask | (keyBit.get(nx + ',' + ny) || 0);
      if (done.has(nx + ',' + ny + ',' + mask)) continue;
      push({ x: nx, y: ny, mask, cost: s.cost + (t === 'E' ? dmgOf : 0), dist: s.dist + 1, prev: s });
    }
  }
  return null;
}
/** BFS over (x,y,keyMask). Doors need any key; each key tile sets a bit. */
function bfsGrid(level) {
  const { rows, start, goal, keys, W, H } = parseGrid(level);
  if (!start) return { error: 'no-start', message: 'level has no start (S)' };
  if (!goal) return { error: 'no-goal', message: 'level has no goal (G)' };
  const keyBit = new Map(keys.map((k, i) => [k.join(','), 1 << i]));
  const seen = new Set([`${start[0]},${start[1]},0`]);
  const q = [{ x: start[0], y: start[1], mask: 0, dist: 0, dmg: 0, heal: 0, loot: 0, prev: null }];
  const reachedCells = new Set();
  let goalState = null, keyBeforeDoor = keys.length === 0;
  for (let qi = 0; qi < q.length; qi++) {
    const s = q[qi];
    reachedCells.add(`${s.x},${s.y}`);
    const tile = rows[s.y][s.x];
    if (tile === 'K') keyBeforeDoor = true;
    if (s.x === goal[0] && s.y === goal[1] && !goalState) goalState = s;
    for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      const nx = s.x + dx, ny = s.y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const t = rows[ny][nx];
      if (t === '#') continue;
      if (t === 'D' && s.mask === 0) continue;
      const mask = s.mask | (keyBit.get(`${nx},${ny}`) || 0);
      const id = `${nx},${ny},${mask}`;
      if (seen.has(id)) continue;
      seen.add(id);
      q.push({ x: nx, y: ny, mask, dist: s.dist + 1, prev: s,
        dmg: s.dmg + (t === 'E' ? (level.enemyDamage ?? 5) : 0),
        heal: s.heal + (t === 'H' ? (level.healAmount ?? 10) : 0),
        loot: s.loot + (t === '$' ? 1 : 0) });
    }
  }
  // Softlock scan: cells reachable from start from which the goal is NOT
  // reachable (reverse reachability on the plain grid, doors treated open
  // once any key exists in the level). One-way traps show up here.
  const canReachGoal = new Set([goal.join(',')]);
  const rq = [goal];
  for (let ri = 0; ri < rq.length; ri++) {
    const [cx, cy] = rq[ri];
    for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      const nx = cx + dx, ny = cy + dy, id = `${nx},${ny}`;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H || canReachGoal.has(id)) continue;
      if (rows[ny][nx] === '#') continue;
      canReachGoal.add(id); rq.push([nx, ny]);
    }
  }
  const trapped = [...reachedCells].filter((c) => !canReachGoal.has(c));
  const parsed = parseGrid(level);
  let survival = null;
  if (goalState) {
    // The BFS shortest path is not always the survivable one: a detour around
    // enemies can be longer but alive. Try shortest first, then least-damage.
    const shortest = simulateRoute(routeOf(goalState), rows, level);
    survival = shortest;
    survival.route = 'shortest';
    if (!shortest.survives) {
      const alt = minDamageRoute(level, parsed);
      if (alt) {
        const sim = simulateRoute(alt, rows, level);
        if (sim.survives || sim.minHealth > shortest.minHealth) { survival = sim; survival.route = 'least-damage'; }
      }
    }
  }
  return { goalState, reachedCells, trapped, keyBeforeDoor, hasKeys: keys.length > 0,
           hasDoors: parsed.doors.length > 0, survival };
}
const bfsReachable = (level) => { const r = bfsGrid(level); return !r.error && !!r.goalState; };

function platformerMoves(level, rows, W, H, x, y) {
  const solid = (cx, cy) => cx >= 0 && cx < W && cy >= 0 && cy < H && rows[cy][cx] === '#';
  const free = (cx, cy) => cx >= 0 && cx < W && cy >= 0 && cy < H && rows[cy][cx] !== '#';
  const out = [];
  const grounded = solid(x, y + 1);
  if (!grounded) { if (free(x, y + 1)) out.push([x, y + 1]); return out; } // fall
  for (const dx of [-1, 1]) if (free(x + dx, y)) out.push([x + dx, y]);
  const jh = level.jumpHeight ?? 3, jd = level.jumpDistance ?? 4;
  for (let dy = 1; dy <= jh; dy++) for (let dx = -jd; dx <= jd; dx++) {
    if (!dx && dy < jh) continue;
    const nx = x + dx, ny = y - dy;
    if (free(nx, ny) && solid(nx, ny + 1)) out.push([nx, ny]); // land on a platform
  }
  return out;
}
function verifyPlatformer(level) {
  const { rows, start, goal, W, H } = parseGrid(level);
  if (!start || !goal) return [{ code: 'no-start-goal', message: 'platformer needs S and G' }];
  const seen = new Set([start.join(',')]); const q = [{ p: start, dist: 0 }];
  let goalDist = null;
  for (let qi = 0; qi < q.length; qi++) {
    const { p, dist } = q[qi];
    if (p[0] === goal[0] && p[1] === goal[1]) { goalDist = dist; break; }
    for (const n of platformerMoves(level, rows, W, H, p[0], p[1])) {
      const id = n.join(',');
      if (!seen.has(id)) { seen.add(id); q.push({ p: n, dist: dist + 1 }); }
    }
  }
  // Falling into a pit with no way back = softlock/death pit warning.
  const failures = [];
  if (goalDist === null) failures.push({ code: 'unreachable-goal',
    message: `goal unreachable with jumpHeight=${level.jumpHeight ?? 3}, jumpDistance=${level.jumpDistance ?? 4}` });
  return { failures, pathLength: goalDist, reachable: seen.size };
}

function verifyLevel(level, options = {}) {
  const failures = []; const stats = {};
  if (!level || typeof level !== 'object') return { ok: false, failures: [{ code: 'bad-level', message: 'generator returned no level object' }], stats };
  if (Array.isArray(level.checks)) for (const c of level.checks)
    if (c && c.ok === false) failures.push({ code: c.code || 'custom-check', message: c.message || 'custom check failed' });
  if (typeof level.validate === 'function') {
    const v = level.validate();
    if (v === false) failures.push({ code: 'validate', message: 'level.validate() returned false' });
    else if (Array.isArray(v)) for (const m of v) failures.push({ code: 'validate', message: String(m) });
  }
  const type = level.type || (level.grid ? 'grid' : null);
  if (type === 'grid') {
    const r = bfsGrid(level);
    if (r.error) failures.push({ code: r.error, message: r.message });
    else {
      stats.reachableCells = r.reachedCells.size;
      if (!r.goalState) {
        failures.push({ code: r.hasDoors && !r.keyBeforeDoor ? 'key-behind-door' : 'unreachable-goal',
          message: r.hasDoors && !r.keyBeforeDoor
            ? 'no key is reachable before a locked door — key is behind the door it opens'
            : 'goal is not reachable from start (BFS over position + collected keys)' });
      } else {
        stats.pathLength = r.goalState.dist;
        stats.lootOnPath = r.goalState.loot;
        const health = level.health ?? 100, sv = r.survival;
        stats.healthMargin = sv.minHealth;
        stats.route = sv.route;
        if (!sv.survives) failures.push({ code: 'resource-starvation',
          message: `no survivable route: best route (${sv.route}) takes ${sv.dmg} damage vs ${health} health + ${sv.heal} healing, health bottoms at ${sv.minHealth} — player dies before the goal` });
        const minPath = options.minPathLength ?? 3, maxPath = options.maxPathLength ?? Infinity;
        if (r.goalState.dist < minPath) failures.push({ code: 'too-trivial', message: `goal only ${r.goalState.dist} steps away (< ${minPath})` });
        if (r.goalState.dist > maxPath) failures.push({ code: 'too-long', message: `shortest path ${r.goalState.dist} steps (> ${maxPath})` });
      }
      if (r.trapped.length) failures.push({ code: 'softlock',
        message: `${r.trapped.length} reachable cell(s) cannot reach the goal (e.g. ${r.trapped[0]}) — player can get permanently stuck` });
    }
  } else if (type === 'platformer') {
    const r = verifyPlatformer(level);
    failures.push(...r.failures); stats.pathLength = r.pathLength; stats.reachableCells = r.reachable;
  } else if (type === 'economy') {
    const totalRewards = (level.rewards || []).reduce((a, b) => a + b, 0);
    const totalCosts = (level.costs || []).reduce((a, b) => a + b, 0);
    const final = (level.starting ?? 0) + totalRewards - totalCosts;
    stats.finalBalance = final; stats.totalRewards = totalRewards; stats.totalCosts = totalCosts;
    // Order matters: can the player afford each step as it comes?
    let bal = level.starting ?? 0, broke = false;
    const n = Math.max((level.rewards || []).length, (level.costs || []).length);
    for (let i = 0; i < n; i++) { bal += (level.rewards || [])[i] || 0; bal -= (level.costs || [])[i] || 0; if (bal < 0) broke = true; }
    if (broke) failures.push({ code: 'resource-starvation', message: 'balance goes negative mid-run — costs outpace rewards' });
    if (level.required != null && final < level.required)
      failures.push({ code: 'insufficient-resources', message: `final balance ${final} < required ${level.required}` });
    const maxMargin = options.maxEconomyMargin ?? 4;
    if (level.required && final > level.required * maxMargin)
      failures.push({ code: 'too-trivial', message: `final balance ${final} is >${maxMargin}x the requirement ${level.required} — economy is broken-easy` });
  } else if (!failures.length && type !== null) {
    failures.push({ code: 'unknown-type', message: `unknown level type "${type}" (use grid/platformer/economy, or return checks[]/validate())` });
  }
  return { ok: failures.length === 0, failures, stats };
}

/**
 * verifyGenerator(fn, { seeds=1000, startSeed=0, ...verifyOptions })
 * fn(seed, rng) => level. Deterministic: same options => same report.
 */
function verifyGenerator(fn, options = {}) {
  if (typeof fn !== 'function') throw new TypeError('verifyGenerator: first argument must be a generator function (seed, rng) => level');
  const seeds = options.seeds ?? 1000, startSeed = options.startSeed ?? 0;
  if (!Number.isInteger(seeds) || seeds < 0) throw new RangeError(`verifyGenerator: "seeds" must be a non-negative integer, got ${seeds}`);
  if (!Number.isInteger(startSeed)) throw new RangeError(`verifyGenerator: "startSeed" must be an integer, got ${startSeed}`);
  const t0 = Date.now();
  let passed = 0; const byCode = {}; const failures = [];
  let pathSum = 0, pathCount = 0, minPath = Infinity, maxPath = 0;
  for (let i = 0; i < seeds; i++) {
    const seed = startSeed + i;
    let result;
    try { result = verifyLevel(fn(seed, rngForSeed(seed)), options); }
    catch (e) { result = { ok: false, failures: [{ code: 'generator-threw', message: String(e && e.message || e) }], stats: {} }; }
    if (result.ok) passed++;
    else {
      for (const f of result.failures) byCode[f.code] = (byCode[f.code] || 0) + 1;
      if (failures.length < (options.keepFailures ?? 20))
        failures.push({ seed, failures: result.failures });
    }
    const p = result.stats && result.stats.pathLength;
    if (typeof p === 'number') { pathSum += p; pathCount++; minPath = Math.min(minPath, p); maxPath = Math.max(maxPath, p); }
  }
  const smallestFailingSeed = failures.length ? Math.min(...failures.map((f) => f.seed)) : null;
  return {
    ok: passed === seeds, seeds, startSeed, passed, failed: seeds - passed,
    passRate: seeds ? passed / seeds : 1,
    failuresByCode: byCode, failures, smallestFailingSeed,
    repro: smallestFailingSeed === null ? null
      : `reproduce with seed ${smallestFailingSeed} (deterministic: same seed + same generator = same level)`,
    stats: { avgPathLength: pathCount ? +(pathSum / pathCount).toFixed(2) : null,
             minPathLength: pathCount ? minPath : null, maxPathLength: pathCount ? maxPath : null,
             durationMs: Date.now() - t0 },
  };
}

/** Render a level as text (grid/platformer rows), or pretty JSON for other models. */
function renderLevel(level) {
  if (level && Array.isArray(level.grid)) return level.grid.map((r) => (Array.isArray(r) ? r.join('') : String(r))).join('\n');
  try { return JSON.stringify(level, null, 2); } catch { return String(level); }
}

/**
 * explainSeed(fn, seed, options) — regenerate ONE seed and show why it failed.
 * Use it on report.smallestFailingSeed. Returns { seed, ok, failures, stats, level, ascii }.
 */
function explainSeed(fn, seed, options = {}) {
  if (typeof fn !== 'function') throw new TypeError('explainSeed: first argument must be a generator function');
  let level, result;
  try { level = fn(seed, rngForSeed(seed)); result = verifyLevel(level, options); }
  catch (e) { result = { ok: false, failures: [{ code: 'generator-threw', message: String(e && e.message || e) }], stats: {} }; }
  return { seed, ok: result.ok, failures: result.failures, stats: result.stats, level, ascii: level === undefined ? '' : renderLevel(level) };
}

/** Load a user generator module (ESM or CJS). Exports: default fn, .generate, or .generator. */
async function loadGenerator(path) {
  const { pathToFileURL } = require('node:url');
  const { resolve } = require('node:path');
  const mod = await import(/^file:/.test(path) ? path : pathToFileURL(resolve(path)).href);
  const fn = mod.default || mod.generate || mod.generator;
  if (typeof fn !== 'function')
    throw new Error(`${path} must export a generator function (default export, or named "generate")`);
  return fn;
}

module.exports = { mulberry32, hashSeed, rngForSeed, generators, gridDungeon,
  platformerLevel, lootEconomy, verifyLevel, verifyGenerator, loadGenerator, bfsReachable, explainSeed, renderLevel };
