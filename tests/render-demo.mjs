// "Orecchie" minime: renderizza offline un esercizio con strumenti veri (smplr) e misura i livelli.
// Scrive audio/demo/<nome>.wav (ignorato da git) e stampa picco/RMS per strato, per capire se satura o se la base copre il piano.
// Uso: node tests/render-demo.mjs [porta] ["testo da suonare"] [bpm] [livello 0-3]
import { chromium, launchOptions } from './pw.mjs';
import { writeFileSync, mkdirSync } from 'node:fs';
const PORT = process.argv[2] || '8800';
const TEXT = process.argv[3] || 'il gatto dorme sul divano tutto il giorno. domani andiamo al mare con gli amici.';
const BPM = Number(process.argv[4] || 90);
const LEVEL = Number(process.argv[5] || 3);

const b = await chromium.launch(launchOptions());
const p = await b.newPage();
const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.goto(`http://localhost:${PORT}/`);
await p.waitForFunction(() => window.DD.band && (window.DD.band.ready || window.DD.band.error), null, { timeout: 60000 });

const result = await p.evaluate(async ({ text, bpm, level }) => {
  const { SplendidGrandPiano, DrumMachine, Soundfont, Reverb, renderOffline } = await import('../vendor/smplr.mjs');
  const M = window.DD.music;
  const comp = M.composeFor(text);
  const s = 60 / bpm / 2;                 // un carattere = un ottavo
  const bars = Math.ceil(comp.semis.length / M.CHARS_PER_BAR);
  const duration = bars * 8 * s + 2;
  // rendering separato per strato, per misurare chi copre chi
  const render = async (which) => {
    const out = await renderOffline(async (ctx) => {
      const reverb = Reverb(ctx);
      const piano = SplendidGrandPiano(ctx, { decayTime: 0.35, volume: 96 });
      const drums = DrumMachine(ctx, { instrument: 'TR-808', volume: 100 });
      const bass = Soundfont(ctx, { instrument: 'electric_bass_finger', volume: 95 });
      const pad = Soundfont(ctx, { instrument: 'electric_piano_1', volume: 85 });
      piano.output.addEffect('reverb', reverb, 0.18); pad.output.addEffect('reverb', reverb, 0.3);
      await Promise.all([piano.ready, drums.ready, bass.ready, pad.ready]);
      const t0 = 0.1;
      for (let bar = 0; bar < bars; bar++) {
        const chord = M.PROG[bar % M.PROG.length];
        const tb = t0 + bar * 8 * s;
        if (which.has('pad')) chord.tones.forEach((semi, i) => pad.start({ note: 60 + semi - 12, time: tb + i * 0.012, duration: 8 * s - 0.05, velocity: 73 }));
        for (let step = 0; step < 16; step++) {
          const t = tb + step * s / 2;
          if (which.has('bass') && level >= 1 && (step === 0 || step === 8)) bass.start({ note: 60 + chord.root - 24, time: t, duration: 6 * s / 2, velocity: 92 });
          if (which.has('bass') && level >= 2 && (step === 6 || step === 14)) bass.start({ note: 60 + chord.root - 24 + (step === 14 ? 7 : 0), time: t, duration: s, velocity: 84 });
          if (which.has('drums') && level >= 2 && step % 2 === 0) drums.start({ note: 'hihat-close', time: t, velocity: step % 4 === 0 ? 90 : 54 });
          if (which.has('drums') && level >= 2 && step === 0) drums.start({ note: 'kick', time: t, velocity: 75 });
          if (which.has('drums') && level >= 3 && step === 8) drums.start({ note: 'kick', time: t, velocity: 90 });
          if (which.has('drums') && level >= 3 && (step === 4 || step === 12)) drums.start({ note: 'snare', time: t, velocity: 84 });
          if (which.has('drums') && level >= 3 && step % 2 === 1) drums.start({ note: step === 15 ? 'hihat-open' : 'hihat-close', time: t, velocity: 36 });
        }
      }
      if (which.has('piano')) comp.semis.forEach((semi, i) => { if (semi !== null) piano.start({ note: 60 + semi, time: t0 + i * s, velocity: 86, duration: 1.4 }); });
    }, { duration, sampleRate: 44100 });
    const buf = out.audioBuffer;
    const ch = buf.getChannelData(0);
    let peak = 0, sum = 0;
    for (let i = 0; i < ch.length; i++) { const v = Math.abs(ch[i]); if (v > peak) peak = v; sum += ch[i] * ch[i]; }
    const rms = Math.sqrt(sum / ch.length);
    return { peak, rms, db: 20 * Math.log10(rms || 1e-9), wav: which.size === 4 ? Array.from(new Uint8Array(await out.toWav16().arrayBuffer())) : null };
  };
  const all = await render(new Set(['piano', 'pad', 'bass', 'drums']));
  const piano = await render(new Set(['piano']));
  const base = await render(new Set(['pad', 'bass', 'drums']));
  return { duration, all: { peak: all.peak, db: all.db }, piano: { peak: piano.peak, db: piano.db }, base: { peak: base.peak, db: base.db }, wav: all.wav };
}, { text: TEXT, bpm: BPM, level: LEVEL });

mkdirSync('audio/demo', { recursive: true });
const name = `demo-${BPM}bpm-L${LEVEL}.wav`;
writeFileSync(`audio/demo/${name}`, Buffer.from(result.wav));
const f = (x) => `picco ${x.peak.toFixed(2)} · ${x.db.toFixed(1)} dB RMS`;
console.log(`durata ${result.duration.toFixed(1)} s → audio/demo/${name}`);
console.log('tutto  :', f(result.all), result.all.peak >= 0.99 ? '⚠️ SATURA' : 'ok');
console.log('piano  :', f(result.piano));
console.log('base   :', f(result.base), '→ piano − base =', (result.piano.db - result.base.db).toFixed(1), 'dB');
if (errs.length) console.log('errors', errs);
await b.close();
