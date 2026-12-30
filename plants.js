import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Tree } from '@dgreenheck/ez-tree';
import { CHUNK, phone } from './geo.js';
import { rng } from './buildings.js';
import { LAND } from './ground.js';
import * as T from './textures.js';

// Trees grown with ez-tree (MIT). Within NEAR metres they are real geometry, further away sprites baked from the same models.
const NEAR = 60, MAX_NEAR = 260, FAR = 4500, TILE = phone ? 128 : 256, VIEWS = 8, ELEV = [.1, .75], FRAME = .62;
const GRASS_R = 26, GRASS_STEP = .42, V3 = THREE.Vector3;
const [FICUS, ASH, EUCALYPTUS, PINE, CYPRESS, PALM, WASHINGTONIA, BUSH, HEDGE] = Array(9).keys();

const leafTex = {}, LEAF = 3;
function grow(preset, { seed, tint, leaf, edit }) {
  const t = new Tree();
  t.loadPreset(preset);
  t.options.seed = seed;
  edit?.(t.options);
  t.generate();
  const prep = (g, color, tex) => {
    g = g.toNonIndexed();
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    return { g, color: new THREE.Color(color), tex };
  };
  const parts = [prep(t.branchesMesh.geometry, leaf?.bark || '#8a7a68', t.branchesMesh.material.map), prep(t.leavesMesh.geometry, tint, t.leavesMesh.material.map)];
  leafTex[t.options.leaves.type] = t.leavesMesh.material.map;
  return finish(parts);
}

// normalise to height 1, puff the leaf normals outwards and darken the inside of the crown
function finish(parts) {
  const box = new THREE.Box3();
  for (const p of parts) { p.g.computeBoundingBox(); box.union(p.g.boundingBox); }
  const h = box.max.y, lb = parts[1].g.boundingBox, c = lb.getCenter(new V3()), half = lb.getSize(new V3()).multiplyScalar(.5), v = new V3(), n = new V3();
  parts.forEach(({ g, color }, k) => {
    const P = g.attributes.position, N = g.attributes.normal, col = new Float32Array(P.count * 3), r = rng(k + 3);
    let j = 1;
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i);
      let s = 1;
      if (k) {
        n.subVectors(v, c).divide(half);
        const d = Math.min(1, n.length());
        if (i % 6 === 0) j = .8 + r() * .4;
        s = LEAF * (.5 + .5 * d * d) * (.85 + .2 * n.y) * j;
        n.normalize(); n.y += .5; n.normalize();
        N.setXYZ(i, n.x, n.y, n.z);
      } else s = .55 + .45 * Math.min(1, Math.max(0, 1 - v.y / h));
      col.set([color.r * s, color.g * s, color.b * s], i * 3);
      P.setXYZ(i, v.x / h, v.y / h, v.z / h);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  });
  return { parts, width: Math.max(half.x, half.z) / h };
}

