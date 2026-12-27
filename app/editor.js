import { AudioEngine, BUILTIN_SCRIPTS, LOOP_NAMES, COMPONENTS, Engine, Input, SHAPES, Scene, clamp, mat4, parseGLB, quat, rayBox, terrainOf, v3 } from '../engine/index.js';
import { MODEL_SHAPES, PATTERN_NAMES, Renderer } from '../engine/renderer.js';
import { TEMPLATES } from '../games/templates.js';
import { api, createHud, h, loadModel, loadModels, loadSounds, openScene, put } from './common.js';
import { RIVER } from '../engine/river.js';
import { auto, boot } from '../games/bausteine.js';

const $ = (id) => document.getElementById(id);
const canvas = $('canvas'), overlay = $('overlay'), ctx = overlay.getContext('2d');

// ---------- Konsole ----------
function print(text, kind = '') {
  const c = $('console'), last = c.lastElementChild;
  if (last?.dataset.text === text) {
    last.dataset.n = Number(last.dataset.n) + 1;
    last.textContent = `${text}  (${last.dataset.n}x)`;
    return;
  }
  const line = h('div', { className: kind }, text);
  Object.assign(line.dataset, { text, n: 1 });
  c.append(line);
  while (c.children.length > 200) c.firstChild.remove();
  c.scrollTop = c.scrollHeight;
}
const log = { log: (m) => print(String(m)), error: (m) => { print(String(m), 'error'); showTab('console'); } };
const attempt = async (fn) => { try { await fn(); } catch (err) { console.error(err); log.error(err.message); } };

function showTab(id) {
  for (const b of document.querySelectorAll('[data-tab]')) {
    b.classList.toggle('on', b.dataset.tab === id);
    $(b.dataset.tab).hidden = b.dataset.tab !== id;
  }
}
document.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => showTab(b.dataset.tab); });

// ---------- Zustand ----------
let engine;
try {
  engine = new Engine({ renderer: new Renderer(canvas), input: new Input(canvas), audio: new AudioEngine(), log });
} catch (err) {
  document.body.textContent = err.message;
  throw err;
}
const { renderer } = engine;
const hud = createHud($('hud'), engine);
const cam = { position: [9, 7, 13], yaw: 35, pitch: -22, fov: 60 };
let selected = null, mode = 'move', snap = false, dirty = false;
let history = [], cursor = -1, restore = null;
const snapshot = () => JSON.stringify(engine.scene.serialize());

function commit() {
  if (engine.playing) return;
  const s = snapshot();
  if (s === history[cursor]) return;
  history = [...history.slice(0, cursor + 1), s].slice(-60);
  cursor = history.length - 1;
  setDirty(true);
}

function setDirty(v) {
  dirty = v;
  document.title = `${v ? '• ' : ''}${engine.scene.name} – GME`;
  $('undo').disabled = engine.playing || cursor <= 0;
  $('redo').disabled = engine.playing || cursor >= history.length - 1;
}

function show(scene) {
  const id = selected?.id;
  engine.load(scene);
  selected = scene.byId.get(id) ?? null;
  $('name').value = scene.name;
  refreshAll();
}

function travel(d) {
  finishRiver(false);
  if (engine.playing || !history[cursor + d]) return;
  cursor += d;
  show(Scene.deserialize(JSON.parse(history[cursor])));
  setDirty(true);
}

async function open(kind, name) {
  if (engine.playing) stop();
  finishRiver(false);
  const scene = await openScene(kind, name);
  await loadModels(renderer, scene, log);
  await loadSounds(engine.audio, scene, log);
  selected = null;
  show(scene);
  history = [snapshot()];
  cursor = 0;
  setDirty(false);
  const c = scene.entities.find((e) => e.get('camera'));
  if (c) {
    cam.position = c.worldPosition();
    [cam.pitch, cam.yaw] = quat.toEuler(c.rotation);
  }
  print(`"${scene.name}" geöffnet: ${scene.entities.length} Objekte`);
}

async function save() {
  if (engine.playing) { log.error('Zum Speichern erst das Spiel stoppen'); return false; }
  commit();
  await put('szenen', engine.scene.name, snapshot());
  setDirty(false);
  print(`Gespeichert: projekte/szenen/${engine.scene.name}.json`);
  await listScenes();
  return true;
}

async function listScenes() {
  const saved = await (await api('szenen')).json();
  const group = (label, items) => h('optgroup', { label }, ...items.map(([value, text]) => h('option', { value }, text)));
  $('open').replaceChildren(h('option', { value: '' }, 'Öffnen …'),
    group('Vorlagen', Object.entries(TEMPLATES).map(([k, [t]]) => [`vorlage:${k}`, t])),
    ...(saved.length ? [group('Gespeichert', saved.map((n) => [`szene:${n}`, n]))] : []));
}

// ---------- Spielen ----------
function play() {
  finishRiver(false);
  commit();
  restore = snapshot();
  engine.audio.unlock();
  engine.input.captureMouse = true;
  engine.play();
  canvas.focus();
  modeChanged();
}
function stop() {
  document.exitPointerLock?.();
  engine.stop();
  engine.hud = {};
  show(Scene.deserialize(JSON.parse(restore)));
  modeChanged();
}
function modeChanged() {
  const p = engine.playing;
  $('play').textContent = p ? 'Stoppen' : 'Spielen';
  $('play').classList.toggle('on', p);
  $('pause').disabled = !p;
  $('pause').classList.toggle('on', p && engine.paused);
  $('editor').classList.toggle('playing', p);
  setDirty(dirty);
}

