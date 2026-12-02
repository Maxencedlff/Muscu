// ═══════════════════════════════════════════════════════════
//  QR code, logique pure partagée par l'app et le site du coach (coach-web charge ce fichier tel quel).
//  Utilisé par « Relier cet ordinateur » (coach-web/js/desk/photos.js, correction M) et par les QR d'invitation
//  (js/features/qr-ui.js, coach-web/js/desk/dashboard.js, affiche du coach : correction H, logo au centre).
//
//  Pourquoi un encodeur maison plutôt qu'une bibliothèque : la CSP du site du coach n'autorise aucun script tiers, et le
//  besoin est étroit (texte ASCII court, mode octet, versions 1 à 10). Méthode : norme ISO/IEC 18004 (placement,
//  Reed-Solomon dans GF(256) de polynôme 0x11D, informations de format et de version en BCH), dans la forme du
//  générateur de Nayuki (« QR Code generator library », MIT) ; tables des blocs reprises de la norme (tableau 9).
//  Vérifié par tests/unit/qr.mjs (relu par le décodeur jsQR, logo compris) et tests/unit/photo-link.mjs, et par OpenCV
//  qui relit les QR affichés (tests/test_photos_web.py, tests/test_qr_codes.py).
//
//  Couleurs : toujours noir sur blanc, en sombre comme en clair (un QR inversé n'est pas lu par tous les lecteurs).
// ═══════════════════════════════════════════════════════════
'use strict';

// Par niveau de correction, versions 1 à 10 : octets de correction par bloc, nombre de blocs (norme, tableau 9)
const QR_ECC = {
  L: { bits: 1, per: [0, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18], blocks: [0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4] },
  M: { bits: 0, per: [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26], blocks: [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5] },
  Q: { bits: 3, per: [0, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24], blocks: [0, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8] },
  H: { bits: 2, per: [0, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28], blocks: [0, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8] },
};
const QR_TOTAL = [0, 26, 44, 70, 100, 134, 172, 196, 242, 292, 346];   // mots de code par version
const QR_ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
const QR_MAX_VERSION = 10;
// Logo au centre : côté du carré blanc qui le porte, en part du côté du QR (sans la marge). 0,22 couvre moins de 5 %
// des modules, loin des 30 % que la correction H rattrape ; jamais de logo sous H (tests/unit/qr.mjs le relit)
const QR_LOGO_SHARE = 0.22;

function qrGfMul(x, y) {
  let z = 0;
  for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11D); z ^= ((y >>> i) & 1) * x; }
  return z & 0xFF;
}
function qrDivisor(degree) {
  const r = new Array(degree).fill(0);
  r[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < r.length; j++) { r[j] = qrGfMul(r[j], root); if (j + 1 < r.length) r[j] ^= r[j + 1]; }
    root = qrGfMul(root, 0x02);
  }
  return r;
}
function qrRemainder(data, div) {
  const r = new Array(div.length).fill(0);
  for (const b of data) {
    const f = b ^ r.shift();
    r.push(0);
    div.forEach((c, i) => { r[i] ^= qrGfMul(c, f); });
  }
  return r;
}
const qrDataBytes = (v, ecl) => QR_TOTAL[v] - QR_ECC[ecl].per[v] * QR_ECC[ecl].blocks[v];