// textured quads scattered by place(i) -> [centre, outward, size, up]
function cards(count, seed, place) {
  const r = rng(seed), P = [], N = [], U = [], t = new V3(), b = new V3();
  for (let i = 0; i < count; i++) {
    const [c, o, s, up] = place(i, r);
    t.crossVectors(up, o).normalize(); b.crossVectors(o, t).normalize();
    const q = (u, w) => { P.push(c.x + (t.x * u + b.x * w) * s, c.y + (t.y * u + b.y * w) * s, c.z + (t.z * u + b.z * w) * s); N.push(o.x, o.y, o.z); U.push(u * .5 + .5, w * .5 + .5); };
    q(-1, -1); q(1, -1); q(1, 1); q(-1, -1); q(1, 1); q(-1, 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  return g;
}
const post = (r0, r1, h) => new THREE.CylinderGeometry(r1, r0, h, 9, 6).translate(0, h / 2, 0).toNonIndexed();

function cypress() {
  const leaves = cards(420, 4, (i, r) => {
    const y = .04 + .94 * i / 420, a = i * 2.4 + r(), rad = .085 * Math.pow(Math.sin(Math.PI * Math.min(1, y * .8 + .2)), .7) * (.7 + .4 * r());
    const o = new V3(Math.cos(a + r() - .5), .25, Math.sin(a + r() - .5)).normalize();
    return [new V3(Math.cos(a) * rad, y, Math.sin(a) * rad), o, .045 + .02 * r(), new V3(0, 1, 0)];
  });
  return finish([{ g: post(.014, .004, .9), color: new THREE.Color('#6b5a48'), tex: null }, { g: leaves, color: new THREE.Color('#5a7345'), tex: leafTex.pine }]);
}
function bush(ry, seed, tint) {
  const leaves = cards(150, seed, (i, r) => {
    const u = 1 - 1.25 * (i + .5) / 150, s = Math.sqrt(1 - u * u), a = i * 2.4 + r(), o = new V3(Math.cos(a) * s, u, Math.sin(a) * s), k = .62 + .3 * r();
    return [new V3(o.x * k * .62, .42 + o.y * k * .5 * ry, o.z * k * .62), o.clone().add(new V3(r() - .5, r() - .5, r() - .5)).normalize(), .15 + .07 * r(), new V3(r() - .5, 1, r() - .5)];
  });
  return finish([{ g: post(.03, .02, .3), color: new THREE.Color('#5e5040'), tex: null }, { g: leaves, color: new THREE.Color(tint), tex: leafTex.ash }]);
}

function frondTexture(fan) {
  const c = document.createElement('canvas'), x = c.getContext('2d'), r = rng(9); c.width = 1024; c.height = 512; x.scale(2, 2); x.lineCap = 'round';
  const line = (x0, y0, x1, y1, w) => { x.strokeStyle = `hsl(${68 + r() * 22},${20 + r() * 16}%,${38 + r() * 22}%)`; x.lineWidth = w; x.beginPath(); x.moveTo(x0, y0); x.quadraticCurveTo((x0 + x1) / 2 + 5, (y0 + y1) / 2, x1, y1); x.stroke(); };
  if (fan) for (let i = 0; i < 44; i++) { const a = (i / 43 - .5) * 2.9; line(170, 128, 170 + Math.cos(a) * (230 + r() * 90), 128 + Math.sin(a) * 122, 3.4); }
  else for (let i = 0; i < 74; i++) for (const s of [-1, 1]) { const t = i / 74, L = 120 * Math.pow(Math.sin(Math.PI * Math.min(1, .14 + t * .84)), .6) * (.85 + r() * .25); line(14 + t * 470, 128, 14 + t * 470 + 34 + r() * 14, 128 + s * L, 2.7); }
  x.fillStyle = '#9b9168'; x.fillRect(0, 126, fan ? 180 : 484, 4);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
function palm(fan) {
  const n = fan ? 46 : 64, len = fan ? .15 : .36, top = fan ? .88 : .74, P = [], N = [], U = [], r = rng(fan ? 5 : 6);
  for (let i = 0; i < n; i++) {
    const a = i * 2.4 + r() * .3, el = 1.25 - 2 * Math.pow(i / n, 1.1) + r() * .15, dead = i > n * .9, S = 6, droop = fan ? .5 : 1.15;
    const pt = [], L = len * (.85 + .3 * r());
    let px = .012, py = top + .01 * r(), e = el;
    for (let s = 0; s <= S; s++) { pt.push([px, py, e]); px += Math.cos(e) * L / S; py += Math.sin(e) * L / S; e -= droop / S * (dead ? 1.6 : 1); }
    const W = fan ? L * .55 : L * .2, ca = Math.cos(a), sa = Math.sin(a);
    const at = (s, w) => { const [q, y, f] = pt[s], fold = Math.abs(w) * W * .45; return [q * ca - Math.sin(f) * -fold * ca * .3 - sa * w * W, y + fold * Math.cos(f), q * sa + ca * w * W]; };
    for (let s = 0; s < S; s++) for (const [w0, w1] of [[-1, 0], [0, 1]]) {
      const q = [[s, w0], [s + 1, w0], [s + 1, w1], [s, w0], [s + 1, w1], [s, w1]];
      for (const [k, w] of q) { P.push(...at(k, w)); N.push(ca * .3, 1, sa * .3); U.push(k / S, w * .5 + .5); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  const trunk = fan ? post(.017, .011, top) : post(.034, .026, top);
  const s = finish([{ g: trunk, color: new THREE.Color(fan ? '#9a8a76' : '#8f7a62'), tex: null }, { g, color: new THREE.Color(fan ? '#8d9a68' : '#808d6c'), tex: frondTexture(fan) }]);
  s.palm = true;
  return s;
}

// one quad facing the camera (or the sun, in the shadow pass) showing the baked view closest to that direction
const SPRITE_VERT = `attribute vec4 iP;attribute vec3 iQ;uniform vec4 uNear;uniform float uRows;`;
const SPRITE = `{
  vec3 cam=(inverse(viewMatrix)*vec4(0.,0.,0.,1.)).xyz, d=cam-(iP.xyz+vec3(0.,.5*iP.w,0.));
  float dh=max(length(d.xz),.001), row=d.y/dh>.42?1.:0., el=row>.5?${ELEV[1]}:${ELEV[0].toFixed(2)}, az=atan(d.x,d.z);
  vec3 r=vec3(d.z,0.,-d.x)/dh, f=vec3(d.x/dh*cos(el),sin(el),d.z/dh*cos(el)), u=cross(f,r);
  float view=mod(floor((az-iQ.x)/6.2831853*${VIEWS}.+.5),${VIEWS}.);
  transformed=iP.xyz+vec3(0.,.5*iP.w,0.)+(r*position.x+u*position.y)*iP.w*${2 * FRAME};
  if(distance(iP.xz,uNear.xy)<uNear.z||distance(iP.xz,uNear.xy)>uNear.w) transformed=vec3(0.,-9e3,0.);
  vS=vec2((view+position.x+.5)/${VIEWS}.,(iQ.y*2.+row+position.y+.5)/uRows); vR=iQ.x; vT=iQ.z;
}`;
const SPRITE_VARY = 'varying vec2 vS;varying float vR,vT;';

function bake(renderer, species) {
  const w = TILE * VIEWS, h = TILE * 2 * species.length, opts = { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 4 };
  const rts = [0, 1].map(() => new THREE.WebGLRenderTarget(w, h, opts)), scene = new THREE.Scene(), cam = new THREE.OrthographicCamera(-FRAME, FRAME, FRAME, -FRAME, .1, 10);
  const white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); white.needsUpdate = true;
  const old = { color: renderer.getClearColor(new THREE.Color()), alpha: renderer.getClearAlpha(), auto: renderer.autoClear };
  renderer.autoClear = false;
  rts.forEach((rt, mode) => {
    renderer.setClearColor(mode ? 0x80ff80 : 0x6b7a4d, 0);
    renderer.setRenderTarget(rt); renderer.clear();
    species.forEach((s, k) => {
      const meshes = s.parts.map(p => new THREE.Mesh(p.g, new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { m: { value: p.tex || white } },
        vertexShader: 'attribute vec3 color;varying vec2 u;varying vec3 c,n;void main(){u=uv;c=color;n=normal;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
        fragmentShader: `uniform sampler2D m;varying vec2 u;varying vec3 c,n;void main(){vec4 t=texture2D(m,u);if(t.a<.45)discard;gl_FragColor=vec4(${mode ? 'normalize(n)*.5+.5' : 'pow(t.rgb*c,vec3(1./2.2))'},1.);}` })));
      scene.add(...meshes);
      for (let row = 0; row < 2; row++) for (let v = 0; v < VIEWS; v++) {
        const a = v / VIEWS * 2 * Math.PI, e = ELEV[row];
        cam.position.set(Math.sin(a) * Math.cos(e) * 4, .5 + Math.sin(e) * 4, Math.cos(a) * Math.cos(e) * 4); cam.lookAt(0, .5, 0); cam.updateMatrixWorld();
        rt.viewport.set(v * TILE, (k * 2 + row) * TILE, TILE, TILE); rt.scissor.copy(rt.viewport); rt.scissorTest = true;
        renderer.setRenderTarget(rt); renderer.render(scene, cam);
      }
      scene.remove(...meshes); meshes.forEach(m => m.material.dispose());
    });
  });
  renderer.setRenderTarget(null); renderer.setClearColor(old.color, old.alpha); renderer.autoClear = old.auto;
  return rts.map(r => r.texture);
}

export function createPlants(city, st, streets, ground, scene, renderer, blocked) {
  const species = [];
  species[FICUS] = grow('Oak Medium', { seed: 11, tint: '#869466', edit: o => { o.leaves.type = 'ash'; o.leaves.size = 2; o.leaves.count = 48; o.branch.length[0] = 20; o.branch.start[1] = .5; o.branch.length[1] = 15; o.branch.children[0] = 9; } });
  species[ASH] = grow('Ash Medium', { seed: 36330, tint: '#98a26c', edit: o => { o.leaves.count = 32; o.leaves.size = 2.2; o.branch.sections[1] = 5; o.branch.sections[2] = 3; o.branch.sections[3] = 2; } });
  species[EUCALYPTUS] = grow('Aspen Medium', { seed: 7, tint: '#959c80', leaf: { bark: '#c9bfae' }, edit: o => { o.leaves.type = 'ash'; o.leaves.size = 2.1; o.leaves.count *= 3; } });
  species[PINE] = grow('Pine Medium', { seed: 5, tint: '#7c9463' });
  species[CYPRESS] = cypress();
  species[PALM] = palm(false);
  species[WASHINGTONIA] = palm(true);
  species[BUSH] = bush(1, 21, '#94a765');
  species[HEDGE] = bush(.95, 33, '#7f9c55');

  // --- where everything stands: [x, z, height, species]
  const H = ground.heightAt, items = [], rand = rng(11);
  const inside = (p, x, z) => { let c = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if (p[i + 1] > z !== p[j + 1] > z && x < (p[j] - p[i]) * (z - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) c = !c; return c; };
  const bays = new Set(st.bays.map(([x, z]) => Math.round(x / 3) + ',' + Math.round(z / 3)));
  const taken = (x, z) => bays.has(Math.round(x / 3) + ',' + Math.round(z / 3)) || st.court.some(([p]) => Math.abs(p[0] / 10 - x) < 80 && Math.abs(p[1] / 10 - z) < 80 && inside(p, x * 10, z * 10));
  const put = (x, z, h, sp, y = H(x, z)) => taken(x, z) || items.push({ x, y: y - .03, z, h, sp, a: rand() * 6.283, t: .78 + rand() * .42 });
  const T_ = city.trees;
  for (let i = 0; i < T_.length; i += 3) {
    const x = T_[i] / 10, z = T_[i + 1] / 10, r = T_[i + 2] / 10, u = rand(), cls = ground.landAt(x, z);
    if (cls === LAND.DRY || cls === LAND.SOIL && u < .8) { put(x, z, 1.1 + r * (.5 + u * .5), BUSH); continue; }
    // whole streets tend to share a species
    const v = Math.sin(Math.floor(x / 70) * 12.99 + Math.floor(z / 70) * 78.23) * 43758.5, zone = (v - Math.floor(v)) * .75 + rand() * .25;
    const sp = u < .035 ? CYPRESS : u < .07 ? WASHINGTONIA : u < .10 ? PALM : r < 1.7 && u < .4 ? BUSH : zone < .42 ? FICUS : zone < .74 ? ASH : zone < .88 ? EUCALYPTUS : PINE;
    const h = sp === BUSH ? 1.2 + r * .6 : sp === CYPRESS ? 7 + u * 120 : sp === WASHINGTONIA ? 9 + rand() * 5 : sp === PALM ? 6 + rand() * 4 : Math.min(15, Math.max(3.4, r * .98 / species[sp].width));
    put(x, z, h, sp);
  }
  for (const [sp, x, z, h] of st.plants || []) put(x, z, h * (.9 + rand() * .2), sp);
  for (const [x, z, r] of st.round) {   // roundabouts: cypresses or palms in a ring of hedges, as on Jabotinsky boulevard
    const tall = rand() < .5 ? CYPRESS : rand() < .5 ? PALM : WASHINGTONIA, n = tall === CYPRESS ? 5 : 3;
    for (let i = 0; i < n; i++) { const a = i / n * 6.283; put(x + Math.cos(a) * (i ? 1.3 : 0), z + Math.sin(a) * (i ? 1.3 : 0), (tall === CYPRESS ? 8 : 7) + rand() * 3, tall); }
    if (r > 4.5) for (let a = 0; a < 6.283; a += 1 / (r * .62)) if (Math.floor(a / .785) % 2) put(x + Math.cos(a) * r * .62, z + Math.sin(a) * r * .62, 1, HEDGE);
  }
  for (const b of st.bed) {
    const xs = b.filter((_, i) => i % 2 === 0), zs = b.filter((_, i) => i % 2), x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs), n = Math.min(400, (x1 - x0) * (z1 - z0) / 250);
    for (let i = 0; i < n; i++) { const x = x0 + rand() * (x1 - x0), z = z0 + rand() * (z1 - z0); if (inside(b, x, z)) put(x / 10, z / 10, .6 + rand() * .7, BUSH); }
  }
  for (const [h, l] of streets.hedges) for (let i = 0; i + 3 < l.length; i += 2) {
    const ax = l[i] / 10, az = l[i + 1] / 10, bx = l[i + 2] / 10, bz = l[i + 3] / 10, L = Math.hypot(bx - ax, bz - az);
    for (let s = .3; s < L; s += h * .62) put(ax + (bx - ax) * s / L, az + (bz - az) * s / L, h * (1.05 + rand() * .2), HEDGE);
  }
  // palms in pairs along the boulevards, just behind the pavement
  for (const r of streets.roads) if ((r.c === 'secondary' || r.c === 'tertiary') && !r.b && !st.own?.has(r.id)) {
    const sp = rand() < .5 ? WASHINGTONIA : PALM;
    if (rand() < .55) for (let i = 1; i < r.pts.length - 1; i += 2) { const p = r.pts[i], o = (i & 2 ? 1 : -1) * (r.w / 2 + 3.6), x = p.x + p.mx * o, z = p.z + p.mz * o; if (ground.landAt(x, z) >= 0 && !blocked(x, z, 2, H(x, z) + 1)) put(x, z, 6.5 + rand() * 3, sp); }
  }

  // --- far: sprites, one instanced mesh per chunk
  const [atlas, atlasN] = bake(renderer, species);
  const uNear = { value: new THREE.Vector4(1e6, 1e6, NEAR, FAR) }, extra = { tA: { value: atlas }, tAN: { value: atlasN }, uNear, uRows: { value: 2 * species.length } };
  const sprite = T.scanned({ alphaTest: .4, side: THREE.DoubleSide }, 'sprite', `
    vec4 t=texture2D(tA,vS); alpha=t.a; float e=max(fwidth(vS.x)*${VIEWS * TILE}.,1.); alpha*=1.+.25*log2(e);
    col=pow(t.rgb,vec3(2.2))*vT; vec3 n=texture2D(tAN,vS).xyz*2.-1.; float c=cos(vR),s=sin(vR); wn=vec3(c*n.x+s*n.z,n.y,-s*n.x+c*n.z); rough=.95; emis=col*uDay*.75;
  `, { vary: SPRITE_VARY, vertex: SPRITE_VERT, transform: SPRITE, head: 'uniform sampler2D tA,tAN;', extra });
  const spriteDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  spriteDepth.onBeforeCompile = s => {
    Object.assign(s.uniforms, extra);
    s.vertexShader = SPRITE_VARY + SPRITE_VERT + '\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + SPRITE);
    s.fragmentShader = SPRITE_VARY + 'uniform sampler2D tA;\n' + s.fragmentShader.replace('#include <map_fragment>', 'if(texture2D(tA,vS).a<.4) discard;');
  };
  const quad = new THREE.PlaneGeometry(1, 1), chunks = new Map();
  for (const it of items) { const k = Math.floor(it.x / CHUNK) + ',' + Math.floor(it.z / CHUNK); if (!chunks.has(k)) chunks.set(k, []); chunks.get(k).push(it); }
  for (const list of chunks.values()) {
    const g = new THREE.InstancedBufferGeometry(); g.index = quad.index; g.attributes.position = quad.attributes.position; g.attributes.normal = quad.attributes.normal; g.attributes.uv = quad.attributes.uv;
    g.setAttribute('iP', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap(i => [i.x, i.y, i.z, i.h])), 4));
    g.setAttribute('iQ', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap(i => [i.a, i.sp, i.t])), 3));
    const box = new THREE.Box3().setFromPoints(list.map(i => new V3(i.x, i.y, i.z))).expandByScalar(16);
    g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    const m = new THREE.Mesh(g, sprite); m.customDepthMaterial = spriteDepth; m.castShadow = true; m.matrixAutoUpdate = false;
    scene.add(m);
  }

  // --- near: real geometry, refilled as the camera moves
  const dummy = new THREE.Object3D(), color = new THREE.Color();
  const near = species.map((s, k) => s.parts.map((p, i) => {
    const leaf = i === 1, max = k >= BUSH ? 900 : MAX_NEAR;
    const mat = new THREE.MeshStandardMaterial({ map: p.tex, vertexColors: true, roughness: leaf ? .75 : .95, alphaTest: leaf ? .35 : 0, side: leaf ? THREE.DoubleSide : THREE.FrontSide });
    if (leaf) mat.onBeforeCompile = sh => {
      sh.uniforms.uTime = T.uniforms.uTime; sh.uniforms.uDay = T.uniforms.uDay;
      sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        { float ph=instanceMatrix[3].x*.7+instanceMatrix[3].z*.5; transformed.xz+=vec2(sin(uTime*1.3+ph+position.y*5.),cos(uTime*1.1+ph))*.006*position.y+sin(uTime*4.+position.x*40.+position.z*31.)*.0015; }`);
      // both faces of a leaf use the crown normal; light also passes through
      sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal=normalize(vNormal);vec3 nonPerturbedNormal=normal;')
        .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=diffuseColor.rgb*uDay*.42;').replace('void main() {', 'uniform float uDay;\nvoid main() {')
        .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb=mix(vec3(dot(diffuseColor.rgb,vec3(.3,.6,.1))),diffuseColor.rgb,.72)*1.12; diffuseColor.a*=1.+.3*log2(max(1.,fwidth(vMapUv.x)*256.));');
    };
    const m = new THREE.InstancedMesh(p.g, mat, max);
    m.castShadow = true; m.frustumCulled = false; m.count = 0;
    m.setColorAt(0, color.set(0xffffff));
    if (leaf) m.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: p.tex, alphaTest: .4, side: THREE.DoubleSide });
    scene.add(m);
    return m;
  }));
  const grid = new Map(), G = 40;
  for (const it of items) { const k = Math.floor(it.x / G) + ',' + Math.floor(it.z / G); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(it); }

  // --- grass and weeds around the feet
  const blades = (() => {
    const P = [], N = [], C = [], r = rng(2);
    for (let i = 0; i < 16; i++) {
      const a = r() * 6.283, d = r() * .26, x = Math.cos(a) * d, z = Math.sin(a) * d, b = r() * 6.283, w = .009 + r() * .008, h = .5 + r() * .5, l = .22 * r(), cx = Math.cos(b), cz = Math.sin(b);
      const p = (t, s) => [x + cx * w * s * (1 - t) - cz * l * t * t, h * t, z + cz * w * s * (1 - t) + cx * l * t * t];
      for (const [t, s] of [[0, -1], [0, 1], [.55, 1], [0, -1], [.55, 1], [.55, -1], [.55, -1], [.55, 1], [1, 0]]) { P.push(...p(t, s)); N.push(0, 1, 0); const c = .45 + .75 * t; C.push(c, c, c); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
    return g;
  })();
  const bladeMat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: .8 });
  bladeMat.onBeforeCompile = sh => {
    sh.uniforms.uTime = T.uniforms.uTime;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed.xz+=sin(uTime*1.7+instanceMatrix[3].xz*.6)*.09*position.y*position.y;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal=normalize(vNormal);vec3 nonPerturbedNormal=normal;');
  };
  const grass = new THREE.InstancedMesh(blades, bladeMat, 14000);
  grass.receiveShadow = true; grass.frustumCulled = false; grass.count = 0; grass.setColorAt(0, color);
  scene.add(grass);

  const last = new V3(1e9), lastG = new V3(1e9);
  function refill(x, z) {
    uNear.value.x = x; uNear.value.y = z;
    const count = species.map(() => 0), R = Math.ceil(NEAR / G);
    for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++) for (const it of grid.get((Math.floor(x / G) + i) + ',' + (Math.floor(z / G) + j)) || []) {
      const ms = near[it.sp];
      if (Math.hypot(it.x - x, it.z - z) >= NEAR || count[it.sp] >= ms[0].instanceMatrix.count) continue;
      dummy.position.set(it.x, it.y, it.z); dummy.rotation.y = it.a; dummy.scale.setScalar(it.h); dummy.updateMatrix();
      for (const m of ms) { m.setMatrixAt(count[it.sp], dummy.matrix); m.setColorAt(count[it.sp], color.setScalar(it.t)); }
      count[it.sp]++;
    }
    near.forEach((ms, k) => ms.forEach(m => { m.count = count[k]; m.instanceMatrix.needsUpdate = m.instanceColor.needsUpdate = true; }));
  }
  function mow(x, z) {
    let n = 0;
    const s = GRASS_STEP, i0 = Math.floor(x / s), j0 = Math.floor(z / s), R = Math.ceil(GRASS_R / s);
    for (let i = i0 - R; i <= i0 + R && n < 14000; i++) for (let j = j0 - R; j <= j0 + R && n < 14000; j++) {
      const h = Math.sin(i * 127.1 + j * 311.7) * 43758.5453, u = h - Math.floor(h), g = u * 97 % 1, px = (i + u) * s, pz = (j + g) * s, d = Math.hypot(px - x, pz - z);
      if (d > GRASS_R) continue;
      const c = ground.landAt(px, pz);
      if (c !== LAND.GRASS && !(c === LAND.DRY && u < .4) && !(c === LAND.SOIL && u < .08) && !(c === LAND.BED && u < .05)) continue;
      const lawn = c === LAND.GRASS, k = Math.min(1, (GRASS_R - d) / 7);
      dummy.position.set(px, H(px, pz) - .01, pz); dummy.rotation.y = u * 40; dummy.scale.set(1, (lawn ? .09 + g * .08 : .16 + g * .25) * k, 1); dummy.updateMatrix();
      grass.setMatrixAt(n, dummy.matrix);
      grass.setColorAt(n++, lawn ? color.setRGB(.13 + g * .09, .185 + g * .06, .04) : color.setRGB(.36 + g * .1, .29 + g * .08, .14));
    }
    grass.count = n; grass.instanceMatrix.needsUpdate = grass.instanceColor.needsUpdate = true;
  }
  return {
    count: items.length, species,
    update({ position: p }) {
      if (Math.hypot(p.x - last.x, p.z - last.z) > 5) { refill(p.x, p.z); last.copy(p); }
      grass.visible = p.y - H(p.x, p.z) < 14;
      if (grass.visible && Math.hypot(p.x - lastG.x, p.z - lastG.z) > 2.5) { mow(p.x, p.z); lastG.copy(p); }
    },
  };
}
