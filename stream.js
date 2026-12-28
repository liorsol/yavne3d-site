import * as THREE from 'three';
import { CHUNK, chunkOf, chunkOrigin } from './geo.js';
import * as T from './textures.js';

// A stream cut into the flat terrain (`channel` and `decks` of a plot, CONTRACT.md): the ground cells it touches get a fine grid,
// bridges span them, and heights stay one number per point: deck() is the bridge, height() what is under it.
const FADE = 4, N = 12, CELL = CHUNK / 32, UP = new THREE.Vector3(0, 1, 0);

function walkLine(l, step) {   // [[x,z]...] -> points every `step` metres with the unit normal and the distance along
  const P = []; let s = 0;
  for (let i = 0; i + 1 < l.length; i++) {
    const [ax, az] = l[i], [bx, bz] = l[i + 1], L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(L / step));
    for (let j = i ? 1 : 0; j <= n; j++) P.push({ x: ax + (bx - ax) * j / n, z: az + (bz - az) * j / n, s: s + L * j / n });
    s += L;
  }
  P.forEach((p, i) => { const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)], L = Math.hypot(b.x - a.x, b.z - a.z); p.nx = -(b.z - a.z) / L; p.nz = (b.x - a.x) / L; });
  return P;
}
const ramp = (P, d) => { for (let i = 1; i < P.length; i++) if (d <= P[i][0]) return P[i - 1][1] + (P[i][1] - P[i - 1][1]) * (d - P[i - 1][0]) / (P[i][0] - P[i - 1][0]); return 0; };

const segs = (x, z, l, closed) => { let best = 1e9; for (let i = 0; i + (closed ? 0 : 1) < l.length; i++) { const [ax, az] = l[i], [bx, bz] = l[(i + 1) % l.length], dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz))); best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t)); } return best; };
const inside = (x, z, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i][1] > z !== r[j][1] > z && x < (r[j][0] - r[i][0]) * (z - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };
// a hill the 20 m elevation grid is too coarse for: full `rise` inside `top`, nothing outside `foot`
export const moundAt = ({ foot, top, rise }, x, z) => {
  if (!inside(x, z, foot)) return 0;
  if (inside(x, z, top)) return rise;
  const a = segs(x, z, foot, true), t = a / (a + segs(x, z, top, true));
  return rise * t * t * (3 - 2 * t);
};

