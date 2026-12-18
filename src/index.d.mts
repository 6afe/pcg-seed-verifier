export type Rng = () => number;
export type Cell = [x: number, y: number];

export interface GridLevel {
  type?: 'grid';
  /** Rows of tiles: # wall . floor S start G goal K key D door E enemy H heal $ loot */
  grid: Array<string | string[]>;
  start?: Cell;
  goal?: Cell;
  health?: number;
  enemyDamage?: number;
  healAmount?: number;
}
export interface PlatformerLevel {
  type: 'platformer';
  grid: Array<string | string[]>;
  jumpHeight?: number;
  jumpDistance?: number;
}
export interface EconomyLevel {
  type: 'economy';
  starting?: number;
  rewards?: number[];
  costs?: number[];
  required?: number;
}
export interface Check { ok: boolean; code?: string; message?: string }
export interface CustomLevel {
  type?: string;
  checks?: Check[];
  validate?: () => boolean | string[] | void;
  [key: string]: unknown;
}
export type Level = GridLevel | PlatformerLevel | EconomyLevel | CustomLevel;
export type Generator = (seed: number, rng: Rng) => Level;

export interface VerifyOptions {
  /** Minimum shortest-path length for grid levels (default 3). */
  minPathLength?: number;
  maxPathLength?: number;
  /** Economy: flag levels whose final balance exceeds required × this (default 4). */
  maxEconomyMargin?: number;
}
export interface VerifyGeneratorOptions extends VerifyOptions {
  seeds?: number;
  startSeed?: number;
  /** How many failing seeds to keep in report.failures (default 20). */
  keepFailures?: number;
}
export interface Failure { code: string; message: string }
export interface LevelStats {
  pathLength?: number;
  reachableCells?: number;
  lootOnPath?: number;
  /** Lowest health reached on the chosen route (grid levels). */
  healthMargin?: number;
  /** Which route was checked for survival: 'shortest' or 'least-damage'. */
  route?: 'shortest' | 'least-damage';
  finalBalance?: number;
  totalRewards?: number;
  totalCosts?: number;
}
export interface LevelResult { ok: boolean; failures: Failure[]; stats: LevelStats }
export interface Report {
  ok: boolean;
  seeds: number;
  startSeed: number;
  passed: number;
  failed: number;
  passRate: number;
  failuresByCode: Record<string, number>;
  failures: Array<{ seed: number; failures: Failure[] }>;
  smallestFailingSeed: number | null;
  repro: string | null;
  stats: { avgPathLength: number | null; minPathLength: number | null; maxPathLength: number | null; durationMs: number };
}
export interface SeedExplanation extends LevelResult {
  seed: number | string;
  level: Level | undefined;
  /** Level rendered as text (grid rows) or JSON. */
  ascii: string;
}

export function verifyGenerator(fn: Generator, options?: VerifyGeneratorOptions): Report;
export function verifyLevel(level: Level, options?: VerifyOptions): LevelResult;
export function explainSeed(fn: Generator, seed: number | string, options?: VerifyOptions): SeedExplanation;
export function renderLevel(level: Level): string;
export function loadGenerator(path: string): Promise<Generator>;
export function bfsReachable(level: GridLevel): boolean;
export function mulberry32(seed: number): Rng;
export function hashSeed(seed: number | string): number;
export function rngForSeed(seed: number | string): Rng;
export const generators: { dungeon: (seed: number, rng?: Rng) => Level; platformer: (seed: number, rng?: Rng) => Level; loot: (seed: number, rng?: Rng) => Level };
export function gridDungeon(seed: number, rng?: Rng): GridLevel;
export function platformerLevel(seed: number, rng?: Rng): PlatformerLevel;
export function lootEconomy(seed: number, rng?: Rng): EconomyLevel;

declare const _default: {
  verifyGenerator: typeof verifyGenerator; verifyLevel: typeof verifyLevel; explainSeed: typeof explainSeed;
  renderLevel: typeof renderLevel; loadGenerator: typeof loadGenerator; bfsReachable: typeof bfsReachable;
  mulberry32: typeof mulberry32; hashSeed: typeof hashSeed; rngForSeed: typeof rngForSeed;
  generators: typeof generators; gridDungeon: typeof gridDungeon; platformerLevel: typeof platformerLevel; lootEconomy: typeof lootEconomy;
};
export default _default;
