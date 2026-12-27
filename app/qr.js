// Kleiner QR-Code (Version 3, Stufe L, bis 53 Zeichen) für die Handy-Adresse. Liefert Zeilen aus 0 und 1.
export function qr(text) {
  const bytes = [...new TextEncoder().encode(text)], n = 29;
  if (bytes.length > 53) throw new Error('Text zu lang für den QR-Code');
  let bits = `0100${bytes.length.toString(2).padStart(8, '0')}${bytes.map((b) => b.toString(2).padStart(8, '0')).join('')}0000`;
  bits = bits.slice(0, 55 * 8);
  while (bits.length % 8) bits += '0';
  const data = bits.match(/.{8}/g).map((b) => parseInt(b, 2));
  for (let i = 0; data.length < 55; i++) data.push(i % 2 ? 0x11 : 0xec);

  // Fehlerkorrektur: Rest der Division im Körper GF(256)
  const exp = [], log = [];
  for (let i = 0, x = 1; i < 255; i++) { exp[i] = x; log[x] = i; x <<= 1; if (x > 255) x ^= 0x11d; }
  const mul = (a, b) => (a && b ? exp[(log[a] + log[b]) % 255] : 0);
  let gen = [1];
  for (let i = 0; i < 15; i++) { const next = [...gen, 0]; gen.forEach((g, k) => { next[k + 1] ^= mul(g, exp[i]); }); gen = next; }
  const rest = [...data, ...Array(15).fill(0)];
  for (let i = 0; i < 55; i++) { const f = rest[i]; if (f) gen.forEach((g, k) => { rest[i + k] ^= mul(g, f); }); }
  const stream = [...data, ...rest.slice(55)].map((b) => b.toString(2).padStart(8, '0')).join('');

  const m = Array.from({ length: n }, () => Array(n).fill(null));
  const square = (r, c, size, dark) => { for (let i = -size; i <= size; i++) for (let j = -size; j <= size; j++) if (m[r + i]?.[c + j] !== undefined) m[r + i][c + j] = Number(dark(Math.max(Math.abs(i), Math.abs(j)))); };
  for (const [r, c] of [[3, 3], [3, n - 4], [n - 4, 3]]) square(r, c, 4, (d) => d !== 2 && d !== 4);
  square(22, 22, 2, (d) => d !== 1);
  for (let i = 8; i < n - 8; i++) m[6][i] = m[i][6] = Number(i % 2 === 0);
  const format = '111011111000100'; // Stufe L, Maske 0
  [...format].forEach((bit, i) => {
    const [r, c] = i < 6 ? [8, i] : i === 6 ? [8, 7] : i === 7 ? [8, 8] : i === 8 ? [7, 8] : [14 - i, 8];
    m[r][c] = Number(bit);
    if (i < 7) m[n - 1 - i][8] = Number(bit); else m[8][n - 15 + i] = Number(bit);
  });
  m[n - 8][8] = 1;
  let k = 0, up = true;
  for (let col = n - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (let i = 0; i < n; i++) {
      const r = up ? n - 1 - i : i;
      for (const c of [col, col - 1]) if (m[r][c] === null) m[r][c] = Number(stream[k++] ?? 0) ^ Number((r + c) % 2 === 0);
    }
    up = !up;
  }
  return m;
}
