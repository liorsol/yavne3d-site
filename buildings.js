import * as THREE from 'three';
import { Floats, CHUNK, chunkOf, chunkOrigin } from './geo.js';
import * as T from './textures.js';
import { cellMaterial, detailGeometry } from './detail.js';

const CELL = 50;                 // collider grid, m
const PITCH = Math.tan(28 * Math.PI / 180), EAVE = 0.4;
const BALCONY_DIST = 1100, PARAPET_DIST = 900;
const BAY = 3.4, BALCONY_MIN_LEN = 7, BALCONY_DEPTH = 1.2;
const TYPES = { house: 0, apt: 1, tower: 2, ind: 3, pub: 4, shed: 5 };
const WALLS = [0xece8df, 0xe8dcc2, 0xd9c7a3, 0xf2efe8, 0xddd0b8, 0xe6cdb4, 0xcfcac0, 0xd8c39a];
const IND = [0xb9bcbc, 0xd6d4cc, 0x9aa7b0, 0xc9bda6, 0xe0e0dc, 0xa8a49a, 0xbfc6c9, 0xcdb795];
const TILES = [0xb07a5e, 0xa96d52, 0x9c6249, 0xba8568, 0xa36a55, 0x94604b, 0xb57c5a, 0xad7558];

// facade styles read from photos, indexed by b.k (see CONTRACT.md); 0 = the generic look
const STYLE = [null,
  { wall: [0xeadcc0, 0xefe5cf, 0xe6d4b2, 0xf0e8d8] },                          // 1 peak: cream stucco, red gables
  { wall: [0xefe6d2, 0xf1ece1, 0xe9dfca, 0xe4e6e2] },                          // 2 cream
  { wall: [0xeeece6, 0xe5e3dd, 0xf2f0eb, 0xdcdad5], rail: 1, depth: 1.7 },     // 3 stone tower
  { wall: [0xb4c5d6, 0xbccbd8, 0xaebfd1, 0xc2ced8], rail: 1, depth: 1.3 },     // 4 blue-grey
  { wall: [0xcbb592, 0xbba583, 0xd6c6a8, 0xc7b8a2, 0xb3a48d, 0xd2bfa0, 0xc0a78a, 0xddd2bd] }, // 5 old town blocks
  { wall: [0xf1f1ee, 0xdde6ee, 0xf3ede2, 0xe9edf0] },                          // 6 village
  { wall: [0xf0efec, 0xe2e1de, 0xd5d5d4, 0xebe6dc], rail: 1, depth: 1.9 },     // 7 modern
  { wall: [0xf0efed], rail: 1, depth: 2.1, curve: 1 },                         // 8 landmark tower
  { wall: [0xdfe1e2, 0xe8e8e6, 0xd6d9db, 0xe3e1dc], none: 1 },                 // 9 slab
  { wall: [0xe3c0ab, 0xdfb7a2, 0xe8cbb6, 0xe6d0bd] },  // 10 pink
  { wall: [0xe9c33c] }];                                                       // 11 yellow school wing
const VCOL = { metal: 0xb4b8bd, concrete: 0xd3cec3, wood: 0xa07c52, green: 0x2f8a55,
  blue: 0x3f7fcf, red: 0xd8354a, yellow: 0xf0cf52, dark: 0x3c4a4a, salmon: 0xe89a86, beige: 0xe6d8b6 };
const [BOX, GABLE, PYR, CYL, PANEL, BARREL, SAIL] = [0, 1, 2, 3, 4, 5, 6];

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = a + 0x6D2B79F5 >>> 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

export const ringM = r => { const o = []; for (let i = 0; i < r.length; i += 2) o.push([r[i] / 10, r[i + 1] / 10]); return o; };
export const area = p => p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) / 2;
export function inRing(x, z, p) {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [ax, az] = p[i], [bx, bz] = p[j];
    if (az > z !== bz > z && x < (bx - ax) * (z - az) / (bz - az) + ax) c = !c;
  }
  return c;
}
export const inPoly = (x, z, rings) => inRing(x, z, rings[0]) && !rings.slice(1).some(h => inRing(x, z, h));
export function segDist(x, z, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
}
export const edgeDist = (x, z, rings) => Math.min(...rings.flatMap(p => p.map((a, i) => segDist(x, z, ...a, ...p[(i + 1) % p.length]))));

export function collider(city, own) {
  const grid = new Map(), items = city.buildings.flatMap(b => b.own ? [{ rings: b.r.map(ringM), base: b.base, top: b.y + b.h }] : b.d
    ? [...b.d.parts.map(p => [p.ring, ...p.y]), ...(b.d.prisms || []).map(p => [p.ring, Math.min(...p.y0), Math.max(...p.y1)])].map(([r, y0, y1]) => ({ rings: [r], base: b.y + y0, top: b.y + y1 }))
    : [{ rings: b.r.map(ringM), base: -Infinity, top: b.y + b.h }]);
  for (const it of items) {
    const xs = it.rings[0].map(p => p[0]), zs = it.rings[0].map(p => p[1]);
    for (let i = Math.floor(Math.min(...xs) / CELL); i <= Math.floor(Math.max(...xs) / CELL); i++)
      for (let j = Math.floor(Math.min(...zs) / CELL); j <= Math.floor(Math.max(...zs) / CELL); j++) {
        const k = i + ',' + j;
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(it);
      }
  }
  return {
    blocked(x, z, radius, y) {
      if (own?.blocked(x, z, radius, y)) return true;
      for (let i = Math.floor((x - radius) / CELL); i <= Math.floor((x + radius) / CELL); i++)
        for (let j = Math.floor((z - radius) / CELL); j <= Math.floor((z + radius) / CELL); j++)
          for (const it of grid.get(i + ',' + j) || [])
            if (y < it.top - 0.3 && y > it.base - 1.8 && (inPoly(x, z, it.rings) || edgeDist(x, z, it.rings) < radius)) return true;
      return false;
    },
    roofAt(x, z) {
      let top = null;
      for (const it of grid.get(Math.floor(x / CELL) + ',' + Math.floor(z / CELL)) || [])
        if (inPoly(x, z, it.rings)) top = Math.max(top ?? -Infinity, it.top);
      return top;
    },
  };
}

