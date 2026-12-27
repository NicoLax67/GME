import { terrainOf } from './terrain.js';

// Wellen: dieselbe Formel in JavaScript (Auftrieb) und GLSL (Bild).
const WAVES = [ // Richtung, Wellenlänge, Anteil
  [0.8, 0.6, 23, 0.5], [-0.35, 0.94, 13, 0.28], [0.98, -0.2, 7.1, 0.14], [-0.7, -0.71, 3.9, 0.08],
].map(([x, z, length, part]) => {
  const k = (Math.PI * 2) / length;
  return { x: x * k, z: z * k, speed: Math.sqrt(9.81 * k), part };
});

export const waveHeight = (x, z, t, amplitude) =>
  amplitude * WAVES.reduce((s, w) => s + w.part * Math.sin(x * w.x + z * w.z + t * w.speed), 0);

const f = (v) => v.toFixed(6);
// Ergebnis: Steigung in x, Höhe, Steigung in z
export const WAVES_GLSL = `
vec3 waves(vec2 p, float t, float amp) {
  vec3 r = vec3(0.0); float a;
${WAVES.map((w) => `  a = p.x * ${f(w.x)} + p.y * ${f(w.z)} + t * ${f(w.speed)}; r += ${f(w.part)} * vec3(cos(a) * ${f(w.x)}, sin(a), cos(a) * ${f(w.z)});`).join('\n')}
  return r * amp;
}
`;

// Wasser an einer Stelle: {y, flow} oder null. Meer und Flüsse zählen gleich.
export function waterAt(scene, x, z, t) {
  let best = null;
  for (const e of scene.landscape()) {
    const c = e.components.terrain;
    if (c?.rivers.length && e.active) {
      const r = terrainOf(c).riverAt(x - e.position[0], z - e.position[2]);
      if (r && (!best || r.y + e.position[1] > best.y)) best = { y: r.y + e.position[1], flow: r.flow };
    }
    const w = e.components.water;
    if (!w || !e.active || Math.abs(x - e.position[0]) > w.size / 2 || Math.abs(z - e.position[2]) > w.size / 2) continue;
    const h = e.position[1] + waveHeight(x, z, t, w.waves);
    if (!best || h > best.y) best = { y: h, flow: null };
  }
  return best;
}
export const waterHeight = (scene, x, z, t) => waterAt(scene, x, z, t)?.y ?? null;