// Octets → mots de code entrelacés (données puis correction) de la plus petite version qui les contient, ou null
function qrCodewords(bytes, ecl) {
  let v = 1;
  while (v <= QR_MAX_VERSION && 4 + (v < 10 ? 8 : 16) + bytes.length * 8 > qrDataBytes(v, ecl) * 8) v++;
  if (v > QR_MAX_VERSION) return null;
  const cap = qrDataBytes(v, ecl) * 8, bits = [];
  const put = (val, n) => { for (let i = n - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
  put(0b0100, 4); put(bytes.length, v < 10 ? 8 : 16);
  bytes.forEach(b => put(b, 8));
  put(0, Math.min(4, cap - bits.length));
  put(0, (8 - (bits.length % 8)) % 8);
  for (let pad = 0xEC; bits.length < cap; pad ^= 0xEC ^ 0x11) put(pad, 8);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
  // Blocs courts d'abord, puis ceux d'un octet de données de plus (norme, 7.5.2)
  const ecLen = QR_ECC[ecl].per[v], nb = QR_ECC[ecl].blocks[v], div = qrDivisor(ecLen);
  const shortLen = Math.floor(QR_TOTAL[v] / nb), nShort = nb - (QR_TOTAL[v] % nb), blocks = [];
  let k = 0;
  for (let i = 0; i < nb; i++) {
    const len = shortLen - ecLen + (i < nShort ? 0 : 1), d = data.slice(k, k + len);
    k += len;
    blocks.push({ d, e: qrRemainder(d, div) });
  }
  const out = [], maxLen = Math.max(...blocks.map(b => b.d.length));
  for (let i = 0; i < maxLen; i++) blocks.forEach(b => { if (i < b.d.length) out.push(b.d[i]); });
  for (let i = 0; i < ecLen; i++) blocks.forEach(b => out.push(b.e[i]));
  return { version: v, codewords: out };
}

const QR_MASKS = [
  (x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, x => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => (x * y) % 2 + (x * y) % 3 === 0,
  (x, y) => ((x * y) % 2 + (x * y) % 3) % 2 === 0, (x, y) => ((x + y) % 2 + (x * y) % 3) % 2 === 0];

// Bits du format (niveau de correction, masque) : 15 bits, BCH(15,5) de polynôme 0x537, XOR 0x5412
function qrFormatBits(ecl, mask) {
  const data = (QR_ECC[ecl].bits << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  return ((data << 10) | rem) ^ 0x5412;
}
// Bits de version (7 et plus) : 18 bits, BCH(18,6) de polynôme 0x1F25
function qrVersionBits(v) {
  let rem = v;
  for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1F25);
  return (v << 12) | rem;
}

function qrBuild(version, codewords, ecl, mask) {
  const size = version * 4 + 17;
  const m = Array.from({ length: size }, () => new Array(size).fill(false));
  const fn = Array.from({ length: size }, () => new Array(size).fill(false));
  const set = (x, y, dark) => { m[y][x] = dark; fn[y][x] = true; };
  for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  const finder = (cx, cy) => {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const x = cx + dx, y = cy + dy, d = Math.max(Math.abs(dx), Math.abs(dy));
      if (x >= 0 && x < size && y >= 0 && y < size) set(x, y, d !== 2 && d !== 4);
    }
  };
  finder(3, 3); finder(size - 4, 3); finder(3, size - 4);
  const al = QR_ALIGN[version], last = al.length - 1;
  al.forEach((cy, i) => al.forEach((cx, j) => {
    if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }));
  const format = f => {
    const bit = i => ((f >>> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
    set(8, size - 8, true);   // module toujours sombre
  };
  format(0);   // réserve les places (bits réels posés après le masque)
  if (version >= 7) {
    const vb = qrVersionBits(version);
    for (let i = 0; i < 18; i++) { const bit = ((vb >>> i) & 1) === 1, a = size - 11 + (i % 3), b = Math.floor(i / 3); set(a, b, bit); set(b, a, bit); }
  }
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) for (let j = 0; j < 2; j++) {
      const x = right - j, up = ((right + 1) & 2) === 0, y = up ? size - 1 - vert : vert;
      if (!fn[y][x] && i < codewords.length * 8) { m[y][x] = ((codewords[i >>> 3] >>> (7 - (i & 7))) & 1) === 1; i++; }
    }
  }
  const mk = QR_MASKS[mask];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fn[y][x] && mk(x, y)) m[y][x] = !m[y][x];
  format(qrFormatBits(ecl, mask));
  return m;
}

// Pénalité de la norme (séries, carrés 2×2, motifs de repère, équilibre) : choisit le masque le plus lisible
function qrPenalty(m) {
  const n = m.length;
  let p = 0, dark = 0;
  const lines = [];
  for (let y = 0; y < n; y++) { lines.push(m[y]); lines.push(m.map(r => r[y])); }
  const pat = [true, false, true, true, true, false, true];
  for (const l of lines) {
    let run = 1;
    for (let i = 1; i <= n; i++) {
      if (i < n && l[i] === l[i - 1]) run++;
      else { if (run >= 5) p += 3 + run - 5; run = 1; }
    }
    for (let i = 0; i + 7 <= n; i++) {
      if (!pat.every((v, k) => l[i + k] === v)) continue;
      const before = i >= 4 && [1, 2, 3, 4].every(k => !l[i - k]), after = i + 11 <= n && [7, 8, 9, 10].every(k => !l[i + k]);
      if (before || after) p += 40;
    }
  }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (m[y][x]) dark++;
    if (x < n - 1 && y < n - 1 && m[y][x] === m[y][x + 1] && m[y][x] === m[y + 1][x] && m[y][x] === m[y + 1][x + 1]) p += 3;
  }
  return p + 10 * Math.floor(Math.abs(dark * 100 / (n * n) - 50) / 5);
}

// Texte → matrice (lignes de booléens, vrai = sombre), ou null s'il ne tient pas en version 10.
// ecl : 'L', 'M' (défaut), 'Q' ou 'H' (logo au centre)
function qrMatrix(text, ecl = 'M') {
  if (!Object.hasOwn(QR_ECC, ecl)) return null;
  const cw = qrCodewords(new TextEncoder().encode(String(text)), ecl);
  if (!cw) return null;
  let best = null, bestP = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    const m = qrBuild(cw.version, cw.codewords, ecl, mask), p = qrPenalty(m);
    if (p < bestP) { best = m; bestP = p; }
  }
  return best;
}

