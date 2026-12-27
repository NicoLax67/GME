// Eingebaute Spielfigur: Körper, Skelett und Bewegungen entstehen komplett aus Code.
// Maße in Metern bei 1,8 m Körpergröße, Blickrichtung -Z; der Wurzelknoten normiert auf Höhe 1.
import { mat4, quat, v3 } from './math.js';
import { prepareSkeleton } from './animation.js';

const BONES = { // Name: [Elternknochen, Gelenkposition]
  hips: [null, [0, 0.95, 0]], spine: ['hips', [0, 1.1, 0]], chest: ['spine', [0, 1.28, 0]],
  neck: ['chest', [0, 1.5, 0]], head: ['neck', [0, 1.58, 0]],
  armL: ['chest', [-0.2, 1.43, 0]], foreL: ['armL', [-0.215, 1.15, 0]], handL: ['foreL', [-0.225, 0.9, 0]],
  armR: ['chest', [0.2, 1.43, 0]], foreR: ['armR', [0.215, 1.15, 0]], handR: ['foreR', [0.225, 0.9, 0]],
  legL: ['hips', [-0.095, 0.92, 0]], shinL: ['legL', [-0.1, 0.5, 0]], footL: ['shinL', [-0.1, 0.09, 0]],
  legR: ['hips', [0.095, 0.92, 0]], shinR: ['legR', [0.1, 0.5, 0]], footR: ['shinR', [0.1, 0.09, 0]],
};
const NAMES = Object.keys(BONES);

function makeMesh(color, roughness, build, fixed = true) {
  const m = { positions: [], normals: [], uvs: null, indices: [], joints: [], weights: [], color, metallic: 0, roughness, emissive: [0, 0, 0], fixed };
  // Schlauch aus Ringen {c, rx, rz, w: {Knochen: Gewicht}} von unten nach oben.
  const tube = (rings, seg = 16) => {
    const base = m.positions.length / 3;
    for (const { c, rx, rz, w } of rings) {
      const bones = Object.entries(w);
      for (let i = 0; i < seg; i++) {
        const a = (i / seg) * Math.PI * 2;
        m.positions.push(c[0] + rx * Math.cos(a), c[1], c[2] + rz * Math.sin(a));
        for (let k = 0; k < 4; k++) {
          m.joints.push(bones[k] ? NAMES.indexOf(bones[k][0]) : 0);
          m.weights.push(bones[k]?.[1] ?? 0);
        }
      }
    }
    for (let j = 0; j < rings.length - 1; j++) {
      for (let i = 0; i < seg; i++) {
        const a = base + j * seg + i, b = base + j * seg + ((i + 1) % seg);
        m.indices.push(a, a + seg, b, b, a + seg, b + seg);
      }
    }
  };
  const ball = (c, rx, ry, rz, bone, seg = 16) => tube(Array.from({ length: 11 }, (_, i) => {
    const a = -Math.PI / 2 + (i / 10) * Math.PI, k = Math.max(0.001, Math.cos(a));
    return { c: [c[0], c[1] + ry * Math.sin(a), c[2]], rx: rx * k, rz: rz * k, w: { [bone]: 1 } };
  }), seg);
  build(tube, ball);
  // Weiche Normalen aus den angrenzenden Dreiecken
  const n = new Array(m.positions.length).fill(0), at = (i) => m.positions.slice(i * 3, i * 3 + 3);
  for (let i = 0; i < m.indices.length; i += 3) {
    const [a, b, c] = m.indices.slice(i, i + 3), f = v3.cross(v3.sub(at(b), at(a)), v3.sub(at(c), at(a)));
    for (const v of [a, b, c]) for (let k = 0; k < 3; k++) n[v * 3 + k] += f[k];
  }
  for (let i = 0; i < n.length; i += 3) m.normals.push(...v3.norm(n.slice(i, i + 3)));
  return m;
}

