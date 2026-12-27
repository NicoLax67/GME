// Grundformen, alle mit Durchmesser/Kantenlänge 1 um den Ursprung.
import { v3 } from './math.js';

const TAU = Math.PI * 2;

// Rotationskörper aus Profilpunkten {r, y, n:[nr, ny]}, von unten nach oben.
function lathe(profile, seg = 32) {
  const positions = [], normals = [], uvs = [], indices = [];
  profile.forEach(({ r, y, n }, j) => {
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * TAU, c = Math.cos(a), s = Math.sin(a);
      positions.push(r * c, y, r * s);
      normals.push(n[0] * c, n[1], n[0] * s);
      uvs.push(i / seg, 1 - j / (profile.length - 1));
    }
  });
  const w = seg + 1;
  for (let j = 0; j < profile.length - 1; j++) {
    for (let i = 0; i < seg; i++) {
      const a = j * w + i, b = a + w;
      indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  return { positions, normals, uvs, indices };
}

function flat(triangles) {
  const positions = [], normals = [], uvs = [], indices = [];
  for (const [a, b, c] of triangles) {
    const n = v3.norm(v3.cross(v3.sub(b, a), v3.sub(c, a)));
    for (const p of [a, b, c]) {
      indices.push(positions.length / 3);
      positions.push(...p);
      normals.push(...n);
      uvs.push(p[0] + 0.5, p[1] + 0.5);
    }
  }
  return { positions, normals, uvs, indices };
}

function box() {
  const positions = [], normals = [], uvs = [], indices = [];
  for (let axis = 0; axis < 3; axis++) {
    for (const s of [1, -1]) {
      const n = [0, 0, 0], u = [0, 0, 0], v = [0, 0, 0];
      n[axis] = s; u[(axis + 1) % 3] = s; v[(axis + 2) % 3] = 1;
      const base = positions.length / 3;
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        for (let k = 0; k < 3; k++) positions.push((n[k] + u[k] * a + v[k] * b) / 2);
        normals.push(...n);
        uvs.push((a + 1) / 2, (1 - b) / 2);
      }
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  return { positions, normals, uvs, indices };
}

function arc(from, to, steps, r, cy = 0) {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const a = from + ((to - from) * i) / steps, c = Math.cos(a), s = Math.sin(a);
    return { r: Math.max(0, r * c), y: cy + r * s, n: [c, s] };
  });
}

function torus(R = 0.4, r = 0.1, seg = 48, ring = 18) {
  const positions = [], normals = [], uvs = [], indices = [];
  for (let j = 0; j <= ring; j++) {
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * TAU, b = (j / ring) * TAU;
      const n = [Math.cos(a) * Math.cos(b), Math.sin(a) * Math.cos(b), Math.sin(b)];
      positions.push(Math.cos(a) * R + n[0] * r, Math.sin(a) * R + n[1] * r, n[2] * r);
      normals.push(...n);
      uvs.push(i / seg, j / ring);
      if (i < seg && j < ring) {
        const p = j * (seg + 1) + i, q = p + seg + 1;
        indices.push(p, p + 1, q, p + 1, q + 1, q);
      }
    }
  }
  return { positions, normals, uvs, indices };
}

function crystal() {
  const top = [0, 0.5, 0], bottom = [0, -0.5, 0], tris = [];
  const ring = Array.from({ length: 6 }, (_, i) => {
    const a = (i / 6) * TAU;
    return [Math.cos(a) * 0.3, 0.08, Math.sin(a) * 0.3];
  });
  ring.forEach((p, i) => {
    const q = ring[(i + 1) % 6];
    tris.push([top, q, p], [bottom, p, q]);
  });
  return flat(tris);
}

const H = Math.PI / 2;
export const SHAPES = {
  box,
  sphere: () => lathe(arc(-H, H, 24, 0.5), 40),
  cylinder: () => lathe([
    { r: 0, y: -0.5, n: [0, -1] }, { r: 0.5, y: -0.5, n: [0, -1] },
    { r: 0.5, y: -0.5, n: [1, 0] }, { r: 0.5, y: 0.5, n: [1, 0] },
    { r: 0.5, y: 0.5, n: [0, 1] }, { r: 0, y: 0.5, n: [0, 1] },
  ], 40),
  cone: () => lathe([
    { r: 0, y: -0.5, n: [0, -1] }, { r: 0.5, y: -0.5, n: [0, -1] },
    { r: 0.5, y: -0.5, n: [0.894, 0.447] }, { r: 0, y: 0.5, n: [0.894, 0.447] },
  ], 40),
  capsule: () => lathe([...arc(-H, 0, 10, 0.25, -0.25), ...arc(0, H, 10, 0.25, 0.25)], 32),
  torus: () => torus(),
  crystal,
  // Offener Zylindermantel, von innen und außen sichtbar
  mantle: () => {
    const out = lathe([{ r: 0.5, y: -0.5, n: [1, 0] }, { r: 0.5, y: 0.5, n: [1, 0] }], 96), n = out.positions.length / 3, tris = [...out.indices];
    out.positions.push(...out.positions);
    out.normals.push(...out.normals.map((v) => -v));
    out.uvs.push(...out.uvs);
    for (let i = 0; i < tris.length; i += 3) out.indices.push(tris[i] + n, tris[i + 2] + n, tris[i + 1] + n);
    return out;
  },
};

export function boundsOf(positions) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  let radius = 0;
  for (let i = 0; i < positions.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], positions[i + k]);
      max[k] = Math.max(max[k], positions[i + k]);
    }
    radius = Math.max(radius, Math.hypot(positions[i], positions[i + 1], positions[i + 2]));
  }
  return { min, max, radius };
}
