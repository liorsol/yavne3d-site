import * as THREE from 'three';
import * as T from './textures.js';

// Buildings described wall by wall (buildings/<slug>/spec.json, see CONTRACT.md). A column of openings is one quad for all
// its floors: reveals, frames, shutters and rooms are drawn by the shader. Only balconies and slabs are geometry.
export const KIND = { W: 1, S: 2, L: 3, O: 4, P: 5, D: 6, N: 7, H: 8, G: 9, R: 10 };   // window, glass strip, loggia, open, shop glass, door, niche the height of the part, window in a dark band, office glass (no shutter or curtain), window behind bars

export const SKIN = { plaster: 0, stone: 1, ribs: 2, steel: 3, tiles: 4, panels: 5, mosaic: 6 };

const CELL = `
{
  int kind=int(vF.x+.5); float hw=vF.y,y0=vF.z,y1=vF.w,fh=vG.x,nf=vG.y,sd=vG.z; int skin=int(vG.w+.5);
  float x=vC.x,v=vC.y,k=clamp(floor(v/fh),0.,nf-1.),y=v-k*fh, px=max(fwidth(x),fwidth(v)),det=1.-smoothstep(.35,1.3,px);
  vec3 Tn=vec3(-wn.z,0.,wn.x),N0=wn; float u=dot(vP,Tn); vec3 tex=tx(${T.PLASTER},vec2(u,v)*.45+sd*7.); vec2 bump=nx(${T.PLASTER},vec2(u,v)*.45+sd*7.)*.9;
  vec3 ray=normalize(vP-cameraPosition); vec2 slope=vec2(dot(ray,Tn),ray.y)/max(.12,-dot(ray,wn)),sun=vec2(dot(uSun,Tn),uSun.y)/max(.15,dot(uSun,wn)); bool lit=dot(uSun,N0)>0.,bars=kind==${KIND.R}; if(bars) kind=${KIND.W};
  float rough_=.92; vec3 wall=col*.86*mix(vec3(1),tex,.8)*(1.+(vn(vec2(u*.35+sd*40.,v*.25))-.5)*.16);
  if(skin==${SKIN.stone}){ float r=floor(v/.3); vec2 q=vec2(u/.65+mod(r,2.)*.5,v/.3); wall*=mix(1.,(.95+.08*h21(floor(q)+sd))*(1.-.16*max(step(fract(q.x),.025),step(fract(q.y),.06))),det); }
  else if(skin==${SKIN.tiles}||skin==${SKIN.panels}){ vec2 z=skin==${SKIN.tiles}?vec2(.5,.5):vec2(2.4,.62),q=vec2(u,v)/z,f=abs(fract(q)-.5)*z,w=vec2(skin==${SKIN.tiles}?.012:.018); vec2 j=smoothstep(z*.5-w-px,z*.5-w,f)*w/max(w,vec2(px)); wall*=(.95+.08*h21(floor(q)+sd)*det)*(1.-(skin==${SKIN.tiles}?.45:.7)*max(j.x,j.y)); rough_=.6; }
  else if(skin==${SKIN.mosaic}){ vec2 q=floor(vec2(u,v)/.38); float r=h21(q+3.),dark=mod(q.x+q.y,2.); vec3 m=dark>.5?mix(vec3(.10,.095,.10),vec3(.24,.20,.18),r):mix(vec3(.36,.34,.32),vec3(.66,.63,.57),r); wall=mix(m,vec3(.34,.32,.30),smoothstep(.15,.5,px)); rough_=.4; }
  else if(skin==${SKIN.ribs}||skin==${SKIN.steel}){ float w=skin==${SKIN.ribs}?.3:.12,a=(skin==${SKIN.ribs}?u:v)/w*6.2832,on=1.-smoothstep(.12,.45,px/w); wall*=1.+.16*sin(a)*on; N0=normalize(N0+(skin==${SKIN.ribs}?Tn:vec3(0,1,0))*cos(a)*.45*on); wn=N0; bump*=.2; rough_=.45; }
  vec3 c=wall,em=vec3(0),warm=vec3(1.,.62,.28); rough=rough_; metal=0.; bool flat_=true;
  float r=h21(vec2(floor(sd*991.),k)),r2=h21(vec2(k+7.,floor(sd*577.)));
  vec3 glass=vec3(.025,.04,.055)+vec3(.05,.07,.09)*smoothstep(.3,.8,vn(vec2(u,v)*.45)); vec3 far=wall;
  if(kind==${KIND.S}){ c=(y0>0.?col*.75:vec3(.055,.072,.085))*(1.+.8*step(.95,fract(y/fh))+.5*step(.94,fract((x+hw)/.9))); rough=.1; metal=.4; em=warm*.1; far=c; }
  else if(kind>0&&v>0.){
    bool deep=kind==${KIND.L}||kind==${KIND.O}||kind==${KIND.N}; float D=kind==${KIND.N}?.8:deep?1.5:kind==${KIND.G}?.07:.17;
    float area=clamp(hw*2.*(y1-y0)/(max(hw*2.,2.6)*fh),0.,1.); far=mix(wall,deep?wall*.4:glass*1.5,area);
    if(abs(x)<hw&&y>y0&&y<y1){
      vec2 g=vec2(x,y),hit=g+slope*D; flat_=false;
      if(abs(hit.x)>hw){ wn=-Tn*sign(hit.x); c=wall*(deep?.62:.8); }
      else if(hit.y<y0){ wn=vec3(0,1,0); c=deep?vec3(.34,.31,.28):vec3(.6,.58,.54); }
      else if(hit.y>y1){ wn=vec3(0,-1,0); c=wall*.52; }
      else {
        x=hit.x; y=hit.y; vec2 sh=hit+sun*D; float shade=lit&&sh.y<y1&&abs(sh.x)<hw?1.:.6; bool pane=true;
        if(kind==${KIND.H}&&abs(x)>hw*.42){ c=vec3(.2,.13,.1)*shade; pane=false; }
        else if(kind==${KIND.O}){ c=vec3(.05); pane=false; }
        else if(kind==${KIND.N}){ c=wall*.85*shade; pane=false; }
        else if(kind==${KIND.L}&&(abs(x)>hw*.72||y>y0+2.2)){ c=wall*.5*shade; pane=false; }
        else if(kind==${KIND.D}&&y<y1){ c=glass; rough=.08; metal=.2; em=warm*.6; }
        if(pane){
          float W=kind==${KIND.L}?hw*.72:hw,Y1=kind==${KIND.L}?y0+2.2:y1;
          vec2 room=vec2(x,y)+slope*2.2; float cur=smoothstep(.2,.26,abs(room.x/W)*.5)*step(.35,r2)*step(float(kind),8.5);
          if(kind!=${KIND.D}){ c=mix(vec3(.03,.032,.035)+vec3(.05,.045,.04)*vn(room*1.3+r*9.),vec3(.34,.32,.29)*(.75+.25*sin(room.x*26.)),cur*.6)*shade; rough=.04; em=warm*step(.62,h21(vec2(k,sd*31.)))*(.6+.8*r2); }
          float closed=kind==${KIND.W}||kind==${KIND.H}?clamp(r*1.7-.55,0.,1.):0.;
          if(y>Y1-closed*(Y1-y0)){ c=vec3(.56,.57,.58)*(1.-.28*det*step(.6,fract(y/.085)))*shade; rough=.6; em*=.08; }
          if(kind==${KIND.G}) c+=vec3(.045,.065,.07);
          float leaf=kind==${KIND.G}||kind==${KIND.P}||kind==${KIND.D}?1.3:W*(W>.45?1.:2.);
          if(max(step(W-.05,abs(x)),max(step(y,y0+.05),step(Y1-.05,y)))+step(abs(mod(x+W,leaf)),.04)>.5){ c=vec3(.5,.51,.52)*shade; rough=.45; metal=.2; em=vec3(0); }
        }
      }
      if(bars&&(max(step(hw-.04,abs(g.x)),max(step(g.y,y0+.04),step(y1-.04,g.y)))+step(abs(fract((g.x+.02*sin(g.y*7.))/.11)-.5),.1)>.5)){ wn=N0; c=vec3(.6,.61,.62)*(lit?1.:.6); rough=.5; metal=.2; em=vec3(0); }
    } else if(kind==${KIND.W}&&abs(x)<hw+.08&&y>y0-.08&&y<=y0) c=wall*1.15;
  }
  c=mix(far,c,det); em=mix(warm*.03*step(.5,float(kind)),em,det);
  if(flat_&&rough>.4) wn=normalize(wn+(Tn*bump.x+vec3(0,1,0)*bump.y)*det); if(det<.99) wn=normalize(mix(N0,wn,det));
  col=c*mix(.6,1.,smoothstep(0.,1.8,vP.y-vBase)); rough=mix(.85,rough,det); metal*=det; emis=em*night;
}`;
export const cellMaterial = extra => T.scanned({ vertexColors: true }, 'cell', CELL, { extra, head: 'uniform float night;uniform vec3 uSun;',
  vary: 'varying vec2 vC;varying vec4 vF,vG;varying float vBase;', vertex: 'attribute vec2 aUv;attribute vec4 aF,aG;attribute float aSeed;', transform: 'vC=aUv;vF=aF;vG=aG;vBase=aSeed;' });

