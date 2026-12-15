// Catalogo dei brani extra di Suona (js/suona/songs.js): forma, testi, estensione, ritmo, note d'inizio e di fine.
// Uso: node --test tests/songs.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { SONGS } = createRequire(import.meta.url)('../js/suona/songs.js');

const STYLES = ['classica', 'pop', 'elettronica'];
const DURATIONS = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4];
const ALPHABET = 'abcdefghilmnopqrstuvz';   // le 21 lettere dell'italiano
const byId = Object.fromEntries(SONGS.map((s) => [s.id, s]));
const notesOf = (s) => s.phrases.flatMap((p) => p.notes);
const near = (a, b) => Math.abs(a - b) < 1e-9;

// Melodie note: inizio e fine attesi (MIDI, Do4 = 60) e tonica del brano.
const EXPECT = {
  passi: { first: [60, 62, 64, 62], tonic: 0 },
  'fra-martino': { first: [60, 62, 64, 60, 60, 62, 64, 60], tonic: 0 },
  brilla: { first: [60, 60, 67, 67, 69, 69, 67], tonic: 0 },
  'per-elisa': { first: [76, 75, 76, 75, 76, 71, 74, 72, 69], tonic: 9 },
  'piazza-viva': { first: [64, 67, 69], tonic: 0 },
  impulso: { first: [57, 60, 64, 69], tonic: 9 },
};

test('catalogo: almeno 5 brani, id unici, niente Inno alla gioia', () => {
  assert.ok(SONGS.length >= 5);
  assert.equal(new Set(SONGS.map((s) => s.id)).size, SONGS.length);
  assert.ok(!byId.ode);
  for (const id of ['fra-martino', 'brilla', 'per-elisa']) assert.ok(byId[id], id);
  assert.ok(SONGS.some((s) => s.style === 'pop' && /originale/.test(s.composer)));
  assert.ok(SONGS.some((s) => s.style === 'elettronica' && /originale/.test(s.composer)));
  assert.deepEqual(Object.keys(EXPECT).sort(), SONGS.map((s) => s.id).sort(), 'ogni brano ha inizio e fine verificati');
});

test('campi: tipi e intervalli', () => {
  for (const s of SONGS) {
    assert.equal(typeof s.id, 'string');
    assert.ok(s.title && s.composer, s.id);
    assert.ok(STYLES.includes(s.style), s.id);
    assert.ok(Number.isInteger(s.level) && s.level >= 1 && s.level <= 5, s.id);
    assert.ok(s.bpm >= 60 && s.bpm <= 160, s.id);
    assert.ok(typeof s.focus === 'string' && s.focus.length > 5 && s.focus.length <= 90, s.id);
    assert.ok([4, 3, 1.5].includes(s.beatsPerBar), s.id);
    assert.ok(s.pickup >= 0 && s.pickup < s.beatsPerBar, s.id);
    assert.ok(s.phrases.length >= 1 && s.phrases.length <= 6, s.id);
  }
});

test('frasi: un carattere minuscolo per nota, 7..17 note, spazi solo tra parole', () => {
  for (const s of SONGS) {
    for (const p of s.phrases) {
      const where = `${s.id}: «${p.text}»`;
      assert.match(p.text, /^[a-z]+( [a-z]+)*$/, where);
      assert.equal(p.text.length, p.notes.length, where);
      assert.ok(p.notes.length >= 7 && p.notes.length <= 17, where);
    }
    const texts = s.phrases.map((p) => p.text);
    for (let i = 1; i < texts.length; i++) assert.notEqual(texts[i], texts[i - 1], `${s.id}: frasi uguali di fila`);
  }
});

test('note: MIDI interi in 53..81, durate scritte', () => {
  for (const s of SONGS) {
    for (const n of notesOf(s)) {
      assert.ok(Number.isInteger(n.midi) && n.midi >= 53 && n.midi <= 81, `${s.id}: ${n.midi}`);
      assert.ok(DURATIONS.includes(n.beats), `${s.id}: durata ${n.beats}`);
    }
  }
});

