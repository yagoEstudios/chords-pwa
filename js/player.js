// Reproductor con Web Audio: toca los mismos voicings que salen en el MIDI.
import { playChord, playClick, prepare } from './sounds.js';

const AHEAD = 1.5;     // segundos programados por adelantado (aguanta pestañas en segundo plano)
let ctx, run = null, clickGain = 0;

/** El metrónomo se programa siempre; esto solo cambia su volumen (0 = callado), y se nota al momento. */
export function setClick(gain) {
  clickGain = gain;
  run?.click.gain.setTargetAtTime(gain, ctx.currentTime, 0.005);
}

export function stop() {
  if (!run) return;
  const { timer, out, click, onStop } = run;
  run = null;
  clearInterval(timer);
  out.gain.setTargetAtTime(0, ctx.currentTime, 0.02);
  click.disconnect();
  setTimeout(() => out.disconnect(), 200);
  onStop();
}

/** song = perform(tune); from = compás (ya con repeticiones) en el que empezar. */
export function play(song, { from = 0, sound, loop, onBar, onStop }) {
  stop();
  ctx ??= new AudioContext();
  ctx.resume();
  prepare(ctx, sound, song.events.flatMap(e => e.notes));
  const out = ctx.createDynamicsCompressor(), vol = ctx.createGain();
  vol.connect(out).connect(ctx.destination);
  const click = ctx.createGain();
  click.gain.value = clickGain;
  click.connect(ctx.destination);
  const spb = 60 / song.bpm, length = song.total * spb;
  const me = run = { out: vol, click, onStop };
  let start = from * song.beats;                                 // pulso inicial de esta vuelta
  let zero = ctx.currentTime + 0.08 - start * spb;               // instante del pulso 0
  let next = song.events.findIndex(e => e.time + e.dur > start + 1e-6);
  if (next < 0) next = song.events.length;
  let bar = -1, beat = start;
  const first = zero;                                            // para contar pulsos sin reiniciar en cada vuelta

  const schedule = () => {
    const limit = ctx.currentTime + AHEAD;
    for (;;) {
      if (next >= song.events.length) {
        if (!loop() || zero + length > limit) break;
        zero += length; next = 0; start = 0;
      }
      const e = song.events[next], t = Math.max(e.time, start);
      if (zero + t * spb > limit) break;
      playChord(ctx, vol, sound, e.notes, zero + t * spb, (e.time + e.dur - t) * spb);
      next++;
    }
    for (let at; (at = first + beat * spb) < Math.min(limit, zero + length - 1e-3); beat++)
      playClick(ctx, click, beat % song.beats === 0, at);
    if (ctx.currentTime > zero + length) stop();
  };
  const frame = () => {
    if (run !== me) return;
    let pos = ctx.currentTime - zero;
    if (pos < 0 && start === 0 && bar > 0) pos += length;         // aún suena la vuelta anterior
    const k = Math.floor(Math.max(pos / spb, start) / song.beats + 1e-6);
    if (k !== bar && k >= 0 && k < song.order.length) onBar(bar = k);
    requestAnimationFrame(frame);
  };
  schedule();
  me.timer = setInterval(schedule, 200);
  frame();
}

export const isPlaying = () => !!run;
