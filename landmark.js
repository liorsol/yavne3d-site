import * as THREE from 'three';
import * as T from './textures.js';

// A building with its own full model, brought in by build/landmark.py: tower and plot from data/landmark.bin.gz.
// The city's ground is cut out under it.
const CLAD = 30;   // plaster with the joints of stone cladding
const TEX = { stone: [CLAD, .5], 'site-wall': [T.STONE, .5], 'beam-stone': [T.PLASTER, .5], plaster: [T.PLASTER, .5], paint: [T.PLASTER, .5], concrete: [T.CONCRETE, .4], roof: [T.CONCRETE, .3], terrazzo: [T.CONCRETE, .6],
  asphalt: [T.ASPHALT, .3], pavers: [T.PAVERS, .6], 'lobby-stone': [T.PAVERS, .5], 'balcony-tile': [T.PAVERS, .8], grass: [T.GRASS, .4], soil: [T.SOIL, .4] };
const SHINE = { glass: [.05, .3], steel: [.35, .7], 'white-metal': [.45, .1], aluminium: [.4, .5], 'aluminium-dark': [.4, .5], frame: [.45, .3], 'dark-metal': [.5, .4], sign: [.3, .3] };
const GLOW = { glass: 1, 'lamp-light': 2, led: 2, beacon: 2 };

const LAYER = { marking: .015, 'marking-blue': .02 };

export function readLandmark(buf) {
  const n = new DataView(buf).getUint32(0, true), m = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))), { nx, ny } = m.grid, al = v => Math.ceil(v / 4) * 4;
  let p = 4 + n;
  m.h = new Int16Array(buf, p, nx * ny); p += nx * ny * 2;
  m.solid = new Uint8Array(buf, p, Math.ceil(nx / 4) * ny * 2); p = al(p + m.solid.length);
  const idx = m.mats.map(([, , , , t]) => { const a = new Uint32Array(buf, p, t * 3); p += t * 12; return a; });
  m.geo = m.mats.map(([, , , v], i) => { const a = new Uint16Array(buf, p, v * 3); p += v * 6; return [a, idx[i]]; });
  return m;
}

