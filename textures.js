import * as THREE from 'three';
import { phone } from './geo.js';

// photo-scanned CC0 materials from polyhaven.com, streamed once and kept in the browser cache
const URL_BASE = 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k', SIZE = phone ? 512 : 1024;
const FILES = ['leafy_grass', 'withered_grass', 'brown_mud_dry', 'interlocking_concrete_pavers', 'dry_mud_field_001', 'playground_sand', 'gravel_floor',
  'clean_asphalt', 'aerial_asphalt_01', 'concrete_pavers_03', 'white_stucco_02', 'sandstone_blocks_05', 'clay_roof_tiles_03', 'brushed_concrete'];
export const [GRASS, DRY, SOIL, SETTS, FARM, SAND, GRAVEL, ASPHALT, ASPHALT_FAR, PAVERS, PLASTER, STONE, TILES, CONCRETE] = FILES.keys();

const N = FILES.length;
const array = (size, fill, srgb) => {
  const data = new Uint8Array(size * size * 4 * N);
  for (let i = 0; i < data.length; i += 4) data.set(fill, i);
  const t = new THREE.DataArrayTexture(data, size, size, N);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.anisotropy = 8; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
};
export const uniforms = {
  tD: { value: array(1, [188, 188, 188, 255], true) }, tN: { value: array(1, [128, 128, 255, 255], false) },
  tM: { value: FILES.map(() => new THREE.Vector3(.503, .503, .503)) }, uTime: { value: 0 }, uDay: { value: 1 },
};

export async function cached(url) {
  const store = await globalThis.caches?.open('yavne3d-assets').catch(() => null);
  const hit = await store?.match(url);
  if (hit) return hit;
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`${url}: ${r.status}`);
      store?.put(url, r.clone()).catch(() => {});   // a full cache only costs a re-download
      return r;
    } catch (e) { if (i === 2) throw e; await new Promise(res => setTimeout(res, 600 << i)); }
  }
}

let done = 0;
export const progress = () => done / (2 * N);
export async function loadTextures() {
  const D = new Uint8Array(SIZE * SIZE * 4 * N), M = new Uint8Array(D.length), lin = Array.from({ length: 256 }, (_, i) => new THREE.Color().setRGB(i / 255, 0, 0, THREE.SRGBColorSpace).r);
  const c = new OffscreenCanvas(SIZE, SIZE), g = c.getContext('2d', { willReadFrequently: true });
  await Promise.all(FILES.flatMap((f, i) => [['diff', D], ['nor_gl', M]].map(async ([kind, out]) => {
    try {
      const img = await createImageBitmap(await (await cached(`${URL_BASE}/${f}/${f}_${kind}_1k.jpg`)).blob(), { colorSpaceConversion: 'none' });
      g.drawImage(img, 0, 0, SIZE, SIZE); img.close();
      const px = g.getImageData(0, 0, SIZE, SIZE).data;
      out.set(px, i * px.length);
      if (kind === 'diff') {
        const m = [0, 0, 0];
        for (let k = 0; k < px.length; k += 64) for (let j = 0; j < 3; j++) m[j] += lin[px[k + j]];
        uniforms.tM.value[i].fromArray(m.map(v => Math.max(.01, v * 64 / px.length)));
      }
    } catch (e) {   // one missing material falls back to flat colour, the city still works
      console.warn('material', f, kind, e);
      out.subarray(i * SIZE * SIZE * 4, (i + 1) * SIZE * SIZE * 4).forEach((_, k, a) => { a[k] = kind === 'diff' ? 188 : k % 4 > 1 ? 255 : 128; });
    }
    done++;
  })));
  for (const [u, data, srgb] of [[uniforms.tD, D, true], [uniforms.tN, M, false]]) {
    const t = array(1, [0, 0, 0, 0], srgb);
    t.image = { data, width: SIZE, height: SIZE, depth: N };
    t.onUpdate = () => { t.image.data = null; };   // it is on the graphics card now
    u.value.dispose();
    u.value = t;
  }
}

// tx*: material colour relative to its mean, so a tint decides the final colour. nx*: tangent-space normal (xy only)
export const GLSL = `
precision highp sampler2DArray;
uniform sampler2DArray tD,tN;uniform vec3 tM[${N}];uniform float uTime,uDay;
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){return vn(p)*.5+vn(p*2.1+7.)*.3+vn(p*4.3+3.)*.2;}
vec3 txs(int l,vec2 uv){return texture(tD,vec3(uv,l)).rgb/tM[l];}
vec2 nxs(int l,vec2 uv){return texture(tN,vec3(uv,l)).xy*2.-1.;}
const mat2 UR=mat2(.8,.6,-.6,.8);
float ub(vec2 uv){return smoothstep(.4,.6,vn(uv*.43));}
vec3 tx(int l,vec2 uv){return mix(txs(l,uv),txs(l,UR*uv*.87+.37),ub(uv));}
vec2 nx(int l,vec2 uv){return mix(nxs(l,uv),nxs(l,UR*uv*.87+.37)*UR,ub(uv));}
`;

// MeshStandardMaterial whose colour, roughness and world-space normal come from a GLSL snippet.
// `head` = GLSL functions for the fragment shader. The snippet sees: vP (world position), vW (world normal), col, rough, metal, wn, emis
export function scanned(params, key, body, { vertex = '', vary = '', transform = '', head = '', extra = {} } = {}) {
  const m = new THREE.MeshStandardMaterial(params);
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, uniforms, extra);
    s.vertexShader = `varying vec3 vP,vW;${vary}\n${vertex}\n` + s.vertexShader
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${transform}`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        { vec4 q=vec4(transformed,1.); vec3 n=objectNormal;
          #ifdef USE_INSTANCING
          q=instanceMatrix*q; n=mat3(instanceMatrix)*n;
          #endif
          vP=(modelMatrix*q).xyz; vW=normalize(mat3(modelMatrix)*n); }`);
    s.fragmentShader = `varying vec3 vP,vW;${vary}\nfloat gRough,gMetal;vec3 gN,gEmis;\n${GLSL}\n${head}\n` + s.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        { vec3 col=diffuseColor.rgb,wn=normalize(vW)*(gl_FrontFacing||${params.side === THREE.DoubleSide ? 'false' : 'true'}?1.:-1.),emis=vec3(0); float rough=.9,metal=0.,alpha=diffuseColor.a;
          ${body}
          diffuseColor=vec4(col,alpha); gRough=rough; gMetal=metal; gN=normalize(wn); gEmis=emis; }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=gRough;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor=gMetal;')
      .replace('#include <normal_fragment_maps>', 'normal=normalize((viewMatrix*vec4(gN,0.)).xyz);')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=gEmis;');
  };
  m.customProgramCacheKey = () => key;
  return m;
}