// ---------- Objektliste ----------
function refreshTree() {
  const filter = $('filter').value.toLowerCase(), rows = [], max = 400;
  let total = 0;
  const add = (e, depth) => {
    if (!filter || e.name.toLowerCase().includes(filter)) {
      total++;
      if (rows.length < max) {
        rows.push(h('button', {
          className: `row${e === selected ? ' on' : ''}`, style: `padding-left:${8 + depth * 14}px`,
          onclick: () => select(e), ondblclick: focusSelected,
        }, e.name));
      }
    }
    for (const c of e.children) add(c, depth + 1);
  };
  for (const e of engine.scene.entities) if (!e.parent) add(e, 0);
  if (total > max) rows.push(h('div', { className: 'note' }, `${total - max} weitere, bitte suchen`));
  $('tree').replaceChildren(...rows);
}

function select(e) {
  selected = e;
  refreshTree();
  refreshInspector();
}
function refreshAll() { refreshTree(); refreshInspector(); refreshScripts(); }

// ---------- Inspektor ----------
const LABELS = {
  mesh: 'Aussehen', body: 'Physik', light: 'Licht', camera: 'Kamera', particles: 'Partikel', script: 'Skripte', terrain: 'Gelände', grass: 'Gras', water: 'Wasser', voxel: 'Blockwelt', 'voxel.water': 'Wasserfarbe', animation: 'Animation', sound: 'Sound',
  opacity: 'Deckkraft', width: 'Breite', buoyancy: 'Auftrieb', seed: 'Zufallszahl', height: 'Höhe', hills: 'Hügelbreite', resolution: 'Auflösung', island: 'Insel',
  sand: 'Strand bis', 'terrain.snow': 'Schnee ab', depth: 'Tiefe', step: 'Wasserfall-Höhe', density: 'Dichte', tip: 'Spitzenfarbe', flowers: 'Blumen', distance: 'Sichtweite', minHeight: 'Ab Höhe', maxHeight: 'Bis Höhe',
  clarity: 'Klarheit', waves: 'Wellen', foam: 'Schaum', clip: 'Bewegung', loop: 'Wiederholen', fade: 'Überblenden', file: 'Klang', volume: 'Lautstärke', autoplay: 'Sofort starten', wind: 'Wind', rain: 'Regen', snow: 'Schnee', pitch: 'Tonhöhe',
  shape: 'Form', color: 'Farbe', metallic: 'Metall', roughness: 'Rauheit', emissive: 'Leuchtfarbe', emissiveStrength: 'Leuchtkraft',
  pattern: 'Muster', castShadow: 'Schatten', type: 'Art', mass: 'Masse', friction: 'Reibung', restitution: 'Sprungkraft',
  trigger: 'Auslöser', fixedRotation: 'Nicht drehen', linearDamping: 'Luftwiderstand', angularDamping: 'Drehbremse',
  intensity: 'Stärke', range: 'Reichweite', fov: 'Sichtfeld', rate: 'Pro Sekunde', lifetime: 'Lebensdauer', speed: 'Tempo',
  spread: 'Streuung', size: 'Größe', gravity: 'Schwerkraft', brightness: 'Helligkeit',
  zenith: 'Himmel oben', horizon: 'Horizont', ground: 'Boden', sunColor: 'Sonnenfarbe', sunIntensity: 'Sonnenstärke',
  sunAzimuth: 'Sonnenrichtung', sunElevation: 'Sonnenhöhe', ambient: 'Umgebungslicht', fogDensity: 'Nebel', volumetric: 'Lichtstrahlen',
  stars: 'Sterne', clouds: 'Wolken', exposure: 'Belichtung', bloom: 'Bloom', ssao: 'Umgebungsverdeckung', ssr: 'Spiegelungen',
};
const OPTIONS = {
  'mesh.shape': () => [...Object.keys(SHAPES), ...MODEL_SHAPES, ...[...renderer.models.keys()].map((m) => `model:${m}`)],
  'mesh.pattern': () => PATTERN_NAMES,
  'body.type': () => ['static', 'dynamic', 'kinematic'],
  'body.shape': () => ['box', 'sphere', 'capsule'],
  'animation.clip': () => (renderer.model(selected?.get('mesh')?.shape ?? 'figure')?.skeleton?.clips ?? []).map((c) => c.name),
  'sound.file': () => [...LOOP_NAMES, ...engine.audio.files.keys()],
};
const NAMES = {
  box: 'Box', sphere: 'Kugel', cylinder: 'Zylinder', cone: 'Kegel', capsule: 'Kapsel', torus: 'Ring', crystal: 'Kristall',
  figure: 'Figur', car: 'Auto', wheel: 'Rad', boat: 'Boot', blaster: 'Blaster', glider: 'Gleiter', mantle: 'Mantel', mirror: 'Spiegel', mist: 'Nebelwand',
  wasserfall: 'Wasserfall', regen: 'Regen', motor: 'Motor', tree: 'Laubbaum', pine: 'Kiefer', palm: 'Palme', bush: 'Busch', rock: 'Fels', meer: 'Meer', wind: 'Wind', feuer: 'Feuer',
  none: 'Keins', grid: 'Leuchtgitter', checker: 'Schachbrett', brick: 'Ziegel', plaster: 'Putz', wood: 'Holz', shingle: 'Schindeln', static: 'Fest', dynamic: 'Beweglich', kinematic: 'Per Skript bewegt',
};
const UNIT = new Set(['metallic', 'roughness', 'spread', 'bloom', 'clouds', 'restitution', 'opacity', 'volume', 'flowers', 'foam']);
const hex = (c) => `#${c.map((v) => Math.round(clamp(v, 0, 1) * 255).toString(16).padStart(2, '0')).join('')}`;
const unhex = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16) / 255);
const field = (label, input) => h('label', { className: 'field' }, h('span', { title: label }, label), input);
const vector = (values, apply) => h('div', { className: 'vec' }, ...values.map((v, i) => number(v, (x) => { values[i] = x; apply(values); })));
const number = (value, onInput, props = {}) => h('input', {
  type: 'number', step: 'any', value: String(Math.round(value * 1000) / 1000), onchange: commit, ...props,
  oninput: (e) => { if (Number.isFinite(e.target.valueAsNumber)) onInput(e.target.valueAsNumber); },
});

