// Blockwelt: endloses Gelände aus Blöcken, erzeugt aus einer Startzahl. Rechnet Licht und Netze
// im Browser in einem eigenen Thread (voxel-worker.js), in Tests direkt.
import { clamp } from './math.js';
import { noise2, random } from './terrain.js';
import { BLOCK as B, BLOCKS, layerColor } from './blocks.js';
import { Flow, waterAmount, waterValue } from './flow.js';

export const CHUNK = 16, HEIGHT = 128, SEA = 34;
export const WATER_LEVEL = SEA + 0.875;
// Der Glutgrund liegt in derselben Welt ab dieser x-Stelle. DEEP ist seine Mitte mit der Arena.
export const DEEP_FROM = 12288, DEEP = 16384;
const AREA = CHUNK * CHUNK, PAD = 14, W = CHUNK + 2 * PAD, WW = W * W;
const KIND = Uint8Array.from(BLOCKS, (b) => b.kind), LIGHT = Uint8Array.from(BLOCKS, (b) => b.licht);
const DIM = Uint8Array.from(BLOCKS, (b) => (b.kind === 1 ? 99 : b.kind === 4 ? 2 : b.name.endsWith('Glas') || b.kind !== 2 ? 1 : 2)); // Lichtverlust je Block
export const chunkKey = (cx, cz) => `${cx},${cz}`;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const hash = (x, z, s) => {
  let h = Math.imul(x, 374761393) + Math.imul(z, 668265263) + Math.imul(s, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
function noise3(x, y, z, s) {
  const j = Math.floor(y), f = y - j, k = f * f * (3 - 2 * f);
  return noise2(x + j * 37.7, z - j * 17.3, s) * (1 - k) + noise2(x + (j + 1) * 37.7, z - (j + 1) * 17.3, s) * k;
}

// ---------- Weltgenerator ----------

export class WorldGen {
  constructor(seed) { this.seed = seed; }

  biome(x, z) {
    const s = this.seed, t = noise2(x / 230, z / 230, s + 11) * 0.8 + noise2(x / 60, z / 60, s + 12) * 0.2, f = noise2(x / 190, z / 190, s + 13) * 0.8 + noise2(x / 45, z / 45, s + 14) * 0.2;
    if (t < 0.33) return 'schnee';
    if (t > 0.66 && f < 0.55) return 'wueste';
    if (f > 0.6) return 'wald';
    if (f < 0.34) return 'bluete';
    return t < 0.46 ? 'herbst' : 'wiese';
  }

  height(x, z) {
    const s = this.seed, land = noise2(x / 280, z / 280, s) * 0.65 + noise2(x / 110, z / 110, s + 1) * 0.35;
    const hills = noise2(x / 64, z / 64, s + 2) * 0.65 + noise2(x / 23, z / 23, s + 3) * 0.35;
    const ridge = 1 - Math.abs(2 * (noise2(x / 120, z / 120, s + 4) * 0.8 + noise2(x / 38, z / 38, s + 5) * 0.2) - 1);
    const high = smooth(0.5, 0.78, noise2(x / 330, z / 330, s + 6)) * smooth(0.42, 0.6, land);
    let h = SEA - 15 + 23 * smooth(0.24, 0.56, land) + hills * 10 * smooth(0.3, 0.6, land) + ridge ** 3 * 44 * high;
    h += (noise2(x / 9, z / 9, s + 7) - 0.5) * (1 + 4 * high);
    return Math.floor(clamp(h, 6, 92));
  }

  // Schwebende Insel, die diese Rasterzelle enthält, sonst null.
  island(i, j) {
    const s = this.seed, h = (k) => hash(i, j, s + 70 + k);
    if (h(0) > 0.62) return null;
    return { x: Math.floor((i + 0.2 + 0.6 * h(1)) * 144), z: Math.floor((j + 0.2 + 0.6 * h(2)) * 144), y: 101 + Math.floor(h(3) * 9), r: 9 + h(4) * 7 };
  }

  ruin(i, j) {
    const s = this.seed, h = (k) => hash(i, j, s + 90 + k);
    if (h(0) > 0.55) return null;
    const x = Math.floor((i + 0.15 + 0.7 * h(1)) * 112), z = Math.floor((j + 0.15 + 0.7 * h(2)) * 112), y = this.height(x, z);
    return y > SEA + 1 && y < 58 ? { x, z, y, h: 6 + Math.floor(h(3) * 6) } : null;
  }

  // Riesige Höhle: Boden, Decke, Säulen, Glutseen, Pilze; in der Mitte die Arena, von der ein Weg zur Landestelle führt.
  deepChunk(cx, cz) {
    const data = new Uint8Array(AREA * HEIGHT), s = this.seed + 500, X = cx * CHUNK, Z = cz * CHUNK, rand = random(Math.floor(hash(cx, cz, s) * 2 ** 32));
    const put = (x, y, z, id, over = false) => {
      x -= X; z -= Z;
      if (x < 0 || z < 0 || x >= CHUNK || z >= CHUNK || y < 1 || y > 116) return;
      const i = y * AREA + z * CHUNK + x;
      if (over || !data[i] || KIND[data[i]] === 3) data[i] = id;
    };
    for (let z = 0; z < CHUNK; z++) {
      for (let x = 0; x < CHUNK; x++) {
        const wx = X + x, wz = Z + z, c = z * CHUNK + x, dx = wx - DEEP, r = Math.hypot(dx, wz), h = hash(wx, wz, s + 1);
        const floor = Math.floor(24 + noise2(wx / 60, wz / 60, s + 2) * 24 + noise2(wx / 17, wz / 17, s + 3) * 7), roof = Math.floor(74 + noise2(wx / 50, wz / 50, s + 4) * 26 - noise2(wx / 7, wz / 7, s + 5) ** 4 * 34);
        const ash = noise2(wx / 34, wz / 34, s + 6) > 0.58, pillar = noise2(wx / 19, wz / 19, s + 7) > 0.83;
        for (let y = 0; y <= 118; y++) {
          let id = 0;
          if (y === 0 || y === 118) id = B.Urgestein;
          else if (y <= floor || y >= roof || pillar) id = y === floor && ash ? B.Asche : noise3(wx / 9, y / 9, wz / 9, s + 8) > 0.83 ? B.Schwarzglas : B.Glutgestein;
          else if (y <= 33) id = B.Glutkruste; // erstarrte Seen
          data[y * AREA + c] = id;
        }
        const land = dx > 112 && dx < 128 && Math.hypot(dx - 120, wz) < 7.5, way = dx > 30 && dx < 120 && Math.abs(wz) < 3;
        if (r < 41 || land || way) { // Arena, Weg und Landestelle
          const high = r < 41 ? 46 + Math.round(34 * Math.sqrt(Math.max(0, 1 - (r / 41) ** 2))) : 50;
          const lines = r < 37 ? Math.abs((r % 9) - 4.5) < 0.6 : Math.abs(wz) === 2 && (wx & 3) === 0;
          for (let y = 34; y < high; y++) data[y * AREA + c] = y > 40 ? 0 : y === 40 && r < 37 && lines ? B.Schwarzglas : B['Rußziegel'];
          if (r >= 37 && r < 40 && !way) for (let y = 41; y < 45 + (Math.floor(Math.atan2(wz, dx) * 12) & 1) * 3; y++) data[y * AREA + c] = B['Rußziegel'];
          if (way && Math.abs(wz) === 2 && wx % 10 === 0 && r > 41) data[41 * AREA + c] = B.Lampe;
          if (r < 37 && r > 33 && Math.abs((Math.atan2(wz, dx) * 6) / Math.PI % 1) < 0.06) for (let y = 41; y < 47; y++) data[y * AREA + c] = y === 46 ? B.Glutblock : B.Schwarzglas;
          if (dx === 120 && wz === 0) data[40 * AREA + c] = B.Tiefenlot;
          continue;
        }
        if (floor > 33 && !pillar) {
          const i = (floor + 1) * AREA + c;
          if (h < 0.05) data[i] = B.Glutfarn; else if (h < 0.06) data[i] = B.Glimmpilz;
        }
      }
    }
    for (let n = 0; n < 5; n++) { // Kernadern
      let x = Math.floor(rand() * 16), y = 14 + Math.floor(rand() * 34), z = Math.floor(rand() * 16);
      for (let k = 0; k < 5; k++) {
        const i = y * AREA + z * CHUNK + x;
        if (data[i] === B.Glutgestein) data[i] = B.Kernader;
        const d = Math.floor(rand() * 3), q = rand() < 0.5 ? 1 : -1;
        if (!d) x = clamp(x + q, 0, 15); else if (d === 1) y = clamp(y + q, 3, 90); else z = clamp(z + q, 0, 15);
      }
    }
    for (let i = AREA * 40; i < AREA * 100; i++) if (!data[i] && data[i + AREA] === B.Glutgestein && rand() < 0.006) for (let k = 0; k < 1 + rand() * 4; k++) if (!data[i - k * AREA]) data[i - k * AREA] = B.Leuchtstein; // Zapfen an der Decke
    for (let j = Math.floor((Z - 6) / 11); j <= Math.floor((Z + 22) / 11); j++) { // Riesenpilze
      for (let i = Math.floor((X - 6) / 11); i <= Math.floor((X + 22) / 11); i++) {
        const q = (k) => hash(i, j, s + 20 + k), x = i * 11 + Math.floor(q(1) * 11), z = j * 11 + Math.floor(q(2) * 11);
        const y = Math.floor(24 + noise2(x / 60, z / 60, s + 2) * 24 + noise2(x / 17, z / 17, s + 3) * 7);
        if (q(0) > 0.4 || y < 35 || Math.hypot(x - DEEP, z) < 48 || (Math.abs(z) < 9 && x > DEEP && x < DEEP + 134)) continue;
        const h = 5 + Math.floor(q(3) * 7), size = 2.4 + q(4) * 1.8;
        for (let k = 1; k <= h; k++) put(x, y + k, z, B.Pilzstiel, true);
        for (let a = -5; a <= 5; a++) for (let b = -5; b <= 5; b++) { const d = Math.hypot(a, b); if (d <= size) put(x + a, y + h + (d > size - 1 ? 0 : 1), z + b, B.Pilzhut); }
      }
    }
    return data;
  }

  chunk(cx, cz) {
    if (cx * CHUNK >= DEEP_FROM) return this.deepChunk(cx, cz);
    const data = new Uint8Array(AREA * HEIGHT), s = this.seed, X = cx * CHUNK, Z = cz * CHUNK, rand = random(Math.floor(hash(cx, cz, s) * 2 ** 32));
    const put = (x, y, z, id, over = false) => {
      x -= X; z -= Z;
      if (x < 0 || z < 0 || x >= CHUNK || z >= CHUNK || y < 1 || y >= HEIGHT) return;
      const i = y * AREA + z * CHUNK + x;
      if (over || !data[i] || KIND[data[i]] === 3) data[i] = id;
    };
    for (let z = 0; z < CHUNK; z++) {
      for (let x = 0; x < CHUNK; x++) {
        const wx = X + x, wz = Z + z, h = this.height(wx, wz), biome = this.biome(wx, wz), c = z * CHUNK + x, r = hash(wx, wz, s + 30);
        const beach = h <= SEA + 1, steep = Math.abs(this.height(wx + 1, wz) - h) + Math.abs(this.height(wx, wz + 1) - h) > 3;
        for (let y = 0; y <= h; y++) {
          let id = B.Schiefer;
          if (y === 0 || (y < 3 && hash(wx + y * 31, wz, s + 31) < 0.5)) id = B.Urgestein;
          else if (biome === 'wueste' && y > h - 9) id = y > h - 4 ? B.Sand : B.Sandstein;
          else if (y > h - 4 && !steep) id = beach ? (r < 0.12 ? B.Kies : B.Sand) : y < h ? B.Krume : biome === 'schnee' || h > 68 + r * 5 ? B.Schneeboden : B.Moosboden;
          else if (y === h && (h > 72 || biome === 'schnee') && steep) id = B.Schneeboden;
          else if (y < 26 && noise3(wx / 22, y / 14, wz / 22, s + 32) > 0.74) id = B.Marmor;
          // Höhlen: gewundene Gänge und tief unten große Hallen
          if (y > 2 && y < h - (h <= SEA + 2 ? 5 : 0) && id !== B.Urgestein) {
            const a = Math.abs(noise3(wx / 26, y / 17, wz / 26, s + 33) - 0.5);
            if ((a < 0.05 && Math.abs(noise3(wx / 26, y / 17, wz / 26, s + 34) - 0.5) < 0.062) || (y < 25 && noise3(wx / 34, y / 13, wz / 34, s + 35) > 0.71)) continue;
          }
          data[y * AREA + c] = id;
        }
        for (let y = h + 1; y <= SEA; y++) data[y * AREA + c] = y === SEA && biome === 'schnee' ? B.Eis : B.Wasser;
        const top = data[h * AREA + c];
        if (h > SEA && top) {
          const green = top === B.Moosboden, dense = { wald: 0.2, wiese: 0.34, herbst: 0.16, bluete: 0.3 }[biome] ?? 0;
          const plant = green && r < dense ? B['Grasbüschel'] : green && r < dense + 0.02 ? (hash(wx, wz, s + 36) < 0.5 ? B.Sonnenauge : B.Sternglocke) : green && r > 0.994 ? B.Beerenstrauch : top === B.Sand && biome === 'wueste' && r < 0.03 ? B.Trockenhalme : 0;
          if (plant) data[(h + 1) * AREA + c] = plant;
        }
      }
    }
    // Erzadern als kurze Irrwege durch den Fels
    for (const [id, count, low, high, size] of [[B.Glutader, 9, 6, 60, 8], [B.Kupferader, 7, 5, 46, 7], [B.Sternader, 3, 4, 17, 4]]) {
      for (let n = 0; n < count; n++) {
        let x = Math.floor(rand() * 16), y = low + Math.floor(rand() * (high - low)), z = Math.floor(rand() * 16);
        for (let k = 0; k < size; k++) {
          const i = y * AREA + z * CHUNK + x;
          if (data[i] === B.Schiefer || data[i] === B.Marmor) data[i] = id;
          const d = Math.floor(rand() * 6), q = d & 1 ? 1 : -1;
          if (d < 2) x = clamp(x + q, 0, 15); else if (d < 4) y = clamp(y + q, 3, 90); else z = clamp(z + q, 0, 15);
        }
      }
    }
    for (let i = AREA * 4; i < AREA * 44; i++) { // leuchtende Funde in Höhlen
      if (data[i] || (i / AREA | 0) > this.height(X + (i & 15), Z + ((i >> 4) & 15)) - 4) continue; // nur unter der Erde
      if (KIND[data[i - AREA]] === 1 && rand() < 0.012) data[i] = B.Glimmpilz;
      else if (data[i + AREA] === B.Schiefer && rand() < 0.003) data[i + AREA] = B.Leuchtstein;
    }
    this.trees(X, Z, put);
    this.landmarks(X, Z, put);
    return data;
  }

  trees(X, Z, put) {
    const s = this.seed, G = 5;
    for (let j = Math.floor((Z - 6) / G); j <= Math.floor((Z + 22) / G); j++) {
      for (let i = Math.floor((X - 6) / G); i <= Math.floor((X + 22) / G); i++) {
        const r = (k) => hash(i, j, s + 50 + k), x = i * G + Math.floor(r(1) * G), z = j * G + Math.floor(r(2) * G);
        const biome = this.biome(x, z), chance = { wald: 0.5, herbst: 0.3, schnee: 0.24, bluete: 0.17, wiese: 0.06, wueste: 0.05 }[biome];
        if (r(0) > chance) continue;
        const y = this.height(x, z);
        if (y <= SEA + 1 || y > 66 || Math.abs(this.height(x + 1, z) - y) > 1) continue;
        if (biome === 'wueste') { for (let k = 1; k < 3 + r(3) * 3; k++) put(x, y + k, z, B['Dornsäule'], true); continue; }
        put(x, y, z, B.Krume, true);
        this.tree(x, y, z, biome === 'schnee' || (biome === 'wald' && r(5) < 0.35) ? 'tanne' : biome, r, put);
      }
    }
  }

  tree(x, y, z, kind, r, put) {
    if (kind === 'tanne') {
      const h = 8 + Math.floor(r(3) * 5);
      for (let k = 1; k <= h; k++) put(x, y + k, z, B.Stamm, true);
      for (let k = 3; k <= h + 1; k++) {
        const q = k > h ? 0.5 : (h + 1 - k) * 0.32 * ((h - k) % 2 ? 0.62 : 1) + 0.8;
        for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) if (Math.hypot(a, b) <= Math.min(3.2, q)) put(x + a, y + k, z + b, B.Blaunadeln);
      }
      put(x, y + h + 2, z, B.Blaunadeln);
      return;
    }
    // Schirmbaum: schlanker Stamm, flache Schirme in Stockwerken
    const h = 6 + Math.floor(r(3) * 6), leaf = kind === 'herbst' ? B.Rubinlaub : kind === 'bluete' ? B.Nachtlaub : B.Goldlaub, q = 2.9 + r(4) * 1.2;
    for (let k = 1; k <= h; k++) put(x, y + k, z, B.Stamm, true);
    for (const [level, size] of [[h, q], [h - 3, q * 0.72], [h - 6, q * 0.5]]) {
      if (level < 3) continue;
      const ox = level === h ? 0 : hash(x, level, 5) < 0.5 ? 1 : -1, oz = level === h ? 0 : hash(z, level, 6) < 0.5 ? 1 : -1;
      for (let a = -4; a <= 4; a++) {
        for (let b = -4; b <= 4; b++) {
          const d = Math.hypot(a, b);
          if (d <= size) put(x + a + ox, y + level + (d > size - 1.1 ? 0 : 1), z + b + oz, leaf); // Rand hängt einen Block tiefer
          if (d <= size * 0.45 && level === h) put(x + a, y + level + 2, z + b, leaf);
        }
      }
    }
  }

  landmarks(X, Z, put) {
    for (let j = Math.floor((Z - 20) / 144); j <= Math.floor((Z + 36) / 144); j++) {
      for (let i = Math.floor((X - 20) / 144); i <= Math.floor((X + 36) / 144); i++) {
        const o = this.island(i, j);
        if (!o) continue;
        const R = Math.ceil(o.r);
        for (let z = Math.max(Z, o.z - R); z <= Math.min(Z + 15, o.z + R); z++) {
          for (let x = Math.max(X, o.x - R); x <= Math.min(X + 15, o.x + R); x++) {
            const d = Math.hypot(x - o.x, z - o.z) / o.r + (noise2(x / 5, z / 5, this.seed + 80) - 0.5) * 0.3;
            if (d >= 1) continue;
            const deep = Math.round((1 - d * d) * o.r * 0.95 * (0.7 + 0.6 * noise2(x / 3, z / 3, this.seed + 81))), top = o.y + (d < 0.5 ? 1 : 0);
            for (let y = top - deep; y <= top; y++) put(x, y, z, y === top ? B.Moosboden : y > top - 3 ? B.Krume : hash(x * 3 + y, z, this.seed + 82) < 0.05 ? B.Sternader : B.Marmor);
            if (hash(x, z, this.seed + 83) < 0.3) put(x, top + 1, z, hash(x, z, this.seed + 84) < 0.3 ? B.Sternglocke : B['Grasbüschel']);
          }
        }
        this.tree(o.x, o.y + 1, o.z, 'bluete', (k) => hash(i, j, k), put);
        // Windstein am Boden: seine Luftsäule trägt neben der Insel nach oben
        const wx = o.x + R + 2, wz = o.z, g = Math.max(this.height(wx, wz), SEA);
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { put(wx + a, g, wz + b, a || b ? B.Marmor : B.Windstein, true); for (let k = 1; k < 14; k++) put(wx + a, g + k, wz + b, 0, true); }
      }
    }
    for (let j = Math.floor((Z - 6) / 112); j <= Math.floor((Z + 22) / 112); j++) {
      for (let i = Math.floor((X - 6) / 112); i <= Math.floor((X + 22) / 112); i++) {
        const o = this.ruin(i, j);
        if (!o) continue;
        for (let a = -4; a <= 4; a++) {
          for (let b = -4; b <= 4; b++) {
            const wall = Math.max(Math.abs(a), Math.abs(b)) === 4, corner = Math.abs(a) === 4 && Math.abs(b) === 4, door = b === 4 && Math.abs(a) < 2;
            for (let k = -4; k <= 0; k++) put(o.x + a, o.y + k, o.z + b, k ? B.Schiefer : B.Mauerwerk, !k);
            const tall = wall ? (corner ? o.h : Math.floor(o.h * (0.35 + 0.6 * hash(o.x + a, o.z + b, this.seed + 95)))) : 0;
            for (let k = 1; k < 12; k++) {
              const window = wall && !corner && k === 3 && (a + b) % 3 === 0;
              put(o.x + a, o.y + k, o.z + b, k <= tall && !window && !(door && k < 4) ? (hash(a * 9 + k, b, 96) < 0.2 ? B.Marmor : B.Mauerwerk) : 0, true);
            }
          }
        }
        put(o.x, o.y + 1, o.z, B.Marmor, true);
        put(o.x, o.y + 2, o.z, B.Leuchtstein, true);
        for (const [a, b] of [[-3, -3], [3, -3], [3, 3]]) put(o.x + a, o.y + 1, o.z + b, B.Kupferader, true);
      }
    }
  }
}

// ---------- Licht und Netze ----------

// Sechs Seiten: Richtung und vier Ecken gegen den Uhrzeigersinn, von außen gesehen links unten beginnend.
const FACES = [
  [[1, 0, 0], [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]]], [[-1, 0, 0], [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]]],
  [[0, 1, 0], [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]]], [[0, -1, 0], [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]]],
  [[0, 0, 1], [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]]], [[0, 0, -1], [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]]],
].map(([d, corners]) => {
  const off = (v) => v[1] * WW + v[2] * W + v[0], axis = d.findIndex((v) => v !== 0);
  return { d: off(d), layer: d[1] > 0 ? 0 : d[1] < 0 ? 2 : 1, corners, side: corners.map((c) => {
    const e = c.map((v, i) => (i === axis ? 0 : v ? 1 : -1)), i = (axis + 1) % 3, j = (axis + 2) % 3, a = [0, 0, 0], b = [0, 0, 0];
    a[i] = e[i]; b[j] = e[j];
    return [off(a), off(b), off(e)];
  }) };
});
const PLANT = [[[2, 0, 2], [14, 0, 14], [14, 16, 14], [2, 16, 2]], [[14, 0, 2], [2, 0, 14], [2, 16, 14], [14, 16, 2]]];
export const VERTEX_BYTES = 12; // u16: x, y, z in 1/16 Block, Seite | Ecke << 3 | Wind << 5 | unter Wasser << 6; u8: Schicht, Verdeckung, Himmelslicht, Blocklicht
const SHADE = [110, 165, 212, 255];

