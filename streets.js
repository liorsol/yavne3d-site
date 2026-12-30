import * as THREE from 'three';
import { Floats, CHUNK } from './geo.js';
import { rng, segDist, inPoly, ringM } from './buildings.js';
import * as T from './textures.js';

const STEP = 8, DETAIL_DIST = 700, WALL_DIST = 900, GRID = 40, ROAD = .04, CURB = .17;
const [DRIVE, PAINT, DASH, WALK, KERB, STRIPE, DIRT, BALLAST, STEEL, FOOT, ZEBRA, COURT, POOL] = Array(13).keys();
const C = h => new THREE.Color(h);

const material = () => T.scanned({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }, 'street', `
  int k=int(vR.y+.5); float a=vR.x; vec2 p=vP.xz; float w=max(fwidth(p.x),fwidth(p.y)),near=1.-smoothstep(.04,.4,w),mid=vn(p*.23+31.); bool up=abs(wn.y)>.7; vec2 n=vec2(0);
  if(k==${DRIVE}){
    float old=smoothstep(.35,.7,fbm(p*.017+5.)); vec3 g=tx(${T.ASPHALT},p*.55); vec3 m=txs(${T.ASPHALT_FAR},p*.071);
    col=mix(vec3(.098,.098,.102),vec3(.19,.185,.178),old)*mix(vec3(1),g,.9)*mix(vec3(1),m,.55)*(.85+.3*mid);
    vec2 pc=floor(p/11.+vn(p*.05)*.3); if(h21(pc)>.86){ vec2 f=abs(fract(p/11.+vn(p*.05)*.3)-.5); if(max(f.x*1.6,f.y)<.23) col*=.68; }
    float cr=abs(vn(p*.7+vn(p*2.)*.8)-.5); col*=1.-.45*old*near*(1.-smoothstep(.004,.016,cr));
    n=nx(${T.ASPHALT},p*.55)*.8; rough=.86-.1*mid;
  } else if(k==${PAINT}||k==${DASH}||k==${ZEBRA}){
    if(k==${DASH}&&fract(a/9.)>.36) discard;
    if(k==${ZEBRA}&&fract(a)>.5) discard;
    float wear=smoothstep(.25,.62,fbm(p*3.1)); alpha=1.; col*=mix(.42,1.,mix(.75,wear,near))*mix(vec3(1),tx(${T.ASPHALT},p*.55),.4); rough=.7;
  } else if(k==${WALK}||k==${FOOT}){
    float s=k==${WALK}?.62:.5; if(up){ col*=mix(vec3(1),txs(${T.PAVERS},p*s),.95)*(.82+.36*mid)*(.8+.35*fbm(p*.9)); n=nxs(${T.PAVERS},p*s); } rough=.84;
  } else if(k==${KERB}||k==${STRIPE}){
    if(k==${STRIPE}&&fract(a/2.)>.5) col=vec3(.62,.61,.58);
    col*=mix(vec3(1),tx(${T.CONCRETE},vec2(a,vP.y+p.x)*.5),.8)*(1.-.5*near*step(.975,fract(a)))*(.75+.4*fbm(p*2.3)); rough=.8;
  } else if(k==${DIRT}){ col*=tx(${T.SOIL},p*.35)*(.8+.4*mid); n=nx(${T.SOIL},p*.35); }
  else if(k==${BALLAST}){ col*=tx(${T.GRAVEL},p*.5); n=nx(${T.GRAVEL},p*.5)*1.5; if(fract(a/.65)<.38) col*=mix(1.,.6,near); }
  else if(k==${POOL}){ vec2 q=p+vec2(sin(p.y*1.7+uTime*.8),cos(p.x*1.9-uTime*.7))*.22; float c=1.-abs(vn(q*1.6+uTime*.25)-vn(q*1.6-uTime*.2+7.))*3.2; col*=.82+.5*pow(clamp(c,0.,1.),5.)*near; n=(vec2(vn(p*2.1+uTime*.7),vn(p.yx*2.1-uTime*.6+9.))-.5)*.14; rough=.06; }
  else if(k==${COURT}){ col*=mix(vec3(1),tx(${T.ASPHALT},p*.6),.5)*(.85+.3*mid); }
  else { rough=.35; metal=.8; }
  if(up) wn=normalize(wn+vec3(n.x,0.,n.y)*near*sign(wn.y));
`, { vary: 'varying vec2 vR;', vertex: 'attribute vec2 aR;', transform: 'vR=aR;' });

