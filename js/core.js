// Lógica musical: .txt / iReal / MusicXML -> tune -> transposición, grados, MIDI.
// Port de chords-pdf-midi/web/app.py; los nombres siguen a los de allí.
import { QUALITIES } from './data.js';

const mod = (a, n) => ((a % n) + n) % n;
export const MEASURES_PER_ROW = 4;
// huecos: espacio en blanco en el PDF; en el MIDI sigue sonando el acorde anterior
export const HOLD = new Set(['n', 'nan']);

// ---------- notas y tonalidades ----------
const PITCH = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const SHARPS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLATS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
// por semitono de la tónica: [nombre canónico, usa sostenidos]
const MAJOR_KEYS = [['C', 1], ['Db', 0], ['D', 1], ['Eb', 0], ['E', 1], ['F', 0],
  ['Gb', 0], ['G', 1], ['Ab', 0], ['A', 1], ['Bb', 0], ['B', 1]];
const MINOR_KEYS = [['Cm', 0], ['C#m', 1], ['Dm', 0], ['Ebm', 0], ['Em', 1], ['Fm', 0],
  ['F#m', 1], ['Gm', 0], ['G#m', 1], ['Am', 1], ['Bbm', 0], ['Bm', 1]];

function notePc(note) {
  if (!(note[0] in PITCH)) return null;
  let pc = PITCH[note[0]];
  for (const ch of note.slice(1)) pc += ch === '#' ? 1 : ch === 'b' ? -1 : 0;
  return mod(pc, 12);
}

function keyParts(key) {
  const k = key.trim(), low = k.toLowerCase();
  if (low.endsWith('min')) return [k.slice(0, -3), true];
  if (low.endsWith('maj')) return [k.slice(0, -3), false];
  if (/[m-]$/.test(k)) return [k.slice(0, -1), true];
  return [k, false];
}

/** Acorde legible (Cmaj7, Ddim7) -> símbolos del PDF. */
const pretty = t => t.replaceAll('maj', 'Δ').replaceAll('dim', '°').replaceAll('m7b5', 'ø7');

const splitBass = s => {
  const i = s.indexOf('/');
  return i < 0 ? [s, ''] : [s.slice(0, i), s.slice(i + 1)];
};

