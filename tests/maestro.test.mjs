// Test dei consigli del maestro (js/suona/maestro.js). Uso: node --test tests/maestro.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const S = require('../js/suona/core.js');
const M = require('../js/suona/maestro.js');

const passi = S.songById('passi'), ode = S.songById('ode');
/** Riepilogo di un giro: valori puliti, da modificare. */
const run = (over = {}) => ({ song: 'ode', only: null, mode: null, accuracy: 100, errors: 0, notes: 62, keyErrors: {}, confusions: {},
  errorAt: [], rhythm: { bpm: 100, steady: 90, intervals: 40 }, follow: null, ...over });
const ids = (ctx) => M.candidates(ctx).map((c) => c.id);

test('giro pulito e regolare: nessun consiglio', () => {
  assert.deepEqual(ids({ run: run(), song: ode }), []);
  assert.equal(M.advise({ run: run(), song: ode }), null);
});

test('tasti lontani dalla fila di casa: tornare su F e J dopo ogni nota', () => {
  const s = run({ errors: 4, accuracy: 94, keyErrors: { r: 2, o: 1, m: 1 } });
  const t = M.advise({ run: s, song: ode });
  assert.equal(t.id, 'home');
  assert.match(t.text, /F e J/);
  assert.match(t.why, /4 stonature su 4/);
  // sulla fila di casa: niente consiglio «home»
  assert.ok(!ids({ run: run({ errors: 4, keyErrors: { a: 2, s: 1, r: 1 } }), song: ode }).includes('home'));
  // poche stonature: non basta
  assert.ok(!ids({ run: run({ errors: 2, keyErrors: { r: 2 } }), song: ode }).includes('home'));
});

