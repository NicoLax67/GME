// Gelände als Höhenfeld: prozedural erzeugt, im Editor formbar, gleiche Daten für Bild und Physik.
import { clamp, lerp, v3 } from './math.js';
import { River } from './river.js';

const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

function hash(x, y, seed) {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// Wertrauschen, 0 bis 1.
export function noise2(x, y, seed = 0) {
  const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  return lerp(lerp(hash(i, j, seed), hash(i + 1, j, seed), u), lerp(hash(i, j + 1, seed), hash(i + 1, j + 1, seed), u), v);
}

export function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function baseHeight(c, x, z) {
  let sum = 0, ridge = 0, amp = 0.5, total = 0, f = 1 / Math.max(5, c.hills);
  for (let o = 0; o < 6; o++) {
    const n = noise2(x * f + o * 17.3, z * f - o * 9.1, c.seed + o);
    sum += n * amp;
    ridge += (1 - Math.abs(2 * n - 1)) * amp;
    total += amp;
    amp *= 0.45;
    f *= 2.03;
  }
  const h = (((sum * 0.65 + ridge * 0.35) / total) ** 2.2) * 1.7 * c.height;
  if (!c.island) return h;
  const r = Math.hypot(x, z) / (c.size / 2) + (noise2(x / 38, z / 38, c.seed + 50) - 0.5) * 0.35;
  const land = 1 - smooth(0.38, 1, r), hill = smooth(0.35, 0.95, land); // flacher Strand, Hügel erst weiter innen
  return land * 9 - 4.5 + hill * h - (1 - smooth(0, 0.45, land)) * 5;
}

export class Terrain {
  constructor(c, base) {
    this.size = Math.max(10, c.size);
    this.n = clamp(Math.round(c.resolution), 16, 384);
    this.cell = this.size / this.n;
    this.half = this.size / 2;
    this.heights = Float32Array.from(base);
    this.clear = c.clear;
    for (const s of c.strokes) this.stroke(s);
    this.wet = new Float32Array(this.heights.length); // Nähe zu Flüssen, 0 bis 1
    this.updateRange();
    this.rivers = [];
    for (const def of c.rivers) { // nacheinander, damit Nebenflüsse das schon gegrabene Tal sehen
      const river = new River(def, (x, z) => this.height(x, z));
      river.carve(this.heights, this.wet, this.n + 1, this.cell, this.half);
      this.rivers.push(river);
    }
    this.updateRange();
  }

  // Pinselstrich [x, z, Radius, Wert, Art]. Art 0: Wert addieren, Art 1: auf Höhe Wert einebnen.
  stroke([x, z, r, value, flatten]) {
    const w = this.n + 1, at = (v) => clamp(Math.round((v + this.half) / this.cell), 0, this.n);
    for (let j = at(z - r); j <= at(z + r); j++) {
      for (let i = at(x - r); i <= at(x + r); i++) {
        const d = Math.hypot(i * this.cell - this.half - x, j * this.cell - this.half - z) / r;
        if (d >= 1) continue;
        const k = j * w + i, f = (1 - d * d) ** 2;
        this.heights[k] = flatten ? lerp(this.heights[k], value, Math.min(1, f * 2.2)) : this.heights[k] + value * f;
      }
    }
  }

  updateRange() {
    let min = Infinity, max = -Infinity;
    for (const h of this.heights) { if (h < min) min = h; if (h > max) max = h; }
    this.min = min;
    this.max = max;
  }

  riverAt(x, z) {
    for (const r of this.rivers) { const hit = r.at(x, z); if (hit) return hit; }
    return null;
  }

  inside(x, z) { return Math.abs(x) <= this.half && Math.abs(z) <= this.half; }

  cellAt(x, z) {
    const u = clamp((x + this.half) / this.cell, 0, this.n - 1e-6), v = clamp((z + this.half) / this.cell, 0, this.n - 1e-6);
    const i = Math.floor(u), j = Math.floor(v), k = j * (this.n + 1) + i, h = this.heights;
    return { fx: u - i, fz: v - j, a: h[k], b: h[k + 1], c: h[k + this.n + 1], d: h[k + this.n + 2] };
  }

  // Genau die Höhe des gezeichneten Dreiecks.
  height(x, z) {
    const { fx, fz, a, b, c, d } = this.cellAt(x, z);
    return fx + fz < 1 ? a + fx * (b - a) + fz * (c - a) : d + (1 - fx) * (c - d) + (1 - fz) * (b - d);
  }

  normal(x, z) {
    const { fx, fz, a, b, c, d } = this.cellAt(x, z);
    return v3.norm(fx + fz < 1 ? [a - b, this.cell, a - c] : [c - d, this.cell, b - d]);
  }

  // Strahl im lokalen Raum: abschreiten, dann halbieren.
  raycast(o, d, max) {
    let t0 = 0, t1 = max;
    for (const [i, lo, hi] of [[0, -this.half, this.half], [1, this.min - 1, this.max + 0.1], [2, -this.half, this.half]]) {
      if (Math.abs(d[i]) < 1e-9) { if (o[i] < lo || o[i] > hi) return null; continue; }
      const a = (lo - o[i]) / d[i], b = (hi - o[i]) / d[i];
      t0 = Math.max(t0, Math.min(a, b));
      t1 = Math.min(t1, Math.max(a, b));
    }
    if (t0 > t1) return null;
    const above = (t) => o[1] + d[1] * t - this.height(o[0] + d[0] * t, o[2] + d[2] * t);
    if (above(t0) < 0) return null;
    for (let t = t0; t < t1;) {
      const next = Math.min(t1, t + this.cell * 0.5);
      if (above(next) < 0) {
        let lo = t, hi = next;
        for (let i = 0; i < 14; i++) { const m = (lo + hi) / 2; if (above(m) < 0) hi = m; else lo = m; }
        return { t: hi, normal: this.normal(o[0] + d[0] * hi, o[2] + d[2] * hi) };
      }
      t = next;
    }
    return null;
  }

  // Netz in Kacheln, damit unsichtbare Teile nicht gezeichnet werden.
  chunks(tiles = 6) {
    const { n, heights: h, cell, half } = this, w = n + 1, out = [];
    const H = (i, j) => h[clamp(j, 0, n) * w + clamp(i, 0, n)];
    for (let tz = 0; tz < tiles; tz++) {
      for (let tx = 0; tx < tiles; tx++) {
        const i0 = Math.floor((tx * n) / tiles), i1 = Math.floor(((tx + 1) * n) / tiles);
        const j0 = Math.floor((tz * n) / tiles), j1 = Math.floor(((tz + 1) * n) / tiles);
        const positions = [], normals = [], uvs = [], indices = [], row = i1 - i0 + 1;
        for (let j = j0; j <= j1; j++) {
          for (let i = i0; i <= i1; i++) {
            positions.push(i * cell - half, H(i, j), j * cell - half);
            normals.push(...v3.norm([H(i - 1, j) - H(i + 1, j), 2 * cell, H(i, j - 1) - H(i, j + 1)]));
            uvs.push(this.wet[j * w + i], 0);
            if (i === i1 || j === j1) continue;
            const a = (j - j0) * row + i - i0, c = a + row;
            indices.push(a, c, a + 1, a + 1, c, c + 1);
          }
        }
        out.push({ positions, normals, uvs, indices });
      }
    }
    return out;
  }
}

const bases = new Map(), built = new WeakMap();

// Liefert das fertige Gelände zu einer Komponente und baut nur bei Änderungen neu.
export function terrainOf(c) {
  // Wird sehr oft aufgerufen, darum billiger Zahlenvergleich statt JSON.
  const last = c.strokes.at(-1), key = [c.seed, c.size, c.height, c.hills, c.island ? 1 : 0, c.resolution, c.strokes.length, last?.[0], last?.[1], last?.[3]];
  for (const r of c.rivers) {
    key.push(r.width, r.depth, r.speed, r.step, r.points.length);
    for (const p of r.points) key.push(p[0], p[1]);
  }
  const old = built.get(c);
  if (old && old.key.length === key.length && old.key.every((v, i) => v === key[i])) return old.terrain;
  const baseKey = key.slice(0, 6).join();
  let base = bases.get(baseKey);
  if (!base) {
    const size = Math.max(10, c.size), n = clamp(Math.round(c.resolution), 16, 384), w = n + 1;
    base = new Float32Array(w * w);
    for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) base[j * w + i] = baseHeight(c, (i / n - 0.5) * size, (j / n - 0.5) * size);
    if (bases.size > 5) bases.clear();
    bases.set(baseKey, base);
  }
  const terrain = new Terrain(c, base);
  built.set(c, { key, terrain });
  return terrain;
}