class Quads {
  constructor(n) { this.grow(n); this.count = 0; }
  grow(n) { const old = this.u8; this.u8 = new Uint8Array(n * 48); if (old) this.u8.set(old); this.u16 = new Uint16Array(this.u8.buffer); }
  vertex(k, x, y, z, info, layer, ao, sky, light) {
    const o = (this.count * 4 + k) * 6, b = o * 2 + 8;
    this.u16[o] = x; this.u16[o + 1] = y; this.u16[o + 2] = z; this.u16[o + 3] = info;
    this.u8[b] = layer; this.u8[b + 1] = ao; this.u8[b + 2] = sky; this.u8[b + 3] = light;
  }
  next() { if (++this.count * 48 >= this.u8.length) this.grow(this.count * 2); }
  done() { return this.u8.slice(0, this.count * 48); }
}

export class VoxelCore {
  constructor(seed, edits = {}) {
    this.gen = new WorldGen(seed);
    this.chunks = new Map();
    this.edits = new Map(Object.entries(edits).map(([k, list]) => { const m = new Map(); for (let i = 0; i < list.length; i += 2) m.set(list[i], list[i + 1]); return [k, m]; }));
    this.region = new Uint8Array(WW * HEIGHT);
    this.sky = new Uint8Array(WW * HEIGHT);
    this.lamp = new Uint8Array(WW * HEIGHT);
    this.queue = new Int32Array(WW * HEIGHT);
    this.top = new Int16Array(WW);
    this.part = new Uint8Array(WW * HEIGHT); // Wassermenge, 0 = voll
  }

