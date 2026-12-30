// x = east, z = south, metres; Web-Mercator scaled by cos(lat0) so XYZ tiles stay square.
export const LAT0 = 31.878, LON0 = 34.736;
const R = 6378137, RAD = Math.PI / 180, K = Math.cos(LAT0 * RAD), HALF = Math.PI * R;
const merc = lat => R * Math.log(Math.tan(Math.PI / 4 + lat * RAD / 2));
const MX0 = R * LON0 * RAD, MY0 = merc(LAT0);

export const tileSize = zoom => 2 * HALF * K / 2 ** zoom;
export const CHUNK = tileSize(16);
export const toLocal = (lat, lon) => [(R * lon * RAD - MX0) * K, (MY0 - merc(lat)) * K];
export const toLatLon = (x, z) => [
  (2 * Math.atan(Math.exp((MY0 - z / K) / R)) - Math.PI / 2) / RAD,
  (x / K + MX0) / R / RAD,
];
export const tileOf = (x, z, zoom) => [
  Math.floor((x / K + MX0 + HALF) / (tileSize(zoom) / K)),
  Math.floor((HALF - MY0 + z / K) / (tileSize(zoom) / K)),
];
export const tileOrigin = (tx, ty, zoom) => [
  tx * tileSize(zoom) - (HALF + MX0) * K,
  ty * tileSize(zoom) - (HALF - MY0) * K,
];
export const chunkOf = (x, z) => tileOf(x, z, 16);
export const chunkOrigin = (cx, cy) => tileOrigin(cx, cy, 16);

// phones close a page that takes too much memory: smaller textures and shadows, no ambient occlusion. ?phone=1 to try it on a computer
export const phone = !!globalThis.matchMedia?.('(pointer: coarse)').matches || new URLSearchParams(globalThis.location?.search).get('phone') === '1';

// a list of numbers that grows in place, for vertices: a plain array takes twice the memory and leaves it behind while the city loads
export class Floats {
  a = new Float32Array(256); length = 0;
  push(...v) {
    const n = this.length + v.length;
    if (n > this.a.length) { const b = new Float32Array(Math.max(n, this.a.length * 2)); b.set(this.a); this.a = b; }
    for (let i = 0; i < v.length; i++) this.a[this.length + i] = v[i];
    this.length = n;
  }
  take(Kind = Float32Array) { const r = Kind.from(this.a.subarray(0, this.length)); this.a = new Float32Array(0); this.length = 0; return r; }
}
