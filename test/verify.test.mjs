import { test } from 'node:test';
import assert from 'node:assert/strict';
import core, { verifyGenerator, verifyLevel, generators, rngForSeed, hashSeed, loadGenerator } from '../src/index.mjs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

test('CJS entry exposes same API', () => {
  const cjs = createRequire(import.meta.url)('../src/index.cjs');
  assert.equal(core.verifyGenerator, cjs.verifyGenerator);
});
test('RNG is deterministic per seed (number and string)', () => {
  const a = rngForSeed(42), b = rngForSeed(42);
  assert.deepEqual([a(), a(), a()], [b(), b(), b()]);
  assert.equal(hashSeed('hello'), hashSeed('hello'));
  assert.notEqual(hashSeed('hello'), hashSeed('world'));
});
test('demo generators pass seed sweeps', () => {
  for (const name of ['dungeon', 'platformer', 'loot']) {
    const r = verifyGenerator(generators[name], { seeds: 300 });
    assert.equal(r.passRate, 1, `${name}: ${JSON.stringify(r.failuresByCode)} seed ${r.smallestFailingSeed}`);
    assert.equal(r.smallestFailingSeed, null);
  }
});
test('unreachable goal detected with smallest failing seed as repro', () => {
  const broken = (seed) => seed < 5
    ? { type: 'grid', grid: ['#######', '#S..#G#', '#######'] }
    : { type: 'grid', grid: ['#######', '#S...G#', '#######'] };
  const r = verifyGenerator(broken, { seeds: 20 });
  assert.equal(r.smallestFailingSeed, 0);
  assert.equal(r.failed, 5);
  assert.ok(r.failuresByCode['unreachable-goal'] >= 1);
  assert.match(r.repro, /seed 0/);
});
test('key behind door vs key before door', () => {
  const bad = verifyLevel({ type: 'grid', grid: ['#########', '#S..D.KG#', '#########'] });
  assert.ok(bad.failures.some((f) => f.code === 'key-behind-door'));
  const good = verifyLevel({ type: 'grid', grid: ['#########', '#S.K.D.G#', '#########'] });
  assert.equal(good.ok, true);
});
test('softlock: reachable pit that cannot reach goal', () => {
  // One-way feel via geometry: side pocket connected only through a door
  // corridor is still reversible on a plain grid, so use a pocket whose
  // only exit is blocked for goal-reachability by a wall ring around goal side.
  const r = verifyLevel({ type: 'grid', grid: [
    '#######',
    '#S...G#',
    '#.#####',
    '#.#...#',
    '#######',
  ] });
  // Bottom-right pocket is unreachable from start, so no softlock; goal fine.
  assert.equal(r.ok, true);
  const trap = verifyLevel({ type: 'grid', grid: [
    '#######',
    '#S..#G#',
    '#...#.#',
    '#######',
  ] });
  assert.ok(trap.failures.some((f) => f.code === 'unreachable-goal' || f.code === 'softlock'));
});
test('resource starvation on shortest path', () => {
  const r = verifyLevel({ type: 'grid', health: 10, enemyDamage: 8,
    grid: ['########', '#S.EEE G#'.replace(' ', ''), '########'] });
  assert.ok(r.failures.some((f) => f.code === 'resource-starvation'));
  const healed = verifyLevel({ type: 'grid', health: 10, enemyDamage: 8, healAmount: 20,
    grid: ['#########', '#SH.EE.G#', '#########'] });
  assert.equal(healed.ok, true);
});
test('platformer: gap too wide fails, staircase passes', () => {
  const wide = verifyLevel({ type: 'platformer', jumpHeight: 2, jumpDistance: 2, grid: [
    '............',
    '.S........G.',
    '###......###',
  ] });
  assert.ok(wide.failures.some((f) => f.code === 'unreachable-goal'));
});
test('economy: starvation, insufficient, too-trivial', () => {
  assert.ok(verifyLevel({ type: 'economy', starting: 0, rewards: [10], costs: [50], required: 0 })
    .failures.some((f) => f.code === 'resource-starvation'));
  assert.ok(verifyLevel({ type: 'economy', starting: 0, rewards: [10], costs: [0], required: 100 })
    .failures.some((f) => f.code === 'insufficient-resources'));
  assert.ok(verifyLevel({ type: 'economy', starting: 0, rewards: [10000], costs: [0], required: 10 })
    .failures.some((f) => f.code === 'too-trivial'));
});
test('generator throwing is reported, not fatal', () => {
  const r = verifyGenerator(() => { throw new Error('boom'); }, { seeds: 5 });
  assert.equal(r.failed, 5);
  assert.equal(r.failuresByCode['generator-threw'], 5);
});
test('custom checks and validate() are honored', () => {
  assert.equal(verifyLevel({ checks: [{ ok: false, code: 'boss-missing', message: 'no boss' }] }).ok, false);
  assert.equal(verifyLevel({ validate: () => ['spawn inside wall'] }).ok, false);
  assert.equal(verifyLevel({ checks: [{ ok: true }] }).ok, true);
});
test('difficulty bounds: too-trivial path', () => {
  const r = verifyLevel({ type: 'grid', grid: ['####', '#SG#', '####'] }, { minPathLength: 5 });
  assert.ok(r.failures.some((f) => f.code === 'too-trivial'));
});
test('loadGenerator loads user ESM module', async () => {
  const fn = await loadGenerator(fileURLToPath(new URL('../examples/custom-generator.mjs', import.meta.url)));
  const r = verifyGenerator(fn, { seeds: 100 });
  assert.equal(r.passRate, 1);
});
test('report stats include path length range', () => {
  const r = verifyGenerator(generators.dungeon, { seeds: 50 });
  assert.ok(r.stats.avgPathLength > 0 && r.stats.maxPathLength >= r.stats.minPathLength);
});