  chunk(cx, cz) {
    const key = chunkKey(cx, cz);
    let c = this.chunks.get(key);
    if (!c) {
      c = this.gen.chunk(cx, cz);
      for (const [i, id] of this.edits.get(key) ?? []) c[i] = id;
      this.chunks.set(key, c);
    }
    return c;
  }

  set(x, y, z, id) {
    const cx = x >> 4, cz = z >> 4, key = chunkKey(cx, cz), i = y * AREA + (z & 15) * CHUNK + (x & 15);
    if (!this.edits.has(key)) this.edits.set(key, new Map());
    this.edits.get(key).set(i, id);
    const c = this.chunks.get(key);
    if (c) c[i] = id;
  }

  // Alte Chunks vergessen; Änderungen bleiben in edits.
  forget(cx, cz, radius) {
    for (const key of this.chunks.keys()) { const [x, z] = key.split(',').map(Number); if (Math.max(Math.abs(x - cx), Math.abs(z - cz)) > radius) this.chunks.delete(key); }
  }

  spread(field, count, limit) { // Licht breitet sich aus und wird je Block schwächer
    const { queue, region } = this;
    for (let head = 0; head < count; head++) {
      const i = queue[head], l = field[i], x = i % W, z = Math.floor(i / W) % W;
      if (l < 2) continue;
      for (let f = 0; f < 6; f++) {
        if ((f === 0 && x === W - 1) || (f === 1 && x === 0) || (f === 4 && z === W - 1) || (f === 5 && z === 0)) continue;
        const n = i + FACES[f].d;
        if (n < 0 || n >= limit) continue;
        const v = l - DIM[region[n]];
        if (v > 0 && v < 16 && v > field[n]) { field[n] = v; if (count < queue.length) queue[count++] = n; }
      }
    }
  }