// triangle soup; vertex = [x,y,z,u?,v?]; winding is flipped to match the wanted normal n
class Buf {
  pos = new Floats(); nor = new Floats(); col = new Floats(); uv = new Floats(); f = new Floats(); seed = new Floats(); facade = null;
  tri(a, b, c, n, color) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    if ((uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2] < 0) [b, c] = [c, b];
    for (const p of [a, b, c]) {
      this.pos.push(p[0], p[1], p[2]);
      this.nor.push(n[0] * 127, n[1] * 127, n[2] * 127, 0);
      if (color) this.col.push(color.r, color.g, color.b);
      if (p.length > 3) this.uv.push(p[3], p[4]);
      if (this.facade) { this.f.push(...this.facade[0]); this.seed.push(this.facade[1]); }
    }
  }
  quad(a, b, c, d, n, color) { this.tri(a, b, c, n, color); this.tri(a, c, d, n, color); }
  mesh(material, uvName = 'uv') {
    const g = new THREE.BufferGeometry();
    const set = (name, arr, size) => arr.length && g.setAttribute(name, new THREE.BufferAttribute(arr.take(), size));
    const n = this.f.length / (this.seed.length || 1);
    set('position', this.pos, 3); if (this.nor.length) g.setAttribute('normal', new THREE.BufferAttribute(this.nor.take(Int8Array), 4, true)); set('color', this.col, 3);
    set(uvName, this.uv, 2); set('aSeed', this.seed, 1);
    const ib = this.f.length && new THREE.InterleavedBuffer(this.f.take(), n);   // 4 numbers per vertex, or 8
    if (ib) { g.setAttribute('aF', new THREE.InterleavedBufferAttribute(ib, 4, 0)); if (n > 4) g.setAttribute('aG', new THREE.InterleavedBufferAttribute(ib, 4, 4)); }
    g.computeBoundingSphere();
    return new THREE.Mesh(g, material);
  }
}

