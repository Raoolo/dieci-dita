// Test del nucleo della prova "Suona" (spartito, testi, sessione, frase mirata). Uso: node --test tests/suona-core.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const music = require('../js/music.js');
const S = require('../js/suona/core.js');

test('spartito: le 62 note di DD.music.TUNES ode, frasi 15/15/17/15, Do4 = 60', () => {
  const ode = music.TUNES.find((t) => t.id === 'ode');
  const sc = S.score();
  assert.deepEqual(sc.phrases.map((p) => p.length), [15, 15, 17, 15]);
  assert.deepEqual(sc.phrases.flat().map((n) => n.midi), ode.notes.map((s) => 60 + s));
  assert.equal(sc.phrases[0][0].midi, 64, 'si apre con Mi4');
  assert.equal(S.RHYTHM.length, 62);
  // ogni frase dura 16 battiti (quattro battute di 4/4)
  assert.deepEqual(sc.phrases.map((p) => p.reduce((s, n) => s + n.beats, 0)), [16, 16, 16, 16]);
  // durate vere: Mi puntato + croma e minima in chiusura delle frasi 1, 2, 4; crome Mi-Fa nella frase 3
  for (const k of [0, 1, 3]) assert.deepEqual(sc.phrases[k].slice(-3).map((n) => n.beats), [1.5, 0.5, 2]);
  assert.deepEqual(sc.phrases[2].map((n) => n.beats), [1, 1, 1, 1, 1, 0.5, 0.5, 1, 1, 1, 0.5, 0.5, 1, 1, 1, 1, 2]);
  assert.deepEqual([5, 6, 10, 11].map((i) => sc.phrases[2][i].midi), [64, 65, 64, 65], 'le crome sono Mi-Fa');
});

test('testi: lunghezza esatta delle note, niente spazi ai bordi, prima frase da fj sui due Mi', () => {
  const piece = S.buildPiece();
  piece.phrases.forEach((p, i) => {
    assert.equal(p.text.length, S.PHRASE_SIZES[i]);
    assert.equal(p.text, p.text.trim());
    assert.ok(!/  /.test(p.text));
  });
  assert.ok(piece.phrases[0].text.startsWith('fj '));
  assert.deepEqual(piece.phrases[0].notes.slice(0, 2).map((n) => n.midi), [64, 64]);
  // parole vere: tutte tranne "fj" stanno nel vocabolario
  for (const w of piece.phrases.flatMap((p) => p.text.split(' ')).filter((w) => w !== 'fj')) assert.ok(S.WORDS.includes(w), w);
  assert.throws(() => S.buildPiece(['troppo corta', 'x', 'y', 'z']));
});

test('sessione: una nota per carattere giusto (Spazio compreso), niente su errore, maiuscola o pausa', () => {
  let t = 0;
  const r = new S.SuonaRun({ now: () => t });
  const notes = [];
  const feed = (ch) => { const res = r.input(ch); if (res.result === 'ok') notes.push(res.note); return res; };
  assert.equal(feed('k').result, 'error');
  assert.equal(feed('F').result, 'caps');
  assert.equal(r.pos, 0);
  feed('f'); feed('j'); feed(' ');
  assert.deepEqual(notes.map((n) => [n.ch, n.midi]), [['f', 64], ['j', 64], [' ', 65]], 'lo spazio suona il Fa');
  r.pause(); t += 5000;
  assert.equal(feed('l').result, 'ignored');
  r.resume();
  assert.equal(r.errors, 1);
  assert.deepEqual(r.keyErrors, { f: 1 });
  // fino in fondo: 62 note esatte
  while (!r.done) feed(r.expected);
  assert.equal(notes.length, 62);
  assert.deepEqual(notes.map((n) => n.midi), S.score().phrases.flat().map((n) => n.midi));
  assert.equal(feed('a').result, 'ignored');
  assert.equal(r.playedNotes, 62, 'a fine giro tutte le 62 note');
  assert.equal(r.activeMs(), 0, 'tempo fermo in pausa (orologio finto immobile fuori dalla pausa)');
});

test('anteprima: stesse note a 60/80/100 BPM, tempi scalati', () => {
  const p = S.buildPiece().phrases[2];
  const at = Object.fromEntries(S.BPM_CHOICES.map((b) => [b, S.schedule(p, b)]));
  for (const b of S.BPM_CHOICES) {
    assert.deepEqual(at[b].map((e) => e.midi), p.notes.map((n) => n.midi));
    const total = at[b].at(-1).t + at[b].at(-1).dur;
    assert.ok(Math.abs(total - 16 * 60 / b) < 1e-9, `16 battiti a ${b}`);
  }
  at[100].forEach((e, i) => assert.ok(Math.abs(e.t * 100 - at[60][i].t * 60) < 1e-9));
});

test('frase mirata: stessa melodia, lunghezze esatte, molte volte la lettera, parole vere', () => {
  for (const ch of 'flaserdiom') {
    const texts = S.targetedTexts(ch);
    const piece = S.buildPiece(texts);           // lancia se le lunghezze non tornano
    assert.ok(texts[0].startsWith('fj '));
    const joined = texts.join(' ');
    const n = Array.from(joined).filter((c) => c === ch).length;
    assert.ok(n >= 6, `«${ch}» ${n} volte in ${JSON.stringify(texts)}`);
    for (const w of joined.split(' ').filter((w) => w !== 'fj')) assert.ok(S.WORDS.includes(w), w);
    assert.equal(piece.phrases.length, 4);
  }
  const jt = S.targetedTexts('j');
  assert.ok(Array.from(jt.join('')).filter((c) => c === 'j').length >= 4);
});

test('lettera più sbagliata e confronto tra giri', () => {
  assert.deepEqual(S.worstLetter({ ' ': 9, r: 3, e: 3, d: 1 }), { ch: 'e', n: 3 });
  assert.equal(S.worstLetter({ ' ': 2 }), null);
  const prev = { accuracy: 90.5, keyErrors: { r: 4 } };
  const cur = { accuracy: 97, keyErrors: { r: 1 }, target: 'r' };
  assert.equal(S.compareText(prev, cur), 'Sulla «r»: 4 stonature prima, 1 stonatura adesso. Intonazione dal 90,5% al 97%.');
});

test('tempo: preset 60/80/100 e tempo di Beethoven (minima = 80, quindi 160 a semiminima), valori liberi limitati', () => {
  assert.deepEqual(S.BPM_PRESETS.map((p) => p.bpm), [60, 80, 100, 160]);
  assert.equal(S.BEETHOVEN_BPM, 160);
  assert.equal(S.clampBpm(72), 72);
  assert.equal(S.clampBpm(72.6), 73);
  assert.equal(S.clampBpm(10), S.BPM_MIN);
  assert.equal(S.clampBpm(999), S.BPM_MAX);
  assert.equal(S.clampBpm('abc'), null);
  assert.ok(S.BPM_MIN <= 40 && S.BPM_MAX >= 200);
  // a 160 la frase con le crome dura 6 secondi (16 battiti), la croma 187,5 ms
  const p3 = S.buildPiece().phrases[2];
  const ev = S.schedule(p3, 160);
  assert.ok(Math.abs(ev.at(-1).t + ev.at(-1).dur - 6) < 1e-9);
  assert.ok(Math.abs(ev[6].t - ev[5].t - 0.1875) < 1e-9);
});

test('guida del ritmo: la prossima nota cade dopo la durata scritta di quella appena suonata, dal tasto vero', () => {
  const p3 = S.buildPiece().phrases[2];
  // dopo la quinta nota (semiminima) a 160: 375 ms; dopo la croma: 187,5 ms; dopo la minima finale a 60: 2 s
  assert.equal(S.cueAfter(1000, 1, 160).due, 1375);
  assert.equal(S.cueAfter(1000, p3.notes[5].beats, 160).due, 1187.5);
  assert.deepEqual(S.cueAfter(500, 2, 60), { from: 500, due: 2500, ms: 2000 });
  // si riallinea: chi esita riparte dal suo tasto, non da una griglia
  const late = S.cueAfter(9000, 1, 80);
  assert.equal(late.due - late.from, 750);
});

test('frase singola: si suona solo quella frase, anche la 4 senza fare le altre; riepilogo con l\'ambito', () => {
  let t = 0;
  const r = new S.SuonaRun({ now: () => t, only: 3 });
  assert.equal(r.phraseIndex, 3);
  assert.equal(r.expected, 'f');
  assert.equal(r.totalNotes, 15);
  const notes = [];
  while (!r.done) { const res = r.input(r.expected); notes.push(res.note.midi); t += 100; }
  assert.deepEqual(notes, S.score().phrases[3].map((n) => n.midi));
  assert.equal(r.playedNotes, 15);
  const s = r.summary();
  assert.equal(s.only, 3);
  assert.equal(s.notes, 15);
  assert.equal(S.scopeKey(s), 'ode/frase-4');
  assert.equal(S.scopeKey(new S.SuonaRun().summary()), 'ode/brano');
  assert.throws(() => new S.SuonaRun({ only: 4 }));
});

test('confronto solo tra giri dello stesso ambito: una frase non si confronta con il brano intero', () => {
  const hist = [
    { song: 'ode', only: null, accuracy: 90, keyErrors: { r: 3 } },
    { song: 'ode', only: 1, accuracy: 80, keyErrors: { e: 2 } },
    { song: 'ode', only: null, accuracy: 95, keyErrors: { r: 1 } },
  ];
  assert.equal(S.previousOfScope(hist, { song: 'ode', only: 1 }), hist[1]);
  assert.equal(S.previousOfScope(hist, { song: 'ode', only: null }), hist[2]);
  assert.equal(S.previousOfScope(hist, { song: 'ode', only: 2 }), null);
  assert.equal(S.previousOfScope(hist, { song: 'brilla', only: null }), null);
});

test('tempo suonato: l\'ascolto non conta, né prima né dopo il primo tasto', () => {
  let t = 0;
  const r = new S.SuonaRun({ now: () => t });
  r.hold(true); t += 30000; r.hold(false);       // ascolto prima di cominciare
  r.input('f'); t += 1000; r.input('j');
  r.hold(true); t += 24000;                       // ascolto a metà
  assert.equal(r.activeMs(), 1000);
  r.input(' ');                                   // scrivere chiude l'ascolto
  t += 500;
  assert.equal(r.activeMs(), 1500);
  assert.equal(r.held, false);
});

// ---------- Catalogo (js/suona/songs.js, caricato prima di core.js come nella pagina) ----------
const { SONGS } = require('../js/suona/songs.js');
const near = (a, b, eps = 1e-9) => Math.abs(a - b) < eps;

test('catalogo: Inno alla gioia per primo e invariato, poi tutti i brani extra, ognuno costruibile', () => {
  const cat = S.catalog();
  assert.equal(cat[0].id, 'ode');
  assert.deepEqual(cat.slice(1).map((s) => s.id), SONGS.map((s) => s.id));
  assert.equal(S.songById('ode'), cat[0]);
  assert.equal(S.songById('nessuno'), null);
  const ode = cat[0];
  assert.deepEqual(ode.phrases.map((p) => p.text), S.BASE_TEXTS);
  assert.deepEqual(ode.phrases.flatMap((p) => p.notes.map((n) => [n.midi, n.beats])), S.score().phrases.flat().map((n) => [n.midi, n.beats]));
  assert.equal(ode.bpm, S.BEETHOVEN_BPM);
  assert.deepEqual(S.buildPiece(), S.buildPiece(S.BASE_TEXTS, ode), 'buildPiece senza argomenti = Inno alla gioia');
  for (const song of cat) {
    const piece = S.buildPiece(undefined, song);
    assert.equal(piece.id, song.id);
    assert.equal(piece.phrases.length, song.phrases.length);
    piece.phrases.forEach((p, i) => p.notes.forEach((n, j) => assert.equal(n.ch, song.phrases[i].text[j])));
    assert.ok(Number.isInteger(song.level) && song.level >= 1 && song.level <= S.maxLevel() && S.maxLevel() <= 10, `${song.id} livello ${song.level}`);
    assert.ok(['classica', 'pop', 'elettronica', 'popolare italiana'].includes(song.style));
    assert.ok(song.focus.length > 10);
  }
});

test('ogni brano si suona per intero e per frase, una nota per carattere giusto, con le altezze dello spartito', () => {
  for (const song of S.catalog()) {
    let t = 0;
    const r = new S.SuonaRun({ song, now: () => t });
    const midi = [];
    while (!r.done) { const res = r.input(r.expected); midi.push(res.note.midi); t += 250; }
    assert.deepEqual(midi, song.phrases.flatMap((p) => p.notes.map((n) => n.midi)), song.id);
    assert.equal(r.summary().song, song.id);
    song.phrases.forEach((p, k) => {
      const one = new S.SuonaRun({ song, only: k });
      const got = [];
      while (!one.done) got.push(one.input(one.expected).note.midi);
      assert.deepEqual(got, p.notes.map((n) => n.midi), `${song.id} frase ${k + 1}`);
    });
  }
});

test('fraseggio: battuta e levare del brano (Per Elisa in 3/8 con levare), intensità sempre tra 0,3 e 0,8', () => {
  const ode = S.buildPiece();
  // Inno alla gioia invariato con i parametri di battuta di default
  ode.phrases.forEach((p) => p.notes.forEach((n, i) => assert.equal(S.expression(p.notes, i, { beatsPerBar: 4, pickup: 0 }), S.expression(p.notes, i))));
  for (const song of S.catalog()) {
    const piece = S.buildPiece(undefined, song);
    for (const p of piece.phrases) p.notes.forEach((n, i) => { const v = S.expression(p.notes, i, piece); assert.ok(v >= 0.3 && v <= 0.8, `${song.id} ${v}`); });
  }
  const pe = S.buildPiece(undefined, S.songById('per-elisa'));
  const p0 = pe.phrases[0].notes;
  // levare di mezzo quarto: la terza nota (dopo 0,5) cade sul primo tempo della battuta, più forte della seconda
  assert.ok(S.expression(p0, 2, pe) > S.expression(p0, 1, pe));
});

test('anteprima del brano intero: le frasi una dopo l\'altra, al tempo scelto, da una frase qualsiasi', () => {
  for (const song of S.catalog()) {
    const piece = S.buildPiece(undefined, song);
    const ev = S.schedulePiece(piece, 120);
    const beats = piece.phrases.flatMap((p) => p.notes.map((n) => n.beats));
    assert.equal(ev.length, beats.length);
    let t = 0;
    ev.forEach((e, i) => { assert.ok(near(e.t, t), `${song.id} nota ${i}`); t += beats[i] * 0.5; });
    assert.deepEqual([...new Set(ev.map((e) => e.phrase))], piece.phrases.map((_, k) => k));
    const from = S.schedulePiece(piece, 120, piece.phrases.length - 1);
    assert.equal(from[0].t, 0);
    assert.equal(from.length, piece.phrases.at(-1).notes.length);
  }
});

