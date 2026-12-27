// Fertige Baugruppen für Szenen.
// Fahrbares Auto: Karosserie mit Physik, vier Räder als Kinder.
export function auto(scene, position, { name = 'Auto', color = [0.8, 0.15, 0.1], yaw = 0 } = {}) {
  const car = scene.spawn({
    name, position, euler: [0, yaw, 0], mesh: { shape: 'car', color },
    body: { type: 'dynamic', size: [1.8, 0.62, 4.1], mass: 14, friction: 0.25, restitution: 0.1, linearDamping: 0.05, angularDamping: 0.6, buoyancy: 1.1 },
    script: { name: 'Fahrzeug' }, sound: { file: 'motor', volume: 0, range: 45 },
  });
  [[-0.86, -1.32], [0.86, -1.32], [-0.86, 1.32], [0.86, 1.32]].forEach(([x, z], i) => scene.spawn({ name: `Rad ${i + 1}`, position: [x, -0.12, z], mesh: { shape: 'wheel' }, parent: car }));
  return car;
}

export function boot(scene, position, { name = 'Boot', color = [0.95, 0.95, 0.92], yaw = 0 } = {}) {
  return scene.spawn({
    name, position, euler: [0, yaw, 0], mesh: { shape: 'boat', color },
    body: { type: 'dynamic', size: [1.9, 0.75, 4.8], mass: 10, friction: 0.4, angularDamping: 1.5, buoyancy: 2.1 },
    script: { name: 'Fahrzeug', params: { boot: true, motor: 9, tempo: 15, lenkung: 40 } }, sound: { file: 'motor', volume: 0, range: 45 },
  });
}
