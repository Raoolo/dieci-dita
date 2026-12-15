import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const L = require('../js/layouts.js');
require('../js/corpus.js');
const S = require('../js/lessons.js');
const E = require('../js/engine.js');

// RNG deterministico (mulberry32)
function rng(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('layout IT: ogni tasto ha un dito valido e i tasti base sono al posto giusto', () => {
  const it = L.LAYOUTS.it;
  const valid = Object.keys(L.FINGER_NAMES);
  it.rows.flat().forEach((k) => assert.ok(valid.includes(k.f), `dito ${k.f}`));
  assert.equal(L.findKey(it, 'f').key.f, 'li');
  assert.equal(L.findKey(it, 'j').key.f, 'ri');
  assert.equal(L.findKey(it, 'ò').key.f, 'rp');
  assert.equal(L.findKey(it, 'è').key.f, 'rp');
  assert.equal(L.findKey(it, 'E').shift, true);
  assert.equal(L.findKey(it, '?').key.k, "'");
  assert.equal(L.findKey(it, ' ').key.f, 'th');
});

test('layout US: tasti morti per gli accenti italiani', () => {
  const us = L.LAYOUTS.us;
  const steps = L.keystrokesFor(us, 'à');
  assert.equal(steps.length, 2);
  assert.equal(steps[0].char, '`');
  assert.equal(steps[1].char, 'a');
  const apos = L.keystrokesFor(us, "'");
  assert.deepEqual(apos.map((s) => s.char), ["'", ' ']);
  assert.equal(L.keystrokesFor(us, 'é')[0].char, "'");
  assert.equal(L.keystrokesFor(us, '£'), null);
  assert.equal(L.findKey(us, ';').key.f, 'rp');
  assert.equal(L.findKey(us, 'p').key.f, 'rp');
  assert.equal(L.findKey(us, '[').key.f, 'rp');
  assert.equal(L.findKey(us, 'z').key.f, 'lp');
  assert.equal(L.findKey(us, '/').key.f, 'rp');
});

test('shift si preme con la mano opposta', () => {
  assert.equal(L.shiftFingerFor('li'), 'rp');
  assert.equal(L.shiftFingerFor('rm'), 'lp');
});

test('curriculum: i caratteri si accumulano e il mignolo dipende dal layout', () => {
  const cIt = S.getCurriculum('it', L.LAYOUTS.it);
  const cUs = S.getCurriculum('en', L.LAYOUTS.us);
  assert.equal(cIt[0].newChars, 'fj');
  assert.equal(cIt[3].newChars, 'aò');
  assert.equal(cUs[3].newChars, 'a;');
  assert.equal(cIt[4].learned, 'fjdkslaògh');
  const acc = cIt.find((s) => s.id === 'acc');
  assert.ok(acc.newChars.includes('à'));
  assert.equal(cUs.find((s) => s.id === 'acc').newChars, "'");
  // Dopo la tappa z tutte le lettere a-z sono imparate
  const z = cIt.find((s) => s.id === 'z');
  for (const ch of 'abcdefghijklmnopqrstuvwxyz') assert.ok(z.letters.includes(ch), ch);
});

test('generatore: ogni esercizio usa solo caratteri gia imparati e producibili', () => {
  for (const [lang, layout] of [['it', L.LAYOUTS.it], ['en', L.LAYOUTS.us], ['it', L.LAYOUTS.us], ['en', L.LAYOUTS.it]]) {
    const cur = S.getCurriculum(lang, layout);
    const r = rng(42);
    for (const stage of cur) {
      for (let i = 0; i < stage.exercises.length; i++) {
        const ex = S.generateExercise(stage, i, lang, layout, r);
        assert.ok(ex.text.length >= 20, `${lang}/${layout.id}/${stage.id}#${i} troppo corto: "${ex.text}"`);
        assert.ok(ex.text.length <= 260, `${stage.id} troppo lungo`);
        for (const ch of ex.text) {
          if (ch === ' ') continue;
          assert.ok(L.keystrokesFor(layout, ch), `${lang}/${layout.id}/${stage.id}: "${ch}" non producibile`);
          if (!stage.free && ['drill', 'words', 'mix'].includes(ex.type)) {
            assert.ok(stage.learned.includes(ch), `${lang}/${layout.id}/${stage.id}#${i}: "${ch}" non ancora imparato in "${ex.text}"`);
          }
          if (ex.type === 'caps') {
            assert.ok(stage.learned.includes(ch.toLowerCase()), `caps: "${ch}" non imparato`);
          }
        }
        if (ex.type === 'drill') {
          assert.ok([...stage.newChars].some((c) => ex.text.includes(c)), 'drill senza caratteri nuovi');
        }
      }
    }
  }
});

test('generatore: le tappe iniziali usano i caratteri nuovi in abbondanza', () => {
  const cur = S.getCurriculum('it', L.LAYOUTS.it);
  const ex = S.generateExercise(cur[0], 0, 'it', L.LAYOUTS.it, rng(1));
  const letters = ex.text.replace(/ /g, '');
  assert.ok(/^[fj]+$/.test(letters), ex.text);
});

test('stelle: soglie di precisione e velocita', () => {
  const stage = S.getCurriculum('it', L.LAYOUTS.it)[10];
  assert.equal(S.starsFor(stage, 90, 50), 0);
  assert.equal(S.starsFor(stage, 95, 10), 1);
  assert.equal(S.starsFor(stage, 95, 25), 2);
  assert.equal(S.starsFor(stage, 100, 40), 3);
});

test('motore: errori non avanzano, statistiche corrette', () => {
  let t = 0;
  const s = new E.TypingSession('ab c', () => t);
  assert.equal(s.started, false);
  assert.deepEqual(s.input('a'), { ok: true, done: false });
  t = 1000;
  assert.deepEqual(s.input('x'), { ok: false, done: false });
  assert.equal(s.pos, 1);
  assert.equal(s.lastWrong, 'x');
  assert.deepEqual(s.input('b'), { ok: true, done: false });
  assert.deepEqual(s.input(' '), { ok: true, done: false });
  t = 6000;
  assert.deepEqual(s.input('c'), { ok: true, done: true });
  assert.deepEqual(s.input('c'), { ok: false, done: true });
  const st = s.stats();
  assert.equal(st.errors, 1);
  assert.equal(st.keystrokes, 5);
  assert.equal(st.accuracy, 80);
  assert.equal(st.elapsedMs, 6000);
  assert.equal(st.wpm, 8); // 4 caratteri / 5 = 0.8 parole in 0.1 minuti
  assert.equal(s.keyErrors['b'], 1);
  assert.ok(s.errorAtPos.has(1));
});

test('musica: nota piu grave a sinistra, piu acuta a destra, pentatonica', () => {
  const M = require('../js/music.js');
  const left = M.degreeFor({ key: { k: 'a' }, row: 2, colIndex: 0 });
  const right = M.degreeFor({ key: { k: 'l' }, row: 2, colIndex: 8 });
  assert.ok(left < right);
  assert.ok(M.degreeToFreq(5) / M.degreeToFreq(0) > 1.99 && M.degreeToFreq(5) / M.degreeToFreq(0) < 2.01, 'cinque gradi = un ottava');
  assert.equal(M.degreeFor({ key: { k: ' ' }, row: 4, colIndex: 2 }), 2);
});

test('musica: gli accordi del pad sono consonanti (niente seconde minori né tritoni)', () => {
  const M = require('../js/music.js');
  // ricostruisce i semitoni dagli hertz
  const chords = M.PAD_CHORDS.map((ch) => ch.map((f) => Math.round(12 * Math.log2(f / 220))));
  const expected = [[-5, -2, 0, 3], [-4, 0, 3, 7], [-9, -5, -2, 2], [-14, -10, -7, 0]];
  assert.deepEqual(chords, expected);
  for (const ch of chords) for (let i = 0; i < ch.length; i++) for (let j = i + 1; j < ch.length; j++) {
    const iv = (ch[j] - ch[i]) % 12;
    assert.ok(![1, 6].includes(iv), `intervallo dissonante ${iv} in ${ch}`);
  }
});

test('melodia per parola: deterministica, per gradi vicini, chiude su note stabili', () => {
  const M = require('../js/music.js');
  const a = M.wordMelody('casa', false);
  assert.deepEqual(a, M.wordMelody('Casa', false), 'stessa parola, stessa melodia (anche con maiuscola)');
  assert.equal(a.length, 4);
  const chordTone = (d) => [0, 2, 3].includes(((d % 5) + 5) % 5);
  const words = ['casa', 'tastiera', 'perché', 'fjf', 'jjjj', 'the', 'keyboard', 'ok', 'a'];
  for (const w of words) {
    const m = M.wordMelody(w, false);
    for (let i = 1; i < m.length; i++) assert.ok(Math.abs(m[i] - m[i - 1]) <= 3, `salto troppo grande in ${w}: ${m}`);
    for (const d of m) assert.ok(d >= 3 && d <= 13, `fuori estensione in ${w}: ${m}`);
    if (w.length > 1) assert.ok(chordTone(m[m.length - 1]), `${w} non chiude sull'accordo: ${m}`);
    const t = M.wordMelody(w, true);
    if (w.length > 1) assert.equal(((t[t.length - 1] % 5) + 5) % 5, 0, `${w} con fine frase non chiude sulla tonica: ${t}`);
  }
  const text = M.melodyForText('la casa. ok');
  assert.equal(text.length, 11);
  assert.equal(text[2], null, 'spazio = pausa');
  assert.equal(text[8], null);
  assert.equal(((text[7] % 5) + 5) % 5, 0, 'fine frase "casa." sulla tonica');
  assert.deepEqual(text.slice(3, 8), M.wordMelody('casa.', true));
});

test('brani famosi: tutte le melodie sono valide e il testo ne segue le note saltando gli spazi', () => {
  const M = require('../js/music.js');
  assert.ok(M.TUNES.length >= 8);
  for (const t of M.TUNES) {
    assert.ok(t.notes.length >= 12, t.id);
    for (const s of t.notes) assert.ok(Number.isInteger(s) && s >= -12 && s <= 24, `${t.id}: ${s}`);
    for (let i = 1; i < t.notes.length; i++) assert.ok(Math.abs(t.notes[i] - t.notes[i - 1]) <= 12, `${t.id}: salto > ottava tra ${i - 1} e ${i}`);
  }
  const r = M.tuneForText('ab cd', 0);
  assert.equal(r.title, M.TUNES[0].title);
  assert.deepEqual(r.semis, [M.TUNES[0].notes[0], M.TUNES[0].notes[1], null, M.TUNES[0].notes[2], M.TUNES[0].notes[3]]);
  // testo più lungo del brano: ricomincia da capo
  const long = M.tuneForText('x'.repeat(M.TUNES[1].notes.length + 2), 1);
  assert.equal(long.semis[M.TUNES[1].notes.length], M.TUNES[1].notes[0]);
});

test('groove: tempo progressivo, note solo dell\'accordo, quantizzazione sui sedicesimi', () => {
  const M = require('../js/music.js');
  assert.equal(M.bpmFor(0), 60);
  assert.ok(M.bpmFor(21) >= 105 && M.bpmFor(21) <= 115, 'ultima lezione ~110');
  assert.ok(M.bpmFor(5) < M.bpmFor(10) && M.bpmFor(10) < M.bpmFor(15), 'crescente');
  assert.equal(M.bpmFor(0, -8), 52);
  assert.equal(M.bpmFor(0, -100), 40, 'minimo 40');
  for (let c = 0; c < M.PROG.length; c++) {
    const arp = M.chordArpeggio(c);
    assert.equal(arp.length, 9);
    for (let i = 1; i < arp.length; i++) assert.ok(arp[i] > arp[i - 1], 'arpeggio crescente');
    for (const s of arp) assert.ok(M.PROG[c].tones.map((t) => ((t % 12) + 12) % 12).includes(((s % 12) + 12) % 12), 'solo note dell\'accordo');
  }
  assert.ok(M.arpIndexFor(0, 2) < M.arpIndexFor(12, 2), 'sinistra piu bassa della destra');
  assert.ok(M.arpIndexFor(5, 1) > M.arpIndexFor(5, 3), 'riga alta piu acuta della riga bassa');
  for (let col = 0; col <= 12; col++) for (let row = 0; row < 4; row++) { const i = M.arpIndexFor(col, row); assert.ok(i >= 0 && i <= 8); }
  // a 60 bpm un sedicesimo dura 0.25 s: 0.3 s dopo l'origine cade sul passo 1 (0.25), 0.4 sul passo 2 (0.5)
  assert.deepEqual(M.quantize(10.3, 10, 60), { time: 10.25, step: 1 });
  assert.deepEqual(M.quantize(10.4, 10, 60), { time: 10.5, step: 2 });
  assert.equal(M.groove.chordAtStep(0), 0);
  assert.equal(M.groove.chordAtStep(16), 1);
  assert.equal(M.groove.chordAtStep(63), 3);
  assert.equal(M.groove.chordAtStep(64), 0);
});

test('composizione: nota per carattere, tempi forti sull\'accordo, scala maggiore, passi piccoli, deterministica', () => {
  const M = require('../js/music.js');
  const MAJOR = [0, 2, 4, 5, 7, 9, 11];
  const pc = (s) => ((s % 12) + 12) % 12;
  for (const text of ['il gatto dorme sul divano tutto il giorno.', 'fjf jjf fjj fj jf', 'The quick brown fox jumps over the lazy dog.', 'a']) {
    const a = M.composeFor(text), b = M.composeFor(text);
    assert.deepEqual(a.semis, b.semis, 'deterministica');
    assert.equal(a.semis.length, Array.from(text).length);
    let prev = null;
    Array.from(text).forEach((ch, i) => {
      const s = a.semis[i];
      if (ch === ' ') { assert.equal(s, null); assert.equal(a.names[i], ''); return; }
      assert.ok(MAJOR.includes(pc(s)), `fuori scala: ${s}`);
      assert.equal(a.chords[i], Math.floor(i / M.CHARS_PER_BAR) % M.PROG.length);
      if (i % 2 === 0) assert.ok(M.PROG[a.chords[i]].tones.map(pc).includes(pc(s)), `tempo forte non sull'accordo in "${text}" pos ${i}`);
      if (prev !== null) assert.ok(Math.abs(s - prev) <= 5, `salto ${Math.abs(s - prev)} in "${text}"`);
      assert.ok(s >= -5 && s <= 16, 'estensione');
      assert.ok(['Do', 'Re', 'Mi', 'Fa', 'Sol', 'La', 'Si'].includes(a.names[i]), a.names[i]);
      prev = s;
    });
    const last = a.semis.map((s, i) => [s, i]).filter(([s]) => s !== null).pop();
    assert.ok(M.PROG[a.chords[last[1]]].tones.map(pc).includes(pc(last[0])), 'chiude sull\'accordo');
  }
  assert.equal(M.noteName(0), 'Do'); assert.equal(M.noteName(-5), 'Sol'); assert.equal(M.noteName(16), 'Mi');
});

test('orecchie: il tempo si ricava dalla mediana degli intervalli tra tasti (un carattere = un ottavo)', () => {
  const M = require('../js/music.js');
  assert.equal(M.tempoFromIkis([0.5, 0.5, 0.5]), 60);          // 2 caratteri al secondo = 60 bpm
  assert.equal(M.tempoFromIkis([0.25, 0.25, 0.25, 0.25]), 120);
  assert.equal(M.tempoFromIkis([0.5, 0.5, 5]), 60, 'una pausa lunga non sposta la mediana');
  assert.equal(M.tempoFromIkis([0.01]), 160, 'limite alto');
  assert.equal(M.tempoFromIkis([3]), 40, 'limite basso');
});

test('intensita a strati: cresce con la velocita relativa al tempo, scende con gli errori', () => {
  const M = require('../js/music.js');
  M.groove.bpm = 90; // ritmo pieno = 3 caratteri/s
  assert.equal(M.groove.setIntensityFromRate(0), 0);
  assert.equal(M.groove.setIntensityFromRate(1.0), 1);
  assert.equal(M.groove.setIntensityFromRate(2.0), 2);
  assert.equal(M.groove.setIntensityFromRate(3.0), 3);
  assert.equal(M.groove.setIntensityFromRate(3.0, 80), 1, 'molti errori: niente batteria');
  M.groove.bpm = 60; assert.equal(M.groove.setIntensityFromRate(2.0), 3, 'a tempo lento basta meno velocita');
});