test('ripasso mirato: per ogni lettera di ogni brano, stessa melodia, lunghezze esatte, la lettera spesso presente', () => {
  for (const song of S.catalog()) {
    const letters = S.lettersOf(song);
    assert.ok(letters.length >= 4 && !letters.includes(' '));
    for (const ch of letters) {
      const texts = S.targetedTexts(ch, song);
      const piece = S.buildPiece(texts, song);               // lancia se le lunghezze non tornano
      assert.equal(piece.phrases.length, song.phrases.length);
      const joined = texts.join(' ');
      const n = Array.from(joined).filter((c) => c === ch).length;
      assert.ok(n >= song.phrases.length, `${song.id} «${ch}» ${n} volte in ${JSON.stringify(texts)}`);
      for (const t of texts) { assert.match(t, /^[a-z]+( [a-z]+)*$/, t); }
      const run = new S.SuonaRun({ song, texts, target: ch });
      assert.equal(run.totalNotes, song.phrases.reduce((s, p) => s + p.notes.length, 0));
    }
  }
  assert.deepEqual(S.targetedTexts('r'), S.targetedTexts('r', S.songById('ode')), 'Inno alla gioia: come prima');
});

test('ritmo misurato sui tempi veri delle note: tempo tenuto e regolarità, pause, ascolto ed errori esclusi', () => {
  const song = S.songById('ode');
  let t = 0;
  const r = new S.SuonaRun({ song, now: () => t });
  // 80 battiti al minuto esatti: semiminima 750 ms
  const play = (k) => { for (let i = 0; i < k; i++) { const res = r.input(r.expected); t += res.note.beats * 750; } };
  play(6);
  r.pause(); t += 60000; r.resume();                 // pausa lunga: l'intervallo che la attraversa non conta
  play(3);
  r.hold(true); t += 20000;                          // ascolto: non conta
  play(3);
  r.input('x'); t += 2000;                           // errore con esitazione: l'intervallo non conta
  play(20);
  const s = r.summary({ bpm: 80 });
  assert.equal(s.rhythm.bpm, 80);
  assert.equal(s.rhythm.steady, 100);
  assert.equal(s.rhythm.intervals, 5 + 2 + 2 + 19);
  // stesso giro più lento del 25% e irregolare a metà
  const st = S.rhythmStats([0, 1000, 2000, 3000, 4000, 4500, 6000, 7000].map((tt, i) => ({ t: tt, beats: 1, gap: i === 0 })));
  assert.equal(st.bpm, 60);
  assert.equal(st.steady, Math.round(100 * 5 / 7));
  assert.equal(S.rhythmStats([{ t: 0, beats: 1, gap: true }, { t: 500, beats: 1, gap: false }]), null, 'troppo pochi intervalli');
  // il tempo non si confonde con i tasti al minuto: crome a 120 = 240 tasti/min, ma il tempo resta 120
  const eighths = Array.from({ length: 9 }, (_, i) => ({ t: i * 250, beats: 0.5, gap: i === 0 }));
  assert.equal(S.rhythmStats(eighths).bpm, 120);
});

test('proposta a fine giro: ripasso della lettera, tempo più alto o brano successivo, senza blocchi', () => {
  const ode = S.songById('ode'), passi = S.songById('passi');
  const base = { accuracy: 98, worst: null, errors: 0, rhythm: { bpm: 80, steady: 90, intervals: 30 } };
  assert.equal(S.advice({ ...base, accuracy: 88, worst: { ch: 'r', n: 4 } }, { bpm: 80, song: ode }).kind, 'review');
  assert.equal(S.advice({ ...base, accuracy: 88, worst: { ch: 'r', n: 4 } }, { bpm: 80, song: ode }).letter, 'r');
  const up = S.advice(base, { bpm: 80, song: ode });
  assert.deepEqual([up.kind, up.pct, up.bpm], ['faster', 60, 96], 'Inno a 80 = 50% del brano: prossimo passo 60%');
  assert.match(up.text, /Prossimo passo: 60% del brano\./);
  assert.ok(!/battiti/.test(up.text), 'nella proposta il tempo si dice in % del brano, senza battiti');
  assert.equal(S.advice({ ...base, rhythm: { bpm: 154, steady: 90, intervals: 30 } }, { bpm: 155, song: ode }).bpm, 160, 'fino al tempo del brano');
  const next = S.advice({ ...base, rhythm: { bpm: 72, steady: 90, intervals: 20 } }, { bpm: 72, song: passi });
  assert.equal(next.kind, 'next');
  assert.equal(S.songById(next.song).level >= passi.level, true);
  assert.notEqual(next.song, 'passi');
  assert.equal(S.advice({ ...base, rhythm: { bpm: 60, steady: 50, intervals: 30 } }, { bpm: 80, song: ode }).kind, 'again');
  assert.equal(S.advice({ ...base, rhythm: null }, { bpm: 80, song: ode }).kind, 'next', 'senza dati di ritmo si va avanti per precisione, senza consigli sul tempo');
  for (const a of [up, next]) assert.ok(a.text.length > 10);
});

test('ambito dei confronti: brano e frase, distinti per brano', () => {
  assert.equal(S.scopeKey({ song: 'ode', only: null }), 'ode/brano');
  assert.equal(S.scopeKey({ song: 'impulso', only: 2 }), 'impulso/frase-3');
  const hist = [{ song: 'ode', only: null, n: 1 }, { song: 'impulso', only: null, n: 2 }];
  assert.equal(S.previousOfScope(hist, { song: 'ode', only: null }).n, 1);
});

test('proposta: frase singola pulita porta al brano intero; stonature solo sullo Spazio chiedono il pollice', () => {
  const ode = S.songById('ode');
  const clean = { accuracy: 100, worst: null, errors: 0, rhythm: { bpm: 80, steady: 95, intervals: 12 } };
  assert.equal(S.advice({ ...clean, only: 2 }, { bpm: 80, song: ode }).kind, 'whole');
  const sp = S.advice({ ...clean, accuracy: 90, errors: 2 }, { bpm: 80, song: ode });
  assert.equal(sp.kind, 'again');
  assert.match(sp.text, /solo sullo Spazio/);
});

test('Per Elisa: il levare vale solo all\'inizio del brano, le frasi 2 e 3 partono in battere', () => {
  const pe = S.buildPiece(undefined, S.songById('per-elisa'));
  assert.deepEqual(pe.phrases.map((p) => p.start), [0, 3.5, 6.5]);
  assert.equal(S.barPos(pe, 0, 0), 1, 'la prima nota è levare (secondo ottavo di 3/8)');
  assert.equal(S.barPos(pe, 0, 2), 0);
  assert.equal(S.barPos(pe, 1, 0), 0, 'il Si iniziale della frase 2 è in battere');
  assert.equal(S.barPos(pe, 2, 0), 0, 'il primo Mi della frase 3 è in battere');
  assert.notEqual(S.barPos(pe, 2, 2), 0, 'il secondo Mi no');
  const p3 = pe.phrases[2].notes, m3 = { ...pe, start: pe.phrases[2].start };
  assert.ok(S.expression(p3, 0, m3) > S.expression(p3, 2, m3), 'accento sul primo Mi');
  // stesso accento in ascolto (schedule) e mentre si scrive (SuonaRun), anche con la frase da sola
  const ev = S.schedule(pe.phrases[2], 60, m3);
  const run = new S.SuonaRun({ song: S.songById('per-elisa'), only: 2 });
  assert.equal(run.input(run.expected).note.vel, ev[0].vel);
  // Inno alla gioia: frasi da 16 battiti, nulla cambia
  const ode = S.buildPiece();
  assert.deepEqual(ode.phrases.map((p) => p.start), [0, 16, 32, 48]);
});

test('consiglio: senza ritmo misurabile niente frasi sul tempo; più veloce del tempo scelto non è «a tempo»', () => {
  // brano fuori dal percorso (le tappe del percorso hanno un consiglio a parte: la tappa dopo)
  const sl = S.songById('santa-lucia'), ode = S.songById('ode');
  const clean = { accuracy: 100, worst: null, errors: 0 };
  for (const rhythm of [null, { bpm: 400, steady: 100, intervals: 6 }]) {
    for (const only of [0, null]) {
      const a = S.advice({ ...clean, rhythm, only }, { bpm: 90, song: sl });
      assert.ok(!/a tempo|regolarit|battiti al minuto/.test(a.text), a.text);
      assert.notEqual(a.kind, 'faster');
      assert.match(a.text, rhythm ? /troppo veloce/ : /non si è potuto misurare/);
    }
  }
  const fast = S.advice({ ...clean, rhythm: { bpm: 120, steady: 95, intervals: 30 } }, { bpm: 60, song: ode });
  assert.equal(fast.kind, 'again');
  assert.match(fast.text, /circa il 75% del brano, più veloce del tempo scelto \(38%\)/);
  assert.equal(S.rhythmMeasurable(null), false);
  assert.equal(S.rhythmMeasurable({ bpm: 301, steady: 90 }), false);
  assert.equal(S.rhythmMeasurable({ bpm: 120, steady: 90 }), true);
});

test('lettere del ripasso: quelle del brano più quelle del giro fatto (anche le parole di un ripasso)', () => {
  const sl = S.songById('santa-lucia');
  const texts = S.targetedTexts('d', sl);
  const letters = S.reviewLetters(sl, texts);
  for (const ch of S.lettersOf(sl)) assert.ok(letters.includes(ch));
  for (const ch of texts.join('').replace(/ /g, '')) assert.ok(letters.includes(ch), ch);
  // secondo ripasso su una lettera arrivata dal primo
  const extra = letters.find((c) => !S.lettersOf(sl).includes(c));
  assert.ok(extra, 'il ripasso della D porta lettere nuove');
  const t2 = S.targetedTexts(extra, sl);
  assert.ok(t2.join('').includes(extra));
});

test('percorso: il giro mirato di una tappa usa solo le lettere già introdotte', () => {
  for (const st of S.pathStages()) {
    const allowed = new Set(st.letters + ' ');
    for (const ch of S.lettersOf(st.song)) {
      const texts = S.targetedTexts(ch, st.song);
      assert.equal(texts.length, st.song.phrases.length, st.id);
      texts.forEach((t, k) => {
        assert.equal(t.length, st.song.phrases[k].notes.length, `${st.id} «${ch}»: «${t}»`);
        for (const c of t) assert.ok(allowed.has(c), `${st.id}, ripasso della «${ch}»: «${t}» usa «${c}»`);
      });
      assert.ok(texts.join('').includes(ch), `${st.id}: ripasso della «${ch}» senza la lettera`);
    }
  }
});

// ---------- Progressi salvati nel browser (solo aggregati, chiave separata) ----------
function fakeStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), map: m };
}
const run = (over = {}) => ({ song: 'passi', only: null, accuracy: 96, errors: 1, target: null, rhythm: { bpm: 70, steady: 90, intervals: 30 }, ...over });

test('progressi: chiave dieciDita.suona.v2, giri completi per brano, migliori risultati, data, tempo e ultimo brano', () => {
  assert.equal(S.STORE_KEY, 'dieciDita.suona.v2');
  assert.equal(S.LEGACY_KEY, 'dieciDita.suona.v1');
  const st = fakeStorage();
  const p = new S.ProgressStore(st);
  assert.deepEqual(p.song('passi'), null);
  const a = p.record(run(), '2026-12-14');
  assert.deepEqual(a.records, { accuracy: false, tempo: false });
  assert.equal(a.first, true);
  assert.deepEqual(p.song('passi'), { bestAccuracy: 96, bestTempo: 70, runs: 1, last: '2026-12-14' });
  const b = p.record(run({ accuracy: 99, rhythm: { bpm: 82, steady: 88, intervals: 30 } }), '2026-12-15');
  assert.deepEqual(b.records, { accuracy: true, tempo: true });
  assert.deepEqual([b.prev.bestAccuracy, b.prev.bestTempo], [96, 70]);
  // tempo non regolare, non misurabile o con troppe stonature: non diventa record
  for (const r of [{ bpm: 150, steady: 50, intervals: 30 }, { bpm: 400, steady: 100, intervals: 30 }, null]) p.record(run({ accuracy: 97, rhythm: r }), '2026-12-16');
  p.record(run({ accuracy: 80, rhythm: { bpm: 140, steady: 95, intervals: 30 } }), '2026-12-16');
  assert.deepEqual(p.song('passi'), { bestAccuracy: 99, bestTempo: 82, runs: 6, last: '2026-12-16' });
  // le frasi da sole non contano come giri del brano
  assert.equal(p.record(run({ only: 1, accuracy: 100 }), '2026-12-17'), null);
  assert.equal(p.song('passi').runs, 6);
  p.setTempo('passi', 75); p.setLastSong('brilla');
  const saved = JSON.parse(st.getItem(S.STORE_KEY));
  assert.deepEqual(Object.keys(saved).sort(), ['guide', 'hands', 'lastSong', 'layout', 'listenAt', 'lyrics', 'maestro', 'pianist', 'pianistSongs', 'scroll', 'settings', 'songs', 'stages', 'tempoMode', 'tempos', 'v']);
  assert.deepEqual([saved.tempos.passi, saved.lastSong], [75, 'brilla']);
  // un'altra pagina rilegge gli stessi dati
  const again = new S.ProgressStore(st);
  assert.deepEqual([again.tempo('passi'), again.lastSong, again.song('passi').runs], [75, 'brilla', 6]);
  assert.equal(again.reset(), true);
  assert.deepEqual(JSON.parse(st.getItem(S.STORE_KEY)).songs, {}, 'azzerato: la v2 resta scritta (vuota), mai cancellata');
  assert.deepEqual([again.tempo('passi'), again.lastSong, again.song('passi')], [null, null, null]);
});

test('progressi: storage assente, che lancia errori o corrotto non rompe nulla', () => {
  const none = new S.ProgressStore(null);
  assert.equal(none.enabled, false);
  none.record(run(), '2026-12-14'); none.setTempo('passi', 90);
  assert.equal(none.song('passi').runs, 1, 'senza storage resta in memoria per la sessione');
  const boom = { getItem() { throw new Error('vietato'); }, setItem() { throw new Error('pieno'); }, removeItem() { throw new Error('no'); } };
  const b = new S.ProgressStore(boom);
  b.record(run(), '2026-12-14'); b.setTempo('passi', 70); b.reset();
  for (const raw of ['{rotto', '[]', '"x"', '{"v":2,"songs":{}}', JSON.stringify({ v: 1, pct: 'veloce', layout: 'xx', guide: 'si', lastSong: 5, songs: { passi: { bestAccuracy: 'tanto', runs: -3, last: 'ieri' }, '': 1 } })]) {
    const st = fakeStorage({ [S.STORE_KEY]: raw });
    const p = new S.ProgressStore(st);
    assert.equal(p.tempo('passi'), null, raw);
    assert.deepEqual([p.layout, p.guideSeen, p.scroll], [null, false, true], raw);
    assert.equal(p.lastSong, null, raw);
    const e = p.song('passi');
    assert.ok(e === null || (e.bestAccuracy === null && e.runs === 0 && e.last === null), raw + ' ' + JSON.stringify(e));
    p.record(run(), '2026-12-14');
    assert.equal(JSON.parse(st.getItem(S.STORE_KEY)).songs.passi.runs, 1, 'dati ripuliti e riscritti');
  }
});

