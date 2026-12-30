// Street names lying on the road, as on a map: one atlas, one merged mesh per chunk.
import * as THREE from 'three';
import { CHUNK, phone } from './geo.js';
import { pack } from './signs.js';

const EVERY = 200, APART = 130, FAR = 900, LIFT = .2, PX = phone ? 28 : 56, WIDTH = phone ? 1024 : 2048;

// Where the names go: [{n, pts:[[x,z]...] in reading order, size}]. width(name) = its length in text heights.
export function placeNames(roads, width) {
  const byName = new Map(), out = [];
  for (const r of roads) if (r.n && r.c !== 'rail' && !r.b) {
    const l = []; for (let i = 0; i < r.l.length; i += 2) l.push([r.l[i] / 10, r.l[i + 1] / 10]);
    if (!byName.has(r.n)) byName.set(r.n, []);
    byName.get(r.n).push({ l, w: r.w });
  }
  const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1;
  const length = l => l.reduce((s, p, i) => i ? s + Math.hypot(p[0] - l[i - 1][0], p[1] - l[i - 1][1]) : 0, 0);
  for (const [n, pieces] of byName) {
    // join the pieces end to end, so that a street cut at every junction can still carry its name
    const chains = [];
    while (pieces.length) {
      let { l, w } = pieces.pop();
      for (let grew = true; grew;) {
        grew = false;
        for (let k = 0; k < pieces.length; k++) {
          const m = pieces[k].l, end = l[l.length - 1], a = l[0];
          const next = near(end, m[0]) ? [...l, ...m.slice(1)] : near(end, m[m.length - 1]) ? [...l, ...[...m].reverse().slice(1)]
            : near(a, m[m.length - 1]) ? [...m, ...l.slice(1)] : near(a, m[0]) ? [...[...m].reverse(), ...l.slice(1)] : null;
          if (next) { l = next; w = Math.max(w, pieces[k].w); pieces.splice(k, 1); grew = true; break; }
        }
      }
      chains.push({ l, w, len: length(l) });
    }
    const mine = [];
    for (const { l, w, len } of chains.sort((a, b) => b.len - a.len)) {
      const size = Math.min(6, Math.max(3.6, w * .7)), T = width(n) * size;
      if (len < T + 2) continue;
      const at = s => {
        for (let i = 1; i < l.length; i++) {
          const [ax, az] = l[i - 1], [bx, bz] = l[i], L = Math.hypot(bx - ax, bz - az);
          if (s <= L || i === l.length - 1) { const t = L ? Math.min(1, s / L) : 0; return [ax + (bx - ax) * t, az + (bz - az) * t]; }
          s -= L;
        }
      };
      const count = Math.max(1, Math.round(len / EVERY)), steps = Math.ceil(T / 3);
      for (let i = 0; i < count; i++) {
        // the straightest stretch near the even spacing
        for (const shift of [0, 12, -12, 25, -25, 40, -40, 60, -60]) {
          const s = len * (i + .5) / count + shift - T / 2;
          if (s < 1 || s + T > len - 1) continue;
          const pts = Array.from({ length: steps + 1 }, (_, k) => at(s + T * k / steps));
          const a = pts[0], b = pts[steps], chord = Math.hypot(b[0] - a[0], b[1] - a[1]);
          if (chord < T * .97) continue;
          const mid = at(s + T / 2);
          if (mine.some(q => Math.hypot(q[0] - mid[0], q[1] - mid[1]) < APART)) break;
          // never upside down with north up: left to right goes east, or north on a north-south street
          const dx = (b[0] - a[0]) / chord, dz = (b[1] - a[1]) / chord;
          if (Math.abs(dx) < .05 ? dz > 0 : dx < 0) pts.reverse();
          mine.push(mid); out.push({ n, pts, size });
          break;
        }
      }
    }
  }
  return out;
}

export async function createNames(city, ground, scene) {
  const font = `700 ${PX * .72}px Rubik, system-ui, sans-serif`, names = [...new Set(city.roads.filter(r => r.n).map(r => r.n))];
  await Promise.race([document.fonts.load(font, names.join('')).catch(() => {}), new Promise(r => setTimeout(r, 6000))]);
  const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d');
  ctx.font = font;
  const cells = new Map(names.map(n => [n, { n, w: Math.ceil(ctx.measureText(n).width) + 16, h: PX }]));
  canvas.width = WIDTH; canvas.height = 2 ** Math.ceil(Math.log2(pack([...cells.values()], WIDTH)));
  Object.assign(ctx, { font, direction: 'rtl', textAlign: 'center', textBaseline: 'middle', lineJoin: 'round', lineWidth: PX / 8, strokeStyle: 'rgba(22,28,36,.85)', fillStyle: '#f4f1ea' });
  for (const c of cells.values()) { ctx.strokeText(c.n, c.x + c.w / 2, c.y + c.h / 2); ctx.fillText(c.n, c.x + c.w / 2, c.y + c.h / 2); }
  const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8; map.onUpdate = () => { canvas.width = canvas.height = 0; };
  const material = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 });

  const chunks = new Map();
  for (const { n, pts, size } of placeNames(city.roads, n => cells.get(n).w / PX)) {
    const c = cells.get(n), m = pts[pts.length >> 1], k = Math.floor(m[0] / CHUNK) + ',' + Math.floor(m[1] / CHUNK);
    if (!chunks.has(k)) chunks.set(k, { pos: [], uv: [] });
    const { pos, uv } = chunks.get(k), last = pts.length - 1;
    const side = pts.map(([x, z], i) => {   // the two edges of the lettering at this point: bottom, top
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(last, i + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, ox = (b[1] - a[1]) / L * size / 2, oz = -(b[0] - a[0]) / L * size / 2;
      const u = (c.x + c.w * i / last) / WIDTH;
      return [[x - ox, z - oz, u, 1 - (c.y + c.h) / canvas.height], [x + ox, z + oz, u, 1 - c.y / canvas.height]];
    });
    for (let i = 0; i < last; i++) {
      const [a, d] = side[i], [b, e] = side[i + 1];
      for (const [x, z, u, v] of [a, b, e, a, e, d]) { pos.push(x, ground.roadAt(x, z) + LIFT, z); uv.push(u, v); }
    }
  }
  const meshes = [...chunks].map(([k, { pos, uv }]) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, material), [i, j] = k.split(',').map(Number);
    mesh.matrixAutoUpdate = false; mesh.visible = false; scene.add(mesh);
    return { mesh, x0: i * CHUNK, z0: j * CHUNK };
  });
  return {
    update(camera, on, night) {
      const { x, y, z } = camera.position, h = y - ground.heightAt(x, z);
      material.color.setScalar(1 - .6 * night);
      for (const e of meshes) e.mesh.visible = on && Math.hypot(Math.max(e.x0 - x, 0, x - e.x0 - CHUNK), Math.max(e.z0 - z, 0, z - e.z0 - CHUNK), h) < FAR;
    },
  };
}
