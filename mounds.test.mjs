// node web/mounds.test.mjs — the hill under the water tower: flat top, nothing outside its foot, no step between the two
import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('./stream.js', import.meta.url), 'utf8').match(/^const segs[\s\S]*?(?=^export function createStream)/m)[0].replace('export ', '');
const moundAt = new Function(src + 'return moundAt')();
const { mounds } = JSON.parse(readFileSync(new URL('./data/sites.json', import.meta.url)));
for (const m of mounds) {
  const xs = m.foot.map(p => p[0]), zs = m.foot.map(p => p[1]), z = (Math.min(...zs) + Math.max(...zs)) / 2;
  let prev = moundAt(m, Math.min(...xs) - 5, z), max = 0;
  assert.equal(prev, 0);
  for (let x = Math.min(...xs) - 5; x <= Math.max(...xs) + 5; x += .25) { const h = moundAt(m, x, z); assert.ok(h >= 0 && h <= m.rise && Math.abs(h - prev) < .6, `jump at ${x},${z}`); prev = h; max = Math.max(max, h); }
  assert.equal(prev, 0); assert.ok(max > 0);
}
console.log(mounds.length, 'mounds ok');
