// Percorso a tappe di Suona (js/suona/percorso.js): lettere introdotte due alla volta, studi in tre passi, canzoni di
// ripasso con le sole lettere note, stato delle tappe, consiglio della tappa dopo, lettere nuove del maestro.
// Uso: node --test tests/percorso.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const P = require('../js/suona/percorso.js');
const { SONGS } = require('../js/suona/songs.js');
const S = require('../js/suona/core.js');
const M = require('../js/suona/metrics.js');
const MA = require('../js/suona/maestro.js');

const byId = Object.fromEntries(SONGS.map((s) => [s.id, s]));
const textOf = (s) => s.phrases.map((p) => p.text).join(' ');
const lettersOf = (t) => new Set(t.toLowerCase().replace(/[^a-z]/g, ''));

// Parole vere delle frasi «parole» degli studi: italiano (e prestiti d'uso comune nei dizionari italiani: kiwi, taxi,
// wafer, yoga, yogurt, box). Un parola nuova in uno studio va aggiunta qui, dopo averla controllata.
const REAL = new Set(('dalla falla salsa falsa alga salda idea di lei esile e agile rosa oro argilla notte stellata tante ' +
  'onde cuore luce cucina etrusca vento mare voce amica chi parte pane pepe bella pizza zaino blu quattro wafer un kiwi ' +
  'qui taxi yoga box yogurt').split(' '));

test('tappe: ordine, lettere nuove due alla volta, tutte le 26 lettere minuscole una volta sola', () => {
  const st = P.PATH;
  assert.equal(st[0].id, 'passi');
  assert.equal(st[0].newLetters, 'fjdk');
  const all = st.map((x) => x.newLetters).join('');
  assert.equal(all.length, 26, all);
  assert.deepEqual([...all].sort().join(''), 'abcdefghijklmnopqrstuvwxyz');
  for (const x of st.slice(1)) assert.ok(x.newLetters.length === 0 || x.newLetters.length === 2, `${x.id}: ${x.newLetters}`);
  // fila di casa prima di tutto il resto
  assert.deepEqual(st.slice(0, 3).map((x) => x.newLetters).join('').split('').sort().join(''), 'adfgjkls');
  // ogni gruppo chiude con una canzone di ripasso, che non porta lettere nuove
  for (const g of P.GROUPS) {
    const last = st.find((x) => x.id === g.stages.at(-1));
    assert.ok(last.review, `${g.id}: chiude con il ripasso`);
  }
  assert.equal(st.filter((x) => x.review).length, P.GROUPS.length);
  // le canzoni già nel catalogo stanno dove le loro lettere sono state introdotte
  assert.ok(st.findIndex((x) => x.id === 'fra-martino') > st.findIndex((x) => x.id === 'studio-ei'));
  assert.ok(st.findIndex((x) => x.id === 'brilla') > st.findIndex((x) => x.id === 'studio-mv'));
  assert.equal(st.length, 18);
  assert.equal(P.STUDIES.length, 11, 'una dozzina di studi con Passi di casa');
});

test('ogni tappa usa solo le lettere introdotte fin lì (le nuove comprese)', () => {
  for (const st of P.PATH) {
    const s = byId[st.id];
    assert.ok(s, st.id);
    const allowed = new Set(st.letters);
    for (const c of lettersOf(textOf(s))) assert.ok(allowed.has(c), `${st.id}: «${c}» non ancora introdotta (${st.letters})`);
    // annotazioni additive sui brani
    assert.equal(s.newLetters, st.newLetters, st.id);
    assert.equal(s.letters, st.letters, st.id);
    // le lettere nuove si suonano davvero
    for (const c of st.newLetters) assert.ok(lettersOf(textOf(s)).has(c), `${st.id}: manca la lettera nuova «${c}»`);
  }
  // i brani fuori percorso restano senza annotazioni
  for (const s of SONGS.filter((x) => !P.stageOf(x.id))) assert.equal(s.newLetters, undefined, s.id);
});

