import { parseTxt, injectField, perform, toMidi, outName, findIreal, parseIreal, parseMusicXml } from './core.js';
import { toPdf, toSvgs, glyphSvg } from './draw.js';
import { highlight } from './highlight.js';
import { play, stop, isPlaying, setClick } from './player.js';

const $ = id => document.getElementById(id);
const DEMO = `tune="Fujita"
artist="Lewis"
key="C"
sig="4/4"
bpm=200

= x2
Cmaj7 Bm7b5_E7 Am7 Gm7_C7
Fmaj7 Em7b5_A7 Dm7 Fm_F/G
`;
const store = {
  get: k => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* modo privado */ } },
};

const small = matchMedia('(max-width: 48rem), (max-height: 30rem)');
let tune = null, song = null, songs = [], bar = 0;

function status(msg = '', kind = '') {
  $('status').textContent = msg;
  $('status').className = 'status ' + kind;
}

/** En pantallas pequeñas se ve una cosa cada vez: 'sheet' o 'edit'. */
function view(name) {
  if (name === 'sheet') expand(false);
  document.body.dataset.view = name;
  for (const b of $('tabs').querySelectorAll('button[value]')) b.setAttribute('aria-pressed', b.value === name);
}

// ancho para el que se dibuja: el de la pantalla si es pequeña, 0 = hojas A4
const sheetWidth = () => small.matches ? innerWidth : 0;
let drawnWidth = 0;
const drawSheet = () => {
  drawnWidth = sheetWidth();
  $('sheet').innerHTML = tune ? toSvgs(tune, { width: drawnWidth, height: innerHeight - 150, hand: $('hand').checked }).join('')
    : '<p class="empty">Your chart will appear here.</p>';
};

/** Editor a toda la ventana, solo con el texto. */
function expand(on) {
  document.body.classList.toggle('wide', on);
  const b = $('expand');
  b.title = on ? 'Shrink editor (Esc)' : 'Expand editor';
  b.setAttribute('aria-label', on ? 'Shrink editor' : 'Expand editor');
  b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${
    on ? 'M20 10h-6V4M14 10l7-7M4 14h6v6M10 14l-7 7' : 'M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7'}"/></svg>`;
}

function playButton(playing) {
  $('play').innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${
    playing ? 'M6 6h12v12H6z' : 'M8 5l12 7-12 7z'}"/></svg><span>${playing ? 'Stop' : 'Play'}</span>`;
}

function progress(k = 0) {
  $('pos').textContent = k ? `${k} / ${song.order.length}` : '';
  $('player').style.setProperty('--progress', k ? k / song.order.length : 0);
}

/** El .txt tal y como se descarga: con el tono y los BPM de los campos ya puestos. */
function source() {
  let txt = $('text').value;
  const trans = $('trans').value.trim(), bpm = $('bpm').value.trim();
  if (trans) txt = injectField(txt, 'trans', trans);
  if (bpm) txt = injectField(txt, 'bpm', bpm);
  return txt;
}

function update() {
  stop();
  if (!linked) store.set('text', $('text').value);
  try {
    tune = parseTxt(source());
    song = perform(tune);
    $('tempo').value = $('bpm').placeholder = song.bpm;
    const warn = [...song.warnings];
    if (tune.failed) warn.unshift('Could not transpose: the song has no key');
    status(warn.join(' · '), 'warn');
  } catch (e) {
    tune = song = null;
    status(e.message, 'error');
  }
  drawSheet();
  for (const id of ['play', 'pdf', 'midi', 'txt', 'share', 'tempo', 'tap']) $(id).disabled = !tune;
}

function paint() {
  $('paint').innerHTML = highlight($('text').value);
  $('paint').scrollTop = $('text').scrollTop;
}

function setText(txt) {
  $('text').value = txt;
  paint();
  $('trans').value = $('bpm').value = '';
  update();
}

function setSongs(list) {
  songs = list;
  $('songs').hidden = list.length < 2;
  $('songs').replaceChildren(...list.map((s, i) => new Option(s.title || `Song ${i + 1}`, i)));
  if (!list.length) return;
  setText(list[0].txt);
  view('sheet');
}

