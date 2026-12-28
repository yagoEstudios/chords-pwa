// Dibujo de la partitura. drawTune() pinta sobre un lienzo abstracto con dos salidas
// (PDF y SVG), así que la vista previa y el PDF son siempre iguales.
// Coordenadas de PDF: puntos, origen abajo a la izquierda.
import { GLYPHS, WIDTHS } from './data.js';
import { HOLD, MEASURES_PER_ROW } from './core.js';

const PAGE_W = 595.2756, PAGE_H = 841.8898, mm = 72 / 25.4;
const BLACK = [0, 0, 0];
const num = v => String(+v.toFixed(3));

// ---------- texto en WinAnsi (lo que entienden las fuentes estándar del PDF) ----------
const CP1252 = '€\0‚ƒ„…†‡ˆ‰Š‹Œ\0Ž\0\0‘’“”•–—˜™š›œ\0žŸ';
const winAnsi = s => [...s].map(ch => {
  const c = ch.codePointAt(0), i = c ? CP1252.indexOf(ch) : -1;
  return i >= 0 ? 128 + i : (c >= 32 && c < 127) || (c >= 160 && c < 256) ? c : 63;
});
const textWidth = (s, size, bold = true) =>
  winAnsi(s).reduce((w, b) => w + WIDTHS[bold ? 'Helvetica-Bold' : 'Helvetica'][b], 0) * size / 1000;

// ---------- lienzos ----------
class Canvas {
  constructor() { this.pages = []; this.newPage(); }
  newPage() { this.fill = this.stroke = BLACK; this.lw = 1; this.out = []; this.pages.push(this.out); }
  bar() {}
  line(x1, y1, x2, y2) { this.path([['M', x1, y1], ['L', x2, y2]], true); }
  rect(x, y, w, h) {
    this.path([['M', x, y], ['L', x + w, y], ['L', x + w, y + h], ['L', x, y + h], ['Z']], true);
  }
  ellipse(cx, cy, rx, ry, stroke = false) {
    this.path([...arc(cx, cy, rx, ry, 0, 360), ['Z']], stroke);
  }
}

function arc(cx, cy, rx, ry, start, extent) {
  const n = Math.ceil(extent / 90), step = extent / n * Math.PI / 180, k = 4 / 3 * Math.tan(step / 4);
  let a = start * Math.PI / 180;
  const ops = [['M', cx + rx * Math.cos(a), cy + ry * Math.sin(a)]];
  for (let i = 0; i < n; i++, a += step) {
    const b = a + step, [c1, s1, c2, s2] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b)];
    ops.push(['C', cx + rx * (c1 - k * s1), cy + ry * (s1 + k * c1),
      cx + rx * (c2 + k * s2), cy + ry * (s2 - k * c2), cx + rx * c2, cy + ry * s2]);
  }
  return ops;
}

class PdfCanvas extends Canvas {
  path(ops, stroke) {
    this.out.push(stroke ? `${this.stroke.join(' ')} RG ${num(this.lw)} w` : `${this.fill.join(' ')} rg`);
    for (const [op, ...v] of ops)
      this.out.push(op === 'Z' ? 'h' : `${v.map(num).join(' ')} ${op.toLowerCase()}`);
    this.out.push(stroke ? 'S' : 'f*');
  }
  text(x, y, s, size, bold = true) {
    const hex = winAnsi(s).map(b => b.toString(16).padStart(2, '0')).join('');
    this.out.push(`${this.fill.join(' ')} rg BT /${bold ? 'F1' : 'F2'} ${num(size)} Tf ${num(x)} ${num(y)} Td <${hex}> Tj ET`);
  }
  bytes() {
    const font = n => `<</Type/Font/Subtype/Type1/BaseFont/${n}/Encoding/WinAnsiEncoding>>`;
    const objs = ['<</Type/Catalog/Pages 2 0 R>>',
      `<</Type/Pages/Count ${this.pages.length}/Kids[${this.pages.map((_, i) => `${5 + 2 * i} 0 R`).join(' ')}]>>`,
      font('Helvetica-Bold'), font('Helvetica')];
    this.pages.forEach((p, i) => {
      const body = p.join('\n');
      objs.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${num(PAGE_W)} ${num(PAGE_H)}]/Resources<</Font<</F1 3 0 R/F2 4 0 R>>>>/Contents ${6 + 2 * i} 0 R>>`,
        `<</Length ${body.length}>>\nstream\n${body}\nendstream`);
    });
    let pdf = '%PDF-1.4\n';
    const offsets = objs.map((o, i) => {
      const at = pdf.length;
      pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
      return String(at).padStart(10, '0') + ' 00000 n \n';
    });
    pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.join('')}` +
      `trailer\n<</Size ${objs.length + 1}/Root 1 0 R>>\nstartxref\n${pdf.length}\n%%EOF\n`;
    return new TextEncoder().encode(pdf);              // todo el contenido es ASCII
  }
}

const rgb = c => `rgb(${c.map(v => Math.round(v * 255)).join()})`;
const escapeXml = s => s.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);

