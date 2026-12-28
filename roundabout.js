import * as THREE from 'three';
import * as T from './textures.js';

// The roundabout in front of the Rogovin centre: a lawn wound up in a spiral wall with a mosaic, and a steel ribbon that leaves the end of the wall.
// The spiral runs clockwise from the sculpture outwards: pixels of an air photo (15 to the metre) and the height of the coping over the street.
const CX = -62.8, CZ = 1271, LAWN = .93, WALL = .17;
const SPIRAL = [[400, 297, 2.55], [440, 318, 2.4], [472, 350, 2.15], [492, 385, 1.85], [497, 420, 1.6], [490, 470, 1.35], [468, 520, 1.2], [435, 553, 1.1], [395, 572, 1.05], [350, 577, 1], [300, 562, 1], [250, 525, 1], [212, 470, 1], [193, 415, 1],
  [191, 360, 1], [205, 305, 1], [240, 257, 1], [290, 225, 1], [345, 211, 1], [400, 213, .95], [450, 228, .85], [495, 258, .7], [530, 297, .5], [556, 345, .3], [572, 396, .14]];
// the ribbon, metres east, north and up from its foot on the lawn: read off three street pictures
const RIBBON = [[2.6, -1.35, 1.35], [2, -1.15, 1.6], [.9, -1, 2.3], [-.4, -.55, 2.9], [-1.4, .2, 3.1], [-2, 1, 2.75], [-1.95, 1.4, 2.25], [-1.4, 1.2, 1.9], [-.4, .65, 2.05], [.4, 0, 2.5], [.65, -.65, 3.35], [.4, -1.05, 4.3], [-.15, -.9, 5], [-.6, -.35, 5.2], [-1, .3, 4.6], [-1, .6, 3.7], [-.65, .35, 2.6], [-.2, .05, 1.4], [0, 0, -.1]];

function mosaic() {   // broken tiles, 24 m by 2.6 m
  const W = 2048, H = 256, G = 9, c = document.createElement('canvas'), h = (x, y, k) => { const s = Math.sin(x * 127.1 + y * 311.7 + k * 74.7) * 43758.5; return s - Math.floor(s); };
  c.width = W; c.height = H;
  const ctx = c.getContext('2d'), img = ctx.createImageData(W, H), hex = s => [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16));
  const [NAVY, BLUE, SKY, INK, SAND, ORANGE, GREEN, GROUT] = ['#1b2745', '#3a5a96', '#86c3dc', '#15171f', '#dccdb0', '#dfa066', '#a8bd84', '#cfc6b4'].map(hex);
  const pick = (i, j) => {   // j counts from the coping down
    const x = i * G / 85, y = j * G / H, u = h(i, j, 3), hill = .35 + .3 * Math.sin(x * 1.9) + .12 * Math.sin(x * 4.3);
    if (u < (x - 20.5) / 3.5) return SAND;
    if (y < .12 && u < .6) return SAND;
    if (x < 3) return u < .5 ? NAVY : u < .8 ? INK : BLUE;
    if (x < 11) { const s = Math.sin(x * 2.3 + y * 2); return u < .25 ? INK : s > .35 ? (u < .85 ? SKY : BLUE) : s > -.2 ? BLUE : NAVY; }
    return y < hill ? (u < .8 ? ORANGE : SAND) : Math.sin(x * 1.3) > .2 ? (u < .75 ? GREEN : SKY) : u < .35 ? INK : u < .7 ? BLUE : SKY;
  };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const gx = Math.floor(x / G), gy = Math.floor(y / G); let a = 1e9, b = 1e9, I = 0, J = 0;
    for (let j = gy - 1; j <= gy + 1; j++) for (let i = gx - 1; i <= gx + 1; i++) { const d = Math.hypot((i + h(i, j, 1)) * G - x, (j + h(i, j, 2)) * G - y); if (d < a) { b = a; a = d; I = i; J = j; } else if (d < b) b = d; }
    img.data.set([...(b - a < 1.3 ? GROUT : pick(I, J).map(v => v * (.85 + .3 * h(I, J, 5)))), 255], (y * W + x) * 4);
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

