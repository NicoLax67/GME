// Streamt das laufende Spiel aufs Handy: Bild und Ton per WebRTC direkt durchs eigene Netz, Steuerung zurück.
// Der Server vermittelt nur den Verbindungsaufbau. Zutritt hat, wer den sechsstelligen Code kennt.
import { h } from './common.js';
import { qr } from './qr.js';

const KEYS = /^(Key[A-Z]|Digit[1-9]|Space|ShiftLeft|ControlLeft|Mouse[0-2])$/;
const num = (v, max) => (Number.isFinite(v) ? Math.max(-max, Math.min(max, v)) : 0);

export function createStreamer({ engine, canvas, kind, root, start }) {
  let link = null, pc = null, channel = null, code = '', address = '', lastHud = '', timer = 0, audio = null, phone = 0;
  const box = h('div', { className: 'handy' }), state = h('p', { className: 'handy-state' });
  root.append(box);

  const sending = () => channel?.readyState === 'open';
  const signal = (art, daten) => link?.readyState === 1 && link.send(JSON.stringify({ art, daten }));
  const say = (text) => { state.textContent = text; };

  function sound() { // Ton zusätzlich in einen Strom leiten
    const a = engine.audio;
    a.unlock();
    if (!a.ctx || !a.master) return null;
    if (!audio) { audio = a.ctx.createMediaStreamDestination(); a.master.connect(audio); }
    return audio.stream.getAudioTracks()[0];
  }

  function hangUp() {
    if (!pc) return;
    pc.close();
    pc = channel = null;
    clearInterval(timer);
    engine.input.reset();
    engine.input.captureMouse = true;
  }

  async function call() {
    hangUp();
    const me = pc = new RTCPeerConnection();
    const video = canvas.captureStream(60).getVideoTracks()[0], tone = sound();
    video.contentHint = 'motion';
    const sender = pc.addTrack(video);
    if (tone) pc.addTrack(tone);
    channel = pc.createDataChannel('spiel');
    // Browser verstecken die eigene Adresse; der Server kennt sie, und dieses Fenster läuft auf demselben Rechner.
    pc.onicecandidate = ({ candidate: c }) => { if (c) signal('kandidat', { ...c.toJSON(), candidate: address ? c.candidate.replace(/\S+\.local/, address) : c.candidate }); };
    pc.onconnectionstatechange = () => {
      if (me !== pc) return;
      if (pc.connectionState === 'connected') say('Handy verbunden. Lass dieses Fenster offen und minimiere es nicht.');
      if (/failed|closed/.test(pc.connectionState)) { hangUp(); say('Verbindung getrennt. Öffne die Adresse auf dem Handy erneut.'); }
    };
    channel.onopen = () => {
      engine.input.captureMouse = false;
      channel.send(JSON.stringify({ art: kind, tasten: engine.handytasten, titel: engine.scene.name }));
      lastHud = '';
      timer = setInterval(sendHud, 60);
      start();
    };
    channel.onmessage = ({ data }) => { try { control(JSON.parse(data)); } catch { /* unlesbare Nachricht */ } };
    await pc.setLocalDescription(await pc.createOffer());
    const p = sender.getParameters();
    if (p.encodings?.[0]) { p.encodings[0].maxBitrate = 14e6; p.encodings[0].maxFramerate = 60; p.degradationPreference = 'maintain-framerate'; await sender.setParameters(p).catch(() => {}); }
    signal('angebot', pc.localDescription.toJSON());
  }

  function sendHud() {
    if (!sending() || channel.bufferedAmount > 2e5) return;
    const { karte, ...hud } = engine.hud, text = JSON.stringify({ hud });
    if (text !== lastHud) { lastHud = text; channel.send(text); }
  }

  function control(m) {
    const { input } = engine;
    if (Array.isArray(m.stick)) input.virtual = { x: num(m.stick[0], 1), y: num(m.stick[1], 1) };
    if (Array.isArray(m.blick)) { input.mouse.dx += num(m.blick[0], 400); input.mouse.dy += num(m.blick[1], 400); }
    if (KEYS.test(m.an ?? '')) input.press(m.an);
    if (KEYS.test(m.aus ?? '')) input.down.delete(m.aus);
    if (Array.isArray(m.aktion) && engine.hud.fenster && m.aktion[0] !== 'neu') engine.aktion?.(...m.aktion);
    if (m.zu) engine.hud.fenster = null;
    if (m.weiter) start();
  }

  async function open() {
    let net = await (await fetch('/api/netz')).json();
    if (!net.lan && ['localhost', '127.0.0.1'].includes(location.hostname)) { // erst jetzt für eigene Geräte freigeben
      if ((await fetch('/api/handy', { method: 'POST', headers: { 'X-GME': '1' } })).ok) net = await (await fetch('/api/netz')).json();
    }
    if (!net.lan || !net.adressen.length) {
      box.replaceChildren(h('p', {}, 'Keine Netzwerkadresse gefunden. Schalte Tailscale oder das WLAN auf diesem PC ein und versuche es noch einmal.'));
      return;
    }
    address = net.adressen[0];
    code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 900000 + 100000);
    const url = `http://${address}:${location.port || 80}/handy.html#${code}`, cells = qr(url), S = cells.length + 8;
    const picture = h('canvas', { width: S * 6, height: S * 6 }), g = picture.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, S * 6, S * 6); g.fillStyle = '#000';
    cells.forEach((row, y) => row.forEach((v, x) => { if (v) g.fillRect((x + 4) * 6, (y + 4) * 6, 6, 6); }));
    box.replaceChildren(picture, h('div', {}, h('p', {}, net.tailscale ? 'Tailscale auf dem Handy einschalten, dann Code scannen oder Adresse eintippen:' : 'Handy ins selbe WLAN, Code mit der Kamera scannen oder Adresse eintippen:'), h('b', {}, url), state));
    say('Warte auf das Handy …');
    document.title = `Handy-Code ${code}`;
    link?.close();
    link = new WebSocket(`ws://${location.host}/ws?raum=handy-${code}`);
    link.onmessage = async ({ data }) => {
      const m = JSON.parse(data);
      try {
        if (m.typ === 'neu') { phone = m.id; say('Handy gefunden, verbinde …'); await call(); }
        if (m.typ === 'weg' && m.id === phone) { hangUp(); say('Handy getrennt. Öffne die Adresse dort erneut.'); }
        if (m.typ !== 'daten' || !pc || m.id !== phone) return;
        if (m.art === 'antwort') { // gleich mit guter Qualität beginnen statt sich langsam hochzutasten
          const sdp = m.daten.sdp.replace(/a=rtpmap:(\d+) (VP8|VP9|H264|AV1)\/90000\r\n/g, (z, n) => `${z}a=fmtp:${n} x-google-start-bitrate=5000\r\n`);
          await pc.setRemoteDescription({ ...m.daten, sdp });
        }
        if (m.art === 'kandidat') await pc.addIceCandidate(m.daten);
      } catch (err) { say(`Verbindung fehlgeschlagen: ${err.message}`); }
    };
    link.onclose = () => { if (!sending()) say('Server getrennt'); };
    return url;
  }
  return { open, get verbunden() { return sending(); } };
}
