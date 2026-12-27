import test from 'node:test';
import assert from 'node:assert/strict';
import { mat4, quat, v3 } from '../engine/math.js';
import { Scene } from '../engine/scene.js';
import { Body, PhysicsWorld } from '../engine/physics.js';

const near = (a, b, eps = 1e-4) => assert.ok(Math.abs(a - b) <= eps, `${a} ist nicht nahe ${b}`);
const run = (w, seconds) => { for (let i = 0; i < seconds * 60; i++) w.step(1 / 60); };
const ground = () => new Body({ type: 'static', half: [50, 0.5, 50], position: [0, -0.5, 0] });

test('Matrix-Inverse und Euler-Umrechnung', () => {
  const m = mat4.compose(mat4.create(), [3, -2, 5], quat.fromEuler([20, 130, -40]), [1, 2, 3]);
  mat4.mul(m, mat4.invert(m)).forEach((v, i) => near(v, i % 5 ? 0 : 1));
  for (const e of [[20, 130, -40], [-70, -10, 5], [0, 179, 90]]) {
    quat.toEuler(quat.fromEuler(e)).forEach((v, i) => near(v, e[i], 1e-3));
  }
  const d = v3.norm([1, -2, 3]);
  quat.rotate(quat.look(d), [0, 0, -1]).forEach((v, i) => near(v, d[i]));
});

test('Szene übersteht Speichern und Laden', () => {
  const s = new Scene('Test');
  const a = s.spawn({ name: 'A', position: [1, 2, 3], mesh: { color: [1, 0, 0] } });
  s.spawn({ name: 'B', position: [1, 0, 0], parent: a, light: {} });
  const t = Scene.deserialize(JSON.parse(JSON.stringify(s.serialize())));
  assert.deepEqual(t.serialize(), s.serialize());
  assert.deepEqual(t.find('B').worldPosition(), [2, 2, 3]);
  assert.throws(() => t.find('A').setParent(t.find('B')));
  t.destroy(t.find('A'));
  t.flushDestroyed();
  assert.equal(t.entities.length, 0);
});

test('Kugel und Box kommen auf dem Boden zur Ruhe und schlafen', () => {
  const w = new PhysicsWorld();
  w.add(ground());
  const s = w.add(new Body({ shape: 'sphere', position: [0, 4, 0] }));
  const b = w.add(new Body({ position: [5, 4, 0], rotation: quat.fromEuler([30, 20, 10]) }));
  run(w, 6);
  near(s.p[1], 0.5, 0.02);
  near(b.p[1], 0.5, 0.02);
  assert.ok(s.sleeping && b.sleeping);
});

test('Turm aus 10 Boxen bleibt stehen', () => {
  const w = new PhysicsWorld();
  w.add(ground());
  const boxes = Array.from({ length: 10 }, (_, i) => w.add(new Body({ position: [0, 0.5 + i, 0] })));
  run(w, 10);
  boxes.forEach((b, i) => { near(b.p[1], 0.5 + i, 0.06); near(Math.hypot(b.p[0], b.p[2]), 0, 0.05); });
  assert.ok(boxes.every((b) => b.sleeping));
  w.remove(boxes[0]);
  run(w, 3);
  near(boxes[1].p[1], 0.5, 0.05);
});

test('Elastischer Stoß erhält den Impuls', () => {
  const w = new PhysicsWorld({ gravity: [0, 0, 0] });
  const mk = (x, v, mass) => {
    const b = w.add(new Body({ shape: 'sphere', mass, restitution: 1, friction: 0, linearDamping: 0, position: [x, 0, 0] }));
    b.v = [v, 0, 0];
    return b;
  };
  const a = mk(-2, 5, 2), b = mk(2, 0, 1);
  run(w, 2);
  near(a.v[0] * 2 + b.v[0], 10, 1e-6);
  near(a.v[0], 5 / 3, 0.05);
  near(b.v[0], 20 / 3, 0.05);
});

test('Reibung entscheidet über Rutschen auf der Schräge', () => {
  for (const [friction, slides] of [[0.9, false], [0.1, true]]) {
    const w = new PhysicsWorld();
    const q = quat.fromEuler([0, 0, 20]);
    w.add(new Body({ type: 'static', half: [50, 0.5, 5], rotation: q, friction }));
    const b = w.add(new Body({ position: quat.rotate(q, [0, 1, 0]), rotation: q, friction }));
    const start = [...b.p];
    run(w, 2);
    assert.equal(v3.dist(b.p, start) > 1, slides, `Reibung ${friction}`);
  }
});

test('Bewegte Plattform trägt eine Box', () => {
  const w = new PhysicsWorld();
  const p = w.add(new Body({ type: 'kinematic', half: [2, 0.25, 2] }));
  const b = w.add(new Body({ position: [0, 0.75, 0], friction: 0.9 }));
  run(w, 0.5);
  p.v = [2, 0, 0];
  run(w, 2);
  near(b.p[0], p.p[0], 0.3);
});

test('Trigger und Raycast', () => {
  const w = new PhysicsWorld();
  w.add(ground());
  w.add(new Body({ type: 'static', trigger: true, position: [0, 3, 0] }));
  const s = w.add(new Body({ shape: 'sphere', position: [0, 6, 0] }));
  let hits = 0;
  for (let i = 0; i < 180; i++) { w.step(1 / 60); hits += w.events.filter((e) => e.trigger).length; }
  assert.equal(hits, 1);
  near(s.p[1], 0.5, 0.02);
  const hit = w.raycast([10, 5, 0], [0, -1, 0]);
  near(hit.distance, 5);
  assert.deepEqual(hit.normal.map((v) => v + 0), [0, 1, 0]);
  assert.equal(w.raycast([10, 5, 0], [0, 1, 0]), null);
});