const FACADE = `
{
  float len=vF.x,H=vF.y,nf=max(1.,floor(vF.z+.5)); int w_=int(vF.w+.5), sty=w_/10, type=w_-sty*10; bool vol=type==6; if(vol) type=2;
  bool stone=sty==3||sty==7||sty==8||sty==9;
  float u=vF2.x,v=vF2.y,sd=floor(vSeed*997.)/997.;
  float px=max(fwidth(u),fwidth(v)), det=1.-smoothstep(.35,1.3,px);
  vec3 base=col*.86;
  vec3 tex=tx(${T.PLASTER},vec2(u,v)*.45+sd*7.); vec2 bump=nx(${T.PLASTER},vec2(u,v)*.45+sd*7.)*.9; vec3 Tn=vec3(-wn.z,0.,wn.x), out0=wn; bool flat_=true;
  vec3 ray=normalize(vP-cameraPosition); float into=max(.12,-dot(ray,wn)); vec2 slope=vec2(dot(ray,Tn),ray.y)/into; vec2 sun=vec2(dot(uSun,Tn),uSun.y)/max(.15,dot(uSun,wn));
  vec3 wall=base*mix(vec3(1),tex,.8)*(1.+(vn(vec2(u*.35+sd*40.,v*.25))-.5)*.16);
  if(stone||(sty==0||sty==5)&&type!=3&&type!=5&&h21(vec2(sd,3.))>.68){ // stone cladding
    float row=floor(v/.3); vec2 q=vec2(u/.65+mod(row,2.)*.5,v/.3);
    float joint=max(step(fract(q.x),.025),step(fract(q.y),.06));
    wall*=mix(1.,((stone?.965:.86)+(stone?.06:.24)*h21(floor(q)+sd))*(1.-(stone?.1:.25)*joint),det);
  }
  wall*=1.-(stone?.06:.15)*smoothstep(.55,.85,vn(vec2(u*2.7+sd*9.,v*.12)))*smoothstep(H-7.,H,v); // rain streaks
  vec3 c=wall; float rough=.92, metal=0., winFrac=0.; vec3 em=vec3(0);
  float fh=H/nf, k=floor(v/fh), y=v-k*fh;
  bool body=v>0.&&v<H;
  vec3 glass=vec3(.025,.04,.055)+vec3(.05,.07,.09)*smoothstep(.3,.8,vn(vec2(u,v)*.45+sd*7.));
  vec3 warm=vec3(1.,.62,.28);
  if(type<=2){
    winFrac=.22;
    float n=max(1.,floor(len/${BAY.toFixed(1)}+.5)), cw=len/n;
    bool wide=sty==8&&len>9.&&len<11.; if(wide){ n=2.; cw=len/2.; }
    float i=floor(u/cw), x=u-(i+.5)*cw;
    float r=h21(vec2(i+sd*91.,k)), r2=h21(vec2(k+sd*53.,i+7.));
    bool apt=type>0;
    bool balc=apt&&!vol&&sty!=9&&len>${BALCONY_MIN_LEN.toFixed(1)}&&k>0.&&(wide?i>.5:abs(mod(i+floor(sd*3.),3.)-1.)<.5);
    float ww=min(balc?cw*.44:(r2<.22?.42:.72),cw*.4+(balc?.2:0.)), y0=balc?.08:(r2<.22?1.5:1.), y1=min(fh-.45,2.35);
    if((stone||sty==4)&&!balc){ ww=r2<.22?.3:.6; y0=1.; y1=2.15; }
    bool top=k==nf-1., deep=balc&&(stone||sty==4), strip=sty==8&&len>12.&&i==floor(n*.62);
    if(sty==4&&top) wall=c=vec3(.86,.87,.88);
    if(sty==7&&h21(vec2(sd,8.))<.35&&mod(k,3.)==1.) wall=c=wall*vec3(.55,.45,.38);
    if(body&&apt){
      if(y<.16) c*=1.07; else if(y>fh-.14) c*=.8;
    }
    if(body&&len>1.6){
      if(apt&&k==0.&&!vol){ // pilotis and lobby
        if(v<fh-.35){
          float col=abs(mod(u,3.6)-1.8);
          if(u>.5&&u<len-.5&&col<1.55){
            if(i==floor(n*.5)){ c=glass*1.6; rough=.1; metal=.3; em=warm*.6; if(abs(fract(u/.9)-.5)>.45) c=vec3(.25); }
            else c=wall*(.16+.14*(1.-v/fh));
          }
        }
      } else if(!apt&&k==0.&&len>3.&&i==floor(h21(vec2(sd,11.))*n)&&abs(x)<ww+.1){ if(abs(x)<.55&&v<2.2){ // door
        c=mix(vec3(.13,.07,.035),vec3(.2),step(.6,h21(vec2(sd,5.))))*(1.-.35*step(.47,abs(x)))*(1.-.25*step(.93,fract(v*2.3+.5))); rough=.5; if(abs(x-.4)<.03&&abs(v-1.05)<.09){ c=vec3(.6); metal=.8; rough=.3; } } else if(abs(x)<.68&&v<2.34) c=wall*1.12;
      } else if(strip){ // dark glass stair strip
        c=vec3(.10,.14,.19)*(1.+.5*step(.93,fract(y/fh))); rough=.12; metal=.4;
      } else if(deep&&abs(x)<cw*.46&&y>.08&&y<fh-.2){ // recessed balcony
        float D=1.5; vec2 hit=vec2(x,y)+slope*D; float lx=cw*.46; em=vec3(0); flat_=false;
        if(abs(hit.x)>lx){ wn=-Tn*sign(hit.x); c=wall*.62; }
        else if(hit.y<.08){ wn=vec3(0,1,0); c=vec3(.42,.39,.35)*.8; }
        else if(hit.y>fh-.2){ wn=vec3(0,-1,0); c=wall*.5; }
        else { x=hit.x; y=hit.y; vec2 sh=hit-sun*-D; c=wall*(dot(uSun,out0)>0.&&sh.y<fh-.2&&abs(sh.x)<lx?.8:.5);
        if(abs(x+cw*.08)<cw*.27&&y<2.3){ c=r<.35?vec3(.5,.5,.48)*(1.-.25*det*step(.6,fract(y/.085))):glass; rough=.12; metal=.3; em=warm*step(.6,r)*.8; if(abs(abs(x+cw*.08)-cw*.13)<.03) c=vec3(.5); } }
      } else if(abs(x)<ww&&y>y0&&y<y1){
        float closed=(stone?step(.45,r):clamp(r*1.7-.55,0.,1.))*(balc?.6:1.), sy=y1-closed*(y1-y0);
        float D=balc?.06:.17; vec2 hit=vec2(x,y)+slope*D; flat_=false; bool side_=true;
        if(abs(hit.x)>ww&&!balc){ wn=-Tn*sign(hit.x); c=wall*.8; }
        else if(hit.y<y0&&!balc){ wn=vec3(0,1,0); c=vec3(.6,.58,.54); }
        else if(hit.y>y1&&!balc){ wn=vec3(0,-1,0); c=wall*.55; }
        else { side_=false; x=clamp(hit.x,-ww,ww); y=clamp(hit.y,y0,y1);
        vec2 room=vec2(x,y)+slope*2.2; float cur=smoothstep(.42,.5,abs(room.x/ww)*.5)*step(.35,r2); vec3 in_=mix(vec3(.03,.032,.035)+vec3(.05,.045,.04)*vn(room*1.3+r*9.),vec3(.34,.32,.29)*(.75+.25*sin(room.x*26.)),cur*.6);
        c=in_; rough=.04; metal=0.; vec2 sh=vec2(x,y)+sun*D; if(dot(uSun,out0)>0.&&(sh.y>y1||abs(sh.x)>ww)) c*=.6;
        float lit=step(.62,h21(vec2(i+7.,k+sd*31.)));
        em=warm*lit*(.6+.8*h21(vec2(k,i+sd)));
        if(y>sy){
          vec3 sh=stone||sty==4?vec3(.52,.54,.57):h21(vec2(sd,2.))<.6?vec3(.7,.69,.64):(h21(vec2(sd,4.))<.5?vec3(.42,.34,.23):vec3(.18,.13,.1));
          c=sh*(1.-.28*det*step(.6,fract(y/.085))); rough=.6; metal=0.; em*=.08;
        }
        float fr=max(step(ww-.06,abs(x)),max(step(y,y0+.06),step(y1-.06,y)));
        fr=max(fr,step(abs(x),.03));
        if(fr>.5){ c=vec3(.55,.56,.57); rough=.45; metal=.2; em=vec3(0); }
        if(balc&&y<1.05){ c=wall*.9; rough=.85; metal=0.; em=vec3(0); }
        } if(side_){ rough=.9; metal=0.; em=vec3(0); }
      } else if(!deep&&abs(x)<ww+.1){
        if(!balc&&y>y0-.09&&y<=y0) c=wall*1.18;
        else if(!balc&&y>y0-.22&&y<=y0-.09) c=wall*.74;
        else if(y>=y1&&y<y1+.2) c=wall*(balc?.55:.9);
      }
    }
  } else if(type==3||type==5){
    float rib=sin(u*20.94);
    c=wall*(1.+.16*rib*det);
    rough=.6; metal=.15;
    if(type==3&&body){
      winFrac=.08;
      float n=max(1.,floor(len/5.+.5)), cw=len/n, i=floor(u/cw), x=u-(i+.5)*cw;
      if(H>4.&&v>H-1.7&&v<H-.8&&abs(x)<cw*.4){ c=abs(fract(u/.8)-.5)>.45?vec3(.3):glass; rough=.15; em=warm*.5*step(.7,h21(vec2(i,sd))); }
      else if(len>8.&&h21(vec2(i,sd*77.))<.22&&v<min(4.2,H-2.)&&abs(x)<min(2.,cw*.4)) c=vec3(.2,.22,.24)*(1.-.3*det*step(.7,fract(v/.16)));
      if(v>H-.45) c=wall*.6;
      if(v<1.) c=vec3(.3,.29,.27);
    }
  } else if(body){
    winFrac=.3;
    if(sty==11&&k>0.&&k==nf-1.) c=wall=vec3(.78,.79,.78);
    if(y<.14) c*=1.08;
    if(u>.5&&u<len-.5&&len>2.5&&y>1.&&y<min(2.5,fh-.3)){
      c=glass; rough=.08; metal=.35; em=warm*.7*step(.72,h21(vec2(floor(u/3.6),k+sd*13.)));
      if(abs(fract(u/1.2)-.5)>.46||y<1.07){ c=vec3(.5,.51,.52); em=vec3(0); }
    } else if(y>.86&&y<1.) c=wall*1.14;
  }
  if(v>H-.02) c=wall*(fract(v-H)>.0&&v>H+.45?1.12:1.);
  vec3 far=mix(wall,glass*1.5,body?winFrac:0.);
  if(type>0&&type<=2&&!vol&&len>5.&&body){ float n=max(1.,floor(len/3.4+.5)),i=floor(u/len*n); if(sty!=9&&k>0.&&abs(mod(i+floor(sd*3.),3.)-1.)<.5) far=wall*((stone||sty==4)?.36:.5); }
  c=mix(far,c,det);
  em=mix(warm*winFrac*.12*(body?1.:0.),em,det);
  float ao=mix(.6,1.,smoothstep(0.,1.8,v));
  if(type<=2&&type>0&&body&&y>fh-.5) ao*=1.-.12*det*smoothstep(fh-.5,fh,y);
  if(flat_&&rough>.5) wn=normalize(wn+(Tn*bump.x+vec3(0,1,0)*bump.y)*det);
  if(det<.99) wn=normalize(mix(out0,wn,det));
  col=c*ao; rough=mix(.85,rough,det); metal*=det; emis=em*night;
}`;

