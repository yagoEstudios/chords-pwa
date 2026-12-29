import { parseTxt, injectField, perform, toMidi, outName, findIreal, parseIreal, parseMusicXml } from './core.js';
import { toPdf, toSvgs, glyphSvg } from './draw.js';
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
  store.set('text', $('text').value);
  try {
    tune = parseTxt(source());
    song = perform(tune);
    const warn = [...song.warnings];
    if (tune.failed) warn.unshift('Could not transpose: the song has no key');
    status(warn.join(' · '), 'warn');
  } catch (e) {
    tune = song = null;
    status(e.message, 'error');
  }
  drawSheet();
  for (const id of ['play', 'pdf', 'midi', 'txt']) $(id).disabled = !tune;
}

function setText(txt) {
  $('text').value = txt;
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
  try { setSongs(read()); } catch (e) { status(e.message, 'error'); }
}

/** Lista de songs/index.json (la escribe .githooks/pre-commit); cada canción se descarga al elegirla. */
async function openLibrary() {
  $('library').showModal();
  try {
    const get = async f => {
      const r = await fetch('songs/' + f);
      if (!r.ok) throw new Error(f);
      return r;
    };
    const list = await (await get('index.json')).json();
    $('list').replaceChildren(...list.map(s => {
      const b = document.createElement('button'), artist = document.createElement('small');
      artist.textContent = s.artist;
      b.append(s.title, artist);
      b.onclick = async () => {
        $('library').close();
        try {
          const txt = await (await get(encodeURIComponent(s.file))).text();
          load(() => [{ txt }]);
        } catch (e) { status(`Could not load the song (${e.message}).`, 'error'); }
      };
      return b;
    }));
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

let timer;
for (const id of ['text', 'trans', 'bpm']) $(id).addEventListener('input', () => {
  clearTimeout(timer);
  const link = id === 'text' && findIreal($('text').value);
  if (link) { load(() => parseIreal(link)); return; }
  timer = setTimeout(update, 150);
});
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
$('clear').addEventListener('click', () => { setSongs([]); setText(''); $('text').focus(); });
$('songs').addEventListener('change', e => { setText(songs[e.target.value].txt); view('sheet'); });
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
function placeLooks() {
  if (small.matches) { $('pdf').before($('letters')); $('tabs').append($('theme')); }
  else $('player').append($('letters'), $('theme'));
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
update();
navigator.serviceWorker?.register('sw.js');