function load(read) {
  unlink();
  try { setSongs(read()); } catch (e) { status(e.message, 'error'); }
}

async function getSong(file) {
  const r = await fetch('songs/' + encodeURIComponent(file));
  if (!r.ok) throw new Error(file);
  return r;
}

// Enlaces para compartir: #song=sunny si es de la lista y está tal cual; si no, #text= con la canción entera.
// Lo que llega por un enlace no pisa lo que había guardado hasta que se edita.
let linked = false, picked = {};
function unlink() {
  linked = false;
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
}
async function openLink() {
  const [, kind, value] = /^#(song|text)=(.+)/.exec(location.hash) ?? [];
  if (!kind) return;
  try {
    let txt;
    if (kind === 'song') {
      const file = decodeURIComponent(value) + '.txt';
      txt = await (await getSong(file)).text();
      picked = { file, txt };
    } else txt = new TextDecoder().decode(Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)));
    linked = true;
    setSongs([{ txt }]);
  } catch { status('This link does not work.', 'error'); }
}
function shareLink() {
  const txt = source(), same = s => s.replace(/\r/g, '').trim();
  const hash = picked.file && same(txt) === same(picked.txt)
    ? 'song=' + encodeURIComponent(picked.file.replace(/\.txt$/, ''))
    : 'text=' + btoa(Array.from(new TextEncoder().encode(txt), b => String.fromCharCode(b)).join(''))
      .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return location.origin + location.pathname + '#' + hash;
}
async function share() {
  const url = shareLink();
  try {
    if (small.matches && navigator.share) await navigator.share({ title: tune.title || 'Chords', url });
    else {
      await navigator.clipboard.writeText(url);
      status('Link copied');
    }
  } catch (e) { if (e.name !== 'AbortError') prompt('Copy this link:', url); }
}

// sin mayúsculas ni acentos
const plain = s => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
function search() {
  const words = plain($('search').value).split(/\s+/);
  for (const b of $('list').children) b.hidden = !words.every(w => plain(b.textContent).includes(w));
}

/** Lista de songs/index.json (la escribe .githooks/pre-commit); cada canción se descarga al elegirla. */
async function openLibrary() {
  $('search').value = '';
  $('library').showModal();
  if (!small.matches) $('search').focus();                       // en el móvil taparía la lista con el teclado
  try {
    const list = await (await getSong('index.json')).json();
    $('list').replaceChildren(...list.map(s => {
      const b = document.createElement('button'), artist = document.createElement('small');
      artist.textContent = s.artist;
      b.append(s.title, artist);
      b.onclick = async () => {
        $('library').close();
        try {
          const txt = await (await getSong(s.file)).text();
          picked = { file: s.file, txt };
          load(() => [{ txt }]);
        } catch (e) { status(`Could not load the song (${e.message}).`, 'error'); }
      };
      return b;
    }));
    search();
  } catch (e) { $('list').textContent = `Could not load the songs (${e.message}).`; }
}

async function openFile(file) {
  if (!file) return;
  const text = await file.text();
  if (/\.(musicxml|xml)$/i.test(file.name)) load(() => [parseMusicXml(text, file.name)]);
  else {
    const link = findIreal(text);
    load(() => link ? parseIreal(link) : [{ title: file.name, txt: text }]);
  }
}