export function createStream(st, base) {
  const list = st.channel || [], mounds = st.mounds || [];
  if (!list.length && !mounds.length) return null;
  const [c0, r0] = chunkOf(0, 0), [X0, Z0] = chunkOrigin(c0, r0), cells = new Map(), ij = (x, z) => [Math.floor((x - X0) / CELL), Math.floor((z - Z0) / CELL)];
  for (const c of list) {
    const W = c.section[c.section.length - 1][0], relief = (x, z) => { const d = segs(x, z, c.line); return d >= W || !inside(x, z, c.within) ? 0 : ramp(c.section, d) * Math.min(1, segs(x, z, c.within, true) / FADE); };
    for (const p of walkLine(c.line, CELL / 2)) for (let o = -W - CELL; o <= W + CELL; o += CELL / 2) for (let q = -W - CELL; q <= W + CELL; q += CELL / 2) {
      const [i, j] = ij(p.x + o, p.z + q), k = i + ',' + j;
      if (cells.has(k)) continue;
      const h = new Float32Array((N + 1) ** 2), xa = X0 + i * CELL, za = Z0 + j * CELL; let any = false;
      for (let v = 0; v <= N; v++) for (let u = 0; u <= N; u++) { const d = relief(xa + u * CELL / N, za + v * CELL / N); any ||= d !== 0; h[v * (N + 1) + u] = base(xa + u * CELL / N, za + v * CELL / N) + d; }
      cells.set(k, any && { i, j, h });
    }
  }
  for (const m of mounds) {
    const X = m.foot.map(p => p[0]), Z = m.foot.map(p => p[1]), [i0, j0] = ij(Math.min(...X), Math.min(...Z)), [i1, j1] = ij(Math.max(...X), Math.max(...Z));
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const h = new Float32Array((N + 1) ** 2);
      for (let v = 0; v <= N; v++) for (let u = 0; u <= N; u++) { const x = X0 + (i + u / N) * CELL, z = Z0 + (j + v / N) * CELL; h[v * (N + 1) + u] = base(x, z) + moundAt(m, x, z); }
      cells.set(i + ',' + j, { i, j, h });
    }
  }
  const height = (x, z) => {
    const [i, j] = ij(x, z), c = cells.get(i + ',' + j);
    if (!c) return null;
    let u = ((x - X0) / CELL - i) * N, v = ((z - Z0) / CELL - j) * N; const a = Math.min(N - 1, u | 0), b = Math.min(N - 1, v | 0), k = b * (N + 1) + a, h = c.h; u -= a; v -= b;
    return (h[k] * (1 - u) + h[k + 1] * u) * (1 - v) + (h[k + N + 1] * (1 - u) + h[k + N + 2] * u) * v;
  };
  const decks = (st.decks || []).map(([kind, w, rise, a, b, runs]) => {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), tx = (b[0] - a[0]) / L, tz = (b[1] - a[1]) / L, stairs = kind === 'stairs', on = stairs ? (x, z) => height(x, z) ?? base(x, z) : base, ya = on(...a) + .06, yb = on(...b) + .06, y = stairs ? s => ya + (yb - ya) * runs.reduce((t, [p, q]) => t + Math.min(1, Math.max(0, (s - p) / (q - p))), 0) / runs.length : s => ya + (yb - ya) * s / L + rise * Math.sin(Math.PI * Math.min(1, Math.max(0, s / L)));
    return { kind, w, a, L, tx, tz, y, runs, climb: yb - ya, at: (s, o) => [a[0] + tx * s - tz * o, a[1] + tz * s + tx * o] };
  });
  const deck = (x, z) => { for (const d of decks) { const px = x - d.a[0], pz = z - d.a[1], s = px * d.tx + pz * d.tz; if (s >= 0 && s <= d.L && Math.abs(pz * d.tx - px * d.tz) <= d.w / 2) return d.y(s); } return null; };
  for (const d of decks) if (d.kind === 'stairs') for (const c of cells.values()) if (c) for (let k = 0; k < c.h.length; k++) {   // the slope meets the stairs
    const px = X0 + (c.i + k % (N + 1) / N) * CELL - d.a[0], pz = Z0 + (c.j + Math.floor(k / (N + 1)) / N) * CELL - d.a[1], s = px * d.tx + pz * d.tz, o = Math.abs(pz * d.tx - px * d.tz) - d.w / 2 - CELL / N;
    if (s > 0 && s < d.L && o < 5) { const t = Math.max(0, o / 5), e = d.y(s) - .16; c.h[k] = e + (c.h[k] - e) * t * t * (3 - 2 * t); }
  }
  const skip = (cx, cy, i, j) => !!cells.get((cx - c0) * 32 + i + ',' + ((cy - r0) * 32 + j));

  function draw(scene, ground) {
    const add = (g, m, cast) => { const o = new THREE.Mesh(g, m); o.receiveShadow = true; o.castShadow = cast; o.matrixAutoUpdate = false; scene.add(o); };
    const pos = [], nor = [], idx = [], n = new THREE.Vector3(), e = CELL / N;
    for (const c of cells.values()) if (c) {
      const k = pos.length / 3;
      for (let v = 0; v <= N; v++) for (let u = 0; u <= N; u++) {
        const x = X0 + c.i * CELL + u * e, z = Z0 + c.j * CELL + v * e, H = (a, b) => height(a, b) ?? base(a, b);
        pos.push(x, c.h[v * (N + 1) + u], z); n.set(H(x - e, z) - H(x + e, z), 2 * e, H(x, z - e) - H(x, z + e)).normalize(); nor.push(n.x, n.y, n.z);
        if (u < N && v < N) { const q = k + v * (N + 1) + u; idx.push(q, q + N + 1, q + 1, q + 1, q + N + 1, q + N + 2); }
      }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(pos.length / 3 * 2), 2)); g.setIndex(idx);
    add(g, ground, true);

    const soup = () => { const p = [], c = []; return { p, c, quad(a, b, d, f, col) { for (const v of [a, b, d, a, d, f]) { p.push(...v); c.push(col.r, col.g, col.b); } }, mesh(m, cast) { const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); q.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); q.computeVertexNormals(); add(q, m, cast); } }; };
    const C = h => new THREE.Color(h), bank = soup(), wet = soup(), body = soup(), steel = soup(), white = C('#e9ebea'), pale = C('#8f897c');
    for (const c of list) {
      const P = walkLine(c.line, 3).filter(p => segs(p.x, p.z, c.within, true) >= FADE), y = (p, d) => base(p.x, p.z) + d, V = (p, o, d) => [p.x + p.nx * o, y(p, d), p.z + p.nz * o], [w, deep, top, edge] = c.bed;   // half width of the floor, its depth, half width at the lip, depth there
      for (let i = 0; i + 1 < P.length; i++) { const p = P[i], q = P[i + 1];
        for (const s of [-1, 1]) for (const [o0, d0, o1, d1] of [[w - .6, deep - .1, top, edge], [top, edge, top, edge + .14], [top, edge + .14, top + .3, edge + .14], [top + .3, edge + .14, top + .35, edge - .4]]) bank.quad(V(p, s * o0, d0), V(p, s * o1, d1), V(q, s * o1, d1), V(q, s * o0, d0), pale);
        const wl = deep + c.water, ow = w + (top - w) * c.water / (edge - deep); wet.quad(V(p, -ow, wl), V(p, ow, wl), V(q, ow, wl), V(q, -ow, wl), C(0xffffff)); }
      for (const [p, s] of [[P[0], -1], [P[P.length - 1], 1]]) {   // the culvert it comes out of or goes into
        const w2 = { ...p, x: p.x + p.nz * s * .05, z: p.z - p.nx * s * .05 }; bank.quad(V(w2, -top - 1.6, deep), V(w2, top + 1.6, deep), V(w2, top + 1.6, .35), V(w2, -top - 1.6, .35), pale);
        const f = { ...p, x: p.x - p.nz * s * .03, z: p.z + p.nx * s * .03 }; for (const o of [-1, 1]) bank.quad(V(f, o * .2, deep), V(f, o * 2.5, deep), V(f, o * 2.5, deep + 2.3), V(f, o * .2, deep + 2.3), C('#0b0b0a'));
      }
      for (const t of c.weirs || []) { const p = P.reduce((a, b) => Math.hypot(b.x - t[0], b.z - t[1]) < Math.hypot(a.x - t[0], a.z - t[1]) ? b : a), o = { ...p, x: p.x + p.nz * .5, z: p.z - p.nx * .5 }, h = deep + c.water + .16, k = w + 1.2; bank.quad(V(p, -k, h), V(p, k, h), V(o, k, h), V(o, -k, h), pale); for (const u of [p, o]) bank.quad(V(u, -k, h), V(u, k, h), V(u, k, deep), V(u, -k, deep), pale); }
    }
    const box = (out, d, s0, s1, o0, o1, y0, y1, col) => {   // along a deck, following its curve
      const n = Math.max(1, Math.round((s1 - s0) / 3));
      for (let i = 0; i < n; i++) { const a = s0 + (s1 - s0) * i / n, b = s0 + (s1 - s0) * (i + 1) / n, v = (s, o, h) => { const [x, z] = d.at(s, o); return [x, d.y(s) + h, z]; };
        out.quad(v(a, o0, y1), v(b, o0, y1), v(b, o1, y1), v(a, o1, y1), col); out.quad(v(a, o0, y0), v(b, o0, y0), v(b, o1, y0), v(a, o1, y0), col);
        for (const o of [o0, o1]) out.quad(v(a, o, y0), v(b, o, y0), v(b, o, y1), v(a, o, y1), col);
        if (!i || i === n - 1) for (const s of i || n === 1 ? [b, a] : [a]) out.quad(v(s, o0, y0), v(s, o1, y0), v(s, o1, y1), v(s, o0, y1), col); } };
    const tube = (A, B, r, col, sides = 10) => { const u = new THREE.Vector3(B[0] - A[0], B[1] - A[1], B[2] - A[2]).normalize(), a = new THREE.Vector3().crossVectors(u, Math.abs(u.y) > .9 ? new THREE.Vector3(1, 0, 0) : UP).normalize(), b = new THREE.Vector3().crossVectors(u, a), at = (P, i) => { const t = i / sides * 6.2832, c = Math.cos(t) * r, s = Math.sin(t) * r; return [P[0] + a.x * c + b.x * s, P[1] + a.y * c + b.y * s, P[2] + a.z * c + b.z * s]; }; for (let i = 0; i < sides; i++) steel.quad(at(A, i), at(A, i + 1), at(B, i + 1), at(B, i), col); };
    for (const d of decks) {
      if (d.kind === 'stairs') {
        const h = d.w / 2, tread = C('#6d4a41'), nose = C('#4f342e'), pave = C('#94705f'), n = Math.max(1, Math.round(d.climb / d.runs.length / .155)); let s = 0;
        const slab = (a, b, y, c) => { const q = (t, o, k) => { const [x, z] = d.at(t, o); return [x, k, z]; }; body.quad(q(a, -h, y), q(b, -h, y), q(b, h, y), q(a, h, y), c); for (const o of [-h, h]) body.quad(q(a, o, y - 1), q(b, o, y - 1), q(b, o, y), q(a, o, y), nose); body.quad(q(a, -h, y - 1), q(a, h, y - 1), q(a, h, y), q(a, -h, y), nose); };
        for (const [a, b] of [...d.runs, [d.L, d.L]]) { slab(s, a, d.y(a), pave); for (let i = 0; i < n && b > a; i++) slab(a + (b - a) * i / n, a + (b - a) * (i + 1) / n, d.y(a) + d.climb / d.runs.length * (i + 1) / n, tread); s = b; }
        continue;
      }
      const h = d.w / 2, P = (s, o, y) => { const [x, z] = d.at(s, o); return [x, d.y(s) + y, z]; };
      if (d.kind === 'road') {
        box(body, d, 0, d.L, -h, h, -.75, -.02, C('#a9a49a')); box(body, d, 0, d.L, -3.6, 3.6, -.02, .03, C('#4b4a48'));
        for (const s of [-1, 1]) { box(body, d, 0, d.L, Math.min(s * 3.6, s * (h - .3)), Math.max(s * 3.6, s * (h - .3)), -.02, .17, C('#b7a99a')); box(body, d, 0, d.L, Math.min(s * (h - .3), s * h), Math.max(s * (h - .3), s * h), -.75, .45, C('#c9c5bb')); }
        for (let s = 1; s + 2 < d.L; s += 6) box(body, d, s, s + 2, -.06, .06, .03, .045, C('#deddd6'));
      } else {
        box(body, d, 0, d.L, -h, h, -.3, 0, C('#8a6650')); for (let s = 1.5; s < d.L; s += 2.2) box(body, d, s, s + .35, -h - .15, h + .15, -.62, -.3, C('#8f8b83'));
        for (const s of [0, d.L - .8]) box(body, d, s, s + .8, -h - .4, h + .4, -3.2, -.3, C('#b3aa9a'));
      }
      for (const s of [-1, 1]) {   // white railing: posts, two rails and pickets
        const o = s * (h - .12), y0 = d.kind === 'road' ? .45 : 0, y1 = y0 + (d.kind === 'road' ? .7 : 1.15);
        box(steel, d, 0, d.L, o - .04, o + .04, y1 - .07, y1, white); box(steel, d, 0, d.L, o - .03, o + .03, y0 + .1, y0 + .15, white);
        for (let t = .1; t < d.L; t += .16) { const a = P(t, o - .012, y0 + .1), b = P(t + .025, o + .012, y0 + .1), c = P(t + .025, o + .012, y1), e2 = P(t, o - .012, y1); steel.quad(a, b, c, e2, white); }
        for (let t = 0; t <= d.L; t += d.L / Math.round(d.L / 2.4)) tube(P(t, o, y0), P(t, o, y1), .04, white, 5);
      }
      if (d.kind === 'arch') for (const s of [-1, 1]) {   // a white tube each side: from the bank, out and over, back to the bank
        const n = 28, A = u => { const k = 4 * u * (1 - u), t = d.L * (.09 + .82 * u); return P(t, s * (h + .5 + 2.3 * k), -2.6 + 8.3 * Math.pow(k, .82)); };
        for (let i = 0; i < n; i++) tube(A(i / n), A((i + 1) / n), .33, white, 12);
        for (const u of [0, 1]) { const f = A(u); tube([f[0], f[1] - .9, f[2]], [f[0], f[1] + .35, f[2]], .75, C('#a8a297'), 14); }
        for (let i = 4; i <= n - 4; i += 1.6) { const u = i / n, q = A(u), t = d.L * (.09 + .82 * u); if (q[1] > d.y(t) + 1) tube(q, P(t, s * (h + .1), -.2), .022, white, 4); }
      }
    }
    const matte = T.scanned({ vertexColors: true, side: THREE.DoubleSide }, 'bank', `vec2 q=abs(wn.y)>.3?vP.xz:vec2(vP.x+vP.z,vP.y); col*=mix(vec3(1),tx(${T.CONCRETE},q*.35),.85)*(.72+.5*fbm(q*.5)); vec2 n=nx(${T.CONCRETE},q*.35); if(abs(wn.y)>.3) wn=normalize(wn+vec3(n.x,0.,n.y)*.7*sign(wn.y)); rough=.88;`);
    const water = T.scanned({ side: THREE.DoubleSide }, 'streamwater', `float b=fbm(vP.xz*.045),w=1.-smoothstep(.02,.35,fwidth(vP.x)+fwidth(vP.z)); col=mix(vec3(.040,.050,.024),vec3(.088,.080,.044),smoothstep(.35,.7,b)); vec2 r=vec2(vn(vP.xz*2.3+uTime*.6),vn(vP.zx*2.3-uTime*.5+9.))-.5+(vec2(vn(vP.xz*.7-uTime*.3),vn(vP.zx*.7+uTime*.25))-.5)*.8; wn=normalize(vec3(r.x*.10*w,1.,r.y*.10*w)); rough=.07;`);
    bank.mesh(matte, false); wet.mesh(water, false); body.mesh(matte, true); steel.mesh(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .45, metalness: .15, side: THREE.DoubleSide }), true);
  }
  return { height, deck, skip, draw, sunk: (x, z) => !!cells.get(ij(x, z).join()) };
}