// Carré du logo, en modules (entier, de même parité que la matrice : centré pile sur un module), ou 0 sans logo
function qrLogoModules(n) {
  const k = Math.floor(n * QR_LOGO_SHARE);
  return k % 2 === n % 2 ? k : k - 1;
}

// Matrice → SVG (modules sombres en un seul tracé, marge de 4 modules, toujours noir sur blanc : lisible en sombre aussi).
// logo : adresse d'une image (même origine) posée au centre sur un carré blanc, seulement en correction H
function qrSvg(text, label, { ecl = 'M', logo = '' } = {}) {
  const m = qrMatrix(text, ecl);
  if (!m) return '';
  const n = m.length, q = 4, d = [], full = n + 2 * q;
  m.forEach((row, y) => row.forEach((on, x) => { if (on) d.push(`M${x + q} ${y + q}h1v1h-1z`); }));
  let mark = '';
  if (logo && ecl === 'H') {
    const k = qrLogoModules(n), o = q + (n - k) / 2, pad = k * 0.1;
    mark = `<rect class="qr-bg" x="${o}" y="${o}" width="${k}" height="${k}" rx="${k * 0.2}"/><image href="${esc(logo)}" x="${o + pad}" y="${o + pad}" width="${k - 2 * pad}" height="${k - 2 * pad}"/>`;
  }
  return `<svg class="qr" viewBox="0 0 ${full} ${full}" role="img" aria-label="${esc(label)}" shape-rendering="crispEdges"><rect class="qr-bg" width="${full}" height="${full}"/><path class="qr-fg" d="${d.join('')}"/>${mark}</svg>`;
}

// Dessine le QR dans un canvas 2D : carré blanc de côté size en (x, y), marge de quiet modules, modules noirs alignés sur
// des pixels entiers (pas de couture floue entre deux modules), logo (image chargée) au centre en correction H
function qrDraw(ctx, matrix, x, y, size, { quiet = 4, logo = null, radius = 0 } = {}) {
  const n = matrix.length, unit = Math.floor(size / (n + 2 * quiet));
  if (unit < 1) return false;
  const used = unit * n, ox = Math.round(x + (size - used) / 2), oy = Math.round(y + (size - used) / 2);
  ctx.fillStyle = '#fff';
  if (radius) { ctx.beginPath(); ctx.roundRect(x, y, size, size, radius); ctx.fill(); } else ctx.fillRect(x, y, size, size);
  ctx.fillStyle = '#000';
  matrix.forEach((row, r) => row.forEach((on, c) => { if (on) ctx.fillRect(ox + c * unit, oy + r * unit, unit, unit); }));
  if (logo && logo.width) {
    const k = qrLogoModules(n) * unit, lx = ox + (used - k) / 2, ly = oy + (used - k) / 2, pad = k * 0.1, inner = k - 2 * pad;
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.roundRect(lx, ly, k, k, k * 0.2); ctx.fill();
    ctx.save(); ctx.beginPath(); ctx.roundRect(lx + pad, ly + pad, inner, inner, inner * 0.225); ctx.clip();
    ctx.drawImage(logo, lx + pad, ly + pad, inner, inner);
    ctx.restore();
  }
  return true;
}

// Image d'un QR à partager ou imprimer (app : js/features/qr-ui.js ; site du coach : coach-web/js/desk/invite-qr.js) :
// portrait 4:5 blanc, la ligne (« Rejoins-moi sur MDLF Training »), le QR, le code ou le pseudo, l'adresse de l'app.
// t : { line, caption } ; logo : image chargée (icône de l'app) ou null
const QR_SHARE_W = 1080, QR_SHARE_H = 1350;
function qrShareImage(canvas, matrix, t, logo) {
  canvas.width = QR_SHARE_W; canvas.height = QR_SHARE_H;
  const ctx = canvas.getContext('2d'), W = QR_SHARE_W, font = '-apple-system, "SF Pro Display", system-ui, "Helvetica Neue", Arial, sans-serif';
  const fit = (txt, max, size, weight) => { let s = size; do { ctx.font = `${weight} ${s}px ${font}`; } while (ctx.measureText(txt).width > max && --s > 20); };
  const foot = 'Scanne avec l\'appareil photo · mdlf.app';
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, QR_SHARE_H);
  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.fillStyle = '#000';
  fit(t.line, W - 160, 60, 700); ctx.fillText(t.line, W / 2, 150);
  qrDraw(ctx, matrix, 120, 200, 840, { quiet: 4, logo });
  ctx.fillStyle = '#000';
  fit(t.caption, W - 160, 84, 800); ctx.fillText(t.caption, W / 2, 1150);
  ctx.fillStyle = '#3c3c43'; fit(foot, W - 160, 36, 500); ctx.fillText(foot, W / 2, 1230);
  return canvas;
}
