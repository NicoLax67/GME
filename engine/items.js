// Gegenstände der Blockwelt als eigene Pixelbilder. Dasselbe Bild dient als Symbol in der Tasche
// und, Pixel für Pixel in die Tiefe gezogen, als Modell in der Hand.
export const SIZE = 20;

// Farben als [Schatten, Mitte, Licht]
const C = {
  holz: ['#4a2f1c', '#7a5130', '#a87848'], griff: ['#2f5a56', '#3f8a80', '#6cc0b0'], dunkel: ['#26222f', '#3d3849', '#5c566c'],
  eiche: ['#6e4a2a', '#a3743f', '#cfa062'], schiefer: ['#4b4f60', '#737a90', '#a4adc2'], kupfer: ['#98492a', '#d67a4c', '#ffb48a'], stern: ['#2f6cb8', '#5fb2f4', '#d2f1ff'], kern: ['#157052', '#2fc695', '#b8ffe4'],
  glut: ['#b8380f', '#ff7a26', '#ffd884'], beere: ['#8c1230', '#d92a4a', '#ff8d9c'], blatt: ['#2c5a2e', '#4a8c46', '#82c070'], ton: ['#7c4026', '#b06a42', '#d89a6e'], wasser: ['#2d7fb8', '#4fb8ea', '#c0ecff'],
  faden: ['#4c2f7a', '#8a5bd0', '#c9a4ff'], suppe: ['#1f8a7c', '#46cdb8', '#b8fff0'], teig: ['#a8702e', '#dca452', '#f8d68c'], creme: ['#c8bfae', '#efe7d8', '#ffffff'], glas: ['#8f86c8', '#c3bcf0', '#ffffff'], trank: ['#7a3fc0', '#a86cf0', '#e2c8ff'],
};
const line = (c, w, ...p) => ({ c, in: (x, y) => { for (let i = 0; i + 3 < p.length; i += 2) { const dx = p[i + 2] - p[i], dy = p[i + 3] - p[i + 1], t = Math.max(0, Math.min(1, ((x - p[i]) * dx + (y - p[i + 1]) * dy) / (dx * dx + dy * dy))); if (Math.hypot(x - p[i] - dx * t, y - p[i + 1] - dy * t) <= w / 2) return true; } return false; } });
const disc = (c, a, b, rx, ry = rx) => ({ c, in: (x, y) => ((x - a) / rx) ** 2 + ((y - b) / ry) ** 2 <= 1 });
const poly = (c, ...p) => ({ c, in: (x, y) => { let odd = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if (p[i + 1] > y !== p[j + 1] > y && x < ((p[j] - p[i]) * (y - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) odd = !odd; return odd; } });

// Brecher: gebogener Dorn auf der einen, Hammerblock auf der anderen Seite
const brecher = (m) => [line(C.holz, 2.1, 3, 18, 13, 7), line(C.griff, 2.3, 3.6, 17.2, 6.4, 14.2), poly(m, 11.4, 8, 14.6, 4.6, 11, 2, 6.5, 0.8, 2, 2.6, 6.8, 4), poly(m, 12.4, 8, 15.4, 4.8, 19.4, 8.6, 16, 12.2), line(C.dunkel, 1.5, 11.8, 7.6, 14.6, 4.8)];
const klinge = (m) => [poly(m, 19, 0.8, 19.2, 4.4, 9.6, 14.4, 5.8, 10.8, 15.4, 1.2), line([m[1], m[2], m[2]], 1, 16.8, 3.4, 8.8, 11.6), line(C.dunkel, 2, 3.6, 9.6, 10.4, 16.2), line(C.griff, 2, 5.8, 14.2, 3, 17), disc(m, 2.6, 17.4, 1.7)];
const ruestung = (m) => [poly(m, 2, 4, 6, 2, 8, 4.4, 12, 4.4, 14, 2, 18, 4, 19, 9, 15.4, 10.4, 15, 18.4, 5, 18.4, 4.6, 10.4, 1, 9), poly(C.dunkel, 7.6, 2.8, 12.4, 2.8, 11.4, 5.4, 8.6, 5.4), line([m[2], m[2], m[2]], 1, 10, 7, 10, 17), line(C.dunkel, 1.2, 5, 14.6, 15, 14.6)];
const brocken = (m) => [poly(m, 2, 14, 4, 8, 8.4, 6.8, 10.6, 12, 8.4, 17.6, 3.8, 17.6), poly(m, 9, 9, 11, 3, 15, 2.4, 17.4, 7, 15, 11.4, 11, 11.6), poly(m, 11, 14, 14.4, 11.8, 18, 13.6, 17.6, 17.6, 12.4, 18)];
const krug = (inhalt) => [line(C.ton, 1.8, 14, 6.6, 17.4, 8, 17, 11.8, 14.4, 13), poly(C.ton, 5, 5, 14, 5, 13, 7.4, 16, 11, 15, 16.6, 12.4, 19, 6.6, 19, 4, 16.6, 3, 11, 6, 7.4), line(C.kupfer, 1.1, 4, 12, 15, 12), disc(inhalt, 9.5, 4.6, 5, 1.7)];
const beeren = (m, blatt) => [disc(m, 6, 13.4, 4.2), disc(m, 13.8, 14, 4), disc(m, 10, 7.8, 4), line(blatt, 1.3, 10, 4.6, 12.4, 1.6), poly(blatt, 12, 3.4, 15.4, 0.8, 18, 2.6, 15, 4.8)];

const DRAW = {
  100: () => brocken(C.glut), 101: () => brocken(C.kupfer), 106: () => brocken(C.kern),
  102: () => [poly(C.stern, 10, 0.6, 12.6, 7.2, 19.2, 10, 12.6, 12.8, 10, 19.4, 7.4, 12.8, 0.8, 10, 7.4, 7.2), poly([C.stern[2], C.stern[2], '#ffffff'], 10, 5.6, 11.6, 10, 10, 14.4, 8.4, 10)],
  103: () => beeren(C.beere, C.blatt), 104: () => beeren(['#a03010', '#ff5a2a', '#ffd070'], C.dunkel),
  105: () => [poly(C.creme, 0.8, 9, 4, 3.4, 10, 1, 16, 3.4, 19.2, 9, 14.6, 7, 10, 8.4, 5.4, 7), poly(C.griff, 6.4, 2.6, 10, 1, 13.6, 2.6, 12.4, 7.6, 10, 8.4, 7.6, 7.6), line(C.holz, 1, 1.6, 8.6, 10, 18.6, 18.4, 8.6), line(C.holz, 1.2, 6.8, 14.6, 13.2, 14.6)],
  107: () => [disc(C.holz, 10, 3, 5.4, 1.9), disc(C.holz, 10, 17, 5.4, 1.9), poly(C.faden, 6, 4, 14, 4, 15.4, 10, 14, 16, 6, 16, 4.6, 10), line([C.faden[0], C.faden[0], C.faden[0]], 0.9, 5.4, 7.4, 14.6, 6), line([C.faden[0], C.faden[0], C.faden[0]], 0.9, 5, 11.4, 15, 10), line([C.faden[0], C.faden[0], C.faden[0]], 0.9, 5.6, 15, 14.4, 13.8), line(C.faden, 1, 14, 14, 18.4, 18)],
  109: () => [poly(C.holz, 1, 9, 19, 9, 16.4, 16, 13, 18.6, 7, 18.6, 3.6, 16), disc(C.eiche, 10, 9, 9, 2.8), disc(C.suppe, 10, 8.8, 7.4, 1.9), disc(C.creme, 7, 7.4, 2.2, 1.5), disc(C.beere, 12.6, 8, 1.6, 1.2)],
  110: () => [poly(C.teig, 1, 9.6, 19, 9.6, 17.2, 18, 2.8, 18), disc(C.teig, 10, 9, 9.2, 4), disc(C.beere, 10, 8.4, 7.2, 2.8), line(C.teig, 1.1, 4, 8, 16, 9.6), line(C.teig, 1.1, 7, 11, 13, 5.4), disc(C.blatt, 10, 4.8, 1.5, 1.2)],
  111: () => [poly(C.glas, 7.6, 4, 12.4, 4, 12.4, 8, 17.4, 15, 15.6, 19, 4.4, 19, 2.6, 15, 7.6, 8), poly(C.trank, 6.6, 11.4, 13.4, 11.4, 16, 15.2, 14.8, 17.8, 5.2, 17.8, 4, 15.2), poly(C.eiche, 7.4, 0.8, 12.6, 0.8, 12, 4, 8, 4), disc(C.creme, 8, 14.6, 1.1), disc(C.creme, 11.6, 13, 0.8)],
  112: () => [line(C.holz, 2.4, 10, 19, 10, 11.6, 4.6, 3.2), line(C.holz, 2.4, 10, 11.6, 15.4, 3.2), line(C.griff, 2.6, 10, 18.6, 10, 14.6), line(C.faden, 1.1, 4.4, 3, 10, 7.4, 15.6, 3), disc(C.dunkel, 10, 7.4, 2.2, 1.5)],
  113: () => [disc(C.glut, 10, 10, 7.6), line(C.dunkel, 1.5, 3.4, 7, 8, 9.4, 10, 15, 13, 17), line(C.dunkel, 1.5, 8, 9.4, 13.4, 6.4, 13, 3.2), line(C.dunkel, 1.5, 13.4, 6.4, 17.4, 10)],
  114: () => krug(C.dunkel), 115: () => krug(C.wasser),
  116: () => ruestung(C.kupfer), 117: () => ruestung(C.stern), 118: () => ruestung(C.kern),
  119: () => klinge(C.kupfer), 120: () => klinge(C.stern), 121: () => klinge(C.kern),
  122: () => [poly(C.kern, 10, 1, 16.6, 4.6, 18, 11, 10, 19.2, 2, 11, 3.4, 4.6), poly(C.dunkel, 10, 4.4, 14, 6.8, 14.8, 10.8, 10, 15.4, 5.2, 10.8, 6, 6.8), disc([C.kern[1], C.kern[2], '#ffffff'], 10, 9.6, 2)],
  123: () => [poly(C.kern, 9.4, 16, 8.4, 8, 4.6, 2.2, 0.6, 1.4, 1, 8, 3.6, 9, 3.4, 12, 6.2, 12.6, 6.4, 15.4), poly(C.kern, 10.6, 16, 11.6, 8, 15.4, 2.2, 19.4, 1.4, 19, 8, 16.4, 9, 16.6, 12, 13.8, 12.6, 13.6, 15.4), line(C.dunkel, 1.1, 2, 3, 8.8, 14), line(C.dunkel, 1.1, 18, 3, 11.2, 14), disc(C.dunkel, 10, 14.6, 1.8, 3)],
  201: () => brecher(C.eiche), 202: () => brecher(C.schiefer), 203: () => brecher(C.kupfer), 204: () => brecher(C.stern), 205: () => brecher(C.kern),
};
export const ITEMS = Object.keys(DRAW).map(Number);

const cache = new Map();
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
// Bild als Feld von SIZE * SIZE Einträgen, oben links beginnend: null oder [r, g, b]
export function itemPixels(id) {
  if (cache.has(id)) return cache.get(id);
  if (!DRAW[id]) return null;
  const parts = DRAW[id](), owner = Array(SIZE * SIZE).fill(-1), at = (x, y) => (x < 0 || y < 0 || x >= SIZE || y >= SIZE ? -1 : owner[y * SIZE + x]);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) parts.forEach((p, k) => { if (p.in(x + 0.5, y + 0.5)) owner[y * SIZE + x] = k; });
  const out = owner.map((k, i) => {
    if (k < 0) return null;
    const x = i % SIZE, y = (i / SIZE) | 0, light = at(x, y - 1) !== k || at(x - 1, y) !== k, dark = at(x, y + 1) !== k || at(x + 1, y) !== k; // Licht von oben links
    const grain = 1 + ((((x * 73) ^ (y * 151)) % 7) - 3) * 0.018;
    return rgb(parts[k].c[dark ? 0 : light ? 2 : 1]).map((v) => Math.min(255, Math.round(v * grain)));
  });
  cache.set(id, out);
  return out;
}

// Modell der Kantenlänge 1: jedes Pixel wird ein Quader, innere Wände entfallen.
export function itemModel(id) {
  const px = itemPixels(id);
  if (!px) return null;
  const p = { positions: [], normals: [], uvs: [], indices: [], color: [1, 1, 1], metallic: 0.1, roughness: 0.45, emissive: [0, 0, 0] }, s = 1 / SIZE, d = 0.75 * s;
  const has = (x, y) => x >= 0 && y >= 0 && x < SIZE && y < SIZE && px[y * SIZE + x];
  const quad = (n, corners, u, v) => { const o = p.positions.length / 3; for (const c of corners) { p.positions.push(...c); p.normals.push(...n); p.uvs.push(u, v); } p.indices.push(o, o + 1, o + 2, o, o + 2, o + 3); };
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      if (!has(x, y)) continue;
      const l = x * s - 0.5, r = l + s, t = 0.5 - y * s, b = t - s, u = (x + 0.5) * s, v = (y + 0.5) * s;
      quad([0, 0, 1], [[l, b, d], [r, b, d], [r, t, d], [l, t, d]], u, v);
      quad([0, 0, -1], [[r, b, -d], [l, b, -d], [l, t, -d], [r, t, -d]], u, v);
      if (!has(x + 1, y)) quad([1, 0, 0], [[r, b, d], [r, b, -d], [r, t, -d], [r, t, d]], u, v);
      if (!has(x - 1, y)) quad([-1, 0, 0], [[l, b, -d], [l, b, d], [l, t, d], [l, t, -d]], u, v);
      if (!has(x, y - 1)) quad([0, 1, 0], [[l, t, d], [r, t, d], [r, t, -d], [l, t, -d]], u, v);
      if (!has(x, y + 1)) quad([0, -1, 0], [[l, b, -d], [r, b, -d], [r, b, d], [l, b, d]], u, v);
    }
  }
  const K = 8, S = SIZE * K, data = new Uint8ClampedArray(S * S * 4).fill(255); // vergrößert, damit Filter die Pixel nicht verwischt
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const c = px[((j / K) | 0) * SIZE + ((i / K) | 0)]; if (c) data.set(c, (j * S + i) * 4); }
  return { part: p, data, size: S };
}
