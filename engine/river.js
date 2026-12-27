// Fließendes Wasser: ein Fluss folgt einer Linie bergab, gräbt sein Bett ins Gelände
// und stürzt an Stufen als Wasserfall hinunter.
import { clamp, lerp, v3 } from './math.js';

export const RIVER = { points: [], width: 6, depth: 1.1, speed: 2.2, step: 4 }; // step: Höhe der Wasserfälle, 0 = keine
const SPACING = 0.5, CELL = 4;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// Gleichmäßig verteilte Punkte auf einer weichen Kurve durch alle Stützpunkte.
function curve(points) {
  const at = (i) => points[clamp(i, 0, points.length - 1)], dense = [];
  for (let i = 0; i < points.length - 1; i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let k = 0; k < 24; k++) {
      const t = k / 24;
      dense.push([0, 1].map((n) => 0.5 * (2 * b[n] + (c[n] - a[n]) * t + (2 * a[n] - 5 * b[n] + 4 * c[n] - d[n]) * t * t + (3 * b[n] - a[n] - 3 * c[n] + d[n]) * t ** 3)));
    }
  }
  dense.push(points.at(-1));
  const out = [dense[0]];
  let need = SPACING;
  for (let i = 1; i < dense.length; i++) {
    let p = dense[i - 1];
    for (let l = Math.hypot(dense[i][0] - p[0], dense[i][1] - p[1]); l >= need; l = Math.hypot(dense[i][0] - p[0], dense[i][1] - p[1])) {
      p = [lerp(p[0], dense[i][0], need / l), lerp(p[1], dense[i][1], need / l)];
      out.push(p);
      need = SPACING;
    }
    need -= Math.hypot(dense[i][0] - p[0], dense[i][1] - p[1]);
  }
  return out;
}

export class River {
  constructor(def, groundAt) {
    Object.assign(this, RIVER, def);
    this.half = Math.max(1, this.width) / 2;
    let path = this.points.length > 1 ? curve(this.points) : [];
    const sea = path.findIndex(([x, z]) => groundAt(x, z) < -1.2); // im Meer aufhören
    if (sea > 10) path = path.slice(0, sea);
    // Wasserspiegel: folgt dem Gelände, steigt nie an, endet frühestens auf Meereshöhe.
    let level = Infinity;
    const natural = path.map(([x, z]) => {
      const low = Math.min(...[-1, 0, 1].map((s) => groundAt(x + s * this.half, z + s * this.half)), groundAt(x, z));
      return (level = Math.min(level, Math.max(0, low - 0.35)));
    });
    this.falls = [];
    let current = natural[0] ?? 0;
    this.samples = path.map(([x, z], i) => {
      const n = path[Math.min(i + 1, path.length - 1)], p = path[Math.max(i - 1, 0)], l = Math.hypot(n[0] - p[0], n[1] - p[1]) || 1;
      if (this.step > 0) { // Höhe halten, bis sich genug Gefälle für eine Stufe angesammelt hat
        const rest = natural.at(-1), drop = current - natural[i];
        if (drop >= this.step || (i === path.length - 1 && drop > 0)) current = natural[i];
        else if (natural[i] - rest < this.step * 0.5 && drop > 0) current = Math.max(natural[i], current - 0.06);
        else current = Math.max(natural[i], current - 0.004);
      } else current = natural[i];
      return { x, z, y: current, dx: (n[0] - p[0]) / l, dz: (n[1] - p[1]) / l, s: i * SPACING, foam: 0 };
    });
    for (let i = 1; i < this.samples.length; i++) {
      const drop = this.samples[i - 1].y - this.samples[i].y;
      if (drop < 0.8) continue;
      const low = this.samples[i].y; // Sturz über drei Abschnitte biegen
      [[0, 0.12], [1, 0.45]].forEach(([k, f]) => { if (this.samples[i + k]) this.samples[i + k].y = low + drop * (1 - f); });
      const foot = this.samples[Math.min(i + 3, this.samples.length - 1)];
      this.falls.push({ position: [foot.x, low, foot.z], drop, side: [-foot.dz, 0, foot.dx], half: this.half });
      for (let k = 0; k < 26 && this.samples[i + k]; k++) this.samples[i + k].foam = Math.max(this.samples[i + k].foam, 1 - Math.max(0, k - 4) / 22);
      i += 2;
    }
    this.grid = new Map();
    this.samples.forEach((p, i) => {
      const key = `${Math.floor(p.x / CELL)},${Math.floor(p.z / CELL)}`;
      if (!this.grid.has(key)) this.grid.set(key, []);
      this.grid.get(key).push(i);
    });
  }

