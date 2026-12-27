// Bäume, Palmen, Büsche und Felsen aus Code. Alle passen in den Würfel von -0,5 bis 0,5.
import { v3 } from './math.js';
import { noise2, random } from './terrain.js';

const part = (color, roughness, sway = 0) => ({ positions: [], normals: [], uvs: null, indices: [], color, metallic: 0, roughness, emissive: [0, 0, 0], sway });

function triangle(m, a, b, c, n = null) {
  const f = n ?? v3.norm(v3.cross(v3.sub(b, a), v3.sub(c, a)));
  for (const p of [a, b, c]) { m.indices.push(m.positions.length / 3); m.positions.push(...p); m.normals.push(...f); }
}

// Ast oder Stamm entlang von Punkten {p, r}, von unten nach oben.
function trunk(m, points, seg = 9) {
  const base = m.positions.length / 3;
  for (const { p, r } of points) {
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      m.positions.push(p[0] + r * Math.cos(a), p[1], p[2] + r * Math.sin(a));
      m.normals.push(Math.cos(a), 0, Math.sin(a));
    }
  }
  for (let j = 0; j < points.length - 1; j++) {
    for (let i = 0; i < seg; i++) {
      const a = base + j * seg + i, b = base + j * seg + ((i + 1) % seg);
      m.indices.push(a, a + seg, b, b, a + seg, b + seg);
    }
  }
}

// Laub: viele kleine Blätter auf Kugelschalen, Normalen zeigen nach außen (weiches Licht).
function leaves(m, blobs, count, size, rand) {
  const total = blobs.reduce((s, b) => s + b.r * b.r, 0);
  const dir = () => { const y = rand() * 2 - 1, a = rand() * Math.PI * 2, r = Math.sqrt(1 - y * y); return [r * Math.cos(a), y, r * Math.sin(a)]; };
  for (const { c, r } of blobs) {
    for (let i = Math.round((count * r * r) / total); i > 0; i--) {
      const u = dir(), p = v3.addScaled(c, v3.mul(u, [1, 0.8, 1]), r * (0.72 + 0.33 * rand()));
      const a = v3.norm(v3.cross(v3.lerp(u, dir(), 0.45), dir())), b = v3.norm(v3.cross(a, v3.lerp(u, dir(), 0.4)));
      const s = size * (0.7 + 0.6 * rand()), n = v3.norm(v3.add(u, [0, 0.35, 0]));
      const [p0, p1, p2, p3] = [v3.addScaled(p, a, s), v3.addScaled(p, b, s * 0.55), v3.addScaled(p, a, -s), v3.addScaled(p, b, -s * 0.55)];
      triangle(m, p0, p1, p2, n);
      triangle(m, p0, p2, p3, n);
    }
  }
}

function lump(m, { c, r }, flatY = 0.8, rough = 0, seed = 1, rows = 7, seg = 10) {
  const at = (j, i) => {
    const b = -Math.PI / 2 + (j / rows) * Math.PI, a = ((i % seg) / seg) * Math.PI * 2;
    const u = [Math.cos(b) * Math.cos(a), Math.sin(b), Math.cos(b) * Math.sin(a)];
    const k = r * (1 + (noise2(u[0] * 1.7 + u[1] * 2.3 + 9, u[2] * 1.7 - u[1] + 9, seed) - 0.5) * rough);
    return v3.add(c, [u[0] * k, u[1] * k * flatY, u[2] * k]);
  };
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < seg; i++) {
      const [a, b, d, e] = [at(j, i), at(j + 1, i), at(j, i + 1), at(j + 1, i + 1)];
      if (j) triangle(m, a, b, d);
      if (j < rows - 1) triangle(m, d, b, e);
    }
  }
}