  light(cx, cz) {
    const { region, sky, lamp, top, queue } = this;
    let high = 0;
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) {
        const c = this.chunk(cx + i, cz + j), x0 = Math.max(0, i * 16 + PAD), x1 = Math.min(W, i * 16 + PAD + 16), z0 = Math.max(0, j * 16 + PAD), z1 = Math.min(W, j * 16 + PAD + 16);
        const sx = x0 - (i * 16 + PAD), sz = z0 - (j * 16 + PAD);
        for (let y = 0; y < HEIGHT; y++) {
          for (let z = z0; z < z1; z++) {
            const from = y * AREA + (z - z0 + sz) * CHUNK + sx;
            region.set(c.subarray(from, from + x1 - x0), y * WW + z * W + x0);
          }
        }
      }
    }
    for (let i = 0; i < WW; i++) {
      let y = HEIGHT - 1;
      while (y > 0 && !region[y * WW + i]) y--;
      top[i] = y;
      if (y > high) high = y;
    }
    high = Math.min(HEIGHT, high + 2);
    const limit = high * WW;
    sky.fill(0, 0, limit);
    lamp.fill(0, 0, limit);
    let n = 0;
    for (let i = 0; i < WW; i++) {
      for (let y = high - 1; y > top[i]; y--) sky[y * WW + i] = 15;
      const x = i % W, z = (i / W) | 0;
      let to = top[i] + 1;
      if (x) to = Math.max(to, top[i - 1]);
      if (x < W - 1) to = Math.max(to, top[i + 1]);
      if (z) to = Math.max(to, top[i - W]);
      if (z < W - 1) to = Math.max(to, top[i + W]);
      for (let y = top[i] + 1; y <= Math.min(to, high - 1); y++) queue[n++] = y * WW + i;
    }
    this.spread(sky, n, limit);
    if (cx * CHUNK >= DEEP_FROM) for (let i = 0; i < limit; i++) if (DIM[region[i]] < 99 && sky[i] < 11) sky[i] = 11; // im Glutgrund glimmt die Luft
    n = 0;
    for (let i = 0; i < limit; i++) if (LIGHT[region[i]]) { lamp[i] = LIGHT[region[i]]; queue[n++] = i; }
    this.spread(lamp, n, limit);
    return high;
  }

  // Netz eines Chunks: feste Blöcke und Wasser getrennt, dazu das Licht für Figuren und Gegner.
  build(cx, cz) {
    const high = this.light(cx, cz), { region, sky, lamp } = this, solid = new Quads(2600), water = new Quads(300), light = new Uint8Array(AREA * HEIGHT).fill(240);
    let low = HEIGHT, up = 0;
    const { part } = this, marked = [];
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) {
        for (const [n, value] of this.edits.get(chunkKey(cx + i, cz + j)) ?? []) {
          if (value < 512) continue;
          const x = (n & 15) + i * 16 + PAD, z = ((n >> 4) & 15) + j * 16 + PAD;
          if (x >= 0 && z >= 0 && x < W && z < W) { const k = (n >> 8) * WW + z * W + x; part[k] = waterAmount(value); marked.push(k); }
        }
      }
    }
    // Höhe einer Ecke in 1/16: Mittel der angrenzenden Wasserblöcke, dadurch schließen die Flächen lückenlos an
    const corner = (i, p) => {
      const a = p[0] ? 1 : -1, b = p[2] ? W : -W;
      let sum = 0, count = 0;
      for (const n of [i, i + a, i + b, i + a + b]) {
        if (region[n] !== B.Wasser) continue;
        if (region[n + WW] === B.Wasser) return 16;
        sum += part[n] || 8;
        count++;
      }
      return Math.max(1, Math.round((sum / count) * 1.75));
    };
    for (let y = 0; y < high; y++) {
      for (let z = 0; z < CHUNK; z++) {
        for (let x = 0; x < CHUNK; x++) {
          const i = y * WW + (z + PAD) * W + x + PAD, id = region[i], kind = KIND[id];
          light[y * AREA + z * CHUNK + x] = (sky[i] << 4) | lamp[i];
          if (!kind) continue;
          if (y < low) low = y;
          if (y > up) up = y;
          if (kind === 3) {
            const jx = Math.floor((hash(x + cx * 16, z + cz * 16, 3) - 0.5) * 5), jz = Math.floor((hash(x + cx * 16, z + cz * 16, 4) - 0.5) * 5), still = LIGHT[id] ? 0 : 32;
            for (const p of PLANT) {
              for (const order of [[0, 1, 2, 3], [1, 0, 3, 2]]) {
                order.forEach((c, k) => solid.vertex(k, Math.max(0, x * 16 + p[c][0] + jx), y * 16 + p[c][1], Math.max(0, z * 16 + p[c][2] + jz), 6 | (c << 3) | still, BLOCKS[id].layers[0], c > 1 ? 255 : 170, sky[i] * 17, lamp[i] * 17));
                solid.next();
              }
            }
            continue;
          }
          for (let f = 0; f < 6; f++) {
            const F = FACES[f], n = i + F.d;
            if (n < 0) continue;
            const other = n < limitOf(high) ? region[n] : 0, ok = KIND[other];
            if (ok === 1 || other === id || (kind === 4 && ok === 4)) continue;
            if (kind === 4 && ok === 2) continue;
            const layer = BLOCKS[id].layers[F.layer];
            if (kind === 4) { // Verdeckung = fällt gerade, Himmelslicht = Füllung; der Wassershader nutzt beide so
              const above = region[i + WW] === id, under = region[i - WW], falls = (y > 0 && (!under || KIND[under] === 3)) || (above && F.layer === 1);
              F.corners.forEach((p, k) => water.vertex(k, (x + p[0]) * 16, y * 16 + (p[1] ? corner(i, p) : 0), (z + p[2]) * 16, f | (k << 3), layer, falls ? 255 : 0, above ? 255 : (part[i] || 8) * 31, 0));
              water.next();
              continue;
            }
            const ao = [0, 0, 0, 0], sk = [0, 0, 0, 0], la = [0, 0, 0, 0];
            for (let k = 0; k < 4; k++) {
              const [a, b, c] = F.side[k], oa = KIND[region[n + a]] === 1, ob = KIND[region[n + b]] === 1, oc = oa && ob ? true : KIND[region[n + c]] === 1;
              ao[k] = oa && ob ? 0 : 3 - oa - ob - oc;
              let s = sky[n], l = lamp[n], m = 1;
              if (!oa) { s += sky[n + a]; l += lamp[n + a]; m++; }
              if (!ob) { s += sky[n + b]; l += lamp[n + b]; m++; }
              if (!oc) { s += sky[n + c]; l += lamp[n + c]; m++; }
              sk[k] = (s / m) * 17;
              la[k] = (Math.max(l / m, LIGHT[id]) ) * 17;
            }
            const turn = ao[0] + ao[2] < ao[1] + ao[3] ? 1 : 0; // Diagonale so legen, dass Schatten in Ecken rund aussehen
            for (let k = 0; k < 4; k++) {
              const c = (k + turn) & 3, p = F.corners[c];
              solid.vertex(k, (x + p[0]) * 16, y * 16 + (p[1] ? 16 : 0), (z + p[2]) * 16, f | (c << 3) | (ok === 4 ? 64 : 0), layer, SHADE[ao[c]], sk[c], la[c]);
            }
            solid.next();
          }
        }
      }
    }
    for (const k of marked) part[k] = 0;
    return { cx, cz, blocks: this.chunk(cx, cz).slice(), light, solid: solid.done(), water: water.done(), low, high: up + 1 };
  }
}
const limitOf = (high) => high * WW;

