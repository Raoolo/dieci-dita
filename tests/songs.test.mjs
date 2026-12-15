// Catalogo dei brani extra di Suona (js/suona/songs.js): forma, testi, caratteri per livello, estensione, ritmo,
// versioni complete contro gli estratti, note d'inizio e di fine.
// Uso: node --test tests/songs.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { SONGS, lyricSpans } = require('../js/suona/songs.js');
const core = require('../js/suona/core.js');   // per l'Inno alla gioia breve, che sta in core.js

const STYLES = ['classica', 'pop', 'elettronica'];
const DURATIONS = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4];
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

// Melodie note: inizio atteso (MIDI, Do4 = 60) e tonica del brano.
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
  assert.deepEqual(Object.keys(EXPECT).sort(), SONGS.map((s) => s.id).sort(), 'ogni brano ha inizio e fine verificati');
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
    if (s.pickup === 0 && s.variant === 'estratto') for (const p of s.phrases) assert.ok(p.notes.at(-1).beats >= 1, `${s.id}: «${p.text}» senza respiro`);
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

// Testi veri (modalità «testo della canzone»): solo dove c'è un testo di pubblico dominio con fonte.
const LYRIC_SONGS = { 'fra-martino': 'it', 'fra-martino-canone': 'it', brilla: 'en' };

test('testi veri: brani attesi, lingua, fonte citata', () => {
  const withLyrics = SONGS.filter((s) => s.lyrics).map((s) => s.id).sort();
  assert.deepEqual(withLyrics, Object.keys(LYRIC_SONGS).sort());
  for (const s of SONGS.filter((x) => x.lyrics)) {
    const L = s.lyrics;
    assert.equal(L.lang, LYRIC_SONGS[s.id], s.id);
    assert.ok(['it', 'en', 'de'].includes(L.lang), s.id);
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
        assert.ok(!/\s/.test(syl), `${where}: spazio dentro «${syl}»`);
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