function bodyParts() {
  const sides = [['L', -1], ['R', 1]];
  const ring = (x, y, z, rx, rz, w) => ({ c: [x, y, z], rx, rz, w });
  return [
    // Haut
    makeMesh([0.86, 0.64, 0.5], 0.6, (tube, ball) => {
      tube([ring(0, 1.44, 0, 0.062, 0.062, { chest: 1 }), ring(0, 1.5, 0, 0.055, 0.057, { neck: 1 }), ring(0, 1.6, 0, 0.055, 0.057, { head: 1 })]);
      ball([0, 1.675, -0.005], 0.088, 0.122, 0.105, 'head', 20);
      ball([0, 1.665, -0.112], 0.014, 0.022, 0.018, 'head', 8);
      for (const [s, d] of sides) {
        ball([d * 0.09, 1.67, 0.005], 0.014, 0.03, 0.02, 'head', 8);
        const up = `arm${s}`, lo = `fore${s}`;
        tube([ring(d * 0.226, 0.9, 0, 0.026, 0.03, { [lo]: 1 }), ring(d * 0.222, 1.02, 0, 0.034, 0.038, { [lo]: 1 }),
          ring(d * 0.217, 1.11, 0, 0.038, 0.04, { [lo]: 0.75, [up]: 0.25 }), ring(d * 0.215, 1.15, 0, 0.038, 0.04, { [lo]: 0.5, [up]: 0.5 }),
          ring(d * 0.213, 1.2, 0, 0.04, 0.042, { [up]: 0.8, [lo]: 0.2 }), ring(d * 0.21, 1.28, 0, 0.042, 0.044, { [up]: 1 })]);
        ball([d * 0.228, 0.84, -0.005], 0.024, 0.075, 0.04, `hand${s}`, 12);
        ball([d * 0.212, 0.865, -0.042], 0.013, 0.036, 0.014, `hand${s}`, 8);
      }
    }),
    // Oberteil, nimmt die Farbe des Objekts an
    makeMesh([1, 1, 1], 0.85, (tube) => {
      tube([ring(0, 0.93, 0, 0.001, 0.001, { hips: 1 }), ring(0, 0.93, 0, 0.158, 0.112, { hips: 1 }), ring(0, 1.0, 0, 0.152, 0.108, { hips: 0.8, spine: 0.2 }),
        ring(0, 1.1, 0, 0.15, 0.105, { spine: 0.7, hips: 0.3 }), ring(0, 1.2, 0, 0.162, 0.112, { spine: 0.6, chest: 0.4 }),
        ring(0, 1.32, -0.004, 0.18, 0.12, { chest: 1 }), ring(0, 1.41, 0, 0.178, 0.105, { chest: 1 }),
        ring(0, 1.46, 0.002, 0.13, 0.085, { chest: 1 }), ring(0, 1.485, 0.004, 0.075, 0.07, { chest: 1 })], 24);
      for (const [s, d] of sides) {
        const up = `arm${s}`;
        tube([ring(d * 0.212, 1.235, 0, 0.03, 0.03, { [up]: 1 }), ring(d * 0.212, 1.225, 0, 0.056, 0.058, { [up]: 1 }), ring(d * 0.208, 1.32, 0, 0.058, 0.062, { [up]: 1 }),
          ring(d * 0.195, 1.41, 0, 0.06, 0.066, { [up]: 0.8, chest: 0.2 }), ring(d * 0.165, 1.46, 0, 0.045, 0.055, { [up]: 0.4, chest: 0.6 }),
          ring(d * 0.13, 1.475, 0, 0.001, 0.001, { chest: 1 })]);
      }
    }, false),
    // Hose
    makeMesh([0.17, 0.22, 0.34], 0.9, (tube) => {
      tube([ring(0, 0.85, 0, 0.001, 0.001, { hips: 1 }), ring(0, 0.87, 0, 0.1, 0.085, { hips: 1 }), ring(0, 0.93, 0, 0.152, 0.108, { hips: 1 }), ring(0, 0.99, 0, 0.15, 0.106, { hips: 1 }), ring(0, 0.99, 0, 0.001, 0.001, { hips: 1 })], 24);
      for (const [s, d] of sides) {
        const up = `leg${s}`, lo = `shin${s}`;
        tube([ring(d * 0.1, 0.11, 0, 0.03, 0.03, { [lo]: 1 }), ring(d * 0.1, 0.1, 0, 0.052, 0.056, { [lo]: 1 }), ring(d * 0.1, 0.32, 0.004, 0.056, 0.062, { [lo]: 1 }),
          ring(d * 0.1, 0.44, 0, 0.057, 0.06, { [lo]: 0.8, [up]: 0.2 }), ring(d * 0.1, 0.5, 0, 0.06, 0.063, { [lo]: 0.5, [up]: 0.5 }),
          ring(d * 0.1, 0.56, 0, 0.064, 0.068, { [up]: 0.8, [lo]: 0.2 }), ring(d * 0.098, 0.72, 0, 0.076, 0.082, { [up]: 1 }),
          ring(d * 0.09, 0.86, 0, 0.08, 0.092, { [up]: 0.7, hips: 0.3 }), ring(d * 0.075, 0.94, 0, 0.05, 0.07, { hips: 0.8, [up]: 0.2 })]);
      }
    }),
    // Schuhe, Haare, Augen
    makeMesh([0.9, 0.9, 0.88], 0.6, (tube, ball) => {
      for (const [s, d] of sides) { ball([d * 0.1, 0.05, -0.045], 0.05, 0.05, 0.135, `foot${s}`); ball([d * 0.1, 0.085, 0.01], 0.05, 0.05, 0.06, `foot${s}`); }
    }),
    makeMesh([0.2, 0.12, 0.07], 0.7, (tube, ball) => {
      ball([0, 1.725, 0.018], 0.097, 0.088, 0.108, 'head', 20);
      ball([0, 1.69, 0.055], 0.088, 0.1, 0.072, 'head', 20);
    }),
    makeMesh([0.03, 0.03, 0.04], 0.15, (tube, ball) => {
      for (const [, d] of sides) ball([d * 0.034, 1.69, -0.097], 0.011, 0.015, 0.009, 'head', 10);
    }),
  ];
}

