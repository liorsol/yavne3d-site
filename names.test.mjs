// node web/names.test.mjs: names are spaced out, joined across pieces and never upside down
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('./names.js', import.meta.url), 'utf8');
const place = new Function(`const EVERY = 200, APART = 130; return ${src.match(/export (function placeNames[\s\S]*?\n})/)[1]}`)();
const road = (n, ...l) => ({ n, w: 7, c: 'residential', l: l.map(v => v * 10) });
const roads = [road('a', 600, 0, 300, 0), road('a', 300, 0, 0, 0), road('a', 0, 8, 600, 8),   // two carriageways, drawn westwards
  road('b', 0, 100, 0, 700), road('c', 0, 900, 5, 900), road('d', 0, 1000, 18, 1000), road('d', 18, 1000, 36, 1000)];
const out = place(roads, () => 5), of = n => out.filter(o => o.n === n);
assert.strictEqual(of('a').length, 3);
assert.strictEqual(of('b').length, 3);
assert.strictEqual(of('c').length, 0);   // too short for the text
assert.strictEqual(of('d').length, 1);   // short pieces joined
for (const { pts } of out) { const a = pts[0], b = pts.at(-1); assert(b[0] > a[0] + 1 || b[1] < a[1]); }
console.log('ok');
