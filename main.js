import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { N8AOPass } from 'n8ao';
import { LAT0, LON0, phone } from './geo.js';
import { createGround, terrain } from './ground.js';
import { createControls } from './controls.js';
import { createUI } from './ui.js';
import { createBuildings, collider } from './buildings.js';
import { createSigns } from './signs.js';
import { createInfo } from './info.js';
import { createNames } from './names.js';
import { applyDetails } from './detail.js';
import { applySites } from './site.js';
import { readLandmark, placeLandmark, drawLandmark } from './landmark.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { createRoundabout } from './roundabout.js';
import { createFountains } from './fountains.js';
import { createProps } from './props.js';
import { createStreets } from './streets.js';
import { createPlants } from './plants.js';
import * as T from './textures.js';

// Two shadow maps for one sun: light 0 is sharp near the camera, light 1 (black) covers the rest of the city.
THREE.ShaderChunk.shadowmap_pars_fragment = THREE.ShaderChunk.shadowmap_pars_fragment.replace(/#endif\s*$/, `
  #if NUM_DIR_LIGHT_SHADOWS > 1
  float sunShadow(){
    #define SUN(i) getShadow(directionalShadowMap[i],directionalLightShadows[i].shadowMapSize,1.,directionalLightShadows[i].shadowBias,directionalLightShadows[i].shadowRadius,vDirectionalShadowCoord[i])
    vec3 c=abs(vDirectionalShadowCoord[0].xyz/vDirectionalShadowCoord[0].w-.5)*2.; float k=smoothstep(.88,.98,max(c.x,c.y));
    if(k<=0.) return SUN(0); if(k>=1.) return SUN(1); return mix(SUN(0),SUN(1),k);
  }
  #endif
#endif`);
THREE.ShaderChunk.lights_fragment_begin = THREE.ShaderChunk.lights_fragment_begin.replace(/getShadow\( directionalShadowMap\[ i \][^;]*? : 1\.0;/, '( UNROLLED_LOOP_INDEX == 0 ? sunShadow() : 1.0 ) : 1.0;');

const RAD = Math.PI / 180, { clamp, smoothstep } = THREE.MathUtils;
const params = new URLSearchParams(location.search || localStorage.getItem('view') || '');
const num = (k, d) => Number.isFinite(parseFloat(params.get(k))) ? parseFloat(params.get(k)) : d;

const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('view'), antialias: false, powerPreference: 'high-performance' });
// ?lite=1 (build/look.py on software rendering): no ambient occlusion or bloom, small shadow maps
const lite = new URLSearchParams(location.search).get('lite') === '1', SHADOW = lite ? 1024 : phone ? 2048 : 4096;
const maxRatio = lite ? 1 : Math.min(devicePixelRatio, phone ? 1.5 : 2);
let ratio = maxRatio;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.matrixAutoUpdate = false;
scene.fog = new THREE.FogExp2(0xcfd2d2, 0.00012);
const camera = new THREE.PerspectiveCamera(65, 1, 0.3, 30000);
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: phone ? 4 : 0 }));
const ao = new N8AOPass(scene, camera, 1, 1);
Object.assign(ao.configuration, { aoRadius: 3, distanceFalloff: 1, intensity: 3, aoSamples: 12, denoiseSamples: 6, halfRes: true, gammaCorrection: false, color: new THREE.Color(0x0a0c14) });
ao.beautyRenderTarget.samples = 4;
const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), .16, .6, 1);
// exposure, filmic curve, a little contrast and warmth, vignette, grain and sharpening
const grade = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, exposure: { value: 1 }, px: { value: new THREE.Vector2() }, t: { value: 0 } },
  vertexShader: 'varying vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}',
  fragmentShader: `uniform sampler2D tDiffuse;uniform float exposure,t;uniform vec2 px;varying vec2 u;
vec3 film(vec3 x){x*=exposure;mat3 a=mat3(.59719,.076,.0284,.35458,.90834,.13383,.04823,.01566,.83777),b=mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602);
x=a*x;x=(x*(x+.0245786)-.000090537)/(x*(.983729*x+.432951)+.238081);return clamp(b*x,0.,1.);}
vec3 s(vec2 o){return film(texture2D(tDiffuse,u+o*px).rgb);}
void main(){ vec3 c=s(vec2(0)); c=clamp(c+(c*4.-s(vec2(1,0))-s(vec2(-1,0))-s(vec2(0,1))-s(vec2(0,-1)))*.1,0.,1.);
c=mix(vec3(dot(c,vec3(.2126,.7152,.0722))),c,1.1); c=pow(c,vec3(1./2.2)); c=mix(c,c*c*(3.-2.*c),.16);
vec2 v=u-.5; c*=1.-.32*dot(v,v); c+=(fract(sin(dot(u+t,vec2(12.9898,78.233)))*43758.5453)-.5)*.012; gl_FragColor=vec4(c,1.); }` });
composer.addPass(lite || phone ? new RenderPass(scene, camera) : ao); if (!lite && !phone) composer.addPass(bloom); composer.addPass(grade);

