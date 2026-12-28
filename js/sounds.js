// Instrumentos sintetizados, sin muestras. Cada nota se calcula una vez y se guarda.
const SECONDS = 4, RATE = 24000, TAU = 2 * Math.PI;

/** Suma armónicos [frecuencia, amplitud, caída por segundo] (oscilador recursivo: rápido). */
function addPartials(out, rate, partials) {
  for (const [f, amp, decay] of partials) {
    const w = TAU * f / rate, k = Math.exp(-decay / rate), c = 2 * Math.cos(w) * k, k2 = k * k;
    const end = Math.min(out.length, 8 * rate / decay);          // a partir de ahí no se oye
    let a = 0, b = amp * Math.sin(w) * k;
    for (let i = 0; i < end; i++) {
      out[i] += a;
      [a, b] = [b, c * b - k2 * a];
    }
  }
}

const RENDER = {
  piano(out, rate, f) {
    const partials = [];
    for (let n = 1; n <= 16; n++) {
      const fn = n * f * Math.sqrt(1 + 0.0004 * n * n);          // cuerdas algo inarmónicas
      if (fn > 9000) break;
      const amp = Math.abs(Math.sin(Math.PI * n / 7.3)) / n ** 1.1;
      const decay = (0.5 + f / 450) * (1 + 0.3 * n);
      partials.push([fn, amp * 0.65, decay * 3], [fn, amp * 0.35, decay * 0.8]);
    }
    addPartials(out, rate, partials);
  },
  electric(out, rate, f) {
    for (let i = 0; i < out.length; i++) {
      const t = i / rate, p = TAU * f * t;
      out[i] = Math.exp(-1.3 * t) * Math.sin(p + 1.1 * Math.exp(-4 * t) * Math.sin(p)) +
        0.12 * Math.exp(-14 * t) * Math.sin(7 * p);
    }
  },
  guitar(out, rate, f) {                                         // cuerda pulsada (Karplus-Strong)
    const period = rate / f - 0.5, len = Math.floor(period), w = period - len;
    const loss = 0.001 ** (1 / (f * 3.2));                       // -60 dB en unos 3 s
    let soft = 0, last = 0;
    for (let i = 0; i < out.length; i++) {
      let x = 0;
      if (i <= len) x = soft += 0.45 * (Math.random() * 2 - 1 - soft);     // púa blanda
      else x = (1 - w) * out[i - len] + w * out[i - len - 1];
      out[i] = i <= len ? x : loss * 0.5 * (x + last);
      last = x;
    }
  },
};

/** Muestras de una nota, con el pico a 1 y sin chasquido al empezar ni al acabar. */
export function renderNote(sound, midi, rate) {
  const out = new Float32Array(Math.round(SECONDS * rate));
  RENDER[sound](out, rate, 440 * 2 ** ((midi - 69) / 12));
  const peak = out.reduce((m, v) => Math.max(m, Math.abs(v)), 1e-9);
  const fadeIn = rate * 0.002, fadeOut = rate * 0.3;
  for (let i = 0; i < out.length; i++)
    out[i] *= Math.min(1, i / fadeIn, (out.length - i) / fadeOut) / peak;
  return out;
}

const cache = new Map();
function buffer(ctx, sound, midi) {
  const key = sound + midi;
  if (!cache.has(key)) {
    const data = renderNote(sound, midi, RATE);
    const buf = ctx.createBuffer(1, data.length, RATE);
    buf.copyToChannel(data, 0);
    cache.set(key, buf);
  }
  return cache.get(key);
}

/** Calcula de antemano las notas que hagan falta, para no retrasar la música. */
export function prepare(ctx, sound, notes) {
  if (RENDER[sound]) for (const n of new Set(notes)) buffer(ctx, sound, n);
}

/** Notas que se mantienen: lista de [onda, armónico, volumen]. */
const HELD = {
  organ: [['sine', 1, 0.5], ['sine', 2, 0.35], ['sine', 3, 0.15], ['sine', 4, 0.12]],
  synth: [['triangle', 1, 1], ['sine', 2, 0.25]],
};

/** Click de metrónomo, como el de looper_app: un seno que se apaga en 12 ms; más agudo en el 1. */
export function playClick(ctx, out, first, at) {
  const key = first ? 'click1' : 'click';
  if (!cache.has(key)) {
    const rate = 44100, buf = ctx.createBuffer(1, Math.round(rate * 0.11), rate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++)
      d[i] = Math.exp(-i / (0.012 * rate)) * Math.sin(TAU * (first ? 1760 : 1174.7) * i / rate);
    cache.set(key, buf);
  }
  const src = ctx.createBufferSource();
  src.buffer = cache.get(key);
  src.connect(out);
  src.start(at);
}

export function playChord(ctx, out, sound, notes, at, dur) {
  notes.forEach((midi, i) => {
    const env = ctx.createGain(), g = env.gain, end = at + dur;
    env.connect(out);
    if (HELD[sound]) {
      g.setValueAtTime(0, at);
      g.linearRampToValueAtTime(sound === 'organ' ? 0.11 : 0.16, at + 0.012);
      if (sound === 'synth') g.setTargetAtTime(0.05, at + 0.012, 0.5);
      for (const [type, ratio, level] of HELD[sound]) {
        const osc = ctx.createOscillator(), lv = ctx.createGain();
        osc.type = type;
        osc.frequency.value = 440 * 2 ** ((midi - 69) / 12) * ratio;
        lv.gain.value = level;
        osc.connect(lv).connect(env);
        osc.start(at);
        osc.stop(end + 0.15);
      }
    } else {
      const src = ctx.createBufferSource();
      src.buffer = buffer(ctx, sound, midi);
      src.connect(env);
      g.setValueAtTime(0.2, at);
      src.start(at + (sound === 'guitar' ? i * 0.014 : 0));      // la guitarra rasguea
      src.stop(end + 0.15);
    }
    // se apaga justo antes del siguiente acorde, para que no se pisen
    g.setTargetAtTime(0, Math.max(at + 0.03, end - 0.07), 0.025);
  });
}
