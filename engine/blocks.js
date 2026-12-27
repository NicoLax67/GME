// Blöcke der Blockwelt und ihre Texturen. Alle Bilder entstehen aus Code und sind kachelbar.
import { clamp, lerp } from './math.js';

const hash = (x, y, s) => {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const mod = (a, n) => ((a % n) + n) % n;
const step = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// Rauschen, das sich nach fx * fy Zellen wiederholt.
function tile(u, v, fx, fy, s) {
  const x = u * fx, y = v * fy, i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j;
  const p = a * a * (3 - 2 * a), q = b * b * (3 - 2 * b), h = (m, n) => hash(mod(m, fx), mod(n, fy), s);
  return lerp(lerp(h(i, j), h(i + 1, j), p), lerp(h(i, j + 1), h(i + 1, j + 1), p), q);
}
const cloud = (u, v, f, s) => tile(u, v, f, f, s) * 0.5 + tile(u, v, f * 2, f * 2, s + 1) * 0.3 + tile(u, v, f * 4, f * 4, s + 2) * 0.2;
// Zellmuster: Abstand zum nächsten Punkt, Abstand zur Zellgrenze, Zufallszahl der Zelle.
function cells(u, v, f, s) {
  const x = u * f, y = v * f, i = Math.floor(x), j = Math.floor(y);
  let d1 = 9, d2 = 9, id = 0;
  for (let n = -1; n < 2; n++) {
    for (let m = -1; m < 2; m++) {
      const a = mod(i + m, f), b = mod(j + n, f), d = Math.hypot(i + m + hash(a, b, s) - x, j + n + hash(a, b, s + 7) - y);
      if (d < d1) { d2 = d1; d1 = d; id = hash(a, b, s + 13); } else if (d < d2) d2 = d;
    }
  }
  return [d1, d2 - d1, id];
}
const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const tone = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const out = (c, h = 0.5, rough = 0.92, glow = 0, a = 1) => ({ c, h, rough, glow, a });

const stone = (u, v, base = [0.42, 0.4, 0.52], s = 1) => {
  const layer = tile(u, v, 2, 9, s) * 0.5 + tile(u, v, 5, 22, s + 3) * 0.3, [, edge, id] = cells(u, v, 4, s + 5), crack = step(0.0, 0.07, edge), g = cloud(u, v, 9, s + 9);
  return out(tone(mix(base, [base[0] * 1.2, base[1] * 1.17, base[2] * 1.1], id * 0.6), (0.62 + 0.42 * layer + 0.28 * g) * lerp(0.72, 1, crack)), layer * 0.35 + g * 0.35 + crack * 0.3, 0.88);
};
const soil = (u, v) => {
  const g = cloud(u, v, 7, 21), [d, , id] = cells(u, v, 7, 24), pebble = id > 0.72 ? step(0.34, 0.24, d) : 0;
  return out(mix(tone([0.36, 0.22, 0.27], 0.66 + 0.62 * g), tone([0.62, 0.48, 0.46], 0.8 + 0.3 * g), pebble), g * 0.6 + pebble * 0.4, 0.97);
};
const moss = (u, v, a = [0.08, 0.4, 0.38], b = [0.36, 0.68, 0.5], s = 31) => {
  const g = cloud(u, v, 8, s), [d, , id] = cells(u, v, 11, s + 4), blade = step(0.75, 0.1, d);
  return out(tone(mix(a, b, clamp(g * 0.9 + id * 0.35 - 0.2, 0, 1)), 0.62 + 0.42 * blade + 0.22 * g), g * 0.5 + blade * 0.5, 0.95);
};
const bricks = (u, v, nx, ny, gap, color, s) => {
  const row = Math.floor(v * ny), x = u * nx + (row % 2) * 0.5, i = mod(Math.floor(x), nx), fx = x - Math.floor(x), fy = v * ny - row;
  const e = Math.min(Math.min(fx, 1 - fx) / nx, Math.min(fy, 1 - fy) / ny), k = step(gap, gap + 0.02, e), g = cloud(u, v, 8, s), id = hash(i, row, s);
  return out(mix([0.36, 0.33, 0.3], tone(color(id), 0.72 + 0.5 * g), k), k * 0.75 + g * 0.25, 0.9);
};
const planks = (u, v) => {
  const n = 4, i = Math.floor(v * n), f = v * n - i, shift = hash(i, 3, 41), end = Math.abs(mod(u + shift, 1) - 0.5), grain = tile(u + shift, v, 3, 36, 43) * 0.6 + tile(u, v, 7, 70, 44) * 0.4;
  const k = Math.min(step(0, 0.07, Math.min(f, 1 - f)), step(0, 0.012, end));
  return out(tone(mix([0.62, 0.42, 0.24], [0.76, 0.56, 0.34], hash(i, 5, 42)), (0.68 + 0.44 * grain) * lerp(0.4, 1, k)), k * 0.7 + grain * 0.3, 0.75);
};
const leaves = (colors, s, holes = 0.34) => (u, v) => {
  let best = null;
  for (let l = 0; l < 3; l++) { // drei Lagen kleiner Blätter
    const [d, , id] = cells(u + l * 0.37, v + l * 0.61, 12, s + l * 20);
    if (d < (l === 2 ? 0.62 : 0.5 - holes * 0.2)) { best = out(tone(mix(colors[0], colors[1], id), (1 - l * 0.13) * (0.86 + 0.24 * (1 - d * 1.6))), 1 - l * 0.3 - d * 0.5, 0.75); break; }
  }
  return best ?? out(tone(colors[0], 0.5), 0, 0.9, 0, 0);
};
const ore = (color, s, glow) => (u, v) => {
  const base = stone(u, v), [d, edge, id] = cells(u, v, 5, s), k = id > 0.5 ? step(0.42, 0.3, d) * step(0.02, 0.09, edge) : 0;
  if (!k) return base;
  const facet = 0.75 + 0.7 * tile(u, v, 17, 17, s + 2);
  return { ...out(mix(base.c, tone(color, facet), k), lerp(base.h, 1, k), lerp(base.rough, 0.25, k), glow * k * facet) };
};
const disc = (u, v, x, y, r) => Math.hypot(u - x, v - y) / r;
const nothing = (c = [0.3, 0.45, 0.18]) => out(c, 0, 0.9, 0, 0);
const blades = (count, s, low, high, tall = 0.95) => (u, v) => {
  for (let k = 0; k < count; k++) {
    const x = 0.08 + 0.84 * hash(k, 1, s), lean = (hash(k, 2, s) - 0.5) * 0.7, h = tall * (0.5 + 0.5 * hash(k, 3, s)), t = v / h;
    if (t < 1 && Math.abs(u - x - lean * t * t * 0.5) < 0.034 * (1 - t * t)) return out(tone(mix(low, high, t), 0.75 + 0.5 * hash(k, 4, s)), 0.5, 0.85);
  }
  return nothing();
};
const flower = (petal, heart, s) => (u, v) => {
  for (const [x, y, r] of [[0.5, 0.8, 0.15], [0.27, 0.6, 0.12], [0.74, 0.52, 0.11]]) {
    const a = Math.atan2(v - y, u - x), d = disc(u, v, x, y, r * (0.72 + 0.28 * Math.abs(Math.cos(a * 2.5 + x * 9))));
    if (disc(u, v, x, y, r) < 0.3) return out(heart, 1, 0.7);
    if (d < 1) return out(tone(petal, 0.7 + 0.45 * d), 0.6, 0.7);
    if (v < y && Math.abs(u - lerp(0.5, x, v / y)) < 0.014) return out([0.27, 0.45, 0.16], 0.4);
  }
  return blades(9, s, [0.18, 0.32, 0.1], [0.4, 0.58, 0.22], 0.42)(u, v);
};

const MOSS_SIDE = (top) => (u, v) => {
  const edge = 0.74 + 0.16 * (tile(u, 0, 9, 1, 51) - 0.5) + 0.1 * (tile(u, 0, 23, 1, 52) - 0.5);
  if (v > edge) { const m = top(u, v); return { ...m, c: tone(m.c, 0.86 + 0.14 * step(edge, edge + 0.1, v)), h: 0.65 + m.h * 0.35 }; }
  const s = soil(u, v);
  return { ...s, c: tone(s.c, 0.6 + 0.4 * step(0, 0.12, edge - v)), h: s.h * 0.6 };
};
const bark = (u, v) => {
  const w = tile(u, v, 3, 4, 61) * 0.05, r = tile(u + w, v, 16, 2, 62), f = tile(u + w, v, 38, 7, 63), k = step(0.3, 0.6, r);
  return out(tone([0.5, 0.42, 0.44], (0.7 + 0.34 * k) * (0.8 + 0.34 * f)), k * 0.8 + f * 0.2, 0.95);
};
const rings = (u, v) => {
  const d = Math.max(Math.abs(u - 0.5), Math.abs(v - 0.5)) * 0.5 + Math.hypot(u - 0.5, v - 0.5) * 0.5 + tile(u, v, 5, 5, 66) * 0.03;
  if (d > 0.44) return bark(u, v);
  return out(tone([0.72, 0.53, 0.33], 0.72 + 0.3 * (0.5 + 0.5 * Math.sin(d * 95)) + 0.12 * tile(u, v, 30, 30, 67)), 0.5, 0.8);
};
const snow = (u, v) => { const g = cloud(u, v, 5, 71); return out(tone([0.86, 0.91, 0.98], 0.9 + 0.13 * g), g, 0.7); };
const sand = (u, v) => { const g = tile(u, v + 0.05 * tile(u, v, 3, 3, 74), 3, 14, 75), f = tile(u, v, 50, 50, 76); return out(tone([0.86, 0.72, 0.48], 0.78 + 0.16 * g + 0.14 * f), g * 0.7 + f * 0.3, 0.96); };
const crystal = (color, glow, s) => (u, v) => {
  const [d, edge, id] = cells(u, v, 4, s), k = step(0.0, 0.08, edge);
  return out(tone(mix(color, [1, 1, 1], id * 0.35 + (1 - k) * 0.4), 0.65 + 0.5 * id + 0.15 * d), id * 0.6 + k * 0.4, 0.18, glow * (0.55 + 0.45 * id));
};

const cloth = (color, s) => (u, v) => { const g = cloud(u, v, 9, s), [d] = cells(u, v, 9, s + 1); return out(tone(color, 0.74 + 0.24 * (1 - d) + 0.12 * g), 1 - d, 1); };
const pane = (color) => (u, v) => { const e = Math.min(u, v, 1 - u, 1 - v), k = Math.abs(u - v - 0.2) < 0.05 || Math.abs(u + v - 0.9) < 0.05; return e < 0.07 ? out(tone(color, 0.75), 1, 0.25) : k ? out(mix(color, [1, 1, 1], 0.4), 0.5, 0.1) : nothing(color); };
const plate = (color, s, metal = 0.25) => (u, v) => { const e = Math.min(u, v, 1 - u, 1 - v), k = step(0.03, 0.07, e), n = Math.hypot(Math.abs(u - 0.5) - 0.36, Math.abs(v - 0.5) - 0.36) < 0.045; return out(tone(color, (0.8 + 0.2 * tile(u, v, 3, 40, s) + (n ? 0.25 : 0)) * lerp(0.55, 1, k)), n ? 1 : k * 0.7, metal); };

const LAYERS = {
  moos: moss, moosseite: MOSS_SIDE(moss), krume: soil, schiefer: stone, sand,
  schnee: snow, schneeseite: MOSS_SIDE(snow), rinde: bark, ringe: rings, bretter: planks,
  laub: leaves([[0.86, 0.5, 0.14], [0.98, 0.74, 0.3]], 80), nadeln: leaves([[0.12, 0.3, 0.46], [0.27, 0.52, 0.64]], 90), herbst: leaves([[0.66, 0.12, 0.2], [0.88, 0.3, 0.3]], 100), blueten: leaves([[0.38, 0.3, 0.78], [0.62, 0.55, 0.95]], 110),
  mauer: (u, v) => bricks(u, v, 2, 4, 0.012, (id) => mix([0.4, 0.42, 0.47], [0.55, 0.55, 0.57], id), 120),
  ziegel: (u, v) => bricks(u, v, 3, 6, 0.01, (id) => mix([0.6, 0.25, 0.17], [0.76, 0.38, 0.25], id), 125),
  glas: (u, v) => { const e = Math.min(u, v, 1 - u, 1 - v), k = Math.abs(u - v - 0.2) < 0.035 || Math.abs(u - v - 0.3) < 0.012; return e < 0.055 ? out([0.75, 0.85, 0.88], 1, 0.25) : k ? out([0.9, 0.97, 1], 0.5, 0.1) : nothing([0.8, 0.9, 0.95]); },
  leuchtstein: crystal([1, 0.78, 0.38], 1, 130), sternkristall: crystal([0.4, 0.75, 1], 0.9, 135), windstein: (u, v) => { const r = Math.hypot(u - 0.5, v - 0.5), a = Math.atan2(v - 0.5, u - 0.5), k = step(0.25, 0.7, Math.sin(a * 3 + r * 22)) * step(0.48, 0.38, r), b = stone(u, v, [0.6, 0.66, 0.68], 140); return { ...out(mix(b.c, [0.45, 1, 0.85], k), b.h * (1 - k), 0.6, k * 0.85) }; },
  glutader: ore([1, 0.42, 0.12], 150, 0.55), kupferader: ore([0.93, 0.53, 0.32], 155, 0), sternader: ore([0.45, 0.78, 1], 160, 0.8),
  marmor: (u, v) => { const g = cloud(u, v, 3, 170), k = Math.abs(tile(u + g * 0.12, v, 3, 4, 171) - 0.5); return out(tone(mix([0.6, 0.63, 0.7], [0.93, 0.92, 0.9], step(0, 0.09, k)), 0.9 + 0.14 * g), 0.5 + g * 0.1, 0.3); },
  kies: (u, v) => { const [d, edge, id] = cells(u, v, 7, 175); return out(tone(mix([0.42, 0.4, 0.39], [0.66, 0.62, 0.57], id), 0.5 + 0.6 * step(0, 0.16, edge)), step(0, 0.3, edge) * (1 - d * 0.4), 0.9); },
  sandstein: (u, v) => { const g = tile(u, v, 2, 8, 180), f = cloud(u, v, 9, 181); return out(tone(mix([0.74, 0.55, 0.36], [0.9, 0.74, 0.52], g), 0.78 + 0.3 * f), g * 0.5 + f * 0.5, 0.93); },
  urgestein: (u, v) => { const s = stone(u, v, [0.16, 0.15, 0.2], 185), g = tile(u, v, 6, 6, 186); return { ...s, glow: g > 0.86 ? 0.2 : 0, c: g > 0.86 ? [0.5, 0.25, 0.7] : s.c }; },
  eis: (u, v) => { const [, edge, id] = cells(u, v, 3, 190); return out(mix([0.88, 0.96, 1], tone([0.55, 0.76, 0.9], 0.9 + id * 0.2), step(0, 0.05, edge)), 0.5 + id * 0.1, 0.12); },
  wolle: (u, v) => { const g = cloud(u, v, 9, 195), [d] = cells(u, v, 9, 196); return out(tone([0.94, 0.91, 0.86], 0.78 + 0.2 * (1 - d) + 0.1 * g), 1 - d, 1); },
  dorn: (u, v) => { const r = Math.abs(mod(u * 5, 1) - 0.5) * 2, p = hash(Math.floor(u * 5), Math.floor(v * 7), 200) > 0.35 && disc(mod(u * 5, 1), mod(v * 7, 1), 0.5, 0.5, 0.2) < 1; return p ? out([0.95, 0.9, 0.7], 1, 0.7) : out(tone([0.25, 0.5, 0.33], 0.6 + 0.5 * (1 - r)), 1 - r, 0.8); },
  fackelfuss: (u, v) => { const s = stone(u, v, [0.62, 0.6, 0.66], 210), e = Math.min(u, v, 1 - u, 1 - v), k = Math.abs(e - 0.18) < 0.035; return k ? out([0.45, 0.8, 1], 0.2, 0.3, 1) : s; },
  gras: blades(26, 220, [0.05, 0.3, 0.3], [0.5, 0.82, 0.58]), halme: blades(15, 222, [0.55, 0.42, 0.2], [0.88, 0.75, 0.42], 0.7),
  sonnenblume: flower([1, 0.73, 0.14], [0.5, 0.26, 0.08], 225), glocke: flower([0.55, 0.36, 0.95], [1, 0.88, 0.5], 227),
  beeren: (u, v) => {
    for (let k = 0; k < 9; k++) if (disc(u, v, 0.2 + 0.6 * hash(k, 1, 230), 0.16 + 0.5 * hash(k, 2, 230), 0.055) < 1) return out(tone([0.86, 0.1, 0.22], 1.1 - disc(u, v, 0.2 + 0.6 * hash(k, 1, 230) - 0.02, 0.18 + 0.5 * hash(k, 2, 230), 0.09) * 0.4), 1, 0.25);
    return disc(u, v, 0.5, 0.36, 0.42) < 0.86 + 0.2 * tile(u, v, 9, 9, 231) ? leaves([[0.16, 0.34, 0.14], [0.35, 0.54, 0.24]], 232, 0)(u, v) : nothing([0.2, 0.4, 0.16]);
  },
  pilz: (u, v) => {
    for (const [x, y, r] of [[0.5, 0.6, 0.24], [0.22, 0.32, 0.15], [0.78, 0.38, 0.17]]) {
      if (v > y && disc(u, (v - y) * 1.25 + y, x, y, r) < 1) return out(mix([0.2, 0.95, 0.85], [0.75, 1, 0.95], hash(Math.floor(u * 22), Math.floor(v * 22), 235) > 0.8 ? 1 : 0), 1, 0.4, 0.9);
      if (v <= y && Math.abs(u - x) < 0.03) return out([0.75, 0.85, 0.82], 0.4, 0.8, 0.15);
    }
    return nothing([0.3, 0.8, 0.75]);
  },
  lampe: (u, v) => {
    const d = disc(u, v, 0.5, 0.66, 0.17);
    if (d < 1) return out(mix([1, 0.95, 0.75], [1, 0.6, 0.2], d), 1, 0.3, 1);
    if (d < 1.22) return out([0.3, 0.2, 0.15], 0.8, 0.5);
    return v < 0.5 && Math.abs(u - 0.5) < 0.045 ? out([0.45, 0.3, 0.18], 0.5) : nothing([0.5, 0.35, 0.2]);
  },
  // Glutgrund
  glutgestein: (u, v) => { const s = stone(u, v, [0.27, 0.17, 0.2], 300), [, edge, id] = cells(u, v, 3, 305), k = id > 0.55 ? step(0.035, 0.0, edge) : 0; return { ...s, c: mix(s.c, [1, 0.4, 0.1], k), glow: k * 0.5 }; },
  glutkruste: (u, v) => { const [, edge, id] = cells(u, v, 4, 310), k = step(0.16, 0.03, edge), g = cloud(u, v, 8, 312); return out(mix(tone([0.2, 0.11, 0.1], 0.7 + 0.7 * g), mix([1, 0.3, 0.05], [1, 0.8, 0.3], g), k), (1 - k) * (0.6 + 0.4 * id), 0.7, k); },
  asche: (u, v) => { const g = cloud(u, v, 6, 315), f = tile(u, v, 44, 44, 316); return out(tone([0.42, 0.37, 0.4], 0.66 + 0.4 * g + 0.2 * f), g * 0.6 + f * 0.4, 1); },
  schwarzglas: (u, v) => { const [d, edge, id] = cells(u, v, 3, 320); return out(tone(mix([0.05, 0.04, 0.09], [0.22, 0.13, 0.32], id), 0.7 + 0.5 * step(0, 0.05, edge) - 0.2 * d), id * 0.6, 0.06); },
  pilzstiel: (u, v) => { const f = tile(u, v, 14, 2, 325), g = cloud(u, v, 6, 326); return out(tone([0.8, 0.66, 0.6], 0.66 + 0.26 * f + 0.18 * g), f, 0.85); },
  pilzhut: (u, v) => { const [d, , id] = cells(u, v, 4, 330), k = id > 0.4 ? step(0.34, 0.24, d) : 0, g = cloud(u, v, 7, 331); return out(mix(tone([0.52, 0.1, 0.38], 0.75 + 0.45 * g), [1, 0.72, 0.42], k), 0.4 + k * 0.6, 0.55, k * 0.75); },
  kernader: (u, v) => { const base = stone(u, v, [0.27, 0.17, 0.2], 300), [d, edge, id] = cells(u, v, 5, 335), k = id > 0.5 ? step(0.42, 0.3, d) * step(0.02, 0.09, edge) : 0; return k ? out(mix(base.c, tone([0.25, 1, 0.72], 0.75 + 0.6 * id), k), 1, 0.2, 0.8 * k) : base; },
  russziegel: (u, v) => bricks(u, v, 2, 4, 0.014, (id) => mix([0.24, 0.17, 0.22], [0.36, 0.25, 0.3], id), 340),
  tiefenlot: (u, v) => { const r = Math.hypot(u - 0.5, v - 0.5), a = Math.atan2(v - 0.5, u - 0.5), k = Math.max(step(0.04, 0.01, Math.abs(r - 0.38)), r < 0.34 ? step(0.55, 0.85, Math.sin(a * 5 - r * 26)) : 0), s = stone(u, v, [0.22, 0.2, 0.28], 345); return { ...s, c: mix(s.c, [0.3, 1, 0.75], k), glow: k * 0.95, h: 1 - k }; },
  glocke_block: (u, v) => { const band = step(0.05, 0.02, Math.abs(v - 0.2)) + step(0.05, 0.02, Math.abs(v - 0.82)), rune = disc(u, v, 0.5, 0.5, 0.2) < 1 && disc(u, v, 0.5, 0.5, 0.13) > 1 ? 1 : 0; return rune ? out([0.3, 1, 0.75], 0.2, 0.3, 0.9) : out(tone([0.72, 0.45, 0.25], (0.66 + 0.3 * tile(u, v, 12, 3, 350)) * (1 + band * 0.4)), 0.5 + band * 0.5, 0.28); },
  krone: crystal([0.25, 1, 0.72], 1, 355),
  farn: blades(17, 360, [0.4, 0.08, 0.1], [1, 0.5, 0.16], 0.85),
  // Baustoffe
  kupferblock: plate([0.86, 0.5, 0.33], 370), sternblock: crystal([0.5, 0.8, 1], 0.5, 372), glutblock: crystal([1, 0.45, 0.14], 0.9, 374), kernblock: crystal([0.2, 0.9, 0.65], 0.6, 376),
  rotglas: pane([0.9, 0.2, 0.22]), gelbglas: pane([1, 0.78, 0.25]), blauglas: pane([0.25, 0.5, 0.95]), gruenglas: pane([0.3, 0.8, 0.45]),
  rotwolle: cloth([0.82, 0.2, 0.22], 380), gelbwolle: cloth([0.98, 0.76, 0.25], 382), violettwolle: cloth([0.55, 0.36, 0.85], 384), gruenwolle: cloth([0.3, 0.62, 0.36], 386), tuerkiswolle: cloth([0.25, 0.75, 0.74], 388), dunkelwolle: cloth([0.16, 0.15, 0.2], 390),
  glattschiefer: (u, v) => { const s = stone(u, v, [0.46, 0.45, 0.56], 392), e = Math.min(u, v, 1 - u, 1 - v), k = step(0.01, 0.05, e); return out(tone(mix([0.46, 0.45, 0.56], s.c, 0.35), lerp(0.6, 1, k)), k, 0.35); },
  marmorziegel: (u, v) => bricks(u, v, 2, 4, 0.01, (id) => mix([0.78, 0.78, 0.82], [0.95, 0.94, 0.92], id), 394), sandziegel: (u, v) => bricks(u, v, 2, 4, 0.012, (id) => mix([0.76, 0.58, 0.38], [0.9, 0.74, 0.52], id), 396),
  dunkelbretter: (u, v) => { const p = planks(u, v); return { ...p, c: [p.c[0] * 0.5, p.c[1] * 0.44, p.c[2] * 0.52] }; },
  stroh: (u, v) => { const f = tile(u, v, 26, 3, 398), g = tile(u, v, 50, 6, 399), k = step(0.04, 0.0, Math.abs(v - 0.5)); return out(tone([0.86, 0.68, 0.32], (0.6 + 0.35 * f + 0.2 * g) * (1 - 0.4 * k)), f, 0.95); },
  mosaik: (u, v) => { const [, edge, id] = cells(u, v, 6, 400), k = step(0.02, 0.09, edge); return out(mix([0.3, 0.3, 0.34], id < 0.3 ? [0.25, 0.6, 0.65] : id < 0.55 ? [0.9, 0.62, 0.3] : id < 0.8 ? [0.9, 0.88, 0.84] : [0.6, 0.35, 0.7], k), k, 0.35); },
  laterne: (u, v) => { const e = Math.min(u, v, 1 - u, 1 - v), k = e < 0.09 || Math.abs(u - 0.5) < 0.035 || Math.abs(v - 0.5) < 0.035; return k ? out([0.3, 0.2, 0.15], 1, 0.6) : out(mix([1, 0.92, 0.65], [1, 0.62, 0.25], disc(u, v, 0.5, 0.5, 0.6)), 0.2, 0.3, 1); },
  lager: (u, v) => { const s = Math.floor(u * 4) % 2, k = v > 0.72 ? 1 : 0; return out(tone(k ? [0.95, 0.92, 0.86] : s ? [0.3, 0.62, 0.62] : [0.92, 0.6, 0.3], 0.78 + 0.25 * cloud(u, v, 9, 402)), 0.5 + 0.3 * k, 1); },
};
export const LAYER_NAMES = Object.keys(LAYERS);

// Farbe (sRGB, Alpha) und Zusatzdaten (Normale xy, Rauheit, Leuchten) für alle Schichten, Zeile 0 ist unten.
export function blockTextures(size = 128, names = LAYER_NAMES) {
  const color = new Uint8Array(size * size * 4 * names.length), info = new Uint8Array(color.length), h = new Float32Array(size * size);
  names.forEach((name, layer) => {
    const at = layer * size * size * 4, make = LAYERS[name];
    for (let j = 0; j < size; j++) {
      for (let i = 0; i < size; i++) {
        const t = make((i + 0.5) / size, (j + 0.5) / size), o = at + (j * size + i) * 4;
        for (let k = 0; k < 3; k++) color[o + k] = clamp(t.c[k], 0, 1) * 255;
        color[o + 3] = t.a * 255;
        info[o + 2] = clamp(t.rough, 0, 1) * 255;
        info[o + 3] = clamp(t.glow, 0, 1) * 255;
        h[j * size + i] = t.h;
      }
    }
    for (let j = 0; j < size; j++) {
      for (let i = 0; i < size; i++) {
        const o = at + (j * size + i) * 4, H = (a, b) => h[mod(b, size) * size + mod(a, size)];
        info[o] = clamp(0.5 + (H(i - 1, j) - H(i + 1, j)) * 0.75, 0, 1) * 255;
        info[o + 1] = clamp(0.5 + (H(i, j - 1) - H(i, j + 1)) * 0.75, 0, 1) * 255;
      }
    }
  });
  return { color, info, size, layers: names.length };
}

const averages = new Map();
// Mittlere Farbe einer Schicht, für Splitter und den Block in der Hand.
export function layerColor(layer) {
  if (!averages.has(layer)) {
    const sum = [0, 0, 0];
    let n = 0;
    for (let j = 0; j < 9; j++) for (let i = 0; i < 9; i++) { const t = LAYERS[LAYER_NAMES[layer]]((i + 0.5) / 9, (j + 0.5) / 9); if (t.a) { n++; t.c.forEach((v, k) => { sum[k] += v; }); } }
    averages.set(layer, sum.map((v) => v / Math.max(1, n)));
  }
  return averages.get(layer);
}

// Bauart: 0 Luft, 1 voller Block, 2 Block mit Löchern (Laub, Glas), 3 Pflanze, 4 Wasser.
// zeit: Sekunden mit bloßer Hand; stufe: nötige Stufe des Brechers; gibt: was man bekommt (sonst der Block selbst).
const DEFS = [
  ['Luft', 0],
  ['Moosboden', 1, ['moos', 'moosseite', 'krume'], { zeit: 0.7, gibt: 2, klang: 0.8 }],
  ['Krume', 1, ['krume'], { zeit: 0.6, klang: 0.8 }],
  ['Schiefer', 1, ['schiefer'], { zeit: 2.6, stufe: 1, klang: 1.5 }],
  ['Sand', 1, ['sand'], { zeit: 0.5, klang: 0.6 }],
  ['Wasser', 4],
  ['Stamm', 1, ['ringe', 'rinde', 'ringe'], { zeit: 1.7, klang: 1.1 }],
  ['Goldlaub', 2, ['laub'], { zeit: 0.25, klang: 0.5 }],
  ['Blaunadeln', 2, ['nadeln'], { zeit: 0.25, klang: 0.5 }],
  ['Rubinlaub', 2, ['herbst'], { zeit: 0.25, klang: 0.5 }],
  ['Nachtlaub', 2, ['blueten'], { zeit: 0.25, klang: 0.5 }],
  ['Bretter', 1, ['bretter'], { zeit: 1.3, klang: 1.1 }],
  ['Mauerwerk', 1, ['mauer'], { zeit: 2.8, stufe: 1, klang: 1.5 }],
  ['Ziegel', 1, ['ziegel'], { zeit: 2.6, stufe: 1, klang: 1.5 }],
  ['Glas', 2, ['glas'], { zeit: 0.4, klang: 2 }],
  ['Leuchtstein', 1, ['leuchtstein'], { zeit: 1.2, licht: 15, klang: 2 }],
  ['Sternkristall', 1, ['sternkristall'], { zeit: 2.5, stufe: 2, licht: 12, klang: 2 }],
  ['Windstein', 1, ['windstein', 'marmor', 'marmor'], { zeit: 2.5, stufe: 1, licht: 9, klang: 1.8 }],
  ['Glutader', 1, ['glutader'], { zeit: 3, stufe: 1, gibt: 100, licht: 4, klang: 1.5 }],
  ['Kupferader', 1, ['kupferader'], { zeit: 3.6, stufe: 2, gibt: 101, klang: 1.6 }],
  ['Sternader', 1, ['sternader'], { zeit: 5, stufe: 3, gibt: 102, licht: 7, klang: 1.8 }],
  ['Marmor', 1, ['marmor'], { zeit: 2.6, stufe: 1, klang: 1.6 }],
  ['Kies', 1, ['kies'], { zeit: 0.7, klang: 1 }],
  ['Sandstein', 1, ['sandstein'], { zeit: 2, stufe: 1, klang: 1.3 }],
  ['Urgestein', 1, ['urgestein'], { zeit: Infinity }],
  ['Schneeboden', 1, ['schnee', 'schneeseite', 'krume'], { zeit: 0.6, klang: 0.5 }],
  ['Eis', 1, ['eis'], { zeit: 0.8, klang: 2 }],
  ['Wolle', 1, ['wolle'], { zeit: 0.5, klang: 0.4 }],
  ['Dornsäule', 1, ['dorn'], { zeit: 0.8, klang: 0.7 }],
  ['Leuchtfeuer', 1, ['fackelfuss'], { zeit: 4, stufe: 1, licht: 15, klang: 1.8 }],
  ['Grasbüschel', 3, ['gras'], { zeit: 0.05, gibt: 0, klang: 0.5 }],
  ['Trockenhalme', 3, ['halme'], { zeit: 0.05, gibt: 0, klang: 0.5 }],
  ['Sonnenauge', 3, ['sonnenblume'], { zeit: 0.05, klang: 0.5 }],
  ['Sternglocke', 3, ['glocke'], { zeit: 0.05, klang: 0.5 }],
  ['Beerenstrauch', 3, ['beeren'], { zeit: 0.3, gibt: 103, menge: 2, klang: 0.5 }],
  ['Glimmpilz', 3, ['pilz'], { zeit: 0.05, licht: 8, klang: 0.5 }],
  ['Lampe', 3, ['lampe'], { zeit: 0.05, licht: 14, klang: 1.4 }],
  // Glutgrund
  ['Glutgestein', 1, ['glutgestein'], { zeit: 2.2, stufe: 1, klang: 1.2 }],
  ['Glutkruste', 1, ['glutkruste'], { zeit: 2.4, stufe: 2, gibt: 100, menge: 2, licht: 12, klang: 1.1 }],
  ['Asche', 1, ['asche'], { zeit: 0.5, klang: 0.5 }],
  ['Schwarzglas', 1, ['schwarzglas'], { zeit: 6, stufe: 3, klang: 2 }],
  ['Pilzstiel', 1, ['pilzstiel'], { zeit: 1.2, klang: 0.8 }],
  ['Pilzhut', 1, ['pilzhut'], { zeit: 0.6, licht: 9, klang: 0.6 }],
  ['Kernader', 1, ['kernader'], { zeit: 6, stufe: 4, gibt: 106, licht: 8, klang: 1.7 }],
  ['Rußziegel', 1, ['russziegel'], { zeit: 2.8, stufe: 1, klang: 1.4 }],
  ['Tiefenlot', 1, ['tiefenlot', 'russziegel', 'russziegel'], { zeit: 3, stufe: 1, licht: 12, klang: 1.8 }],
  ['Grollglocke', 1, ['glocke_block'], { zeit: 3, stufe: 1, licht: 8, klang: 2 }],
  ['Grollkrone', 1, ['krone'], { zeit: 2, licht: 15, klang: 2 }],
  ['Glutfarn', 3, ['farn'], { zeit: 0.05, licht: 6, klang: 0.5 }],
  // Baustoffe aus der Werkstatt
  ['Kupferblock', 1, ['kupferblock'], { zeit: 3, stufe: 1, klang: 1.8 }],
  ['Sternblock', 1, ['sternblock'], { zeit: 3, stufe: 2, licht: 10, klang: 2 }],
  ['Glutblock', 1, ['glutblock'], { zeit: 2, stufe: 1, licht: 13, klang: 1.6 }],
  ['Kernblock', 1, ['kernblock'], { zeit: 3, stufe: 3, licht: 10, klang: 2 }],
  ['Rotes Glas', 2, ['rotglas'], { zeit: 0.4, klang: 2 }],
  ['Gelbes Glas', 2, ['gelbglas'], { zeit: 0.4, klang: 2 }],
  ['Blaues Glas', 2, ['blauglas'], { zeit: 0.4, klang: 2 }],
  ['Grünes Glas', 2, ['gruenglas'], { zeit: 0.4, klang: 2 }],
  ['Rote Wolle', 1, ['rotwolle'], { zeit: 0.5, klang: 0.4 }],
  ['Gelbe Wolle', 1, ['gelbwolle'], { zeit: 0.5, klang: 0.4 }],
  ['Violette Wolle', 1, ['violettwolle'], { zeit: 0.5, klang: 0.4 }],
  ['Grüne Wolle', 1, ['gruenwolle'], { zeit: 0.5, klang: 0.4 }],
  ['Türkise Wolle', 1, ['tuerkiswolle'], { zeit: 0.5, klang: 0.4 }],
  ['Dunkle Wolle', 1, ['dunkelwolle'], { zeit: 0.5, klang: 0.4 }],
  ['Glatter Schiefer', 1, ['glattschiefer'], { zeit: 2.6, stufe: 1, klang: 1.5 }],
  ['Marmorziegel', 1, ['marmorziegel'], { zeit: 2.6, stufe: 1, klang: 1.6 }],
  ['Sandziegel', 1, ['sandziegel'], { zeit: 2, stufe: 1, klang: 1.3 }],
  ['Dunkle Bretter', 1, ['dunkelbretter'], { zeit: 1.3, klang: 1.1 }],
  ['Stroh', 1, ['stroh'], { zeit: 0.5, klang: 0.5 }],
  ['Mosaik', 1, ['mosaik'], { zeit: 2, stufe: 1, klang: 1.7 }],
  ['Laterne', 1, ['laterne', 'laterne', 'dunkelbretter'], { zeit: 0.8, licht: 15, klang: 1.4 }],
  ['Nachtlager', 1, ['lager', 'lager', 'bretter'], { zeit: 0.8, klang: 0.6 }],
];
export const BLOCKS = DEFS.map(([name, kind, tex = [], more = {}], id) => ({
  id, name, kind, zeit: 1, stufe: 0, gibt: id, menge: 1, licht: 0, klang: 1,
  layers: kind && kind !== 4 ? [tex[0], tex[1] ?? tex[0], tex[2] ?? tex[0]].map((t) => LAYER_NAMES.indexOf(t)) : [0, 0, 0], ...more,
}));
export const BLOCK = Object.fromEntries(BLOCKS.map((b) => [b.name, b.id]));
