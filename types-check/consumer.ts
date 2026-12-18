import verifier, { verifyGenerator, explainSeed, type Generator, type Report } from 'pcg-seed-verifier';
const gen: Generator = (seed, rng) => ({ type: 'grid', grid: ['###', '#SG#'], health: seed + rng() });
const r: Report = verifyGenerator(gen, { seeds: 10, minPathLength: 2 });
const code: string | undefined = r.failures[0]?.failures[0]?.code;
const e = explainSeed(gen, 1);
const asc: string = e.ascii;
verifier.generators.dungeon(1);
// @ts-expect-error seeds must be a number
verifyGenerator(gen, { seeds: 'x' });
export { code, asc };