function control(obj, key, path) {
  const v = obj[key], set = (x) => { obj[key] = x; };
  if (OPTIONS[path]) {
    const options = OPTIONS[path]();
    if (!options.includes(v)) options.push(v);
    return h('select', { onchange: (e) => { set(e.target.value); commit(); } },
      ...options.map((o) => h('option', { value: o, selected: o === v }, NAMES[o] ?? o.replace('model:', 'Modell: '))));
  }
  if (typeof v === 'boolean') return h('input', { type: 'checkbox', checked: v, onchange: (e) => { set(e.target.checked); commit(); } });
  if (key === 'size' && Array.isArray(v)) return vector([...v], (x) => set([...x]));
  if (Array.isArray(v)) return h('input', { type: 'color', value: hex(v), oninput: (e) => set(unhex(e.target.value)), onchange: commit });
  if (typeof v === 'string') return h('input', { value: v, oninput: (e) => set(e.target.value), onchange: commit });
  return number(v, set, UNIT.has(key) ? { min: 0, max: 1, step: 0.05 } : {});
}

const fields = (obj, prefix) => Object.keys(obj).filter((k) => !['strokes', 'rivers', 'clear', 'edits'].includes(k)).map((k) => field(LABELS[`${prefix}.${k}`] ?? LABELS[k] ?? k, control(obj, k, `${prefix}.${k}`)));

function scriptFields(e, c) {
  const names = [...new Set([...Object.keys(engine.scene.scripts), ...Object.keys(BUILTIN_SCRIPTS)])];
  const out = c.list.flatMap((s, i) => {
    let defaults = {};
    try {
      const src = engine.scene.scripts[s.name];
      defaults = (src !== undefined ? new Function('v3', 'quat', src)(v3, quat) : BUILTIN_SCRIPTS[s.name]?.())?.defaults ?? {};
    } catch { /* Syntaxfehler meldet der Skripteditor */ }
    const values = { ...defaults, ...s.params };
    const proxy = new Proxy(values, { set(t, k, v) { t[k] = v; s.params[k] = v; return true; } });
    return [
      h('h3', {}, s.name, h('button', { title: 'Skript entfernen', onclick: () => { c.list.splice(i, 1); commit(); refreshInspector(); } }, '✕')),
      ...Object.keys(values).map((k) => field(k, control(proxy, k, ''))),
    ];
  });
  out.push(h('select', { onchange: (ev) => { c.list.push({ name: ev.target.value, params: {} }); commit(); refreshInspector(); } },
    h('option', { value: '' }, 'Skript anhängen …'), ...names.filter((n) => !c.list.some((s) => s.name === n)).map((n) => h('option', { value: n }, n))));
  return out;
}

// Ein Abschnitt pro Fluss: Regler und Löschen
const riverFields = (c) => c.rivers.flatMap((r, i) => [
  h('h3', {}, `Fluss ${i + 1}`, h('button', { title: 'Fluss löschen', onclick: () => { c.rivers.splice(i, 1); commit(); refreshInspector(); } }, '✕')),
  ...['width', 'depth', 'speed', 'step'].map((k) => field(LABELS[k], h('input', {
    type: 'number', step: 'any', min: 0, value: String(r[k] ?? RIVER[k]),
    onchange: (ev) => { const v = ev.target.valueAsNumber; if (v >= 0) { r[k] = v; commit(); } }, // erst am Ende, das Tal wird neu gegraben
  }))),
]);

function refreshInspector() {
  const root = $('right');
  if (!selected) {
    root.replaceChildren(h('section', {}, h('h3', {}, 'Umgebung'), ...fields(engine.scene.environment, 'env')));
    return;
  }
  const e = selected;
  const parents = engine.scene.entities.length < 500 ? engine.scene.entities.filter((p) => {
    for (let x = p; x; x = x.parent) if (x === e) return false;
    return true;
  }) : [];
  const missing = Object.keys(COMPONENTS).filter((k) => !e.get(k));
  root.replaceChildren(
    h('section', {},
      field('Name', h('input', { value: e.name, oninput: (ev) => { e.name = ev.target.value; }, onchange: () => { commit(); refreshTree(); } })),
      field('Position', vector([...e.position], (v) => { e.position = [...v]; })),
      field('Drehung', vector(quat.toEuler(e.rotation), (v) => { e.rotation = quat.fromEuler(v); })),
      field('Größe', vector([...e.scale], (v) => { e.scale = [...v]; })),
      parents.length ? field('Gehört zu', h('select', {
        onchange: (ev) => { e.setParent(engine.scene.byId.get(Number(ev.target.value)) ?? null); commit(); refreshTree(); },
      }, h('option', { value: 0 }, '(nichts)'), ...parents.map((p) => h('option', { value: p.id, selected: p === e.parent }, p.name)))) : null),
    ...Object.entries(e.components).map(([type, c]) => h('section', {},
      h('h3', {}, LABELS[type], h('button', { title: 'Entfernen', onclick: () => { e.remove(type); commit(); refreshInspector(); } }, '✕')),
      ...(type === 'script' ? scriptFields(e, c) : fields(c, type)), ...(type === 'terrain' ? riverFields(c) : []))),
    h('section', {}, h('select', { disabled: !missing.length, onchange: (ev) => { e.add(ev.target.value); commit(); refreshInspector(); } },
      h('option', { value: '' }, 'Komponente hinzufügen …'), ...missing.map((k) => h('option', { value: k }, LABELS[k])))),
  );
}

