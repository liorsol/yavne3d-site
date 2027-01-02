import * as THREE from 'three';

const EYE = 1.7, RADIUS = 0.35, GRAVITY = 16, RAD = Math.PI / 180;

export function createControls(camera, dom, { ground, collider }) {
  const keys = new Set();
  let feet = 0, vy = 0, onFloor = true, climb = 0, tween = null, drag = null;
  const api = { mode: 'fly', yaw: 0, pitch: 0, touchForward: false, touchUp: 0, onMode: null, onClick: null };
  camera.rotation.order = 'YXZ';

  const blocked = (x, z, y) => collider.blocked(x, z, RADIUS, y + 0.3);
  const floorAt = (x, z, y) => {
    const g = ground.heightAt(x, z), roof = ground.deckAt(x, z) ?? collider.roofAt(x, z);
    return roof != null && roof <= y + 0.6 ? Math.max(g, roof) : g;
  };
  // nearest point outside buildings, spiralling out
  function freeSpot(x, z) {
    for (let r = 0; r < 120; r += 2) for (let a = 0; a < 6.28; a += r ? 2 / r : 7) {
      const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      if (!blocked(px, pz, ground.heightAt(px, pz))) return [px, pz];
    }
    return [x, z];
  }
  const apply = () => camera.rotation.set(api.pitch, -api.yaw, 0);

  api.setMode = mode => {
    if (mode === api.mode) return;
    api.mode = mode;
    if (mode === 'walk') {
      const p = camera.position, roof = collider.roofAt(p.x, p.z);
      // falling from above lands on the roof below; from inside a building, step out
      if (roof != null && p.y - EYE < roof - 0.5) [p.x, p.z] = freeSpot(p.x, p.z);
      feet = p.y - EYE; vy = 0;
    }
    api.onMode?.(mode);
  };

  // y = metres above ground (eye)
  api.place = ({ x, z, y, yaw = 0, pitch = 0, mode = 'fly' }) => {
    tween = null;
    api.mode = mode; api.onMode?.(mode);
    if (mode === 'walk' && y == null) [x, z] = freeSpot(x, z);
    camera.position.set(x, ground.roadAt(x, z) + (y ?? (mode === 'walk' ? EYE : 120)), z);
    feet = camera.position.y - EYE; vy = 0;
    api.yaw = yaw * RAD; api.pitch = pitch * RAD;
    apply();
  };

  api.flyTo = (x, z) => {
    let to, pitch = 0;
    if (api.mode === 'walk') {
      const [px, pz] = freeSpot(x, z + 12);
      to = new THREE.Vector3(px, ground.heightAt(px, pz) + EYE, pz);
    } else {
      to = new THREE.Vector3(x, ground.heightAt(x, z) + 80, z + 110);
      pitch = -35 * RAD;
    }
    const from = camera.position.clone(), d = from.distanceTo(to);
    const turn = Math.atan2(Math.sin(-api.yaw), Math.cos(-api.yaw)); // shortest way back to north
    tween = { t: 0, from, to, yaw: api.yaw, turn, pitch0: api.pitch, pitch, arc: Math.min(d / 4, 250), dur: Math.min(1 + d / 800, 4) };
  };

  const typing = e => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) ||
    (e.target.tagName === 'BUTTON' && (e.code === 'Space' || e.code === 'Enter'));
  addEventListener('keydown', e => {
    if (typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'KeyF' && !e.repeat) return api.setMode(api.mode === 'walk' ? 'fly' : 'walk');
    if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
    keys.add(e.code);
    tween = null;
  });
  addEventListener('keyup', e => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());

  const look = (dx, dy, s) => {
    api.yaw += dx * s;
    api.pitch = THREE.MathUtils.clamp(api.pitch - dy * s, -89 * RAD, 89 * RAD);
  };
  api.lock = () => {
    try { dom.requestPointerLock()?.catch?.(() => {}); } catch { /* drag still works */ }
  };
  dom.style.touchAction = 'none';
  dom.addEventListener('pointerdown', e => {
    document.activeElement?.blur();
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0, type: e.pointerType };
    dom.setPointerCapture?.(e.pointerId);
  });
  dom.addEventListener('pointerup', async e => {
    const d = drag;
    drag = null;
    if (!d || d.id !== e.pointerId || d.moved >= (d.type === 'mouse' ? 5 : 10)) return;
    // a click that picks something does not lock the pointer
    const locked = document.pointerLockElement === dom, picked = e.button === 0 && await api.onClick?.(locked ? null : e);
    if (!picked && d.type === 'mouse' && !locked) api.lock();
  });
  dom.addEventListener('pointercancel', () => { drag = null; });
  addEventListener('pointermove', e => {
    if (document.pointerLockElement === dom) return look(e.movementX, e.movementY, 0.0022);
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag.x = e.clientX; drag.y = e.clientY; drag.moved += Math.abs(dx) + Math.abs(dy);
    look(dx, dy, 0.004);
    tween = null;
  });
  dom.addEventListener('wheel', e => {
    e.preventDefault();
    if (api.mode !== 'fly') return;
    tween = null;
    climb -= e.deltaY * (e.deltaMode ? 33 : 1);
  }, { passive: false });

  const down = (...codes) => codes.some(c => keys.has(c)) ? 1 : 0;

  api.update = dt => {
    const p = camera.position;
    if (api.touchUp) tween = null;
    if (tween) {
      const w = tween;
      w.t = Math.min(1, w.t + dt / w.dur);
      const s = w.t * w.t * (3 - 2 * w.t);
      p.lerpVectors(w.from, w.to, s);
      p.y = Math.max(p.y + Math.sin(Math.PI * s) * w.arc, ground.heightAt(p.x, p.z) + EYE);
      api.yaw = w.yaw + w.turn * s;
      api.pitch = w.pitch0 + (w.pitch - w.pitch0) * s;
      if (w.t === 1) { tween = null; feet = p.y - EYE; vy = 0; }
      return apply();
    }
    const fwd = Math.min(1, down('KeyW', 'ArrowUp') + (api.touchForward ? 1 : 0)) - down('KeyS', 'ArrowDown');
    const side = down('KeyD', 'ArrowRight') - down('KeyA', 'ArrowLeft');
    const slow = down('ShiftLeft', 'ShiftRight');
    const speed = api.mode === 'walk' ? (slow ? 2.8 : 9) : (slow ? 30 : 120);
    const len = Math.hypot(fwd, side) || 1, sin = Math.sin(api.yaw), cos = Math.cos(api.yaw);
    const dx = (sin * fwd + cos * side) / len * speed * dt, dz = (-cos * fwd + sin * side) / len * speed * dt;

    if (api.mode === 'fly') {
      p.x += dx; p.z += dz;
      p.y += (down('Space', 'KeyE') - down('KeyC', 'KeyQ')) * speed * 0.6 * dt;
      const g = ground.heightAt(p.x, p.z);
      // a finger has no slow key: gentle near the street, faster high up
      p.y += api.touchUp * THREE.MathUtils.clamp((p.y - g) * 0.7, 4, speed * 0.6) * dt;
      // wheel forward = up; one notch (100) moves an eighth of the height, eased over a few frames
      const part = climb * (1 - Math.exp(-12 * dt));
      climb -= part;
      p.y += part / 100 * THREE.MathUtils.clamp((p.y - g) / 8, 1, 40);
      p.y = Math.max(p.y, g + EYE);
    } else {
      climb = 0;
      const steps = Math.ceil(Math.hypot(dx, dz) / 0.25);
      for (let i = 0; i < steps; i++) {
        const stuck = blocked(p.x, p.z, feet); // already inside: let the player walk out
        if (stuck || !blocked(p.x + dx / steps, p.z, feet)) p.x += dx / steps;
        if (stuck || !blocked(p.x, p.z + dz / steps, feet)) p.z += dz / steps;
      }
      if (onFloor && down('Space')) vy = 5.5;
      vy -= GRAVITY * dt;
      const floor = floorAt(p.x, p.z, feet);
      feet += vy * dt;
      // stick to the floor on slopes and small steps
      onFloor = feet <= floor || (onFloor && vy <= 0 && feet - floor < 0.4);
      if (onFloor) { feet = floor; vy = 0; }
      p.y = feet + EYE;
    }
    apply();
  };

  return api;
}
