// Misure di apprendimento di Suona (js/suona/metrics.js) su brani costruiti a mano, più il catalogo vero.
// Uso: node --test tests/metrics.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const M = require('../js/suona/metrics.js');
const { SONGS } = require('../js/suona/songs.js');
const core = require('../js/suona/core.js');

const q = (midi = 60) => ({ midi, beats: 1 });
const notes = (text, beats) => Array.from(text).map((_, i) => ({ midi: 60, beats: Array.isArray(beats) ? beats[i] : beats }));
const song = (phrases, extra = {}) => ({ id: 'x', bpm: 60, level: 1, phrases: phrases.map(([text, b]) => ({ text, notes: notes(text, b) })), ...extra });

test('velocità: note al secondo, parole al minuto = caratteri al minuto / 5, tempo dato', () => {
  const s = song([['fjfj fjfj', 1]]);                  // 9 quarti a 60 = una nota al secondo
  const m = M.metrics(s);
  assert.equal(m.notesPerSec, 1);
  assert.equal(m.wpm, 12);
  assert.equal(m.seconds, 9);
  const fast = M.metrics(s, { bpm: 120 });
  assert.equal(fast.notesPerSec, 2);
  assert.equal(fast.wpm, 24);
  assert.equal(fast.bpm, 120);
});

test('raffica più fitta: finestra di 8 note (e di 4) sulle note più corte', () => {
  // 4 quarti, 8 crome, 4 quarti: la media è più bassa della raffica
  const b = [1, 1, 1, 1, ...Array(8).fill(0.5), 1, 1, 1, 1];
  const s = song([['fjfjfjfjfjfjfjfj', b]], { bpm: 60 });
  const m = M.metrics(s);
  assert.equal(m.peakWpm, 24);                         // 8 crome in 4 secondi = 2 al secondo = 24 wpm
  assert.equal(m.peakWpm4, 24);
  assert.ok(m.wpm < m.peakWpm);
  // quattro semicrome di fila: la finestra di 4 vede la raffica, quella di 8 la diluisce
  const s4 = song([['fjfjfjfj', [1, 1, 0.25, 0.25, 0.25, 0.25, 1, 1]]]);
  assert.equal(M.metrics(s4).peakWpm4, 48);
  assert.ok(M.metrics(s4).peakWpm < 48);
});

test('respiri: note da almeno 2 battiti o con rest di almeno 1', () => {
  const s = song([['fjfj', [1, 1, 2, 1]]]);
  assert.equal(M.metrics(s).breathShare, 0.25);
  s.phrases[0].notes[3] = { midi: 60, beats: 1.5, rest: 1 };
  assert.equal(M.metrics(s).breathShare, 0.5);
});

test('caratteri: maiuscole, cifre, punteggiatura, caratteri e lettere diverse', () => {
  const a = M.metrics(song([['fjfj dkdk', 1]]));
  assert.deepEqual([a.hasCaps, a.hasDigits, a.hasPunct, a.distinctChars, a.distinctLetters], [false, false, false, 4, 4]);
  const b = M.metrics(song([['Ciao, 2027!', 1]]));
  assert.deepEqual([b.hasCaps, b.hasDigits, b.hasPunct], [true, true, true]);
  assert.equal(M.metrics(song([['perché sì', 1]])).hasPunct, true, 'accentate come punteggiatura (tasti scomodi)');
});

test('dita e mani: alternanza e stesso dito su tasti diversi', () => {
  assert.equal(M.fingerOf('f'), 'li');
  assert.equal(M.fingerOf('G'), 'li');
  assert.equal(M.fingerOf('ò'), 'rp');
  assert.equal(M.handOf('k'), 'r');
  const alt = M.metrics(song([['fjfjfjfj', 1]]));
  assert.equal(alt.handAlternation, 1);
  assert.equal(alt.sameFingerRate, 0);
  // «frfrfrfr»: sempre l'indice sinistro su tasti diversi, nessuna alternanza
  const same = M.metrics(song([['frfrfrfr', 1]]));
  assert.equal(same.handAlternation, 0);
  assert.equal(same.sameFingerRate, 1);
  assert.ok(same.difficulty > alt.difficulty);
  // lo Spazio (pollice) interrompe la coppia
  assert.equal(M.metrics(song([['fr fr fr', 1]])).sameFingerRate, 1);
});

test('difficoltà e livello: dalla fila di casa a tutta la tastiera', () => {
  const home = M.metrics(song([['fjfj dkdk', 1]]));
  const words = M.metrics(song([['la volpe salta sul muro', 1]]));
  const caps = M.metrics(song([['Ciao, come va? Bene!', 1]]));
  const digits = M.metrics(song([['Nel 1979, a Dresda: 24.', 1]]));
  assert.ok(home.difficulty < words.difficulty && words.difficulty < caps.difficulty && caps.difficulty < digits.difficulty);
  assert.equal(home.suggestedLevel, 1);
  assert.ok(words.suggestedLevel >= 2 && words.suggestedLevel <= 5);
  assert.equal(caps.suggestedLevel, 6);
  assert.equal(digits.suggestedLevel, 7);
  for (const m of [home, words, caps, digits]) assert.ok(m.difficulty >= 0 && m.difficulty <= 100);
});