export const NATURE = {
  tree() {
    const rand = random(11), bark = part([0.36, 0.27, 0.2], 0.95), core = part([0.2, 0.33, 0.12], 1, 0.02), leaf = part([0.42, 0.62, 0.22], 0.75, 0.02);
    trunk(bark, [{ p: [0, -0.52, 0], r: 0.055 }, { p: [0, -0.44, 0], r: 0.034 }, { p: [0.01, -0.2, 0.01], r: 0.026 }, { p: [0, 0.1, 0], r: 0.016 }, { p: [0, 0.3, 0], r: 0.004 }]);
    trunk(bark, [{ p: [0.01, -0.2, 0.01], r: 0.016 }, { p: [0.14, 0.02, 0.05], r: 0.009 }]);
    trunk(bark, [{ p: [0.005, -0.12, 0.005], r: 0.015 }, { p: [-0.14, 0.05, -0.08], r: 0.008 }]);
    const blobs = [{ c: [0, 0.25, 0], r: 0.24 }, { c: [0.19, 0.07, 0.07], r: 0.19 }, { c: [-0.17, 0.09, -0.1], r: 0.2 }, { c: [-0.07, 0.05, 0.2], r: 0.17 }, { c: [0.08, 0.1, -0.2], r: 0.17 }];
    for (const b of blobs) lump(core, { c: b.c, r: b.r * 0.78 }, 0.8, 0.3, 3, 5, 8);
    leaves(leaf, blobs, 1500, 0.024, rand);
    return [bark, core, leaf];
  },
  pine() {
    const rand = random(5), bark = part([0.3, 0.21, 0.15], 0.95), leaf = part([0.2, 0.4, 0.21], 0.8, 0.012);
    trunk(bark, [{ p: [0, -0.52, 0], r: 0.035 }, { p: [0, -0.4, 0], r: 0.022 }, { p: [0, 0.45, 0], r: 0.003 }]);
    for (let l = 0; l < 13; l++) { // Astkränze mit hängenden Zweigen
      const y = -0.33 + l * 0.063, r = 0.25 * (1 - l / 13.5) + 0.02, count = 13 - Math.floor(l / 2);
      for (let i = 0; i < count; i++) {
        const a = ((i + rand() * 0.6) / count) * Math.PI * 2 + l, d = [Math.cos(a), 0, Math.sin(a)], side = [-d[2], 0, d[0]], len = r * (0.8 + 0.35 * rand());
        const root = [0, y + 0.055, 0], mid = v3.add(v3.scale(d, len * 0.6), [0, y + 0.02, 0]), tip = v3.add(v3.scale(d, len), [0, y - 0.035 - 0.02 * rand(), 0]);
        const w = len * 0.36, n = v3.norm(v3.add(d, [0, 0.9, 0]));
        for (const s of [1, -1]) {
          const edge = v3.add(v3.addScaled(mid, side, w * s), [0, -0.03, 0]);
          triangle(leaf, root, edge, mid, v3.norm(v3.addScaled(n, side, 0.4 * s)));
          triangle(leaf, mid, edge, tip, v3.norm(v3.addScaled(n, side, 0.4 * s)));
        }
      }
    }
    return [bark, leaf];
  },
  palm() {
    const rand = random(8), bark = part([0.5, 0.4, 0.28], 0.95), leaf = part([0.36, 0.52, 0.17], 0.6, 0.02), nut = part([0.3, 0.2, 0.1], 0.7);
    const bow = (t) => [0.16 * t * t - 0.05, -0.52 + 0.82 * t, 0.03 * Math.sin(t * 3)];
    trunk(bark, Array.from({ length: 15 }, (_, i) => ({ p: bow(i / 14), r: 0.03 - 0.013 * (i / 14) + (i % 2 ? 0.002 : 0) + (i ? 0 : 0.014) })));
    const top = bow(1);
    for (let f = 0; f < 13; f++) {
      const a = (f / 13) * Math.PI * 2 + rand() * 0.3, d = [Math.cos(a), 0, Math.sin(a)], side = [-d[2], 0, d[0]], len = 0.3 + 0.08 * rand(), lift = 0.12 + 0.16 * rand();
      const at = (t) => v3.add(top, [d[0] * len * t, lift * Math.sin(t * 2.2) - 0.24 * t * t, d[2] * len * t]);
      for (let i = 0; i < 15; i++) {
        const t = 0.08 + (i / 15) * 0.9, p = at(t), q = at(t + 0.055), w = 0.115 * Math.sin(Math.min(1, t * 1.15 + 0.12) * Math.PI) + 0.012;
        for (const s of [1, -1]) {
          const tip = v3.add(v3.addScaled(v3.addScaled(p, side, w * s), d, 0.045), [0, -0.05 - 0.3 * w, 0]);
          triangle(leaf, p, q, tip, v3.norm(v3.add([d[0] * 0.3, 1, d[2] * 0.3], v3.scale(side, 0.45 * s))));
        }
      }
    }
    for (const [x, z] of [[0.025, 0], [-0.015, 0.022], [-0.012, -0.022]]) lump(nut, { c: v3.add(top, [x, -0.02, z]), r: 0.018 }, 1, 0, 1, 5, 8);
    return [bark, leaf, nut];
  },
  bush() {
    const core = part([0.2, 0.31, 0.12], 1, 0.02), leaf = part([0.42, 0.58, 0.23], 0.75, 0.03);
    const blobs = [{ c: [0, -0.15, 0], r: 0.33 }, { c: [0.22, -0.25, 0.1], r: 0.24 }, { c: [-0.2, -0.27, -0.12], r: 0.25 }];
    for (const b of blobs) lump(core, { c: b.c, r: b.r * 0.75 }, 0.8, 0.3, 4, 5, 8);
    leaves(leaf, blobs, 620, 0.045, random(21));
    return [core, leaf];
  },
  rock() {
    const stone = part([0.46, 0.45, 0.43], 0.9);
    lump(stone, { c: [0, 0, 0], r: 0.5 }, 0.8, 0.75, 7, 9, 13);
    return [stone];
  },
};
