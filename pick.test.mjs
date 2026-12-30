// node web/pick.test.mjs: a ray takes the first building, the ground hides what is behind it
import assert from 'node:assert';
import { solids, pick, hider, nearestStreet } from './pick.js';
const box = (x, h = 10) => ({ r: [[x * 10, -50, x * 10 + 100, -50, x * 10 + 100, 50, x * 10, 50]], y: 0, h });
const list = solids({ buildings: [box(20), box(50, 30), { ...box(0), h: -1e4 }] }), flat = () => 0, unit = v => v.map(e => e / Math.hypot(...v));
assert.deepStrictEqual(pick(list, flat, [0, 5, 0], [1, 0, 0]), { building: 0 });
assert.deepStrictEqual(pick(list, flat, [0, 20, 0], [1, 0, 0]), { building: 1 });   // over the first one
assert.deepStrictEqual(pick(list, flat, [25, 100, 0], [0, -1, 0]), { building: 0 });   // from above, on the roof
assert.strictEqual(pick(list, flat, [0, 40, 0], [1, 0, 0]), null);
const hit = pick(list, flat, [0, 10, 100], unit([0, -1, -1]));
assert(Math.abs(hit.ground[1] - 90) < .1 && hit.ground[0] === 0);
assert(pick(list, x => x > 5 && x < 15 ? 20 : 0, [0, 5, 0], [1, 0, 0]).ground);   // a hill in front
const hidden = hider(list);
assert(hidden([0, 5, 0], [40, 5, 0]));   // behind the first building
assert(!hidden([0, 5, 0], [25, 5, 0]));   // inside it: its own name
assert(!hidden([0, 5, 0], [15, 5, 0]) && !hidden([0, 40, 0], [40, 35, 0]));   // before it, over it
const roads = [{ n: 'א', w: 6, l: [0, 0, 1000, 0] }, { n: 'ב', w: 6, l: [0, 200, 1000, 200] }];
assert.strictEqual(nearestStreet(roads, 50, 5, 4), 'א');
assert.strictEqual(nearestStreet(roads, 50, 10, 2), null);
console.log('ok');