const facadeMaterial = extra => T.scanned({ vertexColors: true }, 'facade', FACADE, { extra, head: 'uniform float night;uniform vec3 uSun;',
  vary: 'varying vec2 vF2;varying vec4 vF;varying float vSeed;', vertex: 'attribute vec2 aUv;attribute vec4 aF;attribute float aSeed;', transform: 'vF2=aUv;vF=aF;vSeed=aSeed;' });

const tileMaterial = () => T.scanned({ vertexColors: true, side: THREE.DoubleSide }, 'tiles', `
  vec2 q=vT*.36; float w=max(fwidth(vT.x),fwidth(vT.y)); col*=mix(vec3(1),txs(${T.TILES},q),.85)*(.8+.4*fbm(vT*.35))*mix(vec3(1),vec3(.62,.6,.5),smoothstep(.55,.8,fbm(vT*.9+4.))*.6);
  vec2 n=nxs(${T.TILES},q)*(1.-smoothstep(.03,.2,w)); vec3 t=normalize(cross(vec3(0,1,0),wn)+vec3(1e-4,0.,0.)); wn=normalize(wn*sign(wn.y+1e-3)+t*n.x+cross(wn,t)*n.y); rough=.78;
`, { vary: 'varying vec2 vT;', vertex: 'attribute vec2 aUv;', transform: 'vT=aUv;' });

