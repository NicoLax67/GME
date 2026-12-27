// Starrkörperphysik: Boxen, Kugeln, Kapseln und Gelände, SAT + Clipping, Sequential Impulses
// mit Warmstart, Reibung, Schlafinseln, Trigger und Raycasts.
import { quat, v3, rayBox } from './math.js';

const SLOP = 0.005;
const BAUMGARTE = 0.2;
const ITERATIONS = 10;
const SLEEP_TIME = 0.5;
const MAX_SPEED = 80;
let bodyId = 1;

export class Body {
  constructor({
    type = 'dynamic', shape = 'box', half = [0.5, 0.5, 0.5], radius = 0.5, mass = 1,
    friction = 0.6, restitution = 0.1, trigger = false, fixedRotation = false,
    linearDamping = 0.02, angularDamping = 0.05,
    position = [0, 0, 0], rotation = [0, 0, 0, 1], user = null, field = null,
  } = {}) {
    Object.assign(this, { type, shape, friction, restitution, trigger, linearDamping, angularDamping, user, field });
    this.id = bodyId++;
    this.half = half.map((h) => Math.max(1e-3, Math.abs(h)));
    this.radius = Math.max(1e-3, Math.abs(radius));
    this.seg = Math.max(0, this.half[1] - this.radius); // Kapsel: halbe Länge der Achse
    this.p = [...position];
    this.q = quat.norm(rotation);
    this.v = [0, 0, 0];
    this.w = [0, 0, 0];
    this.force = [0, 0, 0];
    this.sleeping = false;
    this.sleepTimer = 0;
    this.R = new Array(9);
    this.I = new Array(9).fill(0);
    this.min = [0, 0, 0];
    this.max = [0, 0, 0];
    const m = Math.max(1e-6, mass);
    this.mass = m;
    this.im = type === 'dynamic' ? 1 / m : 0;
    this.ii = [0, 0, 0];
    if (this.im && !fixedRotation) {
      if (shape === 'sphere') {
        this.ii.fill(1 / (0.4 * m * this.radius ** 2));
      } else {
        const [x, y, z] = this.half.map((h) => h * h);
        this.ii = [3 / (m * (y + z)), 3 / (m * (x + z)), 3 / (m * (x + y))];
      }
    }
    this.refresh();
  }

  get awake() { return this.im > 0 && !this.sleeping; }

  wake() { this.sleeping = false; this.sleepTimer = 0; }

  applyImpulse(j, at = null) {
    if (!this.im) return;
    this.wake();
    this.v = v3.addScaled(this.v, j, this.im);
    if (at) this.w = v3.add(this.w, mulI(this, v3.cross(v3.sub(at, this.p), j)));
  }

  // Kraft in Newton, wirkt bis zum Ende des nächsten Schritts.
  applyForce(f) {
    if (!this.im) return;
    this.wake();
    this.force = v3.add(this.force, f);
  }

  // Rotationsmatrix (Spalten = Achsen), Welt-Trägheit und AABB aktualisieren.
  refresh() {
    const [x, y, z, w] = this.q, R = this.R;
    R[0] = 1 - 2 * (y * y + z * z); R[1] = 2 * (x * y + w * z); R[2] = 2 * (x * z - w * y);
    R[3] = 2 * (x * y - w * z); R[4] = 1 - 2 * (x * x + z * z); R[5] = 2 * (y * z + w * x);
    R[6] = 2 * (x * z + w * y); R[7] = 2 * (y * z - w * x); R[8] = 1 - 2 * (x * x + y * y);
    const [a, b, c] = this.ii;
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) {
        this.I[i * 3 + j] = R[i] * a * R[j] + R[3 + i] * b * R[3 + j] + R[6 + i] * c * R[6 + j];
      }
      if (this.shape === 'terrain') {
        this.min[i] = this.p[i] + (i === 1 ? this.field.min - 20 : -this.field.half);
        this.max[i] = this.p[i] + (i === 1 ? this.field.max : this.field.half);
        continue;
      }
      const e = this.shape === 'sphere' ? this.radius
        : this.shape === 'capsule' ? Math.abs(R[3 + i]) * this.seg + this.radius
        : Math.abs(R[i]) * this.half[0] + Math.abs(R[3 + i]) * this.half[1] + Math.abs(R[6 + i]) * this.half[2];
      this.min[i] = this.p[i] - e;
      this.max[i] = this.p[i] + e;
    }
  }
}