// put floors, height and outline from the details into the city before anything else is built from it
export function applyDetails(city, details) {
  for (const [i, d] of Object.entries(details)) {
    const b = city.buildings[i], typ = d.parts.reduce((m, p) => p.floors > m.floors ? p : m);
    b.d = d; b.f = d.parts.reduce((s, p) => s + p.floors, 0); b.h = Math.max(...d.parts.map(p => p.y[1]));
    if (b.f > 8) b.t = 'tower';
    b.r = [typ.ring.flat().map(v => Math.round(v * 10))];
    if (d.solids) b.v = d.solids;
    else b.v = (b.v || []).map(v => v.map((n, i) => i === 6 || i === 7 ? n + d.lift : n));
    delete b.hip;
  }
}

export function detailGeometry(out, b, seed, roofCol) {
  const d = b.d, col = (c, f) => new THREE.Color(c || f), slab = col(d.slab, '#e8e7e2'), rail = col(d.rail, '#7c9296'), accent = col(d.accent, d.wall);
  const up = [0, 1, 0], down = [0, -1, 0];
  d.parts.forEach((p, pi) => {
    const R = p.ring, y0 = b.y + p.y[0], y1 = b.y + p.y[1], H = p.y[1] - p.y[0], fh = H / p.floors, wall = col(p.wall || d.wall), ph = p.ph, skin = SKIN[p.skin || d.skin || (d.stone ? 'stone' : 'plaster')], accentSkin = d.accentSkin ? SKIN[d.accentSkin] : skin;
    R.forEach((a, i) => {
      const q = R[(i + 1) % R.length], len = Math.hypot(q[0] - a[0], q[1] - a[1]);
      if (len < .05) return;
      const tx = (a[0] - q[0]) / len, tz = (a[1] - q[1]) / len, N = [-tz, 0, tx];   // s runs left to right seen from outside
      const at = (s, e, y, ...uv) => [q[0] + tx * s + N[0] * e, y, q[1] + tz * s + N[2] * e, ...uv];
      const quad = (s0, s1, v0, v1, F, k, c, sk = skin) => {
        out.cell.facade = [[...F, ...(F[0] === KIND.N ? [H, 1] : [fh, p.floors]), k, sk], b.y];
        const m = (s1 - s0) / 2;
        out.cell.quad(at(s0, 0, y0 + v0, -m, v0), at(s1, 0, y0 + v0, m, v0), at(s1, 0, y0 + v1, m, v1), at(s0, 0, y0 + v1, -m, v1), N, c);
      };
      const cols = p.edges[i].length ? p.edges[i] : [[0, len, 0, 0, 0]], fit = len / cols.reduce((s, c) => s + c[1], 0);
      let s = 0;
      cols.forEach(([open, w, sill, head, acc], j) => {
        const kind = open === KIND.W && d.bars ? KIND.R : open;
        const s0 = s, s1 = s += w * fit, k = (seed * 7.31 + j * .137 + i * .311) % 1, c = acc ? accent : wall, sk = acc ? accentSkin : skin;
        if (kind) {
          quad(s0, s1, 0, H, kind === KIND.N ? [kind, (s1 - s0) / 2 - .01, .1, H - .5] : [kind, (s1 - s0) / 2 - .01, sill, head], k, c, sk);
          if (ph) quad(s0, s1, H, H + ph, [0, 0, 0, 0], k, c, sk);
        } else quad(s0, s1, 0, H + ph, [0, 0, 0, 0], k, c, sk);
        if (kind === KIND.L) for (let f = 0; f < p.floors; f++) out.rail.quad(at(s0, .02, y0 + f * fh + .1), at(s1, .02, y0 + f * fh + .1), at(s1, .02, y0 + f * fh + 1.1), at(s0, .02, y0 + f * fh + 1.1), N, rail);
      });
      if (!pi) quad(0, len, -2, 0, [0, 0, 0, 0], seed, wall);
      if (ph) {
        const y = y1 + ph;
        out.parapet.quad(at(0, -.18, y1), at(len, -.18, y1), at(len, -.18, y), at(0, -.18, y), [-N[0], 0, -N[2]], wall);
        out.parapet.quad(at(0, 0, y), at(len, 0, y), at(len, -.18, y), at(0, -.18, y), up, wall);
      }
    });
    const V = R.map(r => new THREE.Vector2(...r)), T = THREE.ShapeUtils.triangulateShape(V, []);
    for (const f of T) out.roof.tri(...f.map(i => [V[i].x, y1, V[i].y]), up, roofCol);
    if (pi) for (const f of T) out.balcony.tri(...f.map(i => [V[i].x, y0, V[i].y]), down, slab);   // overhangs
  });
  for (const { c, ring, y0, y1, skin } of d.prisms || []) {   // sloped walls, stands, tilted roofs: a height per corner
    const cc = new THREE.Color(c), V = ring.map(r => new THREE.Vector2(...r)), n = V.length, P = (i, y) => [V[i].x, b.y + y[i], V[i].y], s = Math.sign(THREE.ShapeUtils.area(V));
    for (const f of THREE.ShapeUtils.triangulateShape(V, [])) for (const [y, w] of [[y1, up], [y0, down]]) {
      const [p, q, r] = f.map(i => P(i, y)), N = new THREE.Vector3().subVectors(new THREE.Vector3(...q), new THREE.Vector3(...p)).cross(new THREE.Vector3().subVectors(new THREE.Vector3(...r), new THREE.Vector3(...p))).normalize();
      if (N.y * w[1] < 0) N.negate();
      out.parapet.tri(p, q, r, N.toArray(), cc);
    }
    for (let i = 0; i < n; i++) { const j = (i + 1) % n, dx = V[j].x - V[i].x, dz = V[j].y - V[i].y, L = Math.hypot(dx, dz) || 1, N = [s * dz / L, 0, -s * dx / L];
      if (skin) { out.cell.facade = [[0, 0, 0, 0, 9, 1, seed, SKIN[skin]], b.y]; const U = (i, y) => [...P(i, y), 0, y[i]]; out.cell.quad(U(i, y0), U(j, y0), U(j, y1), U(i, y1), N, cc); }
      else out.parapet.quad(P(i, y0), P(j, y0), P(j, y1), P(i, y1), N, cc);
    }
  }
  for (const { at: [a, q], y: [y0, y1], d: e, side } of d.signs || []) if (e) {   // the box behind a sign
    const L = Math.hypot(q[0] - a[0], q[1] - a[1]), n = [-(q[1] - a[1]) / L * e, (q[0] - a[0]) / L * e], cc = col(side, '#55585a'), P = ([x, z], o, y) => [x + n[0] * o, b.y + y, z + n[1] * o];
    const t = [(q[0] - a[0]) / L, 0, (q[1] - a[1]) / L], box = (N, ...c) => out.parapet.quad(...c, N, cc);
    box(up, P(a, 0, y1), P(q, 0, y1), P(q, 1, y1), P(a, 1, y1)); box(down, P(a, 0, y0), P(q, 0, y0), P(q, 1, y0), P(a, 1, y0));
    box(t.map(v => -v), P(a, 0, y0), P(a, 1, y0), P(a, 1, y1), P(a, 0, y1)); box(t, P(q, 0, y0), P(q, 1, y0), P(q, 1, y1), P(q, 0, y1));
    box([-n[0] / e, 0, -n[1] / e], P(a, 0, y0), P(q, 0, y0), P(q, 0, y1), P(a, 0, y1));
  }
  for (const { pts, y: levels, solid } of d.balconies) for (const l of levels) {
    const y = b.y + l, top = y + .1, bot = y - .14, sh = solid === true ? 1 : solid;   // solid = height of the masonry part of the railing
    const V = pts.map(p => new THREE.Vector2(...p)), cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cz = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    for (const f of THREE.ShapeUtils.triangulateShape(V, [])) for (const [h, n] of [[top, up], [bot, down]]) out.balcony.tri(...f.map(i => [V[i].x, h, V[i].y]), n, slab);
    for (let i = 0; i + 1 < pts.length; i++) {
      const [a, q] = [pts[i], pts[i + 1]], L = Math.hypot(q[0] - a[0], q[1] - a[1]);
      let nx = (q[1] - a[1]) / L, nz = -(q[0] - a[0]) / L;
      if (nx * ((a[0] + q[0]) / 2 - cx) + nz * ((a[1] + q[1]) / 2 - cz) < 0) { nx = -nx; nz = -nz; }
      const Q = (B, h0, h1, e, n, c) => B.quad([a[0] - nx * e, h0, a[1] - nz * e], [q[0] - nx * e, h0, q[1] - nz * e], [q[0] - nx * e, h1, q[1] - nz * e], [a[0] - nx * e, h1, a[1] - nz * e], n, c);
      Q(out.balcony, bot, top + sh, 0, [nx, 0, nz], slab);
      if (sh) Q(out.balcony, top, top + sh, .12, [-nx, 0, -nz], slab);
      if (sh < 1) Q(out.rail, top + sh, top + 1.05, 0, [nx, 0, nz], rail);
    }
  }
}