test('progressi con due schede aperte: nessun giro perso, niente dati azzerati che ritornano', () => {
  const st = fakeStorage();
  const a = new S.ProgressStore(st), b = new S.ProgressStore(st);
  a.record(run(), '2026-12-14');                 // A completa un brano
  b.setTempo('passi', 90);                                   // B, aperta prima, cambia solo il tempo
  let d = JSON.parse(st.getItem(S.STORE_KEY));
  assert.equal(d.songs.passi.runs, 1, 'il giro di A resta');
  assert.equal(d.tempos.passi, 90);
  b.record(run({ accuracy: 92 }), '2026-12-15');  // record calcolato sul dato aggiornato, non sulla copia vecchia di B
  d = JSON.parse(st.getItem(S.STORE_KEY));
  assert.deepEqual([d.songs.passi.runs, d.songs.passi.bestAccuracy], [2, 96]);
  // A azzera; B, che aveva caricato i record, cambia tempo: i dati azzerati non tornano
  assert.equal(a.reset(), true);
  b.setTempo('passi', 100);
  d = JSON.parse(st.getItem(S.STORE_KEY));
  assert.deepEqual(d.songs, {}, 'niente giri resuscitati');
  assert.equal(d.tempos.passi, 100);
  // B rilegge (evento storage) e vede lo stato vero
  b.reload();
  assert.equal(b.song('passi'), null);
});

test('progressi: scrittura o azzeramento falliti vengono detti, mai dati per riusciti', () => {
  const m = new Map();
  let fullDisk = false, noRemove = false;
  const st = { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { if (fullDisk) throw new DOMException('pieno', 'QuotaExceededError'); m.set(k, v); }, removeItem: (k) => { if (noRemove) throw new Error('no'); m.delete(k); } };
  const p = new S.ProgressStore(st);
  p.record(run(), '2026-12-14');
  assert.equal(p.saved, true);
  fullDisk = true;
  const r = p.record(run({ accuracy: 99 }), '2026-12-15');
  assert.equal(p.saved, false, 'giro non salvato');
  assert.equal(r.saved, false);
  assert.equal(r.entry.runs, 2, 'il risultato resta per la sessione');
  noRemove = true;                                // disco pieno: l'azzeramento non riesce a scrivere
  assert.equal(p.reset(), false, 'azzeramento non riuscito');
  fullDisk = false;
  assert.ok(m.has(S.STORE_KEY), 'i dati ci sono ancora');
  assert.equal(p.song('passi').runs, 2, 'restano i dati salvati più il giro non salvato di questa pagina');
  // lettura che fallisce: nessuna scrittura alla cieca sopra dati che non si possono leggere
  const blind = { getItem() { throw new Error('vietato'); }, setItem() { throw new Error('non chiamare'); }, removeItem() {} };
  const q = new S.ProgressStore(blind);
  q.setTempo('passi', 80);
  assert.equal(q.saved, false);
});

test('progressi: dopo un azzeramento il giro successivo salva anche brano e tempo attivi', () => {
  const st = fakeStorage();
  const p = new S.ProgressStore(st);
  p.setLastSong('passi'); p.setTempo('passi', 75);
  p.reset();
  p.record(run(), '2026-12-14', { pct: 75 });
  const d = JSON.parse(st.getItem(S.STORE_KEY));
  assert.deepEqual([d.lastSong, d.tempos.passi], ['passi', 75]);
  // anche una frase da sola ricorda brano e tempo, senza contare come giro
  p.reset();
  assert.equal(p.record(run({ only: 0 }), '2026-12-14', { pct: 50 }), null);
  const e = JSON.parse(st.getItem(S.STORE_KEY));
  assert.deepEqual([e.lastSong, e.tempos.passi, e.songs], ['passi', 50, {}]);
});

test('progressi: dati incoerenti o date impossibili scartati; il ripasso mirato del brano intero conta', () => {
  for (const songEntry of [{ runs: 1, bestAccuracy: 'x', last: '2026-99-99' }, { runs: 0, bestAccuracy: 100, bestTempo: 120, last: '2026-12-01' }, { runs: 1, last: '2026-02-30' }]) {
    const st = fakeStorage({ [S.STORE_KEY]: JSON.stringify({ v: 1, songs: { passi: songEntry } }) });
    const p = new S.ProgressStore(st);
    const e = p.song('passi');
    assert.ok(e === null || (e.last === null && (e.runs > 0 || (e.bestAccuracy === null && e.bestTempo === null))), JSON.stringify(e));
    const r = p.record(run({ accuracy: 90 }), '2026-12-14');
    assert.equal(r.entry.bestAccuracy, 90, 'nessun record invisibile sopravvive: ' + JSON.stringify(songEntry));
  }
  const p = new S.ProgressStore(fakeStorage());
  const r = p.record(run({ target: 'k', accuracy: 98 }), '2026-12-14');
  assert.equal(r.entry.runs, 1, 'ripasso mirato del brano intero: stessa melodia, conta come giro');
  assert.equal(S.validDay('2026-02-29'), false);
  assert.equal(S.validDay('2028-02-29'), true);
});

test('progressi non salvati: restano in memoria e si riapplicano sopra la rilettura finché la pagina è aperta', () => {
  const m = new Map();
  let full = true;
  const st = { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { if (full) throw new DOMException('pieno', 'QuotaExceededError'); m.set(k, v); }, removeItem: (k) => m.delete(k) };
  const p = new S.ProgressStore(st);
  const a = p.record(run(), '2026-12-14', { pct: 70 });
  assert.equal(a.saved, false);
  p.setTempo('passi', 90);                                         // la rilettura non cancella il giro non salvato
  assert.equal(p.song('passi').runs, 1);
  const b = p.record(run({ accuracy: 99 }), '2026-12-15');
  assert.deepEqual([b.entry.runs, b.records.accuracy, p.song('passi').bestAccuracy, p.tempo('passi')], [2, true, 99, 90]);
  p.reload();                                           // evento storage da un'altra scheda
  assert.equal(p.song('passi').runs, 2);
  // lo spazio torna: alla prossima modifica si salva tutto quello che era rimasto in memoria
  full = false;
  p.setLastSong('brilla');
  assert.equal(p.saved, true);
  const d = JSON.parse(m.get(S.STORE_KEY));
  assert.deepEqual([d.songs.passi.runs, d.songs.passi.bestAccuracy, d.tempos.passi, d.lastSong], [2, 99, 90, 'brilla']);
  // un'altra scheda nel frattempo aveva salvato un giro su un altro brano: si somma, non si perde
  const other = new S.ProgressStore(st);
  other.record(run({ song: 'brilla' }), '2026-12-16');
  p.record(run(), '2026-12-16');
  const e = JSON.parse(m.get(S.STORE_KEY));
  assert.deepEqual([e.songs.passi.runs, e.songs.brilla.runs], [3, 1]);
});

test('progressi: un miglior tempo senza intonazione valida (sotto 95% o assente) viene scartato', () => {
  for (const entry of [{ runs: 2, bestAccuracy: 80, bestTempo: 150 }, { runs: 1, bestTempo: 150 }]) {
    const p = new S.ProgressStore(fakeStorage({ [S.STORE_KEY]: JSON.stringify({ v: 1, songs: { passi: entry } }) }));
    assert.equal(p.song('passi').bestTempo, null, JSON.stringify(entry));
  }
  const ok = new S.ProgressStore(fakeStorage({ [S.STORE_KEY]: JSON.stringify({ v: 1, songs: { passi: { runs: 1, bestAccuracy: 96, bestTempo: 110 } } }) }));
  assert.equal(ok.song('passi').bestTempo, 110);
});

// ---------- Tastiera completa, maiuscole, tasti morti, brani lunghi, tempo in percentuale ----------
const KB = require('../js/layouts.js');
const N = (text, beats = 1) => ({ text, notes: Array.from(text).map((_, i) => ({ midi: 60 + (i % 8), beats })) });
const LONG = {
  id: 'prova-lunga', title: 'Prova lunga', composer: 'test', style: 'pop', bpm: 100, level: 3, focus: 'maiuscole, cifre e segni',
  beatsPerBar: 4, pickup: 0,
  phrases: Array.from({ length: 40 }, (_, k) => N(['Il sole è alto, 3 gatti.', "L'acqua: 12 rane e più!", 'Perché? Già; ciò va bene', 'Ora 7 note - poi ancora'][k % 4], k % 2 ? 0.5 : 1)),
};

test('passi sulla tastiera: Maiusc con la mano opposta, tasti morti su US, caratteri impossibili', () => {
  assert.deepEqual(S.strokesFor('it', 'f'), [{ key: 'f', shift: false, finger: 'li', shiftFinger: null, dead: false }]);
  assert.deepEqual(S.strokesFor('it', 'F'), [{ key: 'f', shift: true, finger: 'li', shiftFinger: 'rp', dead: false }], 'F: Maiusc destro');
  assert.equal(S.strokesFor('it', 'P')[0].shiftFinger, 'lp', 'P: Maiusc sinistro');
  assert.deepEqual(S.strokesFor('it', 'è').map((x) => x.key), ['è'], 'italiana: è ha il suo tasto');
  assert.deepEqual(S.strokesFor('us', 'è').map((x) => [x.key, x.dead]), [['`', true], ['e', false]], 'US: tasto morto, poi E');
  assert.deepEqual(S.strokesFor('us', 'È').map((x) => [x.key, x.shift]), [['`', false], ['e', true]]);
  assert.deepEqual(S.strokesFor('us', "'").map((x) => x.key), ["'", ' '], 'US: apostrofo = tasto morto + Spazio');
  assert.deepEqual(S.strokesFor('it', '?').map((x) => [x.key, x.shift]), [["'", true]]);
  assert.deepEqual(S.strokesFor('us', '?').map((x) => [x.key, x.shift]), [['/', true]]);
  assert.equal(S.strokesFor('it', '@'), null);
  assert.equal(S.strokesFor('it', 'ab'), null);
  assert.equal(S.fingerFor('it', ' '), 'th');
  assert.equal(S.fingerFor('us', 'ò'), 'rr', 'su US la ò si suona con la O');
  // tutti i caratteri ammessi nei testi si scrivono su entrambe le tastiere
  for (const c of "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789,.;:!?'- àèéìòù")
    for (const lay of ['it', 'us']) assert.ok(S.strokesFor(lay, c), `«${c}» su ${lay}`);
});

test('disponibilità dei brani per tastiera: layout dichiarato e caratteri impossibili, con spiegazione', () => {
  for (const g of S.catalog()) for (const lay of S.LAYOUT_IDS) {
    const a = S.availability(g, lay);
    if (g.layout === 'it' && lay !== 'it') assert.deepEqual(a, { ok: false, missing: [], reason: 'layout' }, g.id);
    else assert.ok(a.ok, `${g.id} su ${lay}: mancano ${a.missing}`);
  }
  assert.deepEqual(S.availability(LONG, 'us'), { ok: true, missing: [], reason: null });
  const itOnly = { ...LONG, layout: 'it' };
  assert.equal(S.availability(itOnly, 'it').ok, true);
  assert.deepEqual(S.availability(itOnly, 'us'), { ok: false, missing: [], reason: 'layout' });
  assert.match(S.availabilityText(itOnly, 'us'), /tastiera italiana/);
  const odd = { ...LONG, phrases: [N('mail@casa £5')] };
  assert.deepEqual(S.availability(odd, 'it').missing, ['@']);
  assert.deepEqual(S.availability(odd, 'us').missing, ['£']);
  assert.match(S.availabilityText(odd, 'it'), /«@»/);
  assert.equal(S.availabilityText(LONG, 'it'), '');
});

test('brano lungo: 40 frasi fino a 24 caratteri, maiuscole, cifre, segni e accenti; una nota per carattere', () => {
  assert.equal(S.songProblem(LONG), null);
  const piece = S.buildPiece(undefined, LONG);
  const total = piece.phrases.reduce((a, p) => a + p.notes.length, 0);
  assert.ok(total >= 380, `${total} note`);
  let t = 0;
  const r = new S.SuonaRun({ song: LONG, now: () => t });
  assert.equal(r.expected, 'I');
  assert.equal(r.input('i').result, 'error', 'minuscola al posto della maiuscola: serve Maiusc');
  assert.equal(r.input('I').result, 'ok');
  const midi = [];
  while (!r.done) { const res = r.input(r.expected); assert.equal(res.result, 'ok'); midi.push(res.note.midi); t += 200; }
  assert.equal(midi.length, total - 1);
  // linea del tempo continua per lo scorrimento
  const tl = S.timeline(piece);
  assert.equal(tl.length, total);
  assert.equal(tl[24].phrase, 1);
  assert.equal(tl[24].beat, 24, 'la frase 2 comincia dopo i 24 battiti della prima');
  assert.equal(S.timeline(piece, 3, 3)[0].beat, 0);
  // ripasso: solo lettere a-z, testi della stessa lunghezza, anche con 40 frasi
  const letters = S.lettersOf(LONG);
  assert.ok(letters.every((c) => /^[a-z]$/.test(c)) && letters.includes('i') && !letters.includes('I'));
  const t0 = Date.now();
  const texts = S.targetedTexts('g', LONG);
  assert.ok(Date.now() - t0 < 3000, `ripasso calcolato in ${Date.now() - t0} ms`);
  S.buildPiece(texts, LONG);
  // la lettera da ripassare: la maiuscola sbagliata conta per la sua minuscola, i segni no
  assert.deepEqual(S.reviewLetterOf({ I: 2, i: 1, ',': 5, ' ': 9 }), { ch: 'i', n: 3 });
  const a = S.advice({ accuracy: 80, worst: { ch: ',', n: 5 }, keyErrors: { ',': 5 }, errors: 5 }, { bpm: 100, song: LONG });
  assert.equal(a.kind, 'again');
  assert.match(a.text, /«,»/);
});

test('catalogo robusto: un brano rotto si scarta, non blocca la pagina', () => {
  assert.match(S.songProblem({ ...LONG, phrases: [{ text: 'abc', notes: [{ midi: 60, beats: 1 }] }] }), /3 caratteri per 1 note/);
  assert.match(S.songProblem({ id: 'x', bpm: 80, phrases: [] }), /nessuna frase/);
  assert.match(S.songProblem(null), /senza id/);
  const saved = globalThis.DDSuona.SONGS;
  globalThis.DDSuona.SONGS = [...saved, { id: 'rotto', bpm: 80, phrases: [{ text: 'ab', notes: [] }] }, LONG];
  const warn = console.warn; const said = []; console.warn = (m) => said.push(m);
  try {
    const ids = S.catalog().map((g) => g.id);
    assert.ok(!ids.includes('rotto') && ids.includes('prova-lunga'));
    assert.equal(said.length, 1);
  } finally { console.warn = warn; globalThis.DDSuona.SONGS = saved; }
});