const mulI = (b, v) => [
  b.I[0] * v[0] + b.I[1] * v[1] + b.I[2] * v[2],
  b.I[3] * v[0] + b.I[4] * v[1] + b.I[5] * v[2],
  b.I[6] * v[0] + b.I[7] * v[1] + b.I[8] * v[2],
];
const col = (b, i) => [b.R[i * 3], b.R[i * 3 + 1], b.R[i * 3 + 2]];

// ---------- Kollisionserkennung. Normale zeigt immer von a nach b. ----------

function sphereSphere(a, b) {
  const d = v3.sub(b.p, a.p), l = v3.len(d), depth = a.radius + b.radius - l;
  if (depth < 0) return null;
  const n = l > 1e-9 ? v3.scale(d, 1 / l) : [0, 1, 0];
  return { n, points: [{ p: v3.addScaled(a.p, n, a.radius - depth / 2), depth }] };
}

function boxSphere(a, b) {
  const d = v3.sub(b.p, a.p);
  const l = [0, 1, 2].map((i) => v3.dot(d, col(a, i)));
  const c = l.map((v, i) => Math.min(a.half[i], Math.max(-a.half[i], v)));
  let nl = v3.sub(l, c), dist = v3.len(nl), depth;
  if (dist > b.radius) return null;
  if (dist > 1e-9) {
    nl = v3.scale(nl, 1 / dist);
    depth = b.radius - dist;
  } else { // Kugelmittelpunkt liegt in der Box: zur nächsten Fläche schieben
    let best = Infinity, axis = 0;
    for (let i = 0; i < 3; i++) {
      const e = a.half[i] - Math.abs(l[i]);
      if (e < best) { best = e; axis = i; }
    }
    nl = [0, 0, 0];
    nl[axis] = l[axis] < 0 ? -1 : 1;
    c[axis] = nl[axis] * a.half[axis];
    depth = b.radius + best;
  }
  return { n: toWorld(a, nl), points: [{ p: v3.add(a.p, toWorld(a, c)), depth }] };
}

const toWorld = (b, v) => [
  b.R[0] * v[0] + b.R[3] * v[1] + b.R[6] * v[2],
  b.R[1] * v[0] + b.R[4] * v[1] + b.R[7] * v[2],
  b.R[2] * v[0] + b.R[5] * v[1] + b.R[8] * v[2],
];

