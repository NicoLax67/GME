// Lokaler Server: liefert die Engine aus und speichert Szenen/Modelle in projekte/.
// Nur von diesem Rechner erreichbar. Mit GME_LAN=1 dürfen Geräte im eigenen Netz mitspielen,
// speichern kann trotzdem nur dieser Rechner. "node server.mjs --handy" gibt das Spiel nur an die eigenen
// Tailscale-Geräte frei; ohne Tailscale ans eigene Netz. Dasselbe tut der Knopf "Aufs Handy streamen".
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DATA = path.join(ROOT, 'projekte');
const PORT = Number(process.env.PORT) || 5178;
// Eigene Adressen im Netz; WLAN und Kabel vor virtuellen Karten
const own = Object.entries(os.networkInterfaces()).flatMap(([name, list]) => list.filter((a) => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')).map((a) => [/vethernet|virtual|vmware|wsl|docker|vpn|tailscale|zerotier/i.test(name) ? 1 : 0, a.address])).sort((a, b) => a[0] - b[0]).map((a) => a[1]);
const tail = own.find((a) => /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(a)); // Bereich 100.64.0.0/10
let LAN = process.env.GME_LAN === '1', TAILSCALE = '';
const HOST = { test: (host) => (LAN ? /^(localhost|\d{1,3}(\.\d{1,3}){3})(:\d+)?$/ : /^(localhost|127\.0\.0\.1)(:\d+)?$/).test(host) };
const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.png': 'image/png', '.jpg': 'image/jpeg', '.zip': 'application/zip', '.glb': 'model/gltf-binary',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav',
};
const PUBLIC = /^\/(index\.html|app\.html|play\.html|handy\.html|(engine|app|games|web)\/[\w./-]+)$/;
// Bei Sounds gehört die Endung zum Namen, weil mehrere Formate erlaubt sind.
const KINDS = { szenen: /\.json$/, modelle: /\.glb$/, sounds: /\.(mp3|ogg|wav)$/ };
const EXT = { szenen: '.json', modelle: '.glb', sounds: '' };
const LIMIT = 200 * 1024 * 1024;

const send = (res, status, body, type = 'application/json') => {
  res.writeHead(status, { 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
};

async function api(req, res, kind, name) {
  const allowed = Object.hasOwn(KINDS, kind) && KINDS[kind], ext = EXT[kind], dir = path.join(DATA, kind);
  const mine = req.headers['x-gme'] === '1' && /^(::ffff:)?127\.|^::1$/.test(req.socket.remoteAddress);
  if (kind === 'handy') { // für eigene Geräte freigeben, nur auf Wunsch von diesem Rechner
    if (req.method !== 'POST' || !mine) return send(res, 403, { error: 'Verboten' });
    await share();
    return send(res, 200, { ok: true });
  }
  if (kind === 'netz') return send(res, 200, { lan: LAN, adressen: TAILSCALE ? [TAILSCALE] : LAN ? own : [], tailscale: !!TAILSCALE }); // für die Handy-Seite
  if (!allowed) return send(res, 404, { error: 'Unbekannt' });
  if (!name) {
    const files = await fs.readdir(dir).catch(() => []);
    return send(res, 200, files.filter((f) => allowed.test(f)).map((f) => f.slice(0, f.length - ext.length)));
  }
  if (!/^[\p{L}\p{N} _-]{1,80}(\.\w+)?$/u.test(name) || !allowed.test(name + ext) || (ext && name.includes('.'))) return send(res, 400, { error: 'Ungültiger Name' });
  const file = path.join(dir, name + ext);
  if (req.method === 'GET') return send(res, 200, await fs.readFile(file), MIME[path.extname(file)]);
  if (req.method !== 'PUT') return send(res, 405, { error: 'Methode nicht erlaubt' });
  // Eigener Header: fremde Webseiten können ihn ohne CORS-Freigabe nicht senden.
  if (!mine) return send(res, 403, { error: 'Verboten' });
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > LIMIT) return send(res, 413, { error: 'Datei zu groß' });
    chunks.push(c);
  }
  const body = Buffer.concat(chunks);
  if (ext === '.json') JSON.parse(body.toString('utf8'));
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(`${file}.tmp`, body); // erst fertig schreiben, dann ersetzen
  await fs.rename(`${file}.tmp`, file);
  return send(res, 200, { ok: true });
}

// ---------- Mehrspieler: kleiner WebSocket-Verteiler ----------
const rooms = new Map();
const MAX_PLAYERS = 16, MAX_MESSAGE = 16384;
let nextPlayer = 1;

function frame(text, opcode = 1) {
  const body = Buffer.from(text), head = body.length < 126 ? Buffer.from([0x80 | opcode, body.length])
    : Buffer.from([0x80 | opcode, 126, body.length >> 8, body.length & 255]);
  return Buffer.concat([head, body]);
}

function connect(req, socket) {
  const url = new URL(req.url, 'http://localhost'), key = req.headers['sec-websocket-key'], origin = req.headers.origin;
  const room = (url.searchParams.get('raum') || 'Insel').slice(0, 80), players = rooms.get(room) ?? new Map();
  // Herkunft prüfen: fremde Webseiten sollen sich nicht verbinden können.
  if (url.pathname !== '/ws' || !key || !HOST.test(req.headers.host ?? '') || origin !== `http://${req.headers.host}` || players.size >= MAX_PLAYERS) {
    socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    return;
  }
  const accept = createHash('sha1').update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  socket.setNoDelay(true);
  const id = nextPlayer++;
  const others = (m) => {
    const data = frame(JSON.stringify(m));
    for (const [other, s] of players) if (other !== id && s.writableLength < 1e6) s.write(data);
  };
  rooms.set(room, players);
  socket.write(frame(JSON.stringify({ typ: 'hallo', id, andere: [...players.keys()] })));
  players.set(id, socket);
  others({ typ: 'neu', id });

  let buffer = Buffer.alloc(0);
  socket.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.length >= 2) {
      const opcode = buffer[0] & 15, short = buffer[1] & 127, start = short === 126 ? 8 : 6;
      // Browser maskieren immer; große oder zerteilte Nachrichten braucht das Spiel nicht.
      if (!(buffer[0] & 128) || !(buffer[1] & 128) || short === 127) return socket.destroy();
      if (buffer.length < start) return;
      const length = short === 126 ? buffer.readUInt16BE(2) : short;
      if (length > MAX_MESSAGE) return socket.destroy();
      if (buffer.length < start + length) return;
      const mask = buffer.subarray(start - 4, start), body = Buffer.from(buffer.subarray(start, start + length));
      buffer = buffer.subarray(start + length);
      for (let i = 0; i < body.length; i++) body[i] ^= mask[i & 3];
      if (opcode === 8) return socket.end(frame('', 8));
      if (opcode === 9) socket.write(frame(body, 10));
      if (opcode !== 1) continue;
      try {
        const { art, daten } = JSON.parse(body.toString('utf8'));
        others({ typ: 'daten', id, art, daten });
      } catch { return socket.destroy(); }
    }
  });
  socket.on('error', () => socket.destroy());
  socket.on('close', () => {
    players.delete(id);
    others({ typ: 'weg', id });
    if (!players.size) rooms.delete(room);
  });
}

