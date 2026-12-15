/* Band: strumenti campionati veri (smplr) al posto degli oscillatori.
 * Modulo ES: carica pianoforte, drum machine, basso e piano elettrico e li offre al motore
 * di music.js come "kit" (groove.kit). I campioni arrivano dalla rete al primo uso.
 */
import { SplendidGrandPiano, DrumMachine, Soundfont, Reverb } from '../vendor/smplr.mjs';

const DD = window.DD;
const ctx = DD.music.ctx();
const band = { ready: false, status: 'caricamento strumenti…', error: null };
DD.band = band;

const reverb = Reverb(ctx);
const piano = SplendidGrandPiano(ctx, { decayTime: 0.35, volume: 96 });
const drums = DrumMachine(ctx, { instrument: 'TR-808', volume: 100 });
const bass = Soundfont(ctx, { instrument: 'electric_bass_finger', volume: 95 });
const pad = Soundfont(ctx, { instrument: 'electric_piano_1', volume: 85 });
piano.output.addEffect('reverb', reverb, 0.18);
pad.output.addEffect('reverb', reverb, 0.3);

const midi = (semi) => 60 + semi; // i semitoni del motore sono relativi a Do4 = MIDI 60
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

const kit = {
  /** Nota del tasto: pianoforte, velocità legata al volume richiesto. */
  key(t, semi, vol = 0.22) {
    piano.start({ note: midi(semi), time: t, velocity: clamp(Math.round(50 + vol * 165), 40, 92), duration: 1.4 });
  },
  pad(t, chord, dur, vol = 0.06) {
    chord.tones.forEach((s, i) => pad.start({ note: midi(s) - 12, time: t + i * 0.012, duration: Math.max(0.3, dur - 0.05), velocity: clamp(Math.round(55 + vol * 300), 45, 85) }));
  },
  bass(t, semi, dur, vol = 0.16) {
    bass.start({ note: midi(semi) - 24, time: t, duration: Math.max(0.15, dur), velocity: clamp(Math.round(60 + vol * 200), 50, 100) });
  },
  kick(t, vol = 0.3) { drums.start({ note: 'kick', time: t, velocity: clamp(Math.round(vol * 300), 60, 120) }); },
  snare(t, vol = 0.12) { drums.start({ note: 'snare', time: t, velocity: clamp(Math.round(vol * 700), 50, 110) }); },
  hat(t, vol = 0.03, open = false) { drums.start({ note: open ? 'hihat-open' : 'hihat-close', time: t, velocity: clamp(Math.round(vol * 1800), 30, 100) }); },
  clap(t, vol = 0.1) { drums.start({ note: 'clap', time: t, velocity: clamp(Math.round(vol * 700), 50, 110) }); },
};

Promise.all([piano.ready, drums.ready, bass.ready, pad.ready])
  .then(() => {
    band.ready = true;
    band.status = 'strumenti pronti';
    DD.music.groove.kit = kit;
    document.dispatchEvent(new CustomEvent('band-ready'));
  })
  .catch((err) => {
    band.error = String(err);
    band.status = 'strumenti non caricati (serve internet per i campioni)';
    document.dispatchEvent(new CustomEvent('band-error', { detail: band.error }));
  });