// ---------- Skripte ----------
const NEW_SCRIPT = `// this.entity, this.engine, this.scene, this.input, this.params
// Hilfen: v3 (Vektoren), quat (Drehungen)
return {
  defaults: { tempo: 1 },
  start() {},
  update(dt) {
    this.entity.position[1] += Math.sin(this.engine.time * 3) * this.params.tempo * dt;
  },
  // onCollision(other, info) {},
  // onTrigger(other) {},
};
`;
function refreshScripts() {
  const list = $('script-list'), old = list.value, names = Object.keys(engine.scene.scripts);
  list.replaceChildren(...names.map((n) => h('option', { value: n }, n)));
  list.value = names.includes(old) ? old : names[0] ?? '';
  $('code').value = engine.scene.scripts[list.value] ?? '';
  $('code').disabled = $('script-delete').disabled = !names.length;
}
$('script-list').onchange = refreshScripts;
$('script-new').onclick = () => {
  let i = 1;
  while (engine.scene.scripts[`Skript ${i}`] !== undefined) i++;
  engine.scene.scripts[`Skript ${i}`] = NEW_SCRIPT;
  commit();
  refreshAll();
  $('script-list').value = `Skript ${i}`;
  refreshScripts();
};
$('script-delete').onclick = () => { delete engine.scene.scripts[$('script-list').value]; commit(); refreshAll(); };
$('code').oninput = () => { engine.scene.scripts[$('script-list').value] = $('code').value; };
$('code').onchange = () => {
  try {
    new Function('v3', 'quat', $('code').value);
    print(`Skript "${$('script-list').value}" ist gültig`);
  } catch (err) { log.error(`Skript "${$('script-list').value}": ${err.message}`); }
  commit();
  refreshInspector();
};
$('code').onkeydown = (e) => {
  if (e.key !== 'Tab') return;
  e.preventDefault();
  e.target.setRangeText('  ', e.target.selectionStart, e.target.selectionEnd, 'end');
  e.target.dispatchEvent(new Event('input'));
};