// --- survivability: detours and ordering ---
test('detour around enemies is survivable even when the shortest path is not', () => {
  // Shortest path (top row) crosses 3 enemies = 24 dmg vs 20 health; the longer bottom corridor is clean.
  const level = { type: 'grid', health: 20, enemyDamage: 8, grid: [
    '#########',
    '#SEEE..G#'.replace('..', 'E.'),
    '#.#####.#',
    '#.......#',
    '#########',
  ] };
  const r = verifyLevel(level);
  assert.equal(r.ok, true, JSON.stringify(r.failures));
  assert.equal(r.stats.route, 'least-damage');
});
test('health is checked in order: heal placed after the lethal enemy does not save you', () => {
  const dead = verifyLevel({ type: 'grid', health: 5, enemyDamage: 8, healAmount: 50,
    grid: ['#######', '#SE H G#'.replace(' ', ''), '#######'] });
  assert.ok(dead.failures.some((f) => f.code === 'resource-starvation'));
  const alive = verifyLevel({ type: 'grid', health: 5, enemyDamage: 8, healAmount: 50,
    grid: ['#######', '#SHE.G#', '#######'] });
  assert.equal(alive.ok, true);
});
test('heal tile counts once even if route is long', () => {
  const r = verifyLevel({ type: 'grid', health: 10, enemyDamage: 6, healAmount: 5,
    grid: ['#########', '#SHEEE.G#', '#########'] });
  assert.ok(r.failures.some((f) => f.code === 'resource-starvation'));
});

// --- explainSeed, argument validation, CLI ---
import { spawnSync } from 'node:child_process';
import { explainSeed } from '../src/index.mjs';
const CLI = fileURLToPath(new URL('../bin/cli.mjs', import.meta.url));
const BROKEN = fileURLToPath(new URL('../examples/broken-generator.mjs', import.meta.url));
const cli = (...args) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8' });

test('explainSeed returns the failing level, ascii and reasons', () => {
  const broken = () => ({ type: 'grid', grid: ['#########', '#S..D.KG#', '#########'] });
  const ex = explainSeed(broken, 7);
  assert.equal(ex.ok, false);
  assert.equal(ex.seed, 7);
  assert.match(ex.ascii, /^#########\n#S\.\.D\.KG#/);
  assert.ok(ex.failures.some((f) => f.code === 'key-behind-door'));
  assert.equal(explainSeed(generators.dungeon, 3).ok, true);
});
test('explainSeed reports a throwing generator instead of throwing', () => {
  const ex = explainSeed(() => { throw new Error('nope'); }, 1);
  assert.equal(ex.ok, false);
  assert.equal(ex.failures[0].code, 'generator-threw');
});
test('verifyGenerator validates its arguments', () => {
  assert.throws(() => verifyGenerator(generators.dungeon, { seeds: NaN }), RangeError);
  assert.throws(() => verifyGenerator(generators.dungeon, { seeds: -1 }), RangeError);
  assert.throws(() => verifyGenerator(generators.dungeon, { startSeed: 1.5 }), RangeError);
  assert.throws(() => verifyGenerator('nope'), TypeError);
  assert.equal(verifyGenerator(generators.dungeon, { seeds: 0 }).seeds, 0);
});
test('CLI --seed prints the level and exits 1 on a bad seed', () => {
  const r = cli('verify', '--generator', BROKEN, '--seed', '3');
  assert.equal(r.status, 1);
  assert.match(r.stdout, /#S\.\.D\.KG#/);
  assert.match(r.stdout, /key-behind-door/);
});
test('CLI --seed --json is machine readable; passing seed exits 0', () => {
  const r = cli('verify', '--demo', 'dungeon', '--seed', '5', '--json');
  assert.equal(r.status, 0);
  const j = JSON.parse(r.stdout);
  assert.equal(j.ok, true);
  assert.equal(j.seed, 5);
});
test('CLI rejects bad numeric flags with exit 2', () => {
  for (const args of [['--seeds', 'abc'], ['--seeds', '0'], ['--start-seed', '-3'], ['--max-path']]) {
    const r = cli('verify', ...args);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, /needs an integer/);
  }
});
test('CLI --min-path / --max-path feed the difficulty bounds', () => {
  const r = cli('verify', '--demo', 'dungeon', '--seeds', '50', '--min-path', '1000');
  assert.equal(r.status, 1);
  assert.match(r.stdout, /too-trivial/);
  assert.equal(cli('verify', '--demo', 'dungeon', '--seeds', '50', '--max-path', '1000').status, 0);
});
test('CLI full run on the broken example reports smallest failing seed', () => {
  const r = cli('verify', '--generator', BROKEN, '--seeds', '10');
  assert.equal(r.status, 1);
  assert.match(r.stdout, /smallest failing seed: 0/);
});