export function createRoundabout(scene, ground) {
  const head = `vec3 L(vec3 p){return p-vec3(${CX},0.,${CZ}.);}`;   // the noise needs small numbers
  const Y = ground.heightAt(CX, CZ), at = ([u, v, y]) => new THREE.Vector3(CX + (u - 376) / 15, y, CZ + (v - 397) / 15), N = 240;
  const curve = new THREE.CatmullRomCurve3(SPIRAL.map(at), false, 'centripetal'), P = Array.from({ length: N + 1 }, (_, i) => curve.getPoint(i / N));
  const near = (u, v) => { const q = at([u, v, 0]); let k = 0; P.forEach((p, i) => { if (Math.hypot(p.x - q.x, p.z - q.z) < Math.hypot(P[k].x - q.x, P[k].z - q.z)) k = i; }); return k; };
  const top = near(345, 211), foot = near(496, 398);   // where the lawn of the disc turns into the ramp, and where the ramp ends at the wall
  const out = P.map((p, i) => { const a = P[Math.max(0, i - 1)], b = P[Math.min(N, i + 1)], l = Math.hypot(b.x - a.x, b.z - a.z); return [(b.z - a.z) / l, -(b.x - a.x) / l]; });
  const side = (i, o, y) => [P[i].x + out[i][0] * o, y, P[i].z + out[i][1] * o], group = new THREE.Group();
  group.position.y = Y;
  const mesh = (tris, material, uv) => {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(tris.flat(2), 3));
    if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv.flat(2), 2));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, material); m.castShadow = m.receiveShadow = true; group.add(m); return m;
  };
  const quad = (a, b, c, d) => [[a, b, c], [a, c, d]], two = { side: THREE.DoubleSide };

  // lawn: the disc, then the ramp round it down to the paving
  const ramp = i => Math.max(.1, P[i].y - .07), disc = P.slice(0, top + 1), lawn = [];
  for (const f of THREE.ShapeUtils.triangulateShape(disc.map(p => new THREE.Vector2(p.x, p.z)), [])) lawn.push(f.map(i => [disc[i].x, LAWN, disc[i].z]));
  const n = 60, outer = k => top + (N - top) * k / n, inner = k => foot * k / n, lerp = (t, o, y) => { const i = Math.min(N - 1, Math.floor(t)), f = t - i, a = side(i, o, 0), b = side(i + 1, o, 0); return [a[0] + (b[0] - a[0]) * f, y, a[2] + (b[2] - a[2]) * f]; };
  const fall = k => k ? ramp(Math.round(outer(k))) : LAWN;
  for (let k = 0; k < n; k++) lawn.push(...quad(lerp(outer(k), 0, fall(k)), lerp(inner(k), 0, fall(k)), lerp(inner(k + 1), 0, fall(k + 1)), lerp(outer(k + 1), 0, fall(k + 1))));
  mesh(lawn, T.scanned({ color: 0x4b5f36, ...two }, 'turf', 'vec2 p=L(vP).xz; col*=(.8+.35*fbm(p*.7))*mix(1.,.7+.6*vn(p*38.),smoothstep(.04,.01,fwidth(p.x))); wn=vec3(0.,1.,0.); rough=1.;', { head }));

  // wall and coping
  const len = [0]; for (let i = 1; i <= N; i++) len.push(len[i - 1] + Math.hypot(P[i].x - P[i - 1].x, P[i].z - P[i - 1].z));
  const face = [], faceUV = [], back = [], cap = [], uv = (i, y) => [Math.min(1, len[i] / 24), 1 - (P[i].y - y) / 2.6];
  for (let i = 0; i < N; i++) {
    const j = i + 1, yi = P[i].y - .1, yj = P[j].y - .1, w = WALL + .05;
    const front = quad(side(i, WALL, -.4), side(j, WALL, -.4), side(j, WALL, yj), side(i, WALL, yi));
    if (len[j] > 23.9) back.push(...front); else { face.push(...front); faceUV.push(...quad(uv(i, -.4), uv(j, -.4), uv(j, yj), uv(i, yi))); }
    back.push(...quad(side(i, -WALL, 0), side(j, -WALL, 0), side(j, -WALL, yj), side(i, -WALL, yi)));
    cap.push(...quad(side(i, w, P[i].y), side(j, w, P[j].y), side(j, -w, P[j].y), side(i, -w, P[i].y)), ...[w, -w].flatMap(o => quad(side(i, o, yi), side(j, o, yj), side(j, o, P[j].y), side(i, o, P[i].y))));
  }
  for (const i of [0, N]) { face.push(...quad(side(i, WALL, -.4), side(i, -WALL, -.4), side(i, -WALL, P[i].y), side(i, WALL, P[i].y))); const u = i ? .999 : .02; faceUV.push(...quad([u, 0], [u + .001, 0], [u + .001, .9], [u, .9])); }
  mesh(face, new THREE.MeshStandardMaterial({ map: mosaic(), roughness: .45, ...two }), faceUV);
  const stone = T.scanned({ color: 0xd8c9b0, ...two }, 'coping', 'vec3 p=L(vP); col*=(.8+.4*vn(p.xz*23.+p.y*17.))*(.85+.3*vn(p.xz*3.)); rough=.95;', { head });
  mesh(back, T.scanned({ color: 0xd3c7b0, ...two }, 'render', 'vec3 p=L(vP); col*=.86+.2*vn(p.xz*2.+p.y)+.06*vn(p.xz*31.+p.y*29.); rough=.95;', { head })); mesh(cap, stone);

  // white pebbles between the wall and the flowers
  const from = near(262, 535), stones = [];
  for (let i = from; i < near(560, 356); i++) { const q = (k, r) => { const p = side(k, WALL, 0), d = Math.hypot(p[0] - CX, p[2] - CZ), f = r ? Math.max(1, r / d) : 1, x = CX + (p[0] - CX) * f, z = CZ + (p[2] - CZ) * f; return [x, ground.heightAt(x, z) - Y + .24, z]; }; stones.push(...quad(q(i, 0), q(i + 1, 0), q(i + 1, 15), q(i, 15))); }
  mesh(stones, T.scanned({ color: 0xe6dfd0, ...two }, 'pebbles', `
    vec2 p=L(vP).xz*13.,c=floor(p); float a=9.; vec2 e=vec2(0.); for(int i=-1;i<2;i++) for(int j=-1;j<2;j++){ vec2 o=c+vec2(i,j)+vec2(h21(c+vec2(i,j)),h21(c+vec2(j,i)+7.))-p; if(dot(o,o)<a){ a=dot(o,o); e=o; } }
    float d=smoothstep(1.,.2,fwidth(p.x)); col*=mix(.75,.35+.65*smoothstep(.75,.15,sqrt(a)),d); wn=normalize(vec3(-e.x*d,1.,-e.y*d)); rough=.8;`, { head })).castShadow = false;

  // the ribbon: a flat band carried along its line
  const b = at([365, 279, 0]), R = new THREE.CatmullRomCurve3(RIBBON.map(([e, nn, y]) => new THREE.Vector3(b.x + e, LAWN + y, b.z - nn)), false, 'centripetal'), M = 260, W = new THREE.Vector3(0, 1, 0), sect = [], w = new THREE.Vector3(), q = new THREE.Vector3();
  for (let i = 0; i <= M; i++) {
    const p = R.getPointAt(i / M), t = R.getTangentAt(i / M); W.addScaledVector(t, -W.dot(t)).normalize(); q.crossVectors(t, W);
    const s = .29 + .06 * Math.cos(i / M * 6.283);
    sect.push([[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([x, y]) => { w.copy(p).addScaledVector(W, x * s).addScaledVector(q, y * .035); return [w.x, w.y, w.z]; }));
  }
  const steel = new THREE.MeshStandardMaterial({ color: 0xe8e4dc, metalness: 1, roughness: .1, envMapIntensity: 1.5, ...two });
  for (const k of [0, 1, 2, 3]) {   // each side on its own, so that the edges stay sharp
    const pos = [], idx = [], g = new THREE.BufferGeometry();
    sect.forEach((s, i) => { pos.push(...s[k], ...s[(k + 1) % 4]); if (i) idx.push(2 * i - 2, 2 * i - 1, 2 * i + 1, 2 * i - 2, 2 * i + 1, 2 * i); });
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, steel); m.castShadow = true; group.add(m);
  }
  scene.add(group);

  // the visitor walks on the lawn, not through it
  const inside = (ring, x, z) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) if (ring[i][1] > z !== ring[j][1] > z && x < (ring[j][0] - ring[i][0]) * (z - ring[i][1]) / (ring[j][1] - ring[i][1]) + ring[i][0]) c = !c; return c; };
  const xz = l => l.map(p => [p.x, p.z]), A = xz(disc), B = xz([...P.slice(top), ...P.slice(0, foot + 1).reverse()]), base = ground.heightAt;
  ground.heightAt = (x, z) => {
    if (Math.hypot(x - CX, z - CZ) > 15) return base(x, z);
    if (inside(A, x, z)) return Y + LAWN;
    if (!inside(B, x, z)) return base(x, z);
    let k = top; for (let i = top; i <= N; i++) if (Math.hypot(P[i].x - x, P[i].z - z) < Math.hypot(P[k].x - x, P[k].z - z)) k = i;
    return Y + ramp(k);
  };
}
