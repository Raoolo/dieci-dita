// Catalogo dei brani extra di Suona (js/suona/songs.js): forma, testi, caratteri per livello, estensione, ritmo,
// versioni complete contro gli estratti, note d'inizio e di fine.
// Uso: node --test tests/songs.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { SONGS, lyricSpans } = require('../js/suona/songs.js');
const core = require('../js/suona/core.js');   // per l'Inno alla gioia breve, che sta in core.js
const M = require('../js/suona/metrics.js');

const STYLES = ['classica', 'pop', 'elettronica', 'popolare italiana'];
const DURATIONS = [0.25, 0.5, 0.75, 1, 1.5, 2, 2.5, 3, 4];
const ALPHABET = 'abcdefghilmnopqrstuvz';   // le 21 lettere dell'italiano
const byId = Object.fromEntries(SONGS.map((s) => [s.id, s]));
const notesOf = (s) => s.phrases.flatMap((p) => p.notes);
const textOf = (s) => s.phrases.map((p) => p.text).join(' ');
const near = (a, b) => Math.abs(a - b) < 1e-9;

// Caratteri ammessi per livello (schema concordato con il motore di Suona)
const LOWER = /^[a-z]+( [a-z]+)*$/;                                       // livelli 1-5
const ALLOWED = /^[A-Za-zàèéìòù0-9,.;:!?'\- ]+$/;                          // tutto ciò che il motore accetta
const NO_DIGITS = /^[^0-9]*$/;
const US_AWKWARD = /[àèéìòù']/;                                           // tasti morti sulla US International

// Versione completa -> estratto dello stesso brano
const PAIRS = { 'fra-martino-canone': 'fra-martino', 'brilla-completa': 'brilla', 'per-elisa-completa': 'per-elisa', 'ode-completa': 'ode' };

// Melodie note: inizio atteso (MIDI, Do4 = 60) e classe della nota finale (`tonic`: la tonica, salvo dove il tema
// resta sospeso come in Grieg, che chiude sulla quinta di Mi).
const EXPECT = {
  passi: { first: [60, 62, 64, 62], tonic: 0 },
  'fra-martino': { first: [60, 62, 64, 60, 60, 62, 64, 60], tonic: 0 },
  brilla: { first: [60, 60, 67, 67, 69, 69, 67], tonic: 0 },
  'fra-martino-canone': { first: [60, 62, 64, 60, 60, 62, 64, 60], tonic: 0 },
  'brilla-completa': { first: [60, 60, 67, 67, 69, 69, 67], tonic: 0 },
  'per-elisa': { first: [76, 75, 76, 75, 76, 71, 74, 72, 69], tonic: 9 },
  'piazza-viva': { first: [64, 67, 69], tonic: 0 },
  'per-elisa-completa': { first: [76, 75, 76, 75, 76, 71, 74, 72, 69], tonic: 9 },
  impulso: { first: [57, 60, 64, 69], tonic: 9 },
  'ode-completa': { first: [64, 64, 65, 67, 67, 65, 64, 62, 60, 60, 62, 64, 64, 62, 62], tonic: 0 },
  minuetto: { first: [67, 60, 62, 64, 65, 67, 60, 60], tonic: 0 },
  'conto-alla-rovescia': { first: [57, 60, 64, 69], tonic: 9 },
  'santa-lucia': { first: [65, 65, 70, 70, 69, 69], tonic: 10 },
  funiculi: { first: [74, 72, 74, 72, 75, 74, 72, 75, 74], tonic: 3 },
  // il tema di Grieg finisce sulla risposta in Mi (dominante) e riparte: ultima nota Si
  're-della-montagna': { first: [57, 59, 60, 62, 64, 60, 64, 63, 59, 63, 62, 58, 62], tonic: 11 },
  'can-can': { first: [67, 69, 72, 71, 69, 74, 74, 74, 76, 71, 72], tonic: 7 },
  'guglielmo-tell': { first: [67, 67, 67, 67, 67, 67, 67, 72, 74, 76], tonic: 0 },
  'viale-di-neon': { first: [69, 72, 76, 74], tonic: 9 },
  'quattro-quarti': { first: [69, 72, 69, 76], tonic: 9 },
  'otto-bit': { first: [72, 76, 79, 72], tonic: 0 },
  // canzoni di ripasso del percorso (melodie tradizionali)
  'chiaro-di-luna': { first: [60, 60, 60, 62, 64, 62], tonic: 0 },
  agnellino: { first: [64, 62, 60, 62, 64, 64, 64], tonic: 0 },
  'ponte-di-londra': { first: [67, 69, 67, 65, 64, 65, 67], tonic: 0 },
  'jingle-bells': { first: [64, 64, 64, 64, 64, 64, 64, 67, 60, 62, 64], tonic: 0 },
};
// Studi del percorso (js/suona/percorso.js): melodie originali, controllate in tests/percorso.test.mjs
const STUDY = (s) => s.composer === 'Dieci Dita (originale)' && /^studio-/.test(s.id);
// Brani aggiunti con il repertorio: livello e tempo di partenza vengono dalle misure (js/suona/metrics.js)
const ADDED = ['santa-lucia', 'funiculi', 're-della-montagna', 'can-can', 'guglielmo-tell', 'viale-di-neon', 'quattro-quarti', 'otto-bit'];
// Estratti in battere le cui frasi corrono una nell'altra come nell'originale (niente respiro di un quarto)
const RUN_ON = {
  funiculi: 'la seconda frase sfocia nel «jà» della terza, come nello spartito Ricordi',
  'can-can': 'galop senza respiri: le crome corrono da una frase all altra',
};

test('catalogo: id unici, niente Inno alla gioia breve, estratti e versioni complete', () => {
  assert.ok(SONGS.length >= 12);
  assert.equal(new Set(SONGS.map((s) => s.id)).size, SONGS.length);
  assert.ok(!byId.ode);
  for (const id of ['passi', 'fra-martino', 'brilla', 'per-elisa', 'piazza-viva', 'impulso']) assert.equal(byId[id]?.variant, 'estratto', id);
  for (const id of Object.keys(PAIRS)) assert.equal(byId[id]?.variant, 'completa', id);
  assert.ok(SONGS.some((s) => s.style === 'pop' && /originale/.test(s.composer)));
  assert.ok(SONGS.some((s) => s.style === 'elettronica' && /originale/.test(s.composer)));
  assert.match(byId.minuetto.composer, /Petzold/, 'Minuetto in Sol: autore Petzold, non Bach');
  assert.deepEqual(Object.keys(EXPECT).sort(), SONGS.filter((s) => !STUDY(s)).map((s) => s.id).sort(), 'ogni brano ha inizio e fine verificati');
});

test('campi: tipi e intervalli', () => {
  for (const s of SONGS) {
    assert.equal(typeof s.id, 'string');
    assert.ok(s.title && s.composer, s.id);
    assert.ok(STYLES.includes(s.style), s.id);
    assert.ok(Number.isInteger(s.level) && s.level >= 1 && s.level <= 7, s.id);
    assert.ok(s.bpm >= 60 && s.bpm <= 160, s.id);
    assert.ok(typeof s.focus === 'string' && s.focus.length > 5 && s.focus.length <= 90, s.id);
    assert.ok(['estratto', 'completa'].includes(s.variant), s.id);
    assert.ok(s.layout === undefined || ['any', 'it'].includes(s.layout), s.id);
    assert.ok([4, 3, 1.5].includes(s.beatsPerBar), s.id);
    assert.ok(s.pickup >= 0 && s.pickup < s.beatsPerBar, s.id);
    assert.ok(s.phrases.length >= 1 && s.phrases.length <= 40, s.id);
    if (s.variant === 'estratto') assert.ok(s.phrases.length <= 6, s.id);
  }
});

test('frasi: un carattere per nota, al massimo 24, Spazio mai agli estremi né doppio', () => {
  for (const s of SONGS) {
    for (const p of s.phrases) {
      const where = `${s.id}: «${p.text}»`;
      assert.equal(p.text.length, p.notes.length, where);
      assert.ok(p.text.length >= 7 && p.text.length <= 24, where);
      assert.ok(!/^ | $|  /.test(p.text), where);
      assert.match(p.text, ALLOWED, where);
      if (s.variant === 'estratto') assert.ok(p.notes.length <= 17, where);
    }
    const texts = s.phrases.map((p) => p.text);
    for (let i = 1; i < texts.length; i++) assert.notEqual(texts[i], texts[i - 1], `${s.id}: frasi uguali di fila`);
  }
});

test('caratteri per livello: 1-5 minuscole, 6 maiuscole e punteggiatura, 7 anche cifre; layout coerente', () => {
  for (const s of SONGS) {
    const all = textOf(s);
    if (s.level <= 5) for (const p of s.phrases) assert.match(p.text, LOWER, `${s.id}: «${p.text}»`);
    if (s.level === 6) {
      assert.match(all, NO_DIGITS, `${s.id}: cifre solo dal livello 7`);
      assert.match(all, /[A-Z]/, `${s.id}: livello 6 senza maiuscole`);
      assert.ok(new Set(all.match(/[,.;:!?]/g)).size >= 3, `${s.id}: livello 6 con poca punteggiatura`);
    }
    if (s.level === 7) {
      assert.ok(new Set(all.match(/[0-9]/g)).size >= 5, `${s.id}: livello 7 con poche cifre`);
      assert.match(all, /[A-Z]/, s.id);
      assert.ok(new Set(all.match(/[,.;:!?'-]/g)).size >= 4, `${s.id}: livello 7 con poca punteggiatura`);
    }
    // 'it' solo se servono tasti scomodi sulla US (accentate, apostrofo), e allora è obbligatorio
    assert.equal(s.layout === 'it', US_AWKWARD.test(all), `${s.id}: layout ${s.layout}`);
  }
  for (const lv of [6, 7]) assert.ok(SONGS.some((s) => s.level === lv), `manca un brano di livello ${lv}`);
  assert.ok(SONGS.some((s) => s.level === 7 && s.layout !== 'it'), 'livello 7 suonabile anche con la tastiera US');
});

test('note: MIDI interi in 53..81, durate scritte', () => {
  for (const s of SONGS) {
    for (const n of notesOf(s)) {
      assert.ok(Number.isInteger(n.midi) && n.midi >= 53 && n.midi <= 81, `${s.id}: ${n.midi}`);
      assert.ok(DURATIONS.includes(n.beats), `${s.id}: durata ${n.beats}`);
      // respiro facoltativo: la parte finale della nota è silenzio, a passi di sedicesimo, e qualcosa suona sempre
      if (n.rest !== undefined) assert.ok(n.rest > 0 && n.rest < n.beats && near(n.rest * 4, Math.round(n.rest * 4)), `${s.id}: rest ${n.rest} su ${n.beats}`);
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
    // negli estratti in battere ogni frase respira su almeno un quarto; col levare (Per Elisa) la frase sfocia nella successiva
    if (s.pickup === 0 && s.variant === 'estratto' && !RUN_ON[s.id]) for (const p of s.phrases) assert.ok(p.notes.at(-1).beats >= 1, `${s.id}: «${p.text}» senza respiro`);
    assert.ok(notesOf(s).at(-1).beats >= 1, `${s.id}: finale troppo corto`);
  }
});

test('versioni complete: 150..400 note, gli estratti restano brevi', () => {
  for (const s of SONGS) {
    const n = notesOf(s).length;
    if (s.variant === 'completa') assert.ok(n >= 150 && n <= 400, `${s.id}: ${n} note`);
    else assert.ok(n < 100, `${s.id}: ${n} note`);
  }
});

test('versione completa e estratto: stesso inizio, stesse altezze', () => {
  for (const [full, short] of Object.entries(PAIRS)) {
    const a = notesOf(byId[full]);
    const b = short === 'ode' ? notesOf(core.songById('ode')) : notesOf(byId[short]);
    assert.equal(byId[full].beatsPerBar, (short === 'ode' ? core.songById('ode') : byId[short]).beatsPerBar, full);
    assert.equal(byId[full].pickup, (short === 'ode' ? core.songById('ode') : byId[short]).pickup, full);
    // l'estratto è l'inizio della versione completa, nota per nota
    assert.deepEqual(a.slice(0, b.length).map((n) => n.midi), b.map((n) => n.midi), `${full}: altezze`);
    // durate uguali, salvo l'anticipo legato di Beethoven nell'Inno completo (dalla 47ª nota, il Sol basso)
    const same = full === 'ode-completa' ? 46 : b.length;
    assert.deepEqual(a.slice(0, same).map((n) => n.beats), b.slice(0, same).map((n) => n.beats), `${full}: durate`);
  }
});

test('ritmi caratteristici', () => {
  // Fra Martino: «Sol La Sol Fa» a crome, «Mi Fa Sol» con il Sol lungo
  const fm = notesOf(byId['fra-martino']);
  assert.deepEqual(fm.slice(14, 20).map((n) => n.beats), [0.5, 0.5, 0.5, 0.5, 1, 1]);
  assert.deepEqual(fm.slice(8, 11).map((n) => [n.midi, n.beats]), [[64, 1], [65, 1], [67, 2]]);
  // Canone: cinque giri identici di 32 note
  const can = notesOf(byId['fra-martino-canone']);
  assert.equal(can.length, 5 * 32);
  for (let g = 1; g < 5; g++) assert.deepEqual(can.slice(g * 32, g * 32 + 32), can.slice(0, 32), `giro ${g + 1}`);
  // Brilla brilla: sei quarti e una minima in ogni frase, quattro strofe A B A
  for (const p of byId.brilla.phrases) assert.deepEqual(p.notes.map((n) => n.beats), [1, 1, 1, 1, 1, 1, 2]);
  const bc = notesOf(byId['brilla-completa']);
  assert.equal(bc.length, 4 * 42);
  for (let k = 0; k < bc.length; k += 42) assert.deepEqual(bc.slice(k, k + 42), notesOf(byId.brilla), `strofa ${k / 42 + 1} = estratto`);
  // Per Elisa: levare di due sedicesimi, primo gruppo di otto sedicesimi, poi il La più lungo
  const pe = notesOf(byId['per-elisa']);
  assert.deepEqual(pe.slice(0, 8).map((n) => n.beats), Array(8).fill(0.25));
  assert.equal(pe[8].beats, 0.75);
  // Per Elisa completa: prima volta (La da un quarto + levare Mi Re♯), seconda volta (La, Si Do Re verso il Do maggiore)
  const pc = byId['per-elisa-completa'].phrases;
  assert.deepEqual(pc[2].notes.slice(-3).map((n) => [n.midi, n.beats]), [[69, 1], [76, 0.25], [75, 0.25]]);
  assert.deepEqual(pc[5].notes.slice(-4).map((n) => n.midi), [69, 71, 72, 74]);
  assert.deepEqual(pc[6].notes.slice(0, 4).map((n) => [n.midi, n.beats]), [[76, 0.75], [67, 0.25], [77, 0.25], [76, 0.25]]);
  // riprese: la parte in Do (frasi 7-9) torna identica (11-13); le chiusure 10 e 14 condividono le batt. 19-21
  for (let i = 6; i <= 8; i++) assert.deepEqual(pc[i + 4].notes, pc[i].notes, `Per Elisa frase ${i + 5} = frase ${i + 1}`);
  assert.deepEqual(pc[13].notes.slice(0, 14), pc[9].notes.slice(0, 14));
  assert.deepEqual(pc[13].notes.slice(0, 14), pc[2].notes.slice(0, 14), 'batt. 5-7 uguali in tutte le chiusure');
  assert.deepEqual(pc[5].notes, pc[9].notes, 'seconda volta della prima parte = prima volta della seconda');
  // seconda passata della prima parte: batt. 1-4 senza levare, poi uguali
  assert.deepEqual(pc[3].notes, pc[0].notes.slice(2));
  assert.deepEqual(pc[4].notes, pc[1].notes);
  // Piazza viva: sincope (quarto puntato) e croma puntata + semicroma
  const pv = byId['piazza-viva'].phrases;
  assert.ok(pv[0].notes.some((n) => n.beats === 1.5));
  assert.deepEqual(pv[2].notes.slice(0, 2).map((n) => n.beats), [0.75, 0.25]);
  // Impulso: arpeggi a crome regolari
  for (const p of byId.impulso.phrases) assert.ok(p.notes.slice(0, 8).every((n) => n.beats === 0.5));
  // Inno completo: «Do Re Sol basso» poi il Mi anticipato e legato (2 quarti) che apre la ripresa
  const ode = byId['ode-completa'].phrases;
  assert.deepEqual(ode[3].notes.slice(0, 5).map((n) => [n.midi, n.beats]), [[60, 1], [62, 1], [55, 1], [64, 2], [64, 1]]);
  const oc = notesOf(byId['ode-completa']);
  assert.equal(oc.length, 2 * 94);
  assert.deepEqual(oc.slice(94), oc.slice(0, 94), 'seconda strofa = prima');
  assert.deepEqual(oc.slice(62, 94), oc.slice(30, 62), 'il ritorno B A\' si ripete uguale');
  // A' con l'anticipo ha le stesse altezze di A' semplice (frase 2)
  assert.deepEqual(ode[3].notes.slice(3).map((n) => n.midi), ode[1].notes.map((n) => n.midi));
  // Minuetto: 3/4, quarto e quattro crome, finale di tre quarti; prima parte (64 note) e seconda (62) ripetute
  const mi = byId.minuetto;
  assert.deepEqual(notesOf(mi).slice(0, 5).map((n) => n.beats), [1, 0.5, 0.5, 0.5, 0.5]);
  const part1 = notesOf(mi).slice(0, 64), part2 = notesOf(mi).slice(128, 190);
  assert.deepEqual(notesOf(mi).slice(64, 128), part1);
  assert.deepEqual(notesOf(mi).slice(190), part2);
  assert.deepEqual(part2.slice(0, 5).map((n) => n.midi), [76, 72, 74, 76, 72]);
  // Conto alla rovescia: un numero per tempo, dal 10 al 3 in due battute
  const cd = byId['conto-alla-rovescia'].phrases.find((p) => p.text.startsWith('10,'));
  assert.equal(cd.notes.reduce((a, n) => a + n.beats, 0), 8);
  const digits = [...cd.text].map((c, i) => [c, cd.notes[i].midi]).filter(([c]) => /[0-9]/.test(c) && c !== '0');
  for (let i = 1; i < digits.length; i++) assert.ok(digits[i][1] < digits[i - 1][1], 'il conto scende');
});

test('inizio e fine: melodie riconoscibili, chiusura sulla tonica', () => {
  for (const s of SONGS.filter((x) => !STUDY(x))) {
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

// Testi veri (modalità «testo della canzone»): solo dove c'è un testo di pubblico dominio con fonte.
const LYRIC_SONGS = { 'fra-martino': 'it', 'fra-martino-canone': 'it', brilla: 'en', 'santa-lucia': 'it', funiculi: 'nap' };

test('testi veri: brani attesi, lingua, fonte citata', () => {
  const withLyrics = SONGS.filter((s) => s.lyrics).map((s) => s.id).sort();
  assert.deepEqual(withLyrics, Object.keys(LYRIC_SONGS).sort());
  for (const s of SONGS.filter((x) => x.lyrics)) {
    const L = s.lyrics;
    assert.equal(L.lang, LYRIC_SONGS[s.id], s.id);
    assert.ok(['it', 'en', 'de', 'nap'].includes(L.lang), s.id);
    assert.ok(typeof L.source === 'string' && L.source.length > 30 && /https:\/\//.test(L.source), `${s.id}: fonte`);
    assert.ok(typeof L.note === 'string' && /pubblico dominio/.test(L.note), `${s.id}: nota sui diritti`);
    assert.ok(L.title === undefined || (typeof L.title === 'string' && L.title.length > 0), s.id);
  }
  assert.match(byId.brilla.lyrics.source, /Jane Taylor.*1806/);
  assert.match(byId.brilla.lyrics.phrases[0].text, /^Twinkle, twinkle, little star,$/);
  assert.equal(byId['fra-martino'].lyrics.phrases[0].text, "Fra' Martino campanaro");
});

test('testi veri: strofe sillabate fissate, il canone ripete cinque volte la strofa', () => {
  const flat = (s) => s.lyrics.phrases.flatMap((p) => p.syllables);
  const FM = ['Fra\'', 'Mar', 'ti', 'no', 'cam', 'pa', 'na', 'ro', 'dor', 'mi', 'tu?', 'dor', 'mi', 'tu?',
    'Suo', 'na', 'le', 'cam', 'pa', 'ne,', 'suo', 'na', 'le', 'cam', 'pa', 'ne:', 'Din!', 'don!', 'dan!', 'din!', 'don!', 'dan!'];
  const TW = ['Twin', 'kle,', 'twin', 'kle,', 'lit', 'tle', 'star,', 'How', 'I', 'won', 'der', 'what', 'you', 'are!',
    'Up', 'a', 'bove', 'the', 'world', 'so', 'high,', 'Like', 'a', 'dia', 'mond', 'in', 'the', 'sky.'];
  assert.deepEqual(flat(byId['fra-martino']), FM);
  assert.deepEqual(flat(byId['fra-martino-canone']), Array(5).fill(FM).flat());
  assert.deepEqual(flat(byId.brilla), [...TW, ...TW.slice(0, 14)]);
});

test('testi veri: una sillaba per nota, sillabe unite = testo, caratteri scrivibili', () => {
  for (const s of SONGS.filter((x) => x.lyrics)) {
    const lp = s.lyrics.phrases;
    assert.equal(lp.length, s.phrases.length, `${s.id}: una frase di testo per frase musicale`);
    lp.forEach((p, i) => {
      const where = `${s.id} frase ${i + 1}: «${p.text}»`;
      assert.equal(p.syllables.length, s.phrases[i].notes.length, where);
      for (const syl of p.syllables) {
        assert.match(syl, /^\p{L}/u, `${where}: sillaba «${syl}» senza lettera iniziale`);
        // al più uno Spazio interno: due parole cantate su una nota (sinalefe, «da è»)
        assert.match(syl, /^\S+( \p{L}\S*)?$/u, `${where}: spazi dentro «${syl}»`);
      }
      assert.ok(!/^ | $|  /.test(p.text), where);
      const spans = lyricSpans(p);
      assert.ok(spans, `${where}: sillabe e testo non combaciano`);
      // ricostruzione: le sillabe della stessa parola unite, uno Spazio tra le parole
      const rebuilt = p.syllables.map((syl, k) => syl + (spans[k].wordEnd && k < spans.length - 1 ? ' ' : '')).join('');
      assert.equal(rebuilt, p.text, where);
      assert.equal(spans.at(-1).wordEnd, true, where);
      const layouts = s.layout === 'it' ? ['it'] : ['it', 'us'];
      for (const lay of layouts) {
        for (const c of new Set(p.text)) assert.ok(core.strokesFor(lay, c), `${where}: «${c}» non si scrive su ${lay}`);
      }
    });
  }
});

test('lyricSpans: confini di parola e testi che non combaciano', () => {
  const spans = lyricSpans({ syllables: ['Twin', 'kle,', 'lit', 'tle'], text: 'Twinkle, little' });
  assert.deepEqual(spans, [
    { start: 0, end: 4, wordEnd: false }, { start: 4, end: 8, wordEnd: true },
    { start: 9, end: 12, wordEnd: false }, { start: 12, end: 15, wordEnd: true },
  ]);
  assert.equal(lyricSpans({ syllables: ['Twin', 'kle'], text: 'Twinkle star' }), null, 'testo avanzato');
  assert.equal(lyricSpans({ syllables: ['Twin', 'kel'], text: 'Twinkle' }), null, 'sillaba diversa');
  assert.equal(lyricSpans({ syllables: ['a', 'b'], text: 'a  b' }), null, 'doppio spazio');
  assert.equal(lyricSpans(null), null);
});

test('percorso didattico: lettere che si aggiungono, livelli crescenti, alfabeto completo', () => {
  const letters = (s) => new Set(textOf(s).toLowerCase().replace(/[^a-z]/g, ''));
  const levels = SONGS.map((s) => s.level);
  assert.deepEqual(levels, [...levels].sort((a, b) => a - b), 'catalogo in ordine di difficoltà');
  assert.ok([...letters(byId.passi)].every((c) => 'fjdk'.includes(c)), 'preparazione: solo F J D K');
  assert.ok([...letters(byId['fra-martino'])].every((c) => 'asdfghjkl'.includes(c) || 'ei'.includes(c)), 'Fra Martino: fila di casa + E I');
  const all = new Set(SONGS.flatMap((s) => [...letters(s)]));
  for (const c of ALPHABET) assert.ok(all.has(c), `manca la lettera ${c}`);
  // Il livello più alto usa più lettere diverse del più basso
  assert.ok(letters(byId.impulso).size > letters(byId.passi).size);
  // Livello 7: tutte e dieci le cifre nel catalogo
  const digits = new Set(SONGS.filter((s) => s.level === 7).flatMap((s) => textOf(s).match(/[0-9]/g)));
  assert.equal(digits.size, 10, 'cifre 0-9');
});

test('brani aggiunti: livello e tempo di partenza dalle misure, stili, autori di pubblico dominio', () => {
  for (const id of ADDED) {
    const s = byId[id];
    assert.ok(s, id);
    const m = M.metrics(s);
    assert.equal(s.level, m.suggestedLevel, `${id}: livello ${s.level}, misura ${m.suggestedLevel} (difficoltà ${m.difficulty})`);
    assert.equal(s.recommendedPct, m.recommendedPct, `${id}: tempo consigliato`);
    assert.ok(s.recommendedPct >= 25 && s.recommendedPct <= 100 && s.recommendedPct % 5 === 0, id);
  }
  // i brani esistenti non cambiano: la misura dei tasti resta entro un livello da quello scritto
  // tappe nuove del percorso: livello 1-2 per scelta (le lettere arrivano una coppia alla volta, quindi la misura
  // dei tasti, che conta tutte le lettere diverse, sovrastima); controllate in tests/percorso.test.mjs
  const NEW_STAGES = (x) => STUDY(x) || ['chiaro-di-luna', 'agnellino', 'ponte-di-londra', 'jingle-bells'].includes(x.id);
  for (const s of SONGS.filter((x) => !ADDED.includes(x.id) && !NEW_STAGES(x))) {
    assert.ok(Math.abs(M.metrics(s).suggestedLevel - s.level) <= 1, `${s.id}: livello ${s.level}, misura ${M.metrics(s).suggestedLevel}`);
    assert.equal(s.recommendedPct, undefined, `${s.id}: brano esistente non toccato`);
  }
  assert.equal(SONGS.filter((s) => s.style === 'popolare italiana').length, 2);
  assert.deepEqual(['viale-di-neon', 'quattro-quarti', 'otto-bit'].map((id) => byId[id].composer), Array(3).fill('Dieci Dita (originale)'));
  // fonti: autori con le date (morti da oltre 70 anni) e link alla stampa storica
  assert.match(byId['santa-lucia'].lyrics.source, /Cossovich \(1822-1911\).*Cottrau \(1827-1879\)/s);
  assert.match(byId.funiculi.lyrics.source, /Turco \(1846-1903\).*Denza \(1846-1922\).*Ricordi/s);
  for (const id of ['santa-lucia', 'funiculi']) {
    const years = [...byId[id].lyrics.source.matchAll(/\(\d{4}-(\d{4})\)/g)].map((x) => Number(x[1]));
    assert.ok(years.length >= 2 && years.every((y) => y < 2026 - 70), `${id}: ${years}`);
  }
  // ritornello di Funiculì: «funiculì, funiculà» ribattuto sul Sol, il Mi bemolle acuto con il «là»
  const fun = byId.funiculi.phrases[2].notes;
  assert.deepEqual(fun.slice(1, 16).map((n) => n.midi), Array(15).fill(67));
  assert.deepEqual([fun.at(-1).midi, fun.at(-1).beats], [75, 3]);
  // Santa Lucia: «Sul mare luccica» Fa Fa Si♭ | Si♭ La La, sinalefe «da è» su una nota sola
  assert.deepEqual(byId['santa-lucia'].lyrics.phrases[1].syllables.slice(2, 3), ['da è']);
  // Grieg: la scala che sale e il Re♯/Re/Si♭ cromatici della seconda battuta
  assert.deepEqual(byId['re-della-montagna'].phrases[0].notes.slice(7).map((n) => n.midi), [63, 59, 63, 62, 58, 62]);
  // Can-can: tre Re ribattuti; Tell: il «ta-ta-tam» (croma croma, poi semiminime)
  assert.deepEqual(byId['can-can'].phrases[0].notes.slice(5, 8).map((n) => n.midi), [74, 74, 74]);
  assert.deepEqual(byId['guglielmo-tell'].phrases[0].notes.slice(0, 5).map((n) => n.beats), [0.5, 0.5, 1, 0.5, 0.5]);
  // respiri (rest) nei brani dei primi livelli: Santa Lucia e Viale di neon respirano a fine di ogni frase
  for (const id of ['santa-lucia', 'viale-di-neon']) for (const p of byId[id].phrases) assert.ok(p.notes.at(-1).rest >= 1, `${id}: «${p.text}»`);
});

// Note più corte di un battito di fila nel brano intero (attraverso le frasi).
const shortRun = (s) => { let run = 0, max = 0; for (const n of s.phrases.flatMap((p) => p.notes)) { run = n.beats < 1 ? run + 1 : 0; max = Math.max(max, run); } return max; };

test('primi livelli senza raffiche: livello 1 solo note da un battito in su (salvo l\'ultima coppia di una frase), livello 2 al massimo 4 note corte di fila', () => {
  for (const s of SONGS.filter((x) => x.level === 1)) {
    s.phrases.forEach((p, k) => p.notes.forEach((n, i) => {
      if (i >= p.notes.length - 2) return;
      assert.ok(n.beats >= 1, `${s.id}, frase ${k + 1}, nota ${i + 1}: ${n.beats} battiti`);
    }));
  }
  for (const s of SONGS.filter((x) => x.level === 2)) assert.ok(shortRun(s) <= 4, `${s.id}: ${shortRun(s)} note corte di fila`);
  // Fra Martino resta la melodia vera: le quattro crome Sol La Sol Fa ci sono ancora
  assert.deepEqual(byId['fra-martino'].phrases[1].notes.slice(6, 10).map((n) => n.beats), [0.5, 0.5, 0.5, 0.5]);
});

test('Passi di casa: stesse lettere, frasi 3 e 4 a semiminime con la nota lunga in fondo, tempo consigliato dalle misure', () => {
  const p = byId.passi;
  assert.deepEqual(p.phrases.map((x) => x.text), ['fjf jfj', 'dkd kdk', 'fj dk fj dk', 'dkfj jfkd']);
  for (const k of [2, 3]) {
    const b = p.phrases[k].notes.map((n) => n.beats);
    assert.ok(b.slice(0, -1).every((x) => x === 1), `frase ${k + 1}: ${b}`);
    assert.ok(b.at(-1) >= 2, `frase ${k + 1}: finale lungo`);
  }
  assert.equal(shortRun(p), 0);
  assert.equal(p.phrases.at(-1).notes.at(-1).midi, 60, 'chiude sul Do');
  // senza raffiche il tetto del livello non frena: si parte dal 100%, a 60 battiti = una nota al secondo sui quarti
  // (prima: 65% di 72, alzato al minimo di 51 battiti, poi le crome al doppio)
  assert.deepEqual([p.bpm, M.metrics(p).recommendedPct], [60, 100]);
  assert.ok(M.metrics(p).peakWpm <= M.THRESHOLDS.PEAK_WPM[0]);
});
