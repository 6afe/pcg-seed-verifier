// Your own generator: export (seed, rng) => level. rng is deterministic per seed.
export default function myDungeon(seed, rng) {
  const W = 15, H = 9, g = [];
  for (let y = 0; y < H; y++) { g.push([]); for (let x = 0; x < W; x++)
    g[y].push(x === 0 || y === 0 || x === W - 1 || y === H - 1 ? '#' : (rng() < 0.18 ? '#' : '.')); }
  g[1][1] = 'S'; g[H - 2][W - 2] = 'G';
  // Carve an L-shaped guaranteed path so most seeds pass.
  for (let x = 1; x < W - 1; x++) if (g[1][x] === '#') g[1][x] = '.';
  for (let y = 1; y < H - 1; y++) if (g[y][W - 2] === '#') g[y][W - 2] = '.';
  return { type: 'grid', grid: g.map(r => r.join('')) };
}