function transposeChord(name, shift, names) {
  const m = /^([A-G][b#]*)(.*)/.exec(name);
  if (!m) return name;
  const [rest, bass] = splitBass(m[2]);
  let out = names[(notePc(m[1]) + shift) % 12] + rest;
  const b = /^([A-G][b#]*)(.*)/.exec(bass);
  if (b) out += '/' + names[(notePc(b[1]) + shift) % 12] + b[2];
  else if (bass) out += '/' + bass;
  return out;
}

function applyTranspose(measures, key, target) {
  if (!target || !key) return key;
  const [root, minor] = keyParts(key);
  const src = notePc(root);
  if (src === null) return key;
  let tgt;
  if (/^[+-]?\d+$/.test(target)) tgt = mod(src + parseInt(target, 10), 12);
  else {
    const [r, m] = keyParts(target);
    tgt = notePc(r);
    if (tgt === null) return key;
    if (m !== minor) tgt = mod(tgt + (minor ? -3 : 3), 12);   // usa la relativa
  }
  const [newKey, sharp] = (minor ? MINOR_KEYS : MAJOR_KEYS)[tgt];
  const shift = mod(tgt - src, 12);
  if (shift) for (const mz of measures) {
    mz.raw = mz.raw.map(r => transposeChord(r, shift, sharp ? SHARPS : FLATS));
    mz.chords = mz.raw.map(pretty);
  }
  return newKey;
}

// ---------- grados (siempre respecto a la escala mayor de la tónica) ----------
const DEGREES = ['I', 'bII', 'II', 'bIII', 'III', 'IV', '#IV', 'V', 'bVI', 'VI', 'bVII', 'VII'];

function chordToDegree(name, tonic) {
  const [chord, bass] = splitBass(name);
  if (name.includes('/')) {
    const b = /^([A-G][b#]*)(.*)/.exec(bass);
    return chordToDegree(chord, tonic) + '/' +
      (b ? DEGREES[mod(notePc(b[1]) - tonic, 12)] + pretty(b[2]) : bass);
  }
  const m = /^([A-G][b#]*)(.*)/.exec(name);
  if (!m) return name;
  let deg = DEGREES[mod(notePc(m[1]) - tonic, 12)];
  if (/^(m(?!aj)|min|dim)/.test(m[2])) deg = deg.replace(/[IV]+/, r => r.toLowerCase());
  return deg + pretty(m[2]);
}

function applyDegrees(measures, key) {
  const tonic = notePc(keyParts(key)[0]);
  if (tonic === null) return false;
  for (const mz of measures) mz.chords = mz.raw.map(r => chordToDegree(r, tonic));
  return true;
}

// ---------- .txt ----------
const newMeasure = () => ({ chords: [], raw: [], left: '|', right: '|', section: null,
  ending: null, coda: false, fermata: false, end: false });

/** Quita los marcadores pegados al acorde: Q coda, f fermata, U final. */
function takeMarks(tok, mz) {
  while (tok && 'QfU'.includes(tok[0])) {
    if (tok[0] === 'Q') mz.coda = mz.raw.length ? 'right' : 'left';
    else if (tok[0] === 'U') mz.end = true;
    else mz.fermata = true;
    tok = tok.slice(1);
  }
  return tok;
}

/**
 * Pone las barras de repetición a una sección con sus casillas y devuelve los compases
 * en el orden en que suenan. xN = nº de vueltas; sin él, una por casilla. Una casilla
 * de más (x2 con 1. 2. 3.) se dibuja pero no suena: es la que se toca tras un D.C.
 */
function playGroup({ body, repeat, endings }) {
  const n = endings.length, passes = repeat || Math.max(1, n === 1 ? 2 : n);
  if (passes < 2) return [body, ...endings].flat();
  const pick = k => n < 2 ? k - 1 : k === passes ? Math.min(passes, n) - 1 : Math.min(k, n - 1) - 1;
  body[0].left = '{';
  if (!n) Object.assign(body.at(-1), { right: '}', times: passes });
  else for (let i = 0; i < Math.max(1, Math.min(passes, n) - 1); i++) endings[i].at(-1).right = '}';
  if (n && passes > Math.max(2, n)) endings[0].at(-1).times = passes;
  const order = [];
  for (let k = 1; k <= passes; k++) order.push(...body, ...(endings[pick(k)] ?? []));
  return order;
}

export function parseTxt(text, transpose = '') {
  const head = {};
  let sig = [4, 4];
  const blocks = [{ section: null, repeat: 0, ending: null, measures: [] }];
  for (const raw of text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('=')) {
      let label = line.slice(1).trim(), repeat = 0;
      const m = /\s*[xX]\s*(\d+)\s*$/.exec(label);
      if (m) {
        repeat = Math.max(1, +m[1]);
        label = label.slice(0, m.index).trim();
      }
      const e = /^\d+\.(?:\s+|$)/.exec(label);                     // '= 1.' casilla
      if (e) label = label.slice(e[0].length);
      blocks.push({ section: label, repeat, ending: e && parseInt(e[0], 10) + '.', measures: [] });
    } else if (/^[\p{L}\p{N}_]+\s*=/u.test(line)) {
      const i = line.indexOf('=');
      const k = line.slice(0, i).trim().toLowerCase();
      const v = line.slice(i + 1).trim().replace(/^"+|"+$/g, '');
      if (k === 'sig') {
        const m = /^\s*(\d+)\s*\/\s*(\d+)\s*$/.exec(v);
        if (!m || !+m[1] || !+m[2]) throw new Error(`Invalid time signature: "${v}"`);
        sig = [+m[1], +m[2]];
      } else head[k === 'transpose' ? 'trans' : k] = v;
    } else {
      line.split(/\s+/).forEach((tok, j) => {
        const mz = newMeasure();
        mz.newrow = j === 0;
        for (let p of tok.split('_')) {
          p = takeMarks(p, mz);
          if (p) { mz.raw.push(p); mz.chords.push(pretty(p)); }
        }
        if (!mz.raw.length) { mz.raw = ['']; mz.chords = ['']; }
        blocks.at(-1).measures.push(mz);
      });
    }
  }

  const measures = [], groups = [];
  for (const b of blocks) {
    if (!b.measures.length) continue;
    const first = b.measures[0];
    first.newrow = true;
    first.section = b.section;
    const g = groups.at(-1);
    if (b.ending && g && !g.loose && !(b.ending === '1.' && g.endings.length)) {
      first.ending = b.ending;
      first.firstEnding = !g.endings.length;
      g.endings.push(b.measures);
    } else groups.push({ body: b.measures, repeat: b.repeat, endings: [], loose: !!b.ending });
    measures.push(...b.measures);
  }
  const order = groups.flatMap(playGroup);
  if (!measures.length) throw new Error('There are no chords yet.');
  if (measures[0].left === '|') measures[0].left = '[';
  if (!measures.some(m => m.end) && measures.at(-1).right === '|') measures.at(-1).right = 'Z';

  let key = head.key || '';
  const srcKey = key, effective = (transpose || head.trans || '').trim();
  let degrees = false, failed, transposed = false;
  if (/^(grados|grado|deg|degrees)$/i.test(effective)) {
    degrees = applyDegrees(measures, key);
    failed = !degrees;
  } else {
    key = applyTranspose(measures, key, effective);
    failed = !!effective && !srcKey;
    transposed = !!effective && !!srcKey;
  }
  measures.forEach((m, i) => { m.idx = i; });
  return { title: head.tune || '', composer: head.artist || '', key, bpm: head.bpm || '',
    sig, measures, order, degrees, transposed, failed };
}

/** Pone (o reemplaza) una línea `key=value` al principio de un .txt. */
export function injectField(text, key, value) {
  const re = key === 'trans' ? /^\s*(trans|transpose)\s*=/i : new RegExp(`^\\s*${key}\\s*=`, 'i');
  const lines = text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n').filter(l => !re.test(l));
  return `${key}=${key === 'bpm' ? value : `"${value}"`}\n${lines.join('\n')}\n`;
}

/**
 * Compases con barras { } [ ] y casillas sueltas (iReal, MusicXML) -> grupos
 * { bodies: secciones que se repiten juntas, endings, times }.
 */
function toGroups(measures) {
  const groups = [];
  let g = null, blk = null, open = false, prev = null;
  const start = bars => {
    g = { bodies: [blk = { section: null, bars }], endings: [], times: 1 };
    groups.push(g);
  };
  // repetición sin '{': empieza en la última doble barra
  const cutAtDouble = () => {
    const i = open ? 0 : blk.bars.findLastIndex(m => m.left === '[');
    if (i > 0) start(blk.bars.splice(i));
  };
  for (const mz of measures) {
    const closed = prev?.right === '}', inEnding = !!blk?.n;
    const goesOn = inEnding && mz.ending === blk.n && !closed;
    if (goesOn) { /* la misma casilla, marcada dos veces */ }
    else if (mz.ending && g && (g.endings.length || (g.times === 1 && mz.left !== '{'))) {
      if (!inEnding) cutAtDouble();
      blk = { n: mz.ending, section: mz.section, bars: [], closed: false };
      g.endings.push(blk);
    } else if (!g || mz.left === '{' || closed ||
        (inEnding ? mz.section || mz.left === '[' || prev.right === ']' : mz.section && !open)) {
      start([]);
      blk.section = mz.section;
      open = mz.left === '{';
    } else if (mz.section) g.bodies.push(blk = { section: mz.section, bars: [] });
    blk.bars.push(mz);
    if (mz.right === '}') {
      if (blk.n) blk.closed = true;
      else { cutAtDouble(); g.times = Math.max(2, mz.times || 2); }
      open = false;
    }
    prev = mz;
  }
  return groups;
}

export function tuneToTxt(t) {
  const lines = [];
  if (t.title) lines.push(`tune="${t.title}"`);
  if (t.composer) lines.push(`artist="${t.composer}"`);
  if (t.key) lines.push(`key="${t.key.replaceAll('-', 'm')}"`);
  lines.push(`sig="${t.sig[0]}/${t.sig[1]}"`, '');

  const cell = mz => (mz.end ? 'U' : '') + (mz.fermata ? 'f' : '') + (mz.coda === 'left' ? 'Q' : '') +
    (mz.raw.join('_') || 'n') + (mz.coda === 'right' ? '_Q' : '');
  let first = true;
  const block = ({ section, bars }, before = '', after = '') => {
    const label = [before, section, after].filter(Boolean).join(' ');
    if (label || !first) lines.push(`= ${label}`.trim());
    first = false;
    for (let i = 0; i < bars.length; i += MEASURES_PER_ROW)
      lines.push(bars.slice(i, i + MEASURES_PER_ROW).map(cell).join(' '));
  };
  for (const { bodies, endings, times } of toGroups(t.measures)) {
    // vueltas: cada casilla cerrada con '}' lleva a la siguiente
    let passes = times;
    if (endings.length === 1) passes = endings[0].closed ? 2 : 1;
    else if (endings.length) for (passes = 2; passes < endings.length && endings[passes - 1].closed;) passes++;
    if (passes > 1 && bodies.length === 1) {
      block(bodies[0], '', `x${passes}`);
      endings.forEach((e, i) => block(e, `${i + 1}.`));
    } else {
      // una repetición que abarca varias secciones no cabe en el formato: se escribe entera
      for (let k = 0; k < passes; k++) {
        bodies.forEach(b => block(b));
        if (endings[k]) block(endings[k]);
      }
      endings.slice(passes).forEach(e => block(e));
    }
  }
  return lines.join('\n') + '\n';
}

// ---------- enlaces de iReal ----------
const IREAL_PREFIX = '1r34LbKcu7';
const unquote = s => s.replace(/(%[0-9a-f]{2})+/gi, m => {
  try { return decodeURIComponent(m); } catch { return m; }
});

function unscramble(s) {
  let out = '';
  while (s.length > 50) {
    const block = s.slice(0, 50);
    s = s.slice(50);
    if (s.length < 2) { out += block; continue; }
    const r = [...block];
    for (let i = 0; i < 24; i++) {
      if (i >= 5 && i < 10) continue;
      r[i] = block[49 - i];
      r[49 - i] = block[i];
    }
    out += r.join('');
  }
  return out + s;
}

const cleanup = s => s
  .replace(/LZ|K/g, '|').replace(/cl/g, 'x').replace(/\*\s*\*/g, '').replace(/Y+/g, '')
  .replace(/XyQ|,/g, ' ').replace(/\|\s*\|/g, '|').replace(/Z/g, '')
  .replace(/\|\s+/g, '|').replace(/\s+/g, ' ').trimEnd();

/** Acorde interno de iReal -> nombre legible. */
const readableChord = c => c.replaceAll('^', 'maj').replaceAll('-', 'm').replaceAll('h9', 'm9b5')
  .replaceAll('h7', 'm7b5').replaceAll('h', 'm7b5').replace(/o(?!m)/g, 'dim');

const IREAL_CHORD = '[A-GW][b#]?(?:sus|alt|add|maj|min|dim|aug|m|[-+^hob#\\d])*(?:\\/[A-G][b#]?)?';
const IREAL_ITEM = new RegExp(`${IREAL_CHORD}|[QfUxXrnNp]`, 'g');

/** Añade al compás lo que haya en `text`. Lo que no se conoce (tamaños s/l, segno S...) se ignora. */
function readItems(text, mz, last) {
  for (const [it] of text.matchAll(IREAL_ITEM)) {
    if ('QfU'.includes(it)) takeMarks(it, mz);
    else if (it === 'x' || it === 'X') mz.raw.push('%');
    else if (it === 'r') mz.raw.push('%%');
    else if (it === 'n' || it === 'N') mz.raw.push('n');
    else if (it === 'p') mz.raw.push('nan');                     // sigue el acorde anterior
    else if (it[0] !== 'W') mz.raw.push(last = readableChord(it));
    else if (it.includes('/') && last)                           // W/B: mismo acorde, otro bajo
      mz.raw.push(last = last.replace(/\/[A-G][b#]?$/, '') + it.slice(it.indexOf('/')));
  }
  return last;
}

function splitMeasures(s) {
  const measures = [];
  let cur = newMeasure(), last = null;
  const next = () => {
    if (cur.raw.length > 1 && cur.raw.slice(1).every(c => c === 'nan'))
      cur.raw.length = 1;                                        // 'C p p p' = C todo el compás
    measures.push(cur);
    cur = newMeasure();
  };
  // fuera acordes alternativos (entre paréntesis); calidad escrita a mano: A*m7* -> Am7
  for (const [tok] of s.replace(/\([^)]*\)/g, ' ').replace(/([A-G][b#]?)\*([^*A-Z\s|]*)\*/g, '$1$2')
    .matchAll(/T\d\d|N\d|\*[\p{L}\p{N}_]|<[^>]*>|\||\{|\}|\[|\]|Z|[^|{}[\]ZT*N<]+/gu)) {
    if (tok === '{' || tok === '[') {
      if (cur.raw.length || cur.section) next();
      cur.left = tok;
    } else if ('}]|Z'.includes(tok)) {
      cur.right = tok;
      if (cur.raw.length || cur.section || cur.ending) next();
      else cur = newMeasure();
    } else if (tok[0] === '*') cur.section = tok.slice(1).toUpperCase();
    else if (/^N\d$/.test(tok)) cur.ending = tok[1];
    else if (/^T\d\d$/.test(tok) || tok[0] === '<') continue;
    else last = readItems(tok, cur, last);
  }
  if (cur.raw.length || cur.section) next();
  // un compás vacío que solo lleva la sección se funde con el siguiente
  const cleaned = [];
  let carry = null;
  for (const m of measures) {
    if (!m.raw.length && m.left === '|' && m.right === '|') { carry ||= m.section; continue; }
    if (carry && !m.section) m.section = carry;
    carry = null;
    cleaned.push(m);
  }
  return cleaned;
}

function irealTune(title, composer, key, chordString) {
  const t = /T(\d)(\d)/.exec(chordString);
  return { title, composer, key, sig: !t ? [4, 4] : t[0] === 'T12' ? [12, 8] : [+t[1], +t[2]],
    measures: splitMeasures(chordString) };
}

/** El enlace de iReal que haya en cualquier parte del texto (o de un HTML), o null. */
export const findIreal = s => /ireal(?:b|book):\/\/[^"\r\n]+/.exec(s)?.[0] ?? null;

/** Enlace de iReal -> [{title, txt}] (una lista puede traer muchas canciones). */
export function parseIreal(url) {
  const body = unquote(url.trim());
  const old = body.startsWith('irealbook://');
  const tunes = [];
  for (const song of body.slice(body.indexOf('://') + 3).split('===')) {
    if (!song.trim()) continue;
    const p = song.split(old ? '=' : /=+/);
    if (p.length < (old ? 6 : 5)) continue;           // p. ej. el nombre de la lista
    let chords;
    if (old) chords = cleanup(p[5]);
    else {
      const field = p[4].includes(IREAL_PREFIX) ? p[4] : p[5] ?? '';
      const at = field.indexOf(IREAL_PREFIX);
      if (at < 0) continue;
      chords = cleanup(unscramble(field.slice(at + IREAL_PREFIX.length)));
    }
    tunes.push(irealTune(p[0], p[1], p[3], chords));
  }
  if (!tunes.length) throw new Error('No song could be read from the link.');
  return tunes.map(t => ({ title: t.title, txt: tuneToTxt(t) }));
}

// ---------- MusicXML ----------
const FIFTHS = ['Cb', 'Gb', 'Db', 'Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#'];
const ALTER = { 0: '', 1: '#', 2: '##', '-1': 'b', '-2': 'bb' };
const KINDS = { major: '', minor: 'm', dominant: '7', 'major-seventh': 'maj7',
  'minor-seventh': 'm7', diminished: 'dim', 'diminished-seventh': 'dim7',
  'half-diminished': 'm7b5', augmented: 'aug', 'major-sixth': '6', 'minor-sixth': 'm6',
  'dominant-ninth': '9', 'major-ninth': 'maj9', 'minor-ninth': 'm9',
  'suspended-fourth': 'sus4', 'suspended-second': 'sus2' };

export function parseMusicXml(xml, fileName = '') {
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  if (doc.querySelector('parsererror')) throw new Error('The file is not valid XML.');
  const child = (el, path) => el.querySelector(':scope > ' + path.replaceAll('/', ' > '));
  const text = (el, path) => child(el, path)?.textContent ?? '';
  const any = sel => doc.querySelector(sel)?.textContent;

  const harmony = h => {
    const kind = child(h, 'kind');
    let name = text(h, 'root/root-step') + (ALTER[+text(h, 'root/root-alter')] ?? '');
    name += kind?.getAttribute('text') ?? KINDS[kind?.textContent.trim()] ?? '';
    for (const d of h.querySelectorAll(':scope > degree')) {
      const a = +text(d, 'degree-alter');
      name += (a < 0 ? 'b' : a > 0 ? '#' : '') + text(d, 'degree-value');
    }
    const bass = text(h, 'bass/bass-step');
    return bass ? `${name}/${bass}${ALTER[+text(h, 'bass/bass-alter')] ?? ''}` : name;
  };

  const measures = [];
  for (const m of doc.querySelectorAll('part > measure')) {
    const raw = [...m.querySelectorAll(':scope > harmony')].map(harmony);
    if (!raw.length) continue;
    const mz = { ...newMeasure(), raw, section: text(m, 'direction/direction-type/rehearsal') || null,
      ending: /\d/.exec(m.querySelector(':scope > barline > ending[type=start]')?.getAttribute('number'))?.[0] ?? null,
      coda: m.querySelector('coda') ? 'left' : false, fermata: !!m.querySelector('fermata') };
    for (const r of m.querySelectorAll(':scope > barline > repeat')) {
      if (r.getAttribute('direction') === 'forward') mz.left = '{';
      else if (r.getAttribute('direction') === 'backward') {
        mz.right = '}';
        if (r.getAttribute('times')) mz.times = +r.getAttribute('times');
      }
    }
    measures.push(mz);
  }
  if (!measures.length) throw new Error('The file has no chord symbols.');
  const fifths = any('attributes > key > fifths');
  const beats = any('attributes > time > beats'), type = any('attributes > time > beat-type');
  const title = any('work > work-title') || fileName.replace(/\.[^.]*$/, '');
  return { title, txt: tuneToTxt({
    title, composer: [...doc.querySelectorAll('creator[type=composer]')].at(-1)?.textContent || '',
    key: fifths === undefined ? '' : FIFTHS[+fifths + 7] ?? '',
    sig: beats && type ? [+beats, +type] : [4, 4], measures }) };
}

// ---------- notas de cada acorde (port de pychord) ----------
const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const LETTERS = 'CDEFGAB';
const accidentals = s => (s.match(/#/g)?.length ?? 0) - (s.match(/b/g)?.length ?? 0);
const degreeOf = i => i.replace(/^[b#]+/, '');
const semis = i => {
  const d = +degreeOf(i) - 1;
  return MAJOR[d % 7] + 12 * Math.floor(d / 7) + accidentals(i);
};

const ALTERED = '[b#](?:5|9|11|13)', ADD = 'add[b#]?(?:2|4|6|9|11|13)', OMIT = '(?:no|omit)[1-9]\\d*';
const MODIFIER = new RegExp(`^(?:${ALTERED}|9|11|13|${ADD}|${OMIT})$`);
const TOKEN = new RegExp(`\\(([^()]*)\\)|(${ADD}|${OMIT})|(${ALTERED})`, 'y');

function modifiers(s, bare) {
  const items = [];
  for (let pos = 0; pos < s.length; pos = TOKEN.lastIndex) {
    TOKEN.lastIndex = pos;
    const m = TOKEN.exec(s);
    if (!m) return null;
    if (m[1] !== undefined) {
      const parts = m[1].split(',').map(p => p.trim());
      if (!parts.every(p => MODIFIER.test(p))) return null;
      items.push(...parts);
    } else if (m[2]) items.push(m[2]);
    else if (bare) items.push(m[3]);
    else return null;
  }
  return items;
}

// las que usa iReal y pychord no conoce
const EXTRA = { '+': '1 3 #5', '7sus': '1 4 5 b7', '9sus': '1 4 5 b7 9', '13sus': '1 4 5 b7 9 13',
  '7b9sus': '1 4 5 b7 b9', '7b13sus': '1 4 5 b7 b13', '7susadd3': '1 3 4 5 b7',
  '7alt': '1 3 #5 b7 #9', alt: '1 3 #5 b7 #9', mb6: '1 b3 5 b6', mmaj9: '1 b3 5 7 9' };

function intervalsOf(name) {
  if (Object.hasOwn(EXTRA, name)) return EXTRA[name].split(' ');
  if (Object.hasOwn(QUALITIES, name)) return QUALITIES[name].split(' ');
  for (let i = name.length - 1; i >= 0; i--) {
    const base = name.slice(0, i);
    if (!Object.hasOwn(QUALITIES, base)) continue;
    const items = modifiers(name.slice(i), i > 0);
    if (!items) continue;
    const omits = items.filter(x => /^(no|omit)/.test(x)).map(x => x.replace(/^(no|omit)/, ''));
    const others = items.filter(x => !/^(no|omit)/.test(x));
    const altered = others.filter(x => /^[b#]/.test(x)).map(degreeOf);
    let iv = QUALITIES[base].split(' ').filter(x => !altered.includes(degreeOf(x)));
    for (const x of others.map(x => x.replace(/^add/, ''))) if (!iv.includes(x)) iv.push(x);
    for (const d of omits) {
      const left = iv.filter(x => degreeOf(x) !== d);
      if (d === '1' || left.length === iv.length) throw new Error(`cannot omit degree ${d}`);
      iv = left;
    }
    if (iv.length < 2) break;
    return iv.sort((a, b) => semis(a) - semis(b));
  }
  throw new Error(`unknown quality "${name}"`);
}

/** Notas MIDI de un acorde en posición fundamental (octava 3). */
export function chordNotes(chord) {
  const NOTE = /^[A-G](b{0,2}|#{0,2})$/;
  const root = /^.(bb|##|b|#)?/.exec(chord)?.[0] ?? '';
  if (!NOTE.test(root)) throw new Error(`invalid note "${root}"`);
  let rest = chord.slice(root.length);
  const slashed = Object.keys(QUALITIES)
    .filter(q => q.includes('/') && (rest + '/').startsWith(q + '/'))
    .sort((a, b) => b.length - a.length)[0] ?? '';
  rest = rest.slice(slashed.length);
  const inversion = +(/\/(\d+)/.exec(rest)?.[1] ?? 0);
  rest = rest.replace(/\/\d+/g, '');
  const [quality, on] = splitBass(rest);
  if (rest.includes('/') && !NOTE.test(on)) throw new Error(`invalid note "${on}"`);

  let iv = intervalsOf(slashed + quality);
  for (let k = 0; k < Math.min(inversion, 24); k++) {
    const top = +degreeOf(iv.at(-1)), low = iv[0];
    let d = +degreeOf(low);
    while (d < top) d += 7;
    iv = [...iv.slice(1), low.replace(/\d+$/, d)];
  }
  const rootPc = notePc(root);
  let notes = iv.map(i => rootPc + semis(i));
  let letter = LETTERS[(LETTERS.indexOf(root[0]) + +degreeOf(iv[0]) - 1) % 7];
  if (on) {
    let b = notePc(on);
    notes = notes.filter(x => mod(x, 12) !== b);
    if (b > notes[0]) b -= 12;
    notes.unshift(b);
    letter = on[0];
  }
  if (notes[0] < 0) notes = notes.map(x => x + 12);
  // la octava la marca la letra: Cb está en la octava de su Do, no en la del Si que suena
  const acc = mod(notes[0] - PITCH[letter] + 6, 12) - 6;
  const octave = 3 + Math.floor(notes[0] / 12) - Math.floor((notes[0] - acc) / 12);
  return notes.map(x => x + 12 * octave + 12).sort((a, b) => a - b);
}

// ---------- voice leading ----------
function anchorBass(v) {          // la nota más grave, entre F2 y F3
  while (v[0] > 53) v = v.map(n => n - 12);
  while (v[0] < 41) v = v.map(n => n + 12);
  return v;
}

function smoothVoicing(v, prev) {
  if (!prev || prev.length !== v.length) return v;
  return anchorBass(v.map((note, i) => {
    let best = note;
    if (Math.abs(note - prev[i]) > 7)
      for (const c of [note + 12, note - 12])
        if (Math.abs(c - prev[i]) < Math.abs(best - prev[i]) && c >= 29 && c <= 65) best = c;
    return best;
  }).sort((a, b) => a - b));
}

/** Notas del acorde o, si no se conoce, de su comienzo más largo que sí (C7xyz -> C7). */
function nearestChord(name) {
  for (let s = name; ; s = s.slice(0, -1)) {
    try { return [chordNotes(s), s]; } catch (e) { if (s.length < 2) throw e; }
  }
}

/** Lo que suena: eventos en pulsos + orden real de los compases con repeticiones. */
export function perform(tune) {
  const beats = tune.sig[0], { order } = tune;
  const events = [], warnings = new Set();
  let prev = null, prevName = null;
  order.forEach((mz, k) => {
    const each = beats / mz.raw.length;
    mz.raw.forEach((raw, j) => {
      const last = events.at(-1);
      if (HOLD.has(raw)) { if (last) last.dur += each; return; }
      const ev = { time: k * beats + j * each, dur: each, notes: [] };
      events.push(ev);
      const name = raw === '%' || raw === '%%' ? prevName : raw;
      if (!name) return;
      try {
        const [notes, used] = nearestChord(name);
        if (used !== name) warnings.add(`${name} sounds as ${used}`);
        ev.notes = prev = smoothVoicing(anchorBass(notes), prev);
        prevName = name;
      } catch { warnings.add(`${name} has no sound`); }
    });
  });
  return { events, order: order.map(m => m.idx), beats, total: order.length * beats,
    bpm: /^\d+$/.test(tune.bpm) && +tune.bpm ? +tune.bpm : 120, warnings: [...warnings] };
}

export function toMidi(tune) {
  const PPQ = 960, { events, bpm } = perform(tune);
  const msgs = [];
  for (const { time, dur, notes } of events) for (const n of new Set(notes)) {
    msgs.push([Math.round(time * PPQ), 1, n], [Math.round((time + dur) * PPQ), 0, n]);
  }
  msgs.sort((a, b) => a[0] - b[0] || a[1] - b[1]);     // los note-off, antes que los note-on
  const varlen = n => {
    const out = [n & 127];
    while (n >>= 7) out.unshift((n & 127) | 128);
    return out;
  };
  const us = Math.min(0xffffff, Math.round(6e7 / bpm));
  const track = [0, 0xff, 0x51, 3, us >> 16, (us >> 8) & 255, us & 255, 0, 0xc0, 0];
  let now = 0;
  for (const [t, on, note] of msgs) {
    track.push(...varlen(t - now), on ? 0x90 : 0x80, note, on ? 100 : 0);
    now = t;
  }
  track.push(0, 0xff, 0x2f, 0);
  const u32 = n => [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255];
  return new Uint8Array([0x4d, 0x54, 0x68, 0x64, ...u32(6), 0, 0, 0, 1, PPQ >> 8, PPQ & 255,
    0x4d, 0x54, 0x72, 0x6b, ...u32(track.length), ...track]);
}

export function outName(tune, midi = false) {
  let name = [...(tune.title || 'song')].filter(c => /[\p{L}\p{N} _()[\]-]/u.test(c)).join('')
    .trim().replaceAll(' ', '_') || 'song';
  const key = tune.key.replaceAll('-', 'm');
  if (tune.degrees) name += midi && key ? ` (${key})` : ' (deg)';
  else if (tune.transposed) name += ` (${key})`;
  return name;
}