function resize() {
  renderer.setPixelRatio(ratio);
  renderer.setSize(innerWidth, innerHeight, false);
  composer.setPixelRatio(ratio);
  composer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  grade.uniforms.px.value.set(1 / (innerWidth * ratio), 1 / (innerHeight * ratio));
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

function makeSky() {
  const sky = new Sky();
  sky.scale.setScalar(10000);
  sky.material.uniforms.turbidity.value = 2.5;
  sky.material.uniforms.rayleigh.value = 1.9;
  sky.material.uniforms.uTime = T.uniforms.uTime;
  // fair-weather cumulus and thin cirrus on two flat layers
  sky.material.fragmentShader = sky.material.fragmentShader.replace('void main() {', `uniform float uTime;
float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vno(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
float fb(vec2 p){float s=0.,a=.5;for(int i=0;i<7;i++){s+=a*vno(p);p=mat2(.8,.6,-.6,.8)*p*2.07+3.1;a*=.5;}return s;}
void main() {`).replace('gl_FragColor = vec4( retColor, 1.0 );', `
  float day=smoothstep(-.05,.2,vSunDirection.y), lum=dot(retColor,vec3(.33)); 
  vec3 blue=mix(vec3(.36,.52,.74),vec3(.035,.115,.37),pow(smoothstep(-.02,.7,direction.y),.5)); blue+=vec3(1.,.93,.8)*(.35*pow(max(0.,cosTheta),24.)+.05*pow(max(0.,cosTheta),4.)+6.*smoothstep(.9994,.9998,cosTheta));
  blue=max(blue,0.); retColor=mix(mix(vec3(lum),retColor,1.25)*mix(1.,.62,day),blue,smoothstep(.1,.45,vSunDirection.y)*.92);
  if(direction.y>.004){ vec2 p=direction.xz/(direction.y+.06); vec2 w=vec2(uTime*.0016,0.); float d=fb(p*.9+w), d2=fb(p*.9+w+vSunDirection.xz*.09);
    float edge=.62, a=smoothstep(edge,edge+.09,d)*smoothstep(.01,.1,direction.y); float lit=clamp(.62+(d-d2)*5.-(d-edge)*.9,.42,1.25);
    vec3 sunc=mix(vec3(1.,.55,.3),vec3(1.,.97,.93),smoothstep(0.,.35,vSunDirection.y))*mix(.04,1.05,day); retColor=mix(retColor,sunc*lit+retColor*.12,a*.93);
    float ci=smoothstep(.5,.85,fb(p*vec2(.35,1.3)+20.+w*2.))*smoothstep(.03,.3,direction.y); retColor=mix(retColor,sunc,ci*.22); }
  retColor=mix(mix(vec3(.05,.045,.05),vec3(.012,.02,.05),smoothstep(0.,.4,direction.y))+step(.9985,h(floor(direction.xz/(direction.y+.3)*420.)))*.5*smoothstep(.05,.3,direction.y),retColor,smoothstep(-.16,-.01,vSunDirection.y));
  gl_FragColor = vec4( retColor, 1.0 );`);
  sky.material.uniforms.mieCoefficient.value = 0.004;
  sky.material.uniforms.mieDirectionalG.value = 0.8;
  return sky;
}
const sky = makeSky(), envSky = makeSky(), envScene = new THREE.Scene().add(envSky);
scene.add(sky);
const pmrem = new THREE.PMREMGenerator(renderer);
let envTarget = null, envDirty = true, envAt = 0;

const sun = new THREE.DirectionalLight(0xffffff, 3);
sun.castShadow = true;
sun.shadow.mapSize.set(SHADOW, SHADOW);
sun.shadow.bias = -0.0002;
sun.shadow.autoUpdate = false;
const farSun = new THREE.DirectionalLight(0x000000, 1), FAR_HALF = 1500;
farSun.castShadow = true;
farSun.shadow.mapSize.setScalar(phone ? 1024 : SHADOW);
farSun.shadow.autoUpdate = false;
farSun.shadow.normalBias = 1.2; farSun.shadow.bias = -0.0004;
Object.assign(farSun.shadow.camera, { left: -FAR_HALF, right: FAR_HALF, top: FAR_HALF, bottom: -FAR_HALF, near: 100, far: 7000 });
const hemi = new THREE.HemisphereLight(0xe6e8ee, 0xa08c70, 0.4);
scene.add(sun, sun.target, farSun, farSun.target, hemi);

// solar position on 21 June, Israel summer time (UTC+3)
function sunDirection(hour, out) {
  const decl = 23.44 * RAD, lat = LAT0 * RAD;
  const H = (hour - 3 + LON0 / 15 - 1.7 / 60 - 12) * 15 * RAD;
  const el = Math.asin(Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(H));
  const az = Math.atan2(-Math.sin(H) * Math.cos(decl), Math.cos(lat) * Math.sin(decl) - Math.sin(lat) * Math.cos(decl) * Math.cos(H));
  return out.set(Math.cos(el) * Math.sin(az), Math.sin(el), -Math.cos(el) * Math.cos(az));
}

const sunDir = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3();
let night = 0;
const farAt = new THREE.Vector3(1e9, 0, 0), nearAt = farAt.clone();
let nearTime = 0;
const DAY = new THREE.Color(0x9fb6cf), DUSK = new THREE.Color(0xd9a986), NIGHT = new THREE.Color(0x111827);
const hour0 = clamp(num('t', 16), 0, 24);

function setTime(hour) {
  sunDirection(hour, sunDir);
  const el = Math.asin(sunDir.y) / RAD;
  night = 1 - smoothstep(el, -6, 4);
  T.uniforms.uDay.value = smoothstep(el, -2, 12);
  const warm = 1 - smoothstep(el, 4, 30);
  sun.intensity = 6 * smoothstep(el, -1, 12);
  sun.color.set(0xffeed6).lerp(new THREE.Color(0xff9a4a), warm);
  hemi.color.set(0xe6e8ee).lerp(new THREE.Color(0x7f9bd6), night); hemi.groundColor.set(0xa08c70).lerp(new THREE.Color(0x4a5670), night);
  hemi.intensity = 1.1 - 0.75 * night;
  scene.fog.color.copy(DAY).lerp(DUSK, warm).lerp(NIGHT, night);
  grade.uniforms.exposure.value = 1.5 + 0.6 * night;
  sky.material.uniforms.sunPosition.value.copy(sunDir);
  envSky.material.uniforms.sunPosition.value.copy(sunDir);
  right.crossVectors(THREE.Object3D.DEFAULT_UP, sunDir).normalize();
  up.crossVectors(sunDir, right);
  envDirty = true;
  farAt.set(1e9, 0, 0); nearAt.copy(farAt);
}
setTime(hour0);

function updateEnvironment(now) {
  if (!envDirty || now - envAt < 300) return;
  envDirty = false; envAt = now;
  const next = pmrem.fromScene(envScene, 0, 1, 20000);
  envTarget?.dispose();
  envTarget = next;
  scene.environment = next.texture;
  scene.environmentIntensity = .6;
}

const fwd = new THREE.Vector3(), center = new THREE.Vector3();
function updateShadow(ground) {
  const p = camera.position, floor = ground.heightAt(p.x, p.z);
  const half = Math.round(clamp(175 + (p.y - floor - 40) * 1.5, 175, 900) / 25) * 25;
  const cam = sun.shadow.camera, texel = 2 * half / SHADOW, resized = cam.right !== half, now = performance.now();
  if (resized) {
    Object.assign(cam, { left: -half, right: half, top: half, bottom: -half, near: 100, far: 4000 });
    cam.updateProjectionMatrix();
    sun.shadow.normalBias = texel * 1.5;
  }
  camera.getWorldDirection(fwd).setY(0).normalize();
  center.copy(p).addScaledVector(fwd, half * 0.5).setY(floor);
  // the city stands still: a new map only after moving, and twice a second for what is loaded or swapped
  if (resized || center.distanceTo(nearAt) > half * .04 || !lite && now - nearTime > 500) {
    nearAt.copy(center); nearTime = now;
    // snap to shadow texels so edges do not shimmer while moving
    const r = center.dot(right), u = center.dot(up);
    center.addScaledVector(right, Math.round(r / texel) * texel - r).addScaledVector(up, Math.round(u / texel) * texel - u);
    sun.target.position.copy(center);
    sun.position.copy(center).addScaledVector(sunDir, 2000);
    sun.shadow.needsUpdate = true;
  }
  center.copy(p).addScaledVector(fwd, FAR_HALF * 0.55).setY(floor);
  if (center.distanceTo(farAt) > 250) {
    farAt.copy(center);
    farSun.target.position.copy(center); farSun.position.copy(center).addScaledVector(sunDir, 4000);
    farSun.shadow.needsUpdate = true;
  }
}

let resolveReady, rejectReady;
const ready = new Promise((res, rej) => { resolveReady = res; rejectReady = rej; });
window.__app = { camera, renderer, scene, controls: null, city: null, ready };

async function init() {
  const gunzip = r => new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const get = async (f, read) => { const r = await fetch('data/' + f); if (!r.ok) throw new Error(`data/${f}: ${r.status}`); return read(r); };
  const materials = T.loadTextures(), rest = () => new Promise(r => setTimeout(r, phone ? 300 : 0));   // a pause between the big steps lets a phone clear what the last one left
  const [city, details, sites, own, st, land, cars] = await Promise.all([get('city.json', r => r.json()), get('details.json', r => r.json()), get('sites.json', r => r.json()), get('landmark.bin.gz', async r => readLandmark(await gunzip(r))).catch(e => console.warn('landmark', e)), get('streets.json', r => r.json()),
    get('land.bin.gz', async r => new Uint8Array(await gunzip(r))), get('cars.glb', async r => (await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(await r.arrayBuffer(), '')).scene)]);
  const facts = city.buildings.map(b => [b.f, b.h]);   // before the plans reshape them
  if (params.get('details') !== '0') { applyDetails(city, details); applySites(city, st, { ...st.land, data: land }, sites); }
  await rest(); const mark = own && params.get('details') !== '0' ? placeLandmark(city, st, { ...st.land, data: land }, own, terrain(city)) : null;
  await rest(); const col = collider(city, mark), ground = createGround(city, { ...st.land, data: land }, scene, mark, st);
  await rest(); const buildings = createBuildings(city, st.roof, scene);
  await rest(); const signs = createSigns(city, buildings.uniforms, scene);
  if (mark) drawLandmark(mark, scene, buildings.uniforms);
  await rest(); const streets = createStreets(city, st, ground, scene);
  await rest(); const props = createProps(city, st, streets, buildings.acs, col, ground, cars, scene);
  await rest(); const plants = createPlants(city, st, streets, ground, scene, renderer, col.blocked);
  createRoundabout(scene, ground);
  createFountains(scene, ground);
  let names;
  const named = createNames(city, ground, scene).then(n => { names = n; }, e => console.warn('street names', e));
  const controls = createControls(camera, renderer.domElement, { ground, collider: col });
  // what is on the graphics card needs no second copy here; a lost context starts over, from the view kept in the address
  const drop = function () { this.array = null; };
  scene.traverse(o => { if (o.geometry && !o.geometry.boundingSphere) o.geometry.computeBoundingSphere(); if (o.geometry) for (const a of [o.geometry.index, ...Object.values(o.geometry.attributes)]) (a?.data || a)?.onUpload(drop); });
  renderer.domElement.addEventListener('webglcontextrestored', () => location.reload());
  Object.assign(window.__app, { city, controls, ao, composer, sun, sky, grade, plants });

  const mode = params.get('mode') === 'walk' ? 'walk' : 'fly';
  controls.place({
    x: num('x', 0), z: num('z', params.has('x') ? 0 : 250), mode,
    y: num('y', mode === 'walk' ? undefined : 150),
    yaw: num('yaw', 0), pitch: num('pitch', mode === 'walk' ? 0 : -28),
  });
  const ui = createUI({ city, controls, ground, camera, hour: hour0, onTime: h => { hour = h; setTime(h); }, showCard: params.get('ui') !== '0' });

  createInfo({ city, facts, controls, ground, camera, scene });

  // the address keeps the view, so that a refresh comes back to the same spot
  let hour = hour0;
  const saveView = () => {
    const { x, y, z } = camera.position, view = { x: x.toFixed(2), z: z.toFixed(2), y: (y - ground.roadAt(x, z)).toFixed(2), yaw: ((controls.yaw / RAD % 360 + 360) % 360).toFixed(1), pitch: (controls.pitch / RAD).toFixed(1), mode: controls.mode, t: hour };
    for (const k in view) params.set(k, view[k]);
    if ('?' + params === location.search) return;
    history.replaceState(null, '', '?' + params);
    localStorage.setItem('view', '?' + params);
  };
  setInterval(saveView, 1000); addEventListener('pagehide', saveView);

  const timer = new THREE.Clock(), started = performance.now();
  let loading = true, frames = 0, since = started;
  renderer.setAnimationLoop(() => {
    const now = performance.now();
    controls.update(Math.min(timer.getDelta(), 0.05));
    const near = clamp(Math.round((camera.position.y - ground.heightAt(camera.position.x, camera.position.z)) / 50 * 10) / 10, 0.3, 5);
    if (near !== camera.near) { camera.near = near; camera.updateProjectionMatrix(); }
    camera.updateMatrixWorld();
    T.uniforms.uTime.value = now / 1000;
    grade.uniforms.t.value = now % 1000 / 1000;
    buildings.uniforms.uSun.value.copy(sunDir);
    buildings.uniforms.night.value = night;
    buildings.update(camera);
    props.update(camera);
    streets.update(camera);
    plants.update(camera);
    names?.update(camera, ui.streets, night);
    sky.position.copy(camera.position);
    updateEnvironment(now);
    updateShadow(ground);
    if (!lite || !loading) composer.render();   // slow frames would hold up the downloads
    ui.update();

    if (loading) {
      const done = T.progress();
      if (done >= 1 || now - started > 60000) { loading = false; ui.progress(''); Promise.all([materials, signs, named]).then(resolveReady); }
      else ui.progress(`טוען חומרים… ${Math.round(done * 100)}%`);
    }
    // adaptive resolution
    frames++;
    if (now - since > 2000) {
      const fps = frames * 1000 / (now - since);
      const next = fps < 40 ? Math.max(Math.min(1, maxRatio), ratio * 0.85) : fps > 57 ? Math.min(maxRatio, ratio * 1.08) : ratio;
      if (next !== ratio && !document.hidden && now - since < 4000) { ratio = next; resize(); }
      frames = 0; since = now;
    }
  });
}

init().catch(err => {
  console.error(err);
  const box = document.getElementById('loading');
  box.hidden = false;
  box.textContent = 'הטעינה נכשלה: ' + err.message;
  rejectReady(err);
});