function boxBox(a, b) {
  const d = v3.sub(b.p, a.p);
  const A = [col(a, 0), col(a, 1), col(a, 2)], B = [col(b, 0), col(b, 1), col(b, 2)];
  const reach = (X, h, n) => Math.abs(v3.dot(X[0], n)) * h[0] + Math.abs(v3.dot(X[1], n)) * h[1] + Math.abs(v3.dot(X[2], n)) * h[2];
  let faceSep = -Infinity, faceBox = 0, faceAxis = 0;
  for (let k = 0; k < 2; k++) {
    for (let i = 0; i < 3; i++) {
      const n = (k ? B : A)[i];
      const sep = Math.abs(v3.dot(d, n)) - reach(A, a.half, n) - reach(B, b.half, n);
      if (sep > 0) return null;
      if (sep > faceSep + (k ? 1e-3 : 0)) { faceSep = sep; faceBox = k; faceAxis = i; }
    }
  }
  let edgeSep = -Infinity, edgeN = null, ei = 0, ej = 0;
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      let n = v3.cross(A[i], B[j]);
      const l = v3.len(n);
      if (l < 1e-3) continue;
      n = v3.scale(n, 1 / l);
      const sep = Math.abs(v3.dot(d, n)) - reach(A, a.half, n) - reach(B, b.half, n);
      if (sep > 0) return null;
      if (sep > edgeSep) { edgeSep = sep; edgeN = n; ei = i; ej = j; }
    }
  }
  // Flächenkontakte sind stabiler, Kanten nur bei klarem Vorteil verwenden.
  if (edgeN && edgeSep > faceSep * 0.9 + 0.005) {
    const n = v3.dot(edgeN, d) < 0 ? v3.scale(edgeN, -1) : edgeN;
    let pa = [...a.p], pb = [...b.p];
    for (let i = 0; i < 3; i++) {
      if (i !== ei) pa = v3.addScaled(pa, A[i], v3.dot(A[i], n) > 0 ? a.half[i] : -a.half[i]);
      if (i !== ej) pb = v3.addScaled(pb, B[i], v3.dot(B[i], n) > 0 ? -b.half[i] : b.half[i]);
    }
    const u = A[ei], v = B[ej], r = v3.sub(pa, pb);
    const uv = v3.dot(u, v), ur = v3.dot(u, r), vr = v3.dot(v, r), den = 1 - uv * uv;
    const s = (uv * vr - ur) / den, t = (vr - uv * ur) / den;
    const p = v3.scale(v3.add(v3.addScaled(pa, u, s), v3.addScaled(pb, v, t)), 0.5);
    return { n, points: [{ p, depth: -edgeSep }] };
  }
  const ref = faceBox ? b : a, inc = faceBox ? a : b;
  const X = faceBox ? B : A, Y = faceBox ? A : B;
  const toInc = faceBox ? v3.scale(d, -1) : d;
  const n = v3.dot(X[faceAxis], toInc) < 0 ? v3.scale(X[faceAxis], -1) : X[faceAxis];
  let axis = 0, best = Infinity, sign = 1;
  for (let i = 0; i < 3; i++) {
    const c = v3.dot(Y[i], n);
    if (-Math.abs(c) < best) { best = -Math.abs(c); axis = i; sign = c > 0 ? -1 : 1; }
  }
  const u = (axis + 1) % 3, v = (axis + 2) % 3;
  const center = v3.addScaled(inc.p, Y[axis], sign * inc.half[axis]);
  let poly = [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([s, t]) =>
    v3.addScaled(v3.addScaled(center, Y[u], s * inc.half[u]), Y[v], t * inc.half[v]));
  for (const i of [(faceAxis + 1) % 3, (faceAxis + 2) % 3]) {
    for (const s of [1, -1]) {
      const pn = v3.scale(X[i], s), pd = v3.dot(pn, ref.p) + ref.half[i];
      const out = [];
      for (let k = 0; k < poly.length; k++) {
        const p = poly[k], q = poly[(k + 1) % poly.length];
        const dp = v3.dot(pn, p) - pd, dq = v3.dot(pn, q) - pd;
        if (dp <= 0) out.push(p);
        if ((dp < 0 && dq > 0) || (dp > 0 && dq < 0)) out.push(v3.lerp(p, q, dp / (dp - dq)));
      }
      poly = out;
      if (!poly.length) return null;
    }
  }
  const face = v3.dot(n, ref.p) + ref.half[faceAxis];
  const points = [];
  for (const p of poly) {
    const depth = face - v3.dot(n, p);
    if (depth >= -SLOP) points.push({ p: v3.addScaled(p, n, depth / 2), depth });
  }
  if (!points.length) return null;
  return { n: faceBox ? v3.scale(n, -1) : n, points: reduce(points, n) };
}

// Auf vier Punkte mit großer Fläche verkleinern.
function reduce(pts, n) {
  if (pts.length <= 4) return pts;
  const pick = (score) => pts.reduce((m, p) => (score(p) > score(m) ? p : m));
  const a = pick((p) => p.depth);
  const b = pick((p) => v3.dist(p.p, a.p));
  const side = (p) => v3.dot(v3.cross(v3.sub(b.p, a.p), v3.sub(p.p, a.p)), n);
  return [...new Set([a, b, pick(side), pick((p) => -side(p))])];
}

// ---------- Kapsel: Kugeln entlang der Achse ----------

const onAxis = (c, t) => ({ p: v3.addScaled(c.p, col(c, 1), t * c.seg), radius: c.radius });