export function placeLandmark(city, st, land, m, terrain) {
  const [X0, Z0, deg] = m.at, c = Math.cos(deg * Math.PI / 180), s = Math.sin(deg * Math.PI / 180), { x: gx, y: gy, cell, nx, ny } = m.grid;
  const world = (x, y) => [c * x + s * y + X0, s * x - c * y + Z0], local = (x, z) => { const u = x - X0, v = z - Z0; return [c * u + s * v, s * u - c * v]; };
  // the plot is tilted as one plane to meet the streets; bending it would push its thin layers through each other
  const M = Array.from({ length: 3 }, () => [0, 0, 0, 0]);
  for (const [i, [ax, az]] of m.plot.entries()) { const [bx, bz] = m.plot[(i + 1) % m.plot.length], n = Math.ceil(Math.hypot(bx - ax, bz - az)); for (let k = 0; k < n; k++) { const x = ax + (bx - ax) * k / n, z = az + (bz - az) * k / n, v = [x - X0, z - Z0, 1, terrain(x, z) - m.y]; for (let a = 0; a < 3; a++) for (let b = 0; b < 4; b++) M[a][b] += v[a] * v[b]; } }
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) if (i !== j) { const f = M[j][i] / M[i][i]; for (let k = 0; k < 4; k++) M[j][k] -= f * M[i][k]; }
  const [A, B, D] = M.map((q, i) => q[3] / q[i]), lift = (x, z) => A * (x - X0) + B * (z - Z0) + D;
  const at = (i, j) => i < 0 || j < 0 || i >= nx || j >= ny || m.h[j * nx + i] === -32768 ? null : m.h[j * nx + i] / 100;
  const height = (x, z) => {
    if (Math.abs(x - X0) > 90 || Math.abs(z - Z0) > 90) return null;
    const [u, v] = local(x, z), a = (u - gx) / cell, b = (v - gy) / cell, i = Math.floor(a), j = Math.floor(b), q = [at(i, j), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1)];
    if (q.some(h => h === null)) return null;
    const f = a - i, g = b - j;
    return m.y + lift(x, z) + (q[0] * (1 - f) + q[1] * f) * (1 - g) + (q[2] * (1 - f) + q[3] * f) * g;
  };
  const w4 = Math.ceil(nx / 4), hit = (i, j) => i >= 0 && j >= 0 && i < nx * 2 && j < ny * 2 && m.solid[j * w4 + (i >> 3)] >> (i & 7) & 1;
  const blocked = (x, z, r, y) => {
    if (Math.abs(x - X0) > 90 || Math.abs(z - Z0) > 90 || y > m.y + 2.6 || y < m.y - 5) return false;
    const [u, v] = local(x, z), q = cell / 2, R = Math.ceil(r / q), i = Math.round((u - gx) / q), j = Math.round((v - gy) / q);
    for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) if (a * a + b * b <= R * R && hit(i + a, j + b)) return true;
    return false;
  };
  // the hole in the city's ground, one cell smaller than the plot
  const mask = new Uint8Array(nx * ny);
  for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) mask[j * nx + i] = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].every(([a, b]) => at(i + a, j + b) !== null) ? 255 : 0;
  const tex = new THREE.DataTexture(mask, nx, ny, THREE.RedFormat); Object.assign(tex, { unpackAlignment: 1, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, needsUpdate: true });
  const hole = { tH: { value: tex }, uH: { value: new THREE.Vector4(X0, Z0, c, s) }, uG: { value: new THREE.Vector4(gx, gy, 1 / (nx * cell), 1 / (ny * cell)) } };

  // ground classes for the grass blades: lawn where the model has grass, nothing elsewhere
  const g = m.mats.findIndex(h => h[0] === 'grass'), lawn = [];
  if (g >= 0) for (let [q, idx] = m.geo[g], i = 0; i < idx.length; i += 3) lawn.push([0, 1, 2].map(a => [0, 1].map(d => q[idx[i + a] * 3 + d] * m.step + m.origin[d])));
  const side = (a, b, x, y) => (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]);
  for (let j = Math.floor((Z0 - 70 - land.z0) / land.px), e = j + 140 / land.px; j < e; j++) for (let i = Math.floor((X0 - 70 - land.x0) / land.px), f = i + 140 / land.px; i < f; i++) {
    const [u, v] = local(land.x0 + (i + .5) * land.px, land.z0 + (j + .5) * land.px);
    if (at(Math.round((u - gx) / cell), Math.round((v - gy) / cell)) === null) continue;
    land.data[j * land.w + i] = lawn.some(([a, b, c]) => { const p = side(a, b, u, v) > 0; return p === side(b, c, u, v) > 0 && p === side(c, a, u, v) > 0; }) ? 0 : 131;
  }
  for (const i of m.hide) Object.assign(city.buildings[i], { own: true, base: m.y + 4 });
  const SP = { palm: 5, shrub: 7 };
  st.plants = (st.plants || []).concat(m.plants.map(([k, x, y, , h, leaf], i) => [SP[k] ?? (leaf === 'leaf-dark' ? 0 : leaf === 'leaf-olive' ? 2 : 1), ...world(x, y), h * (k === 'shrub' ? 1.25 : 1), i]));
  m.bays.forEach(([x, y, a]) => { const [X, Z] = world(x, y); st.cars = (st.cars || []).concat([[X, Z, -(a - deg * Math.PI / 180) ]]); });
  return { height, blocked, hole, world, lift, m };
}