test('maiuscole sbagliate: Maiusc col mignolo dell\'altra mano', () => {
  // dati veri: «F» scritta senza Maiusc due volte
  const g = { ...passi, id: 'prova', phrases: [{ text: 'Fa Fa', notes: Array.from('Fa Fa').map(() => ({ midi: 60, beats: 1 })) }] };
  const r = new S.SuonaRun({ song: g });
  r.input('f'); r.input('F'); r.input('a'); r.input(' '); r.input('f'); r.input('F'); r.input('a');
  const s = r.summary();
  assert.deepEqual(s.keyErrors, { F: 2 });
  const t = M.advise({ run: s, song: g });
  assert.equal(t.id, 'shift');
  assert.match(t.text, /mignolo destro/, 'F è della mano sinistra: Maiusc col mignolo destro');
  assert.match(t.text, /dell'altra mano/);
  // segni con Maiusc contano come maiuscole; una sola stonatura no
  assert.equal(M.advise({ run: run({ errors: 2, keyErrors: { '!': 2 } }), song: ode }).id, 'shift');
  assert.ok(!ids({ run: run({ errors: 1, keyErrors: { J: 1 } }), song: ode }).includes('shift'));
});

test('stesso dito su tasti vicini (r/t, u/y): il dito si allunga e torna', () => {
  const s = run({ errors: 3, keyErrors: { r: 2, u: 1 }, confusions: { r: { t: 2 }, u: { y: 1 } } });
  const t = M.advise({ run: s, song: ode });
  assert.equal(t.id, 'reach');
  assert.match(t.text, /«r» e «t»/);
  assert.match(t.text, /indice sinistro/);
  assert.match(t.text, /riportalo su F/);
  // dita diverse (r al posto di e): non è un allungamento dello stesso dito
  assert.ok(!ids({ run: run({ errors: 3, keyErrors: { e: 3 }, confusions: { e: { r: 3 } } }), song: ode }).includes('reach'));
  // dati veri dalla sessione
  const r = new S.SuonaRun({ song: ode });     // «fj la sera sale»: la «j» scritta come «h» (indice destro) due volte
  r.input('f'); r.input('h'); r.input('h'); r.input('j');
  assert.equal(M.advise({ run: r.summary(), song: ode }).id, 'reach');
});

test('raffiche irregolari: tieni il tempo, la velocità arriva dopo', () => {
  const t = M.advise({ run: run({ rhythm: { bpm: 120, steady: 40, intervals: 30 } }), song: ode });
  assert.equal(t.id, 'steady');
  assert.match(t.text, /velocità arriva dopo/);
  assert.equal(M.advise({ run: run({ rhythm: { bpm: 120, steady: 40, intervals: 5 } }), song: ode }), null, 'troppi pochi intervalli');
});

test('accelerare con la precisione che cala: rallenta, prima la precisione', () => {
  const before = run({ accuracy: 98, follow: { measured: true, reachedPct: 60, trace: [] } });
  const now = run({ accuracy: 93, errors: 4, keyErrors: { a: 4 }, follow: { measured: true, reachedPct: 75, trace: [] } });
  const t = M.advise({ run: now, history: [before], song: ode });
  assert.equal(t.id, 'slow');
  assert.match(t.text, /Rallenta/);
  assert.match(t.why, /dal 60% al 75%/);
  // altro brano o frase diversa: non si confronta
  assert.equal(M.advise({ run: now, history: [{ ...before, only: 2 }], song: ode }), null);
  // giri con salti (striscia trascinata, avanti o indietro): non si confrontano, in nessuno dei due versi
  const short = run({ accuracy: 100, follow: { measured: true, reachedPct: 65, trace: [] }, jumps: { back: 0, skipped: 20 } });
  const whole = run({ accuracy: 97, errors: 2, keyErrors: { a: 2 }, follow: { measured: true, reachedPct: 75, trace: [] } });
  assert.ok(!ids({ run: whole, history: [short], song: ode }).includes('slow'), 'il giro accorciato non vale come confronto');
  assert.ok(!ids({ run: { ...now, jumps: { back: 1, skipped: 0 } }, history: [before], song: ode }).includes('slow'));
  // lo storico salta i giri con salti e trova l'ultimo giro intero
  assert.equal(M.advise({ run: now, history: [before, { ...before, jumps: { back: 2, skipped: 0 } }], song: ode }).id, 'slow');
  // a tempo fisso: dal ritmo misurato
  const fixedPrev = run({ accuracy: 99, rhythm: { bpm: 80, steady: 90, intervals: 30 } });
  const fixedNow = run({ accuracy: 95, rhythm: { bpm: 100, steady: 90, intervals: 30 } });
  assert.equal(M.advise({ run: fixedNow, history: [fixedPrev], song: ode }).id, 'slow');
  // Segue te e tempo fisso non si confrontano (in nessuno dei due versi)
  assert.ok(!ids({ run: { ...fixedNow, tempoMode: 'fisso' }, history: [{ ...before, tempoMode: 'segui' }], song: ode }).includes('slow'));
  assert.ok(!ids({ run: { ...now, tempoMode: 'segui' }, history: [{ ...fixedPrev, tempoMode: 'fisso' }], song: ode }).includes('slow'));
  // lo storico salta il giro nell'altro modo e trova l'ultimo nello stesso
  assert.equal(M.advise({ run: now, history: [before, { ...fixedPrev, tempoMode: 'fisso' }], song: ode }).id, 'slow');
  // dentro un giro con «Segue te»: stonature nella seconda metà mentre il tempo saliva
  const trace = Array.from({ length: 60 }, (_, i) => 50 + i * 0.5);
  const inRun = run({ errors: 5, accuracy: 92, errorAt: [40, 45, 50, 55, 58], keyErrors: { a: 5 }, follow: { measured: true, reachedPct: 80, trace } });
  assert.equal(M.advise({ run: inRun, song: ode }).id, 'slow');
  // stessa cosa senza salita del tempo: niente «slow»
  assert.ok(!ids({ run: { ...inRun, follow: { ...inRun.follow, trace: trace.map(() => 60) } }, song: ode }).includes('slow'));
});

test('priorità: un solo consiglio, il più importante, con motivo', () => {
  const s = run({ errors: 9, accuracy: 85, keyErrors: { R: 3, r: 3, o: 3 }, confusions: { r: { t: 3 } }, rhythm: { bpm: 90, steady: 30, intervals: 30 } });
  assert.deepEqual(ids({ run: s, song: ode }), ['shift', 'reach', 'home', 'steady']);
  const t = M.advise({ run: s, song: ode });
  assert.equal(t.id, 'shift');
  assert.ok(t.why && t.title && t.priority === 2);
});

test('mai lo stesso consiglio due volte di fila: si passa al successivo, o a nessuno', () => {
  const s = run({ errors: 9, accuracy: 85, keyErrors: { R: 3, r: 3, o: 3 }, confusions: { r: { t: 3 } } });
  assert.equal(M.advise({ run: s, song: ode, last: 'shift' }).id, 'reach');
  const one = run({ rhythm: { bpm: 120, steady: 40, intervals: 30 } });
  assert.equal(M.advise({ run: one, song: ode, last: 'steady' }), null);
});

test('postura: prima del primo brano e nei respiri lunghi, a turno, mai uguale di fila', () => {
  assert.equal(M.advise({ moment: 'start', firstEver: false }), null, 'chi ha già suonato non la rivede all\'inizio');
  const a = M.advise({ moment: 'start', firstEver: true });
  assert.equal(a.id, 'posture-polsi');
  assert.match(a.text, /polsi morbidi/);
  const seen = [a.id];
  let last = a.id;
  for (let k = 0; k < 4; k++) { const t = M.advise({ moment: 'breath', last }); assert.notEqual(t.id, last); seen.push(t.id); last = t.id; }
  assert.deepEqual(seen, M.POSTURE.map((p) => p.id), 'polsi, dita curve, pollici, tocco, occhi');
  const all = M.POSTURE.map((p) => p.text).join(' ');
  for (const w of [/polsi morbidi/, /curve/, /pollici restano sullo Spazio/, /Tocco leggero/, /Occhi sullo schermo/]) assert.match(all, w);
  // a metà giro (fine frase) i dati, non la postura
  assert.equal(M.advise({ moment: 'phrase', run: run(), song: ode }), null);
});

test('tastiera US: righe e dita dalla tastiera scelta', () => {
  // «;» sulla US è sulla fila di casa (mignolo destro): non è un tasto lontano
  const s = run({ errors: 3, keyErrors: { ';': 3 } });
  assert.ok(!ids({ run: s, song: ode, layout: 'us' }).includes('home'));
  assert.ok(ids({ run: s, song: ode, layout: 'it' }).includes('home') || ids({ run: s, song: ode, layout: 'it' }).includes('shift'));
});

// ---------- Curiosità verificate (js/suona/facts.js) ----------
const F = require('../js/suona/facts.js');
test('curiosità: ognuna ha una fonte con DOI e ogni numero del testo sta nel dato letto nella fonte', () => {
  assert.ok(F.FACTS.length >= 8);
  const ids = new Set();
  for (const f of F.FACTS) {
    assert.ok(!ids.has(f.id), 'id unico ' + f.id); ids.add(f.id);
    const src = F.SOURCES[f.source];
    assert.ok(src && /^10\.\d{4,}\//.test(src.doi) && src.short && src.title, `fonte con DOI: ${f.id}`);
    assert.ok(f.data && f.text, f.id);
    for (const n of f.text.match(/\d+(?:[.,]\d+)*/g) || []) assert.ok(f.data.includes(n), `${f.id}: il numero ${n} non sta nel dato della fonte («${f.data}»)`);
  }
  // Limite: questo controllo trova solo i numeri; che la fonte sostenga la frase si è verificato leggendo la fonte.
  // Le inferenze non presenti nel dato sono vietate: gli errori rimasti non dicono nulla su chi scrive spesso.
  const err = F.FACTS.find((f) => f.id === 'errori');
  assert.doesNotMatch(err.text, /spesso|chi scrive/i, 'nessuna inferenza oltre il dato');
});

test('curiosità a turno: mai la stessa finché non sono passate tutte', () => {
  const seen = [];
  for (let k = 0; k < F.FACTS.length; k++) { const f = F.pick(seen); assert.ok(!seen.includes(f.id)); seen.push(f.id); }
  assert.ok(F.pick(seen));
});

test('campana: parole al minuto (mai battiti), riferimenti dello studio e confronto onesto, nessuna percentuale', () => {
  assert.deepEqual([F.STUDY.mean, F.STUDY.sd, F.STUDY.p10, F.STUDY.p90], [51.56, 20.2, 26, 78]);
  const b = F.bell(30.4);
  assert.equal(b.zone, 'sottoMedia');
  assert.match(b.text, /^In questo giro hai scritto in media a 30 parole al minuto\./);
  assert.match(b.text, /la media è 52, il 10% più lento sta sotto 26 e il 10% più veloce sopra 78/);
  assert.match(b.text, /non dai suoi dati/, 'la curva è un\'approssimazione, detto nel testo');
  assert.match(F.bell(40, { chars: 34, secs: 240.5 }).text, /^In questo giro hai scritto in media a 40 parole al minuto \(34 caratteri giusti in 241 secondi, pause e ascolti esclusi\)\./);
  assert.match(b.text, /Il tuo obiettivo è la media: 52/);
  assert.match(b.text, /solo indicativo/);
  for (const w of [10, 24, 60, 90]) {
    const t = F.bell(w).text;
    assert.doesNotMatch(t, /più veloce del \d|battit|bpm/i, 'niente «più veloce del X%» né battiti');
  }
  assert.equal(F.bell(10).zone, 'sotto10');
  assert.equal(F.bell(80).zone, 'sopra90');
  // le fasce seguono il numero detto: 77,5 si dice 78 e 78 non è «sopra 78»
  assert.equal(F.bell(77.5).zone, 'sopraMedia');
  assert.doesNotMatch(F.bell(77.5).text, /Sei sopra 78/);
  assert.equal(F.bell(78.6).zone, 'sopra90');
  assert.equal(F.bell(25.6).zone, 'sottoMedia', '26 detto non è «sotto 26»');
  const c = F.bellCurve();
  const top = c.reduce((a, p) => (p.y > a.y ? p : a));
  assert.ok(Math.abs(top.x - 51.56) < 3 && Math.abs(top.y - 1) < 0.01);
});