function capsuleOther(a, b) { // a ist die Kapsel
  if (b.shape === 'sphere') {
    const t = a.seg > 0 ? v3.dot(v3.sub(b.p, a.p), col(a, 1)) / a.seg : 0;
    return sphereSphere(onAxis(a, Math.max(-1, Math.min(1, t))), b);
  }
  if (b.shape === 'capsule') { // nächste Punkte zweier Strecken
    const u = col(a, 1), v = col(b, 1), r = v3.sub(a.p, b.p), uv = v3.dot(u, v), ur = v3.dot(u, r), vr = v3.dot(v, r);
    const cut = (x, l) => Math.max(-l, Math.min(l, x));
    let s = 1 - uv * uv > 1e-6 ? cut((uv * vr - ur) / (1 - uv * uv), a.seg) : 0;
    const t = cut(s * uv + vr, b.seg);
    s = cut(t * uv - ur, a.seg);
    return sphereSphere(onAxis(a, a.seg ? s / a.seg : 0), onAxis(b, b.seg ? t / b.seg : 0));
  }
  // Box: beide Enden und der Punkt der Achse, der der Box am nächsten liegt
  const dist = (t) => {
    const d = v3.sub(onAxis(a, t).p, b.p);
    return Math.hypot(...[0, 1, 2].map((i) => Math.max(0, Math.abs(v3.dot(d, col(b, i))) - b.half[i])));
  };
  let lo = -1, hi = 1;
  for (let i = 0; i < 14; i++) {
    const x = lo + (hi - lo) / 3, y = hi - (hi - lo) / 3;
    if (dist(x) <= dist(y)) hi = y; else lo = x;
  }
  const hits = [-1, 1, (lo + hi) / 2].map((t) => boxSphere(b, onAxis(a, t))).filter(Boolean);
  if (!hits.length) return null;
  const best = hits.reduce((m, h) => (h.points[0].depth > m.points[0].depth ? h : m));
  const points = [];
  for (const h of hits) {
    if (v3.dot(h.n, best.n) > 0.95 && !points.some((p) => v3.dist(p.p, h.points[0].p) < 0.02)) points.push(h.points[0]);
  }
  return { n: v3.scale(best.n, -1), points };
}

// Gelände gegen Kugeln, Kapselenden oder Boxecken. Normale zeigt aus dem Boden.
function terrainOther(t, b) {
  const points = [];
  let n = [0, 0, 0];
  const probe = (p, r) => {
    const x = p[0] - t.p[0], z = p[2] - t.p[2];
    if (!t.field.inside(x, z)) return;
    const m = t.field.normal(x, z), gap = (p[1] - t.p[1] - t.field.height(x, z)) * m[1] - r;
    if (gap > 0) return;
    points.push({ p: v3.addScaled(p, m, -r - gap / 2), depth: -gap });
    n = v3.addScaled(n, m, 0.01 - gap);
  };
  if (b.shape === 'box') {
    for (let i = 0; i < 8; i++) probe(v3.add(b.p, toWorld(b, b.half.map((h, k) => ((i >> k) & 1 ? h : -h)))), 0);
  } else if (b.shape === 'capsule') {
    probe(onAxis(b, -1).p, b.radius);
    probe(onAxis(b, 1).p, b.radius);
  } else probe(b.p, b.radius);
  if (!points.length) return null;
  n = v3.norm(n);
  return { n, points: reduce(points, n) };
}

const flip = (m) => { if (m) m.n = v3.scale(m.n, -1); return m; };

function collide(a, b) {
  if (a.shape === 'terrain') return terrainOther(a, b);
  if (b.shape === 'terrain') return flip(terrainOther(b, a));
  if (a.shape === 'capsule') return capsuleOther(a, b);
  if (b.shape === 'capsule') return flip(capsuleOther(b, a));
  if (a.shape === 'sphere') {
    if (b.shape === 'sphere') return sphereSphere(a, b);
    const m = boxSphere(b, a);
    if (m) m.n = v3.scale(m.n, -1);
    return m;
  }
  return b.shape === 'sphere' ? boxSphere(a, b) : boxBox(a, b);
}