const wallMaterial = () => T.scanned({ vertexColors: true, side: THREE.DoubleSide }, 'gardenwall', `
  int k=int(vR.z+.5); vec2 q=vR.xy;
  if(k==0){ col*=txs(${T.STONE},q*.42)*(.8+.4*fbm(q*.8)); vec2 n=nxs(${T.STONE},q*.42); wn=normalize(wn+vec3(-vW.z,0.,vW.x)*n.x+vec3(0.,1.,0.)*n.y); }
  else if(k==1){ col*=tx(${T.PLASTER},q*.5)*(1.-.35*smoothstep(.45,.9,vn(vec2(q.x*2.5,q.y*.2))))*mix(.65,1.,smoothstep(0.,.5,q.y)); }
  else if(k==3){ vec2 g=abs(fract(vec2(q.x+q.y,q.x-q.y)/.09)-.5); float f=max(fwidth(q.x),fwidth(q.y)); bool post=fract(q.x/3.)<.022; if(!post&&(f<.02?max(g.x,g.y)<.42:fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715))))>.13)) discard; rough=.6; }
  else if(k==5){ float H=(vR.z-5.)*20.,e=max(fwidth(q.x),fwidth(q.y)); bool metalic=fract(q.x/2.5)<.024||q.y<H&&(e<.05?fract(q.x/.14)<.2:false)||abs(q.y-H+.17)<.025||abs(q.y-.12)<.025;
    if(metalic){ col=vec3(.2,.22,.23); rough=.5; metal=.4; } else { if(q.y>H-.2-.03*vn(vec2(q.x*2.,1.))&&(e<.05||fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715))))>.25)) discard; col*=.75+.5*vn(vec2(q.x*5.,q.y*.7)); } }
  else if(k==6){ vec2 z=vec2(.45,.22),b=vec2(q.x+mod(floor(q.y/z.y),2.)*z.x*.5,q.y)/z,j=step(abs(fract(b)-.5),vec2(.48,.46)); float f=1.-smoothstep(.05,.2,max(fwidth(q.x),fwidth(q.y))); col*=tx(${T.PLASTER},q*.5)*mix(1.,(.88+.18*h21(floor(b)))*(.7+.3*j.x*j.y),f); }
  else if(k==7){ float x=fract(q.x/1.3)*1.3,y=mod(q.y,.55),e=max(fwidth(q.x),fwidth(q.y)); if(x>.05&&y>.2&&fract((y-.2)/.07)>.6&&(e<.03||fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715))))>.6)) discard; rough=.45; metal=.3; }
  else { float pk=fract(q.x/.12); bool rail=fract(q.y*1.35)<.06; if(max(fwidth(q.x),fwidth(q.y))<.05){ if(pk>.22&&!rail) discard; } else if(fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715))))>.3) discard; rough=.5; metal=.4; }
  if(k<2&&abs(wn.y)>.7) col*=1.1;
`, { vary: 'varying vec3 vR;', vertex: 'attribute vec3 aR;', transform: 'vR=aR;' });