// flat roofs: whitewashed bitumen sheets with stains and puddle marks
const roofMaterial = () => T.scanned({ vertexColors: true }, 'roof', `
  vec2 p=vP.xz; float w=max(fwidth(p.x),fwidth(p.y)),near=1.-smoothstep(.05,.4,w); vec3 d=tx(${T.CONCRETE},p*.33);
  col*=mix(vec3(1),d,.8)*(.72+.5*fbm(p*.45)); col*=1.-.3*smoothstep(.55,.75,fbm(p*.17+9.)); col*=1.-.22*near*step(.965,fract(p.x+.05*vn(p*2.))); vec2 n=nx(${T.CONCRETE},p*.33)*.7*near; wn=normalize(wn+vec3(n.x,0.,n.y)); rough=.88;
`);
const plainMaterial = () => T.scanned({ vertexColors: true }, 'plain', `
  vec3 an=abs(wn); vec2 q=an.y>.6?vP.xz:an.x>an.z?vP.zy:vP.xy; col*=mix(vec3(1),tx(${T.PLASTER},q*.5),.9)*(.88+.24*fbm(q*.6)); rough=.88;
`);

function gableEnd(out, a, b, c, n, col, seed) {
  out.wall.facade = [[1, 3, 1, 10], seed];   // len 1 = no openings
  const uv = p => [p[0], p[1], p[2], 0.5, 1.5];
  out.wall.tri(uv(a), uv(b), uv(c), n, col);
}

// roof volumes and landmark solids: b.v = [kind, cx, cz, halfLen, halfWid, angle, y0, y1, colour?]
function volume(out, b, [kind, cx, cz, hl, hw, ang, r0, r1, cname], { wallCol, seed, norm, tile }) {
  const y0 = b.y + r0, y1 = b.y + r1, dx = Math.cos(ang), dz = Math.sin(ang), H = y1 - y0;
  const P = (l, w, y, ...uv) => [cx + dx * l - dz * w, y, cz + dz * l + dx * w, ...uv];
  const col = cname ? new THREE.Color(VCOL[cname] ?? cname) : wallCol, flat = new THREE.Color(0xcfccc4);
  const sloped = (B, a, c, d, e, color) => B.quad(a, c, d, e, norm(a, c, d), color);
  if (kind === BOX) {
    const C = [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]], N = [[dz, -dx], [dx, dz], [-dz, dx], [-dx, -dz]];
    C.forEach((c, i) => {
      const e = C[(i + 1) % 4], len = Math.hypot(e[0] - c[0], e[1] - c[1]);
      out.wall.facade = [[len, H, Math.max(1, Math.round(H / 3.1)), 6 + 10 * (b.k || 0)], seed];
      out.wall.quad(P(...c, y0, 0, 0), P(...e, y0, len, 0), P(...e, y1, len, H), P(...c, y1, 0, H), [N[i][0], 0, N[i][1]], col);
    });
    out.balcony.quad(P(...C[0], y1), P(...C[1], y1), P(...C[2], y1), P(...C[3], y1), [0, 1, 0], flat);
  } else if (kind === GABLE || kind === PYR) {
    const E = 0.3, L = hl + E, W = hw + E, rg = kind === GABLE ? L : Math.max(0, L - W), sl = Math.hypot(W, H);
    for (const s of [1, -1]) {
      sloped(out.tile, P(-L, s * W, y0, 0, 0), P(L, s * W, y0, 2 * L, 0), P(rg, 0, y1, L + rg, sl), P(-rg, 0, y1, L - rg, sl), tile);
      if (kind === GABLE) gableEnd(out, P(s * hl, -hw, y0), P(s * hl, hw, y0), P(s * hl, 0, y1 - 0.1), [dx * s, 0, dz * s], wallCol, seed);
      else { const a = P(s * L, -W, y0, 0, 0), c = P(s * L, W, y0, 2 * W, 0), d = P(s * rg, 0, y1, W, sl); out.tile.tri(a, c, d, norm(a, c, d), tile); }
    }
  } else if (kind === CYL) {   // halfLen, halfWid = bottom, top radius
    const N = 40, dark = col.clone().multiplyScalar(0.72), rows = cname === 'metal' ? 7 : 1;
    for (let i = 0; i < N; i++) {
      const [a, c] = [i, i + 1].map(j => [Math.cos(j / N * 2 * Math.PI), Math.sin(j / N * 2 * Math.PI)]), m = [a[0] + c[0], a[1] + c[1]], ml = Math.hypot(...m);
      const Q = (p, r, y) => [cx + p[0] * r, y, cz + p[1] * r], R = t => hl + (hw - hl) * t;
      for (let k = 0; k < rows; k++) for (const [t0, t1, cc] of rows > 1 ? [[0, .86, col], [.86, 1, dark]] : [[0, 1, cname === 'wood' && i % 2 ? dark : col]]) {
        const u0 = (k + t0) / rows, u1 = (k + t1) / rows;
        out.balcony.quad(Q(a, R(u0), y0 + H * u0), Q(c, R(u0), y0 + H * u0), Q(c, R(u1), y0 + H * u1), Q(a, R(u1), y0 + H * u1), [m[0] / ml, 0, m[1] / ml], cc);
      }
      out.balcony.tri([cx, y1, cz], Q(a, hw, y1), Q(c, hw, y1), [0, 1, 0], flat);
    }
  } else if (kind === PANEL) {   // rows of solar panels facing south
    const blue = new THREE.Color(0x1d2c44), fx = -dz, fz = dx, south = fz >= 0 ? 1 : -1;
    for (let w = -hw + 0.8; w <= hw - 0.8; w += 2.2) sloped(out.balcony, P(-hl, w + south * 0.8, y0), P(hl, w + south * 0.8, y0), P(hl, w - south * 0.8, y0 + 0.9), P(-hl, w - south * 0.8, y0 + 0.9), blue);
  } else if (kind === SAIL) {   // hypar shade sail: two high corners, two low, on four posts
    const N = 5, S = (i, j) => { const u = i / N * 2 - 1, w = j / N * 2 - 1, q = 1 - 0.12 * (1 - u * u) - 0.12 * (1 - w * w); return P(u * hl * q, w * hw * q, y0 + H * (0.5 + 0.5 * u * w)); };
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) for (const dy of [0, -0.04]) {
      const q = [S(i, j), S(i + 1, j), S(i + 1, j + 1), S(i, j + 1)].map(p => [p[0], p[1] + dy, p[2]]), n = norm(...q);
      out.balcony.quad(...q, dy ? n.map(e => -e) : n, col);
    }
    for (const u of [-1, 1]) for (const w of [-1, 1]) for (const a of [0, Math.PI / 2]) {
      const [px, , pz] = P(u * hl, w * hw, 0), ex = Math.cos(a) * 0.07, ez = Math.sin(a) * 0.07, t = u * w > 0 ? y1 : y0;
      for (const f of [1, -1]) out.balcony.quad([px - ex, b.y, pz - ez], [px + ex, b.y, pz + ez], [px + ex, t, pz + ez], [px - ex, t, pz - ez], [-ez * f / 0.07, 0, ex * f / 0.07], flat);
    }
  } else if (kind === BARREL) {
    const N = 14, pt = i => [-Math.cos(Math.PI * i / N) * (hw + 0.5), y0 + H * Math.sin(Math.PI * i / N)];
    for (let i = 0; i < N; i++) {
      const [w0, h0] = pt(i), [w1, h1] = pt(i + 1);
      sloped(out.balcony, P(-hl, w0, h0), P(hl, w0, h0), P(hl, w1, h1), P(-hl, w1, h1), col);
      for (const s of [1, -1]) out.balcony.tri(P(s * hl, w0, h0), P(s * hl, w1, h1), P(s * hl, 0, y0), [dx * s, 0, dz * s], flat);
    }
  }
}