// ---------- Objekte anlegen und bearbeiten ----------
const forward = () => quat.rotate(cameraRotation(), [0, 0, -1]);
const PRESETS = {
  'Box (beweglich)': { mesh: {}, body: { type: 'dynamic' } },
  'Kugel (beweglich)': { mesh: { shape: 'sphere' }, body: { type: 'dynamic', shape: 'sphere' } },
  'Boden / Plattform': { scale: [10, 1, 10], mesh: { pattern: 'checker' }, body: {} },
  Zylinder: { mesh: { shape: 'cylinder' } }, Kegel: { mesh: { shape: 'cone' } }, Kapsel: { mesh: { shape: 'capsule' } },
  Ring: { mesh: { shape: 'torus' } }, Kristall: { mesh: { shape: 'crystal' } },
  Gelände: { position: [0, 0, 0], terrain: {}, grass: {} }, Wasser: { position: [0, 0, 0], water: {} }, Blockwelt: { position: [0, 0, 0], voxel: {} },
  Laubbaum: { scale: 8, mesh: { shape: 'tree', color: [1, 1, 1] }, body: { width: 0.06 } }, Kiefer: { scale: 9, mesh: { shape: 'pine', color: [1, 1, 1] }, body: { width: 0.05 } },
  Palme: { scale: 8, mesh: { shape: 'palm', color: [1, 1, 1] }, body: { width: 0.07 } }, Busch: { scale: 1.5, mesh: { shape: 'bush', color: [1, 1, 1] } },
  Fels: { scale: 2, mesh: { shape: 'rock', color: [1, 1, 1] }, body: { width: 0.8 } }, Glasscheibe: { scale: [3, 3, 0.1], mesh: { color: [0.8, 0.95, 1], opacity: 0.12, roughness: 0.05 }, body: {} },
  'Figur (spielbar)': {
    name: 'Spieler', scale: 1.8, mesh: { shape: 'figure', color: [0.85, 0.25, 0.2] }, animation: {},
    body: { type: 'dynamic', shape: 'capsule', width: 0.36, mass: 2, friction: 0, restitution: 0, fixedRotation: true, buoyancy: 1.25 }, script: [{ name: 'Figurensteuerung' }, { name: 'Mehrspieler' }],
  },
  'Bewohner': {
    scale: 1.7, mesh: { shape: 'figure', color: [0.3, 0.6, 0.8] }, animation: {},
    body: { type: 'dynamic', shape: 'capsule', width: 0.36, mass: 2, fixedRotation: true }, script: { name: 'Umherlaufen' },
  },
  'Auto (fahrbar)': (p) => auto(engine.scene, v3.add(p, [0, 1, 0])), 'Boot (fahrbar)': (p) => boot(engine.scene, [p[0], (engine.waterHeight(p[0], p[2]) ?? p[1]) + 0.5, p[2]]),
  Spiegel: { scale: [3, 2.5, 0.1], mesh: { pattern: 'mirror' }, body: {} },
  Klang: { sound: {} },
  Licht: { light: {} }, Partikel: { particles: {} }, Kamera: { camera: {} }, 'Leeres Objekt': {},
};
$('add').append(h('option', { value: '' }, 'Objekt hinzufügen …'), ...Object.keys(PRESETS).map((k) => h('option', { value: k }, k)));
$('add').onchange = (e) => {
  const key = e.target.value;
  e.target.value = '';
  if (typeof PRESETS[key] === 'function') { // Baugruppen aus mehreren Objekten
    const p = v3.addScaled(cam.position, forward(), 9), e = PRESETS[key]([p[0], engine.groundHeight(p[0], p[2]) ?? p[1], p[2]]);
    commit();
    select(e);
  } else if (PRESETS[key]) addEntity({ name: key.split(' ')[0], ...PRESETS[key] });
};
function addEntity(def) {
  const position = v3.addScaled(cam.position, forward(), 8).map((v) => Math.round(v * 2) / 2);
  const ground = engine.groundHeight(position[0], position[2]);
  if (ground !== null && def.mesh) position[1] = ground + (Array.isArray(def.scale) ? def.scale[1] : def.scale ?? 1) / 2; // auf das Gelände stellen
  const e = engine.scene.spawn({ position, ...def });
  commit();
  select(e);
}
function removeSelected() {
  if (!selected) return;
  engine.scene.destroy(selected);
  if (!engine.playing) engine.scene.flushDestroyed();
  selected = null;
  commit();
  refreshAll();
}
function duplicate() {
  if (!selected) return;
  const copy = (e, parent) => {
    const d = e.serialize();
    const n = engine.scene.spawn({ name: d.name, position: d.position, rotation: d.rotation, scale: d.scale, ...d.components, parent });
    [...e.children].forEach((c) => copy(c, n));
    return n;
  };
  const n = copy(selected, selected.parent);
  commit();
  select(n);
}
function focusSelected() {
  if (!selected) return;
  cam.position = v3.addScaled(selected.worldPosition(), forward(), -Math.max(4, Math.min(60, Math.max(...selected.scale) * 2)));
}

// ---------- Kamera, Auswahl, Gizmo ----------
const cameraRotation = () => quat.fromEuler([cam.pitch, cam.yaw, 0]);
const keys = new Set();
let drag = null, hover = null;

function toScreen(p) {
  const [x, y, w] = mat4.project(engine.lastView.viewProj, p);
  return w > 0.05 ? [(x + 1) / 2 * canvas.clientWidth, (1 - y) / 2 * canvas.clientHeight] : null;
}

function pick(x, y) {
  const { origin, dir } = engine.mouseRay(x, y);
  let best = null, bestT = Infinity;
  for (const e of engine.scene.entities) {
    const c = e.get('mesh'), b = c && renderer.bounds(c.shape), t = e.get('terrain');
    if (t) {
      const hit = terrainOf(t).raycast(v3.sub(origin, e.position), dir, 1000);
      if (hit && hit.t < bestT) { bestT = hit.t; best = e; }
      continue;
    }
    if (!b) {
      const s = !c && toScreen(e.worldPosition()), r = canvas.getBoundingClientRect(); // Symbole (Licht, Kamera ...)
      if (s && Math.hypot(s[0] - x + r.left, s[1] - y + r.top) < 12) return e;
      continue;
    }
    const inv = mat4.invert(e.world);
    const hit = rayBox(mat4.point(inv, origin), mat4.dir(inv, dir), b.min, b.max);
    if (hit && hit.t < bestT) { bestT = hit.t; best = e; }
  }
  return best;
}