class SvgCanvas extends Canvas {
  bar(i, x, y, w, h) {
    this.out.bottom = PAGE_H - y;
    this.out.push(`<rect class="bar" data-i="${i}" x="${num(x)}" y="${num(PAGE_H - y - h)}" width="${num(w)}" height="${num(h)}"/>`);
  }
  path(ops, stroke) {
    const d = ops.map(([op, ...v]) => op + v.map((n, i) => num(i % 2 ? PAGE_H - n : n)).join(' ')).join('');
    this.out.push(`<path d="${d}" ${stroke
      ? `fill="none" stroke="${rgb(this.stroke)}" stroke-width="${num(this.lw)}"`
      : `fill="${rgb(this.fill)}" fill-rule="evenodd"`}/>`);
  }
  text(x, y, s, size, bold = true) {
    if (!s) return;
    // textLength: mismo ancho que en el PDF aunque el dispositivo no tenga Helvetica
    this.out.push(`<text x="${num(x)}" y="${num(PAGE_H - y)}" font-size="${num(size)}" font-weight="${bold ? 700 : 400}" fill="${rgb(this.fill)}" textLength="${num(textWidth(s, size, bold))}" lengthAdjust="spacingAndGlyphs">${escapeXml(s)}</text>`);
  }
  /** crop: sin los márgenes ni el blanco de abajo, para pantallas pequeñas. */
  svgs(crop) {
    const box = p => crop ? `28 24 ${num(PAGE_W - 52)} ${num(p.bottom + 4)}` : `0 0 ${num(PAGE_W)} ${num(PAGE_H)}`;
    return this.pages.map(p => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box(p)}" font-family="Helvetica, Arial, sans-serif">${p.join('')}</svg>`);
  }
}

// ---------- glifos: ♭, ♯ y números romanos ----------
const glyphs = Object.fromEntries(Object.entries(GLYPHS).map(([name, elems]) => {
  const xs = [], ys = [];
  const parsed = elems.map(e => {
    if (typeof e !== 'string') {
      const [cx, cy, rx, ry] = e;
      xs.push(cx - rx, cx + rx); ys.push(cy - ry, cy + ry);
      return e;
    }
    return [...e.matchAll(/([MLCZ])([^MLCZ]*)/g)].map(([, op, v]) => {
      const n = v ? v.split(' ').map(Number) : [];
      n.forEach((c, i) => (i % 2 ? ys : xs).push(c));
      return [op, ...n];
    });
  });
  const x0 = Math.min(...xs), y1 = Math.max(...ys);
  return [name, { elems: parsed, x0, y1, w: Math.max(...xs) - x0, h: y1 - Math.min(...ys) }];
}));

function drawGlyph(c, g, x, y, height) {
  const k = height / g.h, X = v => x + (v - g.x0) * k, Y = v => y + (g.y1 - v) * k;
  c.fill = BLACK;
  for (const e of g.elems) {
    if (typeof e[0] === 'number') c.ellipse(X(e[0]), Y(e[1]), e[2] * k, e[3] * k);
    else c.path(e.map(([op, ...v]) => [op, ...v.map((n, i) => (i % 2 ? Y : X)(n))]), false);
  }
  return g.w * k;
}

