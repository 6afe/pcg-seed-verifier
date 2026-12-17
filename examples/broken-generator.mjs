// Intentionally broken: the key is behind the door it opens, on every seed.
// Run: pcg-verify verify --generator examples/broken-generator.mjs --seeds 100
export default function broken() {
  return { type: 'grid', grid: [
    '#########',
    '#S..D.KG#',
    '#########',
  ] };
}
