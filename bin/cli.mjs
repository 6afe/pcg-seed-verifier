#!/usr/bin/env node
import core from '../src/core.cjs';
const { generators, verifyGenerator, loadGenerator } = core;
const HELP = `pcg-verify — prove your procedural generator can't ship a broken seed

Usage:
  pcg-verify verify [--demo dungeon|platformer|loot] [--generator <file>]
                    [--seeds N] [--start-seed N] [--json]

Runs N deterministic seeds through a generator and verifies each level:
completability (BFS start→goal, key before door), softlocks (reachable cells
that can't reach the goal), resource sufficiency (damage vs health+healing,
economy balance), and difficulty bounds (path length / economy margin).

Your generator module (ESM or CJS) exports a function (seed, rng) => level:
  grid:      { type:'grid', grid:['###','#S#','#G#','###'], health, enemyDamage, healAmount }
             tiles: # wall . floor S start G goal K key D door E enemy H heal $ loot
  platformer:{ type:'platformer', grid:[...], jumpHeight, jumpDistance }
  economy:   { type:'economy', starting, rewards:[...], costs:[...], required }
  custom:    return { checks:[{ok,code,message}] } and/or validate()

Exit code: 0 if every seed passes, 1 otherwise. Smallest failing seed = repro.
Example: pcg-verify verify --demo dungeon --seeds 5000`;

const argv = process.argv.slice(2);
if (!argv.length || argv[0] === '--help' || argv[0] === '-h') { console.log(HELP); process.exit(0); }
if (argv[0] !== 'verify') { console.error(`Unknown command "${argv[0]}"\n\n${HELP}`); process.exit(2); }
const opts = { seeds: 1000, startSeed: 0, demo: 'dungeon', json: false };
for (let i = 1; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--json') opts.json = true;
  else if (a === '--seeds') opts.seeds = Number(argv[++i]);
  else if (a === '--start-seed') opts.startSeed = Number(argv[++i]);
  else if (a === '--demo') opts.demo = argv[++i];
  else if (a === '--generator') opts.generator = argv[++i];
  else { console.error(`Unknown flag ${a}`); process.exit(2); }
}
let fn, label;
try {
  if (opts.generator) { fn = await loadGenerator(opts.generator); label = opts.generator; }
  else if (generators[opts.demo]) { fn = generators[opts.demo]; label = `demo:${opts.demo}`; }
  else { console.error(`Unknown demo "${opts.demo}" (dungeon|platformer|loot)`); process.exit(2); }
} catch (e) { console.error(`✗ ${e.message}`); process.exit(2); }

const report = verifyGenerator(fn, opts);
if (opts.json) console.log(JSON.stringify({ generator: label, ...report }, null, 2));
else {
  console.log(`${label}: ${report.passed}/${report.seeds} seeds passed (${(report.passRate * 100).toFixed(2)}%) in ${report.stats.durationMs}ms`);
  if (report.stats.avgPathLength !== null)
    console.log(`path length: avg ${report.stats.avgPathLength}, min ${report.stats.minPathLength}, max ${report.stats.maxPathLength}`);
  if (!report.ok) {
    console.log('failures by code:', Object.entries(report.failuresByCode).map(([k, v]) => `${k}×${v}`).join(', '));
    for (const f of report.failures.slice(0, 5))
      console.log(`  seed ${f.seed}: ${f.failures.map((x) => `[${x.code}] ${x.message}`).join('; ')}`);
    console.log(`smallest failing seed: ${report.smallestFailingSeed} — ${report.repro}`);
  }
  console.log(report.ok ? 'PASS — every seed is completable.' : 'FAIL — broken seeds exist; fix the generator, not the seeds.');
}
process.exit(report.ok ? 0 : 1);