// ---------- Welt für Spiel und Darstellung ----------

export class VoxelWorld {
  constructor({ seed, edits = {} }) {
    Object.assign(this, { seed, sea: SEA, blocks: BLOCKS, block: BLOCK_IDS, version: 0 });
    this.gen = new WorldGen(seed);
    this.chunks = new Map(); // Schlüssel -> {blocks, light, solid, water, ...}
    this.wanted = new Set();
    this.fresh = []; // neue Netze, holt sich der Renderer
    this.stale = new Map(); // Chunks, deren Netz nach Wasserbewegung neu entsteht (ohne Worker)
    this.flow = new Flow(this);
    this.saved = new VoxelCore(seed, edits).edits; // Änderungen gegenüber der erzeugten Welt
    if (typeof document !== 'undefined' && typeof Worker !== 'undefined') {
      this.worker = new Worker(new URL('./voxel-worker.js', import.meta.url), { type: 'module' });
      this.worker.onmessage = ({ data }) => this.receive(data);
      this.worker.onerror = (e) => console.error('Blockwelt:', e.message);
      this.worker.postMessage({ typ: 'start', seed, edits });
    } else this.core = new VoxelCore(seed, edits);
  }

  dispose() { this.worker?.terminate(); this.disposed = true; }

  receive(c) {
    const key = chunkKey(c.cx, c.cz);
    this.wanted.delete(key);
    if (this.disposed) return;
    const known = this.chunks.has(key), edits = this.saved.get(key) ?? [];
    for (const [i, id] of edits) c.blocks[i] = id; // Änderungen, die unterwegs waren
    this.chunks.set(key, c);
    if (!known) for (const [i, id] of edits) if ((id & 255) === BLOCK_IDS.Wasser) this.flow.wake(c.cx * 16 + (i & 15), i >> 8, c.cz * 16 + ((i >> 4) & 15)); // läuft nach dem Laden weiter
    this.fresh.push(key);
  }

