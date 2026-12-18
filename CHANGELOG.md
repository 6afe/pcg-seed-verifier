# Changelog

## 1.1.0 — 2026-12-17 (not yet published to npm)

### Added
- `explainSeed(fn, seed, options)` and `renderLevel(level)`: regenerate one seed and get its level as text plus the failure reasons.
- CLI `--seed S` prints that level and its failures (`--json` supported; exit 1 if the seed fails). Use it on the "smallest failing seed" from a report.
- CLI `--min-path N` / `--max-path N` (the difficulty bounds were API-only before).
- TypeScript declarations for ESM and CJS (`src/index.d.mts`, `src/index.d.cts`); `npm run check:types` type-checks sample consumers.

### Fixed
- `resource-starvation` no longer fires when a longer, survivable detour exists: the BFS shortest path is tried first, then the least-damage route (Dijkstra). Health is simulated in walking order (enemy hit once per tile, heal once per tile), so a heal placed after a lethal enemy no longer hides the death. `stats.healthMargin` is now the lowest health reached on the checked route (was final net health), and `stats.route` says which route was checked. This is still a heuristic over those two routes, not a proof over every possible route.
- `verifyGenerator` throws `RangeError`/`TypeError` for non-integer `seeds`/`startSeed` or a non-function generator (before, `seeds: NaN` produced an empty, misleading report). CLI flags reject bad numbers with exit code 2 (`--seeds abc` used to run zero seeds).
- BFS queues no longer use `Array.shift()` (quadratic on big maps).
- `loadGenerator` accepts `file://` URLs; the `loadGenerator` test now works on Windows (paths with spaces/drive letters).

## 1.0.0
- Initial release.
