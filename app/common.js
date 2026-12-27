import { Scene, parseGLB, terrainOf } from '../engine/index.js';
import { TEMPLATES } from '../games/templates.js';
import { createWindow, iconImage } from './fenster.js';

// Kleine DOM-Hilfe; Texte werden nie als HTML interpretiert.
export function h(tag, props = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k in e) e[k] = v; else e.setAttribute(k, v);
  }
  e.append(...children.filter((c) => c !== null && c !== undefined));
  return e;
}

export async function api(path, options) {
  const r = await fetch(`/api/${path}`, options);
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? `Serverfehler ${r.status}`);
  return r;
}
export const put = (kind, name, body) =>
  api(`${kind}/${encodeURIComponent(name)}`, { method: 'PUT', headers: { 'X-GME': '1' }, body });

export async function openScene(kind, name) {
  if (kind === 'vorlage') {
    if (!Object.hasOwn(TEMPLATES, name)) throw new Error(`Vorlage "${name}" gibt es nicht`);
    return TEMPLATES[name][1]();
  }
  return Scene.deserialize(await (await api(`szenen/${encodeURIComponent(name)}`)).json());
}

export async function loadModel(renderer, name) {
  if (renderer.models.has(name)) return;
  await renderer.addModel(name, parseGLB(await (await api(`modelle/${encodeURIComponent(name)}`)).arrayBuffer()));
}

// Eigene Audiodateien laden, die in Sound-Komponenten oder Skripten vorkommen.
export async function loadSounds(audio, scene, log) {
  const text = JSON.stringify(scene.serialize());
  for (const name of await (await api('sounds')).json()) {
    if (audio.files.has(name) || !text.includes(name)) continue;
    await api(`sounds/${encodeURIComponent(name)}`).then(async (r) => audio.addFile(name, await r.arrayBuffer()), (err) => log.error(`Sound "${name}": ${err.message}`));
  }
}

export async function loadModels(renderer, scene, log) {
  const names = new Set(scene.entities.map((e) => e.get('mesh')?.shape).filter((s) => s?.startsWith('model:')).map((s) => s.slice(6)));
  for (const n of names) await loadModel(renderer, n).catch((err) => log.error(`Modell "${n}": ${err.message}`));
}

// Übersichtskarte aus dem Gelände, Norden (-Z) oben.
function drawMap(canvas, map, scene) {
  const land = scene.entities.find((e) => e.get('terrain')), c = canvas.getContext('2d'), S = canvas.width;
  if (!land) return;
  const t = terrainOf(land.get('terrain')), k = S / t.size;
  if (canvas.terrain !== t) {
    canvas.terrain = t;
    const img = c.createImageData(S, S);
    for (let j = 0; j < S; j++) {
      for (let i = 0; i < S; i++) {
        const x = (i + 0.5) / k - t.half, z = (j + 0.5) / k - t.half, y = t.height(x, z), light = 0.75 + (t.normal(x, z)[0] + 0.3) * 0.7;
        const col = t.riverAt(x, z) || y < 0 ? [38, 96, 128] : y < 1.8 ? [196, 170, 120] : y > 17 ? [130, 126, 120] : [92, 118, 62];
        img.data.set([...col.map((v) => v * light), 255], (j * S + i) * 4);
      }
    }
    canvas.image = img;
  }
  c.putImageData(canvas.image, 0, 0);
  const at = (v) => (v + t.half) * k, ring = ([x, z, r], color, width) => { c.strokeStyle = color; c.lineWidth = width; c.beginPath(); c.arc(at(x), at(z), Math.max(1, r * k), 0, 7); c.stroke(); };
  if (map.ring) ring(map.ring, '#c39bff', 3);
  if (map.ziel) ring(map.ziel, '#ffffff', 1.5);
  const [x, z, yaw] = map.ich;
  c.save();
  c.translate(at(x), at(z));
  c.rotate((-yaw * Math.PI) / 180);
  c.fillStyle = '#ffb02e';
  c.strokeStyle = '#1a1208';
  c.beginPath();
  c.moveTo(0, -8); c.lineTo(5.5, 6); c.lineTo(0, 3); c.lineTo(-5.5, 6); c.closePath();
  c.fill();
  c.stroke();
  c.restore();
}