  // Lädt Chunks rund um einen Punkt, die nächsten zuerst.
  stream([x, , z], radius) {
    const cx = Math.floor(x / 16), cz = Math.floor(z / 16);
    if (this.wanted.size < 4) {
      let best = [];
      for (let j = -radius; j <= radius; j++) {
        for (let i = -radius; i <= radius; i++) {
          const d = Math.hypot(i, j), key = chunkKey(cx + i, cz + j);
          if (d <= radius + 0.5 && !this.chunks.has(key) && !this.wanted.has(key)) best.push([d, cx + i, cz + j, key]);
        }
      }
      best = best.sort((a, b) => a[0] - b[0]).slice(0, this.worker ? 5 - this.wanted.size : 1);
      this.complete = !best.length && !this.wanted.size;
      for (const [, i, j, key] of best) this.request(i, j, key);
    }
    if (this.at?.[0] === cx && this.at[1] === cz) return;
    this.at = [cx, cz];
    for (const [key, c] of this.chunks) if (Math.hypot(c.cx - cx, c.cz - cz) > radius + 3) { this.chunks.delete(key); this.fresh.push(key); }
    this.worker?.postMessage({ typ: 'nah', cx, cz, radius: radius + 4 });
    this.core?.forget(cx, cz, radius + 4);
  }

