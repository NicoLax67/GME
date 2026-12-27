// Packt die Engine für die Download-Seite: node tools/paket.mjs  ->  web/gme.zip
// Eigene Szenen, Modelle und Sounds aus projekte/ kommen nicht mit hinein.
import fs from 'node:fs';
import path from 'node:path';
import { crc32, deflateRawSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PARTS = ['engine', 'app', 'games', 'tests', 'tools', 'web', 'GME.exe', 'app.html', 'index.html', 'play.html', 'handy.html', 'server.mjs', 'package.json', 'README.md', 'KI-ANLEITUNG.md', 'start.bat', 'start-mehrspieler.bat', 'start-handy.bat'];
const SKIP = new Set(['web/gme.zip', 'web/paket.json']);

const files = [];
const collect = (rel) => {
  if (SKIP.has(rel)) return;
  const full = path.join(ROOT, rel);
  if (fs.statSync(full).isDirectory()) fs.readdirSync(full).sort().forEach((f) => collect(`${rel}/${f}`)); else files.push(rel);
};
PARTS.forEach(collect);

const now = new Date(), time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
const body = [], directory = [];
let offset = 0;
for (const rel of files) {
  const data = fs.readFileSync(path.join(ROOT, rel)), packed = deflateRawSync(data, { level: 9 }), name = Buffer.from(`GME/${rel}`);
  const head = Buffer.alloc(30), entry = Buffer.alloc(46);
  head.writeUInt32LE(0x04034b50, 0);
  entry.writeUInt32LE(0x02014b50, 0);
  entry.writeUInt16LE(20, 4);
  for (const [b, o] of [[head, 4], [entry, 6]]) { // gemeinsame Felder
    b.writeUInt16LE(20, o);
    b.writeUInt16LE(0x0800, o + 2); // Namen in UTF-8
    b.writeUInt16LE(8, o + 4);
    b.writeUInt16LE(time, o + 6);
    b.writeUInt16LE(date, o + 8);
    b.writeUInt32LE(crc32(data), o + 10);
    b.writeUInt32LE(packed.length, o + 14);
    b.writeUInt32LE(data.length, o + 18);
    b.writeUInt16LE(name.length, o + 22);
  }
  entry.writeUInt32LE(offset, 42);
  body.push(head, name, packed);
  directory.push(entry, name);
  offset += 30 + name.length + packed.length;
}
const dir = Buffer.concat(directory), end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0);
end.writeUInt16LE(files.length, 8);
end.writeUInt16LE(files.length, 10);
end.writeUInt32LE(dir.length, 12);
end.writeUInt32LE(offset, 16);
const zip = Buffer.concat([...body, dir, end]);
fs.writeFileSync(path.join(ROOT, 'web/gme.zip'), zip);
const { version } = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
fs.writeFileSync(path.join(ROOT, 'web/paket.json'), JSON.stringify({ version, kb: Math.round(zip.length / 1024) }));
console.log(`web/gme.zip: ${files.length} Dateien, ${Math.round(zip.length / 1024)} KB`);