test('ritmo: ogni frase chiude a fine battuta, il brano riempie le battute col levare', () => {
  for (const s of SONGS) {
    let t = 0;
    s.phrases.forEach((p, i) => {
      t += p.notes.reduce((a, n) => a + n.beats, 0);
      const last = i === s.phrases.length - 1;
      // l'ultima battuta è accorciata del levare (il totale torna a battute intere); le altre frasi chiudono esattamente su una stanghetta
      const fromBar = last ? t : t - s.pickup;
      const bars = fromBar / s.beatsPerBar;
      assert.ok(near(bars, Math.round(bars)) && bars >= 1, `${s.id} frase ${i + 1}: ${fromBar} quarti non sono battute intere`);
    });
    // in battere ogni frase respira su almeno un quarto; col levare (Per Elisa) la frase sfocia nella successiva
    if (s.pickup === 0) for (const p of s.phrases) assert.ok(p.notes.at(-1).beats >= 1, `${s.id}: «${p.text}» senza respiro`);
    assert.ok(notesOf(s).at(-1).beats >= 1, `${s.id}: finale troppo corto`);
  }
});

test('ritmi caratteristici', () => {
  // Fra Martino: «Sol La Sol Fa» a crome, «Mi Fa Sol» con il Sol lungo
  const fm = notesOf(byId['fra-martino']);
  assert.deepEqual(fm.slice(14, 20).map((n) => n.beats), [0.5, 0.5, 0.5, 0.5, 1, 1]);
  assert.deepEqual(fm.slice(8, 11).map((n) => [n.midi, n.beats]), [[64, 1], [65, 1], [67, 2]]);
  // Brilla brilla: sei quarti e una minima in ogni frase
  for (const p of byId.brilla.phrases) assert.deepEqual(p.notes.map((n) => n.beats), [1, 1, 1, 1, 1, 1, 2]);
  // Per Elisa: levare di due sedicesimi, primo gruppo di otto sedicesimi, poi il La più lungo
  const pe = notesOf(byId['per-elisa']);
  assert.deepEqual(pe.slice(0, 8).map((n) => n.beats), Array(8).fill(0.25));
  assert.equal(pe[8].beats, 0.75);
  // Piazza viva: sincope (quarto puntato) e croma puntata + semicroma
  const pv = byId['piazza-viva'].phrases;
  assert.ok(pv[0].notes.some((n) => n.beats === 1.5));
  assert.deepEqual(pv[2].notes.slice(0, 2).map((n) => n.beats), [0.75, 0.25]);
  // Impulso: arpeggi a crome regolari
  for (const p of byId.impulso.phrases) assert.ok(p.notes.slice(0, 8).every((n) => n.beats === 0.5));
});

test('inizio e fine: melodie riconoscibili, chiusura sulla tonica', () => {
  for (const s of SONGS) {
    const e = EXPECT[s.id];
    const ns = notesOf(s).map((n) => n.midi);
    assert.deepEqual(ns.slice(0, e.first.length), e.first, `${s.id}: inizio`);
    assert.equal(ns.at(-1) % 12, e.tonic, `${s.id}: fine sulla tonica`);
  }
  // Fra Martino non parte da Mi-Do (errore tipico): Do Re Mi Do
  assert.notDeepEqual(notesOf(byId['fra-martino']).slice(0, 2).map((n) => n.midi), [64, 60]);
  assert.equal(notesOf(byId['fra-martino']).at(-1).midi, 60);
  // Brilla brilla: la seconda frase scende a gradi fino al Do
  assert.deepEqual(byId.brilla.phrases[1].notes.map((n) => n.midi), [65, 65, 64, 64, 62, 62, 60]);
});

test('percorso didattico: lettere che si aggiungono, livelli crescenti, alfabeto completo', () => {
  const letters = (s) => new Set(s.phrases.map((p) => p.text).join('').replace(/ /g, ''));
  const levels = SONGS.map((s) => s.level);
  assert.deepEqual(levels, [...levels].sort((a, b) => a - b), 'catalogo in ordine di difficoltà');
  assert.ok([...letters(byId.passi)].every((c) => 'fjdk'.includes(c)), 'preparazione: solo F J D K');
  assert.ok([...letters(byId['fra-martino'])].every((c) => 'asdfghjkl'.includes(c) || 'ei'.includes(c)), 'Fra Martino: fila di casa + E I');
  const all = new Set(SONGS.flatMap((s) => [...letters(s)]));
  for (const c of ALPHABET) assert.ok(all.has(c), `manca la lettera ${c}`);
  // Il livello più alto usa più lettere diverse del più basso
  assert.ok(letters(byId.impulso).size > letters(byId.passi).size);
});
