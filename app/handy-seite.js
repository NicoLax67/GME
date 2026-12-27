// Handy-Seite: empfängt Bild und Ton vom PC und schickt Berührungen als Steuerung zurück.
import { createHud, h } from './common.js';

const $ = (id) => document.getElementById(id), video = $('bild'), pad = $('flaeche'), stick = $('knueppel');
const BUTTONS = {
  bau: [['Tasche', 'KeyE'], ['Ansicht', 'KeyV'], ['Sinken', 'KeyC'], ['Rennen', 'ShiftLeft', true], ['Setzen', 'Mouse2'], ['Sprung', 'Space'], null, null, ['Abbau', 'Mouse0']],
  schuetze: [['Laden', 'KeyR'], ['Heilen', 'KeyH'], ['Öffnen', 'KeyX'], ['Wand', 'KeyQ'], ['Rampe', 'KeyE'], ['Zielen', 'Mouse2'], ['Rennen', 'ShiftLeft', true], ['Sprung', 'Space'], ['Feuer', 'Mouse0']],
  figur: [['Winken', 'KeyF'], ['Tanzen', 'KeyG'], ['Öffnen', 'KeyX'], null, ['Rennen', 'ShiftLeft', true], ['Sprung', 'Space']],
  kugel: [['Sprung', 'Space']],
};
let link = null, pc = null, channel = null, hudNow = {};
const send = (m) => { if (channel?.readyState === 'open') channel.send(JSON.stringify(m)); };

// Stellvertreter für die Engine: die Anzeigen von der Spielseite laufen hier unverändert weiter
const remote = { scene: null, fern: true, aktion: (...a) => send({ aktion: a }), hud: { get fenster() { return hudNow.fenster; }, set fenster(v) { if (!v) send({ zu: true }); } } };
const hud = createHud($('game'), remote);

function buttons(kind) {
  $('tasten').replaceChildren(...(Array.isArray(kind) ? kind : BUTTONS[kind] ?? BUTTONS.figur).map((b) => {
    if (!b) return h('span');
    const [name, code, toggle] = b, e = h('button', { type: 'button' }, name);
    const set = (on) => { if (e.classList.contains('on') === on) return; e.classList.toggle('on', on); send(on ? { an: code } : { aus: code }); };
    e.onpointerdown = (p) => { p.preventDefault(); e.setPointerCapture(p.pointerId); set(toggle ? !e.classList.contains('on') : true); };
    if (!toggle) e.onpointerup = e.onpointercancel = () => set(false);
    return e;
  }));
}

// Linke Hälfte: laufen. Rechte Hälfte: umsehen.
const fingers = new Map();
pad.onpointerdown = (e) => {
  pad.setPointerCapture(e.pointerId);
  const walk = e.clientX < innerWidth * 0.42 && ![...fingers.values()].some((f) => f.walk);
  fingers.set(e.pointerId, { walk, x: e.clientX, y: e.clientY });
  if (walk) { stick.style.left = `${e.clientX}px`; stick.style.top = `${e.clientY}px`; stick.firstElementChild.style.transform = ''; stick.classList.add('on'); }
};
pad.onpointermove = (e) => {
  const f = fingers.get(e.pointerId);
  if (!f) return;
  let x = e.clientX - f.x, y = e.clientY - f.y;
  if (f.walk) {
    const l = Math.max(1, Math.hypot(x, y) / 52);
    x /= l; y /= l;
    stick.firstElementChild.style.transform = `translate(${x}px, ${y}px)`;
    send({ stick: [x / 52, -y / 52] });
  } else { f.x = e.clientX; f.y = e.clientY; send({ blick: [x * 2.4, y * 2.4] }); }
};
pad.onpointerup = pad.onpointercancel = (e) => {
  if (fingers.get(e.pointerId)?.walk) { stick.classList.remove('on'); send({ stick: [0, 0] }); }
  fingers.delete(e.pointerId);
};
$('game').addEventListener('pointerdown', (e) => { // Hotbar antippen
  const slot = e.target.closest?.('.hud-quick div');
  if (slot) { const code = `Digit${[...slot.parentNode.children].indexOf(slot) + 1}`; send({ an: code }); setTimeout(() => send({ aus: code }), 60); }
});

function lost(text) {
  pc?.close(); link?.close();
  pc = link = channel = null;
  $('info').textContent = text;
  $('start').hidden = false;
}

function connect(code) {
  $('info').textContent = 'Verbinde …';
  const socket = link = new WebSocket(`ws://${location.host}/ws?raum=handy-${code}`), waiting = [];
  const signal = (art, daten) => socket.readyState === 1 && socket.send(JSON.stringify({ art, daten }));
  const giveUp = setTimeout(() => { if (channel?.readyState !== 'open') lost('Keine Verbindung. Ist Tailscale auf dem Handy an (oder dasselbe WLAN), und ist das Spiel am PC sichtbar geöffnet?'); }, 15000);
  socket.onerror = () => { clearTimeout(giveUp); lost('Der PC antwortet nicht.'); };
  socket.onmessage = async ({ data }) => {
    const m = JSON.parse(data);
    if (m.typ === 'hallo' && !m.andere.length) { clearTimeout(giveUp); lost('Diesen Code gibt es gerade nicht. Schau noch einmal auf den PC.'); return; }
    if (m.typ !== 'daten') return;
    if (m.art === 'angebot') {
      pc?.close();
      pc = new RTCPeerConnection();
      const stream = new MediaStream();
      video.srcObject = stream;
      pc.ontrack = ({ track, receiver }) => { stream.addTrack(track); if ('jitterBufferTarget' in receiver) receiver.jitterBufferTarget = 0; video.play().catch(() => {}); };
      pc.onicecandidate = ({ candidate }) => { if (candidate) signal('kandidat', candidate.toJSON()); };
      pc.onconnectionstatechange = () => { if (/failed/.test(pc?.connectionState ?? '')) lost('Verbindung verloren.'); };
      pc.ondatachannel = ({ channel: c }) => {
        channel = c;
        c.onmessage = ({ data: text }) => {
          const n = JSON.parse(text);
          if (n.art) { buttons(n.tasten ?? n.art); document.title = n.titel; }
          if (n.hud) { hudNow = n.hud; if (hudNow.aufgabe) hudNow.aufgabe = hudNow.aufgabe.replace('linke Maustaste halten', 'Abbau halten'); hud(hudNow); }
        };
        c.onopen = () => { clearTimeout(giveUp); $('start').hidden = true; };
        c.onclose = () => lost('Der PC hat die Verbindung beendet.');
      };
      await pc.setRemoteDescription(m.daten);
      await pc.setLocalDescription(await pc.createAnswer());
      signal('antwort', pc.localDescription.toJSON());
      for (const c of waiting.splice(0)) await pc.addIceCandidate(c).catch(() => {});
    }
    if (m.art === 'kandidat') { if (pc?.remoteDescription) await pc.addIceCandidate(m.daten).catch(() => {}); else waiting.push(m.daten); }
  };
}

$('code').value = location.hash.slice(1).replace(/\D/g, '').slice(0, 6);
$('start').onsubmit = (e) => {
  e.preventDefault();
  document.documentElement.requestFullscreen?.().then(() => screen.orientation?.lock?.('landscape')).catch(() => {});
  video.play().catch(() => {}); // Berührung nutzen, damit Ton erlaubt ist
  connect($('code').value);
};
addEventListener('contextmenu', (e) => e.preventDefault());