const handler = async (req, res) => {
  try {
    if (!HOST.test(req.headers.host ?? '')) return send(res, 403, { error: 'Verboten' });
    let url = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const m = url.match(/^\/api\/(\w+)(?:\/([^/]+))?$/);
    if (m) return await api(req, res, m[1], m[2]);
    if (url === '/') url = '/index.html';
    if (url === '/web' || url === '/web/') url = '/web/index.html';
    if (url === '/favicon.ico') url = '/app/gme.ico';
    if (!PUBLIC.test(url) || url.includes('..')) return send(res, 404, 'Nicht gefunden', 'text/plain');
    return send(res, 200, await fs.readFile(path.join(ROOT, url)), MIME[path.extname(url)] ?? 'application/octet-stream');
  } catch (err) {
    if (res.headersSent) return res.end();
    const status = err.code === 'ENOENT' ? 404 : err instanceof SyntaxError || err instanceof URIError ? 400 : 500;
    if (status === 500) console.error(err);
    return send(res, status, { error: status === 404 ? 'Nicht gefunden' : err.message });
  }
};
const fail = (err) => {
  console.error(err.code === 'EADDRINUSE' ? `Port ${PORT} ist belegt - läuft GME schon? http://localhost:${PORT}` : err);
  process.exit(1);
};
// Zusätzlich an der Tailscale-Adresse lauschen, sonst an allen Adressen des eigenen Netzes
let sharing = null;
const share = () => (sharing ??= LAN ? Promise.resolve() : Promise.all((tail ? [tail] : own).map((a) => new Promise((ok, no) => { http.createServer(handler).on('upgrade', connect).on('error', no).listen(PORT, a, ok); })))
  .then(() => { LAN = true; TAILSCALE = tail ?? ''; for (const a of tail ? [tail] : own) console.log(`Handy:  http://${a}:${PORT}/handy.html`); })
  .catch((err) => { sharing = null; throw err; }));
http.createServer(handler).on('upgrade', connect).on('error', fail).listen(PORT, LAN ? '0.0.0.0' : '127.0.0.1', () => {
  console.log(`GME läuft:  Editor http://localhost:${PORT}   Spiel http://localhost:${PORT}/play.html`);
  if (process.argv.includes('--handy')) share().catch(fail);
  else if (LAN) for (const a of own) console.log(`Im selben Netz:  Mitspieler http://${a}:${PORT}/play.html   Handy http://${a}:${PORT}/handy.html`);
});
