// Eigener Thread der Blockwelt: erzeugt Chunks, rechnet Licht und Netze.
import { VoxelCore, chunkKey } from './voxel.js';

let core = null, running = false, turn = 0;
const queue = [], dirty = new Map(), sent = new Set();

function work() {
  // Änderungen des Spielers gehen vor neuen Chunks; bei Dauerbetrieb durch Wasser kommt jeder dritte Auftrag aus der Warteschlange.
  const next = dirty.size && !(queue.length && ++turn % 3 === 0) ? dirty.entries().next().value : null, job = next ? next[1] : queue.shift();
  if (!job) { running = false; return; }
  const key = chunkKey(job.cx, job.cz);
  dirty.delete(key);
  const c = core.build(job.cx, job.cz);
  sent.add(key);
  postMessage(c, [c.blocks.buffer, c.light.buffer, c.solid.buffer, c.water.buffer]);
  setTimeout(work, 0);
}
const wake = () => { if (!running) { running = true; setTimeout(work, 0); } };

onmessage = ({ data: m }) => {
  if (m.typ === 'start') core = new VoxelCore(m.seed, m.edits);
  if (m.typ === 'lade') { queue.push(m); wake(); }
  if (m.typ === 'nah') {
    core.forget(m.cx, m.cz, m.radius);
    for (const key of sent) if (!core.chunks.has(key)) sent.delete(key);
  }
  if (m.typ === 'setze') {
    core.set(m.x, m.y, m.z, m.id);
    const cx = m.x >> 4, cz = m.z >> 4;
    const around = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
    const ax = m.x & 15, az = m.z & 15, touches = (i, j) => (!i || (i > 0 ? ax === 15 : !ax)) && (!j || (j > 0 ? az === 15 : !az)); // Wasser ändert Nachbarn nur am Rand
    for (const [i, j] of around) { if (m.wasser && !touches(i, j)) continue; const key = chunkKey(cx + i, cz + j); if (sent.has(key) && !dirty.has(key)) dirty.set(key, { cx: cx + i, cz: cz + j }); }
    wake();
  }
};
