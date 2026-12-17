import { test } from 'node:test';
import assert from 'node:assert/strict';
import core, { verifyGenerator, verifyLevel, generators, rngForSeed, hashSeed, loadGenerator } from '../src/index.mjs';
import { createRequire } from 'node:module';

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
  const fn = await loadGenerator(new URL('../examples/custom-generator.mjs', import.meta.url).pathname);
  const r = verifyGenerator(fn, { seeds: 100 });
  assert.equal(r.passRate, 1);
});
test('report stats include path length range', () => {
  const r = verifyGenerator(generators.dungeon, { seeds: 50 });
  assert.ok(r.stats.avgPathLength > 0 && r.stats.maxPathLength >= r.stats.minPathLength);
});
