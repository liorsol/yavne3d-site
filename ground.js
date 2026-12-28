import * as THREE from 'three';
import { CHUNK, tileSize, tileOf, tileOrigin, chunkOf, chunkOrigin } from './geo.js';
import { createStream } from './stream.js';
import * as T from './textures.js';

// only the far horizon (beyond the city chunks) still takes its colour from imagery, at 16 m per pixel
const URL_BASE = 'https://wayback.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/WMTS/1.0.0/default028mm/MapServer/tile/49849';
const OUTER = 12000, DROP = 3;
export const LAND = { GRASS: 0, DRY: 1, SOIL: 2, PAVED: 3, FARM: 4, SAND: 5, BED: 6, WATER: 7 };
// colour, texture layer, texture size in metres
const CLASS = [['#59683a', T.GRASS, 2.6], ['#a3946a', T.DRY, 3.5], ['#ad8a62', T.SOIL, 3], ['#a98a76', T.PAVERS, 1.7],
  ['#80634a', T.FARM, 3], ['#cbb083', T.SAND, 3], ['#a89b84', T.GRAVEL, 1.6], ['#33514f', T.GRASS, 4]];

function sampler(d) {
  if (!d) return () => null;
  const { x0, z0, step, nx, nz, h } = d;
  return (x, z, clamp) => {
    let u = (x - x0) / step, v = (z - z0) / step;
    if (!clamp && (u < 0 || v < 0 || u > nx - 1 || v > nz - 1)) return null;
    u = Math.min(Math.max(u, 0), nx - 1.001); v = Math.min(Math.max(v, 0), nz - 1.001);
    const i = u | 0, j = v | 0, a = j * nx + i;
    u -= i; v -= j;
    return ((h[a] * (1 - u) + h[a + 1] * u) * (1 - v) + (h[a + nx] * (1 - u) + h[a + nx + 1] * u) * v) / 10;
  };
}

export function terrain(city) {
  const near = sampler(city.dem), far = sampler(city.demFar);
  return (x, z) => near(x, z) ?? Math.max(0, far(x, z, true) ?? near(x, z, true));
}