// ---------- Löser ----------

function makeRow(a, b, ra, rb, n) {
  const ca = v3.cross(ra, n), cb = v3.cross(rb, n);
  const ia = mulI(a, ca), ib = mulI(b, cb);
  const k = a.im + b.im + v3.dot(ca, ia) + v3.dot(cb, ib);
  return { n, ca, cb, ia, ib, m: k > 0 ? 1 / k : 0, j: 0 };
}

const rowVel = (a, b, r) =>
  r.n[0] * (b.v[0] - a.v[0]) + r.n[1] * (b.v[1] - a.v[1]) + r.n[2] * (b.v[2] - a.v[2])
  + r.cb[0] * b.w[0] + r.cb[1] * b.w[1] + r.cb[2] * b.w[2]
  - r.ca[0] * a.w[0] - r.ca[1] * a.w[1] - r.ca[2] * a.w[2];

function applyRow(a, b, r, j) {
  for (let i = 0; i < 3; i++) {
    a.v[i] -= r.n[i] * j * a.im;
    b.v[i] += r.n[i] * j * b.im;
    a.w[i] -= r.ia[i] * j;
    b.w[i] += r.ib[i] * j;
  }
}

export class PhysicsWorld {
  constructor({ gravity = [0, -20, 0], substeps = 2 } = {}) {
    this.gravity = gravity;
    this.substeps = substeps;
    this.bodies = [];
    this.manifolds = new Map();
    this.events = []; // {a, b, trigger, impulse, point, normal}
  }

  add(body) { this.bodies.push(body); return body; }

  remove(body) {
    const i = this.bodies.indexOf(body);
    if (i < 0) return;
    this.bodies.splice(i, 1);
    for (const [key, m] of this.manifolds) {
      if (m.a !== body && m.b !== body) continue;
      m.a.wake();
      m.b.wake();
      this.manifolds.delete(key);
    }
  }

  step(dt) {
    this.events.length = 0;
    const h = dt / this.substeps;
    for (let i = 0; i < this.substeps; i++) this.substep(h);
    for (const b of this.bodies) b.force = [0, 0, 0];
  }

  substep(h) {
    for (const b of this.bodies) {
      if (b.awake) {
        const ld = Math.exp(-b.linearDamping * h), ad = Math.exp(-b.angularDamping * h);
        for (let i = 0; i < 3; i++) {
          b.v[i] = (b.v[i] + (this.gravity[i] + b.force[i] * b.im) * h) * ld;
          b.w[i] *= ad;
        }
        const s = v3.len(b.v);
        if (s > MAX_SPEED) b.v = v3.scale(b.v, MAX_SPEED / s);
      }
    }
    const contacts = this.findContacts(h);
    for (let i = 0; i < ITERATIONS; i++) for (const m of contacts) this.solve(m);
    for (const m of contacts) {
      if (!m.fresh) continue;
      let impulse = 0;
      for (const p of m.points) impulse += p.row.j;
      this.events.push({ a: m.a, b: m.b, trigger: false, impulse, point: m.points[0].p, normal: m.n });
    }
    for (const b of this.bodies) {
      if (!b.awake && b.type !== 'kinematic') continue;
      b.p = v3.addScaled(b.p, b.v, h);
      const dq = quat.mul([b.w[0] * h / 2, b.w[1] * h / 2, b.w[2] * h / 2, 0], b.q);
      b.q = quat.norm([b.q[0] + dq[0], b.q[1] + dq[1], b.q[2] + dq[2], b.q[3] + dq[3]]);
      b.refresh();
    }
    this.updateSleep(contacts, h);
  }