test('tempo in percentuale del brano: minimo in note al secondo, massimo 200 battiti', () => {
  const ode = S.songById('ode'), passi = S.songById('passi'), elisa = S.songById('per-elisa');
  const M = require('../js/suona/metrics.js');
  assert.equal(S.MIN_NOTES_PER_SEC, M.MIN_NOTES_PER_SEC, 'stesso minimo di metrics.js');
  assert.equal(S.bpmForPct(ode, 100), 160);
  assert.equal(S.bpmForPct(ode, 50), 80);
  assert.equal(S.bpmForPct(passi, 100), 60);
  // minimo del brano: mai sotto 0,8 note al secondo in media (Passi di casa: 34 note in 40 battiti)
  const pb = passi.phrases.flatMap((p) => p.notes).reduce((a, n) => a + n.beats, 0);
  assert.equal(S.minBpm(passi), Math.ceil(0.8 * 60 * pb / 34));
  assert.equal(S.bpmForPct(passi, 50), S.minBpm(passi), 'Passi di casa al 50% cadrebbe sotto il minimo');
  for (const g of S.catalog()) {
    const b = S.minBpm(g);
    const nps = (n, bpm) => n.notes / ((n.beats * 60) / bpm);
    const size = { notes: g.phrases.flatMap((p) => p.notes).length, beats: g.phrases.flatMap((p) => p.notes).reduce((a, n) => a + n.beats, 0) };
    assert.ok(b <= g.bpm, g.id + ': il minimo non supera il tempo del brano');
    if (b < g.bpm) {
      assert.ok(nps(size, b) >= 0.8 - 1e-9, `${g.id}: a ${b} battiti ${nps(size, b)} note al secondo`);
      assert.ok(nps(size, b - 1) < 0.8, `${g.id}: ${b} è il minimo vero`);
    }
  }
  // Per Elisa (sedicesimi a 60): il 50% esiste davvero, non più fermato a 40 battiti
  assert.equal(S.bpmForPct(elisa, 50), 30);
  assert.ok(S.minBpm(elisa) < 30);
  assert.equal(S.bpmForPct({ bpm: 180, phrases: [{ notes: [{ beats: 1 }] }] }, 150), 200, 'mai sopra 200');
  assert.equal(S.clampBpm(5), S.BPM_MIN, 'senza brano vale il limite assoluto');
  assert.equal(S.pctOf(ode, 120), 75);
  assert.equal(S.clampPct('x'), null);
  assert.equal(S.clampPct(1000), S.PCT_MAX);
  // dal 95% in su la proposta porta al 100%, poi al brano successivo
  const clean = { accuracy: 100, worst: null, errors: 0, keyErrors: {}, only: null };
  const a = S.advice({ ...clean, rhythm: { bpm: 152, steady: 95, intervals: 40 } }, { bpm: 152, song: ode });
  assert.deepEqual([a.kind, a.pct, a.bpm], ['faster', 100, 160]);
  const b = S.advice({ ...clean, rhythm: { bpm: 160, steady: 95, intervals: 40 } }, { bpm: 160, song: ode });
  assert.equal(b.kind, 'next');
  // il brano successivo proposto si può suonare sulla tastiera scelta
  globalThis.DDSuona.SONGS = [...require('../js/suona/songs.js').SONGS.map((g) => (g.level === 3 ? { ...g, layout: 'it' } : g))];
  try {
    for (const g of S.catalog()) { const n = S.nextSong(g, 'us'); if (n) assert.ok(S.availability(n, 'us').ok, n.id); }
  } finally { globalThis.DDSuona.SONGS = require('../js/suona/songs.js').SONGS; }
});

test('scorrimento in attesa: corre al tempo scelto verso la nota successiva e lì si ferma', () => {
  const f = { fromBeat: 4, toBeat: 5, at: 1000, bpm: 60 };
  assert.deepEqual(S.followAt(f, 1000), { beat: 4, approach: 1, due: false });
  const mid = S.followAt(f, 1500);
  assert.ok(Math.abs(mid.beat - 4.5) < 1e-9 && Math.abs(mid.approach - 0.5) < 1e-9 && !mid.due);
  assert.deepEqual(S.followAt(f, 9000), { beat: 5, approach: 0, due: true }, 'in ritardo: fermo sulla nota');
  const half = S.followAt({ fromBeat: 0, toBeat: 0.5, at: 0, bpm: 120 }, 250);
  assert.equal(half.due, true, 'croma a 120: 250 ms');
});

test('preferenze: tastiera, guida vista e scorrimento restano anche dopo l\'azzeramento dei progressi', () => {
  const st = fakeStorage();
  const p = new S.ProgressStore(st);
  assert.deepEqual([p.layout, p.guideSeen, p.scroll], [null, false, true]);
  p.setLayout('us'); p.setGuideSeen(); p.setScroll(false); p.setLayout('xx');
  p.record(run(), '2026-12-14', { pct: 75 });
  const q = new S.ProgressStore(st);
  assert.deepEqual([q.layout, q.guideSeen, q.scroll, q.tempo('passi')], ['us', true, false, 75]);
  assert.equal(q.reset(), true);
  const d = JSON.parse(st.getItem(S.STORE_KEY));
  assert.deepEqual([d.layout, d.guide, d.scroll, d.tempos, d.songs], ['us', true, false, {}, {}]);
  // versione di prova: niente storage, niente scritture
  const none = new S.ProgressStore(null);
  none.setGuideSeen(); none.setLayout('us');
  assert.deepEqual([none.guideSeen, none.layout, none.enabled], [true, 'us', false]);
});

test('progressi delle versioni precedenti: il tempo unico diventa il tempo del brano salvato, record intatti', () => {
  const songs = { passi: { bestAccuracy: 97, bestTempo: 70, runs: 3, last: '2026-12-14' } };
  const st = fakeStorage({ [S.STORE_KEY]: JSON.stringify({ v: 1, bpm: 80, lastSong: 'ode', songs }) });
  const p = new S.ProgressStore(st);
  assert.equal(p.tempo('ode'), 50, 'Inno a 80 = 50% del brano');
  assert.equal(p.tempo('passi'), null, 'gli altri brani partono dal tempo consigliato');
  assert.deepEqual(p.song('passi'), songs.passi);
  p.setGuideSeen();                                    // la prima scrittura salva il tempo del brano, senza il vecchio bpm né pct
  const d = JSON.parse(st.getItem(S.STORE_KEY));
  assert.deepEqual([d.tempos, d.bpm, d.pct, d.songs], [{ ode: 50 }, undefined, undefined, songs]);
  const load = (x) => new S.ProgressStore(fakeStorage({ [S.STORE_KEY]: JSON.stringify(x) }));
  // senza brano salvato vale l'Inno (il brano di allora); brano sconosciuto: niente migrazione; pct già presente vince
  assert.equal(load({ v: 1, bpm: 120, songs: {} }).tempo('ode'), 75);
  assert.equal(load({ v: 1, bpm: 66, lastSong: 'passi', songs: {} }).tempo('passi'), 110);
  assert.deepEqual(load({ v: 1, bpm: 60, lastSong: 'boh', songs: {} }).data.tempos, {});
  assert.equal(load({ v: 1, bpm: 60, pct: 40, songs: {} }).tempo('ode'), 40);
  assert.equal(load({ v: 1, pct: 75, lastSong: 'brilla', songs: {} }).tempo('brilla'), 75, 'versione con pct unico');
  // tempo per brano già presente: vince sul vecchio pct; valori impossibili scartati
  const q = load({ v: 1, pct: 40, lastSong: 'brilla', tempos: { brilla: 90, passi: 'x', '': 50, ode: 9999 }, songs: {} });
  assert.deepEqual(q.data.tempos, { brilla: 90 }, 'il vecchio pct non copre un tempo per brano già scelto');
});

test('tempo per brano: ogni brano ricorda il suo; senza scelta si parte dal tempo consigliato', () => {
  const st = fakeStorage();
  const p = new S.ProgressStore(st);
  p.setTempo('passi', 80); p.setTempo('ode', 55); p.setTempo('', 50); p.setTempo('brilla', 'x');
  assert.deepEqual(JSON.parse(st.getItem(S.STORE_KEY)).tempos, { passi: 80, ode: 55 });
  p.record(run({ song: 'brilla' }), '2026-12-14', { pct: 70 });
  assert.deepEqual(new S.ProgressStore(st).data.tempos, { passi: 80, ode: 55, brilla: 70 });
  assert.equal(p.tempo('fra-martino'), null);
  p.reset();
  assert.deepEqual(p.data.tempos, {}, 'l\'azzeramento cancella i tempi scelti');
});

test('tempo consigliato: dal catalogo o da metrics.js, mai sotto il minimo; parole al minuto al tempo dato', () => {
  const M = require('../js/suona/metrics.js');
  for (const g of S.catalog()) {
    const r = S.recommendedPct(g);
    assert.equal(r, Math.max(g.recommendedPct ?? M.metrics(g).recommendedPct, S.minPct(g)), g.id);
    assert.ok(r >= 25 && r <= 100 && r % 5 === 0 || r === S.minPct(g), g.id + ' ' + r);
    assert.ok(S.bpmForPct(g, r) >= S.minBpm(g));
    assert.equal(S.wpmAt(g, g.bpm), M.metrics(g).wpm, g.id);
  }
  assert.equal(S.recommendedPct(S.songById('ode')), 55, 'Inno alla gioia: 55% per iniziare');
  // col testo della canzone si scrivono più lettere per nota: più parole al minuto allo stesso tempo
  const fm = S.songById('fra-martino');
  assert.ok(S.wpmAt(fm, 96, { lyrics: true }) > S.wpmAt(fm, 96));
});

test('primo brano e percorso del catalogo: Passi di casa, poi gruppi per livello e generi', () => {
  assert.equal(S.DEFAULT_SONG, 'passi');
  assert.equal(S.defaultSong().id, 'passi');
  const all = S.GROUPS.flatMap((g) => S.catalogGroup(g.id));
  assert.equal(all.length, S.catalog().length, 'ogni brano in un gruppo solo');
  assert.equal(new Set(all.map((g) => g.id)).size, all.length);
  assert.equal(S.GROUPS[0].id, 'percorso', 'il percorso sta in cima');
  assert.equal(S.catalogGroup('percorso')[0].id, 'passi', 'il percorso comincia da Passi di casa');
  assert.deepEqual(S.catalogGroup('percorso').map((g) => g.id), S.pathStages().map((st) => st.id), 'tappe in ordine');
  for (const g of S.catalogGroup('inizio')) assert.ok(g.level <= 2);
  for (const g of S.catalogGroup('sfide')) assert.ok(g.level >= 5);
  for (const gr of S.GROUPS) {
    const list = S.catalogGroup(gr.id);
    for (let i = 1; i < list.length; i++) assert.ok(list[i - 1].level <= list[i].level, `${gr.id}: ordine per livello`);
  }
  // ogni genere del catalogo ha un filtro e un palco; il filtro tiene solo quel genere
  for (const g of S.catalog()) assert.ok(S.GENRES.some((x) => x.id === g.style), g.style);
  assert.deepEqual(S.GENRES.map((g) => g.stage), ['classica', 'pop', 'elettronica', 'popolare']);
  const el = S.GROUPS.flatMap((g) => S.catalogGroup(g.id, 'elettronica')).map((g) => g.id);
  assert.ok(el.length >= 3 && el.every((id) => S.songById(id).style === 'elettronica'));
  assert.ok(el.includes('impulso') && el.includes('conto-alla-rovescia'));
});

test('respiri (rest): la nota suona per beats - rest, la successiva cade dopo beats; senza rest tutto identico', () => {
  assert.equal(S.restOf({ beats: 2, rest: 1 }), 1);
  for (const bad of [{ beats: 1, rest: 1 }, { beats: 1, rest: -0.5 }, { beats: 1, rest: 'x' }, { beats: 1 }]) assert.equal(S.restOf(bad), 0, JSON.stringify(bad));
  const song = { id: 'r', title: 'R', bpm: 60, level: 1, beatsPerBar: 4, pickup: 0, phrases: [
    { text: 'ab', notes: [{ midi: 60, beats: 2, rest: 1 }, { midi: 62, beats: 1 }] },
    { text: 'cd', notes: [{ midi: 64, beats: 1 }, { midi: 65, beats: 2, rest: 0.5 }] }] };
  const piece = S.buildPiece(null, song);
  assert.deepEqual(piece.phrases[0].notes[0], { midi: 60, beats: 2, ch: 'a', rest: 1 });
  assert.deepEqual(piece.phrases[0].notes[1], { midi: 62, beats: 1, ch: 'b' }, 'nessun campo rest dove non c\'è');
  const ev = S.schedulePiece(piece, 60);
  assert.deepEqual(ev.map((e) => [e.t, e.dur]), [[0, 1], [2, 1], [3, 1], [4, 1.5]], 'attacchi dopo beats, suono per beats - rest');
  const tl = S.timeline(piece);
  assert.deepEqual(tl.map((n) => [n.beat, n.rest || 0]), [[0, 1], [2, 0], [3, 0], [4, 0.5]]);
  assert.equal(S.soundBeats(piece.phrases[0].notes[0]), 1);
  // barretta della striscia: solo la parte che suona
  const L = S.stripLayout(tl, 40);
  assert.ok(L.bars[0] < L.gaps[0] * 0.6, 'la barretta di una nota col respiro copre metà della distanza');
  // brano senza respiri: stessi eventi, stessi numeri di prima (Inno alla gioia)
  const ode = S.buildPiece();
  assert.ok(ode.phrases.every((p) => p.notes.every((n) => !('rest' in n))));
  const evo = S.schedulePiece(ode, 160);
  // calcolo di prima del campo rest, bit per bit: dentro la frase t += beats * battito, tra le frasi t0 += t + dur
  const beat = 60 / 160, old = [];
  let t0 = 0;
  for (const ph of ode.phrases) {
    let t = 0;
    const ev = ph.notes.map((n) => { const e = { t: t0 + t, dur: n.beats * beat }; t += n.beats * beat; return e; });
    old.push(...ev);
    const last = ev.at(-1);
    t0 = last.t + last.dur;
  }
  assert.deepEqual(evo.map((e) => [e.t, e.dur]), old.map((e) => [e.t, e.dur]));
  assert.ok(evo.every((e) => !('rest' in e)));
  // ritmo e scorrimento contano i battiti interi: la sessione non chiede tasti nel respiro
  let now = 0;
  const r = new S.SuonaRun({ song, now: () => now });
  const n = r.input('a').note;
  assert.deepEqual([n.beats, n.rest], [2, 1], 'chi suona sa del respiro');
});

test('brani del catalogo con respiri: rest valido, a sedicesimi, sempre meno della nota', () => {
  let found = 0;
  for (const g of S.catalog()) for (const p of g.phrases) for (const n of p.notes) {
    if (n.rest === undefined) continue;
    found++;
    assert.ok(n.rest > 0 && n.rest < n.beats && Number.isInteger(n.rest * 4), `${g.id}: ${JSON.stringify(n)}`);
  }
  assert.ok(found >= 10, 'i brani nuovi hanno respiri');
});

test('anteprima da una nota qualsiasi: la nota scelta cade a 0, poi il resto del brano', () => {
  const piece = S.buildPiece();
  const all = S.schedulePiece(piece, 120, 1);
  const from = S.scheduleFrom(piece, 120, 1, 5);
  assert.equal(from.length, all.length - 5);
  assert.deepEqual([from[0].phrase, from[0].i, from[0].t], [1, 5, 0]);
  assert.ok(Math.abs(from[1].t - (all[6].t - all[5].t)) < 1e-9);
  const one = S.scheduleFrom(piece, 120, 2, 3, false);
  assert.ok(one.every((e) => e.phrase === 2) && one[0].i === 3 && one[0].t === 0);
  assert.deepEqual(S.scheduleFrom(piece, 120, 0, 0), S.schedulePiece(piece, 120, 0));
});

