// Picking maths and street lookup: no imports, so that node can test it (pick.test.mjs).
export function inRing(x, z, p) {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [ax, az] = p[i], [bx, bz] = p[j];
    if (az > z !== bz > z && x < (bx - ax) * (z - az) / (bz - az) + ax) c = !c;
  }
  return c;
}
const pairs = r => { const o = []; for (let i = 0; i < r.length; i += 2) o.push([r[i] / 10, r[i + 1] / 10]); return o; };

// the same solids the collider walks into: plan parts where there are any, else the footprint as one prism
export function solids(city) {
  const out = [];
  city.buildings.forEach((b, i) => {
    if (b.h < 0) return;   // a shade sail that was read as a building
    const list = b.d && !b.own
      ? [...b.d.parts.map(p => [p.ring, b.y + p.y[0], b.y + p.y[1]]), ...(b.d.prisms || []).map(p => [p.ring, b.y + Math.min(...[p.y0].flat()), b.y + Math.max(...[p.y1].flat())])]
      : [[pairs(b.r[0]), b.y - 2, b.y + b.h]];
    for (const [ring, y0, y1] of list) {
      const xs = ring.map(p => p[0]), zs = ring.map(p => p[1]);
      out.push({ i, ring, y0, y1, lo: [Math.min(...xs), y0, Math.min(...zs)], hi: [Math.max(...xs), y1, Math.max(...zs)] });
    }
  });
  return out;
}

function boxHit(s, o, d, max) {
  let near = 0, far = max;
  for (let a = 0; a < 3; a++) {
    const p = (s.lo[a] - o[a]) / d[a], q = (s.hi[a] - o[a]) / d[a];   // d[a] = 0 gives infinities, which compare right
    near = Math.max(near, Math.min(p, q)); far = Math.min(far, Math.max(p, q));
  }
  return near <= far;
}

// distance along the ray to the walls or the roof of a prism, or max
export function rayPrism({ ring, y0, y1 }, [ox, oy, oz], [dx, dy, dz], max = Infinity) {
  let best = max;
  ring.forEach(([ax, az], i) => {
    const [bx, bz] = ring[(i + 1) % ring.length], ex = bx - ax, ez = bz - az, det = ex * dz - ez * dx;
    if (!det) return;
    const t = (ex * (az - oz) - ez * (ax - ox)) / det, u = (dx * (az - oz) - dz * (ax - ox)) / det, y = oy + dy * t;
    if (t > 0 && t < best && u >= 0 && u <= 1 && y >= y0 && y <= y1) best = t;
  });
  const t = (y1 - oy) / dy;
  if (t > 0 && t < best && inRing(ox + dx * t, oz + dz * t, ring)) best = t;
  return best;
}

// (eye, point) -> does a building stand between them? One that the point is in, or on, does not count: a place's name floats inside its own building
export function hider(list) {
  const all = new Map();
  for (const s of list) {
    const b = all.get(s.i);
    if (!b) all.set(s.i, { lo: [...s.lo], hi: [...s.hi], parts: [s] });
    else { b.parts.push(s); for (let a = 0; a < 3; a++) { b.lo[a] = Math.min(b.lo[a], s.lo[a]); b.hi[a] = Math.max(b.hi[a], s.hi[a]); } }
  }
  return (o, p) => {
    const v = p.map((e, a) => e - o[a]), L = Math.hypot(...v), d = v.map(e => e / L);
    for (const b of all.values())
      if (boxHit(b, o, d, L) && b.parts.some(s => boxHit(s, o, d, L) && rayPrism(s, o, d, L) < L) && !b.parts.some(s => inRing(p[0], p[2], s.ring))) return true;
    return false;
  };
}

export function rayGround(heightAt, [ox, oy, oz], [dx, dy, dz], max = 6000) {
  const under = t => oy + dy * t < heightAt(ox + dx * t, oz + dz * t);
  for (let a = 0, b = 2; a < max; a = b, b += Math.max(2, b * .02)) if (under(b)) {
    for (let k = 0; k < 12; k++) { const m = (a + b) / 2; if (under(m)) b = m; else a = m; }
    return b;
  }
  return null;
}

// o, d: ray with a unit direction -> {building} | {ground:[x,z]} | null
export function pick(list, heightAt, o, d) {
  const ground = rayGround(heightAt, o, d);
  let t = ground === null ? 6000 : ground + 1, building = null;
  for (const s of list) if (boxHit(s, o, d, t)) { const at = rayPrism(s, o, d, t); if (at < t) { t = at; building = s.i; } }
  if (building !== null) return { building };
  return ground === null ? null : { ground: [o[0] + d[0] * ground, o[2] + d[2] * ground] };
}

// nearest named street whose edge is within `reach` metres of the point
export function nearestStreet(roads, x, z, reach) {
  let best = reach, name = null;
  for (const r of roads) if (r.n && r.c !== 'rail') for (let i = 0; i + 3 < r.l.length; i += 2) {
    const ax = r.l[i] / 10, az = r.l[i + 1] / 10, ex = r.l[i + 2] / 10 - ax, ez = r.l[i + 3] / 10 - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)));
    const d = Math.hypot(x - ax - ex * t, z - az - ez * t) - r.w / 2;
    if (d < best) { best = d; name = r.n; }
  }
  return name;
}
export const streetName = n => /^(רחוב|שדרות|שד'|דרך|כביש|שביל|סמטת|כיכר|מחלף)/.test(n) ? n : 'רחוב ' + n;