  findContacts(h) {
    const sorted = this.bodies; // bleibt fast sortiert, daher Insertion Sort
    for (let i = 1; i < sorted.length; i++) {
      const b = sorted[i];
      let j = i - 1;
      while (j >= 0 && sorted[j].min[0] > b.min[0]) { sorted[j + 1] = sorted[j]; j--; }
      sorted[j + 1] = b;
    }
    const next = new Map(), solveList = [];
    const active = (b) => b.awake || (b.type === 'kinematic' && (v3.dot(b.v, b.v) > 1e-8 || v3.dot(b.w, b.w) > 1e-8));
    let open = [];
    for (const b of sorted) {
      let n = 0;
      for (const o of open) if (o.max[0] >= b.min[0]) open[n++] = o;
      open.length = n;
      for (const o of open) {
        if (!o.im && !b.im) continue;
        if (o.max[1] < b.min[1] || o.min[1] > b.max[1] || o.max[2] < b.min[2] || o.min[2] > b.max[2]) continue;
        const [a, c] = o.id < b.id ? [o, b] : [b, o];
        const key = a.id * 2 ** 26 + c.id;
        const old = this.manifolds.get(key);
        if (!active(a) && !active(c)) { if (old) next.set(key, old); continue; }
        const hit = collide(a, c);
        if (!hit) continue;
        const m = { a, b: c, n: hit.n, points: hit.points, fresh: !old, trigger: a.trigger || c.trigger };
        next.set(key, m);
        if (m.trigger) {
          if (!old) this.events.push({ a, b: c, trigger: true, impulse: 0, point: hit.points[0].p, normal: hit.n });
          continue;
        }
        if (a.sleeping) a.wake();
        if (c.sleeping) c.wake();
        this.prepare(m, old, h);
        solveList.push(m);
      }
      open.push(b);
    }
    this.manifolds = next;
    for (const m of solveList) {
      for (const p of m.points) {
        applyRow(m.a, m.b, p.row, p.row.j);
        applyRow(m.a, m.b, p.t1, p.t1.j);
        applyRow(m.a, m.b, p.t2, p.t2.j);
      }
    }
    return solveList;
  }

  prepare(m, old, h) {
    const { a, b, n } = m;
    m.mu = Math.sqrt(a.friction * b.friction);
    const e = Math.max(a.restitution, b.restitution);
    const t1 = v3.norm(Math.abs(n[0]) > 0.7 ? v3.cross(n, [0, 1, 0]) : v3.cross(n, [1, 0, 0]));
    const t2 = v3.cross(n, t1);
    for (const p of m.points) {
      const ra = v3.sub(p.p, a.p), rb = v3.sub(p.p, b.p);
      p.row = makeRow(a, b, ra, rb, n);
      p.t1 = makeRow(a, b, ra, rb, t1);
      p.t2 = makeRow(a, b, ra, rb, t2);
      const vn = rowVel(a, b, p.row);
      p.bias = (BAUMGARTE / h) * Math.max(0, p.depth - SLOP);
      p.bias = Math.min(p.bias, 4);
      if (vn < -1) p.bias = Math.max(p.bias, -e * vn);
      if (!old || v3.dot(old.n, n) < 0.95) continue;
      const near = old.points.find((o) => o.row && v3.dist(o.p, p.p) < 0.1);
      if (near) {
        p.row.j = near.row.j;
        p.t1.j = near.t1.j;
        p.t2.j = near.t2.j;
        near.row = null; // jeden alten Impuls nur einmal übernehmen
      }
    }
  }

  solve({ a, b, points, mu }) {
    for (const p of points) {
      for (const t of [p.t1, p.t2]) {
        const max = mu * p.row.j, old = t.j;
        t.j = Math.max(-max, Math.min(max, old - rowVel(a, b, t) * t.m));
        applyRow(a, b, t, t.j - old);
      }
      const r = p.row, old = r.j;
      r.j = Math.max(0, old + (p.bias - rowVel(a, b, r)) * r.m);
      applyRow(a, b, r, r.j - old);
    }
  }

