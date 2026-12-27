// Auto, Rad und Boot als Modelle aus Code. Maße in Metern, vorn ist -Z.
import { v3 } from './math.js';

const material = (color, metallic, roughness, extra = {}) => ({ positions: [], normals: [], uvs: null, indices: [], color, metallic, roughness, emissive: [0, 0, 0], fixed: true, ...extra });

function finish(m) { // weiche Normalen
  const n = new Array(m.positions.length).fill(0), at = (i) => m.positions.slice(i * 3, i * 3 + 3);
  for (let i = 0; i < m.indices.length; i += 3) {
    const [a, b, c] = m.indices.slice(i, i + 3), f = v3.cross(v3.sub(at(b), at(a)), v3.sub(at(c), at(a)));
    for (const v of [a, b, c]) for (let k = 0; k < 3; k++) n[v * 3 + k] += f[k];
  }
  for (let i = 0; i < n.length; i += 3) m.normals.push(...v3.norm(n.slice(i, i + 3)));
  return m;
}

// Körper aus Querschnitten {z, y0, y1, w0, w1}: unten y0 mit halber Breite w0, oben y1 mit w1. power: Eckigkeit.
function loft(m, sections, { x = 0, power = 0.35, seg = 24 } = {}) {
  const base = m.positions.length / 3, bend = (v) => Math.sign(v) * Math.abs(v) ** power;
  for (const { z, y0, y1, w0, w1 } of sections) {
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2, t = (bend(Math.sin(a)) + 1) / 2;
      m.positions.push(x + bend(Math.cos(a)) * (w0 + (w1 - w0) * t), y0 + (y1 - y0) * t, z);
    }
  }
  for (let j = 0; j < sections.length - 1; j++) {
    for (let i = 0; i < seg; i++) {
      const a = base + j * seg + i, b = base + j * seg + ((i + 1) % seg);
      m.indices.push(a, a + seg, b, b, a + seg, b + seg);
    }
  }
  [[0, 1], [sections.length - 1, -1]].forEach(([j, dir]) => { // Deckel
    const { z, y0, y1 } = sections[j], c = m.positions.length / 3;
    m.positions.push(x, (y0 + y1) / 2, z);
    for (let i = 0; i < seg; i++) {
      const a = base + j * seg + i, b = base + j * seg + ((i + 1) % seg);
      m.indices.push(...(dir > 0 ? [c, a, b] : [c, b, a]));
    }
  });
}

function spin(m, profile, seg = 28) { // Drehkörper um die X-Achse: [x, Radius]
  const base = m.positions.length / 3;
  for (const [x, r] of profile) for (let i = 0; i < seg; i++) { const a = (i / seg) * Math.PI * 2; m.positions.push(x, r * Math.cos(a), r * Math.sin(a)); }
  for (let j = 0; j < profile.length - 1; j++) {
    for (let i = 0; i < seg; i++) {
      const a = base + j * seg + i, b = base + j * seg + ((i + 1) % seg);
      m.indices.push(a, b, a + seg, b, b + seg, a + seg);
    }
  }
}

const s = (z, y0, y1, w0, w1 = w0) => ({ z, y0, y1, w0, w1 });

