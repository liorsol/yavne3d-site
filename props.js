import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CHUNK } from './geo.js';
import { rng, ringM, area, inPoly, edgeDist } from './buildings.js';
import { parkFurniture } from './park.js';
import * as T from './textures.js';

const HEATER_DIST = 600, CAR_NEAR = 20, CAR_DIST = 130, CAR_FAR = 900, LAMP_DIST = 800, SMALL_DIST = 350;
const HEATER_PER = 75, HEATER_MAX = 24, CAR_SLOT = 5.6, CAR_OCC = 0.5, LAMP_STEP = 32;
const CELL = CHUNK / 4, GRID = 40, ROAD = .04, CURB = .17;
const C = h => new THREE.Color(h);

export function createProps(city, st, streets, acs, col, ground, carModels, scene) {
  const { roads, onRoad } = streets, cull = [];
  // holds only the chunks in range: the passes walk the whole scene several times a frame
  const shown = new THREE.Group(); shown.matrixAutoUpdate = false; scene.add(shown);
  const register = (mesh, key, size, lo, hi) => {
    mesh.receiveShadow = true; mesh.matrixAutoUpdate = false;
    const [i, j] = key.split(',').map(Number); cull.push({ mesh, x0: i * size, z0: j * size, size, lo, hi });
  };
  const bucket = (map, x, z, size) => {
    const k = Math.floor(x / size) + ',' + Math.floor(z / size);
    if (!map.has(k)) map.set(k, []);
    return map.get(k);
  };
  const solid = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  const glossy = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.2 });
  const paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.22, metalness: 0.35, envMapIntensity: 2 });
  const m4 = new THREE.Matrix4(), quat = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), pos = new THREE.Vector3(), scl = new THREE.Vector3();
  // items: {x,y,z,a,sx,sy,color?}
  const instances = (items, geo, mat, { size = CELL, lo = 0, hi, cast = true }) => {
    const map = new Map();
    for (const it of items) bucket(map, it.x, it.z, size).push(it);
    for (const [k, list] of map) {
      const mesh = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((it, i) => {
        mesh.setMatrixAt(i, m4.compose(pos.set(it.x, it.y, it.z), quat.setFromAxisAngle(up, it.a), scl.set(it.sx ?? 1, it.sy ?? 1, it.sx ?? 1)));
        if (it.color) mesh.setColorAt(i, it.color);
      });
      mesh.castShadow = cast;
      mesh.computeBoundingSphere();
      register(mesh, k, size, lo, hi);
    }
  };
  const part = (g, color, shade) => {
    if (g.index) g = g.toNonIndexed();
    g.deleteAttribute('uv');
    const c = C(color), P = g.attributes.position, a = new Float32Array(P.count * 3);
    for (let i = 0; i < P.count; i++) {
      const k = shade ? shade(P.getX(i), P.getY(i), P.getZ(i)) : 1;
      a.set([c.r * k, c.g * k, c.b * k], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    return g;
  };
  const box = (w, h, d, x, y, z, color) => part(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color);
  const cyl = (r0, r1, h, n, y, color, open = true) => part(new THREE.CylinderGeometry(r0, r1, h, n, 1, open).translate(0, y, 0), color);

  // solar water heaters, collector faces south (+z)
  const tilt = 35 * Math.PI / 180;
  const heater = mergeGeometries([
    part(new THREE.BoxGeometry(1.1, .08, 1.7).rotateX(tilt).translate(0, .6, .35), 0x1b2430),
    part(new THREE.CylinderGeometry(.3, .3, 1.25, 10).rotateZ(Math.PI / 2).translate(0, 1.28, -.55), 0xeeeeea),
    box(.06, 1.05, .06, -.5, .52, -.5, 0x8d8d8d), box(.06, 1.05, .06, .5, .52, -.5, 0x8d8d8d),
  ]);
  const heaters = [];
  city.buildings.forEach((b, bi) => {
    if (b.own || b.d || b.hip || b.k === 1 || b.k === 4 || !(b.t === 'house' || b.t === 'apt' || b.t === 'tower')) return;
    const rand = rng(bi * 40503 + 5), rings = b.r.map(ringM), xs = rings[0].map(p => p[0]), zs = rings[0].map(p => p[1]);
    const x0 = Math.min(...xs), z0 = Math.min(...zs), w = Math.max(...xs) - x0, d = Math.max(...zs) - z0;
    const want = Math.min(HEATER_MAX, Math.floor(Math.abs(area(rings[0])) / HEATER_PER + rand())), mine = [];
    for (let t = 0; t < want * 8 && mine.length < want; t++) {
      const x = x0 + rand() * w, z = z0 + rand() * d;
      if (!inPoly(x, z, rings) || edgeDist(x, z, rings) < 1.3 || mine.some(m => Math.hypot(m.x - x, m.z - z) < 2)) continue;
      mine.push({ x, z, y: b.y + b.h, a: (rand() - .5) * .15 });
    }
    heaters.push(...mine);
  });
  instances(heaters, heater, glossy, { hi: HEATER_DIST });

  // street lamps, arm along local +x
  const lampGeo = mergeGeometries([cyl(.055, .1, 7, 10, 3.5, 0x2b6e68), cyl(.14, .17, .7, 10, .35, 0x2b6e68), ...[1, -.55].flatMap(k => [box(1.25 * Math.abs(k), .06, .06, .62 * k, 6.95, 0, 0x2b6e68), box(.5, .1, .24, 1.35 * k, 6.93, 0, 0xc9ccc8)])]);
  const lamps = [], lampGrid = new Map();
  const addLamp = (x, z, a) => { const l = { x, z, a, y: ground.roadAt(x, z) }; lamps.push(l); bucket(lampGrid, x, z, GRID).push(l); };
  const lr = rng(17);
  for (let i = 0; i < city.lamps.length; i += 2) addLamp(city.lamps[i] / 10, city.lamps[i + 1] / 10, lr() * 6.283);
  const along = (r, step, start, fn) => {
    let next = start;
    for (let i = 0; i + 1 < r.pts.length; i++) {
      const p = r.pts[i], q = r.pts[i + 1];
      for (; next < q.s; next += step) {
        const t = (next - p.s) / (q.s - p.s);
        fn(p.x + (q.x - p.x) * t, p.z + (q.z - p.z) * t, p.tx, p.tz);
      }
    }
  };
  const nearLamp = (x, z) => {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++)
      if ((lampGrid.get((Math.floor(x / GRID) + i) + ',' + (Math.floor(z / GRID) + j)) || []).some(l => Math.hypot(l.x - x, l.z - z) < 15)) return true;
    return false;
  };
  for (const r of roads) if ((r.c === 'tertiary' || r.c === 'secondary') && !r.b && !st.own?.has(r.id)) {
    let side = 1;
    along(r, LAMP_STEP, 10, (x, z, tx, tz) => {
      side = -side;
      const o = side * (r.w / 2 + .6), lx = x - tz * o, lz = z + tx * o;
      // local +x must point back to the road: (tz,-tx)*side
      if (!onRoad(lx, lz, r.id, .5) && !nearLamp(lx, lz)) addLamp(lx, lz, Math.atan2(tx * side, tz * side));
    });
  }
  instances(lamps, lampGeo, glossy, { hi: LAMP_DIST });
  // night: a pool of light on the ground and a glow at each head
  const c2 = document.createElement('canvas').getContext('2d'); c2.canvas.width = c2.canvas.height = 128;
  const grad = c2.createRadialGradient(64, 64, 0, 64, 64, 64); [[0, '#fff'], [.25, '#8a8a8a'], [.6, '#262626'], [1, '#000']].forEach(s => grad.addColorStop(...s));
  c2.fillStyle = grad; c2.fillRect(0, 0, 128, 128);
  const lampGlow = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c2.canvas), color: 0xffc27a, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide, visible: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 });
  const pool = (y, s, x) => new THREE.PlaneGeometry(s, s).rotateX(-Math.PI / 2).translate(x, y, 0);
  instances(lamps, mergeGeometries([pool(.24, 24, .4), pool(6.86, 1.6, 1.35), pool(6.86, 1.2, -.75)]), lampGlow, { hi: LAMP_DIST, cast: false });

  // tall curved lamps of the western quarters: [x, z, angle, 1 = an arm on both sides]
  const cobra = n => { const g = [cyl(.06, .1, 6.6, 10, 3.9, 0x92897c), cyl(.15, .19, 1.5, 12, .75, 0x92897c)];
    for (const k of n ? [1, -1] : [1]) { for (let i = 0; i < 6; i++) { const a = i / 6 * 1.5, b = (i + 1) / 6 * 1.5, X = t => k * 1.9 * (1 - Math.cos(t)), Y = t => 7.15 + 1.5 * Math.sin(t), dx = X(b) - X(a), dy = Y(b) - Y(a); g.push(part(new THREE.CylinderGeometry(.045, .05, Math.hypot(dx, dy) + .04, 8).rotateZ(-Math.atan2(dx, dy)).translate((X(a) + X(b)) / 2, (Y(a) + Y(b)) / 2, 0), 0x92897c)); } g.push(box(.62, .1, .24, k * 2.05, 8.62, 0, 0xb5aea2)); }
    return mergeGeometries(g.map(q => q.index ? q.toNonIndexed() : q)); };
  for (const n of [0, 1]) {
    const L = (st.props || []).filter(p => p[0] === 'cobra' && p[4] === n).map(([, x, z, a]) => ({ x, z, a: -a, y: ground.roadAt(x, z) + .1 }));
    if (L.length) { instances(L, cobra(n), glossy, { hi: LAMP_DIST }); instances(L, mergeGeometries([pool(.24, 28, n ? 0 : 1.5), ...(n ? [2.05, -2.05] : [2.05]).map(x => pool(8.5, 1.5, x))]), lampGlow, { hi: LAMP_DIST, cast: false }); }
  }

  // --- cars: models of build/cars.py, [name, share, paint seen from far, tints of a white one]
  const GREYS = ['#ffffff', '#ffffff', '#ffffff', '#c9cdd1', '#9a9fa5'], MODELS = [
    ['white-suv', 6, '#f0f0ee', GREYS], ['white-crossover-suv', 9, '#f0f0ee', GREYS], ['silver-crossover-suv', 8, '#b9bdc1'], ['gray-crossover-suv', 7, '#4d5256'], ['black-crossover-suv', 6, '#1d1e20'], ['compact-suv', 5, '#232c4a'],
    ['white-electric-hatchback', 7, '#f0f0ee', GREYS], ['beige-hatchback-car', 4, '#c9b89c'], ['blue-hatchback-car', 5, '#27466c'], ['realistic-modern-car', 9, '#f0f0ee', GREYS], ['silver-sedan-car', 9, '#c4c7ca'], ['black-sedan-car', 6, '#1d1e20'],
    ['white-electric-car', 6, '#f0f0ee', GREYS], ['compact-cargo-van', 4, '#f0f0ee']];
  const simple = mergeGeometries([box(4.2, .62, 1.76, 0, .62, 0, 0xffffff), box(2.3, .5, 1.5, -.25, 1.18, 0, 0x1b2228), box(1.6, .05, 1.4, -.25, 1.45, 0, 0xffffff)]);
  const cars = [], pr = rng(99), shares = MODELS.reduce((s, m) => s + m[1], 0);
  const park = (x, z, y, a) => { let u = pr() * shares, m = 0; while (u > MODELS[m][1] && m < MODELS.length - 1) u -= MODELS[m++][1]; const tint = MODELS[m][3]; cars.push({ x, z, y, a: a + (pr() - .5) * .05, m, color: C(tint ? tint[Math.floor(pr() * tint.length)] : 0xffffff) }); };
  for (const r of roads) if (r.c === 'residential' && !r.b && r.w >= 5 && !st.nopark?.has(r.id)) {
    const rand = rng(r.id * 104729 + 3), end = r.pts[r.pts.length - 1].s;
    for (const side of r.o ? [1] : [1, -1]) along(r, CAR_SLOT, 6, (x, z, tx, tz) => {
      if (rand() > CAR_OCC) return;
      const o = side * (r.w / 2 - 1), cx = x - tz * o, cz = z + tx * o, y = ground.roadAt(cx, cz);
      const d = (x - r.pts[0].x) ** 2 + (z - r.pts[0].z) ** 2;
      if (d < 36 || end < 14 || onRoad(cx, cz, r.id, 2) || col.blocked(cx, cz, 1.5, y + .5)) return;
      park(cx, cz, y + ROAD, Math.atan2(-tz * side, tx * side));
    });
  }
  for (const [x, z, a, share = .5] of st.bays.concat(st.cars || [])) if (pr() < share && !col.blocked(x, z, 1, ground.roadAt(x, z) + 1)) park(x, z, ground.roadAt(x, z) + ROAD, -a + (pr() < .3 ? Math.PI : 0));
  MODELS.forEach(([name], m) => [[0, CAR_NEAR], [CAR_NEAR, CAR_DIST]].forEach(([lo, hi], i) => {
    const { geometry, material } = carModels.getObjectByName(`${name}_${i}`);
    Object.assign(material, { envMapIntensity: 1.3, metalness: .35 });
    instances(cars.filter(c => c.m === m), geometry, material, { lo, hi });
  }));
  instances(cars.map(c => ({ ...c, color: C(MODELS[c.m][2]).multiply(c.color) })), simple, paint, { lo: CAR_DIST, hi: CAR_FAR, cast: false });

  // --- bus shelters (local +x faces the road), traffic lights, wall-mounted air conditioners
  const tq = 0x2f7d74, shelter = mergeGeometries([box(1.5, .08, 3.6, 0, 2.45, 0, 0xd9dcda), box(.05, 1.9, 3.4, -.65, 1.35, 0, 0x5f7f86), box(.4, .06, 2.4, -.35, .48, 0, 0x8a6a48),
    ...[[-.65, -1.7], [-.65, 1.7], [.55, -1.7]].map(([x, z]) => box(.08, 2.45, .08, x, 1.22, z, tq)), box(1.2, 1.9, .1, -.05, 1.3, 1.75, 0xe9e4d6), box(.06, 2.7, .06, .9, 1.35, -2.4, 0x777c80), box(.06, .5, .45, .9, 2.6, -2.4, 0xd8b21f)]);
  const signal = mergeGeometries([cyl(.06, .08, 3.4, 8, 1.7, 0x3a3f42, false), box(.22, .85, .3, .06, 3, 0, 0x17191b), ...[[3.27, 0xc22418], [3, 0x5a4310], [2.73, 0x123d1c]].map(([y, c]) => part(new THREE.CylinderGeometry(.09, .09, .03, 12).rotateZ(Math.PI / 2).translate(.18, y, 0), c))]);
  const at = ([x, z, a]) => ({ x, z, a: -a, y: ground.roadAt(x, z) + CURB });
  instances(st.stop.map(at), shelter, solid, { hi: LAMP_DIST });
  instances(st.signal.map(at), signal, solid, { hi: LAMP_DIST });
  // furniture of the detailed plots: one mesh per plot chunk, `a` = direction of local +x
  const leg = (h, x, z, c = 0x6d7275, r = .05) => part(new THREE.CylinderGeometry(r, r, h, 8, 1).translate(x, h / 2, z), c);
  const flat = (tris, colors) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(tris.flat(2), 3)); g.computeVertexNormals(); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(tris.length * 6), 2));
    part(g, 0xffffff); tris.forEach((_, i) => { const c = C(colors[i % colors.length]); for (let v = 0; v < 3; v++) g.attributes.color.setXYZ(i * 3 + v, c.r, c.g, c.b); }); return g; };
  const FURNITURE = {
    bench: () => [box(1.7, .05, .42, 0, .45, 0, 0x8a6240), box(1.7, .32, .05, 0, .72, -.22, 0x8a6240), box(.06, .45, .4, -.7, .22, 0, 0x4a4f52), box(.06, .45, .4, .7, .22, 0, 0x4a4f52)],
    table: () => [box(1.8, .06, .8, 0, .74, 0, 0x9a7048), box(1.8, .05, .3, 0, .45, .7, 0x9a7048), box(1.8, .05, .3, 0, .45, -.7, 0x9a7048), box(.1, .74, 1.5, -.6, .37, 0, 0x5a4a3a), box(.1, .74, 1.5, .6, .37, 0, 0x5a4a3a)],
    bin: () => [part(new THREE.CylinderGeometry(.24, .2, .85, 12).translate(0, .43, 0), 0x3f5a4c)],
    lamp: () => [leg(4.6, 0, 0, 0x2c4a41, .07), box(.75, .06, .06, .35, 4.3, 0, 0x2c4a41), part(new THREE.SphereGeometry(.21, 12, 8).translate(.7, 4.08, 0), 0xdedccf), part(new THREE.CylinderGeometry(.24, .24, .06, 12).translate(.7, 4.26, 0), 0x2c4a41)],
    lantern: () => [leg(4.4, 0, 0, 0x2f5f57, .06), leg(1.1, 0, 0, 0x2f5f57, .1), box(1.5, .05, .05, 0, 3.75, 0, 0x2f5f57), box(.05, .5, .05, 0, 4.55, 0, 0x2f5f57), ...[-.68, .68].flatMap(x => [box(.04, .28, .04, x, 3.6, 0, 0x2f5f57), part(new THREE.SphereGeometry(.24, 12, 6, 0, 6.3, 0, 1.6).translate(x, 3.3, 0), 0x2f5f57), part(new THREE.SphereGeometry(.23, 12, 6, 0, 6.3, 1.5, 1.7).translate(x, 3.3, 0), 0xe6e0c8)])],
    bikes: () => [-1.2, -.4, .4, 1.2].map(x => part(new THREE.TorusGeometry(.38, .025, 6, 12, Math.PI).rotateY(Math.PI / 2).translate(x, .42, 0), 0x9ea3a6)),
    hoop: () => [leg(3.1, 0, 0, 0x3d5f8c, .08), box(1.1, .08, .08, .5, 3.05, 0, 0x3d5f8c), box(.05, 1, 1.7, 1.1, 3.3, 0, 0xf0f0ee), part(new THREE.TorusGeometry(.23, .02, 6, 14).rotateX(Math.PI / 2).translate(1.38, 3.05, 0), 0xc4501e)],
    goal: () => [box(.08, 2, .08, 0, 1, -1.5, 0xe8e8e6), box(.08, 2, .08, 0, 1, 1.5, 0xe8e8e6), box(.08, .08, 3.08, 0, 2, 0, 0xe8e8e6), box(.8, .05, .05, -.4, .03, -1.5, 0xe8e8e6), box(.8, .05, .05, -.4, .03, 1.5, 0xe8e8e6)],
    play: () => [...[[-.8, -.8], [.8, -.8], [-.8, .8], [.8, .8]].map(([x, z]) => leg(2.9, x, z, 0x2f6ea5)), box(1.7, .08, 1.7, 0, 1.3, 0, 0x9a7048), flat([[[-1, 2.8, -1], [0, 3.6, 0], [1, 2.8, -1]], [[1, 2.8, -1], [0, 3.6, 0], [1, 2.8, 1]], [[1, 2.8, 1], [0, 3.6, 0], [-1, 2.8, 1]], [[-1, 2.8, 1], [0, 3.6, 0], [-1, 2.8, -1]]], [0xc23b2c]),
      part(new THREE.BoxGeometry(2.7, .06, .6).rotateZ(-.48).translate(1.95, .68, 0), 0xe0a526), box(1.7, .7, .05, 0, 1.7, -.8, 0x3f8f57), box(.05, .7, 1.7, -.8, 1.7, 0, 0xe0a526), ...[.3, .65, 1].map(y => box(.3, .05, .7, -1.05, y, 0, 0x2f6ea5))],
    sail: (w, d, h, c1, c2) => { const X = w / 2, Z = d / 2, t = h + Math.min(w, d) * .22, k = [[-X, -Z], [X, -Z], [X, Z], [-X, Z]];
      return [...k.map(([x, z]) => leg(h, x, z, 0x8d9396, .08)), flat(k.flatMap(([x, z], i) => { const [u, v] = k[(i + 1) % 4], m = [(x + u) / 2, h + .15, (z + v) / 2]; return [[[x, h, z], [0, t, 0], m], [m, [0, t, 0], [u, h, v]]]; }), [c1, c2])]; },
    pergola: (w, d, h) => [...[-1, 1].flatMap(s => Array.from({ length: Math.ceil(w / 3) + 1 }, (_, i) => leg(h, -w / 2 + w * i / Math.ceil(w / 3), s * d / 2, 0x7a5a3c, .07))), box(w, .16, .08, 0, h, -d / 2, 0x7a5a3c), box(w, .16, .08, 0, h, d / 2, 0x7a5a3c), ...Array.from({ length: Math.round(w / .45) }, (_, i) => box(.07, .12, d + .5, -w / 2 + .2 + i * .45, h + .13, 0, 0x8c6a48))],
    box: (w, d, h, c) => [box(w, h, d, 0, h / 2, 0, c)],
    ...parkFurniture({ part, box, leg, flat }),
  };
  const plots = new Map();
  for (const [kind, x, z, a, ...rest] of (st.props || []).filter(p => p[0] !== 'cobra')) for (const g of FURNITURE[kind](...rest)) bucket(plots, x, z, CELL).push((g.index ? g.toNonIndexed() : g).rotateY(-a).translate(x, ground.heightAt(x, z) + .05, z));
  // shade sails given as triangles with a height at each corner, and the poles under them
  for (const [x, z, poles, colors, ...tris] of st.sails || []) {
    const y = ground.heightAt(x, z), g = flat(tris.map(t => [0, 3, 6].map(i => [t[i], y + t[i + 1], t[i + 2]])), colors.map(c => c));
    bucket(plots, x, z, CELL).push(g, ...poles.map(([px, pz, h]) => part(new THREE.CylinderGeometry(.09, .11, h, 8).translate(px, ground.heightAt(px, pz) + h / 2, pz), 0xdfe2e2)));
  }
  const matte = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .8, side: THREE.DoubleSide });
  for (const [k, list] of plots) { const mesh = new THREE.Mesh(mergeGeometries(list), matte); mesh.castShadow = true; register(mesh, k, CELL, 0, CAR_FAR); }
  const ac = mergeGeometries([box(.3, .56, .82, .2, 0, 0, 0xe2e0d8), part(new THREE.CylinderGeometry(.23, .23, .02, 14).rotateZ(Math.PI / 2).translate(.355, 0, .12), 0x3f4346), part(new THREE.CylinderGeometry(.08, .08, .03, 8).rotateZ(Math.PI / 2).translate(.36, 0, .12), 0xb9b8b2), box(.34, .04, .6, .18, -.32, 0, 0x8d8d88), box(.05, .7, .06, .03, -.55, -.33, 0xd9d6cc)]);
  instances(acs, ac, solid, { hi: SMALL_DIST });

  let lx = Infinity, lz = Infinity;
  return {
    update(camera) {
      const { x, z } = camera.position, lit = 1 - T.uniforms.uDay.value;
      lampGlow.visible = lit > .05; lampGlow.opacity = lit * .32;
      if (Math.hypot(x - lx, z - lz) < 8) return;
      lx = x; lz = z;
      shown.children = cull.filter(e => {
        const d = Math.hypot(Math.max(e.x0 - x, 0, x - e.x0 - e.size), Math.max(e.z0 - z, 0, z - e.z0 - e.size));
        return d >= e.lo && d < e.hi;
      }).map(e => e.mesh);
    },
  };
}