  // Zusammenhängende Körper schlafen nur gemeinsam ein.
  updateSleep(contacts, h) {
    const root = new Map();
    const find = (b) => {
      let r = b;
      while (root.has(r)) r = root.get(r);
      return r;
    };
    const pinned = new Set();
    for (const { a, b } of contacts) {
      if (a.im && b.im) {
        const x = find(a), y = find(b);
        if (x !== y) root.set(x, y);
      } else {
        const k = a.im ? b : a, d = a.im ? a : b;
        if (k.type === 'kinematic' && (v3.dot(k.v, k.v) > 1e-8 || v3.dot(k.w, k.w) > 1e-8)) pinned.add(d);
      }
    }
    const timers = new Map();
    for (const b of this.bodies) {
      if (!b.awake) continue;
      const still = v3.dot(b.v, b.v) < 0.02 && v3.dot(b.w, b.w) < 0.02 && !pinned.has(b);
      b.sleepTimer = still ? b.sleepTimer + h : 0;
      const r = find(b);
      timers.set(r, Math.min(timers.get(r) ?? Infinity, b.sleepTimer));
    }
    for (const b of this.bodies) {
      if (b.awake && timers.get(find(b)) > SLEEP_TIME) {
        b.sleeping = true;
        b.v = [0, 0, 0];
        b.w = [0, 0, 0];
      }
    }
  }

  raycast(origin, direction, maxDistance = 1000, filter = null) {
    const d = v3.norm(direction);
    let best = null;
    // Kasten um den Strahl: schließt fast alle Körper ohne teure Rechnung aus.
    const lo = [0, 1, 2].map((i) => origin[i] + Math.min(0, d[i] * maxDistance)), hi = [0, 1, 2].map((i) => origin[i] + Math.max(0, d[i] * maxDistance));
    for (const b of this.bodies) {
      if (b.min[0] > hi[0]) break; // nach x sortiert
      if (b.trigger || b.max[0] < lo[0] || b.max[1] < lo[1] || b.min[1] > hi[1] || b.max[2] < lo[2] || b.min[2] > hi[2] || (filter && !filter(b))) continue;
      const rel = v3.sub(origin, b.p);
      let t, normal;
      if (b.shape === 'terrain') {
        const hit = b.field.raycast(rel, d, Math.min(maxDistance, best?.distance ?? Infinity));
        if (!hit) continue;
        ({ t, normal } = hit);
      } else if (b.shape === 'capsule') {
        const u = col(b, 1), ru = v3.dot(rel, u), du = v3.dot(d, u);
        const rp = v3.addScaled(rel, u, -ru), dp = v3.addScaled(d, u, -du); // Anteile quer zur Achse
        const A = v3.dot(dp, dp), B = v3.dot(rp, dp), C = v3.dot(rp, rp) - b.radius ** 2, D = B * B - A * C;
        t = A > 1e-9 && D >= 0 ? (-B - Math.sqrt(D)) / A : NaN;
        let y = ru + du * t;
        if (!(Math.abs(y) <= b.seg)) { // Zylinder verfehlt: Endkugeln prüfen
          t = Infinity;
          for (const s of [-b.seg, b.seg]) {
            const q = v3.addScaled(rel, u, -s), k = v3.dot(q, d), disc = k * k - v3.dot(q, q) + b.radius ** 2;
            if (disc >= 0 && -k - Math.sqrt(disc) < t) { t = -k - Math.sqrt(disc); y = s; }
          }
        }
        if (!(t >= 0 && t < Infinity)) continue;
        normal = v3.norm(v3.addScaled(v3.addScaled(rel, d, t), u, -y));
      } else if (b.shape === 'sphere') {
        const k = v3.dot(rel, d), disc = k * k - (v3.dot(rel, rel) - b.radius ** 2);
        if (disc < 0) continue;
        t = -k - Math.sqrt(disc);
        if (t < 0) continue;
        normal = v3.norm(v3.addScaled(rel, d, t));
      } else {
        const lo = [0, 1, 2].map((i) => v3.dot(rel, col(b, i)));
        const ld = [0, 1, 2].map((i) => v3.dot(d, col(b, i)));
        const hit = rayBox(lo, ld, b.half.map((h) => -h), b.half);
        if (!hit) continue;
        t = hit.t;
        normal = toWorld(b, hit.normal);
      }
      if (t <= maxDistance && (!best || t < best.distance)) {
        best = { body: b, entity: b.user, distance: t, point: v3.addScaled(origin, d, t), normal };
      }
    }
    return best;
  }
}