  // Nächster Punkt der Mittellinie: {i, d} oder null.
  nearest(x, z, range) {
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL), r = Math.ceil(range / CELL);
    let best = null;
    for (let j = -r; j <= r; j++) {
      for (let k = -r; k <= r; k++) {
        for (const i of this.grid.get(`${cx + k},${cz + j}`) ?? []) {
          const p = this.samples[i], d = Math.hypot(p.x - x, p.z - z);
          if (d <= range && (!best || d < best.d)) best = { i, d };
        }
      }
    }
    return best;
  }

  // Wasser an dieser Stelle: {y, flow} oder null.
  at(x, z) {
    const n = this.nearest(x, z, this.half);
    if (!n) return null;
    const p = this.samples[n.i];
    return { y: p.y, flow: [p.dx * this.speed, 0, p.dz * this.speed] };
  }

  // Gräbt Bett und Ufer ins Höhenfeld. wet merkt sich die Nähe zum Wasser für die Bodenfarbe.
  carve(heights, wet, w, cell, halfSize) {
    const reach = this.half * 2 + 5, seen = new Map();
    for (let i = 0; i < this.samples.length; i += 2) {
      const p = this.samples[i], at = (v) => clamp(Math.round((v + halfSize) / cell), 0, w - 1);
      for (let b = at(p.z - reach); b <= at(p.z + reach); b++) {
        for (let a = at(p.x - reach); a <= at(p.x + reach); a++) {
          const d = Math.hypot(a * cell - halfSize - p.x, b * cell - halfSize - p.z), k = b * w + a, old = seen.get(k);
          if (d < reach && (!old || d < old.d)) seen.set(k, { d, i });
        }
      }
    }
    for (const [k, { d, i }] of seen) {
      // Das Bett fällt kurz vor der Kante ab, damit das Wasser frei über sie hinausschießt.
      const ahead = this.samples[Math.min(i + 5, this.samples.length - 1)].y, y = Math.min(this.samples[i].y, ahead);
      const f = d / this.half, bed = f < 1 ? y - this.depth * (1 - f ** 4) - 0.05 : y + Math.min(0.45, (f - 1) * 0.9);
      const shaped = lerp(bed, heights[k], smooth(this.half * 1.25, reach, d));
      heights[k] = y < 0.4 ? Math.min(shaped, heights[k]) : shaped; // an der Mündung keine Dämme aufschütten
      wet[k] = Math.max(wet[k], 1 - smooth(this.half * 0.95, this.half * 1.35 + 0.8, d));
    }
  }

  // Band aus Vierecken. "Normalen" enthalten Fließrichtung und Schaum, uv die Lage quer und längs in Metern.
  mesh() {
    const positions = [], normals = [], uvs = [], indices = [], N = 8, half = this.half * 1.12;
    this.samples.forEach((p, i) => {
      for (let k = 0; k <= N; k++) {
        const o = ((k / N) * 2 - 1) * half;
        positions.push(p.x - p.dz * o, p.y, p.z + p.dx * o);
        normals.push(p.dx, p.foam, p.dz);
        uvs.push(o, p.s);
        if (k < N && i < this.samples.length - 1) {
          const a = i * (N + 1) + k, b = a + N + 1;
          indices.push(a, a + 1, b, a + 1, b + 1, b);
        }
      }
    });
    return { positions, normals, uvs, indices };
  }
}

// Gischt am Fuß der Wasserfälle.
export function emitSpray(particles, river, origin, dt) {
  for (const f of river.falls) {
    f.debt = (f.debt ?? 0) + dt * Math.min(90, 14 * f.drop);
    for (; f.debt >= 1; f.debt--) {
      const p = v3.add(origin, v3.addScaled(f.position, f.side, (Math.random() * 2 - 1) * f.half));
      particles.emit(p, { count: 1, speed: 1.2 + f.drop * 0.25, spread: 0.55, lifetime: 1.5, size: 0.28 + 0.06 * f.drop, gravity: -2.5, color: [0.75, 0.88, 1], brightness: 0.1 });
    }
  }
}
