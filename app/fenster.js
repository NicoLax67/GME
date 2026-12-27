// Tasche und Werkstatt der Blockwelt, dazu gezeichnete Symbole für Blöcke und Dinge.
import { BLOCKS, LAYER_NAMES, blockTextures } from '../engine/blocks.js';
import { SIZE, itemPixels } from '../engine/items.js';
import { h } from './common.js';

const S = 32, tiles = new Map(), icons = new Map();
function tile(layer) {
  if (!tiles.has(layer)) {
    const t = blockTextures(S, [LAYER_NAMES[layer]]).color, c = h('canvas', { width: S, height: S }), img = new ImageData(S, S);
    for (let y = 0; y < S; y++) img.data.set(t.subarray((S - 1 - y) * S * 4, (S - y) * S * 4), y * S * 4); // Zeile 0 ist unten
    c.getContext('2d').putImageData(img, 0, 0);
    tiles.set(layer, c);
  }
  return tiles.get(layer);
}

export function icon(id) {
  if (icons.has(id)) return icons.get(id);
  const c = h('canvas', { width: 96, height: 96 }), g = c.getContext('2d'), b = BLOCKS[id];
  g.imageSmoothingEnabled = true;
  if (b?.kind === 3) g.drawImage(tile(b.layers[0]), 10, 8, 76, 80);
  else if (b) { // Würfel schräg von oben
    const face = (layer, m, shade) => { g.save(); g.setTransform(...m); g.drawImage(tile(layer), 0, 0, S, S); g.globalCompositeOperation = 'source-atop'; g.fillStyle = `rgba(8,10,24,${shade})`; g.fillRect(0, 0, S, S); g.restore(); };
    const k = 38 / S, q = 19 / S, d = 43 / S;
    face(b.layers[1], [k, q, 0, d, 10, 27], 0.34);
    face(b.layers[1], [k, -q, 0, d, 48, 46], 0.12);
    face(b.layers[0], [k, q, -k, q, 48, 8], 0);
  } else {
    const k = 4.4, o = (96 - SIZE * k) / 2;
    itemPixels(id)?.forEach((p, i) => { if (p) { g.fillStyle = `rgb(${p})`; g.fillRect(Math.floor(o + (i % SIZE) * k), Math.floor(o + Math.floor(i / SIZE) * k), 5, 5); } });
  }
  icons.set(id, c.toDataURL());
  return icons.get(id);
}
export const iconImage = (id, name = '') => h('img', { src: icon(id), alt: name, title: name, draggable: false });