// ---------- Gelände formen ----------
let sculpt = false, strokeTimer = 0;
const brush = { radius: 10, strength: 0.6 };
const sculptTarget = () => (selected?.get('terrain') ? selected : engine.scene.entities.find((e) => e.get('terrain')) ?? null);
function sculptPoint(x, y) {
  const e = sculptTarget();
  if (!e) return null;
  const { origin, dir } = engine.mouseRay(x, y), o = v3.sub(origin, e.position);
  const hit = terrainOf(e.get('terrain')).raycast(o, dir, 1000);
  return hit && { e, p: v3.addScaled(o, dir, hit.t) };
}
function sculptStep(dt) {
  if (!drag?.sculpt) return;
  strokeTimer += dt;
  if (strokeTimer < 0.05) return; // höchstens 20 Striche pro Sekunde
  const at = sculptPoint(engine.input.mouse.x, engine.input.mouse.y), r2 = (v) => Math.round(v * 100) / 100;
  if (at) {
    const value = keys.has('ControlLeft') ? drag.level ??= at.p[1] : brush.strength * strokeTimer * 20 * (keys.has('ShiftLeft') ? -1 : 1) * 0.4;
    at.e.get('terrain').strokes.push([r2(at.p[0]), r2(at.p[2]), brush.radius, r2(value), keys.has('ControlLeft') ? 1 : 0]);
  }
  strokeTimer = 0;
}
// Fluss zeichnen: jeder Klick setzt einen Punkt, von der Quelle bis zur Mündung
let river = null;
function finishRiver(keep) {
  if (!river) return;
  if (keep && river.points.length > 1) {
    river.e.get('terrain').rivers.push({ ...RIVER, points: river.points });
    commit();
    select(river.e);
  } else if (keep) print('Ein Fluss braucht mindestens zwei Punkte');
  river = null;
  $('river').classList.remove('on');
  $('river').textContent = 'Fluss zeichnen';
}
$('river').onclick = () => {
  if (river) { finishRiver(true); return; }
  const e = sculptTarget();
  if (!e) { log.error('Füge zuerst ein Gelände hinzu'); return; }
  if (sculpt) $('sculpt').click();
  river = { e, points: [] };
  $('river').classList.add('on');
  $('river').textContent = 'Fluss fertig';
  print('Fluss zeichnen: Punkte von der Quelle bis zur Mündung anklicken, Eingabe beendet, Esc bricht ab');
};
$('sculpt').onclick = () => {
  finishRiver(false);
  if (!sculpt && !sculptTarget()) { log.error('Füge zuerst ein Gelände hinzu'); return; }
  sculpt = !sculpt;
  $('sculpt').classList.toggle('on', sculpt);
  if (sculpt) print('Gelände formen: Ziehen hebt an, Umschalt senkt ab, Strg ebnet ein, Mausrad ändert die Pinselgröße');
};

// Griffe des Gizmos als Bildschirmlinien: [{axis, dir, pts}]
function handles() {
  if (!selected || engine.playing || !engine.lastView) return [];
  const o = [selected.world[12], selected.world[13], selected.world[14]];
  const size = v3.dist(o, cam.position) * 0.16;
  return [0, 1, 2].map((axis) => {
    let dir = [0, 0, 0];
    dir[axis] = 1;
    if (mode === 'scale') dir = v3.norm(mat4.dir(selected.world, dir));
    let pts;
    if (mode === 'rotate') {
      const u = [0, 0, 0], v = [0, 0, 0];
      u[(axis + 1) % 3] = v[(axis + 2) % 3] = size;
      pts = Array.from({ length: 41 }, (_, i) => {
        const a = (i / 40) * Math.PI * 2;
        return toScreen(v3.addScaled(v3.addScaled(o, u, Math.cos(a)), v, Math.sin(a)));
      });
    } else pts = [toScreen(o), toScreen(v3.addScaled(o, dir, size))];
    return { axis, dir, pts, size };
  }).filter((x) => x.pts.every(Boolean));
}

function hitHandle(x, y) {
  let best = null, bd = 9;
  for (const g of handles()) {
    for (let i = 0; i + 1 < g.pts.length; i++) {
      const [a, b] = [g.pts[i], g.pts[i + 1]], d = [b[0] - a[0], b[1] - a[1]], l2 = d[0] ** 2 + d[1] ** 2 || 1;
      const t = clamp(((x - a[0]) * d[0] + (y - a[1]) * d[1]) / l2, mode === 'rotate' ? 0 : 0.15, 1);
      const dist = Math.hypot(x - a[0] - d[0] * t, y - a[1] - d[1] * t);
      if (dist < bd) { bd = dist; best = { ...g, tangent: d, length: Math.sqrt(l2) }; }
    }
  }
  return best;
}

const local = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
canvas.addEventListener('mousedown', (e) => {
  canvas.focus();
  if (engine.playing) return;
  e.preventDefault();
  if (e.button !== 0) { drag = { camera: e.button }; return; }
  if (river) {
    const at = sculptPoint(e.clientX, e.clientY);
    if (at) river.points.push([at.p[0], at.p[2]].map((v) => Math.round(v * 10) / 10));
    return;
  }
  if (sculpt) { drag = { sculpt: true }; strokeTimer = 1 / 20; return; }
  const g = hitHandle(...local(e));
  if (g) {
    drag = { ...g, start: [e.clientX, e.clientY], position: [...selected.position], rotation: [...selected.rotation], scale: [...selected.scale] };
  } else select(pick(e.clientX, e.clientY));
});
addEventListener('mousemove', (e) => {
  if (engine.playing) return;
  if (drag?.sculpt) return;
  if (!drag) { hover = e.target === canvas ? hitHandle(...local(e))?.axis ?? null : null; return; }
  if (drag.camera === 2) {
    cam.yaw -= e.movementX * 0.2;
    cam.pitch = clamp(cam.pitch - e.movementY * 0.2, -89, 89);
    return;
  }
  if (drag.camera !== undefined) {
    const r = cameraRotation(), k = 0.02;
    cam.position = v3.addScaled(v3.addScaled(cam.position, quat.rotate(r, [1, 0, 0]), -e.movementX * k), quat.rotate(r, [0, 1, 0]), e.movementY * k);
    return;
  }
  const m = [e.clientX - drag.start[0], e.clientY - drag.start[1]];
  const px = (m[0] * drag.tangent[0] + m[1] * drag.tangent[1]) / drag.length; // Pixel entlang des Griffs
  const step = (v, s) => (snap ? Math.round(v / s) * s : v);
  if (mode === 'rotate') {
    const angle = step((px / drag.length) * (Math.PI * 2) / 40, Math.PI / 12);
    let axis = drag.dir;
    for (let p = selected.parent; p; p = p.parent) axis = quat.rotate(quat.conj(p.rotation), axis);
    selected.rotation = quat.norm(quat.mul(quat.axisAngle(axis, angle), drag.rotation));
  } else {
    const amount = (px / drag.length) * drag.size;
    if (mode === 'scale') {
      const s = [...drag.scale];
      s[drag.axis] = Math.max(0.05, step(s[drag.axis] + amount * 2, 0.5));
      selected.scale = s;
    } else {
      let d = v3.scale(drag.dir, step(amount, 0.5));
      if (selected.parent) d = mat4.dir(mat4.invert(selected.parent.world), d);
      selected.position = v3.add(drag.position, d);
    }
  }
});
addEventListener('mouseup', () => {
  if (drag && drag.camera === undefined) {
    if (drag.sculpt) engine.scene.entities.forEach((e) => e.get('terrain') && terrainOf(e.get('terrain')).updateRange());
    commit();
    refreshInspector();
  }
  drag = null;
});
canvas.addEventListener('wheel', (e) => {
  if (engine.playing) return;
  e.preventDefault();
  if (sculpt) { brush.radius = clamp(brush.radius - Math.sign(e.deltaY), 2, 60); return; }
  cam.position = v3.addScaled(cam.position, forward(), -Math.sign(e.deltaY) * 1.5);
}, { passive: false });

