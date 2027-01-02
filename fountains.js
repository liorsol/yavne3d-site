import * as THREE from 'three';
import * as T from './textures.js';

// The two fountain roundabouts of Hativat Givati. Places come from the air photo, shapes and heights from street pictures (see their folders in buildings/).
const local = { vary: 'varying vec3 vL;varying float vH;', transform: `vL=position; vH=1.;
  #ifdef USE_INSTANCING
  vH=length(instanceMatrix[1].xyz);
  #endif` };
const two = { side: THREE.DoubleSide }, circle = 64;

function materials() {
  return {
    ...Object.fromEntries([['stone', 0xb9ad98], ['sandstone', 0xd6bd92]].map(([k, color]) => [k, T.scanned({ color, ...two }, 'fountain-stone', `float a=atan(vL.z,vL.x)*5.; vec2 q=abs(vW.y)>.5?vL.xz:vec2(a,vL.y); col*=tx(${T.CONCRETE},q*.5)*(.85+.3*vn(q*3.)); if(abs(vW.y)<.5&&fwidth(a)<.05) col*=.72+.28*step(.03,fract(a/.62)); rough=.85;`, local)])),
    water: T.scanned({ color: 0x5fa9b4 }, 'fountain-water', `vec2 p=vL.xz,q=p+vec2(sin(p.y*1.7+uTime*.8),cos(p.x*1.9-uTime*.7))*.22; float n=smoothstep(.08,.02,fwidth(p.x)),c=1.-abs(vn(q*1.6+uTime*.25)-vn(q*1.6-uTime*.2+7.))*3.2; col*=.85+.6*pow(clamp(c,0.,1.),5.)*n; wn=normalize(vec3((vn(p*3.1+uTime*1.3)-.5)*.3*n,1.,(vn(p.yx*3.1-uTime*1.1+9.)-.5)*.3*n)); rough=.07;`, local),
    foam: T.scanned({ color: 0xf4f8fa, ...two }, 'fountain-foam', `float y=vL.y*vH,a=atan(vL.z,vL.x)*2.2,n=fbm(vec2(a+vH*3.,y*2.2-uTime*3.4)); if(n<.36+.2*vL.y) discard; col*=.8+.35*n; wn=normalize(vec3(wn.x,.7,wn.z)); rough=.5; emis=col*uDay*.22;`, local),
    fall: T.scanned({ color: 0xeaf3f6, ...two }, 'fountain-fall', `float a=atan(vL.z,vL.x)*16.,n=vn(vec2(a*2.,vL.y*3.+uTime*4.)); if(n<.3) discard; col*=.65+.45*n; rough=.25; emis=col*uDay*.12;`, local),
    mosaic: T.scanned({ color: 0x2f8a8c }, 'fountain-mosaic', `vec2 q=vec2(abs(vW.x)>abs(vW.z)?vL.z:vL.x,vL.y)/.05,c=floor(q),f=abs(fract(q)-.5); float d=smoothstep(.6,.2,fwidth(q.x)),h=h21(c+31.); col=mix(col,h<.3?vec3(.02,.16,.2):h<.75?vec3(.05,.3,.32):vec3(.2,.48,.44),d*.85); col*=mix(1.,step(max(f.x,f.y),.44)*.4+.6,d); rough=.3;`, local),
    rock: T.scanned({ color: 0x7d5342, ...two }, 'fountain-rock', `vec2 q=abs(vW.y)>.6?vL.xz:vec2(vL.x+vL.z,vL.y); col*=tx(${T.STONE},q*.35)*(.6+.7*fbm(vL.xz*2.+vL.y*3.)); rough=.75;`, local),
    steel: new THREE.MeshStandardMaterial({ color: 0xe2d9c6, metalness: .65, roughness: .35, ...two }),
  };
}

const lathe = (p, n = circle) => new THREE.LatheGeometry(p.map(([r, y]) => new THREE.Vector2(r, y)), n);
// outer wall, coping and inner face each on their own, so that the edges stay sharp
const basin = (R, H, rim) => [[[R, -.4], [R, H - .08]], [[R + .04, H - .08], [R + .04, H]], [[R + .04, H], [R - rim, H]], [[R - rim, H], [R - rim, H - .5]]].map(p => lathe(p));
const JET = [[1.5, .01], [.8, .05], [.9, .25], [.75, .5], [.5, .78], [.26, .94], [.03, 1]];

