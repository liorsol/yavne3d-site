// node web/signs.test.mjs: cells must stay inside the picture and never overlap
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('./signs.js', import.meta.url), 'utf8').match(/export (function pack[\s\S]*?\n})/)[1];
const pack = new Function(`const GAP = 4; return ${src}`)();
const cells = Array.from({ length: 60 }, (_, i) => ({ w: 40 + i * 37 % 300, h: 10 + i * 53 % 90 })), height = pack(cells, 512);
for (const a of cells) {
  assert(a.x + a.w <= 512 && a.y + a.h <= height);
  for (const b of cells) assert(a === b || a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y);
}
console.log('ok');