function flyCamera(dt) {
  if (drag?.camera !== 2) return;
  const has = (k) => (keys.has(k) ? 1 : 0), speed = (keys.has('ShiftLeft') ? 40 : 10) * dt;
  const d = [has('KeyD') - has('KeyA'), has('KeyE') - has('KeyQ'), has('KeyS') - has('KeyW')];
  cam.position = v3.addScaled(cam.position, quat.rotate(cameraRotation(), d), speed);
}

function drawOverlay() {
  const w = canvas.clientWidth, hgt = canvas.clientHeight, dpr = devicePixelRatio || 1;
  if (overlay.width !== Math.round(w * dpr) || overlay.height !== Math.round(hgt * dpr)) {
    overlay.width = Math.round(w * dpr);
    overlay.height = Math.round(hgt * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, hgt);
  if (engine.playing) return;
  const at = sculpt && sculptPoint(engine.input.mouse.x, engine.input.mouse.y);
  if (at) { // Pinselkreis auf dem Gelände
    const t = terrainOf(at.e.get('terrain'));
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0, open = false; i <= 48; i++) {
      const a = (i / 48) * Math.PI * 2, x = at.p[0] + Math.cos(a) * brush.radius, z = at.p[2] + Math.sin(a) * brush.radius;
      const s = toScreen(v3.add(at.e.position, [x, t.height(x, z) + 0.1, z]));
      if (s) { if (open) ctx.lineTo(...s); else ctx.moveTo(...s); }
      open = !!s;
    }
    ctx.stroke();
  }
  if (river) {
    const t = terrainOf(river.e.get('terrain')), pts = river.points.map(([x, z]) => toScreen(v3.add(river.e.position, [x, t.height(x, z) + 0.3, z])));
    ctx.strokeStyle = ctx.fillStyle = '#4fc3ff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    pts.forEach((p, i) => { if (p && pts[i - 1]) { ctx.moveTo(...pts[i - 1]); ctx.lineTo(...p); } });
    ctx.stroke();
    for (const p of pts) if (p) { ctx.beginPath(); ctx.arc(...p, 5, 0, 7); ctx.fill(); }
  }
  ctx.font = '11px Segoe UI';
  ctx.textAlign = 'center';
  for (const e of engine.scene.entities) {
    if (e.get('mesh')) continue;
    const p = toScreen([e.world[12], e.world[13], e.world[14]]);
    if (!p) continue;
    ctx.fillStyle = e === selected ? '#ff8a3d' : '#ffffffb0';
    ctx.beginPath();
    ctx.arc(p[0], p[1], 5, 0, 7);
    ctx.fill();
    ctx.fillText(e.name, p[0], p[1] - 10);
  }
  if (!selected) return;
  const b = renderer.bounds(selected.get('mesh')?.shape ?? 'box');
  if (b) {
    const c = Array.from({ length: 8 }, (_, i) => toScreen(mat4.point(selected.world, [0, 1, 2].map((k) => ((i >> k) & 1 ? b.max[k] : b.min[k])))));
    ctx.strokeStyle = '#ff8a3d';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      for (const k of [1, 2, 4]) {
        if (i & k || !c[i] || !c[i | k]) continue;
        ctx.moveTo(...c[i]);
        ctx.lineTo(...c[i | k]);
      }
    }
    ctx.stroke();
  }
  for (const g of handles()) {
    ctx.strokeStyle = ctx.fillStyle = (drag?.axis ?? hover) === g.axis ? '#fff' : ['#ff5a5a', '#5fd86a', '#5a9bff'][g.axis];
    ctx.lineWidth = 3;
    ctx.beginPath();
    g.pts.forEach((p, i) => (i ? ctx.lineTo(...p) : ctx.moveTo(...p)));
    ctx.stroke();
    if (mode === 'rotate') continue;
    const end = g.pts[1];
    ctx.beginPath();
    if (mode === 'scale') ctx.rect(end[0] - 5, end[1] - 5, 10, 10); else ctx.arc(end[0], end[1], 6, 0, 7);
    ctx.fill();
  }
}