  request(cx, cz, key = chunkKey(cx, cz)) {
    this.wanted.add(key);
    if (this.worker) this.worker.postMessage({ typ: 'lade', cx, cz }); else this.receive(this.core.build(cx, cz));
  }

  loaded(x, z) { return this.chunks.has(chunkKey(Math.floor(x) >> 4, Math.floor(z) >> 4)); }

  // Nummer des Blocks; nicht geladene Bereiche gelten als Urgestein, damit niemand hineinfällt.
  get(x, y, z) {
    if (y >= HEIGHT) return 0;
    const c = y < 0 ? null : this.chunks.get(chunkKey(x >> 4, z >> 4));
    return c ? c.blocks[y * AREA + (z & 15) * CHUNK + (x & 15)] : BLOCK_IDS.Urgestein;
  }

  at3(p) { return this.get(Math.floor(p[0]), Math.floor(p[1]), Math.floor(p[2])); }
  solid(x, y, z) { const k = KIND[this.get(x, y, z)]; return k === 1 || k === 2; }

  // Himmels- und Lampenlicht an einer Stelle, je 0 bis 15.
  lightAt(p) {
    const x = Math.floor(p[0]), y = Math.floor(p[1]), z = Math.floor(p[2]), c = this.chunks.get(chunkKey(x >> 4, z >> 4));
    if (!c || y >= HEIGHT || y < 0) return [15, 0];
    const l = c.light[y * AREA + (z & 15) * CHUNK + (x & 15)];
    return [l >> 4, l & 15];
  }

  // remote: Änderung eines Mitspielers, gilt auch für noch nicht geladene Stellen
  set(x, y, z, id, flow = true, remote = false) {
    if (y < 1 || y >= HEIGHT || (!remote && !this.loaded(x, z))) return false;
    const key = chunkKey(x >> 4, z >> 4), i = y * AREA + (z & 15) * CHUNK + (x & 15), pushed = this.amount(x, y, z), value = id;
    if (!this.saved.has(key)) this.saved.set(key, new Map());
    this.saved.get(key).set(i, id);
    id &= 255; // die Wassermenge steht nur in den Änderungen
    const chunk = this.chunks.get(key);
    if (chunk) chunk.blocks[i] = id;
    this.version++;
    if (this.worker) this.worker.postMessage({ typ: 'setze', x, y, z, id: value });
    else { this.core.set(x, y, z, value); if (this.many) this.stale.set(key, [x, z]); else this.rebuild(x, z); }
    if (!chunk) return true;
    const above = this.get(x, y + 1, z);
    if (KIND[id] !== 1 && KIND[above] === 3) this.set(x, y + 1, z, 0, false); // Pflanzen brauchen Boden
    if (flow) {
      if (pushed && id && id !== BLOCK_IDS.Wasser) this.flow.displace(x, y, z, pushed);
      this.flow.wake(x, y, z);
    }
    return true;
  }

  // Viele Blöcke auf einmal, Netze entstehen erst am Ende: edit((setze) => { setze(x, y, z, nummer); ... })
  edit(work) {
    this.many = true;
    try { work((x, y, z, id, flow = false) => this.set(x, y, z, id, flow)); } finally { this.many = false; this.redraw(); }
  }