// Eine Bewegung: pose(phase 0..2π) liefert Winkel in Grad je Knochen, "y" hebt die Hüfte.
// Um X: positiv schwingt Beine und Arme nach vorn, negativ beugt Knie und neigt den Oberkörper vor.
function clip(name, duration, pose, frames = 24) {
  const keys = Array.from({ length: frames + 1 }, (_, i) => pose((i / frames) * Math.PI * 2));
  const times = keys.map((_, i) => (i / frames) * duration);
  const channels = NAMES.filter((b) => keys.some((k) => k[b])).map((b) => ({
    node: NAMES.indexOf(b) + 1, path: 'r', times, values: keys.map((k) => quat.fromEuler(k[b] ?? [0, 0, 0])),
  }));
  channels.push({ node: 1, path: 't', times, values: keys.map((k) => v3.add(BONES.hips[1], [0, k.y ?? 0, 0])) });
  return { name, duration, channels };
}

const { sin, cos, max, abs, PI } = Math;
const AIM = { armR: [84, 12, 0], foreR: [6, 0, 0], armL: [74, -40, 0], foreL: [24, 0, 0] };
const stride = (p, leg, knee, bend) => ({
  legL: [leg * sin(p) + bend, 0, 0], legR: [-leg * sin(p) + bend, 0, 0],
  shinL: [-bend * 2 - knee * max(0, cos(p)), 0, 0], shinR: [-bend * 2 - knee * max(0, -cos(p)), 0, 0],
  footL: [bend * 0.5 + 14 * sin(p), 0, 0], footR: [bend * 0.5 - 14 * sin(p), 0, 0],
});
const CLIPS = () => [
  clip('Stehen', 3.2, (p) => ({
    y: 0.004 * sin(p) - 0.004, chest: [1.5 * sin(p), 0, 0], head: [-sin(p), 6 * sin(p) * cos(p), 0],
    armL: [2 * sin(p), 0, -6], armR: [2 * sin(p + 0.5), 0, 6], foreL: [10, 0, 0], foreR: [10, 0, 0],
  })),
  clip('Gehen', 1.0, (p) => ({
    ...stride(p, 27, 42, 3), y: -0.022 + 0.018 * cos(2 * p), hips: [0, 5 * sin(p), 0], chest: [-3, -9 * sin(p), 0], head: [2, 4 * sin(p), 0],
    armL: [-24 * sin(p), 0, -5], armR: [24 * sin(p), 0, 5], foreL: [16 - 8 * sin(p), 0, 0], foreR: [16 + 8 * sin(p), 0, 0],
  })),
  clip('Rennen', 0.64, (p) => ({
    ...stride(p, 46, 78, 9), y: -0.035 + 0.04 * abs(cos(p)), hips: [-6, 8 * sin(p), 0], spine: [-6, 0, 0], chest: [-4, -14 * sin(p), 0], head: [12, 6 * sin(p), 0],
    armL: [-46 * sin(p), 0, -9], armR: [46 * sin(p), 0, 9], foreL: [82, 0, 0], foreR: [82, 0, 0],
  })),
  clip('Springen', 1, (p) => ({
    legL: [42 + 3 * sin(p), 0, 0], shinL: [-68, 0, 0], legR: [-6, 0, 0], shinR: [-38 + 4 * sin(p), 0, 0], footL: [-15, 0, 0], footR: [-25, 0, 0],
    chest: [-5, 0, 0], armL: [30, 0, -42 + 5 * sin(p)], armR: [-18, 0, 42 - 5 * sin(p)], foreL: [35, 0, 0], foreR: [35, 0, 0],
  })),
  clip('Schwimmen', 1.5, (p) => ({
    hips: [-68, 0, 7 * sin(p)], y: -0.05 + 0.03 * sin(2 * p), chest: [6, 0, 0], neck: [18, 0, 0], head: [30, 0, 0],
    legL: [14 * sin(3 * p) - 4, 0, 0], legR: [-14 * sin(3 * p) - 4, 0, 0], shinL: [-12, 0, 0], shinR: [-12, 0, 0], footL: [-45, 0, 0], footR: [-45, 0, 0],
    armL: [90 + 85 * sin(p), 0, -18 - 18 * cos(p)], armR: [90 - 85 * sin(p), 0, 18 - 18 * cos(p)], foreL: [22, 0, 0], foreR: [22, 0, 0],
  })),
  clip('Sitzen', 3, (p) => ({
    y: -0.42, chest: [2 * sin(p), 0, 0], legL: [82, 0, -6], legR: [82, 0, 6], shinL: [-70, 0, 0], shinR: [-70, 0, 0],
    armL: [52, 0, -4], armR: [52, 0, 4], foreL: [34, 0, 0], foreR: [34, 0, 0],
  })),
  clip('Zielen', 2.4, (p) => ({
    ...AIM, chest: [sin(p), -18, 0], head: [0, 16, 0], legL: [8, 0, -5], legR: [-6, 0, 5], shinL: [-10, 0, 0], shinR: [-8, 0, 0], y: -0.012,
  })),
  clip('Zielen gehen', 0.9, (p) => ({ ...stride(p, 26, 42, 5), ...AIM, y: -0.03 + 0.016 * cos(2 * p), chest: [-2, -18, 0], head: [0, 16, 0] })),
  clip('Zielen rennen', 0.62, (p) => ({ ...stride(p, 42, 74, 9), ...AIM, y: -0.04 + 0.035 * abs(cos(p)), spine: [-6, 0, 0], chest: [-4, -18, 0], head: [8, 16, 0] })),
  clip('Gleiten', 2.4, (p) => ({
    hips: [-14, 0, 4 * sin(p)], legL: [-6 + 6 * sin(p), 0, -4], legR: [-6 - 6 * sin(p), 0, 4], shinL: [-22, 0, 0], shinR: [-22, 0, 0],
    armL: [0, 0, -158], armR: [0, 0, 158], foreL: [14, 0, 0], foreR: [14, 0, 0], head: [10, 0, 0],
  })),
  clip('Umfallen', 0.9, (p) => {
    const k = Math.min(1, p / (2 * PI) * 1.25), e = k * k;
    return { y: -0.82 * e, hips: [84 * e, 0, 0], armL: [30 * k, 0, -70 * k], armR: [20 * k, 0, 75 * k], legL: [12 * k, 0, -8 * k], legR: [-4 * k, 0, 10 * k], head: [-12 * k, 0, 0] };
  }),
  clip('Winken', 1.2, (p) => ({
    chest: [0, 0, 2 * sin(p)], head: [0, 0, -5 * sin(p)], armR: [0, 0, 142], foreR: [0, 0, 25 + 28 * sin(p * 2)], armL: [0, 0, -6], foreL: [12, 0, 0],
  })),
  clip('Tanzen', 1.8, (p) => ({
    y: -0.05 + 0.03 * cos(2 * p), hips: [0, 16 * sin(p), 7 * sin(p)], chest: [0, -14 * sin(p), -9 * sin(p)], head: [0, 0, 8 * sin(p)],
    legL: [16, 0, -8 - 7 * sin(p)], legR: [16, 0, 8 - 7 * sin(p)], shinL: [-32, 0, 0], shinR: [-32, 0, 0], footL: [16, 0, 0], footR: [16, 0, 0],
    armL: [60 + 45 * sin(p), 0, -55], armR: [60 - 45 * sin(p), 0, 55], foreL: [85, 0, 0], foreR: [85, 0, 0],
  })),
];
export const FIGURE_CLIPS = ['Stehen', 'Gehen', 'Rennen', 'Springen', 'Schwimmen', 'Sitzen', 'Zielen', 'Zielen gehen', 'Zielen rennen', 'Gleiten', 'Umfallen', 'Winken', 'Tanzen'];

export function makeFigure() {
  const k = 1 / 1.8, one = [1, 1, 1], none = [0, 0, 0, 1];
  const nodes = [{ parent: -1, t: [0, -0.5, 0], r: none, s: [k, k, k] }], palette = [];
  NAMES.forEach((name, i) => {
    const [parent, p] = BONES[name];
    nodes.push({ parent: parent ? NAMES.indexOf(parent) + 1 : 0, t: parent ? v3.sub(p, BONES[parent][1]) : p, r: none, s: one });
    palette.push({ node: i + 1, inverseBind: mat4.compose(mat4.create(), v3.scale(p, -1), none, one) });
  });
  const parts = bodyParts();
  parts.skeleton = prepareSkeleton({ nodes, palette, clips: CLIPS() });
  return parts;
}