export const GRASS_CELL = 8;

// Halme einer Kachel: je Halm [x, y, z, Zufall, nx, nz, Höhe, Farbton]. Reihenfolge ist zufällig,
// darum darf in der Ferne einfach nur der Anfang gezeichnet werden.
export function grassCell(terrain, g, cx, cz, seaLevel) {
  const rand = random(Math.imul(cx, 73856093) ^ Math.imul(cz, 19349663)), out = [];
  const count = Math.round(clamp(g.density, 0, 60) * GRASS_CELL * GRASS_CELL);
  for (let i = 0; i < count; i++) {
    const x = (cx + rand()) * GRASS_CELL, z = (cz + rand()) * GRASS_CELL, r = rand(), hue = rand(), size = rand(), keep = rand();
    if (!terrain.inside(x, z) || terrain.rivers.some((v) => v.nearest(x, z, v.half + 0.6))) continue;
    if (terrain.clear.some((c) => Math.hypot(c[0] - x, c[1] - z) < c[2])) continue;
    const y = terrain.height(x, z), above = y - seaLevel, n = terrain.normal(x, z);
    const patch = noise2(x * 0.09, z * 0.09, 5);
    if (above < g.minHeight + (patch - 0.5) * 1.4 || above > g.maxHeight + patch * 4 || n[1] < 0.8) continue;
    if (keep > 0.45 + patch) continue;
    out.push(x, y - 0.03, z, r, n[0], n[2], g.height * (0.55 + 0.5 * size) * (0.6 + 0.8 * patch), hue < g.flowers * 0.03 ? 2 + r : hue);
  }
  return Float32Array.from(out);
}