export function createWindow(root, engine) {
  const box = h('div', { className: 'bag', hidden: true, role: 'dialog' });
  box.setAttribute('aria-label', 'Tasche und Werkstatt');
  root.append(box);
  const act = (art, wert, mal) => engine.aktion?.(art, wert, mal);
  let last = '', now = null, over = 0, tab = 'Alles', craft = 'Alles', query = '', only = false;
  // Zahl über einem Gegenstand legt ihn auf diesen Platz
  addEventListener('keydown', (e) => { if (now && over && /^Digit[1-9]$/.test(e.code) && !/^(INPUT|TEXTAREA)$/.test(e.target.tagName)) act('legen', [over, Number(e.code[5]) - 1]); });
  const drag = (e, id) => { e.draggable = true; e.ondragstart = (x) => x.dataTransfer.setData('text/plain', String(id)); e.onmouseenter = () => { over = id; }; e.onmouseleave = () => { over = 0; }; return e; };
  const drop = (e, i) => { e.ondragover = (x) => x.preventDefault(); e.ondrop = (x) => { x.preventDefault(); const id = Number(x.dataTransfer.getData('text/plain')); if (id) act('legen', [id, i]); }; return e; };
  const tabs = (names, active, set) => h('div', { className: 'bag-tabs', role: 'group' }, ...names.map((n) => h('button', { className: n === active ? 'on' : '', onclick: () => { set(n); draw(); } }, n)));
  const filter = () => { // ohne Neuaufbau, damit das Suchfeld den Cursor behält
    const q = query.trim().toLowerCase();
    box.querySelectorAll('[data-name]').forEach((e) => { e.hidden = (q && !e.dataset.name.toLowerCase().includes(q)) || (only && e.disabled); });
  };
  function draw() {
    const w = now, scroll = [...box.querySelectorAll('.bag-list')].map((e) => e.scrollTop), named = (e, name) => { e.dataset.name = name; return e; };
    over = 0;
    const groups = ['Alles', ...new Set(w.dinge.map((d) => d[3]))], crafts = ['Alles', ...new Set(w.rezepte.map((r) => r.gruppe))];
    if (!groups.includes(tab)) tab = 'Alles';
    box.replaceChildren(
      h('div', { className: 'bag-head' }, h('h2', {}, 'Tasche'), h('span', {}, w.frei ? 'Freies Bauen: alle Blöcke, unbegrenzt' : w.brecher),
        h('input', { type: 'search', placeholder: 'Suchen', value: query, 'aria-label': 'Gegenstände und Rezepte suchen', oninput: (e) => { query = e.target.value; filter(); } }),
        w.gemeinsam ? null : h('button', { onclick: () => act('frei') }, w.frei ? 'Zum Überleben wechseln' : 'Zum freien Bauen wechseln'),
        w.gemeinsam || engine.fern ? null : h('button', { onclick: () => { if (confirm('Neue Welt beginnen? Die jetzige Welt wird gelöscht und lässt sich nicht zurückholen.')) act('neu'); } }, 'Neue Welt'),
        h('button', { className: 'on', onclick: () => { engine.hud.fenster = null; } }, 'Schließen')),
      h('div', { className: `bag-body${w.rezepte.length ? '' : ' wide'}` },
        h('div', { className: 'bag-side' }, tabs(groups, tab, (n) => { tab = n; }),
          drop(h('div', { className: 'bag-list' }, w.dinge.length ? h('div', { className: 'bag-grid' }, ...w.dinge.filter((d) => tab === 'Alles' || d[3] === tab).map(([id, n, name]) => named(drag(h('button', { title: `${name} in den gewählten Platz legen`, onclick: () => act('ablegen', id) }, iconImage(id, name), h('b', {}, String(n)), h('span', {}, name)), id), name))) : h('p', {}, 'Noch leer. Baue draußen Blöcke ab.')), -1)),
        w.rezepte.length ? h('div', { className: 'bag-side' }, tabs(crafts, craft, (n) => { craft = n; }),
          h('label', { className: 'bag-only' }, h('input', { type: 'checkbox', checked: only, onchange: (e) => { only = e.target.checked; filter(); } }), 'Nur was ich herstellen kann'),
          h('div', { className: 'bag-list' }, ...w.rezepte.filter((r) => craft === 'Alles' || r.gruppe === craft).map((r) => named(h('button', { className: 'recipe', disabled: !r.geht, title: r.oft > 1 ? `Mit Umschalttaste alle herstellen (${r.oft} mal)` : '', onclick: (e) => act('herstellen', r.nr, e.shiftKey ? r.oft : 1) }, iconImage(r.id, r.name), h('span', {}, h('b', {}, r.name), h('small', {}, ...r.kosten.map(([, text, ok]) => h('i', { className: ok ? 'ok' : '' }, text))))), `${r.name} ${r.kosten.map((k) => k[1]).join(' ')}`)))) : null),
      h('div', { className: 'bag-row' }, ...w.reihe.map(([id, name, n], i) => { const e = drop(h('button', { className: i === w.nr ? 'on' : '', title: name || 'Leer', onclick: () => act('platz', i) }, id ? iconImage(id, name) : '', h('b', {}, id && n ? String(n) : '')), i); return id ? drag(e, id) : e; })),
      h('p', { className: 'bag-tip' }, engine.fern ? 'Unten einen Platz antippen, dann oben den Gegenstand.' : 'Zieh Gegenstände auf einen Platz unten oder drücke darüber 1 bis 9. Umschalt und Klick auf ein Rezept stellt alles her, was geht.'),
    );
    filter();
    box.querySelectorAll('.bag-list').forEach((e, i) => { e.scrollTop = scroll[i] ?? 0; });
  }
  return (w) => {
    const key = JSON.stringify(w ?? null);
    if (key === last) return;
    const opened = last === '' || last === 'null';
    last = key;
    now = w ?? null;
    box.hidden = !w;
    if (!w) { query = ''; if (!opened) root.querySelector('canvas')?.requestPointerLock?.()?.catch?.(() => {}); return; }
    if (opened && document.pointerLockElement) document.exitPointerLock();
    draw();
  };
}