test('tempo consigliato: la raffica sta sotto il tetto del livello, a passi di 5, fra 25 e 100', () => {
  const s = song([['fjfjfjfjfjfjfjfj', 0.5]], { bpm: 120, level: 1 });   // 4 note al secondo = 48 wpm
  const m = M.metrics(s);
  assert.equal(m.peakWpm, 48);
  const cap = M.THRESHOLDS.PEAK_WPM[0];
  assert.equal(m.recommendedPct, Math.floor((cap / 48) * 100 / 5) * 5);   // 20/48 → 41% → 40
  assert.ok(M.metrics(s, { bpm: Math.round(120 * m.recommendedPct / 100) }).peakWpm <= cap);
  // brano già lento: si parte al 100%
  assert.equal(M.metrics(song([['fjfj', 2]], { bpm: 60 })).recommendedPct, 100);
  // livello più alto = tetto più alto = percentuale più alta
  assert.ok(M.metrics({ ...s, level: 7 }).recommendedPct > m.recommendedPct);
  // mai sotto il minimo di note al secondo: un brano lentissimo non scende sotto MIN_NOTES_PER_SEC
  const slowPeak = M.recommendedPctFor(400, 1, 1);
  assert.equal(slowPeak, 80, 'il minimo di 0,8 note al secondo vince sul tetto');
  assert.equal(M.recommendedPctFor(10000, 10, 1), 25, 'mai sotto il 25%');
  assert.equal(M.MIN_NOTES_PER_SEC, 0.8);
});

test('tempo consigliato: sempre riferito al tempo originale del brano, qualunque bpm si misuri', () => {
  const can = SONGS.find((x) => x.id === 'can-can');
  const pct = M.metrics(can).recommendedPct;
  for (const bpm of [40, 75, 150, 200]) assert.equal(M.metrics(can, { bpm }).recommendedPct, pct, `bpm ${bpm}`);
  // le altre misure invece seguono il bpm dato
  assert.ok(Math.abs(M.metrics(can, { bpm: 75 }).wpm * 2 - M.metrics(can).wpm) < 0.2);
  // applicato al tempo del brano, la raffica resta sotto il tetto del livello
  assert.ok(M.metrics(can, { bpm: can.bpm * pct / 100 }).peakWpm <= M.THRESHOLDS.PEAK_WPM[can.level - 1]);
});

test('file della tastiera IT: apostrofo, ? e ì sulla fila delle cifre, anche con Maiusc', () => {
  const one = (t) => M.metrics({ id: 'z', bpm: 60, level: 1, phrases: [{ text: t, notes: Array.from(t).map(() => ({ midi: 60, beats: 1 })) }] });
  for (const c of ["'", '?', 'ì', '1', '!']) assert.equal(one(c).rowCost, 1, c);
  assert.equal(one('f').rowCost, 0);
  assert.equal(one(';').rowCost, one(',').rowCost, '; sta sul tasto della virgola');
});

test('fasce di velocità: 1 fino a 20 wpm, 2 fino a 30, 3 oltre', () => {
  assert.deepEqual(M.THRESHOLDS.SPEED_TIERS, [20, 30]);
  assert.equal(M.metrics(song([['fjfj', 1]]), { bpm: 100 }).speedTier, 1);      // 20 wpm
  assert.equal(M.metrics(song([['fjfj', 1]]), { bpm: 150 }).speedTier, 2);      // 30 wpm
  assert.equal(M.metrics(song([['fjfj', 1]]), { bpm: 151 }).speedTier, 3);
});

test('per frase e modalità testo della canzone', () => {
  const s = SONGS.find((x) => x.id === 'santa-lucia');
  const per = M.phraseMetrics(s);
  assert.equal(per.length, s.phrases.length);
  assert.equal(per.reduce((a, m) => a + m.notes, 0), M.metrics(s).notes);
  // col testo vero si scrivono più caratteri per nota: stessa durata, più parole al minuto
  const lyr = M.metrics(s, { lyrics: true });
  assert.ok(lyr.wpm > M.metrics(s).wpm);
  assert.equal(lyr.hasCaps, true);
  // tutti i caratteri del testo, Spazi compresi, sulla durata esatta del brano
  const beats = s.phrases.flatMap((p) => p.notes).reduce((a, n) => a + n.beats, 0);
  const chunkChars = s.lyrics.phrases.reduce((a, p) => a + Array.from(p.text).length, 0);
  assert.ok(Math.abs(lyr.wpm - (chunkChars / (beats * 60 / s.bpm)) * 60 / 5) < 0.06, `${lyr.wpm}`);
  // raffica con gli Spazi: due sillabe da «ab » su crome = 3 caratteri per croma
  const sp = { id: 'y', bpm: 60, level: 1, phrases: [{ text: 'fjfjfjfj', notes: Array(8).fill({ midi: 60, beats: 0.5 }) }],
    lyrics: { phrases: [{ syllables: ['ab', 'cd', 'ef', 'gh', 'ij', 'kl', 'mn', 'op'], text: 'ab cd ef gh ij kl mn op' }] } };
  assert.equal(M.metrics(sp, { lyrics: true }).peakWpm, (23 / 4) * 60 / 5);
});

test('catalogo vero: ogni brano ha misure finite e il tempo consigliato rispetta il tetto', () => {
  for (const s of [core.songById('ode'), ...SONGS]) {
    const m = M.metrics(s);
    for (const k of ['notesPerSec', 'wpm', 'peakWpm', 'breathShare', 'difficulty', 'recommendedPct']) assert.ok(Number.isFinite(m[k]), `${s.id}.${k}`);
    assert.ok([1, 2, 3].includes(m.speedTier), s.id);
    const at = M.metrics(s, { bpm: s.bpm * m.recommendedPct / 100 });
    const cap = M.THRESHOLDS.PEAK_WPM[s.level - 1];
    // al tempo consigliato la raffica sta sotto il tetto, salvo quando vince il minimo di note al secondo
    assert.ok(at.peakWpm <= cap + 1e-9 || at.notesPerSec <= M.MIN_NOTES_PER_SEC + 0.05, `${s.id}: ${at.peakWpm} wpm al ${m.recommendedPct}%`);
  }
});