// ---------- Bedienung ----------
function setMode(m) {
  mode = m;
  document.querySelectorAll('[data-mode]').forEach((b) => b.classList.toggle('on', b.dataset.mode === m));
}
document.querySelectorAll('[data-mode]').forEach((b) => { b.onclick = () => setMode(b.dataset.mode); });
$('snap').onclick = () => { snap = !snap; $('snap').classList.toggle('on', snap); };
$('undo').onclick = () => travel(-1);
$('redo').onclick = () => travel(1);
$('save').onclick = () => attempt(save);
$('play').onclick = () => (engine.playing ? stop() : play());
$('pause').onclick = () => { engine.paused = !engine.paused; modeChanged(); };
$('filter').oninput = refreshTree;
$('name').onchange = (e) => {
  const name = e.target.value.trim();
  if (/^[\p{L}\p{N} _-]{1,80}$/u.test(name)) { engine.scene.name = name; commit(); } else {
    log.error('Der Name darf nur Buchstaben, Ziffern, Leerzeichen, - und _ enthalten');
    e.target.value = engine.scene.name;
  }
};
$('open').onchange = (e) => {
  const [kind, ...rest] = e.target.value.split(':');
  e.target.value = '';
  if (kind && (!dirty || confirm('Ungespeicherte Änderungen verwerfen?'))) attempt(() => open(kind, rest.join(':')));
};
$('standalone').onclick = () => attempt(async () => {
  const app = sessionStorage.getItem('gme-app'), tab = app ? null : window.open('', '_blank'); // sofort öffnen, sonst blockiert der Popup-Schutz
  if (!(await save())) { tab?.close(); return; }
  const url = `/play.html?szene=${encodeURIComponent(engine.scene.name)}`;
  if (app) { location.href = url; return; } // in der App bleibt alles in einem Fenster
  if (tab) tab.location = url; else print(`Popup blockiert. Öffne selbst: ${location.origin}${url}`);
});

addEventListener('keydown', (e) => {
  if (e.code === 'F5') { e.preventDefault(); if (!e.repeat) (engine.playing ? stop() : play()); return; }
  if (e.ctrlKey && e.code === 'KeyS') { e.preventDefault(); document.activeElement?.blur?.(); attempt(save); return; }
  if (engine.playing || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
  if (e.ctrlKey) {
    const action = { z: () => travel(e.shiftKey ? 1 : -1), y: () => travel(1), d: duplicate }[e.key.toLowerCase()];
    if (action) { e.preventDefault(); action(); }
    return;
  }
  keys.add(e.code);
  if (drag) return;
  ({ KeyW: () => setMode('move'), KeyE: () => setMode('rotate'), KeyR: () => setMode('scale'), KeyF: focusSelected, Delete: removeSelected, Enter: () => finishRiver(true), Escape: () => (river ? finishRiver(false) : select(null)) })[e.code]?.();
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => { keys.clear(); drag = null; });
addEventListener('beforeunload', (e) => { if (dirty) e.preventDefault(); });

addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => {
  e.preventDefault();
  for (const file of e.dataTransfer.files) {
    attempt(async () => {
      if (/\.(mp3|ogg|wav)$/i.test(file.name)) {
        const name = file.name.replace(/\.\w+$/, '').replace(/[^\p{L}\p{N} _-]/gu, '_').slice(0, 76) + file.name.match(/\.\w+$/)[0].toLowerCase(), data = await file.arrayBuffer();
        await put('sounds', name, data);
        engine.audio.addFile(name, data);
        addEntity({ name, sound: { file: name } });
        print(`Sound "${name}" importiert`);
        return;
      }
      if (!/\.glb$/i.test(file.name)) throw new Error(`${file.name}: nur GLB, MP3, OGG und WAV werden unterstützt`);
      const name = file.name.slice(0, -4).replace(/[^\p{L}\p{N} _-]/gu, '_').slice(0, 80), data = await file.arrayBuffer();
      const skeleton = parseGLB(data).skeleton; // prüfen, bevor gespeichert wird
      await put('modelle', name, data);
      renderer.models.delete(name);
      await loadModel(renderer, name);
      addEntity({ name, mesh: { shape: `model:${name}`, color: [1, 1, 1] }, ...(skeleton?.clips.length ? { animation: { clip: skeleton.clips[0].name } } : {}) });
      print(`Modell "${name}" importiert`);
    });
  }
});

// ---------- Start ----------
let last = performance.now(), fps = 60, tick = 0;
function loop(now) {
  const dt = (now - last) / 1000;
  last = now;
  if (dt > 0) fps += (1 / dt - fps) * 0.05;
  flyCamera(Math.min(dt, 0.1));
  sculptStep(Math.min(dt, 0.1));
  engine.frame(dt, engine.playing ? null : { position: cam.position, rotation: cameraRotation(), fov: cam.fov });
  drawOverlay();
  hud(engine.hud);
  if (tick++ % 15 === 0) {
    const s = renderer.stats, t = engine.timings;
    $('stats').textContent = `${fps.toFixed(0)} FPS\n${s.instances} Objekte sichtbar\n${s.draws} Draw Calls\n${(s.triangles / 1000).toFixed(0)}k Dreiecke\nCPU ${(t.sim + t.render).toFixed(1)} ms`;
  }
  requestAnimationFrame(loop);
}
setMode('move');
showTab('console');
await attempt(listScenes);
await attempt(() => open('vorlage', 'insel'));
requestAnimationFrame(loop);
window.gme = engine;