// a sheet of steel that rises like a wave and comes down to a point: [along, up, half width]
const WAVE = [[0, -.3, .62], [-.12, .5, .66], [.02, 1.15, .66], [.42, 1.62, .55], [1, 1.78, .4], [1.6, 1.55, .24], [2.05, 1.05, .12], [2.3, .45, .03]];
function wave(deg, size, end) {
  const c = new THREE.CatmullRomCurve3(WAVE.map(p => new THREE.Vector3(...p))), a = deg * Math.PI / 180, u = [Math.cos(a), Math.sin(a)], pos = [], idx = [], n = 32;
  for (let i = 0; i <= n; i++) {
    const p = c.getPoint(i / n * end);
    for (const s of [-1, 0, 1]) { const o = s * p.z, x = p.x - (s ? .12 : 0) * p.z; pos.push((u[0] * x - u[1] * o) * size, p.y * size, (u[1] * x + u[0] * o) * size); }
    if (i) for (const k of [0, 1]) { const q = 3 * i + k; idx.push(q - 3, q - 2, q + 1, q - 3, q + 1, q); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

// sago palm one metre high: a short trunk under a crown of arching, feathered leaves
function cycad() {
  const pos = [], col = [], N = 38, S = 6, leaf = new THREE.Color(0x4a5a2c), dark = new THREE.Color(0x5b4634);
  for (let i = 0; i < N; i++) {
    const a = i * 2.4, e0 = 1.35 - 1.15 * i / N, L = .95 - .15 * (i % 3) * .5, ca = Math.cos(a), sa = Math.sin(a); let r = .05, y = .32, e = e0; const P = [];
    for (let s = 0; s <= S; s++) { P.push([r, y]); r += Math.cos(e) * L / S; y += Math.sin(e) * L / S; e -= 1.25 / S; }
    const at = (s, w) => { const W = .055 * Math.sin(Math.PI * (.12 + .86 * s / S)); return [P[s][0] * ca - w * W * sa, P[s][1] + Math.abs(w) * W * .5, P[s][0] * sa + w * W * ca]; };
    for (let s = 0; s < S; s++) for (const w of [-1, 1]) { const q = [at(s, 0), at(s, w), at(s + 1, w), at(s, 0), at(s + 1, w), at(s + 1, 0)]; for (const p of q) { pos.push(...p); const k = .7 + .5 * s / S; col.push(leaf.r * k, leaf.g * k, leaf.b * k); } }
  }
  const t = new THREE.CylinderGeometry(.1, .13, .36, 8).toNonIndexed(); t.translate(0, .16, 0);
  pos.push(...t.attributes.position.array); for (let i = 0; i < t.attributes.position.count; i++) col.push(dark.r, dark.g, dark.b);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.computeVertexNormals();
  return g;
}

export function createFountains(scene, ground) {
  const on = (g, x, z) => ground.heightAt(g.position.x + x, g.position.z + z) - g.position.y;   // the street is not level
  const M = materials(), sago = cycad(), green = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .8, ...two }), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  const start = (x, z) => { const g = new THREE.Group(); g.position.set(x, ground.heightAt(x, z), z); scene.add(g); return g; };
  const add = (g, geo, mat, x = 0, y = 0, z = 0, shadow = true) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = shadow; m.receiveShadow = true; g.add(m); return m; };
  const many = (g, geo, mat, list, shadow) => { const m = new THREE.InstancedMesh(geo, mat, list.length); list.forEach(([x, y, z, w, h], i) => m.setMatrixAt(i, m4.compose(new THREE.Vector3(x, y, z), q.setFromAxisAngle(up, i * 1.7), new THREE.Vector3(w, h, w)))); m.castShadow = shadow; m.receiveShadow = true; m.computeBoundingSphere(); g.add(m); };
  const pool = (g, x, z, R, H, rim, wl, wall = M.stone) => { for (const b of basin(R, H, rim)) add(g, b, wall, x, 0, z); const w = new THREE.CircleGeometry(R - rim, circle); w.rotateX(-Math.PI / 2); add(g, w, M.water, x, wl, z, false); };
  const jet = lathe([...JET, ...JET.slice(1).map(([r, y]) => [r * .5, y * .97]).reverse()], 12);

  const kerb = (g, R) => {   // black and white stones at the edge of the lawn
    const n = Math.round(R * 2 * Math.PI / 2) * 2, geo = new THREE.BoxGeometry(.22, .3, R * 2 * Math.PI / n), m = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ roughness: .8 }), n), c = [new THREE.Color(0xc9c7c0), new THREE.Color(0x2b2c2e)];
    for (let i = 0; i < n; i++) { const a = i / n * 2 * Math.PI; m.setMatrixAt(i, m4.compose(new THREE.Vector3(Math.cos(a) * R, on(g, Math.cos(a) * R, Math.sin(a) * R) + .02, Math.sin(a) * R), q.setFromAxisAngle(up, -a), new THREE.Vector3(1, 1, 1))); m.setColorAt(i, c[i % 2]); }
    m.receiveShadow = true; m.computeBoundingSphere(); g.add(m);
  };

  {   // Givati and Jabotinsky: three round basins on three levels, steel waves and jets
    const X = -395.5, Z = 765, g = start(X, Z), jets = []; kerb(g, 31.4);
    const A = [-2.5, -3.4, 5.3, .95], B = [3.2, -10, 5.2, .65], C = [6.5, -1.5, 4.9, .42];
    for (const [x, z, R, H] of [A, B, C]) pool(g, x, z, R, H, .35, H - .1);
    for (const [[, , , H], x, z, deg, size, end] of [[A, -5, -3.7, 200, 1.15, .8], [A, -.5, -5.7, 290, 1.1, 1], [B, .2, -10.5, 215, 1.15, 1], [B, 5, -12.5, 320, 1.25, .75], [C, 3.5, -2.5, 120, 1, 1], [C, 8.5, -4.3, 20, 1.05, .8]]) add(g, wave(deg, size, end), M.steel, x, H - .1, z);
    for (const [x, z, R, H] of [A, B, C]) {
      for (const [a, r, h] of [[.3, 1.1, 2.6], [2.4, 1.5, 2.9], [4.4, 1.2, 2.4]]) jets.push([x + Math.cos(a) * r, H - .1, z + Math.sin(a) * r, .3, h]);
      for (let i = 0; i < 6; i++) { const a = i * 1.047 + .5; jets.push([x + Math.cos(a) * R * .68, H - .1, z + Math.sin(a) * R * .68, .17, .75]); }
    }
    many(g, jet, M.foam, jets, false);
    // the water of the upper basin runs over its rim into the lower one
    const over = new THREE.CylinderGeometry(A[2] + .1, A[2] + .16, .62, 24, 1, true, Math.PI / 2 - .5, .62), lip = new THREE.RingGeometry(A[2] - .4, A[2] + .1, 24, 1, -.12, .62); lip.rotateX(-Math.PI / 2);
    add(g, over, M.fall, A[0], .66, A[1], false); add(g, lip, M.fall, A[0], .965, A[1], false);
    const sagos = [], rnd = i => { const s = Math.sin(i * 127.1) * 43758.5; return s - Math.floor(s); };
    for (const [a0, a1] of [[-2.35, -1.3], [-.72, .05], [2.35, 3.3], [.8, 1.75]]) for (let a = a0, i = 0; a < a1; a += .062, i++) { const r = 30.2 - 2.1 * (i % 3) - rnd(i + a0) * .7; sagos.push([Math.cos(a) * r, on(g, Math.cos(a) * r, Math.sin(a) * r), Math.sin(a) * r, 1.05 + .3 * rnd(i), 1 + .3 * rnd(i + 9)]); }
    many(g, sago, green, sagos, true);
  }

  {   // Givati and Kdoshei Kahir: a slab of rock on a pillar of turquoise mosaic
    const g = start(345, 1025.6);
    kerb(g, 8.5); pool(g, 0, 0, 5, .52, .4, .4, M.sandstone);
    add(g, new THREE.BoxGeometry(1.9, 1.4, 1.9), M.mosaic, 0, .5, 0).rotation.y = .3;
    const slab = lathe([[0, 1.15], [1.2, 1.16], [1.72, 1.28], [1.88, 1.45], [1.84, 1.62], [1.7, 1.68], [1.45, 1.62], [0, 1.6]], 40), p = slab.attributes.position;
    for (let i = 0; i < p.count; i++) { const a = Math.atan2(p.getZ(i), p.getX(i)), k = 1 + .05 * Math.sin(a * 3 + 1) + .035 * Math.sin(a * 7) + .02 * Math.sin(a * 13 + 2); p.setXYZ(i, p.getX(i) * k, p.getY(i) + .05 * Math.sin(a * 5 + p.getY(i) * 9) * Math.min(1, Math.hypot(p.getX(i), p.getZ(i))), p.getZ(i) * k); }
    slab.computeVertexNormals(); add(g, slab, M.rock);
    const wet = new THREE.CircleGeometry(1.55, 32); wet.rotateX(-Math.PI / 2); add(g, wet, M.water, 0, 1.65, 0, false);
    const jets = [[0, 1.62, 0, .78, 1.7], [.3, 1.62, .2, .5, 1.4], [-.25, 1.62, -.2, .5, 1.5]];
    for (let i = 0; i < 4; i++) { const a = i * 1.571 + .95; jets.push([Math.cos(a) * 2.7, .4, Math.sin(a) * 2.7, .3, 1]); }
    many(g, jet, M.foam, jets, false);
    many(g, sago, green, Array.from({ length: 8 }, (_, i) => { const a = i * .785 + .25; return [Math.cos(a) * 6.9, on(g, Math.cos(a) * 6.9, Math.sin(a) * 6.9) + .05, Math.sin(a) * 6.9, 1.25, 1.25]; }), true);
  }
}
