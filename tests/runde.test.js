// Dauert am längsten, deshalb eigene Datei: läuft neben den anderen Tests.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine } from '../engine/index.js';
import { nebelring } from '../games/nebelring.js';

test('Nebelring: eine ganze Runde endet mit genau einem Sieger', () => {
  const errors = [], engine = new Engine({ log: { error: (m) => errors.push(m) } });
  engine.load(nebelring());
  engine.play();
  const run = (n) => { for (let i = 0; i < n; i++) { engine.step(); engine.input.consume(); } };
  const runde = engine.script(engine.scene.find('Spielleiter'), 'Runde');
  for (let t = 0; t < 330 && runde.lebend.length > 1; t += 5) run(300);
  assert.equal(runde.lebend.length, 1);
  assert.deepEqual(errors, []);
});