  // Füllt einen Quader, beide Ecken eingeschlossen.
  fill([x0, y0, z0], [x1, y1, z1], id) {
    this.edit((set) => { for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) set(x, y, z, id); });
  }

  rebuild(x, z) {
    const cx = x >> 4, cz = z >> 4, all = [];
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (this.chunks.has(chunkKey(cx + i, cz + j)) && (!i && !j || Math.abs((x & 15) - (i > 0 ? 15 : i < 0 ? 0 : x & 15)) + Math.abs((z & 15) - (j > 0 ? 15 : j < 0 ? 0 : z & 15)) < 2)) all.push([cx + i, cz + j]);
    for (const [a, b] of all) this.receive(this.core.build(a, b));
  }

  // Wassermenge einer Stelle, 0 bis 8
  amount(x, y, z) {
    if (this.get(x, y, z) !== BLOCK_IDS.Wasser) return 0;
    return waterAmount(this.saved.get(chunkKey(x >> 4, z >> 4))?.get(y * AREA + (z & 15) * CHUNK + (x & 15)) ?? 0);
  }
  edited(x, y, z) { return !!this.saved.get(chunkKey(x >> 4, z >> 4))?.has(y * AREA + (z & 15) * CHUNK + (x & 15)); }

  // Liegt der Punkt unter der Wasseroberfläche? Teilweise gefüllte Blöcke zählen nur bis zu ihrem Spiegel.
  inWater(p) {
    const x = Math.floor(p[0]), y = Math.floor(p[1]), z = Math.floor(p[2]), n = this.amount(x, y, z);
    return n > 0 && (p[1] - y < n * 0.109 || this.get(x, y + 1, z) === BLOCK_IDS.Wasser);
  }

  // Setzt die Wassermenge, ohne weitere Folgen. Netze entstehen gesammelt in redraw().
  pour(x, y, z, n) {
    const key = chunkKey(x >> 4, z >> 4), i = y * AREA + (z & 15) * CHUNK + (x & 15), value = n > 0 ? waterValue(n) : 0;
    if (!this.saved.has(key)) this.saved.set(key, new Map());
    this.saved.get(key).set(i, value);
    this.chunks.get(key).blocks[i] = value;
    this.version++;
    if (this.worker) this.worker.postMessage({ typ: 'setze', x, y, z, id: value, wasser: true });
    else { this.core.set(x, y, z, value); this.stale.set(key, [x, z]); }
    if (!n && KIND[this.get(x, y + 1, z)] === 3) this.set(x, y + 1, z, 0, false);
  }
  redraw() { for (const [x, z] of this.stale.values()) this.rebuild(x, z); this.stale.clear(); }

  // Wasser bewegt sich, siehe flow.js.
  tick(time) { this.flow.tick(time); }

  // Erster Block auf einem Strahl: {x, y, z, id, normal, distance}
  raycast(o, d, max, plants = true) {
    const p = o.map(Math.floor), s = d.map(Math.sign), t = d.map((v, i) => (v ? (p[i] + (v > 0) - o[i]) / v : Infinity)), dt = d.map((v) => Math.abs(1 / v));
    let normal = [0, 0, 0], distance = 0;
    while (distance <= max) {
      const id = this.get(...p), k = KIND[id];
      if (k === 1 || k === 2 || (plants && k === 3)) return { x: p[0], y: p[1], z: p[2], id, normal, distance };
      const a = t[0] < t[1] ? (t[0] < t[2] ? 0 : 2) : t[1] < t[2] ? 1 : 2;
      distance = t[a];
      p[a] += s[a];
      t[a] += dt[a];
      normal = [0, 0, 0];
      normal[a] = -s[a];
    }
    return null;
  }

  blocked(p, half) {
    for (let y = Math.floor(p[1] - half[1]); y <= Math.floor(p[1] + half[1]); y++) {
      for (let z = Math.floor(p[2] - half[2]); z <= Math.floor(p[2] + half[2]); z++) {
        for (let x = Math.floor(p[0] - half[0]); x <= Math.floor(p[0] + half[0]); x++) if (this.solid(x, y, z)) return true;
      }
    }
    return false;
  }

  // Bewegt einen Kasten und stoppt an Blöcken. Ändert p und v, liefert {ground, wall}.
  move(p, half, v, dt, climb = 0) {
    const hit = { ground: false, wall: false }, steps = Math.max(1, Math.ceil((Math.max(...v.map(Math.abs)) * dt) / 0.35)), e = 1e-4;
    for (let n = 0; n < steps; n++) {
      for (const a of [1, 0, 2]) {
        const old = p[a], move = (v[a] * dt) / steps;
        if (!move) continue;
        p[a] += move;
        if (!this.blocked(p, half)) continue;
        if (a !== 1 && climb && (hit.ground || this.blocked([p[0], p[1] - 0.06, p[2]].map((c, i) => (i === a ? old : c)), half))) { // Stufe hinaufsteigen
          const y = p[1];
          p[1] = Math.floor(p[1] - half[1] + climb + e) + half[1] + e;
          if (p[1] > y && !this.blocked(p, half)) { hit.step = p[1] - y; continue; }
          p[1] = y;
        }
        p[a] = move > 0 ? Math.floor(p[a] + half[a]) - half[a] - e : Math.floor(p[a] - half[a]) + 1 + half[a] + e;
        if (this.blocked(p, half)) p[a] = old;
        if (a === 1 && move < 0) hit.ground = true;
        if (a !== 1) hit.wall = true;
        v[a] = 0;
      }
    }
    return hit;
  }

  color(id) { return layerColor(BLOCKS[id].layers[1]); }

  // Oberster fester Block einer Spalte.
  surface(x, z) {
    let y = HEIGHT - 1;
    while (y > 0 && !this.solid(x, y, z)) y--;
    return y;
  }

  save() {
    const extra = new Map(); // Wasser, das gerade fällt, liegt im Spielstand schon unten
    for (const d of this.flow.drops) {
      let y = d.level, n = d.amount;
      while (this.flow.free(d.x, y - 1, d.z) && y > 1) y--;
      for (; n > 0 && y < HEIGHT; y++) {
        const at = `${d.x},${y},${d.z}`, e = extra.get(at) ?? { x: d.x, y, z: d.z, n: this.amount(d.x, y, d.z), room: this.flow.room(d.x, y, d.z) }, m = Math.min(n, e.room);
        if (!e.room && !e.n) break;
        e.n += m; e.room -= m; n -= m;
        extra.set(at, e);
      }
    }
    const out = Object.fromEntries([...this.saved].map(([k, m]) => [k, [...m].flat()]));
    for (const { x, y, z, n } of extra.values()) (out[chunkKey(x >> 4, z >> 4)] ??= []).push(y * AREA + (z & 15) * CHUNK + (x & 15), waterValue(n)); // spätere Werte gelten
    return out;
  }
}
const BLOCK_IDS = B;

const worlds = new WeakMap();
export function voxelOf(c) {
  let w = worlds.get(c);
  if (!w || w.disposed || w.seed !== c.seed) { w?.dispose(); worlds.set(c, w = new VoxelWorld(c)); }
  return w;
}
export function dropVoxel(c) { worlds.get(c)?.dispose(); worlds.delete(c); }
