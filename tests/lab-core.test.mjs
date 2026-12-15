// Test del nucleo del laboratorio (lab.html): studio, tastiera, note, sessione, confronto.
// Uso: node --test tests/lab-core.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const L = require('../js/lab/core.js');

const HOME = 'asdfjkl';
const TOP = 'eiro';
const PENTA = new Set([0, 2, 4, 7, 9]);

test('tastiera compatta: righe QWERTY, rilievi su F e J, dita standard', () => {
  const letters = L.KEY_ROWS.flatMap((r) => r.filter((k) => k.ch && /^[a-z]$/.test(k.ch)).map((k) => k.ch)).join('');
  assert.equal(letters, 'qwertyuiopasdfghjklzxcvbnm');
  const bumps = L.KEY_ROWS.flat().filter((k) => k.bump).map((k) => k.ch);
  assert.deepEqual(bumps, ['f', 'j']);
  assert.equal(L.fingerOf('f'), 'li');
  assert.equal(L.fingerOf('j'), 'ri');
  assert.equal(L.fingerOf('a'), 'lp');
  assert.equal(L.fingerOf('l'), 'rr');
  assert.equal(L.fingerOf('e'), 'lm');
  assert.equal(L.fingerOf('i'), 'rm');
  assert.equal(L.fingerOf(' '), 'th');
  // ogni riga misura 15 unità (stessa larghezza, sfalsamento vero)
  for (const row of L.KEY_ROWS) assert.equal(row.reduce((s, k) => s + k.w, 0), 15);
});

test('studio: da fj a parole vere, guida decrescente, finale senza aiuto', () => {
  const steps = L.studySteps(0);
  assert.equal(steps[0].text.replace(/ /g, '').split('').every((c) => 'fj'.includes(c)), true);
  assert.equal(steps.at(-1).guide, 0);
  assert.equal(steps.at(-1).final, true);
  for (let i = 1; i < steps.length; i++) assert.ok(steps[i].guide <= steps[i - 1].guide, 'la guida non risale');
  // ogni passo usa solo lettere già introdotte (casa + fila sopra) e spazi
  const allowed = new Set((HOME + TOP + ' ').split(''));
  for (const s of steps) for (const c of s.text) assert.ok(allowed.has(c), `${c} in ${s.text}`);
  // il penultimo passo è fatto di parole vere italiane
  assert.ok(steps.at(-2).text.split(' ').length >= 3);
});

test('finale: sequenza nuova a ogni prova e mai vista nei passi precedenti', () => {
  const seen = new Set();
  for (let k = 0; k < L.FINALS.length; k++) {
    const steps = L.studySteps(k);
    const fin = steps.at(-1).text;
    assert.ok(!seen.has(fin));
    seen.add(fin);
    for (const s of steps.slice(0, -1)) for (const w of fin.split(' ')) if (w.length > 2) assert.ok(!s.text.split(' ').includes(w), `${w} già visto`);
  }
  // lunghezze simili: il confronto resta giusto
  const lens = L.FINALS.map((f) => f.length);
  assert.ok(Math.max(...lens) - Math.min(...lens) <= 3);
});

test('identità sonora: ogni lettera ha sempre la stessa nota, pentatonica di Do, sinistra grave e destra acuta', () => {
  for (const ch of 'qwertyuiopasdfghjklzxcvbnm') {
    const m = L.keyPitch(ch);
    assert.equal(m, L.keyPitch(ch));
    assert.ok(PENTA.has(((m % 12) + 12) % 12), `${ch} → ${m}`);
    assert.ok(m >= 48 && m <= 90);
  }
  assert.ok(L.keyPitch('a') < L.keyPitch('l'));
  assert.ok(L.keyPitch('z') < L.keyPitch('a'));
  assert.ok(L.keyPitch('q') > L.keyPitch('a'));
  assert.equal(L.keyPitch(' '), null);
});

test('concerto: la nota del tasto cade sempre su una nota dell\'accordo in corso', () => {
  for (let bar = 0; bar < 8; bar++) {
    const chord = L.chordAt(bar);
    for (const ch of 'asdfjkleiro') {
      const m = L.snapToChord(L.keyPitch(ch), chord);
      assert.ok(chord.pcs.includes(((m % 12) + 12) % 12), `${ch} su ${chord.name}`);
      assert.ok(Math.abs(m - L.keyPitch(ch)) <= 2, 'spostamento minimo');
    }
  }
  assert.deepEqual([0, 1, 2, 3].map((b) => L.chordAt(b).name), ['Do', 'Sol', 'La minore', 'Fa']);
});