function download(data, name, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

function start(from = 0) {
  view('sheet');
  play(song, {
    from,
    sound: $('sound').value,
    loop: () => $('loop').checked,
    onBar: k => {
      bar = k;
      $('sheet').querySelector('.bar.on')?.classList.remove('on');
      const el = $('sheet').querySelector(`.bar[data-i="${song.order[k]}"]`);
      el.classList.add('on');
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      progress(k + 1);
    },
    onStop: () => {
      playButton(false);
      progress();
      $('sheet').querySelector('.bar.on')?.classList.remove('on');
    },
  });
  playButton(true);                                              // después: play() para lo anterior
}

$('text').addEventListener('input', () => { unlink(); paint(); });
$('text').addEventListener('scroll', () => { $('paint').scrollTop = $('text').scrollTop; });
let timer;
for (const id of ['text', 'trans', 'bpm']) $(id).addEventListener('input', () => {
  clearTimeout(timer);
  const link = id === 'text' && findIreal($('text').value);
  if (link) { load(() => parseIreal(link)); return; }
  timer = setTimeout(update, 150);
});
// el slider cambia el número al arrastrar y la canción al soltar, sin cortarla si está sonando
$('tempo').addEventListener('input', () => { $('bpm').value = $('tempo').value; });
$('tempo').addEventListener('change', applyTempo);
function applyTempo() {
  const playing = isPlaying(), shown = document.body.dataset.view;
  update();
  if (playing) { start(bar); view(shown); }
}
// tap: media de los últimos 8 intervalos; tras 2 s sin tocar se empieza de nuevo
let taps = [];
function tap(e) {
  if (e.timeStamp - taps.at(-1) > 2000) taps = [];
  taps = [...taps, e.timeStamp].slice(-9);
  if (taps.length < 2) return;
  const bpm = Math.round(60000 * (taps.length - 1) / (taps.at(-1) - taps[0]));
  $('bpm').value = $('tempo').value = Math.min(300, Math.max(40, bpm));
  clearTimeout(timer);
  if (isPlaying()) timer = setTimeout(applyTempo, 1000);         // sonando, al terminar de tocar
  else update();
}
$('tap').addEventListener('pointerdown', tap);                   // al pulsar, no al soltar: más exacto
$('tap').addEventListener('click', e => { if (!e.detail) tap(e); });     // teclado
// pegar un enlace sustituye todo el texto, esté donde esté el cursor
$('text').addEventListener('paste', e => {
  const link = findIreal(e.clipboardData.getData('text'));
  if (!link) return;
  e.preventDefault();
  load(() => parseIreal(link));
});
$('file').addEventListener('change', e => { openFile(e.target.files[0]); e.target.value = ''; });
for (const b of document.querySelectorAll('.pick')) b.addEventListener('click', openLibrary);
$('closeLibrary').addEventListener('click', () => $('library').close());
$('library').addEventListener('click', e => { if (e.target === $('library')) $('library').close(); });
$('search').addEventListener('input', search);
$('search').addEventListener('keydown', e => { if (e.key === 'Enter') $('list').querySelector('button:not([hidden])')?.click(); });
$('share').addEventListener('click', share);
addEventListener('hashchange', openLink);
$('clear').addEventListener('click', () => { unlink(); setSongs([]); setText(''); $('text').focus(); });
$('songs').addEventListener('change', e => { setText(songs[e.target.value].txt); view('sheet'); });
$('expand').addEventListener('click', () => {
  const on = !document.body.classList.contains('wide');
  if (on && small.matches) stop();                               // ahí se esconde el botón de parar
  expand(on);
  if (on) $('text').focus();
});
addEventListener('keydown', e => { if (e.key === 'Escape' && !$('library').open) expand(false); });
let font = 16;
function setFont(px) {
  const min = small.matches ? 16 : 12;                           // con menos de 16, iOS hace zoom al escribir
  font = Math.min(40, Math.max(min, px));
  $('text').parentElement.style.setProperty('--font', font + 'px');
  $('smaller').disabled = font <= min;
  $('bigger').disabled = font >= 40;
  store.set('font', font);
}
setFont(parseInt(store.get('font')) || 16);
$('smaller').addEventListener('click', () => setFont(font - 2));
$('bigger').addEventListener('click', () => setFont(font + 2));
$('tabs').addEventListener('click', e => { if (e.target.matches('button[value]')) view(e.target.value); });
addEventListener('resize', () => {                               // girar el móvil, no abrir el teclado
  if (sheetWidth() !== drawnWidth) { stop(); drawSheet(); }
});
$('play').addEventListener('click', () => isPlaying() ? stop() : start());
$('sheet').addEventListener('click', e => {
  const k = song?.order.indexOf(+(e.target.dataset.i ?? -1)) ?? -1;
  if (k >= 0) start(k);
});
$('pdf').addEventListener('click', async () => {
  const song = tune;
  let font;
  if ($('hand').checked) try {
    const r = await fetch('fonts/hand-pdf.z');
    if (!r.ok) throw new Error(r.status);
    font = new Uint8Array(await r.arrayBuffer());
  } catch { status('Could not load the hand-cut letters: the PDF uses the standard ones.', 'warn'); }
  download(toPdf(song, font), outName(song) + '.pdf', 'application/pdf');
});
$('midi').addEventListener('click', () => download(toMidi(tune), outName(tune, true) + '.mid', 'audio/midi'));
$('txt').addEventListener('click', () =>
  download(source(), outName({ ...tune, degrees: false, transposed: false }) + '.txt', 'text/plain'));
$('sound').value = store.get('sound') || 'piano';
$('sound').addEventListener('change', () => {
  store.set('sound', $('sound').value);
  if (isPlaying()) start(bar);
});

function setTheme(name) {
  document.documentElement.dataset.theme = name;
  document.querySelector('meta[name=theme-color]').content =
    getComputedStyle(document.documentElement).getPropertyValue('--surface').trim();
}
// letra y colores van en la barra de abajo; en el móvil no caben: los colores suben junto a las
// pestañas y la letra, que ahí solo cambia el PDF, se queda al lado de su botón
// (y el tempo, al revés: en el móvil va con el editor)
function placeLooks() {
  const tempo = $('tempo').parentElement;
  if (small.matches) { $('pdf').before($('letters')); $('tabs').append($('theme')); document.querySelector('.fields').append(tempo); }
  else { $('player').append($('letters'), $('theme')); $('pos').before(tempo); }
}
placeLooks();
small.addEventListener('change', placeLooks);
$('theme').value = document.documentElement.dataset.theme;
setTheme($('theme').value);
$('theme').addEventListener('change', () => {
  store.set('theme', $('theme').value);
  setTheme($('theme').value);
});
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => {
  if (!e.dataTransfer.files.length) return;
  e.preventDefault();
  openFile(e.dataTransfer.files[0]);
});