function resample(l) {
  const pts = [];
  for (let i = 0; i + 3 < l.length; i += 2) {
    const ax = l[i] / 10, az = l[i + 1] / 10, bx = l[i + 2] / 10, bz = l[i + 3] / 10, len = Math.hypot(bx - ax, bz - az);
    if (len < 0.05) continue;
    const n = Math.ceil(len / STEP);
    for (let j = pts.length ? 1 : 0; j <= n; j++) pts.push({ x: ax + (bx - ax) * j / n, z: az + (bz - az) * j / n });
  }
  let s = 0;
  pts.forEach((p, i) => {
    if (i) s += Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z);
    const dir = (a, b) => { if (!a || !b) return null; const L = Math.hypot(b.x - a.x, b.z - a.z) || 1; return [(b.x - a.x) / L, (b.z - a.z) / L]; };
    const u = dir(pts[i - 1], p), v = dir(p, pts[i + 1]), a = u || v, b = v || u;
    // right-hand normal (-tz,tx), mitred
    let mx = -a[1] - b[1], mz = a[0] + b[0];
    const L = Math.hypot(mx, mz);
    if (L < 1e-3) { mx = -b[1]; mz = b[0]; } else { mx /= L; mz /= L; }
    const k = 1 / Math.max(0.5, mx * -b[1] + mz * b[0]);
    Object.assign(p, { s, mx: mx * k, mz: mz * k, tx: b[0], tz: b[1] });
  });
  return pts;
}