test('studi: prima le lettere nuove ripetute, poi parole inventate, infine parole vere', () => {
  for (const s of P.STUDIES) {
    const kinds = s.phrases.map((p) => p.kind);
    assert.ok(s.phrases.length >= 2 && s.phrases.length <= 4, s.id);
    assert.deepEqual(kinds.slice(0, 2), ['lettere', 'inventate'], s.id);
    assert.ok(kinds.slice(2).length >= 1 && kinds.slice(2).every((k) => k === 'parole'), s.id);
    const nl = new Set(s.newLetters);
    // 1. solo le lettere nuove, ripetute
    const drill = s.phrases[0].text.replace(/ /g, '');
    assert.ok([...drill].every((c) => nl.has(c)), `${s.id}: «${s.phrases[0].text}»`);
    for (const c of nl) assert.ok(drill.split(c).length - 1 >= 3, `${s.id}: «${c}» ripetuta poco`);
    // 2. parole inventate: ogni parola ha almeno una lettera nuova
    for (const w of s.phrases[1].text.split(' ')) assert.ok([...w].some((c) => nl.has(c)), `${s.id}: «${w}»`);
    // 3. parole vere
    for (const p of s.phrases.slice(2)) for (const w of p.text.split(' ')) assert.ok(REAL.has(w), `${s.id}: «${w}» non è nella lista delle parole vere`);
    // almeno una parola vera usa una lettera nuova
    assert.ok(s.phrases.slice(2).some((p) => [...p.text].some((c) => nl.has(c))), `${s.id}: parole vere senza lettere nuove`);
  }
});

test('studi: un battito per nota, una nota lunga con il respiro a fine frase, melodia che chiude sulla tonica', () => {
  for (const s of P.STUDIES) {
    assert.ok(s.level === 1 || s.level === 2, s.id);
    assert.ok(s.bpm >= 60 && s.bpm <= 90, s.id);
    for (const p of s.phrases) {
      const ns = p.notes;
      assert.ok(ns.slice(0, -1).every((n) => n.beats === 1 && !n.rest), `${s.id}: «${p.text}»`);
      assert.ok(ns.at(-1).beats >= 2 && ns.at(-1).rest === 1, `${s.id}: «${p.text}» senza respiro`);
      assert.equal(ns.reduce((a, n) => a + n.beats, 0) % 4, 0, `${s.id}: «${p.text}» non chiude la battuta`);
    }
    // ultima nota = tonica della tonalità (Do, Re o Fa), prima nota della prima frase nella stessa scala
    const last = s.phrases.at(-1).notes.at(-1).midi % 12;
    assert.ok([0, 2, 5].includes(last), `${s.id}: chiude su ${last}`);
    // niente salti scomodi: al massimo una sesta tra due note vicine
    const ms = s.phrases.flatMap((p) => p.notes.map((n) => n.midi));
    for (let i = 1; i < ms.length; i++) assert.ok(Math.abs(ms[i] - ms[i - 1]) <= 9, `${s.id}: salto ${ms[i - 1]} → ${ms[i]}`);
  }
});