// Alles, was Skripte in engine.hud schreiben. Zusätzlich zu freien Werten gibt es:
// meldung, hinweis, gewonnen, balken, leiste, ticker, fadenkreuz, karte, nebel, wunde
const SPECIAL = ['meldung', 'hinweis', 'gewonnen', 'balken', 'leiste', 'ticker', 'fadenkreuz', 'karte', 'nebel', 'wunde', 'schnell', 'inhand', 'aufgabe', 'fortschritt', 'fenster', 'neustart'];
export function createHud(root, engine) {
  const stats = h('div', { className: 'hud-stats' }), message = h('div', { className: 'hud-message' });
  const hint = h('div', { className: 'hud-hint' }), bars = h('div', { className: 'hud-bars' }), slots = h('div', { className: 'hud-slots' });
  const ticker = h('div', { className: 'hud-ticker' }), cross = h('div', { className: 'hud-cross' }, h('i'), h('b'));
  const map = h('canvas', { className: 'hud-map', width: 200, height: 200 }), veil = h('div', { className: 'hud-veil' });
  root.append(veil, stats, message, hint, bars, slots, ticker, cross, map);
  const quick = h('div', { className: 'hud-quick' }), held = h('div', { className: 'hud-held' }), quest = h('div', { className: 'hud-quest' }), bag = createWindow(root, engine);
  root.append(quick, held, quest);
  let last = '', lastQuick = '';
  return (hud) => {
    const key = JSON.stringify(hud);
    if (key === last) return;
    last = key;
    bag(hud.fenster);
    const row = JSON.stringify(hud.schnell ?? null);
    if (row !== lastQuick) { lastQuick = row; quick.replaceChildren(...(hud.schnell ?? []).map(([id, n, on]) => h('div', { className: on ? 'on' : '' }, id ? iconImage(id) : null, id && n !== '' ? h('b', {}, String(n)) : null))); }
    held.textContent = hud.inhand ?? '';
    quest.textContent = hud.aufgabe ?? '';
    cross.style.setProperty('--done', hud.fortschritt ?? 0);
    message.textContent = hud.meldung ?? '';
    message.classList.toggle('win', !!hud.gewonnen);
    hint.textContent = hud.hinweis ?? '';
    veil.classList.toggle('fog', !!hud.nebel);
    if (hud.wunde && hud.wunde !== veil.last) { veil.last = hud.wunde; veil.animate([{ boxShadow: 'inset 0 0 140px #e02a1acc' }, { boxShadow: 'inset 0 0 140px #e02a1a00' }], 500); }
    bars.replaceChildren(...(hud.balken ?? []).map(([name, value, color]) => h('div', {}, h('span', {}, name), h('i', {}, h('u', { style: `width:${value}%;background:${color}` })), h('b', {}, String(value)))));
    slots.replaceChildren(...(hud.leiste ?? []).map(([name, info, on]) => h('div', { className: on ? 'on' : '' }, h('span', {}, name), h('b', {}, info))));
    ticker.replaceChildren(...(hud.ticker ?? []).map((t) => h('div', {}, t)));
    cross.hidden = !hud.fadenkreuz;
    cross.lastChild.textContent = hud.fadenkreuz?.trim() ?? '';
    map.hidden = !hud.karte;
    if (hud.karte) drawMap(map, hud.karte, engine.scene);
    stats.replaceChildren(...Object.entries(hud).filter(([k]) => !SPECIAL.includes(k))
      .map(([k, v]) => h('div', {}, h('span', {}, k), h('b', {}, String(v)))));
  };
}