test('duetto: la frase da ascoltare è la melodia della parola, con l\'ultima nota più lunga', () => {
  const ph = L.phraseFor('sala ');
  assert.deepEqual(ph.notes.map((n) => n.ch), ['s', 'a', 'l', 'a']);
  assert.deepEqual(ph.notes.map((n) => n.midi), ['s', 'a', 'l', 'a'].map(L.keyPitch));
  for (let i = 1; i < ph.notes.length; i++) assert.ok(ph.notes[i].t > ph.notes[i - 1].t);
  assert.ok(ph.notes.at(-1).dur > ph.notes[0].dur);
  assert.ok(ph.duration >= ph.notes.at(-1).t + ph.notes.at(-1).dur);
  assert.ok(ph.duration < 4, 'frase breve');
  assert.deepEqual(L.chunksOf('le sere di'), ['le ', 'sere ', 'di']);
});

function fakeClock() {
  let t = 0;
  const now = () => t;
  now.add = (ms) => { t += ms; };
  return now;
}

test('sessione: errore non avanza, maiuscola segnalata senza penalità, passi e conclusione', () => {
  const now = fakeClock();
  const run = new L.LabRun({ mode: 'duetto', finalIndex: 0, now });
  run.begin();
  const first = run.step.text;
  assert.equal(run.expected, first[0]);
  let r = run.input('x');
  assert.equal(r.result, 'error');
  assert.equal(run.pos, 0);
  r = run.input(first[0].toUpperCase());
  assert.equal(r.result, 'caps');
  assert.equal(run.pos, 0);
  assert.equal(run.errors, 1);
  // completa tutto lo studio
  let guard = 0;
  while (!run.done && guard++ < 1000) {
    now.add(400);
    r = run.input(run.expected);
    assert.equal(r.result, 'ok');
  }
  assert.ok(run.done);
  assert.equal(r.runDone, true);
  const s = run.summary();
  assert.equal(s.mode, 'duetto');
  assert.equal(s.errors, 1);
  assert.equal(s.finalErrors, 0);
  assert.equal(s.finalAccuracy, 100);
  assert.ok(s.accuracy < 100 && s.accuracy > 98);
  assert.equal(s.hesitations, 0);
  assert.equal(run.input('a').result, 'ignored');
});

test('sessione: pausa e ascolto non contano nel tempo né nelle esitazioni', () => {
  const now = fakeClock();
  const run = new L.LabRun({ mode: 'concerto', finalIndex: 1, now });
  run.begin();
  now.add(500); run.input(run.expected);
  run.pause(); now.add(60000); run.resume();
  run.hold(); now.add(5000); run.release(); // ascolto della frase (duetto)
  now.add(500); run.input(run.expected);
  assert.equal(run.activeMs(), 1000);
  assert.equal(run.summary().hesitations, 0);
  now.add(3000); run.input(run.expected);
  assert.equal(run.summary().hesitations, 1);
  assert.equal(run.input('a').result === 'ignored', false);
});

test('sessione: durante la pausa i tasti vengono ignorati', () => {
  const run = new L.LabRun({ mode: 'improvvisazione', finalIndex: 0, now: fakeClock() });
  run.begin();
  run.pause();
  assert.equal(run.input(run.expected).result, 'ignored');
  assert.equal(run.pos, 0);
  run.resume();
  assert.equal(run.input(run.expected).result, 'ok');
});

test('aiuto nel finale: dopo tre stonature sullo stesso carattere si mostra il tasto e si conta', () => {
  const now = fakeClock();
  const run = new L.LabRun({ mode: 'duetto', finalIndex: 2, now });
  run.begin();
  while (!run.step.final) run.input(run.expected);
  assert.equal(run.helpDue(), false);
  run.input('q'); run.input('q');
  assert.equal(run.helpDue(), false);
  run.input('q');
  assert.equal(run.helpDue(), true);
  run.useHelp();
  assert.equal(run.helpDue(), false);
  assert.equal(run.summary().helps, 1);
});

