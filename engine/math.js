// Vektoren sind [x,y,z], Quaternionen [x,y,z,w], Matrizen spaltenweise Float32Array(16).
export const DEG = Math.PI / 180;
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;

export const v3 = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a, b) => [a[0] * b[0], a[1] * b[1], a[2] * b[2]],
  scale: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  addScaled: (a, b, s) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: (a) => Math.hypot(a[0], a[1], a[2]),
  dist: (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]),
  norm: (a) => {
    const l = Math.hypot(a[0], a[1], a[2]);
    return l > 1e-12 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0];
  },
  lerp: (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)],
};

export const quat = {
  mul: (a, b) => [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ],
  conj: (q) => [-q[0], -q[1], -q[2], q[3]],
  norm: (q) => {
    const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
    return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
  },
  axisAngle: (axis, rad) => {
    const s = Math.sin(rad / 2);
    return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(rad / 2)];
  },
  rotate: (q, v) => {
    const [x, y, z, w] = q;
    const tx = 2 * (y * v[2] - z * v[1]);
    const ty = 2 * (z * v[0] - x * v[2]);
    const tz = 2 * (x * v[1] - y * v[0]);
    return [
      v[0] + w * tx + y * tz - z * ty,
      v[1] + w * ty + z * tx - x * tz,
      v[2] + w * tz + x * ty - y * tx,
    ];
  },
  nlerp: (a, b, t) => {
    const s = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1;
    return quat.norm([
      lerp(a[0], b[0] * s, t), lerp(a[1], b[1] * s, t),
      lerp(a[2], b[2] * s, t), lerp(a[3], b[3] * s, t),
    ]);
  },
  // Euler in Grad, Reihenfolge Y * X * Z.
  fromEuler: (e) => quat.mul(
    quat.mul(quat.axisAngle([0, 1, 0], e[1] * DEG), quat.axisAngle([1, 0, 0], e[0] * DEG)),
    quat.axisAngle([0, 0, 1], e[2] * DEG),
  ),
  toEuler: (q) => {
    const [x, y, z, w] = q;
    const sx = clamp(2 * (w * x - y * z), -1, 1);
    if (Math.abs(sx) > 0.99999) {
      return [Math.asin(sx) / DEG, Math.atan2(-2 * (x * z - w * y), 1 - 2 * (y * y + z * z)) / DEG, 0];
    }
    return [
      Math.asin(sx) / DEG,
      Math.atan2(2 * (x * z + w * y), 1 - 2 * (x * x + y * y)) / DEG,
      Math.atan2(2 * (x * y + w * z), 1 - 2 * (x * x + z * z)) / DEG,
    ];
  },
  // Blickrichtung ist -Z.
  look: (dir) => {
    const d = v3.norm(dir);
    return quat.fromEuler([Math.asin(clamp(d[1], -1, 1)) / DEG, Math.atan2(-d[0], -d[2]) / DEG, 0]);
  },
};

