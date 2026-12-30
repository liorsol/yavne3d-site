import * as THREE from 'three';
import { phone } from './geo.js';

// Real signs (`signs` in buildings/<slug>/spec.json): drawn once into one picture that all of them share.
const FONTS = { b: '900 $px Rubik', m: '700 $px Rubik', n: '500 $px Rubik', s: '700 $px "Frank Ruhl Libre"', r: '400 $px "Varela Round"', h: '400 $px "Secular One"', p: '400 $px Pacifico' };
const HALF = phone ? .5 : 1, WIDTH = 2048 * HALF, MAX = 4096 * HALF, GAP = 4, DENSE = 90 * HALF;   // pixels; DENSE is per metre

function draw(ctx, art, k, floating) {
  const text = art[0] === 't';
  if (floating && text) { ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowOffsetX = ctx.shadowOffsetY = .035 * k; }   // raised letters
  if (text) {
    const [, s, x, y, h, colour, font = 'm', max] = art;
    ctx.font = FONTS[font].replace('$', h * k / .7 + ''); ctx.direction = /[\u0590-\u05ff]/.test(s) ? 'rtl' : 'ltr';
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.fillStyle = colour;
    ctx.fillText(s, x * k, (y + h / 2) * k, max && max * k);
  } else if (art[0] === 'r') { const [, x, y, w, h, colour, round = 0] = art; ctx.fillStyle = colour; ctx.beginPath(); ctx.roundRect(x * k, y * k, w * k, h * k, round * k); ctx.fill(); }
  else if (art[0] === 'e') { const [, x, y, rx, ry, colour, line] = art; ctx.beginPath(); ctx.ellipse(x * k, y * k, rx * k, ry * k, 0, 0, 7); if (line) { ctx.strokeStyle = colour; ctx.lineWidth = line * k; ctx.stroke(); } else { ctx.fillStyle = colour; ctx.fill(); } }
  else { const [, d, colour, line] = art; ctx.save(); ctx.scale(k, k); const p = new Path2D(d); if (line) { ctx.strokeStyle = colour; ctx.lineWidth = line; ctx.lineCap = ctx.lineJoin = 'round'; ctx.stroke(p); } else { ctx.fillStyle = colour; ctx.fill(p); } ctx.restore(); }
  ctx.shadowColor = 'transparent';
}

// shelf packing, tallest first; returns the height used
export function pack(items, width) {
  let x = 0, y = 0, row = 0;
  for (const i of [...items].sort((a, b) => b.h - a.h)) {
    if (x + i.w > width) { x = 0; y += row + GAP; row = 0; }
    i.x = x; i.y = y; x += i.w + GAP; row = Math.max(row, i.h);
  }
  return y + row;
}

export async function createSigns(city, uniforms, scene) {
  const signs = city.buildings.flatMap(b => (b.d?.signs || []).map(s => ({ ...s, base: b.y })));
  if (!signs.length) return;
  const cells = new Map();
  for (const s of signs) {
    const [[ax, az], [bx, bz]] = s.at; s.W = Math.hypot(bx - ax, bz - az); s.H = s.y[1] - s.y[0];
    const key = JSON.stringify([s.W.toFixed(1), s.H, s.bg, s.art]);
    if (!cells.has(key)) cells.set(key, { s });
    s.cell = cells.get(key);
  }
  let k = DENSE, height;
  do { for (const c of cells.values()) { c.k = Math.min(k, (WIDTH - GAP) / c.s.W); c.w = Math.ceil(c.s.W * c.k); c.h = Math.ceil(c.s.H * c.k); } height = pack([...cells.values()], WIDTH); k *= .9; } while (height > MAX);
  const text = signs.flatMap(s => s.art).filter(a => a[0] === 't').map(a => a[1]).join('');
  await Promise.race([Promise.all(Object.values(FONTS).map(f => document.fonts.load(f.replace('$', '20'), text))).catch(() => {}), new Promise(r => setTimeout(r, 6000))]);
  const canvas = document.createElement('canvas'); canvas.width = WIDTH; canvas.height = 2 ** Math.ceil(Math.log2(height));
  const ctx = canvas.getContext('2d');
  for (const { s, x, y, w, h, k } of cells.values()) {
    ctx.save(); ctx.translate(x, y); ctx.beginPath(); ctx.rect(0, 0, w, h); ctx.clip();
    if (s.bg) { ctx.fillStyle = s.bg; ctx.fillRect(0, 0, w, h); }
    for (const a of s.art) draw(ctx, a, k, !s.bg);
    ctx.restore();
  }
  const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8; map.onUpdate = () => { canvas.width = canvas.height = 0; };
  const pos = [], nor = [], uv = [];
  for (const { at: [[ax, az], [bx, bz]], y: [y0, y1], base, W, d = 0, cell: c } of signs) {
    const n = [-(bz - az) / W, 0, (bx - ax) / W], e = d + .03, P = (x, z, y) => [x + n[0] * e, base + y, z + n[2] * e];
    const q = [P(ax, az, y0), P(bx, bz, y0), P(bx, bz, y1), P(ax, az, y1)], u = [c.x / WIDTH, (c.x + c.w) / WIDTH], v = [1 - (c.y + c.h) / canvas.height, 1 - c.y / canvas.height];
    const t = [[u[0], v[0]], [u[1], v[0]], [u[1], v[1]], [u[0], v[1]]];
    for (const i of [0, 1, 2, 0, 2, 3]) { pos.push(...q[i]); nor.push(...n); uv.push(...t[i]); }
  }
  const g = new THREE.BufferGeometry();
  for (const [name, a, size] of [['position', pos, 3], ['normal', nor, 3], ['uv', uv, 2]]) g.setAttribute(name, new THREE.Float32BufferAttribute(a, size));
  const material = new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0, roughness: .55, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const mesh = new THREE.Mesh(g, material); mesh.receiveShadow = true; mesh.matrixAutoUpdate = false;
  mesh.onBeforeRender = () => { material.emissiveIntensity = .05 + .85 * uniforms.night.value; };
  scene.add(mesh);
}