test('guida: livelli per passo e suggerimento dopo un\'esitazione nel passo a guida leggera', () => {
  assert.deepEqual(L.guideOf(3), { colors: true, next: true, hands: true, finger: true });
  assert.deepEqual(L.guideOf(2), { colors: false, next: true, hands: true, finger: true });
  assert.deepEqual(L.guideOf(1), { colors: false, next: false, hands: false, finger: false });
  assert.deepEqual(L.guideOf(0), { colors: false, next: false, hands: false, finger: false });
  assert.equal(L.HESITATION_HINT_MS < L.HESITATION_MS, true);
});

test('confronto: frase chiara sul finale senza aiuto, senza classifiche di velocità', () => {
  const runs = [
    { mode: 'duetto', finalAccuracy: 96, finalErrors: 1, errors: 4, hesitations: 2, activeMs: 120000, helps: 0, accuracy: 96 },
    { mode: 'concerto', finalAccuracy: 88, finalErrors: 3, errors: 9, hesitations: 1, activeMs: 90000, helps: 1, accuracy: 91 },
  ];
  const txt = L.compareText(runs);
  assert.match(txt, /Duetto/);
  assert.match(txt, /1 stonatura/);
  assert.doesNotMatch(txt, /veloc|wpm|parole al minuto/i);
  assert.match(L.compareText(runs.slice(0, 1)), /Prova anche/);
  assert.equal(L.compareText([]), '');
  const tie = [runs[0], { ...runs[0], mode: 'concerto' }];
  assert.match(L.compareText(tie), /pari/);
  // stessa precisione nel finale, pause diverse in tutto lo studio: pari, non "meglio"
  const samePct = [{ ...runs[0], hesitations: 5 }, { ...runs[0], mode: 'concerto', hesitations: 1 }];
  assert.match(L.compareText(samePct), /alla pari/);
  assert.doesNotMatch(L.compareText(samePct), /meglio/);
  assert.match(L.compareText(samePct), /esitato meno in Concerto/);
  // stessa precisione, aiuti diversi: meglio chi ha usato meno aiuti, detto in chiaro
  const helps = [{ ...runs[0], helps: 2 }, { ...runs[0], mode: 'concerto', helps: 0 }];
  assert.match(L.compareText(helps), /meglio in Concerto: stesse stonature di Duetto, ma senza aiuti contro 2/);
  assert.equal(L.formatTime(125000), '2:05');
  assert.equal(L.formatPct(87.5), '87,5%');
});

test('ripasso: mirato alla lettera attesa sbagliata più spesso, motivato, solo se servono', () => {
  const now = fakeClock();
  const run = new L.LabRun({ mode: 'duetto', finalIndex: 0, now });
  run.begin();
  // zero stonature: nessun ripasso
  const clean = new L.LabRun({ mode: 'duetto', now: fakeClock() });
  clean.begin();
  while (!clean.done) clean.input(clean.expected);
  assert.equal(L.reviewFor(clean.summary()), null);
  // stonature: 1 sulla f, 2 sulla j, 1 sullo spazio
  run.input('x');                       // atteso f
  run.input('f');
  run.input('x'); run.input('x');       // atteso j
  run.input('j');
  run.input('x');                       // atteso spazio
  while (!run.done) run.input(run.expected);
  const before = JSON.stringify(run.summary());
  const rev = L.reviewFor(run.summary(), run.summary().finalText);
  assert.equal(rev.letter, 'j');
  assert.equal(rev.count, 2);
  assert.match(rev.reason, /2 volte sulla «j»/);
  assert.match(rev.reason, /con l'indice destro/);
  assert.equal(rev.bars.length, 3);
  assert.ok(rev.steps[0].text.split('').filter((c) => c === 'j').length >= 4);
  for (const w of run.summary().finalText.split(' ')) assert.ok(!rev.steps[0].text.split(' ').includes(w));
  // il ripasso è una sessione a parte: i risultati dello studio restano intatti
  const r2 = new L.LabRun({ mode: 'duetto', now: fakeClock(), steps: rev.steps });
  r2.begin();
  while (!r2.done) r2.input(r2.expected);
  assert.equal(JSON.stringify(run.summary()), before);
  // solo spazi sbagliati: niente ripasso di lettere
  assert.equal(L.reviewFor({ keyErrors: { ' ': 3 } }), null);
  // lettera con parole nel repertorio
  const e = L.reviewFor({ keyErrors: { e: 1, d: 1 } });
  assert.equal(e.letter, 'e');
  assert.match(e.reason, /una volta/);
  assert.ok(e.bars[1].split(' ').every((w) => w.includes('e')));
});