for (const id of ['click', 'hand']) {
  $(id).checked = store.get(id) === '1';
  $(id).addEventListener('change', () => store.set(id, $(id).checked ? '1' : '0'));
}

// volumen del click: se arrastra arriba o abajo; doble click vuelve al normal
const knob = $('clickVolume'), NORMAL = 0.65;
let volume = NORMAL;
function setVolume(v) {
  volume = Math.min(1, Math.max(0, v));
  knob.style.setProperty('--v', volume);
  knob.setAttribute('aria-valuenow', Math.round(volume * 100));
  setClick($('click').checked ? volume * volume * 0.8 : 0);      // la misma curva que looper_app
  store.set('volume', volume);
}
setVolume(parseFloat(store.get('volume') ?? NORMAL) || 0);
$('click').addEventListener('change', () => setVolume(volume));
let grab = 0;                                                    // x - y del último punto del arrastre
knob.addEventListener('pointerdown', e => { knob.setPointerCapture(e.pointerId); grab = e.clientX - e.clientY; });
knob.addEventListener('pointermove', e => {
  if (!knob.hasPointerCapture(e.pointerId)) return;
  const at = e.clientX - e.clientY;
  setVolume(volume + (at - grab) / 150);
  grab = at;
});
knob.addEventListener('dblclick', () => setVolume(NORMAL));
knob.addEventListener('wheel', e => { e.preventDefault(); setVolume(volume - Math.sign(e.deltaY) * 0.05); });
knob.addEventListener('keydown', e => {
  const step = { ArrowUp: 0.05, ArrowRight: 0.05, ArrowDown: -0.05, ArrowLeft: -0.05 }[e.key];
  if (step) { e.preventDefault(); setVolume(volume + step); }
});
$('hand').addEventListener('change', () => { stop(); drawSheet(); });
$('logo').innerHTML = ['ii', 'V', 'I'].map(glyphSvg).join('');
view('sheet');
playButton(false);
$('text').value = store.get('text') || DEMO;
paint();
update();
openLink();
navigator.serviceWorker?.register('sw.js');