test('canzoni di ripasso nuove: pubblico dominio con fonte, livello 1-2, tempo di partenza al 100%', () => {
  for (const s of P.PATH_SONGS) {
    assert.ok(typeof s.source === 'string' && /pubblico dominio/.test(s.source) && /https:\/\//.test(s.source), s.id);
    assert.ok(s.level === 1 || s.level === 2, s.id);
    assert.equal(M.metrics(s).recommendedPct, 100, s.id);
    assert.ok(s.lyricsWhy, `${s.id}: il perché del testo assente`);
  }
  // tutte le tappe si suonano anche con la tastiera US
  for (const st of S.pathStages()) assert.ok(S.availability(st.song, 'us').ok, st.id);
});

const memStore = () => { const mem = {}; return { mem, st: new S.ProgressStore({ getItem: (k) => mem[k] ?? null, setItem: (k, v) => { mem[k] = v; }, removeItem: (k) => { delete mem[k]; } }) }; };
const cleanRun = (song, extra = {}) => ({ song, only: null, target: null, accuracy: 100, errors: 0, jumps: { back: 0, skipped: 0 }, rhythm: { bpm: 66, steady: 100, intervals: 30 }, ...extra });

test('stato del percorso: fatto con un giro intero della tappa pulito e regolare, consigliata la prima non fatta, il resto da fare', () => {
  const none = S.pathStatus({});
  assert.equal(none[0].status, 'consigliato');
  assert.ok(none.slice(1).every((x) => x.status === 'da fare'));
  const st = S.pathStatus({ passi: { last: '2026-12-18' }, 'studio-sg': { last: null } });
  assert.deepEqual(st.slice(0, 4).map((x) => x.status), ['fatto', 'consigliato', 'fatto', 'da fare']);
  assert.equal(st.filter((x) => x.status === 'consigliato').length, 1);
  // tutto fatto: nessun consigliato
  const all = Object.fromEntries(S.pathStages().map((x) => [x.id, { last: null }]));
  assert.ok(S.pathStatus(all).every((x) => x.status === 'fatto'));
  // ProgressStore: la tappa è fatta solo con un giro intero pulito e regolare; si rilegge dallo storage
  const { mem, st: store } = memStore();
  store.record(cleanRun('passi', { rhythm: { bpm: 60, steady: 90, intervals: 30 } }), '2026-12-18');
  assert.equal(S.pathStatus(store.data.stages)[0].status, 'fatto');
  store.record(cleanRun('studio-al', { rhythm: { bpm: 66, steady: 40, intervals: 30 } }), '2026-12-18');
  assert.equal(S.pathStatus(store.data.stages)[1].status, 'consigliato', 'ritmo irregolare: la tappa non è fatta');
  const again = new S.ProgressStore({ getItem: (k) => mem[k] ?? null, setItem: () => {} });
  assert.deepEqual(again.data.stages, { passi: { last: '2026-12-18' } });
  // i record musicali salvati prima (aggregati, senza sapere se il giro era mirato) non fanno una tappa
  const old = { 'dieciDita.suona.v2': JSON.stringify({ v: 2, songs: { passi: { runs: 3, bestAccuracy: 100, bestTempo: 72, last: '2026-12-17' } }, stages: { ode: { last: null }, passi: 'x' } }) };
  const fromOld = new S.ProgressStore({ getItem: (k) => old[k] ?? null, setItem: () => {} });
  assert.equal(fromOld.song('passi').bestTempo, 72, 'record intatti');
  assert.deepEqual(fromOld.data.stages, {}, 'solo tappe vere e voci valide');
  assert.equal(S.pathStatus(fromOld.data.stages)[0].status, 'consigliato');
});

test('tappa fatta solo col suo testo intero: mai con un giro mirato, una frase, un salto o senza ritmo misurato', () => {
  // un giro mirato sulla J di «A e L» non usa le lettere nuove della tappa
  const texts = S.targetedTexts('j', S.songById('studio-al'));
  assert.ok(texts.every((t) => !/[al]/.test(t)), texts.join(' | '));
  const cases = {
    mirato: cleanRun('studio-al', { target: 'j', texts }),
    frase: cleanRun('studio-al', { only: 0 }),
    indietro: cleanRun('studio-al', { jumps: { back: 1, skipped: 0 } }),
    avanti: cleanRun('studio-al', { jumps: { back: 0, skipped: 2 } }),
    'senza ritmo': cleanRun('studio-al', { rhythm: null }),
    'ritmo fuori scala': cleanRun('studio-al', { rhythm: { bpm: 400, steady: 100, intervals: 30 } }),
    'Segue te non misurato': cleanRun('studio-al', { follow: { measured: false, steady: null, reachedPct: 100, reachedBpm: 66 } }),
    'Segue te irregolare': cleanRun('studio-al', { follow: { measured: true, steady: 40, reachedPct: 100, reachedBpm: 66 } }),
    'precisione 94%': cleanRun('studio-al', { accuracy: 94, errors: 2 }),
    'testo della canzone': cleanRun('studio-al', { mode: 'testo' }),
  };
  for (const [why, s] of Object.entries(cases)) {
    assert.equal(S.stagePassed(s), false, why);
    const { st } = memStore();
    st.record(s, '2026-12-18');
    assert.equal(st.data.stages['studio-al'], undefined, why);
    assert.notEqual(S.pathStatus(st.data.stages).find((x) => x.id === 'studio-al').status, 'fatto', why);
  }
  // il giro mirato aggiorna ancora il record musicale del brano (stessa melodia), ma non la tappa
  const { st } = memStore();
  st.record(cases.mirato, '2026-12-18');
  assert.equal(st.song('studio-al').bestTempo, 66);
  // il giro intero sì, anche con «Segue te» regolare
  assert.equal(S.stagePassed(cleanRun('studio-al', { rhythm: null, follow: { measured: true, steady: 80, reachedPct: 60, reachedBpm: 40 } })), true);
  const r = st.record(cleanRun('studio-al'), '2026-12-18');
  assert.equal(r.stage, true);
  assert.equal(S.pathStatus(st.data.stages).find((x) => x.id === 'studio-al').status, 'fatto');
  // un brano fuori dal percorso non diventa una tappa
  st.record(cleanRun('ode'), '2026-12-18');
  assert.equal(st.data.stages.ode, undefined);
  // l'azzeramento toglie anche le tappe
  st.reset();
  assert.deepEqual(st.data.stages, {});
});

test('fine giro su una tappa: consiglio e verdetto seguono le stesse regole della tappa fatta', () => {
  const al = S.songById('studio-al');
  const base = cleanRun('studio-al', { worst: null, keyErrors: {} });
  for (const s of [
    { ...base, rhythm: null },
    { ...base, rhythm: { bpm: 400, steady: 100, intervals: 30 } },
    { ...base, rhythm: null, follow: { measured: false, steady: null, reachedPct: 100, reachedBpm: 66 } },
    { ...base, jumps: { back: 1, skipped: 0 } },
  ]) {
    const a = S.advice(s, { bpm: 66, song: al, layout: 'it' });
    assert.notEqual(a.kind, 'next', a.text);
    assert.ok(!/Prossima tappa/.test(a.text), a.text);
    assert.equal(a.stage, true);
    assert.match(a.text, /«Studio: S e G»/, 'la tappa dopo resta nominata, mai un blocco');
  }
  // giro mirato pulito su una tappa: si torna alla tappa intera, non a un brano fuori percorso
  const tg = S.advice({ ...base, target: 'j', texts: S.targetedTexts('j', al) }, { bpm: 66, song: al, layout: 'it' });
  assert.equal(tg.kind, 'stage');
  assert.match(tg.text, /«Studio: A e L»/);
  assert.ok(!/Inno/.test(tg.text), tg.text);
  // anche dopo una frase sola il passo è il brano intero della tappa, mai un'altra canzone
  assert.equal(S.advice({ ...base, only: 1, rhythm: { bpm: 66, steady: 90, intervals: 12 } }, { bpm: 66, song: al }).kind, 'whole');
  // Segue te con dati discordanti: verdetto e consiglio usano la regolarità del tempo seguito
  const disc = { ...base, rhythm: { bpm: 66, steady: 100, intervals: 30 }, follow: { measured: true, steady: 40, reachedPct: 100, reachedBpm: 66 } };
  const v = S.verdict(disc, { song: al, bpm: 66 });
  const a = S.advice(disc, { bpm: 66, song: al });
  assert.ok(!/a tempo|regolare/.test(v), v);
  assert.match(a.text, /regolarità 40%/);
  const disc2 = { ...base, rhythm: { bpm: 66, steady: 40, intervals: 30 }, follow: { measured: true, steady: 90, reachedPct: 100, reachedBpm: 66 } };
  assert.match(S.verdict(disc2, { song: al, bpm: 66 }), /^Pulito e a tempo/);
  assert.equal(S.advice(disc2, { bpm: 66, song: al }).kind, 'next');
  // consiglio «Prossima tappa» <=> la tappa si registra come fatta
  for (const s of [base, disc, disc2, { ...base, rhythm: null }, { ...base, jumps: { back: 1, skipped: 0 } }]) {
    const a2 = S.advice(s, { bpm: 66, song: al });
    assert.equal(a2.kind === 'next', S.stagePassed(s), JSON.stringify(s.follow || s.rhythm));
  }
});

test('fine giro su una tappa: «Prossima tappa» con precisione ≥95% e ritmo regolare, altrimenti ripeti o giro mirato', () => {
  const al = S.songById('studio-al');
  const clean = { accuracy: 100, worst: null, errors: 0, only: null, keyErrors: {} };
  const ok = S.advice({ ...clean, rhythm: { bpm: 50, steady: 90, intervals: 30 } }, { bpm: 66, song: al, layout: 'it' });
  assert.equal(ok.kind, 'next');
  assert.equal(ok.song, 'studio-sg');
  assert.equal(ok.stage, true);
  assert.match(ok.text, /Prossima tappa: «Studio: S e G» \(nuove: s g\)/);
  // con «Segue te» vale la regolarità del tempo seguito, a qualunque tempo raggiunto
  const fol = S.advice({ ...clean, rhythm: null, follow: { measured: true, steady: 80, reachedPct: 60, startPct: 100 } }, { bpm: 66, song: al });
  assert.equal(fol.kind, 'next');
  // ritmo irregolare: si ripete la tappa (mai un blocco: la tappa dopo è nominata)
  const irr = S.advice({ ...clean, rhythm: { bpm: 66, steady: 50, intervals: 30 } }, { bpm: 66, song: al });
  assert.equal(irr.kind, 'again');
  assert.match(irr.text, /regolarità 50%.*«Studio: S e G»/);
  // stonature: giro mirato sulla lettera più sbagliata
  const bad = S.advice({ ...clean, accuracy: 85, errors: 5, keyErrors: { l: 4, a: 1 }, rhythm: { bpm: 66, steady: 90, intervals: 30 } }, { bpm: 66, song: al });
  assert.equal(bad.kind, 'review');
  assert.equal(bad.letter, 'l');
  // la canzone di ripasso porta al gruppo dopo
  const luna = S.advice({ ...clean, rhythm: { bpm: 80, steady: 90, intervals: 30 } }, { bpm: 80, song: S.songById('chiaro-di-luna') });
  assert.match(luna.text, /«Studio: E e I» \(nuove: e i\)/);
  const toSong = S.advice({ ...clean, rhythm: { bpm: 72, steady: 90, intervals: 30 } }, { bpm: 72, song: S.songById('studio-ei') });
  assert.match(toSong.text, /«Fra Martino» \(ripasso\)/);
  // frase sola o giro mirato: niente tappa dopo (il mirato riporta alla tappa intera)
  assert.notEqual(S.advice({ ...clean, only: 1, rhythm: { bpm: 66, steady: 90, intervals: 12 } }, { bpm: 66, song: al }).stage, true);
  assert.equal(S.advice({ ...clean, target: 'a', rhythm: { bpm: 66, steady: 90, intervals: 30 } }, { bpm: 66, song: al }).kind, 'stage');
  // ultima tappa: si torna al consiglio di sempre
  const last = S.advice({ ...clean, rhythm: { bpm: 100, steady: 90, intervals: 30 } }, { bpm: 100, song: S.songById('jingle-bells') });
  assert.notEqual(last.stage, true);
  assert.equal(S.nextStage('jingle-bells'), null);
  assert.equal(S.nextStage('santa-lucia'), null);
  assert.equal(S.nextStage('passi').id, 'studio-al');
});

test('maestro: lettere nuove della tappa all\'inizio (dito, fila, ritorno a casa), una volta sola, mai prima della postura', () => {
  const ro = S.songById('studio-ro');
  const t = MA.advise({ moment: 'start', song: ro, layout: 'it' });
  assert.equal(t.id, 'new-studio-ro');
  assert.equal(t.title, 'Lettere nuove');
  assert.match(t.text, /«r» con l'indice sinistro, in alto: allunga il dito e torna su F/);
  assert.match(t.text, /«o» con l'anulare destro, in alto: allunga il dito e torna su L/);
  assert.equal(MA.advise({ moment: 'start', song: ro, layout: 'it', last: 'new-studio-ro' }), null, 'mai di fila');
  assert.match(MA.advise({ moment: 'start', song: ro, layout: 'it', firstEver: true }).id, /^posture/);
  assert.match(MA.newLetters(S.songById('studio-al'), 'it').text, /«a» con il mignolo sinistro: è il suo tasto di casa/);
  assert.equal(MA.newLetters(S.songById('fra-martino'), 'it'), null, 'canzone di ripasso: niente lettere nuove');
  assert.equal(MA.newLetters(S.songById('santa-lucia'), 'it'), null);
  assert.equal(S.stageLetters(S.stageOf('studio-ro')), 'nuove: r o');
  assert.equal(S.stageLetters(S.stageOf('brilla')), 'ripasso');
});

test('canzoni di ripasso: la descrizione non anticipa lettere della tappa dopo', () => {
  assert.equal(S.songById('ponte-di-londra').focus, 'Ripasso con P H B Z');
  for (const st of S.pathStages().filter((x) => !x.newLetters)) assert.ok(!/tutte le lettere/.test(st.song.focus || ''), st.id);
});