// own: a building that brings its own plot (landmark.js)
export function createGround(city, land, scene, own, st = {}) {
  const base = terrain(city), stream = createStream(st, base), heightAt = (x, z) => own?.height(x, z) ?? stream?.height(x, z) ?? base(x, z);
  const { x0: LX, z0: LZ, px, w: LW, h: LH, data } = land;
  // class of the ground, or -1 under roads, pavements and buildings
  const landAt = (x, z) => { const v = landRaw(x, z); return v > 127 || v === undefined ? -1 : v; };
  const landRaw = (x, z) => data[Math.floor((z - LZ) / px) * LW + Math.floor((x - LX) / px)];

  const labels = new THREE.DataTexture(data, LW, LH, THREE.RedFormat);
  labels.unpackAlignment = 1; labels.needsUpdate = true;
  // class colours averaged 4x4 and mip-mapped, for the view from the air
  const colors = CLASS.map(c => new THREE.Color(c[0])), fw = LW >> 2, fh = LH >> 2, avg = new Uint8Array(fw * fh * 4), srgb = colors.map(c => c.clone().convertLinearToSRGB());
  for (let j = 0; j < fh; j++) for (let i = 0; i < fw; i++) {
    let r = 0, g = 0, b = 0;
    for (let v = 0; v < 4; v++) for (let u = 0; u < 4; u++) { const c = srgb[data[(j * 4 + v) * LW + i * 4 + u] & 7]; r += c.r; g += c.g; b += c.b; }
    avg.set([r * 15.9, g * 15.9, b * 15.9, 255], (j * fw + i) * 4);
  }
  const tint = new THREE.DataTexture(avg, fw, fh);
  Object.assign(tint, { colorSpace: THREE.SRGBColorSpace, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, anisotropy: 8, needsUpdate: true });

  const extra = { tLand: { value: labels }, tTint: { value: tint }, uC: { value: colors }, uL: { value: new THREE.Vector4(LX, LZ, 1 / px, 0) }, ...own?.hole };
  const cls = CLASS.map(([, l, m], i) => `if(c==${i}){L=${l};S=${(1 / m).toFixed(4)};}`).join('');
  const head = `uniform sampler2D tLand,tTint${own ? ',tH;uniform vec4 uH,uG' : ''};uniform vec4 uL;uniform vec3 uC[${CLASS.length}];
vec2 DX,DY;
vec3 gs(int l,vec2 p,float s){return textureGrad(tD,vec3(p*s,l),DX*s,DY*s).rgb/tM[l];}
vec2 gn(int l,vec2 p,float s){return textureGrad(tN,vec3(p*s,l),DX*s,DY*s).xy*2.-1.;}
void surf(int c,vec2 p,float big,float mid,out vec3 col,out vec2 n,out float r){
  int L=0;float S=.3;${cls}
  r=.95; vec3 t=uC[c];
  if(c==7){ col=t*(.7+.3*big); n=(vec2(vn(p*1.7+uTime),vn(p*1.7-uTime+9.))-.5)*.12; r=.06; return; }
  if(c==3){ float zone=h21(floor(p/90.+(vn(p*.02)-.5))); t=mix(t,zone<.5?vec3(.42,.36,.31):vec3(.46,.27,.2),zone<.3?0.:.6);
    col=t*gs(L,p,S)*(.72+.5*mid)*(.85+.3*big); n=gn(L,p,S)*.9; r=.85; return; }
  float m_=ub(p*S); vec2 p2=UR*p; vec3 d=mix(gs(L,p,S),gs(L,p2+3.1,S*.87),m_); n=mix(gn(L,p,S),gn(L,p2+3.1,S*.87)*UR,m_)*1.1;
  if(c==0) t=mix(t,vec3(.30,.27,.11),smoothstep(.45,.75,mid*.6+big*.4)*.65);
  if(c==1) t=mix(t,vec3(.13,.16,.05),smoothstep(.52,.7,mid)*.6);
  if(c==4){ float f=sin((p.x*.94+p.y*.34)*6.3); t*=1.+.16*f; n+=vec2(.94,.34)*f*.25; }
  col=t*mix(vec3(1),d,.9)*(.75+.5*big)*(.82+.36*mid);
}`;
  const material = T.scanned({}, 'ground', `
    ${own ? 'vec2 hq=vP.xz-uH.xy; hq=vec2(uH.z*hq.x+uH.w*hq.y,uH.w*hq.x-uH.z*hq.y); hq=(hq-uG.xy)*uG.zw; if(all(lessThan(abs(hq-.5),vec2(.5)))&&texture2D(tH,hq).r>.5) discard;' : ''}
    vec2 p=vP.xz; float w=max(fwidth(p.x),fwidth(p.y)), big=fbm(p*.021), mid=fbm(p*.19);
    DX=dFdx(p); DY=dFdy(p);
    vec2 g=(p-uL.xy)*uL.z; g+=(vec2(vn(p*.9),vn(p*.9+40.))-.5)*1.3;
    vec3 fc=texture2D(tTint,g/vec2(${LW}.,${LH}.)).rgb;
    if(w<1.2){
      vec2 q=g-.5,f=fract(q); ivec2 b=ivec2(floor(q)); float ws[8]; for(int i=0;i<8;i++) ws[i]=0.;
      for(int i=0;i<4;i++){ ivec2 o=ivec2(i&1,i>>1); int c=int(texelFetch(tLand,clamp(b+o,ivec2(0),ivec2(${LW - 1},${LH - 1})),0).r*255.+.5)&7; ws[c]+=(o.x==1?f.x:1.-f.x)*(o.y==1?f.y:1.-f.y); }
      int a=0,c2=0; float wa=0.,wb=0.;
      for(int i=0;i<8;i++){ if(ws[i]>wa){ wb=wa;c2=a;wa=ws[i];a=i; } else if(ws[i]>wb){ wb=ws[i];c2=i; } }
      vec3 ca,cb; vec2 na,nb; float ra; surf(a,p,big,mid,ca,na,ra); vec3 c=ca; vec2 n=na; rough=ra;
      if(wb>.12){ surf(c2,p,big,mid,cb,nb,ra); float t=smoothstep(.36,.5,wb/(wa+wb)+(dot(cb-ca,vec3(.33))*1.5)+(mid-.5)*.12); c=mix(ca,cb,t); n=mix(na,nb,t); rough=mix(rough,ra,t); }
      float d=smoothstep(.35,1.2,w); col=mix(c,fc*(.8+.4*big),d); wn=normalize(wn+vec3(n.x,0.,n.y)*(1.-smoothstep(.05,.5,w)));
    } else col=fc*(.8+.4*big);
  `, { extra, head });

  // horizon: imagery only as a colour wash under real grass/soil detail
  const blank = new THREE.DataTexture(new Uint8Array([150, 138, 108, 255]), 1, 1);
  blank.colorSpace = THREE.SRGBColorSpace; blank.needsUpdate = true;
  const outer = map => {
    const m = T.scanned({ map }, 'outer', `
      vec2 p=vP.xz; float gr=smoothstep(0.,.02,col.g-max(col.r,col.b)); col=mix(vec3(dot(col,vec3(.33))),col,.8)*1.25;
      col*=mix(tx(${T.DRY},p*.25),tx(${T.GRASS},p*.3),gr)*(.7+.6*fbm(p*.03));`);
    return m;
  };

  // grid over a tile; cells for which skip(i,j) is true are left out; skirt(edge cell) adds a vertical flap
  function grid(x0, z0, size, seg, drop, skip, skirt) {
    const pos = [], uv = [], nor = [], idx = [], n = new THREE.Vector3();
    const vert = (i, j, dy = 0) => {
      const x = x0 + i / seg * size, z = z0 + j / seg * size, e = 4;
      pos.push(x, base(x, z) - drop - dy, z);
      uv.push(i / seg, 1 - j / seg);
      n.set(base(x - e, z) - base(x + e, z), 2 * e, base(x, z - e) - base(x, z + e)).normalize();
      nor.push(n.x, n.y, n.z);
      return pos.length / 3 - 1;
    };
    const row = seg + 1;
    for (let j = 0; j <= seg; j++) for (let i = 0; i <= seg; i++) vert(i, j);
    for (let j = 0; j < seg; j++) for (let i = 0; i < seg; i++) {
      if (skip?.(i, j)) continue;
      const a = j * row + i;
      idx.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
    }
    for (const [i0, j0, di, dj] of skirt || []) for (let s = 0; s < seg; s++) {
      const i = i0 + di * s, j = j0 + dj * s;
      const a = j * row + i, b = (j + dj) * row + i + di, c = vert(i, j, 10), d = vert(i + di, j + dj, 10);
      idx.push(a, b, c, b, d, c);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setIndex(idx);
    return geo;
  }
  const add = (geo, mat) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true; mesh.matrixAutoUpdate = false;
    scene.add(mesh);
    return mesh;
  };

  const covered = new Set(city.chunks.map(c => c.join()));
  for (const [cx, cy] of city.chunks) {
    const has = (dx, dy) => covered.has(`${cx + dx},${cy + dy}`);
    // edges oriented so the skirt faces outwards
    add(grid(...chunkOrigin(cx, cy), CHUNK, 32, 0, stream && ((i, j) => stream.skip(cx, cy, i, j)), [
      !has(0, -1) && [32, 0, -1, 0], !has(0, 1) && [0, 32, 1, 0],
      !has(-1, 0) && [0, 0, 0, 1], !has(1, 0) && [32, 32, 0, -1],
    ].filter(Boolean)), material);
  }

  // outer terrain: z13 tiles, 4 cells per city chunk so the hole matches chunk borders exactly
  const a = tileOf(-OUTER, -OUTER, 13), b = tileOf(OUTER, OUTER, 13);
  for (let ty = a[1]; ty <= b[1]; ty++) for (let tx = a[0]; tx <= b[0]; tx++) {
    const mesh = add(grid(...tileOrigin(tx, ty, 13), tileSize(13), 32, DROP, (i, j) => covered.has(`${tx * 8 + (i >> 2)},${ty * 8 + (j >> 2)}`)), outer(blank));
    T.cached(`${URL_BASE}/13/${ty}/${tx}`).then(r => r.blob()).then(createImageBitmap).then(img => {
      const c = document.createElement('canvas'); c.width = c.height = 256;
      c.getContext('2d').drawImage(img, 0, 0);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
      mesh.material.map = t;
    }).catch(e => console.warn('horizon tile', e));   // stays plain earth
  }
  stream?.draw(scene, material);
  const deckAt = (x, z) => stream?.deck(x, z) ?? null;
  // height of the drawn mesh: flat triangles of CHUNK / 32, so up to 30 cm off heightAt on a bent slope
  const corners = (x, z) => {
    const s = CHUNK / 32, [ox, oz] = chunkOrigin(...chunkOf(x, z)), i = Math.floor((x - ox) / s), j = Math.floor((z - oz) / s), at = (a, b) => base(ox + (i + a) * s, oz + (j + b) * s);
    return [(x - ox) / s - i, (z - oz) / s - j, at(0, 0), at(1, 0), at(0, 1), at(1, 1)];
  };
  const meshAt = (x, z) => {
    if (own?.height(x, z) != null || stream?.sunk(x, z)) return heightAt(x, z);
    const [u, v, a, b, c, d] = corners(x, z);
    return u + v < 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
  };
  const bent = (x, z) => { const [, , a, b, c, d] = corners(x, z); return Math.abs(a + d - b - c) > .1; };
  return { heightAt, meshAt, bent, landAt, deckAt, sunk: (x, z) => !!stream?.sunk(x, z), roadAt: (x, z) => deckAt(x, z) ?? heightAt(x, z) };
}