test('striscia trascinata: si riparte dalla nota scelta, i salti si contano e il giro non vale come record', () => {
  let t = 0;
  const r = new S.SuonaRun({ now: () => t });
  for (const c of 'fj la s') { t += 400; r.input(c); }
  assert.equal(r.playedNotes, 7);
  assert.equal(r.seek(7), false, 'stessa nota: niente salto');
  assert.equal(r.seek(3), true);
  assert.deepEqual([r.phraseIndex, r.pos, r.expected, r.jumps.back, r.jumped], [0, 3, 'l', 1, true]);
  // in avanti, oltre una frase: note saltate contate
  assert.equal(r.seek(20), true);
  assert.deepEqual([r.phraseIndex, r.pos, r.jumps.skipped], [1, 5, 17], 'dalla nota 3 alla 20');
  assert.equal(r.seek(999), true);
  assert.equal(r.playedNotes, r.totalNotes - 1, 'mai oltre l\'ultima nota');
  // il ritmo non misura l'intervallo attraverso il salto
  t += 400; r.input(r.expected);
  assert.equal(r.onsets.at(-1).gap, true);
  const s = r.summary();
  assert.deepEqual(s.jumps, r.jumps);
  assert.match(S.jumpText(s.jumps), /indietro 1 volta e avanti di \d+ note: questo giro non vale come record/);
  assert.equal(S.jumpText({ back: 0, skipped: 0 }), '');
  // frase da sola: il salto resta dentro la frase
  const one = new S.SuonaRun({ only: 2 });
  one.seek(5);
  assert.deepEqual([one.phraseIndex, one.pos], [2, 5]);
  // registro: un giro con salti non cambia record né giri, ma ricorda brano e tempo
  const st = fakeStorage();
  const p = new S.ProgressStore(st);
  p.record(run({ accuracy: 96 }), '2026-12-14');
  const j = p.record(run({ accuracy: 100, rhythm: { bpm: 90, steady: 99, intervals: 30 }, jumps: { back: 1, skipped: 0 } }), '2026-12-15', { pct: 60 });
  assert.equal(j.jumped, true);
  assert.deepEqual(j.records, { accuracy: false, tempo: false });
  assert.deepEqual(p.song('passi'), { bestAccuracy: 96, bestTempo: 70, runs: 1, last: '2026-12-14' });
  assert.equal(p.tempo('passi'), 60);
});

test('versioni: la v1 si importa finché non c\'è la v2; una scheda vecchia che riscrive la v1 non cancella i tempi', () => {
  const st = fakeStorage({ [S.LEGACY_KEY]: JSON.stringify({ v: 1, pct: 70, lastSong: 'brilla', songs: { passi: { bestAccuracy: 97, bestTempo: 70, runs: 3, last: '2026-12-14' } } }) });
  const p = new S.ProgressStore(st);
  assert.deepEqual([p.tempo('brilla'), p.song('passi').runs], [70, 3], 'importati tempo e record della v1');
  assert.equal(st.getItem(S.STORE_KEY), null, 'la lettura non scrive');
  p.setTempo('ode', 55); p.setTempo('passi', 80);
  // la scheda vecchia riscrive la v1 senza tempos: la v2 non cambia
  st.setItem(S.LEGACY_KEY, JSON.stringify({ v: 1, pct: 100, lastSong: 'brilla', guide: true, songs: {} }));
  const q = new S.ProgressStore(st);
  assert.deepEqual(q.data.tempos, { brilla: 70, ode: 55, passi: 80 });
  assert.equal(q.song('passi').runs, 3);
  // azzeramento senza preferenze: la v2 resta (vuota) e la v1 non torna
  assert.equal(q.reset(), true);
  const r = new S.ProgressStore(st);
  assert.deepEqual([r.data.tempos, r.song('passi'), r.lastSong], [{}, null, null], 'niente reimportazione dopo l\'azzeramento');
});

test('tenuta della modalità pianista: una nota col respiro si spegne prima del respiro', () => {
  assert.equal(S.holdCapFor({ beats: 4, rest: 1 }, 60), 3, 'Viale di neon 4r1: 3 battiti, non 4+1');
  assert.equal(S.holdCapFor({ beats: 2 }, 60), 3, 'senza respiro: durata + 1 battito');
});

test('striscia con note saltate: giro parziale, nessun passo avanti, niente confronti falsati', () => {
  const passi = S.songById('passi');
  const r = new S.SuonaRun({ song: passi });
  r.seek(33); r.input(r.expected);
  const s = r.summary({ bpm: 72 });
  assert.equal(s.accuracy, 100);
  assert.equal(S.verdict(s, { song: passi, bpm: 72 }), 'Giro parziale: 1 nota suonata su 34, 0 stonature.');
  assert.deepEqual([S.advice(s, { bpm: 72, song: passi }).kind], ['again']);
  assert.match(S.advice(s, { bpm: 72, song: passi }).text, /saltato delle note/);
  // salti ripetuti: le note saltate si sommano, le note suonate davvero no (Fine, Inizio, Fine, poi una nota)
  const rr = new S.SuonaRun({ song: passi });
  rr.seek(33); rr.seek(0); rr.seek(33); rr.input(rr.expected);
  const ss = rr.summary({ bpm: 72 });
  assert.deepEqual([ss.jumps.skipped, ss.attacked], [66, 1]);
  assert.equal(S.verdict(ss, { song: passi, bpm: 72 }), 'Giro parziale: 1 nota suonata su 34, 0 stonature.');
  // confronti: né il giro con salti né quello dopo si confrontano tra loro
  const clean = { ...s, jumps: { back: 0, skipped: 0 }, accuracy: 90 };
  assert.equal(S.previousOfScope([clean], s), null, 'il giro con salti non ha confronto');
  assert.equal(S.previousOfScope([s], clean), null, 'il giro dopo non si confronta con quello con salti');
  assert.equal(S.previousOfScope([clean, s], { ...clean }), clean);
  // verdetto «a tempo» con gli stessi limiti del consiglio (troppo veloce = non a tempo)
  const fast = { notes: 34, keystrokes: 34, errors: 0, accuracy: 100, rhythm: { bpm: 120, steady: 95, intervals: 30 } };
  assert.equal(S.verdict(fast, { bpm: 90 }), 'Tutte le 34 note giuste, nessuna stonatura.');
});

test('consiglio senza ritmo misurabile: «note tutte giuste» solo senza stonature', () => {
  const ode = S.songById('ode');
  const base = { accuracy: 97, worst: null, keyErrors: { r: 2 }, only: null, rhythm: null };
  assert.match(S.advice({ ...base, errors: 2 }, { bpm: 160, song: ode }).text, /^Precisione dal 95% in su\./);
  assert.match(S.advice({ ...base, errors: 0, accuracy: 100, keyErrors: {} }, { bpm: 160, song: ode }).text, /^Note tutte giuste\./);
});

test('verdetto a fine giro: una frase prima dei numeri; quanto manca al 95%', () => {
  const base = { notes: 36, keystrokes: 38, errors: 2, accuracy: 94.7, rhythm: null };
  assert.equal(S.missingFor95(base), 1);
  assert.equal(S.verdict(base), 'Intonazione 94,7%: con 1 stonatura in meno saresti al 95%.');
  const many = { notes: 36, keystrokes: 46, errors: 10, accuracy: 78.3, rhythm: null };
  assert.equal(S.missingFor95(many), 9, '36 giuste su 37 tasti = 97,3%; su 38 = 94,7%');
  assert.match(S.verdict(many), /10 stonature su 36 note\. Prima la precisione/);
  const three = { notes: 40, keystrokes: 44, errors: 4, accuracy: 90.9 };
  assert.equal(S.missingFor95(three), 2);
  assert.match(S.verdict(three), /con 2 stonature in meno saresti al 95%/);
  assert.equal(S.verdict({ notes: 34, keystrokes: 34, errors: 0, accuracy: 100, rhythm: { bpm: 60, steady: 90, intervals: 30 } }, { bpm: 60 }), 'Pulito e a tempo: 34 note, nessuna stonatura.');
  assert.equal(S.verdict({ notes: 34, keystrokes: 34, errors: 0, accuracy: 100, rhythm: null }), 'Tutte le 34 note giuste, nessuna stonatura.');
  assert.equal(S.verdict({ notes: 34, keystrokes: 35, errors: 1, accuracy: 97.1, rhythm: null }), 'Pulito: 1 stonatura su 34 note.');
  // il riepilogo della sessione ha i tasti premuti
  const r = new S.SuonaRun();
  r.input('x'); r.input('f');
  assert.deepEqual([r.summary().keystrokes, r.summary().errors], [2, 1]);
});


test('attese lunghe dello scorrimento: l\'intervallo non entra nel ritmo e si conta (sequenze identiche, senza errori)', () => {
  const runWith = (wait) => {
    let t = 0;
    const r = new S.SuonaRun({ now: () => t });
    const play = (k) => { for (let i = 0; i < k; i++) { const res = r.input(r.expected); t += res.note.beats * 750; } };
    play(6);
    t += 5000;                     // la striscia ha aspettato 5 secondi oltre la nota
    if (wait) r.markWait();
    play(10);
    return r.summary({ bpm: 80 });
  };
  const withWait = runWith(true), without = runWith(false);
  assert.equal(withWait.waits, 1);
  assert.equal(without.waits, 0);
  assert.deepEqual([withWait.rhythm.bpm, withWait.rhythm.steady], [80, 100], 'esclusa: il ritmo resta quello vero');
  assert.ok(without.rhythm.steady < 100, 'senza esclusione la stessa attesa entra nel ritmo');
  assert.equal(withWait.rhythm.intervals, without.rhythm.intervals - 1, 'esce proprio l\'intervallo dell\'attesa');
  // una stonatura durante l'attesa non consuma l'attesa: conta alla nota giusta
  let t = 0;
  const q = new S.SuonaRun({ now: () => t });
  q.input(q.expected); t += 750; q.markWait(); q.input('x');
  assert.equal(q.waits, 0);
  q.input(q.expected);
  assert.equal(q.waits, 1);
});

test('striscia: distanza proporzionale alla durata, minimo leggibile, massimo per le note lunghe', () => {
  const step = 60;
  const elisa = S.catalog().find((s) => /elisa/i.test(s.id) && s.variant === 'estratto') || S.catalog().find((s) => /elisa/i.test(s.id));
  const tl = S.timeline(elisa);
  const L = S.stripLayout(tl, step, S.shortestBeats(elisa));
  const gapOf = (b) => L.gaps[tl.findIndex((n) => n.beats === b)];
  assert.ok(Math.abs(gapOf(0.25) - S.STRIP.MIN * step) < 1e-6, 'la semicroma è al minimo leggibile');
  assert.ok(Math.abs(gapOf(0.75) / gapOf(0.25) - 3) < 1e-6, 'croma puntata = tre semicrome');
  // dentro la frase la x avanza esattamente della distanza della nota
  for (let j = 1; j < tl.length; j++) if (tl[j].i !== 0) assert.ok(Math.abs(L.xs[j] - L.xs[j - 1] - L.gaps[j - 1]) < 1e-6);
  L.bars.forEach((b, j) => assert.ok(b < L.gaps[j] && b > 0, 'la barretta sta dentro la sua distanza'));
  // brano con quarti e note lunghe: niente sotto il minimo, niente oltre il massimo
  const minu = S.catalog().find((s) => /minuet/i.test(s.id));
  const tm = S.timeline(minu);
  const M = S.stripLayout(tm, step, S.shortestBeats(minu));
  assert.ok(M.gaps.every((g) => g >= S.STRIP.MIN * step - 1e-6 && g <= S.STRIP.MAX * step + 1e-6));
  const q = M.gaps[tm.findIndex((n) => n.beats === 1)], e = M.gaps[tm.findIndex((n) => n.beats === 0.5)];
  assert.ok(Math.abs(q / e - 2) < 1e-6, 'semiminima = due crome');
  assert.equal(M.gaps[tm.findIndex((n) => n.beats === 3)], S.STRIP.MAX * step, 'la minima puntata si ferma al massimo');
  // il passo non scende mai sotto un battito = step (brani lenti restano ariosi)
  const passi = S.catalog().find((s) => s.id === 'brilla');
  assert.equal(S.stripLayout(S.timeline(passi), step, S.shortestBeats(passi)).unit, step);
});

// ---------- Modalità testo della canzone e modalità pianista ----------
const SUNG = (str) => ({ syllables: str.split(/[ |]/), text: str.replace(/\|/g, '') });
const lyricSong = () => ({
  id: 'prova-canto', title: 'Prova', composer: 'Test', style: 'pop', bpm: 60, level: 1, focus: '', beatsPerBar: 4, pickup: 0,
  phrases: [
    { text: 'fjfj', notes: [{ midi: 60, beats: 1 }, { midi: 62, beats: 1 }, { midi: 64, beats: 1 }, { midi: 65, beats: 2 }] },
    { text: 'jfj', notes: [{ midi: 67, beats: 0.5 }, { midi: 65, beats: 0.5 }, { midi: 64, beats: 2 }] },
  ],
  lyrics: { lang: 'it', source: 'test', note: '', phrases: [SUNG("Fra' Mar|ti|no,"), SUNG('dor|mi tu?')] },
});

test('testo: un pezzo per nota, la sillaba con punteggiatura e spazio che la seguono', () => {
  const g = lyricSong();
  assert.deepEqual(S.lyricChunks(g.lyrics.phrases[0], 4), ["Fra' ", 'Mar', 'ti', 'no,']);
  assert.deepEqual(S.lyricChunks(g.lyrics.phrases[1], 3), ['dor', 'mi ', 'tu?']);
  assert.equal(S.lyricChunks(g.lyrics.phrases[1], 4), null, 'sillabe e note devono essere tante quante');
  assert.equal(S.lyricChunks({ syllables: ['dor', 'xx'], text: 'dormi' }, 2), null, 'sillaba che non c\'è');
  assert.equal(S.lyricChunks({ syllables: ['dor', 'mi'], text: 'dormi tu' }, 2), null, 'testo avanzato');
  assert.equal(S.lyricsProblem(g), '');
  assert.equal(S.lyricsProblem({ ...g, lyrics: undefined }), 'brano strumentale');
  assert.equal(S.lyricsProblem({ ...g, lyrics: undefined, lyricsWhy: 'testo non libero da diritti' }), 'testo non libero da diritti');
  assert.match(S.lyricsProblem({ ...g, lyrics: { ...g.lyrics, phrases: [g.lyrics.phrases[0]] } }), /non allineato/);
});

test('testo: la prima lettera di ogni sillaba suona, le altre in silenzio ma giuste; errore non avanza', () => {
  let t = 0;
  const r = new S.SuonaRun({ song: lyricSong(), lyrics: true, now: () => t });
  assert.equal(r.lyrics, true);
  assert.equal(r.piece.phrases[0].text, "Fra' Martino,");
  assert.equal(r.totalNotes, 7, 'le colonne restano le note');
  const sounded = [];
  const typed = "Fra' Martino,dormi tu?";
  for (const ch of typed) {
    if (ch === 'r' && r.expected === 'r' && !r.errors) { assert.equal(r.input('x').result, 'error'); assert.equal(r.expected, 'r', 'errore: non avanza'); }
    t += 100;
    const res = r.input(ch);
    assert.equal(res.result, 'ok', `«${ch}»`);
    if (res.note) sounded.push([ch, res.note.midi]);
  }
  assert.ok(r.done);
  assert.deepEqual(sounded, [['F', 60], ['M', 62], ['t', 64], ['n', 65], ['d', 67], ['m', 65], ['t', 64]]);
  assert.equal(r.onsets.length, 7, 'il ritmo si misura solo sugli attacchi');
  const s = r.summary();
  assert.equal(s.mode, 'testo');
  assert.equal(s.errors, 1);
  assert.equal(S.recordKey(s), 'prova-canto~testo', 'record separati dalla modalità normale');
});

