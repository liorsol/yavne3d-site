import * as THREE from 'three';
import { placeNames } from './names.js';
import { hider, nearestStreet, solids, streetName } from './pick.js';

const $ = id => document.getElementById(id);
const el = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls || '', textContent: text || '' });

function searchIndex(city) {
  const items = city.poi.map(p => ({ n: p.n, k: p.k, x: p.x, z: p.z }));
  const roads = new Map();
  for (const r of city.roads) if (r.n && (roads.get(r.n)?.l.length ?? 0) < r.l.length) roads.set(r.n, r);
  for (const [n, r] of roads) {
    const i = (r.l.length >> 2) * 2;
    items.push({ n, k: 'רחוב', x: r.l[i] / 10, z: r.l[i + 1] / 10 });
  }
  return items;
}

export function createUI({ city, controls, ground, camera, hour, onTime, showCard }) {
  // search
  const items = searchIndex(city), input = $('search'), results = $('results');
  let hits = [];
  const go = it => { controls.flyTo(it.x, it.z); results.replaceChildren(); input.value = it.n; input.blur(); };
  input.addEventListener('input', () => {
    const q = input.value.trim().toLowerCase();
    hits = q ? items.filter(i => i.n.toLowerCase().includes(q) || i.k?.includes(q))
      .sort((a, b) => b.n.toLowerCase().startsWith(q) - a.n.toLowerCase().startsWith(q)).slice(0, 8) : [];
    results.replaceChildren(...hits.map(it => {
      const b = el('button', '', it.n);
      b.type = 'button';
      b.append(el('small', '', it.k));
      b.onclick = () => go(it);
      const li = el('li'); li.append(b); return li;
    }));
  });
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter' && hits[0]) go(hits[0]);
    if (e.key === 'Escape') { results.replaceChildren(); input.blur(); }
  });

  // mode, time, labels
  const modeBtn = $('mode');
  controls.onMode = m => {
    modeBtn.textContent = m === 'walk' ? '🚶 הליכה' : '🕊️ תעופה';
    $('up').hidden = $('down').hidden = m === 'walk';
    controls.touchUp = 0;
  };
  controls.onMode(controls.mode);
  modeBtn.onclick = () => controls.setMode(controls.mode === 'walk' ? 'fly' : 'walk');

  const time = $('time'), out = $('timeOut');
  const showTime = h => { out.textContent = `${String(h | 0).padStart(2, '0')}:${String(Math.round(h % 1 * 60)).padStart(2, '0')}`; };
  time.value = hour; showTime(hour);
  time.oninput = () => { showTime(+time.value); onTime(+time.value); };

  const layer = $('labels'), labelsBtn = $('labelsBtn');
  let labelsOn = true, shown = [];
  labelsBtn.onclick = () => {
    labelsOn = !labelsOn;
    layer.hidden = !labelsOn;
    labelsBtn.setAttribute('aria-pressed', labelsOn);
  };
  const pool = Array.from({ length: 25 }, () => layer.appendChild(el('div', 'label')));
  // from the air the names on the asphalt are small: the nearest place of each street in view also floats
  const streetLayer = $('streetLabels'), streetPool = Array.from({ length: 30 }, () => streetLayer.appendChild(el('div', 'label road')));
  const spots = placeNames(city.roads, n => n.length * .6).map(o => { const [x, z] = o.pts[o.pts.length >> 1]; return { x, z, n: o.n }; });
  let above = [];
  const hidden = hider(solids(city)), covered = o => hidden(camera.position.toArray(), [o.x, o.y, o.z]);

  const streetsBtn = $('streetsBtn');
  let streetsOn = localStorage.getItem('streets') !== '0', nextStreet = 0;
  streetsBtn.setAttribute('aria-pressed', streetsOn);
  streetsBtn.onclick = () => {
    streetsOn = !streetsOn;
    nextStreet = 0;
    streetsBtn.setAttribute('aria-pressed', streetsOn);
    localStorage.setItem('streets', streetsOn ? '1' : '0');
  };

  // start card: by itself only on the first visit, later from the help button
  const card = $('card'), help = $('help');
  const seen = () => { card.hidden = true; localStorage.setItem('help', '1'); };
  if (showCard && !localStorage.getItem('help')) card.hidden = false;
  const start = mode => {
    seen();
    controls.setMode(mode);
    if (!matchMedia('(pointer: coarse)').matches) controls.lock();
  };
  $('startFly').onclick = () => start('fly');
  $('startWalk').onclick = () => start('walk');
  $('cardClose').onclick = seen;
  help.onclick = () => { if (card.hidden) { document.exitPointerLock?.(); card.hidden = false; } else seen(); };
  addEventListener('keydown', e => { if (e.key === 'Escape' && !card.hidden) seen(); });

  const hold = (id, key, on, off) => {
    const b = $(id);
    b.onpointerdown = () => { controls[key] = on; };
    b.onpointerup = b.onpointercancel = b.onpointerleave = () => { controls[key] = off; };
  };
  hold('forward', 'touchForward', true, false);
  hold('up', 'touchUp', 1, 0);
  hold('down', 'touchUp', -1, 0);

  // minimap: roads prerendered once at 0.25 px/m
  const S = 0.25, pts = city.roads.flatMap(r => r.l);
  let minX = 0, maxX = 0, minZ = 0, maxZ = 0;
  for (let i = 0; i < pts.length; i += 2) {
    minX = Math.min(minX, pts[i] / 10); maxX = Math.max(maxX, pts[i] / 10);
    minZ = Math.min(minZ, pts[i + 1] / 10); maxZ = Math.max(maxZ, pts[i + 1] / 10);
  }
  const base = el('canvas');
  base.width = Math.min(4096, Math.ceil((maxX - minX) * S)) || 1;
  base.height = Math.min(4096, Math.ceil((maxZ - minZ) * S)) || 1;
  const bg = base.getContext('2d');
  bg.lineCap = 'round';
  for (const r of city.roads) {
    bg.strokeStyle = r.c === 'rail' ? '#8a8f98' : /trunk|primary/.test(r.c) ? '#f2c879' : '#e8e4da';
    bg.lineWidth = Math.max(1, r.w * S);
    bg.beginPath();
    for (let i = 0; i < r.l.length; i += 2) bg[i ? 'lineTo' : 'moveTo']((r.l[i] / 10 - minX) * S, (r.l[i + 1] / 10 - minZ) * S);
    bg.stroke();
  }
  const mm = $('minimap').getContext('2d'), needle = $('needle');

  const v = new THREE.Vector3();
  let nextNear = 0, nextMap = 0;
  return {
    get streets() { return streetsOn; },
    progress(text) {
      $('loading').hidden = !text;
      $('loading').textContent = text || '';
    },
    update() {
      const now = performance.now(), p = camera.position;
      if (now > nextNear) {
        nextNear = now + 300;
        shown = city.poi.map(q => ({ q, d: Math.hypot(q.x - p.x, q.z - p.z) }))
          .filter(o => o.d < (controls.mode === 'walk' ? 160 : 400)).sort((a, b) => a.d - b.d).slice(0, pool.length)
          .map(o => ({ ...o, x: o.q.x, z: o.q.z, y: ground.heightAt(o.q.x, o.q.z) + 14 })).filter(o => !covered(o));
        pool.forEach((d, i) => { d.textContent = shown[i]?.q.n || ''; });
      }
      if (now > nextStreet) {
        nextStreet = now + 300;
        if (streetsOn && controls.mode === 'fly') {
          const seen = new Set();
          above = spots.map(o => ({ ...o, d: Math.hypot(o.x - p.x, o.z - p.z) })).filter(o => o.d < 1000).sort((a, b) => a.d - b.d).filter(o => {
            if (seen.has(o.n)) return false;
            v.set(o.x, o.y = ground.heightAt(o.x, o.z) + 2, o.z).project(camera);
            return v.z < 1 && Math.abs(v.x) < .95 && Math.abs(v.y) < .95 && !covered(o) && seen.add(o.n);
          }).slice(0, streetPool.length);
          streetPool.forEach((d, i) => { d.textContent = above[i]?.n || ''; });
        }
        const n = streetsOn && controls.mode === 'walk' && nearestStreet(city.roads, p.x, p.z, 4);
        $('street').hidden = !n;
        if (n) $('street').textContent = streetName(n);
      }
      const placed = [];
      const place = (d, x, y, z, n) => { // nearest first; skip labels that would overlap one already placed
        let visible = !!n;
        if (visible) { v.set(x, y, z).project(camera); visible = v.z < 1 && Math.abs(v.x) < 1 && Math.abs(v.y) < 1; }
        if (visible) {
          const X = (v.x + 1) * innerWidth / 2, Y = (1 - v.y) * innerHeight / 2, w = n.length * 4 + 14;
          visible = !placed.some(q => Math.abs(q[0] - X) < q[2] + w && Math.abs(q[1] - Y) < 26);
          if (visible) { placed.push([X, Y, w]); d.style.transform = `translate(${X}px, ${Y}px) translate(-50%, -100%)`; }
        }
        d.style.display = visible ? '' : 'none';
      };
      if (labelsOn) pool.forEach((d, i) => { const o = shown[i]; place(d, o?.q.x, o?.y, o?.q.z, o?.q.n); });
      const flying = streetsOn && controls.mode === 'fly';
      streetLayer.hidden = !flying;
      if (flying) streetPool.forEach((d, i) => { const o = above[i]; place(d, o?.x, o?.y, o?.z, o?.n); });
      needle.style.transform = `rotate(${-controls.yaw}rad)`;
      if (now > nextMap) {
        nextMap = now + 100;
        const { width: w, height: h } = mm.canvas;
        mm.clearRect(0, 0, w, h);
        mm.drawImage(base, w / 2 - (p.x - minX) * S, h / 2 - (p.z - minZ) * S);
        mm.save();
        mm.translate(w / 2, h / 2); mm.rotate(controls.yaw);
        mm.fillStyle = '#ff6b4a'; mm.beginPath();
        mm.moveTo(0, -9); mm.lineTo(6, 7); mm.lineTo(0, 3); mm.lineTo(-6, 7); mm.fill();
        mm.restore();
      }
    },
  };
}
