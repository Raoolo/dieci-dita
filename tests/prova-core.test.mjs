// Versione di prova del laboratorio: una sessione può partire da qualsiasi passo, finale compreso.
// Uso: node --test tests/prova-core.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const L = createRequire(import.meta.url)('../js/lab/core.js');
const clock = () => { let t = 0; return () => (t += 100); };

test('LabRun parte dal passo 0 di default e lo riporta nel riepilogo', () => {
  const r = new L.LabRun({ mode: 'duetto', now: clock() });
  assert.equal(r.stepIndex, 0);
  r.begin();
  while (!r.done) r.input(r.expected);
  assert.equal(r.summary().startStep, 0);
});

test('LabRun dal finale: solo il finale conta, e il riepilogo lo dichiara', () => {
  const r = new L.LabRun({ mode: 'concerto', now: clock(), startStep: 5 });
  assert.equal(r.stepIndex, 5);
  assert.equal(r.step.final, true);
  r.begin();
  r.input('#');
  while (!r.done) r.input(r.expected);
  const s = r.summary();
  assert.equal(s.startStep, 5);
  assert.equal(s.finalErrors, 1);
  assert.equal(s.keystrokes, L.studySteps(0)[5].text.length + 1);
});

test('startStep fuori intervallo viene limitato ai passi esistenti', () => {
  assert.equal(new L.LabRun({ mode: 'duetto', startStep: 99 }).stepIndex, 5);
  assert.equal(new L.LabRun({ mode: 'duetto', startStep: -3 }).stepIndex, 0);
});
