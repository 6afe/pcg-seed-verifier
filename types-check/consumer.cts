import { verifyGenerator, type Report } from 'pcg-seed-verifier';
const r: Report = verifyGenerator(() => ({ type: 'economy', rewards: [1] }), { seeds: 3 });
export const n: number = r.passed;