export function buildingGeometry(city, roofs) {
  const chunks = new Map(), acs = [];
  const bufs = (x, z) => {
    const c = chunkOf(x, z), k = c.join();
    if (!chunks.has(k)) chunks.set(k, { c, wall: new Buf(), cell: new Buf(), parapet: new Buf(), balcony: new Buf(), rail: new Buf(), tile: new Buf(), roof: new Buf() });
    return chunks.get(k);
  };
  const color = (list, i) => new THREE.Color(list[(i & 7) % list.length]);
  const norm = (a, b, c) => {
    const n = new THREE.Vector3().crossVectors(new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), new THREE.Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2])).normalize();
    return n.y < 0 ? [-n.x, -n.y, -n.z] : [n.x, n.y, n.z];
  };
  city.buildings.forEach((b, bi) => {
    if (b.own) return;
    const rand = rng(bi * 2654435761), rings = b.r.map(ringM), top = b.y + b.h, seed = (Math.floor(rand() * 997) + .5) / 997;
    const n0 = rings[0].length;
    const out = bufs(rings[0].reduce((s, p) => s + p[0], 0) / n0, rings[0].reduce((s, p) => s + p[1], 0) / n0);
    const st = STYLE[b.k || 0] || {};
    const wallCol = color(st.wall || (b.t === 'ind' || b.t === 'shed' ? IND : WALLS), b.c);
    const balCol = rand() < 0.3 ? new THREE.Color(0x56646c) : wallCol.clone().multiplyScalar(rand() < 0.5 ? 1.08 : 0.8);
    if (b.d) {
      detailGeometry(out, b, seed, new THREE.Color(0xbdb9b0));
      for (const v of b.v) volume(out, b, v, { wallCol: new THREE.Color(b.d.wall), seed, norm, tile: color(TILES, b.c) });
      return;
    }
    const slabCol = new THREE.Color(st.rail ? 0xe9e8e4 : 0xd8d4ca), railCol = new THREE.Color(b.c & 1 ? 0x6f8488 : 0x3d464c);
    const floors = Math.max(1, b.f), fh = b.h / floors, apt = b.t === 'apt' || b.t === 'tower';
    const ph = b.hip || b.t === 'shed' ? 0 : 0.5 + rand() * 0.4;
    const longest = Math.max(...rings[0].map((p, i) => { const q = rings[0][(i + 1) % n0]; return Math.hypot(q[0] - p[0], q[1] - p[1]); }));
    rings.forEach((ring, ri) => {
      if (area(ring) > 0 !== (ri === 0)) ring = [...ring].reverse();
      ring.forEach((p, i) => {
        const q = ring[(i + 1) % ring.length], len = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (len < 0.05) return;
        const tx = (q[0] - p[0]) / len, tz = (q[1] - p[1]) / len, nx = tz, nz = -tx;
        const at = (s, d, y, ...uv) => [p[0] + tx * s + nx * d, y, p[1] + tz * s + nz * d, ...uv];
        out.wall.facade = [[len, b.h, floors, (TYPES[b.t] ?? 1) + 10 * (b.k || 0)], seed];
        out.wall.quad(at(0, 0, b.y - 2, 0, -2), at(0, 0, top + ph, 0, b.h + ph), at(len, 0, top + ph, len, b.h + ph), at(len, 0, b.y - 2, len, -2), [nx, 0, nz], wallCol);
        if (ph) {
          const y = top + ph, pc = wallCol;
          out.parapet.quad(at(0, -0.18, top), at(len, -0.18, top), at(len, -0.18, y), at(0, -0.18, y), [-nx, 0, -nz], pc);
          out.parapet.quad(at(0, 0, y), at(len, 0, y), at(len, -0.18, y), at(0, -0.18, y), [0, 1, 0], pc);
        }
        const box = (s0, s1, d0, d1, y0, y1, col) => {
          const B = out.balcony, P = (s, d, y) => at(s, d, y);
          B.quad(P(s0, d1, y0), P(s1, d1, y0), P(s1, d1, y1), P(s0, d1, y1), [nx, 0, nz], col);
          B.quad(P(s0, d0, y0), P(s0, d1, y0), P(s0, d1, y1), P(s0, d0, y1), [-tx, 0, -tz], col);
          B.quad(P(s1, d0, y0), P(s1, d1, y0), P(s1, d1, y1), P(s1, d0, y1), [tx, 0, tz], col);
          B.quad(P(s0, d0, y1), P(s1, d0, y1), P(s1, d1, y1), P(s0, d1, y1), [0, 1, 0], col);
          B.quad(P(s0, d0, y0), P(s1, d0, y0), P(s1, d1, y0), P(s0, d1, y0), [0, -1, 0], col);
        };
        // villas: a balcony or canopy on pillars at the front door, white fascia under the eaves
        let porch = null;
        if (b.t === 'house' && !ri && len > 3) {
          const sd = Math.floor(seed * 997) / 997, h21 = (x, y) => { const f = v => v - Math.floor(v); let u = f(x * 123.34), w = f(y * 456.21); const k = u * (u + 45.32) + w * (w + 45.32); u += k; w += k; return f(u * w); };
          const n = Math.max(1, Math.floor(len / BAY + .5)), cw = len / n, c = (Math.floor(h21(sd, 11) * n) + .5) * cw, W = Math.min(1.7, c - .1, len - c - .1), y = b.y + fh, trim = new THREE.Color(0xe9e5da);
          if (len > 6 && len === longest && W > .8) {
            porch = [c - W - .6, c + W + .6];
            box(c - W, c + W, 0, 2, y - .1, y + .06, trim);
            for (const sgn of [-1, 1]) box(c + sgn * (W - .12) - .12, c + sgn * (W - .12) + .12, 1.72, 1.96, b.y - .3, y - .1, trim);
            box(c - W, c + W, 0, 1.9, b.y - .3, b.y + .1, slabCol);
            if (floors > 1) { out.rail.quad(at(c - W, 1.97, y + .06), at(c + W, 1.97, y + .06), at(c + W, 1.97, y + 1.05), at(c - W, 1.97, y + 1.05), [nx, 0, nz], railCol); for (const g of [-1, 1]) out.rail.quad(at(c + g * W, 0, y + .06), at(c + g * W, 1.97, y + .06), at(c + g * W, 1.97, y + 1.05), at(c + g * W, 0, y + 1.05), [tx * g, 0, tz * g], railCol); box(c - W, c + W, 1.94, 2, y + 1.03, y + 1.09, trim); }
          }
          if (b.hip) box(-EAVE, len + EAVE, 0, EAVE + .02, top - .12, top + .06, trim);
        }
        // split air conditioners under some windows
        if ((apt || b.t === 'house') && len > 4 && !st.rail && !st.none) {
          const n = Math.max(1, Math.floor(len / BAY + .5)), w = len / n;
          for (let j = 0; j < n; j++) for (let k = floors > 1 ? 1 : 0; k < floors; k++) if (rand() < (b.k === 5 || !b.k ? .2 : .1)) {
            const s = (j + .5) * w + w * .42;
            if (porch && s > porch[0] && s < porch[1]) continue;
            const c = at(s, 0, b.y + k * fh + .7); acs.push({ x: c[0], y: c[1], z: c[2], a: Math.atan2(-nz, nx) });
          }
        }
        if (!apt || ri || st.none || len <= BALCONY_MIN_LEN) return;
        const D = st.depth || BALCONY_DEPTH;
        const wide = b.k === 8 && len > 9 && len < 11, bays = wide ? 2 : Math.max(1, Math.floor(len / BAY + 0.5)), cw = len / bays, phase = Math.floor(Math.floor(seed * 997) / 997 * 3);
        for (let j = 0; j < bays; j++) {
          if (wide ? !j : (j + phase) % 3 !== 1) continue;
          const s0 = j * cw + cw * 0.04, s1 = (j + 1) * cw - cw * 0.04;
          for (let k = 1; k < floors; k++) {
            const y = b.y + k * fh;
            if (st.curve) {
              const N = 6, e = j => 0.7 + (D - 0.7) * Math.sin(Math.PI * j / N), S = j => s0 + (s1 - s0) * j / N;
              for (let m = 0; m < N; m++) {
                const a = [S(m), e(m)], c = [S(m + 1), e(m + 1)];
                for (const yy of [0.12, -0.12]) out.balcony.quad(at(a[0], 0, y + yy), at(a[0], a[1], y + yy), at(c[0], c[1], y + yy), at(c[0], 0, y + yy), [0, Math.sign(yy), 0], slabCol);
                out.balcony.quad(at(...a, y - 0.12), at(...c, y - 0.12), at(...c, y + 0.12), at(...a, y + 0.12), [nx, 0, nz], slabCol);
                out.rail.quad(at(...a, y + 0.12), at(...c, y + 0.12), at(...c, y + 1.1), at(...a, y + 1.1), [nx, 0, nz], railCol);
              }
              continue;
            }
            box(s0, s1, 0, D, y - 0.08, y + 0.08, slabCol);
            if (st.rail) {
              out.rail.quad(at(s0, D, y + 0.08), at(s1, D, y + 0.08), at(s1, D, y + 1.1), at(s0, D, y + 1.1), [nx, 0, nz], railCol);
              for (const [ss, g] of [[s0, -1], [s1, 1]]) out.rail.quad(at(ss, 0, y + 0.08), at(ss, D, y + 0.08), at(ss, D, y + 1.1), at(ss, 0, y + 1.1), [tx * g, 0, tz * g], railCol);
              continue;
            }
            box(s0, s1, D - 0.08, D, y + 0.08, y + 1.05, balCol);
            box(s0, s0 + 0.08, 0, D - 0.08, y + 0.08, y + 1.05, balCol);
            box(s1 - 0.08, s1, 0, D - 0.08, y + 0.08, y + 1.05, balCol);
          }
        }
      });
    });

    {
      const polys = rings.map(r => r.map(p => new THREE.Vector2(...p))), verts = polys.flat(), rc = new THREE.Color(roofs[bi]), hsl = rc.getHSL({});
      rc.setHSL(hsl.h, Math.min(.16, hsl.s * .5), Math.min(.6, Math.max(.2, hsl.l * .95)));
      for (const f of THREE.ShapeUtils.triangulateShape(polys[0], polys.slice(1))) out.roof.tri(...f.map(i => [verts[i].x, top, verts[i].y]), [0, 1, 0], rc);
    }

    if (b.hip) {
      const [cx, cz, hl, hw, ang] = b.hip, L = hl + EAVE, W = hw + EAVE, ridge = b.gb ? L : Math.max(0, L - W);
      const dx = Math.cos(ang), dz = Math.sin(ang), y0 = top + 0.05, y1 = y0 + Math.min(L, W) * PITCH, slope = Math.hypot(Math.min(L, W), y1 - y0);
      const P = (l, w, y, u, v) => [cx + dx * l - dz * w, y, cz + dz * l + dx * w, u, v];
      const col = color(TILES, b.c);
      const face = (pts) => {
        const [a, c, d] = pts;
        const ux = c[0] - a[0], uy = c[1] - a[1], uz = c[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
        let n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
        const m = Math.hypot(...n) * (n[1] < 0 ? -1 : 1) || 1;
        n = n.map(e => e / m);
        out.tile.tri(a, c, d, n, col);
        if (pts[3]) out.tile.tri(a, d, pts[3], n, col);
      };
      for (const s of [1, -1]) {
        face([P(-L, s * W, y0, 0, 0), P(L, s * W, y0, 2 * L, 0), P(ridge, 0, y1, L + ridge, slope), ...(ridge ? [P(-ridge, 0, y1, L - ridge, slope)] : [])]);
        if (b.gb) gableEnd(out, P(s * hl, -hw, y0), P(s * hl, hw, y0), P(s * hl, 0, y1 - 0.12), [dx * s, 0, dz * s], wallCol, seed);
        else face([P(s * L, -W, y0, 0, 0), P(s * L, W, y0, 2 * W, 0), P(s * ridge, 0, y1, W, slope)]);
      }
    }
    for (const v of b.v || []) volume(out, b, v, { wallCol, seed, norm, tile: color(TILES, b.c) });
  });
  return { chunks, acs };
}