/** Un numeral suelto como SVG, para el logo. */
export function glyphSvg(name) {
  const { x0, y1, w, h } = glyphs[name];
  const shapes = GLYPHS[name].map(e => typeof e === 'string' ? `<path d="${e}"/>`
    : `<ellipse cx="${e[0]}" cy="${e[1]}" rx="${e[2]}" ry="${e[3]}"/>`);
  return `<svg viewBox="${[x0, y1 - h, w, h].map(num).join(' ')}">${shapes.join('')}</svg>`;
}

const FLAT_H = 1, SHARP_H = 0.95;
// mayúscula 'I' = referencia; los demás numerales usan su misma escala
const romanHeight = (g, size) => g.h / glyphs.I.h * size * 1.05;

/** Extensión del acorde; Δ ♭ ♯ ° se dibujan porque Helvetica no los tiene. */
function drawExt(c, x, y, text, size) {
  c.stroke = BLACK;
  for (const ch of text) {
    if (ch === 'Δ') {
      const w = size * 0.62;
      c.lw = size * 0.07;
      c.path([['M', x, y], ['L', x + w, y], ['L', x + w / 2, y + w], ['Z']], true);
      x += w + size * 0.08;
    } else if (ch === 'b') x += drawGlyph(c, glyphs.b, x, y, size * FLAT_H) + size * 0.06;
    else if (ch === '#') x += drawGlyph(c, glyphs['#'], x, y, size * SHARP_H) + size * 0.06;
    else if (ch === '°') {
      const r = size * 0.22;
      c.lw = size * 0.08;
      c.ellipse(x + r + size * 0.04, y + size * 0.42, r, r, true);
      x += 2 * r + size * 0.12;
    } else {
      c.text(x, y, ch, size);
      x += textWidth(ch, size);
    }
  }
  return x;
}

function extWidth(text, size) {
  let w = 0;
  for (const ch of text) {
    w += ch === 'Δ' ? size * 0.7 : ch === '°' ? size * 0.56
      : ch === 'b' ? size * (glyphs.b.w / glyphs.b.h * FLAT_H + 0.06)
      : ch === '#' ? size * (glyphs['#'].w / glyphs['#'].h * SHARP_H + 0.06)
      : textWidth(ch, size);
  }
  return w;
}

// ---------- acordes ----------
const isSign = ch => !ch || ch === '%' || ch === '%%';

