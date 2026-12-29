// Click a building or a place: a panel with what is known about it (data/info.json, CONTRACT.md).
import * as THREE from 'three';
import { toLatLon } from './geo.js';
import { inRing, solids, pick, nearestStreet, streetName } from './pick.js';

const $ = id => document.getElementById(id);
const el = (tag, text, cls) => Object.assign(document.createElement(tag), { textContent: text ?? '', className: cls || '' });
const TYPE = { house: 'בית פרטי', apt: 'בניין מגורים', tower: 'מגדל מגורים', ind: 'תעשייה ומסחר', pub: 'מבנה ציבור', shed: 'מחסן' };
const SOURCE = { plan: 'לפי תוכנית היתר', photos: 'לפי תצלומים', model: 'מודל מלא' };

// facts = [floors, height] of each building as city.json has them
export function createInfo({ city, facts, controls, ground, camera, scene }) {
  const panel = $('info'), body = $('infoBody'), ray = new THREE.Vector3();
  const material = new THREE.LineBasicMaterial({ color: 0xff6a00, transparent: true, depthTest: false });
  let list, outline, loaded;

  // once; a missing file is an empty one, any other failure is null and is tried again
  const load = () => loaded ||= fetch('data/info.json').then(r => r.ok ? r.json() : r.status === 404 ? {} : null)
    .catch(e => { console.warn('info.json', e); return null; }).then(d => { if (!d) loaded = null; return d; });

  function mark(rings) {
    if (outline) { scene.remove(outline); outline.geometry.dispose(); outline = null; }
    if (!rings) return;
    const pos = rings.flatMap(([ring, y]) => ring.flatMap(([x, z], i) => { const [u, v] = ring[(i + 1) % ring.length]; const a = y ?? ground.heightAt(x, z) + .4, c = y ?? ground.heightAt(u, v) + .4; return [x, a, z, u, c, v, x, a + .15, z, u, c + .15, v]; }));   // twice: a line is one pixel
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    scene.add(outline = new THREE.LineSegments(g, material));
    outline.renderOrder = 10;
  }

  function close() {
    panel.hidden = true;
    mark(null);
    if (panel.contains(document.activeElement)) document.activeElement.blur();
  }

  function show({ name, address, type, hood, floors, source, updated, known, guessed, links }) {
    body.replaceChildren(el('h2', name));
    const line = (text, cls) => text && body.append(el('p', text, cls));
    line(address); line([type, hood].filter(Boolean).join(' · ')); line(floors); line(source, 'dim');
    line(updated && 'עודכן: ' + updated, 'dim');
    for (const [title, items] of [['מה ידוע', known], ['מה משוער', guessed]]) if (items?.length) {
      const d = el('details'), ul = el('ul');
      ul.append(...items.map(t => el('li', t)));
      d.append(el('summary', title), ul);
      body.append(d);
    }
    for (const { label, url } of links || []) if (/^https?:\/\//i.test(url)) {
      const a = el('a', label || url);
      Object.assign(a, { href: url, target: '_blank', rel: 'noopener' });
      body.append(a);
    }
    panel.setAttribute('aria-label', name);
    panel.hidden = false;
    panel.scrollTop = 0;
    $('card').hidden = true;
    panel.focus({ preventScroll: true });
  }

  function building(i, data) {
    const b = city.buildings[i], [f, h] = facts[i], item = data?.items?.[data.buildings?.[i]];
    const floors = `קומות: ${f} · גובה: ${Math.round(h * 10) / 10} מ'`;
    if (item) show({ ...item, name: item.name || TYPE[b.t], floors, source: SOURCE[item.source] });
    else {
      const ring = b.r[0], n = ring.length / 2;
      let x = 0, z = 0;
      for (let k = 0; k < n; k++) { x += ring[2 * k] / 10 / n; z += ring[2 * k + 1] / 10 / n; }
      // without the data we cannot tell which buildings are not to be located, so then no street and no link
      const street = data && nearestStreet(city.roads, x, z, 80), [lat, lon] = toLatLon(x, z);
      show({ name: TYPE[b.t] || 'בניין', address: street && 'ליד ' + streetName(street), floors,
        source: b.own ? SOURCE.model : b.d || !data ? '' : 'עוד לא פורט, נבנה אוטומטית מנתוני המפה',
        links: data && [{ label: 'Google Street View', url: `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lat.toFixed(6)},${lon.toFixed(6)}` }] });
    }
    mark(list.filter(s => s.i === i).slice(0, b.d && !b.own ? b.d.parts.length : 1).map(s => [s.ring, s.y1 + .1]));
  }

  // e = the click, or null for the centre of the screen -> true when something was picked
  controls.onClick = async e => {
    ray.set(e ? e.clientX / innerWidth * 2 - 1 : 0, e ? 1 - e.clientY / innerHeight * 2 : 0, .5).unproject(camera).sub(camera.position).normalize();
    const o = camera.position.toArray(), d = ray.toArray(), data = await load();
    const hit = pick(list ||= solids(city), ground.heightAt, o, d);
    if (hit?.building !== undefined) building(hit.building, data);
    else {
      const place = hit && data?.places?.find(p => data.items?.[p.slug] && inRing(...hit.ground, p.ring));
      if (!place) { close(); return false; }
      const item = data.items[place.slug];
      show({ ...item, source: SOURCE[item.source] });
      mark([[place.ring]]);
    }
    if (document.pointerLockElement) document.exitPointerLock();   // the panel is there to be used
    return true;
  };

  $('infoClose').onclick = close;
  addEventListener('keydown', e => { if (e.key === 'Escape' && !panel.hidden && e.target.tagName !== 'INPUT') close(); });
}