export const mat4 = {
  create: () => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
  compose: (out, p, q, s) => {
    const [x, y, z, w] = q;
    out[0] = (1 - 2 * (y * y + z * z)) * s[0];
    out[1] = 2 * (x * y + w * z) * s[0];
    out[2] = 2 * (x * z - w * y) * s[0];
    out[3] = 0;
    out[4] = 2 * (x * y - w * z) * s[1];
    out[5] = (1 - 2 * (x * x + z * z)) * s[1];
    out[6] = 2 * (y * z + w * x) * s[1];
    out[7] = 0;
    out[8] = 2 * (x * z + w * y) * s[2];
    out[9] = 2 * (y * z - w * x) * s[2];
    out[10] = (1 - 2 * (x * x + y * y)) * s[2];
    out[11] = 0;
    out[12] = p[0]; out[13] = p[1]; out[14] = p[2]; out[15] = 1;
    return out;
  },
  mul: (a, b, out = new Float32Array(16)) => {
    const r = new Array(16);
    for (let c = 0; c < 4; c++) {
      for (let i = 0; i < 4; i++) {
        r[c * 4 + i] = a[i] * b[c * 4] + a[4 + i] * b[c * 4 + 1] + a[8 + i] * b[c * 4 + 2] + a[12 + i] * b[c * 4 + 3];
      }
    }
    out.set(r);
    return out;
  },
  perspective: (fov, aspect, near, far) => {
    const f = 1 / Math.tan(fov / 2);
    const m = new Float32Array(16);
    m[0] = f / aspect; m[5] = f; m[10] = (far + near) / (near - far); m[11] = -1;
    m[14] = (2 * far * near) / (near - far);
    return m;
  },
  ortho: (l, r, b, t, n, f) => {
    const m = new Float32Array(16);
    m[0] = 2 / (r - l); m[5] = 2 / (t - b); m[10] = -2 / (f - n); m[15] = 1;
    m[12] = -(r + l) / (r - l); m[13] = -(t + b) / (t - b); m[14] = -(f + n) / (f - n);
    return m;
  },
  invert: (m) => {
    const o = new Float32Array(16);
    const b00 = m[0] * m[5] - m[1] * m[4], b01 = m[0] * m[6] - m[2] * m[4];
    const b02 = m[0] * m[7] - m[3] * m[4], b03 = m[1] * m[6] - m[2] * m[5];
    const b04 = m[1] * m[7] - m[3] * m[5], b05 = m[2] * m[7] - m[3] * m[6];
    const b06 = m[8] * m[13] - m[9] * m[12], b07 = m[8] * m[14] - m[10] * m[12];
    const b08 = m[8] * m[15] - m[11] * m[12], b09 = m[9] * m[14] - m[10] * m[13];
    const b10 = m[9] * m[15] - m[11] * m[13], b11 = m[10] * m[15] - m[11] * m[14];
    const det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
    if (!det) return mat4.create();
    const d = 1 / det;
    o[0] = (m[5] * b11 - m[6] * b10 + m[7] * b09) * d;
    o[1] = (m[2] * b10 - m[1] * b11 - m[3] * b09) * d;
    o[2] = (m[13] * b05 - m[14] * b04 + m[15] * b03) * d;
    o[3] = (m[10] * b04 - m[9] * b05 - m[11] * b03) * d;
    o[4] = (m[6] * b08 - m[4] * b11 - m[7] * b07) * d;
    o[5] = (m[0] * b11 - m[2] * b08 + m[3] * b07) * d;
    o[6] = (m[14] * b02 - m[12] * b05 - m[15] * b01) * d;
    o[7] = (m[8] * b05 - m[10] * b02 + m[11] * b01) * d;
    o[8] = (m[4] * b10 - m[5] * b08 + m[7] * b06) * d;
    o[9] = (m[1] * b08 - m[0] * b10 - m[3] * b06) * d;
    o[10] = (m[12] * b04 - m[13] * b02 + m[15] * b00) * d;
    o[11] = (m[9] * b02 - m[8] * b04 - m[11] * b00) * d;
    o[12] = (m[5] * b07 - m[4] * b09 - m[6] * b06) * d;
    o[13] = (m[0] * b09 - m[1] * b07 + m[2] * b06) * d;
    o[14] = (m[13] * b01 - m[12] * b03 - m[14] * b00) * d;
    o[15] = (m[8] * b03 - m[9] * b01 + m[10] * b00) * d;
    return o;
  },
  point: (m, p) => [
    m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
    m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
    m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
  ],
  dir: (m, p) => [
    m[0] * p[0] + m[4] * p[1] + m[8] * p[2],
    m[1] * p[0] + m[5] * p[1] + m[9] * p[2],
    m[2] * p[0] + m[6] * p[1] + m[10] * p[2],
  ],
  // Liefert [x,y,w] in Clip-Koordinaten; x,y bereits durch w geteilt.
  project: (m, p) => {
    const w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
    const q = mat4.point(m, p);
    return [q[0] / w, q[1] / w, w];
  },
  // Sechs normierte Frustum-Ebenen [a,b,c,d], innen positiv.
  frustum: (m) => {
    const planes = [];
    for (let axis = 0; axis < 3; axis++) {
      for (const s of [1, -1]) {
        const p = [0, 1, 2, 3].map((c) => m[c * 4 + 3] + s * m[c * 4 + axis]);
        const l = Math.hypot(p[0], p[1], p[2]) || 1;
        planes.push(p.map((v) => v / l));
      }
    }
    return planes;
  },
};

// Strahl gegen achsenparallele Box im lokalen Raum. Liefert {t, normal} oder null.
export function rayBox(o, d, min, max) {
  let t0 = -Infinity, t1 = Infinity, axis = 0;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-12) {
      if (o[i] < min[i] || o[i] > max[i]) return null;
      continue;
    }
    let a = (min[i] - o[i]) / d[i], b = (max[i] - o[i]) / d[i];
    if (a > b) [a, b] = [b, a];
    if (a > t0) { t0 = a; axis = i; }
    if (b < t1) t1 = b;
    if (t0 > t1) return null;
  }
  if (t1 < 0 || t0 < 0) return null;
  const normal = [0, 0, 0];
  normal[axis] = d[axis] > 0 ? -1 : 1;
  return { t: t0, normal };
}