export function drawLandmark({ m, world, lift }, scene, uniforms) {
  const make = pick => {
    const list = m.mats.map((h, i) => [h, m.geo[i]]).filter(([h]) => pick(h[0])), n = list.reduce((s, [h]) => s + h[4] * 3, 0), pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), along = new Float32Array(n), col = new Uint8Array(n * 3), kind = new Uint8Array(n * 4);
    let k = 0; const P = [0, 1, 2].map(() => new THREE.Vector3()), u = new THREE.Vector3(), v = new THREE.Vector3();
    for (const [[name, rgb, site], [q, idx]] of list) {
      const [tex, size] = TEX[name] || [-1, 1], [rough, metal] = SHINE[name] || [.85, 0], c = rgb.map(x => Math.round(Math.min(1, x) * 255)), g = [tex + 1, Math.round(size * 100), Math.round(rough * 100), Math.round(metal * 10) + 20 * (GLOW[name] || 0)];
      for (let i = 0; i < idx.length; i += 3) {
        for (let a = 0; a < 3; a++) { const j = idx[i + a] * 3, [x, z] = world(q[j] * m.step + m.origin[0], q[j + 1] * m.step + m.origin[1]); P[a].set(x, q[j + 2] * m.step + m.origin[2] + m.y + (site ? lift(x, z) + (LAYER[name] || 0) : 0), z); }
        u.subVectors(P[1], P[0]).cross(v.subVectors(P[2], P[0])).normalize();
        const t = (Math.round(Math.atan2(u.x, -u.z) * 180 / Math.PI) + 360) % 180 * Math.PI / 180, tx = Math.cos(t), tz = Math.sin(t);   // whole degrees and one sign, so that neighbouring triangles share one pattern
        for (let a = 0; a < 3; a++, k++) { along[k] = (P[a].x - m.at[0]) * tx + (P[a].z - m.at[1]) * tz; P[a].toArray(pos, k * 3); nor.set([u.x, u.y, u.z], k * 3); col.set(c, k * 3); kind.set(g, k * 4); }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3, true)); geo.setAttribute('aU', new THREE.BufferAttribute(along, 1)); geo.setAttribute('aK', new THREE.BufferAttribute(kind, 4));
    return geo;
  };
  const solid = T.scanned({ vertexColors: true, side: THREE.DoubleSide }, 'landmark', `
    if(dot(wn,cameraPosition-vP)<0.) wn=-wn;
    int L=int(vK.x+.5)-1; bool clad=L==${CLAD}; if(clad) L=${T.PLASTER}; vec3 Tn=normalize(vec3(-wn.z,0.,wn.x)+vec3(1e-5,0.,0.)); bool top=abs(wn.y)>.6; vec2 q=top?vP.xz:vec2(vU,vP.y); float px=max(fwidth(q.x),fwidth(q.y)),det=1.-smoothstep(.1,.8,px);
    if(L>=0){ col*=mix(vec3(1),tx(L,q*vK.y*.01),.75*det)*(.94+.12*fbm(q*.4)); vec2 n=nx(L,q*vK.y*.01)*.8*det; wn=normalize(wn+(top?vec3(n.x,0.,n.y):Tn*n.x+vec3(0.,n.y,0.))); }
    if(clad&&!top){ float o=floor(q.y/.3); vec2 b=vec2(q.x/.6+mod(o,2.)*.5,q.y/.3); col*=1.1*mix(1.,(.93+.1*h21(floor(b)))*(1.-.2*max(step(fract(b.x),.02),step(fract(b.y),.04))),1.-smoothstep(.02,.2,px)); }
    rough=vK.z*.01; float w=floor(vK.w+.5); metal=mod(w,20.)*.1;
    if(w>=40.) emis=col*(.25+night*2.); else if(w>=20.){ float r=h21(floor(vec2(vU/3.2,vP.y/3.1))); emis=vec3(1.,.62,.28)*night*step(.55,r)*(.5+.6*fract(r*7.)); }
  `, { vary: 'varying vec4 vK;varying float vU;', vertex: 'attribute vec4 aK;attribute float aU;', transform: 'vK=aK;vU=aU;', head: 'uniform float night;', extra: { night: uniforms.night } });
  const pane = new THREE.MeshStandardMaterial({ color: 0x5f8f84, roughness: .06, metalness: .1, transparent: true, opacity: .38, depthWrite: false, side: THREE.DoubleSide });
  for (const [pick, mat] of [[n => n !== 'railing-glass', solid], [n => n === 'railing-glass', pane]]) {
    const o = new THREE.Mesh(make(pick), mat); o.castShadow = mat === solid; o.receiveShadow = true; o.matrixAutoUpdate = false; scene.add(o);
  }
}
