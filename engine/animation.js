// Skelettanimation: Clips abtasten, weich überblenden, Gelenkmatrizen für die Grafikkarte sammeln.
// Skelett: { nodes: [{parent, t, r, s, matrix?}], palette: [{node, inverseBind}], clips: [{name, duration, channels}] }
import { mat4, quat, v3 } from './math.js';

const IDENTITY = mat4.create();

export function prepareSkeleton(sk) {
  const done = new Set();
  sk.order = [];
  const visit = (i) => {
    if (done.has(i)) return;
    if (sk.nodes[i].parent >= 0) visit(sk.nodes[i].parent);
    done.add(i);
    sk.order.push(i);
  };
  sk.nodes.forEach((_, i) => visit(i));
  return sk;
}

const restPose = (sk) => sk.nodes.map((n) => ({ t: n.t, r: n.r, s: n.s, matrix: n.matrix }));

export function samplePose(sk, clip, time) {
  const pose = restPose(sk);
  for (const { node, path, times, values, step } of clip?.channels ?? []) {
    let hi = 0;
    while (hi < times.length && times[hi] <= time) hi++;
    const i = Math.max(0, hi - 1), j = Math.min(times.length - 1, hi), span = times[j] - times[i];
    const k = step || span <= 0 ? 0 : (time - times[i]) / span;
    pose[node][path] = path === 'r' ? quat.nlerp(values[i], values[j], k) : v3.lerp(values[i], values[j], k);
    pose[node].matrix = null;
  }
  return pose;
}

const blendPose = (a, b, k) => a.map((n, i) => (n.matrix && b[i].matrix ? n
  : { t: v3.lerp(n.t, b[i].t, k), r: quat.nlerp(n.r, b[i].r, k), s: v3.lerp(n.s, b[i].s, k) }));

export function jointMatrices(sk, pose, out = new Float32Array(sk.palette.length * 16), offset = 0) {
  const world = [];
  for (const i of sk.order) {
    const p = pose[i], local = p.matrix ?? mat4.compose(new Float32Array(16), p.t, p.r, p.s);
    world[i] = sk.nodes[i].parent >= 0 ? mat4.mul(world[sk.nodes[i].parent], local) : local;
  }
  sk.palette.forEach(({ node, inverseBind }, i) => out.set(mat4.mul(world[node], inverseBind ?? IDENTITY), (offset + i) * 16));
  return out;
}

export class AnimationSystem {
  constructor() {
    this.states = new WeakMap();
    this.offsets = new Map(); // Objekt -> erste Gelenkmatrix
    this.data = new Float32Array(1024 * 4 * 4);
    this.count = 0;
  }

  // skeletonOf(form) liefert das Skelett eines Modells oder nichts.
  update(scene, skeletonOf, dt) {
    this.offsets.clear();
    this.count = 0;
    for (const e of scene.entities) {
      const mesh = e.components.mesh, sk = mesh && e.active && skeletonOf(mesh.shape);
      if (!sk) continue;
      const need = (this.count + sk.palette.length) * 16;
      if (need > this.data.length) {
        const bigger = new Float32Array(Math.max(need, this.data.length * 2));
        bigger.set(this.data);
        this.data = bigger;
      }
      jointMatrices(sk, this.pose(e, sk, dt), this.data, this.count);
      this.offsets.set(e, this.count);
      this.count += sk.palette.length;
    }
  }

  pose(e, sk, dt) {
    const c = e.components.animation;
    if (!c) return samplePose(sk, null, 0);
    let s = this.states.get(e);
    if (!s || s.sk !== sk) this.states.set(e, s = { sk, name: null, clip: null, time: 0, from: null, fade: 1 });
    if (s.name !== c.clip) {
      s.from = s.name === null ? null : s.last; // aus der aktuellen Haltung überblenden
      s.fade = s.from ? 0 : 1;
      s.name = c.clip;
      s.clip = sk.clips.find((x) => x.name === c.clip) ?? null;
      s.time = 0;
    }
    s.time += dt * c.speed;
    const d = s.clip?.duration || 1;
    if (c.loop) s.time = ((s.time % d) + d) % d; else s.time = Math.min(Math.max(s.time, 0), d);
    let pose = samplePose(sk, s.clip, s.time);
    if (s.from) {
      s.fade = Math.min(1, s.fade + dt / Math.max(0.001, c.fade));
      pose = blendPose(s.from, pose, s.fade * s.fade * (3 - 2 * s.fade));
      if (s.fade >= 1) s.from = null;
    }
    s.last = pose;
    return pose;
  }
}