test('testo: il ripasso mirato torna alle parole generate; senza testo la modalità non parte', () => {
  const g = lyricSong();
  const r = new S.SuonaRun({ song: g, lyrics: true, target: 'f', texts: ['fjfj', 'jfj'] });
  assert.equal(r.lyrics, false);
  assert.equal(r.expected, 'f');
  assert.throws(() => new S.SuonaRun({ song: { ...g, lyrics: undefined }, lyrics: true }));
});

test('pianista: note lunghe dalla minima, tetto = durata + 1 battito, tenuta valida dal 75%', () => {
  assert.equal(S.isLongNote(2), true);
  assert.equal(S.isLongNote(1.5), false);
  assert.equal(S.holdCap(2, 60), 3);
  assert.equal(S.holdKept(1500, 2, 60), true);
  assert.equal(S.holdKept(1400, 2, 60), false);
});

test('preferenze pianista e testo: spente di default, ricordate, conservate dall\'azzeramento', () => {
  const mem = new Map();
  const st = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
  const p = new S.ProgressStore(st);
  assert.deepEqual([p.pianist, p.lyrics], [false, false]);
  p.setPianist(true); p.setLyrics(true);
  const q = new S.ProgressStore(st);
  assert.deepEqual([q.pianist, q.lyrics], [true, true]);
  q.reset();
  assert.deepEqual([new S.ProgressStore(st).pianist, new S.ProgressStore(st).lyrics], [true, true]);
});

test('preferenze delle mani: 3D accese e modo «Avanti di una nota» di default, aspetto ripulito, ricordate dopo un azzeramento', () => {
  const st = fakeStorage();
  const p = new S.ProgressStore(st);
  assert.deepEqual(p.hands, { v: 2, on: true, mode: 'avanti', look: null });
  p.setHands({ on: false });
  p.setHands({ mode: 'specchio' });
  // scelta esplicita di Specchio: dopo la migrazione resta
  assert.equal(new S.ProgressStore(st).hands.mode, 'specchio');
  p.setHands({ mode: 'avanti' });
  p.setHands({ look: { cam: 'piombo', style: 'sagoma', opacity: 0.35, skin: 't5', nail: { mode: 'dita', color: '#b3243b' },
    hair: { amount: 0.5, color: 'neri' }, build: -0.5, extra: 'via', cattivo: { a: 1 } } });
  const again = new S.ProgressStore(st);
  assert.deepEqual(again.hands, { v: 2, on: false, mode: 'avanti', look: { cam: 'piombo', style: 'sagoma', opacity: 0.35, skin: 't5',
    nail: { mode: 'dita', color: '#b3243b' }, hair: { amount: 0.5, color: 'neri' }, build: -0.5 } });
  // valori sbagliati: modo ignoto torna al predefinito, numeri fuori scala si scartano, stringhe lunghe o strane si scartano
  const bad = new S.ProgressStore(fakeStorage({ [S.STORE_KEY]: JSON.stringify({ v: 1, hands: { on: 'sì', mode: 'boh',
    look: { cam: 'x'.repeat(80), opacity: 7, build: 'grande', nail: 'rosso', hair: { amount: -3, color: 3 } } } }) }));
  assert.deepEqual(bad.hands, { v: 2, on: true, mode: 'avanti', look: { hair: {} } });
  // l'azzeramento dei progressi conserva le preferenze delle mani
  again.record(run(), '2026-12-14');
  assert.equal(again.reset(), true);
  assert.deepEqual(again.hands.mode, 'avanti');
  assert.deepEqual(JSON.parse(st.getItem(S.STORE_KEY)).hands.on, false);
  // senza storage (versione di prova) si tiene tutto in memoria, niente scritture
  const none = new S.ProgressStore(null);
  none.setHands({ mode: 'avanti' });
  assert.equal(none.hands.mode, 'avanti');
});

test('mani: le preferenze salvate con i vecchi predefiniti (Davanti, Specchio) passano ai nuovi (Dall\'alto, Avanti); le altre restano', () => {
  const legacy = (hands) => new S.ProgressStore(fakeStorage({ [S.STORE_KEY]: JSON.stringify({ v: 2, hands }) })).hands;
  // mai toccate: modo Specchio e nessun aspetto → Avanti, aspetto ancora null (la pagina usa Dall'alto)
  assert.deepEqual(legacy({ on: true, mode: 'specchio', look: null }), { v: 2, on: true, mode: 'avanti', look: null });
  // aspetto cambiato (pelle) con l'inquadratura vecchia predefinita: l'inquadratura passa a Dall'alto, la pelle resta
  assert.deepEqual(legacy({ on: true, mode: 'specchio', look: { cam: 'attuale', skin: 't5' } }),
    { v: 2, on: true, mode: 'avanti', look: { cam: 'piombo', skin: 't5' } });
  // scelte diverse dai vecchi predefiniti: restano
  assert.deepEqual(legacy({ on: false, mode: 'avanti', look: { cam: 'tre-quarti' } }), { v: 2, on: false, mode: 'avanti', look: { cam: 'tre-quarti' } });
  // dati già migrati: Specchio e Davanti scelti dopo restano
  assert.deepEqual(legacy({ v: 2, on: true, mode: 'specchio', look: { cam: 'attuale' } }), { v: 2, on: true, mode: 'specchio', look: { cam: 'attuale' } });
  // la migrazione si scrive alla prima modifica e poi non si ripete
  const st = fakeStorage({ [S.STORE_KEY]: JSON.stringify({ v: 2, hands: { on: true, mode: 'specchio', look: null } }) });
  const p = new S.ProgressStore(st);
  p.setScroll(false);
  assert.deepEqual(JSON.parse(st.getItem(S.STORE_KEY)).hands, { v: 2, on: true, mode: 'avanti', look: null });
  p.setHands({ mode: 'specchio' });
  assert.equal(new S.ProgressStore(st).hands.mode, 'specchio');
});

test('pannello delle impostazioni: chiuso di default, ricordato, conservato dall\'azzeramento', () => {
  const st = fakeStorage();
  const p = new S.ProgressStore(st);
  assert.equal(p.settingsOpen, false);
  p.setSettingsOpen(true);
  assert.equal(new S.ProgressStore(st).settingsOpen, true);
  p.record(run(), '2026-12-16');
  p.reset();
  assert.equal(new S.ProgressStore(st).settingsOpen, true);
  const bad = new S.ProgressStore(fakeStorage({ [S.STORE_KEY]: JSON.stringify({ v: 2, settings: 'si' }) }));
  assert.equal(bad.settingsOpen, false);
});

// ---------- «Segue te»: il tempo segue chi suona ----------
const songOf = (id) => S.songById(id);
/** Sessione con orologio finto: scrive il giro con `gapMs(i)` millisecondi prima della nota i (o una stonatura se err(i)). */
function playFollow(song, { pct, ms, err = () => false, notes = Infinity } = {}) {
  let t = 0;
  const r = new S.SuonaRun({ song, now: () => t, follow: pct });
  let i = 0;
  while (!r.done && i < notes) {
    t += typeof ms === 'function' ? ms(i) : ms;
    if (err(i)) r.input(r.expected === 'x' ? 'y' : 'x');
    r.input(r.expected);
    i++;
  }
  return r;
}

test('Segue te: si parte dal tempo dato e, con note giuste più veloci, si accelera piano (al massimo 3 punti per nota)', () => {
  const ode = songOf('ode');                         // 160 battiti, quarti
  const f = new S.TempoFollow(ode, 50);
  assert.equal(f.bpm, 80);
  assert.equal(f.measured, false);
  // primi intervalli: niente cambio finché non ci sono 3 intervalli validi
  assert.equal(f.note(null), 80);
  assert.equal(f.note({ ms: 500, beats: 1 }), 80);    // 120 equivalenti
  assert.equal(f.note({ ms: 500, beats: 1 }), 80);
  const before = f.value;
  f.note({ ms: 500, beats: 1 });
  assert.ok(f.value > before, 'con 3 intervalli il tempo sale');
  assert.ok(f.value - before <= 0.03 * 160 + 1e-9, 'mai più di 3 punti del brano per nota');
  // a lungo verso 120, senza superarlo
  for (let k = 0; k < 40; k++) f.note({ ms: 500, beats: 1 });
  assert.ok(Math.abs(f.bpm - 120) <= 1, `arriva a circa 120, non ${f.bpm}`);
  assert.equal(f.summary().reachedPct, 75);
  assert.equal(f.summary().startPct, 50);
  assert.equal(f.measured, true);
  assert.ok(f.summary().trace.every((p, k, a) => k === 0 || Math.abs(p - a[k - 1]) <= 3.05), 'niente scatti tra una nota e l\'altra');
});

test('Segue te: rallenta più piano di quanto accelera, entro il minimo del brano e il 200%', () => {
  const ode = songOf('ode');
  const f = new S.TempoFollow(ode, 100);             // 160
  for (let k = 0; k < 4; k++) f.note({ ms: 1500, beats: 1 });   // 40 equivalenti
  const trace = f.summary().trace;
  for (let k = 1; k < trace.length; k++) assert.ok(trace[k - 1] - trace[k] <= 2.05, 'giù al massimo 2 punti per nota');
  for (let k = 0; k < 200; k++) f.note({ ms: 5000, beats: 1 });
  assert.equal(f.bpm, S.minBpm(ode), 'mai sotto il minimo del brano (0,8 note al secondo)');
  const passi = songOf('passi');
  const g = new S.TempoFollow(passi, 100);
  for (let k = 0; k < 300; k++) g.note({ ms: 50, beats: 1 });
  assert.equal(g.bpm, Math.min(S.BPM_MAX, passi.bpm * 2), 'mai oltre il 200% del brano (e i 200 battiti)');
});

test('Segue te: le stonature non accelerano mai; pause, respiri e intervalli non validi non contano', () => {
  const ode = songOf('ode');
  const f = new S.TempoFollow(ode, 50);
  for (let k = 0; k < 4; k++) f.note({ ms: 750, beats: 1 });     // 80: fermo
  const at = f.value;
  f.error();
  for (let k = 0; k < S.FOLLOW.CALM; k++) { f.note({ ms: 300, beats: 1 }); assert.ok(f.value <= at + 1e-9, 'dopo la stonatura non sale'); }
  // un respiro (la nota prima aveva rest) e un intervallo nullo non entrano nella mediana
  const g = new S.TempoFollow(ode, 50);
  for (let k = 0; k < 4; k++) g.note({ ms: 750, beats: 1 });
  const used = g.used;
  g.note({ ms: 100, beats: 2, rest: 1 }); g.note(null); g.note({ ms: 0, beats: 1 });
  assert.equal(g.used, used);
  assert.equal(g.bpm, 80);
});

test('Segue te: le attese non fanno salire il tempo (il passo si muove solo con un intervallo valido)', () => {
  const passi = songOf('passi');
  const f = new S.TempoFollow(passi, 68);
  const start = f.pct;
  for (let k = 0; k < 3; k++) f.note({ ms: 180, beats: 1 });   // tre intervalli rapidi
  const after = f.pct;
  assert.ok(after <= start + 3.05, `un solo passo: ${after}`);
  for (let k = 0; k < 30; k++) f.note(null);                    // 30 note dopo attese lunghe: non valgono
  assert.equal(f.pct, after, 'senza intervalli validi il tempo resta fermo');
  assert.equal(f.used, 3);
  // nella sessione, con attese segnate come nella UI (markWait): il record non sale
  let t = 0;
  const r = new S.SuonaRun({ song: passi, now: () => t, follow: 68 });
  for (let k = 0; k < 4; k++) { t += 180; r.input(r.expected); }
  const mid = r.follow.pct;
  while (!r.done) { t += 8000; r.markWait && r.markWait(); r.input(r.expected); }
  const s = r.summary();
  assert.ok(s.follow.reachedPct <= Math.round(mid) + 1, `dopo le attese resta a ${mid}, non ${s.follow.reachedPct}`);
  const p = new S.ProgressStore(fakeStorage());
  p.record(s, '2026-12-16');
  const best = p.song('passi') && p.song('passi').bestTempo;
  assert.ok(!best || best <= Math.round(passi.bpm * (mid + 1) / 100), `record ${best}`);
});

test('Segue te: a coppie veloci con lunghe attese il tempo non sale e non c\'è record (le attese pesano)', () => {
  const passi = songOf('passi');
  const start = S.recommendedPct(passi);
  let t = 0, i = 0;
  const r = new S.SuonaRun({ song: passi, now: () => t, follow: start });
  while (!r.done) { if (i % 2 === 0) { t += 8000; r.markWait(); } else t += 120; r.input(r.expected); i++; }
  const s = r.summary();
  assert.ok(s.follow.reachedPct <= start, `chi aspetta lo scorrimento non accelera: ${s.follow.reachedPct}% (partenza ${start}%)`);
  assert.ok(s.follow.trace.every((p) => p <= new S.TempoFollow(passi, start).pct + 1e-9), 'mai sopra la partenza');
  assert.ok(s.follow.steady < 75, `regolarità bassa: ${s.follow.steady}`);
  const p = new S.ProgressStore(fakeStorage());
  const rec = p.record(s, '2026-12-16');
  assert.equal(rec.entry.bestTempo, null, 'nessun record di tempo');
  // tre note veloci per ogni attesa: neppure così
  t = 0; i = 0;
  const q = new S.SuonaRun({ song: passi, now: () => t, follow: start });
  while (!q.done) { if (i % 4 === 0) { t += 6000; q.markWait(); } else t += 150; q.input(q.expected); i++; }
  assert.ok(q.summary().follow.reachedPct <= start, `a raffiche di 4: ${q.summary().follow.reachedPct}%`);
  // un giocatore regolare più veloce sale ancora e il record vale
  t = 0;
  const g = new S.SuonaRun({ song: passi, now: () => t, follow: start });
  const beat = 60000 / passi.bpm;
  let prev = null;
  while (!g.done) { t += prev ? prev.beats * beat * 0.9 : 0; prev = g.note; g.input(g.expected); }
  const gs = g.summary();
  assert.ok(gs.follow.reachedPct > start + 10, `regolare e svelto: ${gs.follow.reachedPct}`);
  assert.ok(gs.follow.steady >= 75, `regolare: ${gs.follow.steady}`);
  assert.ok(new S.ProgressStore(fakeStorage()).record(gs, '2026-12-16').entry.bestTempo > 0);
});

test('Segue te: una sola distrazione non abbassa il tempo, blocca solo la salita per qualche nota', () => {
  const ode = songOf('ode');
  const f = new S.TempoFollow(ode, 50);             // 80
  for (let k = 0; k < 6; k++) f.note({ ms: 750, beats: 1 });
  const at = f.value;
  f.note({ ms: 30000, beats: 1, wait: true });
  assert.ok(Math.abs(f.value - at) < 1e-9, 'una attesa sola non fa scendere');
  f.note({ ms: 500, beats: 1 });
  assert.ok(f.value <= at + 1e-9, 'subito dopo l\'attesa non sale');
  for (let k = 0; k < 8; k++) f.note({ ms: 500, beats: 1 });
  assert.ok(f.value > at, 'uscita l\'attesa dalla finestra, risale');
});