export function createStreets(city, st, ground, scene) {
  const H = ground.roadAt, cull = [];
  const bucket = (map, x, z) => {
    const k = Math.floor(x / CHUNK) + ',' + Math.floor(z / CHUNK);
    if (!map.has(k)) map.set(k, new Floats());
    return map.get(k);
  };
  const roads = city.roads.map((r, id) => ({ ...r, id, pts: resample(r.l) })).filter(r => r.pts.length > 1);
  const segs = new Map();
  for (const r of roads) if (r.c !== 'foot' && r.c !== 'track' && !r.b) r.pts.slice(1).forEach((b, i) => {
    const a = r.pts[i], seg = { a, b, hw: r.w / 2, id: r.id };
    const keys = new Set([a, b, { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }].map(p => Math.floor(p.x / GRID) + ',' + Math.floor(p.z / GRID)));
    for (const k of keys) { if (!segs.has(k)) segs.set(k, []); segs.get(k).push(seg); }
  });
  const onRoad = (x, z, self, margin) => {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++)
      for (const g of segs.get((Math.floor(x / GRID) + i) + ',' + (Math.floor(z / GRID) + j)) || [])
        if (g.id !== self && segDist(x, z, g.a.x, g.a.z, g.b.x, g.b.z) < g.hw + margin) return true;
    return false;
  };

  const base = new Map(), detail = new Map();
  const quad = (map, A, B, Cc, D, color, kind) => {
    const out = bucket(map, (A[0] + Cc[0]) / 2, (A[2] + Cc[2]) / 2);
    for (const t of [A, B, Cc, A, Cc, D]) out.push(t[0], t[1], t[2], color.r, color.g, color.b, t[3] || 0, kind);
  };
  // merged road / pavement surface, cut along the terrain grid
  // `fine`: lie on the drawn ground; where it bends, or on the banks of a stream, in pieces of about a metre
  const split = (a, b, c, put) => {
    const L = [[a, b, c], [b, c, a], [c, a, b]].map(([p, q, r]) => [(p.x - q.x) ** 2 + (p.y - q.y) ** 2, p, q, r]).sort((p, q) => q[0] - p[0])[0];
    if (L[0] < 2.6) return put(a, b, c);
    const m = new THREE.Vector2((L[1].x + L[2].x) / 2, (L[1].y + L[2].y) / 2); split(L[1], m, L[3], put); split(m, L[2], L[3], put);
  };
  const surface = (list, y, kind, color, skirt, fine) => {
    const H = fine ? ground.meshAt : ground.roadAt;
    const edges = new Map();
    for (const rings of list) {
      const V = rings.map(r => { const o = []; for (let i = 0; i < r.length; i += 2) o.push(new THREE.Vector2(r[i] / 10, r[i + 1] / 10)); return o; });
      if (V[0].length < 3) continue;
      const flat = V.flat(), out = bucket(base, flat[0].x, flat[0].y), c = typeof color === 'function' ? color(flat[0].x, flat[0].y) : color;
      if (THREE.ShapeUtils.isClockWise(V[0])) V[0].reverse();
      const all = V.flat();
      for (const f of THREE.ShapeUtils.triangulateShape(V[0], V.slice(1))) {
        const put = (...t) => { for (const v of t) out.push(v.x, H(v.x, v.y) + y, v.y, c.r, c.g, c.b, 0, kind); }, t = [all[f[0]], all[f[2]], all[f[1]]];
        if (fine && t.some(v => ground.sunk(v.x, v.y) || ground.bent(v.x, v.y))) split(...t, put); else put(...t);
      }
      if (skirt) for (const r of V) r.forEach((v, i) => {
        const q = r[(i + 1) % r.length], a = Math.round(v.x * 10) + ',' + Math.round(v.y * 10), b = Math.round(q.x * 10) + ',' + Math.round(q.y * 10), k = a < b ? a + b : b + a;
        if (edges.has(k)) edges.set(k, null); else edges.set(k, [v, q, c]);
      });
    }
    // pavement sides: edges that belong to one piece only
    for (const e of edges.values()) if (e) {
      const [v, q, c] = e, p = (o, d) => [o.x, H(o.x, o.y) + y + d, o.y];
      quad(base, p(v, 0), p(q, 0), p(q, -.3), p(v, -.3), GREY, KERB);
    }
  };
  const zone = (x, z) => { const h = Math.sin(Math.floor(x / 260) * 12.99 + Math.floor(z / 260) * 78.23) * 43758.5; return h - Math.floor(h); };
  const PV = [C('#a87a66'), C('#9c8474'), C('#a9a196')], GREY = C('#a8a59c');
  surface(st.drive, ROAD, DRIVE, C(0xffffff));
  surface(st.walk, CURB, WALK, (x, z) => PV[zone(x, z) < .5 ? 0 : zone(x, z) < .8 ? 1 : 2], true);
  surface(st.foot, .06, FOOT, C('#b0a392'));

  const LOT = { asphalt: [ROAD, DRIVE], brick: [ROAD, FOOT], pavers: [.06, FOOT], concrete: [.07, COURT], rubber: [.07, COURT], turf: [.06, COURT], bike: [.075, COURT], pool: [.075, POOL] };
  for (const [kind, color, ...rings] of st.surf || []) surface([rings], ...LOT[kind], C(color), false, true);

  // kerbs: road on the right of the line, stone body to the left
  const paints = [GREY, C('#3a5f8f'), C('#93463c'), C('#33363a')];
  for (const [paint, ...l] of st.kerb) {
    let s = 0;
    for (let i = 0; i + 3 < l.length; i += 2) {
      const ax = l[i] / 10, az = l[i + 1] / 10, bx = l[i + 2] / 10, bz = l[i + 3] / 10, L = Math.hypot(bx - ax, bz - az), n = Math.ceil(L / 10);
      if (L < .02) continue;
      const nx = (bz - az) / L * .17, nz = -(bx - ax) / L * .17;
      for (let j = 0; j < n; j++) {
        const q = t => { const x = ax + (bx - ax) * t, z = az + (bz - az) * t; return [x, H(x, z), z, s + L * t]; }, a = q(j / n), b = q((j + 1) / n);
        const up = (p, y, o = 0) => [p[0] + nx * o, p[1] + y, p[2] + nz * o, p[3]], T0 = CURB + .012;
        quad(detail, up(a, 0), up(b, 0), up(b, T0), up(a, T0), paints[paint], paint ? STRIPE : KERB);
        quad(detail, up(a, T0), up(b, T0), up(b, T0, 1), up(a, T0, 1), paints[paint], paint ? STRIPE : KERB);
      }
      s += L;
    }
  }

  // quad strip between lateral offsets o0..o1 (right positive) at heights y0..y1 above the terrain
  const strip = (map, r, o0, y0, o1, y1, color, kind, skip) => {
    const P = r.pts, a0 = P[0], a1 = P[P.length - 1];
    const h0 = r.b && H(a0.x, a0.z), h1 = r.b && H(a1.x, a1.z);
    const v = (p, o, y) => {
      const x = p.x + p.mx * o, z = p.z + p.mz * o;
      return [x, (r.b ? h0 + (h1 - h0) * p.s / a1.s : H(x, z)) + y, z, p.s];
    };
    for (let i = 0; i + 1 < P.length; i++) {
      const p = P[i], q = P[i + 1];
      if (skip) { const o = (o0 + o1) / 2; if (skip((p.x + q.x) / 2 + p.mx * o, (p.z + q.z) / 2 + p.mz * o)) continue; }
      quad(map, v(p, o0, y0), v(p, o1, y1), v(q, o1, y1), v(q, o0, y0), color, kind);
    }
  };
  const white = C('#e4e2da'), yellow = C('#d9a93c');
  const paved = (st.paved || []).map(p => [ringM(p)]);
  for (const r of roads) {
    if (r.hide) continue;
    const hw = r.w / 2;
    if (r.c === 'rail') {
      const w = Math.max(hw, 1.6);
      strip(base, r, -w, .02, w, .02, C(0x80766a), BALLAST);
      for (const o of [-.72, .72]) strip(detail, r, o - .05, .17, o + .05, .17, C(0x6e655c), STEEL);
      continue;
    }
    if (r.c === 'track') { strip(base, r, -hw, .05, hw, .05, C('#b49a74'), DIRT); continue; }
    if (r.b) {
      strip(base, r, -hw, .3, hw, .3, C(0xffffff), DRIVE);
      for (const s of [-1, 1]) { strip(base, r, s * hw, -.6, s * hw, 1.2, GREY, KERB); strip(base, r, s * hw, 1.2, s * (hw + .3), 1.2, GREY, KERB); }
    }
    if (r.c === 'foot' || r.c === 'service') continue;
    const main = r.c !== 'residential', junction = (x, z) => onRoad(x, z, r.id, .4) || paved.some(p => inPoly(x, z, p)), y = r.b ? .33 : ROAD + .015;
    if (!r.o && r.w >= 6) strip(detail, r, -.06, y, .06, y, white, DASH, junction);
    else if (main && r.w > 6.4) strip(detail, r, -.06, y, .06, y, white, DASH, junction);
    if (main && !st.own?.has(r.id)) for (const o of [-hw + .25, hw - .37]) strip(detail, r, o, y, o + .12, y, o < 0 && r.c === 'trunk' ? yellow : white, PAINT, junction);
  }
  // a flat mark on the road: centre, direction, half length along it, half width; aR.x runs across it
  const mark = (x, z, a, hl, hw, kind, color, y = ROAD + .02) => {
    const dx = Math.cos(a), dz = Math.sin(a), P = (l, w) => { const px = x + dx * l - dz * w, pz = z + dz * l + dx * w; return [px, H(px, pz) + y, pz, w + 50]; };
    const n = Math.ceil(hw / 4);
    for (let i = 0; i < n; i++) { const w0 = -hw + 2 * hw * i / n, w1 = -hw + 2 * hw * (i + 1) / n; quad(detail, P(-hl, w0), P(hl, w0), P(hl, w1), P(-hl, w1), color, kind); }
  };
  for (const [x, z, a, hw] of st.cross) {
    mark(x, z, a, 1.6, hw - .2, ZEBRA, white);
  }
  for (const [x, z, a] of st.bays) mark(x - Math.sin(a) * 1.25, z + Math.cos(a) * 1.25, a, 2.4, .05, PAINT, white);
  // lines painted on the surfaces of a plot; aR.x runs along them, a dash is 1.1 m in every 3
  for (const [color, w, dash, ...l] of st.marks || []) {
    const c = C(color); let s = 0;
    for (let i = 0; i + 3 < l.length; i += 2) {
      const ax = l[i] / 10, az = l[i + 1] / 10, L = Math.hypot(l[i + 2] / 10 - ax, l[i + 3] / 10 - az), n = Math.ceil(L / 1.5), tx = (l[i + 2] / 10 - ax) / L, tz = (l[i + 3] / 10 - az) / L;
      const v = (t, o) => { const x = ax + tx * t - tz * o, z = az + tz * t + tx * o; return [x, ground.heightAt(x, z) + .1, z, (s + t) * 3]; };
      for (let j = 0; j < n; j++) quad(detail, v(L * j / n, -w / 2), v(L * (j + 1) / n, -w / 2), v(L * (j + 1) / n, w / 2), v(L * j / n, w / 2), c, dash ? DASH : PAINT);
      s += L;
    }
  }
  const COURTS = ['#8c4a3c', '#3f6f8e', '#4d7a55', '#a06a4a'];
  st.court.forEach(([poly, rect, own], i) => {
    const c = C(own || COURTS[i % 4]);
    const V = []; for (let k = 0; k < poly.length; k += 2) V.push(new THREE.Vector2(poly[k] / 10, poly[k + 1] / 10));
    if (THREE.ShapeUtils.isClockWise(V)) V.reverse();
    // tessellated from the rectangle so it follows the ground
    const out = bucket(base, V[0].x, V[0].y);
    for (const f of THREE.ShapeUtils.triangulateShape(V, [])) for (const k of [f[0], f[2], f[1]]) out.push(V[k].x, H(V[k].x, V[k].y) + .1, V[k].y, c.r, c.g, c.b, 0, COURT);
    const R = [0, 2, 4, 6].map(k => [rect[k] / 10, rect[k + 1] / 10]), at = (u, v) => { const x = R[0][0] + (R[1][0] - R[0][0]) * u + (R[3][0] - R[0][0]) * v, z = R[0][1] + (R[1][1] - R[0][1]) * u + (R[3][1] - R[0][1]) * v; return [x, z]; };
    const line = (p, q) => { const [ax, az] = at(...p), [bx, bz] = at(...q); mark((ax + bx) / 2, (az + bz) / 2, Math.atan2(bz - az, bx - ax), Math.hypot(bx - ax, bz - az) / 2, .04, PAINT, white, .13); };
    const long = Math.hypot(R[1][0] - R[0][0], R[1][1] - R[0][1]) > Math.hypot(R[3][0] - R[0][0], R[3][1] - R[0][1]), S = (u, v) => long ? [u, v] : [v, u];
    for (const [p, q] of [[[.05, .06], [.95, .06]], [[.05, .94], [.95, .94]], [[.05, .06], [.05, .94]], [[.95, .06], [.95, .94]], [[.5, .06], [.5, .94]],
      [[.05, .35], [.24, .35]], [[.05, .65], [.24, .65]], [[.24, .35], [.24, .65]], [[.95, .35], [.76, .35]], [[.95, .65], [.76, .65]], [[.76, .35], [.76, .65]]]) line(S(...p), S(...q));
  });

  const mat = material(), add = (mesh, k, hi, cast) => {
    mesh.receiveShadow = true; mesh.castShadow = cast; mesh.matrixAutoUpdate = false; scene.add(mesh);
    if (hi < Infinity) { const [i, j] = k.split(',').map(Number); cull.push({ mesh, x0: i * CHUNK, z0: j * CHUNK, hi }); }
  };
  const mesh = (d, stride, m) => {
    const g = new THREE.BufferGeometry(), ib = new THREE.InterleavedBuffer(d.take(), stride);
    g.setAttribute('position', new THREE.InterleavedBufferAttribute(ib, 3, 0));
    g.setAttribute('color', new THREE.InterleavedBufferAttribute(ib, 3, 3));
    g.setAttribute('aR', new THREE.InterleavedBufferAttribute(ib, stride - 6, 6));
    g.computeVertexNormals();
    return new THREE.Mesh(g, m);
  };
  for (const [map, dist] of [[base, Infinity], [detail, DETAIL_DIST]]) for (const [k, d] of map) add(mesh(d, 8, mat), k, dist, false);

  // garden walls: 0 stone, 1 plaster, 2 railing on a low wall, 3 hedge (planted in plants.js), 4 bare concrete, 5 steel fence
  const FENCE = { 5: '#b9bdb9', 6: '#eceeed', 7: '#2f7a4c', 8: '#a8323a', 9: '#2b7a4a', 11: '#4b535a' };
  const walls = new Map(), hedges = [], WC = ['#d9ccb2', '#e6ddca', '#cfc4ae', '#d8d5cc'].map(C), ASHLAR = C('#cdb399'), RAIL = [C('#4b5a55'), C('#5f6467'), C('#2f6f63')];
  st.wall.forEach(([kind, h, ...l], id) => {
    if (kind === 3) { hedges.push([h, l]); return; }
    const rand = rng(id * 31 + 7), c = kind === 10 ? ASHLAR : WC[Math.floor(rand() * 4)], rail = FENCE[kind] ? C(FENCE[kind]) : RAIL[Math.floor(rand() * 3)], body = kind === 10 ? h : kind >= 5 ? .08 : kind === 2 ? .5 : h, m = kind === 10 ? 6 : kind === 0 || kind === 2 && rand() < .5 ? 0 : 1, t = .1;
    let s = rand() * 9;
    for (let i = 0; i + 3 < l.length; i += 2) {
      const ax = l[i] / 10, az = l[i + 1] / 10, bx = l[i + 2] / 10, bz = l[i + 3] / 10, L = Math.hypot(bx - ax, bz - az);
      if (L < .1) continue;
      const tx = (bx - ax) / L, tz = (bz - az) / L, y0 = Math.min(ground.heightAt(ax, az), ground.heightAt(bx, bz)) - .1, out = bucket(walls, ax, az);
      const V = (e, o, y, u, v, col, k) => { const x = e ? bx + tx * t : ax - tx * t, z = e ? bz + tz * t : az - tz * t; out.push(x - tz * o, y0 + y, z + tx * o, col.r, col.g, col.b, u, v, k); };
      const Q = (a, b, cc, d, col, k) => { for (const p of [a, b, cc, a, cc, d]) V(p[0], p[1], p[2], p[3], p[4], col, k); };
      for (const o of [-t, t]) Q([0, o, 0, s, 0], [1, o, 0, s + L, 0], [1, o, body, s + L, body], [0, o, body, s, body], c, m);
      Q([0, -t - .03, body, s, 0], [1, -t - .03, body, s + L, 0], [1, t + .03, body, s + L, .3], [0, t + .03, body, s, .3], WC[3], 1);
      for (const o of [-t - .03, t + .03]) Q([0, o, body - .07, s, 0], [1, o, body - .07, s + L, 0], [1, o, body, s + L, .07], [0, o, body, s, .07], WC[3], 1);
      for (const e of [0, 1]) Q([e, -t, 0, 0, 0], [e, t, 0, .2, 0], [e, t, body, .2, body], [e, -t, body, 0, body], c, m);
      if (kind === 2 || kind >= 5 && kind !== 10) Q([0, 0, body, s, 0], [1, 0, body, s + L, 0], [1, 0, h, s + L, h - body], [0, 0, h, s, h - body], rail, kind === 11 ? 7 : kind === 9 ? 5 + (h - body) / 20 : kind >= 7 ? 3 : 2);
      s += L;
    }
  });
  const wm = wallMaterial();
  for (const [k, d] of walls) add(mesh(d, 9, wm), k, WALL_DIST, true);

  return {
    roads, onRoad, hedges,
    update({ position: { x, z } }) {
      for (const e of cull) e.mesh.visible = Math.hypot(Math.max(e.x0 - x, 0, x - e.x0 - CHUNK), Math.max(e.z0 - z, 0, z - e.z0 - CHUNK)) < e.hi;
    },
  };
}
