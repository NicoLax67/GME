// Spielseite: play.html?szene=<Name> oder play.html?vorlage=<Name>
import { AudioEngine, Engine, Input, Network, Scene } from '../engine/index.js';
import { QUALITY, Renderer } from '../engine/renderer.js';
import { createStreamer } from './handy.js';
import { createHud, loadModels, loadSounds, openScene } from './common.js';

const $ = (id) => document.getElementById(id);
const q = new URLSearchParams(location.search);
const showError = (m) => { // rote Meldung im Spiel, damit man sie abschreiben oder kopieren kann
  let box = $('fehler');
  if (!box) { box = document.createElement('pre'); box.id = 'fehler'; box.title = 'Anklicken schließt'; box.onclick = () => box.remove(); $('game').append(box); }
  if (!box.textContent.includes(m)) box.textContent += `${m}\n`;
};

try {
  const canvas = $('canvas');
  const engine = new Engine({ renderer: new Renderer(canvas), input: new Input(canvas), audio: new AudioEngine(), network: new Network(), log: { log: console.log, error: (m) => { console.error(m); showError(m); } } });
  // Grafikstufe: wird im Browser gemerkt
  const select = $('quality'), saved = localStorage.getItem('gme-grafik');
  select.append(...Object.keys(QUALITY).map((k) => new Option(k[0].toUpperCase() + k.slice(1), k)));
  select.value = saved in QUALITY ? saved : 'hoch';
  if (select.value !== 'hoch') engine.renderer.setQuality(select.value);
  select.onchange = () => { localStorage.setItem('gme-grafik', select.value); engine.renderer.setQuality(select.value); };
  const scene = q.has('szene') ? await openScene('szene', q.get('szene')) : await openScene('vorlage', q.get('vorlage') ?? 'insel');
  await loadModels(engine.renderer, scene, console);
  await loadSounds(engine.audio, scene, console);
  const data = scene.serialize(), hud = createHud($('game'), engine);
  engine.load(scene);
  document.title = $('title').textContent = scene.name;
  const uses = (script) => scene.entities.some((e) => e.get('script')?.list.some((s) => s.name === script));
  const keys = uses('Bauspieler') ? 'Linke Maustaste baut ab, rechte setzt oder isst. WASD laufen, Umschalt rennt, Leertaste springt. E öffnet Tasche und Werkstatt, 1 bis 9 wählt, V wechselt die Ansicht. '
    : uses('Wasserlabor') ? 'WASD und Maus zum Fliegen, Leertaste hoch, C runter. E öffnet die Schleuse, T füllt neu, R zeigt den nächsten Versuch. 1 bis 5 wählt, linke Maustaste baut ab, rechte setzt. '
    : uses('Schuetze') ? 'WASD laufen, Umschalt rennen, Maus zielen und schießen, 1 bis 5 Waffe, R nachladen, H heilen, Q Wand, E Rampe, C Boden, X öffnen oder einsteigen. '
    : uses('Figurensteuerung') ? 'WASD und Maus zum Laufen, Umschalt rennt, Leertaste springt, F winkt, G tanzt. '
    : uses('Kugelsteuerung') ? 'WASD und Maus zum Steuern, Leertaste zum Springen, ein Gamepad geht auch. ' : '';
  $('info').textContent = `${keys}Esc öffnet dieses Menü.`;
  addEventListener('keydown', (e) => { if (e.code !== 'Escape' || !engine.playing) return; if (engine.hud.fenster) engine.hud.fenster = null; else menu(true); });
  $('start').hidden = false;

  const save = () => { for (const e of engine.playing ? engine.scene.entities : []) engine.script(e, 'Bauspieler')?.speichern(); };
  addEventListener('pagehide', save);
  const menu = (open) => {
    $('menu').hidden = !open;
    engine.paused = open;
    if (open) { engine.audio.stopMusic(); save(); }
  };
  if (uses('Mehrspieler')) {
    $('multi').hidden = false;
    fetch('/api/netz').then((r) => r.json()).then((n) => { if (n.lan && !n.tailscale && n.adressen.length) $('info').textContent += ` Andere im selben Netz öffnen http://${n.adressen[0]}:${location.port || 80}/play.html${location.search.replace(/&?app\b/, '')}`; }).catch(() => {});
    $('player').value = localStorage.getItem('gme-name') ?? 'Spieler';
    $('room').value = q.get('raum') ?? 'Insel';
    $('multi').onsubmit = async (e) => {
      e.preventDefault();
      $('join').disabled = true;
      try {
        localStorage.setItem('gme-name', $('player').value);
        save();
        // Jede Szene hat eigene Räume, damit sich nur trifft, wer dasselbe spielt.
        await engine.network.connect(`ws://${location.host}/ws`, `${scene.name}/${$('room').value.trim() || 'Insel'}`, $('player').value.trim() || 'Spieler');
        engine.stop(); // mit Verbindung neu beginnen
        $('multi').hidden = true;
        $('start').click();
      } catch (err) { $('info').textContent = err.message; }
      $('join').disabled = false;
    };
    $('multi').addEventListener('keydown', (e) => e.stopPropagation());
    engine.network.on((m) => { if (m.typ === 'getrennt') $('multi').hidden = false; });
  }
  $('start').onclick = () => {
    engine.audio.unlock();
    engine.audio.startMusic();
    if (!engine.playing || engine.hud.gewonnen) {
      engine.load(Scene.deserialize(data));
      engine.play();
    }
    menu(false);
    engine.input.reset();
    canvas.focus();
    if (engine.input.captureMouse) canvas.requestPointerLock()?.catch?.(() => {});
    $('start').textContent = 'Weiter';
  };
  document.addEventListener('pointerlockchange', () => {
    if (document.pointerLockElement || !engine.playing || engine.hud.fenster) return;
    $('start').textContent = engine.hud.gewonnen ? 'Nochmal spielen' : 'Weiter';
    menu(true);
  });

  const kind = uses('Bauspieler') ? 'bau' : uses('Schuetze') ? 'schuetze' : uses('Kugelsteuerung') ? 'kugel' : 'figur';
  const streamer = createStreamer({ engine, canvas, kind, root: $('handybox'), start: () => { if (!$('menu').hidden || !engine.playing) $('start').click(); } });
  $('handy').hidden = false;
  $('handy').onclick = () => streamer.open().catch((err) => { $('info').textContent = err.message; });
  if (q.has('handy')) $('handy').click();

  if (q.has('app')) sessionStorage.setItem('gme-app', '1');
  $('heim').hidden = !sessionStorage.getItem('gme-app');

  let last = performance.now();
  requestAnimationFrame(function loop(now) {
    requestAnimationFrame(loop); // zuerst, damit ein einzelner Fehler das Spiel nicht anhält
    engine.frame((now - last) / 1000);
    last = now;
    hud(engine.hud);
    if (engine.hud.neustart) $('start').click(); // neue Welt
  });
  window.gme = engine;
} catch (err) {
  console.error(err);
  $('title').textContent = 'Start fehlgeschlagen';
  $('info').textContent = err.message;
}