test('Segue te nella sessione: tasti rapidi accelerano, tasti rapidi con stonature no; il riepilogo dice dove sei arrivato', () => {
  const ode = songOf('ode');
  // a 80 battiti una semiminima = 750 ms: si scrive ogni 400 ms la durata scritta della nota precedente
  const quick = (r) => (i) => 400;
  const fast = playFollow(ode, { pct: 50, ms: quick() });
  const s = fast.summary();
  assert.equal(s.tempoMode, 'segui');
  assert.equal(s.follow.startPct, 50);
  assert.ok(s.follow.reachedPct > 60, `accelera: ${s.follow.reachedPct}`);
  assert.ok(s.follow.measured);
  // una stonatura ogni 3 note: ogni intervallo dopo la stonatura non vale e il tempo non sale mai
  const bad = playFollow(ode, { pct: 50, ms: quick(), err: (i) => i % 3 === 0 });
  assert.ok(bad.summary().follow.reachedPct <= 50, `con le stonature non accelera: ${bad.summary().follow.reachedPct}`);
  assert.ok(bad.summary().follow.trace.every((p) => p <= 50));
  // tempo fisso: nessun inseguimento
  let t = 0;
  const fixed = new S.SuonaRun({ song: ode, now: () => t });
  while (!fixed.done) { t += 400; fixed.input(fixed.expected); }
  assert.deepEqual([fixed.summary().tempoMode, fixed.summary().follow], ['fisso', null]);
});

test('stonature: il riepilogo dice cosa si è scritto al posto di cosa e dove (per i consigli del maestro)', () => {
  const r = new S.SuonaRun({ song: songOf('ode') });
  r.input('f'); r.input('k'); r.input('k'); r.input('j');
  const s = r.summary();
  assert.deepEqual(s.confusions, { j: { k: 2 } });
  assert.deepEqual(s.errorAt, [1, 1]);
});

test('proposta con Segue te: prima la precisione, poi «sei arrivato al N%: prossimo obiettivo», mai blocchi', () => {
  const ode = songOf('ode'), passi = songOf('passi');
  const follow = (reachedPct, measured = true) => ({ startPct: 50, reachedPct, steady: measured ? 90 : null, reachedBpm: Math.round(ode.bpm * reachedPct / 100), peakPct: reachedPct, measured, intervals: 20 });
  const base = { only: null, accuracy: 98, errors: 1, keyErrors: { r: 1 }, worst: { ch: 'r', n: 1 }, rhythm: { bpm: 100, steady: 50, intervals: 30 }, jumps: { back: 0, skipped: 0 } };
  const low = S.advice({ ...base, accuracy: 90, keyErrors: { r: 5 }, follow: follow(80) }, { bpm: 128, song: ode });
  assert.equal(low.kind, 'review', 'sotto il 95% il ripasso, anche se sei arrivato veloce');
  const a = S.advice({ ...base, follow: follow(63) }, { bpm: 100, song: ode });
  assert.deepEqual([a.kind, a.goal], ['goal', 70]);
  assert.match(a.text, /Sei arrivato al 63% del brano: prossimo obiettivo il 70%/);
  assert.equal(S.advice({ ...base, follow: follow(95) }, { bpm: 150, song: ode }).goal, 100);
  const done = S.advice({ ...base, follow: follow(104) }, { bpm: 166, song: passi });
  assert.equal(done.kind, 'next');
  assert.equal(S.advice({ ...base, only: 1, follow: follow(70) }, { bpm: 112, song: ode }).kind, 'whole');
  assert.match(S.advice({ ...base, follow: follow(70, false) }, { bpm: 112, song: ode }).text, /non si è potuto misurare/);
  // la regolarità bassa non blocca: con Segue te il passo dopo è il tempo raggiunto
  // «a tempo» solo dal 95% del brano in su: più lento è «regolare»
  assert.equal(S.verdict({ ...base, notes: 62, rhythm: { bpm: 100, steady: 90, intervals: 30 }, follow: follow(63) }, { song: ode, bpm: 60 }), 'Pulito e regolare: 1 stonatura su 62 note.');
  assert.equal(S.verdict({ ...base, notes: 62, rhythm: { bpm: 100, steady: 90, intervals: 30 }, follow: follow(95) }, { song: ode, bpm: 152 }), 'Pulito e a tempo: 1 stonatura su 62 note.');
  assert.equal(S.verdict({ ...base, errors: 0, notes: 33, rhythm: { bpm: 54, steady: 100, intervals: 30 }, follow: follow(82) }, { song: songOf('studio-al'), bpm: 54 }), 'Pulito e regolare: 33 note, nessuna stonatura.');
  // tempo fisso: conta il ritmo misurato rispetto al tempo del brano
  assert.equal(S.verdict({ ...base, follow: undefined, notes: 62, rhythm: { bpm: 96, steady: 90, intervals: 30 } }, { song: ode, bpm: 96 }), 'Pulito e regolare: 1 stonatura su 62 note.');
  assert.equal(S.verdict({ ...base, follow: undefined, notes: 62, rhythm: { bpm: 156, steady: 90, intervals: 30 } }, { song: ode, bpm: 160 }), 'Pulito e a tempo: 1 stonatura su 62 note.');
});

test('record con Segue te: vale il tempo raggiunto, solo con precisione ≥95% e tempo misurato', () => {
  const st = fakeStorage();
  const p = new S.ProgressStore(st);
  const f = (bpm, measured = true, steady = 90) => ({ startPct: 50, reachedPct: 70, reachedBpm: bpm, peakPct: 70, measured, intervals: 20, steady });
  p.record(run({ follow: f(60), rhythm: { bpm: 40, steady: 20, intervals: 30 } }), '2026-12-14');
  assert.equal(p.song('passi').bestTempo, 60, 'il tempo raggiunto: conta la regolarità rispetto al tempo che segue, non il ritmo globale');
  p.record(run({ follow: f(80, true, 60) }), '2026-12-14');
  assert.equal(p.song('passi').bestTempo, 60, 'niente record con regolarità sotto il 75% (come a tempo fisso)');
  p.record(run({ follow: f(90), accuracy: 90 }), '2026-12-14');
  p.record(run({ follow: f(95, false), accuracy: 99 }), '2026-12-14');
  assert.equal(p.song('passi').bestTempo, 60, 'niente record sotto il 95% o senza misura');
  const r = p.record(run({ follow: f(72) }), '2026-12-15');
  assert.deepEqual(r.records, { accuracy: false, tempo: true });
});

test('preferenze: modalità del tempo (predefinita Segue te) e maestro (acceso) ricordate e conservate dall\'azzeramento', () => {
  const st = fakeStorage();
  const p = new S.ProgressStore(st);
  assert.deepEqual([p.tempoMode, p.maestro], ['segui', true]);
  p.setTempoMode('fisso'); p.setMaestro(false); p.setTempoMode('boh');
  const q = new S.ProgressStore(st);
  assert.deepEqual([q.tempoMode, q.maestro], ['fisso', false]);
  q.reset();
  assert.deepEqual([new S.ProgressStore(st).tempoMode, new S.ProgressStore(st).maestro], ['fisso', false]);
  const bad = new S.ProgressStore(fakeStorage({ [S.STORE_KEY]: JSON.stringify({ v: 2, tempoMode: 'veloce', maestro: 'no' }) }));
  assert.deepEqual([bad.tempoMode, bad.maestro], ['segui', true]);
});

test('pianista: traguardo a parte per brano (migliore, giri, ≥90% = completato), non tocca i record del giro', () => {
  const st = fakeStorage();
  const p = new S.ProgressStore(st);
  assert.equal(S.PIANIST_GOAL, 90);
  assert.equal(p.pianistOf('passi'), null);
  const a = p.recordPianist(run(), { kept: 5, total: 8 }, '2026-12-14');
  assert.deepEqual([a.pct, a.record, a.reached, a.entry.best, a.entry.done], [63, false, false, 63, false]);
  assert.equal(p.song('passi'), null, 'i record del giro non cambiano');
  const b = p.recordPianist(run(), { kept: 8, total: 8 }, '2026-12-15');
  assert.deepEqual([b.record, b.reached, b.entry.best, b.entry.runs, b.entry.done], [true, true, 100, 2, true]);
  const c = p.recordPianist(run(), { kept: 2, total: 8 }, '2026-12-16');
  assert.deepEqual([c.record, c.reached, c.entry.best, c.entry.kept, c.entry.runs], [false, false, 100, 8, 3], 'il migliore resta');
  // frase da sola, giro con salti, nessuna nota lunga: non contano
  assert.equal(p.recordPianist(run({ only: 0 }), { kept: 1, total: 1 }, '2026-12-16'), null);
  assert.equal(p.recordPianist(run({ jumps: { back: 1, skipped: 0 } }), { kept: 1, total: 1 }, '2026-12-16'), null);
  assert.equal(p.recordPianist(run(), { kept: 0, total: 0 }, '2026-12-16'), null);
  // testo della canzone: traguardo a parte
  p.recordPianist(run({ mode: 'testo' }), { kept: 1, total: 4 }, '2026-12-16');
  assert.equal(p.pianistOf('passi~testo').best, 25);
  assert.equal(new S.ProgressStore(st).pianistOf('passi').done, true);
  p.reset();
  assert.equal(new S.ProgressStore(st).pianistOf('passi'), null, 'azzerato con i progressi');
  const bad = new S.ProgressStore(fakeStorage({ [S.STORE_KEY]: JSON.stringify({ v: 2, pianistSongs: { passi: { kept: 9, total: 3, runs: 1 }, ode: { kept: 1, total: 2, runs: 0 }, ok: { kept: 1, total: 2, runs: 1, last: 'ieri' } } }) }));
  assert.deepEqual([bad.pianistOf('passi'), bad.pianistOf('ode'), bad.pianistOf('ok').best, bad.pianistOf('ok').last], [null, null, 50, null]);
});

test('pianista: il conto usa tutte le note lunghe del giro; accendere la modalità sull\'ultima nota non basta', () => {
  const passi = songOf('passi');
  const piece = S.buildPiece(null, passi);
  const longs = S.timeline(piece).filter((n) => S.isLongNote(S.soundBeats(n))).length;
  assert.ok(longs >= 2, `Passi di casa ha più note lunghe (${longs})`);
  // solo l'ultima tenuta (modalità accesa all'ultima nota): 1 su tutte, non 1 su 1
  const t = S.pianistTally(piece, [{ kept: true }]);
  assert.deepEqual(t, { kept: 1, total: longs });
  assert.ok(S.pianistPct(t.kept, t.total) < S.PIANIST_GOAL);
  // modalità cambiata a giro iniziato (spenta e riaccesa compresa): il giro non conta
  assert.equal(S.pianistTally(piece, Array(longs).fill({ kept: true }), { whole: false }), null);
  // tutte tenute: 100%; una frase da sola conta le sue note lunghe
  assert.deepEqual(S.pianistTally(piece, Array(longs + 3).fill({ kept: true })), { kept: longs, total: longs });
  const k = piece.phrases.findIndex((p) => p.notes.some((n) => S.isLongNote(S.soundBeats(n))));
  const inK = piece.phrases[k].notes.filter((n) => S.isLongNote(S.soundBeats(n))).length;
  assert.equal(S.pianistTally(piece, [], { first: k, last: k }).total, inK);
});

test('ascolto: al tempo del brano per default, «al mio tempo» ricordato e conservato dall\'azzeramento', () => {
  const st = fakeStorage();
  const p = new S.ProgressStore(st);
  assert.equal(p.listenAt, 'brano');
  p.setListenAt('mio'); p.setListenAt('veloce');
  assert.equal(new S.ProgressStore(st).listenAt, 'mio');
  p.reset();
  assert.equal(new S.ProgressStore(st).listenAt, 'mio');
  assert.equal(new S.ProgressStore(fakeStorage({ [S.STORE_KEY]: JSON.stringify({ v: 2, listenAt: 3 }) })).listenAt, 'brano');
});

test('striscia a passo regolare (gioco normale): stessa distanza tra le lettere, durata nella barretta', () => {
  const elisa = S.songById('elisa') || S.catalog().find((g) => new Set(g.phrases.flatMap((p) => p.notes.map((n) => n.beats))).size > 2);
  const tl = S.timeline(S.buildPiece(null, elisa));
  const step = 50;
  const L = S.stripLayout(tl, step, S.shortestBeats(S.buildPiece(null, elisa)), null, { uniform: true });
  assert.equal(L.uniform, true);
  // dentro una frase la distanza è sempre la stessa, qualunque sia la durata
  const inPhrase = L.xs.slice(1).map((x, j) => (tl[j + 1].i === 0 ? null : x - L.xs[j])).filter((d) => d !== null);
  assert.ok(inPhrase.every((d) => Math.abs(d - step * S.STRIP.EVEN) < 1e-9), 'passo uniforme');
  // la barretta dice la durata: più lunga per le note più lunghe, mai oltre lo spazio della lettera
  const byBeats = new Map(tl.map((n, j) => [n.beats, L.bars[j]]));
  const beats = [...byBeats.keys()].sort((a, b) => a - b);
  for (let k = 1; k < beats.length; k++) assert.ok(byBeats.get(beats[k]) >= byBeats.get(beats[k - 1]), `barretta ${beats[k]} ≥ ${beats[k - 1]}`);
  assert.ok(L.bars.every((b, j) => b <= L.gaps[j]));
  // modalità pianista: distanze proporzionali alla durata (come prima)
  const P = S.stripLayout(tl, step, S.shortestBeats(S.buildPiece(null, elisa)));
  assert.ok(!P.uniform && new Set(P.gaps.map((g) => g.toFixed(3))).size > 1);
});

// Passi di casa com'era prima (frase 3 con otto crome di fila): il caso dell'amico di Raul al primo brano.
const OLD_PASSI = {
  id: 'passi-vecchio', title: 'Passi (prima)', bpm: 72, level: 1, beatsPerBar: 4, pickup: 0,
  phrases: [
    ['fjf jfj', [[60, 1], [62, 1], [64, 1], [62, 1], [60, 1], [62, 1], [60, 2]]],
    ['dkd kdk', [[64, 1], [65, 1], [67, 1], [65, 1], [64, 1], [62, 1], [64, 2]]],
    ['fj dk fj dk', [[60, .5], [62, .5], [64, .5], [65, .5], [67, .5], [65, .5], [64, .5], [62, .5], [64, 1], [62, 1], [60, 2]]],
    ['dkfj jfkd', [[67, .5], [65, .5], [64, .5], [62, .5], [60, 1], [62, 1], [64, 1], [62, 1], [60, 2]]],
  ].map(([text, n]) => ({ text, notes: n.map(([midi, beats]) => ({ midi, beats })) })),
};
/**
 * Giocatore che segue lo scorrimento di «Segue te» come la pagina: dopo ogni nota giusta lo scorrimento chiede la
 * prossima dopo beats × 60 / scrollBpm; chi suona arriva dopo max(quello, il suo passo `ms`). Restituisce per ogni nota
 * le note al secondo chieste dallo scorrimento e quelle dimostrate fino a lì.
 */
