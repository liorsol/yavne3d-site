import { moundAt } from './stream.js';

// Plots described element by element (build/plot.py -> data/sites.json): cut the generic pieces out, put the real ones in.
export function applySites(city, st, land, s) {
  for (const [k, n] of Object.entries(s.of)) if (n !== (k === 'trees' ? city.trees.length / 3 : st[k].length)) { console.warn('sites.json is older than streets.json: run build/details.py'); return; }
  for (const k of ['drive', 'walk', 'foot', 'kerb', 'wall', 'bays', 'court']) { const gone = new Set(s.drop[k]); st[k] = st[k].filter((_, i) => !gone.has(i)).concat(s.add[k]); }
  const gone = new Set(s.drop.trees);
  city.trees = city.trees.filter((_, i) => !gone.has(Math.floor(i / 3)));
  const dark = new Set(s.drop.lamps); city.lamps = city.lamps.filter((_, i) => !dark.has(i >> 1));
  st.bed = st.bed.filter((_, i) => !s.drop.bed.includes(i)).concat(s.add.bed);
  Object.assign(st, { surf: s.surf, plants: s.plants, props: s.props, marks: s.marks, sails: s.sails, channel: s.channel, mounds: s.mounds, decks: s.decks, cars: s.curb, nopark: new Set([...s.nopark, ...s.own]), own: new Set(s.own), paved: s.paved, round: st.round.filter((_, i) => !s.drop.round.includes(i)) });
  for (const i of s.hide || []) Object.assign(city.buildings[i], { own: 1, base: Infinity, h: -1e4 });   // shade sails and tents that were read as buildings
  for (const m of s.mounds || []) for (const b of city.buildings) { const r = b.r[0], n = r.length / 2; let x = 0, z = 0; for (let i = 0; i < n; i++) { x += r[2 * i] / 10 / n; z += r[2 * i + 1] / 10 / n; } b.y += moundAt(m, x, z); }
  for (const i of s.bridges || []) city.roads[i].hide = 1;   // drawn as decks
  const { x0, z0, px, w, data } = land;
  const fill = (r, f) => {   // scanline over the ground map, ring in dm
    const n = r.length, P = Array.from({ length: n / 2 }, (_, i) => [(r[2 * i] / 10 - x0) / px, (r[2 * i + 1] / 10 - z0) / px]), zs = P.map(p => p[1]);
    for (let j = Math.floor(Math.min(...zs)); j <= Math.max(...zs); j++) {
      const v = j + .5, X = [];
      P.forEach((a, i) => { const b = P[(i + 1) % P.length]; if (a[1] > v !== b[1] > v) X.push(a[0] + (v - a[1]) / (b[1] - a[1]) * (b[0] - a[0])); });
      X.sort((a, b) => a - b);
      for (let k = 0; k + 1 < X.length; k += 2) for (let i = Math.round(X[k]); i < Math.round(X[k + 1]); i++) data[j * w + i] = f(data[j * w + i]);
    }
  };
  for (const [c, r] of s.paint) fill(r, () => c);
  for (const r of s.hard) fill(r, v => v | 128);
}