export const VEHICLES = {
  car() {
    const paint = material([1, 1, 1], 0.35, 0.22, { fixed: false }), glass = material([0.05, 0.07, 0.09], 0.4, 0.06), dark = material([0.06, 0.06, 0.07], 0.1, 0.6);
    const front = material([1, 1, 0.95], 0, 0.2, { emissive: [2.2, 2.1, 1.8] }), rear = material([0.8, 0.05, 0.03], 0, 0.3, { emissive: [1.4, 0.04, 0.02] }), chrome = material([0.8, 0.82, 0.85], 1, 0.15);
    loft(paint, [s(-2.12, -0.12, 0.18, 0.7), s(-2.05, -0.2, 0.3, 0.82), s(-1.5, -0.22, 0.42, 0.92, 0.86), s(-0.75, -0.22, 0.52, 0.94, 0.88), s(0.8, -0.22, 0.54, 0.94, 0.88), s(1.7, -0.2, 0.53, 0.93, 0.85), s(2.05, -0.14, 0.45, 0.86, 0.8), s(2.13, -0.05, 0.36, 0.76)]);
    loft(glass, [s(-0.95, 0.42, 0.5, 0.78, 0.72), s(-0.25, 0.42, 0.93, 0.83, 0.66), s(0.75, 0.42, 0.96, 0.83, 0.66), s(1.6, 0.42, 0.56, 0.78, 0.7)]);
    loft(paint, [s(-0.24, 0.92, 0.965, 0.66, 0.6), s(0.2, 0.94, 1.0, 0.67, 0.62), s(0.78, 0.94, 0.99, 0.66, 0.6)]);
    loft(dark, [s(-2.17, -0.26, -0.02, 0.72), s(-2.0, -0.28, -0.04, 0.9), s(2.0, -0.28, -0.04, 0.9), s(2.18, -0.24, 0, 0.74)]);
    for (const x of [-0.62, 0.62]) {
      loft(front, [s(-2.14, 0.1, 0.22, 0.17), s(-2.0, 0.08, 0.26, 0.2)], { x, seg: 16 });
      loft(rear, [s(2.0, 0.2, 0.34, 0.2), s(2.15, 0.22, 0.32, 0.17)], { x, seg: 16 });
      loft(paint, [s(-0.72, 0.5, 0.63, 0.09), s(-0.58, 0.49, 0.64, 0.1)], { x: x * 1.62, seg: 12 });
      loft(chrome, [s(2.05, -0.2, -0.12, 0.05), s(2.24, -0.2, -0.12, 0.05)], { x, seg: 12, power: 1 });
    }
    loft(chrome, [s(-2.18, 0.0, 0.05, 0.36), s(-2.05, 0.0, 0.05, 0.4)], { seg: 12 });
    return [paint, glass, dark, front, rear, chrome].map(finish);
  },
  wheel() {
    const tire = material([0.045, 0.045, 0.05], 0, 0.9), rim = material([0.7, 0.72, 0.76], 1, 0.25);
    spin(tire, [[-0.11, 0.22], [-0.125, 0.3], [-0.1, 0.345], [-0.05, 0.36], [0.05, 0.36], [0.1, 0.345], [0.125, 0.3], [0.11, 0.22]]);
    spin(rim, [[-0.1, 0.001], [-0.1, 0.05], [-0.075, 0.06], [-0.07, 0.17], [-0.105, 0.225], [0.105, 0.225], [0.07, 0.17], [0.075, 0.06], [0.1, 0.05], [0.1, 0.001]], 10);
    return [tire, rim].map(finish);
  },
  blaster() { // Länge etwa 1, leuchtende Kammer in Objektfarbe
    const body = material([0.2, 0.22, 0.27], 0.6, 0.35), light = material([0.92, 0.94, 0.96], 0.2, 0.3), glow = material([1, 1, 1], 0.2, 0.2, { fixed: false });
    loft(body, [s(-0.2, -0.05, 0.06, 0.035), s(-0.15, -0.07, 0.09, 0.05), s(0.25, -0.08, 0.1, 0.055), s(0.32, -0.05, 0.08, 0.045)]);
    loft(light, [s(-0.72, -0.012, 0.045, 0.024), s(-0.18, -0.018, 0.055, 0.03)], { power: 1 });
    loft(light, [s(0.28, -0.04, 0.06, 0.028), s(0.55, -0.12, 0.05, 0.035), s(0.6, -0.12, 0.05, 0.03)]);
    loft(body, [s(0.08, -0.26, -0.04, 0.026), s(0.18, -0.28, -0.04, 0.028)]);
    loft(glow, [s(-0.14, 0.09, 0.14, 0.022), s(0.16, 0.09, 0.14, 0.026)], { power: 0.7 });
    loft(glow, [s(-0.76, -0.02, 0.053, 0.034), s(-0.7, -0.02, 0.053, 0.034)], { power: 1 });
    return [body, light, glow].map(finish);
  },
  glider() { // gebogener Schirm, 5 m Spannweite
    const cloth = material([1, 1, 1], 0, 0.6, { fixed: false }), frame = material([0.15, 0.16, 0.2], 0.5, 0.4);
    const N = 16, base = [];
    for (let k = 0; k <= N; k++) {
      const u = (k / N) * 2 - 1, x = u * 2.5, y = 1.5 - u * u * 0.85, c = 0.75 * Math.sqrt(1 - u * u * 0.8);
      base.push([x, y, c]);
    }
    for (const top of [1, -1]) {
      const o = cloth.positions.length / 3;
      base.forEach(([x, y, c]) => [[-c, 0], [-c * 0.4, 0.16], [c * 0.4, 0.13], [c, 0]].forEach(([z, h]) => cloth.positions.push(x, y + h + top * 0.012, z)));
      for (let k = 0; k < N; k++) for (let i = 0; i < 3; i++) {
        const a = o + k * 4 + i, b = a + 4;
        cloth.indices.push(...(top > 0 ? [a, a + 1, b, b, a + 1, b + 1] : [a, b, a + 1, b, b + 1, a + 1]));
      }
    }
    for (const x of [-0.42, 0.42]) loft(frame, [s(-0.02, -0.05, 1.5, 0.018), s(0.02, -0.05, 1.5, 0.018)], { x, seg: 8 });
    return [cloth, frame].map(finish);
  },
  boat() {
    const hull = material([1, 1, 1], 0.1, 0.3, { fixed: false }), wood = material([0.5, 0.32, 0.18], 0, 0.55), glass = material([0.1, 0.16, 0.2], 0.4, 0.06), metal = material([0.25, 0.26, 0.28], 0.8, 0.35);
    loft(hull, [s(-2.7, 0.3, 0.52, 0.03), s(-2.3, 0.02, 0.52, 0.12, 0.42), s(-1.5, -0.24, 0.5, 0.3, 0.8), s(-0.3, -0.34, 0.47, 0.5, 0.98), s(1.4, -0.34, 0.46, 0.6, 1.0), s(2.3, -0.3, 0.46, 0.6, 0.95)], { power: 0.6 });
    loft(wood, [s(-1.9, 0.48, 0.55, 0.4, 0.42), s(-0.3, 0.47, 0.53, 0.84), s(2.2, 0.46, 0.52, 0.86)], { seg: 16 });
    loft(glass, [s(-0.9, 0.5, 0.58, 0.6, 0.5), s(-0.55, 0.5, 0.98, 0.72, 0.6), s(-0.5, 0.5, 0.98, 0.72, 0.6)], { seg: 16 });
    loft(wood, [s(0.35, 0.5, 0.8, 0.6), s(0.95, 0.5, 0.8, 0.6)], { seg: 16 });
    loft(metal, [s(2.2, 0.1, 0.95, 0.2), s(2.65, 0.0, 0.9, 0.18)], { seg: 16 });
    return [hull, wood, glass, metal].map(finish);
  },
};