function chordParts(chord, deg) {
  const m = (deg ? /^([b#]?)([IV]+|[iv]+)(.*)/ : /^([A-G])([b#]*)(.*)/).exec(chord);
  if (!m) return null;
  if (deg) return { acc: m[1], roman: m[2], ext: m[3] };
  const i = m[3].indexOf('/');
  return { letter: m[1], acc: m[2], ext: i < 0 ? m[3] : m[3].slice(0, i), bass: i < 0 ? '' : m[3].slice(i + 1) };
}

function chordWidth(chord, size, ext, deg) {
  if (HOLD.has(chord)) return textWidth('C', size);
  if (isSign(chord)) return textWidth(chord, size * 0.75);
  const p = chordParts(chord, deg);
  if (!p) return textWidth(chord, size);
  if (deg) {
    const g = glyphs[p.roman];
    return (p.acc ? extWidth(p.acc, size * 0.75) + size * 0.04 : 0) +
      g.w / g.h * romanHeight(g, size) + size * 0.15 + extWidth(p.ext, ext);
  }
  return textWidth(p.letter, size) + Math.max(extWidth(p.acc, ext), extWidth(p.ext, ext),
    p.bass ? extWidth('/' + p.bass, ext) : 0);
}

function drawChord(c, x, y, chord, size, ext, deg) {
  if (HOLD.has(chord)) return;
  if (isSign(chord)) { c.text(x, y, chord, size * 0.75); return; }
  const p = chordParts(chord, deg);
  if (!p) { c.text(x, y, chord, size); return; }
  if (deg) {
    const g = glyphs[p.roman];
    if (p.acc) x = drawExt(c, x, y, p.acc, size * 0.75) + size * 0.04;
    x += drawGlyph(c, g, x, y, romanHeight(g, size)) + size * 0.15;
    drawExt(c, x, y - size * 0.08, p.ext, ext);
    return;
  }
  c.text(x, y, p.letter, size);
  x += textWidth(p.letter, size);
  drawExt(c, x, y + size * 0.36, p.acc, ext);                    // alteración: superíndice
  drawExt(c, x, y - size * 0.08, p.ext, ext);                    // extensión: subíndice
  if (p.bass) drawExt(c, x, y - size * 0.08 - 0.56 * ext - 1, '/' + p.bass, ext * 0.8);
}

// ---------- signos ----------
function drawBarline(c, x, top, bot, kind, left, color) {
  const cy = (top + bot) / 2, dir = left ? 1 : -1;
  const v = (dx, lw) => { c.lw = lw; c.line(x + dx, bot, x + dx, top); };
  c.stroke = c.fill = color;
  if (kind === '|') v(0, 1);
  else if (kind === 'S') v(0, 1.7);                              // fin de sección
  else if (kind === '[' || kind === ']') { v(0, 1.2); v(2.4 * dir, 1.2); }
  else if (kind === 'Z') { v(-4.5, 1); v(0, 2.4); }              // barra final
  else {                                                         // repetición ||: :||
    const d = kind === '{' ? 1 : -1;
    v(0, 2.2); v(2.4 * d, 0.8);
    c.ellipse(x + 4.8 * d, cy + 3, 1, 1);
    c.ellipse(x + 4.8 * d, cy - 3, 1, 1);
  }
}

function drawCoda(c, cx, cy) {
  const r = 2.3 * mm, l = r + 1.2;
  c.stroke = BLACK; c.lw = 1;
  c.ellipse(cx, cy, r, r, true);
  c.line(cx - l, cy, cx + l, cy);
  c.line(cx, cy - l, cx, cy + l);
}

function drawFermata(c, cx, cy) {
  c.stroke = c.fill = BLACK; c.lw = 1.2;
  c.path(arc(cx, cy, 2.25 * mm, 2.25 * mm, 20, 140), true);
  c.ellipse(cx, cy, 0.7, 0.7);
}

// ---------- página ----------
const GREEN = [0, 0.42, 0], BLUE = [0, 0, 0.55];
const SECTION_COLORS = [GREEN, [0.6, 0, 0], BLUE, [0.9, 0.45, 0], [0.9, 0.2, 0.55], [0.45, 0.25, 0.05]];

/** Fila y columna de cada compás. Una casilla sigue en su fila si cabe; la 2ª va bajo la 1ª. */
function layout(measures) {
  const rows = [];
  let col = 0, endCol = 0, start = 0;
  measures.forEach((mz, i) => {
    let first = i === 0 || mz.newrow || col >= MEASURES_PER_ROW, at = 0;
    if (mz.ending) {
      let len = 1;
      while (measures[i + len] && !measures[i + len].newrow && len < MEASURES_PER_ROW) len++;
      if (mz.firstEnding || !endCol) first = col + len > MEASURES_PER_ROW;
      else if (endCol + len <= MEASURES_PER_ROW) at = endCol;
      if (mz.firstEnding) endCol = first ? 0 : col;
    }
    if (first) { col = at; start = i; }
    rows.push({ first, col: col++, tall: false });
    if (mz.ending) rows[start].tall = true;                      // hueco para el corchete
  });
  return rows;
}

function drawTune(c, tune) {
  const margin = 18 * mm, cellW = (PAGE_W - 2 * margin) / MEASURES_PER_ROW;
  const cellH = 19 * mm, rowGap = 11 * mm;
  const centered = (x, y, s, size) => c.text(x - textWidth(s, size) / 2, y, s, size);
  let y = PAGE_H - margin;

  centered(PAGE_W / 2, y, tune.title || 'Untitled', 20);
  if (tune.bpm) c.text(margin, y - 6 * mm, `${tune.bpm} BPM`, 11);
  if (tune.composer)
    c.text(PAGE_W - margin - textWidth(tune.composer, 11), y - 6 * mm, tune.composer, 11);
  if (tune.key) {
    const key = tune.key.replaceAll('-', 'm'), wl = textWidth('Key: ', 12);
    const x = PAGE_W / 2 - (wl + textWidth(key, 12)) / 2;
    c.text(x, y - 7.5 * mm, 'Key: ', 12);
    c.fill = key.endsWith('m') ? BLUE : GREEN;
    c.text(x + wl, y - 7.5 * mm, key, 12);
    c.fill = BLACK;
  }
  y -= 18 * mm;

  const { measures, degrees } = tune;
  const sections = [...new Set(measures.map(m => m.section).filter(Boolean))];
  const colorOf = s => SECTION_COLORS[sections.indexOf(s) % SECTION_COLORS.length];
  const rows = layout(measures);
  let current = null, col = 0;
  measures.forEach((mz, i) => {
    if (mz.section) current = mz.section;
    col = rows[i].col;
    if (i && rows[i].first)
      y -= cellH + (mz.section || mz.coda || mz.fermata || rows[i].tall ? rowGap : rowGap / 2);
    if (y - cellH < margin) { c.newPage(); y = PAGE_H - margin; }
    const x = margin + col * cellW, bot = y - cellH, mid = (y + bot) / 2;
    c.bar(i, x, bot, cellW, cellH);

    if (i === 0) {                                               // compás (4/4)
      const xt = margin - 3.5 * mm, [n, d] = tune.sig.map(String);
      centered(xt, mid + 4, n, 24);
      centered(xt, mid - 21, d, 24);
      const w = Math.max(textWidth(n, 24), textWidth(d, 24)) / 2;
      c.lw = 1; c.stroke = BLACK;
      c.line(xt - w, mid, xt + w, mid);
    }
    if (mz.section) {
      const boxH = 4.6 * mm, by = y + 2 * mm;
      const boxW = Math.max(boxH, textWidth(mz.section, 10) + 3.2 * mm);
      c.stroke = c.fill = colorOf(mz.section);
      c.lw = 1.2;
      c.rect(x, by, boxW, boxH);
      centered(x + boxW / 2, by + boxH / 2 - 3.5, mz.section, 10);
    }

    if (mz.ending) {                                             // casilla (1. / 2.)
      const ey = y + (mz.section ? 7.6 : 4.5) * mm;              // por encima del cuadro de sección
      let n = 1;
      while (measures[i + n] && !rows[i + n].first && !measures[i + n].ending && measures[i + n].section === null) n++;
      c.lw = 0.8; c.stroke = c.fill = BLACK;
      c.line(x, ey, x + n * cellW - 2, ey);
      c.line(x, ey, x, y);
      c.text(x + 1.5 * mm, ey + 1.5, mz.ending, 8, false);
    }

    // la primera y la última barra de cada sección van en su color
    const ends = i === measures.length - 1 || !!measures[i + 1].section;
    drawBarline(c, x, y, bot, mz.left, true, mz.section ? colorOf(mz.section) : BLACK);
    drawBarline(c, x + cellW, y, bot, mz.end ? 'Z' : mz.right === '|' && ends ? 'S' : mz.right,
      false, ends && current ? colorOf(current) : BLACK);
    c.fill = BLACK;
    if (mz.times > 1) c.text(x + cellW + 2, mid - 5, `x${mz.times}`, 14);

    const pad = 2 * mm, avail = cellW - 2 * pad, n = mz.chords.length;
    let size = 30, ext = 17;
    let widths = mz.chords.map(ch => chordWidth(ch, size, ext, degrees));
    const sum = () => widths.reduce((a, b) => a + b, 0);
    const needed = sum() + 3 * mm * (n - 1);
    if (needed > avail) {
      const k = avail / needed;
      size *= k; ext *= k;
      widths = widths.map(w => w * k);
    }
    const gap = (avail - sum()) / n;
    let xc = x + pad;
    mz.chords.forEach((ch, j) => {
      drawChord(c, xc, mid - 10.5, ch, size, ext, degrees);
      xc += widths[j] + gap;
    });

    if (mz.fermata) drawFermata(c, x + pad + widths[0] / 2, y + 3 * mm);
    if (mz.coda) drawCoda(c, mz.coda === 'right' ? x + cellW - 3 * mm : x + (mz.section ? 8.5 : 3) * mm, y + 7 * mm);
  });
  return c;
}

export const toPdf = tune => drawTune(new PdfCanvas(), tune).bytes();
export const toSvgs = (tune, crop = false) => drawTune(new SvgCanvas(), tune).svgs(crop);