export function createBuildings(city, roofs, scene) {
  const uniforms = { night: { value: 0 }, uSun: { value: new THREE.Vector3(0, 1, 0) } };
  const wallMat = facadeMaterial(uniforms), cellMat = cellMaterial(uniforms), tileMat = tileMaterial(), roofMat = roofMaterial(), plain = plainMaterial();
  const glass = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide });
  const { chunks, acs } = buildingGeometry(city, roofs), culled = [];
  const add = (mesh, cast = true) => { mesh.castShadow = cast; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; scene.add(mesh); return mesh; };
  for (const { c, wall, cell, parapet, balcony, rail, tile, roof } of chunks.values()) {
    const [x0, z0] = chunkOrigin(...c);
    if (wall.pos.length) add(wall.mesh(wallMat, 'aUv'));
    if (cell.pos.length) add(cell.mesh(cellMat, 'aUv'));
    if (tile.pos.length) add(tile.mesh(tileMat, 'aUv'));
    if (roof.pos.length) add(roof.mesh(roofMat), false);
    if (parapet.pos.length) culled.push({ m: add(parapet.mesh(plain)), x0, z0, d: PARAPET_DIST });
    if (rail.pos.length) culled.push({ m: add(rail.mesh(glass), false), x0, z0, d: BALCONY_DIST });
    if (balcony.pos.length) culled.push({ m: add(balcony.mesh(plain)), x0, z0, d: BALCONY_DIST });
  }
  return {
    uniforms, acs,
    update(camera) {
      const { x, z } = camera.position;
      for (const e of culled)
        e.m.visible = Math.hypot(Math.max(e.x0 - x, 0, x - e.x0 - CHUNK), Math.max(e.z0 - z, 0, z - e.z0 - CHUNK)) < e.d;
    },
  };
}