function playScroll(song, { pct, ms, own = false }) {
  let t = 0, ask = 0;
  const r = new S.SuonaRun({ song, now: () => t, follow: pct });
  const out = [];
  while (!r.done) {
    t += own ? ms : Math.max(ask, ms);   // own: suona al suo passo, senza aspettare lo scorrimento
    const n = r.note;
    r.input(r.expected);
    if (r.done) break;
    const sb = r.follow.scrollBpm(n.beats);
    ask = (n.beats * 60000) / sb;
    out.push({ beats: n.beats, nps: 1000 / ask, rate: r.follow.rate, bpm: r.follow.value, sb });
  }
  return { r, out };
}

test('Segue te non corre: nelle crome lo scorrimento chiede al massimo il 15% di note al secondo in più di quelle dimostrate', () => {
  const start = S.recommendedPct(OLD_PASSI);
  // chi suona tiene una nota al secondo, sempre (non accelera sulle crome)
  const { out } = playScroll(OLD_PASSI, { pct: start, ms: 1000 });
  const shorts = out.filter((x) => x.beats < 1 && x.rate);
  assert.ok(shorts.length >= 8, 'arriva alle crome con il tempo misurato');
  for (const x of out) if (x.rate) assert.ok(x.nps <= x.rate * (1 + S.FOLLOW.LEAD) + 1e-6, `chiede ${x.nps.toFixed(2)} note/s, dimostrate ${x.rate.toFixed(2)}`);
  // il tempo dello scorrimento cala sulle crome (in battiti), le note al secondo restano vicine
  const q = out.find((x) => x.beats === 1 && x.rate), e = shorts[0];
  assert.ok(e.sb < e.bpm, `sulle crome lo scorrimento rallenta: ${e.sb} < ${e.bpm}`);
  assert.ok(e.nps <= q.nps * 1.2 + 1e-6, `note al secondo continue: ${q.nps.toFixed(2)} → ${e.nps.toFixed(2)}`);
  // senza il tetto (prima) la prima croma chiedeva il doppio delle note al secondo
  assert.ok((e.bpm / 60 / e.beats) >= 1.6 * q.nps, 'il caso riprodotto: senza tetto il doppio');
  // chi suona veloce non viene frenato: il tetto non tocca chi va già al passo delle crome
  const fast = playScroll(OLD_PASSI, { pct: start, ms: 200, own: true }).out.filter((x) => x.rate);
  assert.ok(fast.every((x) => Math.abs(x.sb - x.bpm) < 1e-6), 'nessun freno per chi è più veloce dello spartito');
});

test('Segue te: il tetto dello scorrimento non tocca il tempo misurato né il record; senza misure nessun tetto', () => {
  const start = S.recommendedPct(OLD_PASSI);
  const f = new S.TempoFollow(OLD_PASSI, start);
  assert.equal(f.rate, null, 'prima di 3 intervalli nessuna velocità dimostrata');
  assert.equal(f.scrollBpm(0.5), f.value, 'senza misure lo scorrimento va al tempo');
  for (let k = 0; k < 4; k++) f.note({ ms: 1000, beats: 1 });
  assert.ok(Math.abs(f.rate - 1) < 1e-9, 'una nota al secondo');
  const before = JSON.stringify(f.summary());
  const sb = f.scrollBpm(0.5);
  assert.ok(Math.abs(sb - 1.15 * 60 * 0.5) < 1e-6, `croma a ${sb}`);
  assert.equal(JSON.stringify(f.summary()), before, 'chiedere il tempo dello scorrimento non cambia nulla');
  assert.equal(f.scrollBpm(2), f.value, 'le note lunghe vanno al tempo pieno');
  // con le attese nella finestra conta il ritmo vero (attese comprese), non la raffica
  const g = new S.TempoFollow(OLD_PASSI, start);
  for (let k = 0; k < 4; k++) g.note({ ms: 300, beats: 1 });
  g.note({ ms: 6000, beats: 1, wait: true });
  assert.ok(g.rate < 1000 / 300, `con un'attesa la velocità dimostrata scende: ${g.rate}`);
  // il record resta quello vero: il riepilogo usa il tempo raggiunto, mai quello ridotto dello scorrimento
  const { r } = playScroll(OLD_PASSI, { pct: start, ms: 1000 });
  const s = r.summary();
  assert.equal(s.follow.reachedBpm, r.follow.bpm);
});

test('preavviso: i passaggi più fitti (densità ≥ 1,5 volte le note prima) cominciano dove le note si accorciano', () => {
  const tl = (song) => S.timeline(S.buildPiece(song.phrases.map((p) => p.text), song));
  const old = tl(OLD_PASSI);
  assert.deepEqual(S.densePassages(old), [14, 25], 'Passi com\'era: le crome all\'inizio delle frasi 3 e 4');
  assert.deepEqual(S.densePassages(tl(songOf('passi'))), [], 'Passi nuovo: nessun passaggio fitto');
  const fm = tl(songOf('fra-martino'));
  const at = S.densePassages(fm);
  assert.deepEqual(at.map((j) => [fm[j].phrase, fm[j].i]), [[1, 6], [2, 0]], 'Fra Martino: le crome della frase 2 e della 3');
  assert.deepEqual(S.densePassages(tl(songOf('brilla'))), []);
  // una nota sola più corta in mezzo ai quarti non è un passaggio
  assert.deepEqual(S.densePassages([1, 1, 1, 1, 0.5, 1, 1, 1].map((beats, i) => ({ beats, beat: i, phrase: 0, i }))), []);
  // un passaggio si segnala una volta sola, anche se lungo
  const run = [1, 1, 1, 1, .5, .5, .5, .5, .5, .5, .5, .5, 1, 1].map((beats, i) => ({ beats, phrase: 0, i }));
  assert.deepEqual(S.densePassages(run), [4]);
});

test('passo regolare: crome e sedicesimi hanno la travatura sotto la barretta, unita alle note corte vicine', () => {
  const t = S.timeline(S.buildPiece(OLD_PASSI.phrases.map((p) => p.text), OLD_PASSI));
  const L = S.stripLayout(t, 40, undefined, null, { uniform: true });
  assert.equal(L.beams[0], undefined, 'semiminima: niente travatura');
  assert.equal(L.beams[14].n, 1, 'croma: una travatura');
  assert.ok(Math.abs(L.beams[14].w - L.gaps[14]) < 1e-9, 'unita alla croma dopo');
  assert.equal(L.beams[21].w, L.bars[21], 'ultima croma del gruppo: solo sotto la sua barretta');
  // differenza di lunghezza ben visibile: la croma al massimo metà della semiminima
  assert.ok(L.bars[14] <= L.bars[0] * 0.5 + 1e-9);
  const el = songOf('per-elisa');
  const E = S.stripLayout(S.timeline(S.buildPiece(el.phrases.map((p) => p.text), el)), 40, undefined, null, { uniform: true });
  assert.equal(E.beams[0], undefined, 'Per Elisa: i sedicesimi sono la durata più frequente, la travatura serve alle più corte');
  // nella modalità pianista (distanze vere) niente travature
  assert.equal(S.stripLayout(t, 40).beams, undefined);
});

/**
 * Giro come nella pagina con «Segue te»: dopo ogni nota l'ancora dello scorrimento ha il tempo dello scorrimento
 * (con o senza tetto) e il tempo misurato; al tasto dopo `scrollWait` decide se è un'attesa (markWait).
 * `gap(k)` = ms prima dell'attacco k. `measure: false` riproduce la pagina di prima (attese misurate sul tetto).
 */
function playPage(song, gap, { cap = true, measure = true } = {}) {
  let t = 0, k = 0, anchor = null;
  const r = new S.SuonaRun({ song, now: () => t, follow: 100 });
  while (!r.done) {
    t += gap(k++);
    if (anchor && S.scrollWait(measure ? anchor : { ...anchor, measureBpm: undefined }, t)) r.markWait();
    const n = r.note;
    r.input(r.expected);
    if (r.done) break;
    const b = r.follow.bpm, sc = r.follow.scrollBpm(n.beats);
    anchor = { fromBeat: 0, toBeat: n.beats, at: t, bpm: cap ? Math.min(b, sc) : b, measureBpm: b };
  }
  return r;
}

test('Segue te: regolarità, attese e record si misurano sulle durate scritte al tempo misurato, non sul tetto dello scorrimento', () => {
  // la scadenza dell'attesa: durata scritta + 1 battito al tempo misurato, qualunque sia il tempo dello scorrimento
  const a = { fromBeat: 0, toBeat: 1, at: 0, bpm: 30, measureBpm: 60 };
  assert.equal(S.scrollWait(a, 2001), true, 'a 60 battiti: oltre 2 s è un\'attesa');
  assert.equal(S.scrollWait(a, 1999), false);
  assert.equal(S.scrollWait({ fromBeat: 0, toBeat: 1, at: 0, bpm: 60 }, 2001), true, 'senza tempo misurato vale quello dell\'ancora');
  // il caso della revisione: Passi, input sempre giusto, sei attacchi a 1 s poi 2,1 s fra tutti gli altri
  const passi = songOf('passi');
  const gap = (k) => (k <= 6 ? 1000 : 2100);
  const pick = (r) => { const f = r.summary().follow; return { waits: f.waits, intervals: f.intervals, steady: f.steady, reachedBpm: f.reachedBpm }; };
  const capped = playPage(passi, gap), plain = playPage(passi, gap, { cap: false });
  assert.deepEqual(pick(capped), pick(plain), 'stessi input, stessa misura con o senza tetto');
  // la pagina di prima (attese sul tetto) dava un'altra regolarità: il caso è riprodotto
  const before = pick(playPage(passi, gap, { measure: false }));
  assert.notDeepEqual(before, pick(capped), 'prima la regolarità cambiava col tetto ' + JSON.stringify([before, pick(capped)]));
  // e così il record: con e senza tetto lo stesso esito in un archivio vuoto
  const rec = (r) => new S.ProgressStore(fakeStorage()).record(r.summary({ bpm: r.follow.bpm }), '2026-12-17').entry.bestTempo;
  assert.equal(rec(capped), rec(plain));
});

test('Segue te: dopo una lunga attesa lo scorrimento torna al tuo passo appena riprendi', () => {
  const f = new S.TempoFollow(songOf('passi'), 100);
  for (let k = 0; k < 5; k++) f.note({ ms: 1000, beats: 1 });
  f.note({ ms: 60000, beats: 1, wait: true });
  const ask = () => 60000 / f.scrollBpm(1);
  assert.ok(ask() <= 1500, `subito dopo l'attesa la prossima semiminima tra ${Math.round(ask())} ms, non nove secondi`);
  // anche un'attesa di dieci minuti pesa uguale: l'effetto è limitato
  const g = new S.TempoFollow(songOf('passi'), 100);
  for (let k = 0; k < 5; k++) g.note({ ms: 1000, beats: 1 });
  g.note({ ms: 600000, beats: 1, wait: true });
  assert.ok(Math.abs(60000 / g.scrollBpm(1) - ask()) < 1, 'l\'attesa conta al massimo fino a un tetto');
  // ripresa: dopo pochi attacchi validi l'attesa non frena più lo scorrimento
  let n = 0;
  while (f.scrollBpm(1) < f.value - 1e-9 && n < 10) { f.note({ ms: 1000, beats: 1 }); n++; }
  assert.ok(n <= 3, `torna al tempo seguito dopo ${n} note`);
  assert.equal(f.scrollBpm(1), f.value);
  // chi suona a raffiche con attese frequenti resta frenato verso il suo ritmo vero
  const b = new S.TempoFollow(OLD_PASSI, S.recommendedPct(OLD_PASSI));
  for (let k = 0; k < 3; k++) { b.note({ ms: 300, beats: 1 }); b.note({ ms: 300, beats: 1 }); b.note({ ms: 2500, beats: 1, wait: true }); }
  assert.ok(b.rate < 0.6 * (1000 / 300), `raffiche con attese: ${b.rate}`);
});

test('preavviso: i passaggi fitti si calcolano sul brano intero e valgono anche partendo da una frase', () => {
  const fm = songOf('fra-martino');
  const piece = S.buildPiece(fm.phrases.map((p) => p.text), fm);
  const whole = S.denseRanges(piece);
  assert.deepEqual(whole.map((x) => x.start), [14, 20]);
  assert.ok(whole.every((x) => x.end > x.start));
  // frase 3 da sola: comincia con le crome, il passaggio c'è dalla prima nota
  assert.deepEqual(S.denseRanges(piece, 2, 2).map((x) => x.start), [0]);
  assert.equal(S.denseRanges(piece, 2, 2)[0].end, whole[1].end - 20);
  // frase 2 da sola: la sua croma
  assert.deepEqual(S.denseRanges(piece, 1, 1).map((x) => x.start), [6]);
  // dentro un passaggio: denseAt dice di quale passaggio fa parte una nota
  assert.deepEqual(S.denseAt(whole, 21), whole[1]);
  assert.equal(S.denseAt(whole, 0), null);
});

test('limiti della percentuale: campo e cursore coprono dal minimo del brano ai 200 battiti, valori mostrati compresi', () => {
  for (const g of S.catalog()) {
    const { lo, hi } = S.pctRange(g);
    assert.ok(Number.isInteger(lo) && Number.isInteger(hi) && lo < hi, g.id);
    assert.equal(S.bpmForPct(g, lo), S.minBpm(g), `${g.id}: il minimo del campo dà il minimo del brano`);
    assert.equal(S.bpmForPct(g, hi), S.BPM_MAX, `${g.id}: il massimo del campo dà 200 battiti`);
    // la percentuale mostrata a un limite (arrotondata) sta dentro i limiti del campo e del cursore
    for (const b of [S.minBpm(g), S.BPM_MAX]) {
      const shown = Math.round(S.pctOf(g, b));
      assert.ok(shown >= lo && shown <= hi, `${g.id}: ${shown}% fuori da ${lo}..${hi}`);
    }
  }
  // Inno (160 battiti, minimo 50): il 31% si può scrivere e dà 50 battiti
  assert.deepEqual(S.pctRange(S.songById('ode')), { lo: 31, hi: 125 });
  // brano a 60 battiti: 250% (150 battiti) è dentro il cursore, non tagliato a 200%
  const slow = S.catalog().find((g) => g.bpm === 60);
  assert.ok(S.pctRange(slow).hi >= 250, slow.id);
});

test('proposta oltre il 100%: si dice più veloce dell\'originale, non «la velocità dell\'originale»', () => {
  const ode = S.songById('ode');
  const base = { accuracy: 99, worst: null, errors: 0, rhythm: { bpm: 192, steady: 90, intervals: 30 } };
  const fast = S.advice(base, { bpm: 192, song: ode });
  assert.match(fast.text, /più veloce del brano originale \(120%\)/, fast.text);
  assert.doesNotMatch(fast.text, /alla velocità del brano originale/);
  const at100 = S.advice({ ...base, rhythm: { bpm: 160, steady: 90, intervals: 30 } }, { bpm: 160, song: ode });
  assert.match(at100.text, /alla velocità del brano originale/);
  const next = S.nextSong(ode, null);
  for (const nx of [next, null]) {
    const f = S.followAdvice({ errors: 0, follow: { measured: true, reachedPct: 120 } }, { song: ode, phrase: false, next: nx });
    assert.match(f.text, /Sei arrivato al 120% del brano, più veloce dell'originale[.:]/, f.text);
    assert.doesNotMatch(f.text, /la velocità dell'originale/);
  }
  const f100 = S.followAdvice({ errors: 0, follow: { measured: true, reachedPct: 100 } }, { song: ode, phrase: false, next });
  assert.match(f100.text, /la velocità dell'originale/);
});
