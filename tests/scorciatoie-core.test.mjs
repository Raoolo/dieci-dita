// Unit della pagina Scorciatoie: dati, combinazioni, AltGr, dita, giro, riepilogo, progressi.
//   node --test tests/scorciatoie-core.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const KB = require('../js/layouts.js');
const S = require('../js/scorciatoie/core.js');

/** Evento finto come quello del browser. */
function ev(key, { ctrl = false, alt = false, shift = false, meta = false, code = '', altGraph = false, repeat = false } = {}) {
  return { key, code, ctrlKey: ctrl, altKey: alt, shiftKey: shift, metaKey: meta, repeat, getModifierState: (m) => (m === 'AltGraph' ? altGraph : false) };
}

test('ogni scorciatoia ha dati completi e almeno una combinazione', () => {
  const ids = new Set();
  for (const s of S.SHORTCUTS) {
    assert.ok(!ids.has(s.id), 'id unico ' + s.id); ids.add(s.id);
    assert.ok(S.LEVELS.some((l) => l.id === s.level), 'livello ' + s.id);
    assert.ok(['field', 'live', 'sim'].includes(s.practice), 'pratica ' + s.id);
    assert.ok(['low', 'medium', 'high'].includes(s.risk), 'rischio ' + s.id);
    assert.ok(s.label && s.does && s.where && s.tip, 'testi ' + s.id);
    assert.ok(s.combo.pc || s.combo.mac, 'combinazione ' + s.id);
    for (const p of ['pc', 'mac']) {
      for (const c of S.combosFor(s, p)) {
        assert.ok(Array.isArray(c.mods) && typeof c.key === 'string' && c.key, `forma ${s.id} ${p}`);
        assert.ok(c.mods.every((m) => ['Control', 'Alt', 'Shift', 'Meta'].includes(m)), `modificatori ${s.id}`);
      }
    }
    if (s.practice !== 'sim') assert.ok(s.setup && typeof s.setup.text === 'string', 'campo di prova ' + s.id);
    if (s.risk === 'high') assert.ok(s.warn, 'spiegazione del pericolo ' + s.id);
  }
  assert.ok(S.SHORTCUTS.length >= 36, 'almeno 36 scorciatoie');
});

test('nessuna combinazione PC usa Ctrl+Alt (su Windows è AltGr)', () => {
  for (const s of S.SHORTCUTS) for (const c of S.combosFor(s, 'pc')) {
    assert.ok(!(c.mods.includes('Control') && c.mods.includes('Alt')), s.id);
  }
});

test('le scorciatoie che una pagina non può fermare sono solo simulate', () => {
  // Chromium accelerator_table.cc (riservate) + Firefox browser-sets.inc + sistema operativo
  const reservedPc = [['Control', 'w'], ['Control', 'F4'], ['Control', 'Shift', 'w'], ['Control', 't'], ['Control', 'n'], ['Control', 'Shift', 't'],
    ['Control', 'Shift', 'n'], ['Control', 'Tab'], ['Control', 'Shift', 'Tab'], ['Control', 'PageDown'], ['Control', 'PageUp'], ['Alt', 'F4'], ['Alt', 'Tab'], ['Meta', 'd'], ['Meta', 'l']];
  const reservedMac = [['Meta', 'w'], ['Meta', 'Shift', 'w'], ['Meta', 'q'], ['Meta', 't'], ['Meta', 'n'], ['Meta', 'Shift', 't'], ['Meta', 'Tab'], ['Meta', 'Space']];
  const check = (list, platform) => {
    for (const r of list) {
      const c = { mods: r.slice(0, -1), key: r[r.length - 1] };
      for (const s of S.SHORTCUTS) for (const x of S.combosFor(s, platform)) {
        if (S.sameCombo(x, c)) assert.equal(s.practice, 'sim', `${s.id} (${r.join('+')}) solo simulata`);
      }
    }
  };
  check(reservedPc, 'pc'); check(reservedMac, 'mac');
  for (const id of ['chiudi-scheda', 'chiudi-finestra', 'chiudi-programma', 'nuova-scheda', 'riapri-scheda', 'scheda-dopo', 'nuova-finestra', 'ricarica', 'indietro']) {
    assert.equal(S.byId(id).practice, 'sim', id);
  }
  for (const id of ['copia', 'taglia', 'incolla', 'annulla', 'ripeti', 'seleziona-tutto', 'seleziona-parola', 'fine-riga', 'inizio-riga']) assert.equal(S.byId(id).practice, 'field', id);
  for (const id of ['cerca', 'salva']) assert.equal(S.byId(id).practice, 'live', id);
});

test('matches: insieme esatto dei modificatori, lettere maiuscole, Mac e PC', () => {
  const copia = S.byId('copia');
  assert.ok(S.matches(ev('c', { ctrl: true, code: 'KeyC' }), copia, 'pc'));
  assert.ok(S.matches(ev('C', { ctrl: true, code: 'KeyC' }), copia, 'pc'), 'Bloc Maiusc acceso: la lettera arriva maiuscola ma è Copia');
  assert.ok(!S.matches(ev('C', { ctrl: true, shift: true, code: 'KeyC' }), copia, 'pc'));
  assert.ok(!S.matches(ev('c', { meta: true }), copia, 'pc'), 'Cmd+C non è Copia sul PC');
  assert.ok(S.matches(ev('c', { meta: true }), copia, 'mac'));
  assert.ok(!S.matches(ev('c', { ctrl: true }), copia, 'mac'), 'control+C non è Copia sul Mac');
  const riapri = S.byId('riapri-scheda');
  assert.ok(S.matches(ev('T', { ctrl: true, shift: true }), riapri, 'pc'), 'la lettera con Maiusc arriva maiuscola');
  const ripeti = S.byId('ripeti');
  assert.ok(S.matches(ev('y', { ctrl: true }), ripeti, 'pc'));
  assert.ok(S.matches(ev('Z', { ctrl: true, shift: true }), ripeti, 'pc'), 'variante Ctrl+Maiusc+Z');
  assert.ok(S.matches(ev('Z', { meta: true, shift: true }), ripeti, 'mac'));
  // Opzione su Mac cambia la lettera: si usa il tasto fisico
  assert.equal(S.normKey(ev('∂', { alt: true, code: 'KeyD' })), 'd');
  assert.ok(S.matches(ev(' ', { meta: true, code: 'Space' }), S.byId('spotlight'), 'mac'));
  assert.ok(S.matches(ev('+', { ctrl: true, code: 'BracketRight' }), S.byId('zoom-piu'), 'pc'), 'zoom + sulla tastiera italiana');
  assert.ok(S.matches(ev('=', { ctrl: true, code: 'Equal' }), S.byId('zoom-piu'), 'pc'), 'zoom = sulla tastiera US');
});

test('AltGr: Ctrl+Alt su Windows e AltGraph su Linux si scartano; cmd+option su Mac resta', () => {
  const e1 = ev('@', { ctrl: true, alt: true, code: 'Semicolon' });
  assert.equal(S.eventCombo(e1, 'pc'), null);
  assert.ok(S.isAltGr(e1, 'pc'));
  const e2 = ev('[', { altGraph: true, code: 'BracketLeft' });
  assert.equal(S.eventCombo(e2, 'pc'), null);
  assert.ok(!S.isShortcutLike(e1, 'pc'));
  assert.ok(S.eventCombo(ev('Escape', { meta: true, alt: true }), 'mac'), 'cmd+option su Mac resta una combinazione');
});

test('isShortcutLike: la scrittura normale non conta mai come tentativo', () => {
  assert.ok(!S.isShortcutLike(ev('a')));
  assert.ok(!S.isShortcutLike(ev('A', { shift: true })));
  assert.ok(!S.isShortcutLike(ev('Shift', { shift: true })), 'solo un modificatore');
  assert.ok(!S.isShortcutLike(ev('Control', { ctrl: true })));
  assert.ok(!S.isShortcutLike(ev('Backspace')));
  assert.ok(S.isShortcutLike(ev('c', { ctrl: true })));
  assert.ok(S.isShortcutLike(ev('Home')));
  assert.ok(S.isShortcutLike(ev('ArrowRight', { shift: true })));
  assert.ok(S.isShortcutLike(ev('F5')));
});

test('shouldPrevent: solo le scorciatoie del browser dal vivo, mai scrittura, campo o simulate', () => {
  const live = { practice: 'live' }, field = { practice: 'field' }, sim = { practice: 'sim' };
  assert.ok(S.shouldPrevent(ev('s', { ctrl: true }), live, 'pc'));
  assert.ok(S.shouldPrevent(ev('f', { ctrl: true }), field, 'pc'), 'Cerca per sbaglio nel campo: ferma');
  assert.ok(!S.shouldPrevent(ev('c', { ctrl: true }), field, 'pc'), 'Copia la fa il browser');
  assert.ok(!S.shouldPrevent(ev('z', { ctrl: true }), live, 'pc'));
  assert.ok(!S.shouldPrevent(ev('a'), live, 'pc'));
  for (const [k, o] of [['w', { ctrl: true }], ['t', { ctrl: true }], ['W', { ctrl: true, shift: true }], ['T', { ctrl: true, shift: true }], ['n', { ctrl: true }], ['Tab', { ctrl: true }], ['F4', { alt: true }], ['s', { ctrl: true }]]) {
    assert.ok(!S.shouldPrevent(ev(k, o), sim, 'pc'), 'in un passo simulato niente preventDefault: ' + k);
  }
  for (const [k, o] of [['w', { ctrl: true }], ['t', { ctrl: true }], ['T', { ctrl: true, shift: true }], ['F4', { alt: true }], ['r', { ctrl: true }], ['F5', {}]]) {
    assert.ok(!S.shouldPrevent(ev(k, o), live, 'pc'), 'le pericolose non si toccano mai: ' + k);
  }
  assert.ok(!S.shouldPrevent(ev('q', { meta: true }), live, 'mac'));
  assert.ok(!S.shouldPrevent(ev('s', { ctrl: true }), null, 'pc'), 'fuori dal giro niente');
});

test('etichette PC e Mac', () => {
  assert.equal(S.label(S.comboFor(S.byId('copia'), 'pc'), 'pc'), 'Ctrl + C');
  assert.equal(S.label(S.comboFor(S.byId('copia'), 'mac'), 'mac'), 'cmd + C');
  assert.equal(S.label(S.comboFor(S.byId('riapri-scheda'), 'pc'), 'pc'), 'Ctrl + Maiusc + T');
  assert.equal(S.label(S.comboFor(S.byId('uscita-forzata'), 'mac'), 'mac'), 'cmd + option + Esc');
  assert.equal(S.label(S.comboFor(S.byId('ritaglio'), 'pc'), 'pc'), 'Win + Maiusc + S');
  assert.equal(S.label(S.comboFor(S.byId('chiudi-programma'), 'pc'), 'pc'), 'Alt + F4');
  assert.equal(S.label(S.comboFor(S.byId('fine-riga'), 'pc'), 'pc'), 'Fine');
  assert.equal(S.parts(S.comboFor(S.byId('copia'), 'mac'), 'mac')[0].symbol, '⌘');
});

test('dita: mignolo su Ctrl, pollice su Alt e cmd, niente dito su due tasti', () => {
  const f = (id, p = 'pc', lay = 'it') => S.fingersFor(S.comboFor(S.byId(id), p), p, lay);
  assert.deepEqual(f('copia').map((x) => [x.code, x.f3]), [['ControlLeft', 'lp'], ['KeyC', 'lm']]);
  assert.deepEqual(f('seleziona-tutto').map((x) => x.f3), ['lp', 'lr'], 'A col mignolo occupato: anulare');
  assert.deepEqual(f('annulla').map((x) => [x.code, x.f3]), [['ControlLeft', 'lp'], ['KeyZ', 'lr']]);
  assert.deepEqual(f('chiudi-programma').map((x) => [x.code, x.f3]), [['AltLeft', 'lt'], ['F4', 'li']]);
  assert.deepEqual(f('copia', 'mac').map((x) => [x.code, x.f3]), [['MetaLeft', 'lt'], ['KeyC', 'lm']]);
  assert.deepEqual(f('spotlight', 'mac').map((x) => x.f3), ['lt', 'rt']);
  assert.deepEqual(f('chiudi-finestra').map((x) => [x.code, x.f3]), [['ControlLeft', 'lp'], ['ShiftLeft', 'lr'], ['KeyW', 'lm']]);
  assert.deepEqual(f('uscita-forzata', 'mac').map((x) => [x.code, x.f3]), [['MetaLeft', 'lt'], ['AltLeft', 'lr'], ['Escape', 'lp']]);
  assert.deepEqual(f('seleziona-parola').map((x) => [x.code, x.f3]), [['ControlLeft', 'lp'], ['ShiftLeft', 'lr'], ['ArrowRight', 'rr']]);
  for (const s of S.SHORTCUTS) for (const p of ['pc', 'mac']) for (const lay of ['it', 'us']) {
    const c = S.comboFor(s, p);
    if (!c) continue;
    const fs = S.fingersFor(c, p, lay);
    assert.equal(fs.length, c.mods.length + 1, `${s.id} ${p} ${lay}: un dito per tasto`);
    assert.equal(new Set(fs.map((x) => x.f3)).size, fs.length, `${s.id} ${p} ${lay}: dita diverse`);
    assert.ok(fs.every((x) => x.code), `${s.id} ${p} ${lay}: codici`);
  }
  assert.equal(S.keyCode('+', 'it'), 'BracketRight');
  assert.equal(S.keyCode('+', 'us'), 'Equal');
  assert.equal(S.keyCode('-', 'it'), 'Slash');
  assert.match(S.fingerText(S.comboFor(S.byId('copia'), 'pc'), 'pc', 'it'), /^Mignolo sinistro su Ctrl, medio sinistro su C$/);
});

test('layouts.js: codici delle file allineati, tasti nuovi presenti, LAYOUTS invariato', () => {
  for (const id of ['it', 'us']) {
    const lay = KB.LAYOUTS[id];
    lay.rows.forEach((row, r) => assert.equal(KB.ROW_CODES[id][r].length, row.length, `${id} fila ${r}`));
    assert.equal(KB.codeAt(lay, 2, 1), 'KeyA');
    assert.equal(lay.rows.length, 5, 'nessuna fila aggiunta a LAYOUTS');
  }
  assert.equal(Object.keys(KB.LAYOUTS).join(','), 'it,us');
  assert.equal(KB.EXTRA_KEYS.fn.length, 13);
  assert.ok(KB.EXTRA_KEYS.bottom.mac.some((k) => k.label === 'cmd'));
});

test('giro: guidato poi a memoria; Attenzione con il rimedio dopo ogni chiusura', () => {
  const g = S.giro('testo', 'pc');
  assert.equal(g.length, 14);
  assert.deepEqual(g.slice(0, 7).map((s) => s.pass), Array(7).fill(1));
  assert.deepEqual(g.slice(7).map((s) => s.pass), Array(7).fill(2));
  const a = S.giro('attenzione', 'pc');
  assert.deepEqual(a.map((s) => s.id), ['chiudi-scheda', 'riapri-scheda', 'chiudi-finestra', 'riapri-scheda', 'chiudi-programma', 'chiudi-scheda', 'chiudi-finestra', 'chiudi-programma']);
  assert.ok(a.every((s) => s.practice === 'sim'));
  assert.deepEqual(S.shortcutsFor('sistema', 'pc').map((s) => s.id), ['alt-tab', 'desktop', 'appunti', 'ritaglio', 'blocca']);
  assert.deepEqual(S.shortcutsFor('sistema', 'mac').map((s) => s.id), ['cmd-tab', 'spotlight', 'schermata', 'uscita-forzata']);
  assert.equal(S.chordFor({ id: 'chiudi-scheda' }, 0).name, 'dim7');
  assert.equal(S.chordFor({ id: 'riapri-scheda', remedyOf: 'chiudi-scheda' }, 1).name, 'C');
  assert.equal(S.chordFor({ id: 'copia' }, 1).notes.length, 4);
});

test('Session e riepilogo', () => {
  const s = new S.Session('browser', 'pc');
  assert.equal(s.step.id, 'cerca');
  s.err('ctrl+g'); s.ok();
  while (!s.finished) s.ok();
  const sum = s.summary();
  assert.equal(sum.errors, 1);
  assert.equal(sum.complete, true);
  assert.equal(sum.precision, Math.round(100 * sum.steps / (sum.steps + 1)));
  assert.equal(sum.per.find((p) => p.id === 'cerca').errors, 1);
  assert.match(S.summaryText(sum), /A memoria tutte giuste; 1 stonatura/);
});

test('progressi: pulizia e registrazione del giro', () => {
  assert.deepEqual(S.cleanStore('rotto'), S.emptyStore());
  const dirty = S.cleanStore({ platform: 'amiga', layout: 'us', levels: { testo: { runs: 2, best: 140 }, ignoto: { runs: 1 } }, shortcuts: { copia: { ok: 3, err: 1 }, nulla: {} } });
  assert.equal(dirty.platform, null); assert.equal(dirty.layout, 'us');
  assert.equal(dirty.levels.testo.best, 100); assert.ok(!dirty.levels.ignoto); assert.ok(!dirty.shortcuts.nulla);
  const s = new S.Session('testo', 'pc');
  while (!s.finished) s.ok();
  const st = S.recordRun(S.emptyStore(), s.summary(), '2026-12-16');
  assert.deepEqual(st.levels.testo, { runs: 1, best: 100, last: 100, done: true, at: '2026-12-16' });
  assert.equal(st.shortcuts.copia.ok, 2);
  assert.equal(S.STORE_KEY, 'dieciDita.scorciatoie.v1');
});

test('rilevamento del sistema', () => {
  assert.equal(S.detectPlatform({ userAgentData: { platform: 'macOS' } }), 'mac');
  assert.equal(S.detectPlatform({ platform: 'MacIntel' }), 'mac');
  assert.equal(S.detectPlatform({ platform: 'Win32' }), 'pc');
  assert.equal(S.detectPlatform({ platform: 'Linux x86_64' }), 'pc');
  assert.equal(S.detectPlatform({ platform: '', userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)' }), 'mac');
  assert.equal(S.detectPlatform(null), 'pc');
});

// ---------- rilievi della review 2026-12-16 ----------
test('sistema scelto diverso da quello rilevato: le combinazioni con cmd/Win/Super diventano solo simulate', () => {
  // Mac scelto su un PC: cmd è il tasto Windows (Win+L blocca, Win+D mostra il desktop, Win+V gli appunti)
  for (const id of ['indirizzi', 'preferiti', 'incolla', 'seleziona-tutto', 'fine-riga']) {
    assert.equal(S.practiceFor(S.byId(id), 'mac', 'pc'), 'sim', id);
    assert.equal(S.practiceFor(S.byId(id), 'mac', 'mac'), S.byId(id).practice, id + ' sul Mac vero resta dal vivo');
  }
  // anche Opzione (= Alt sul PC: Alt+← è Indietro) e Control diventano solo simulati
  for (const id of ['cancella-parola', 'parola-prima', 'parola-dopo', 'seleziona-parola']) {
    assert.equal(S.practiceFor(S.byId(id), 'mac', 'pc'), 'sim', id + ' (Opzione) su un PC');
  }
  // PC scelto su un Mac: Ctrl + frecce cambiano spazio, Home/Fine spesso non ci sono
  for (const id of ['parola-dopo', 'parola-prima', 'seleziona-parola', 'inizio-riga', 'fine-riga', 'seleziona-fine', 'inizio-testo', 'fine-testo', 'copia']) {
    assert.equal(S.practiceFor(S.byId(id), 'pc', 'mac'), 'sim', id + ' (PC) su un Mac');
  }
  // resta dal vivo solo ciò che usa al più Maiusc e tasti presenti su entrambe le tastiere
  assert.equal(S.practiceFor(S.byId('seleziona-lettera'), 'mac', 'pc'), 'field');
  assert.equal(S.practiceFor(S.byId('seleziona-lettera'), 'pc', 'mac'), 'field');
  const g = S.giro('browser', 'mac', 'it', 'pc');
  assert.ok(g.every((s) => s.practice === 'sim' && s.demoted), 'tutto il livello Browser simulato');
  const ses = new S.Session('testo', 'mac', 'it', 'pc');
  assert.equal(ses.step.practice, 'sim');
  // la pagina non ferma più cmd+L (sarebbe Win+L, che comunque non si può fermare)
  const live = { practice: 'live' };
  assert.ok(!S.shouldPrevent(ev('l', { meta: true, code: 'KeyL' }), live, 'mac', 'pc'));
  assert.ok(S.shouldPrevent(ev('l', { meta: true, code: 'KeyL' }), live, 'mac', 'mac'));
  // senza sistema rilevato (o uguale) niente cambia
  assert.equal(S.practiceFor(S.byId('cerca'), 'pc', 'pc'), 'live');
  assert.equal(S.practiceFor(S.byId('cerca'), 'pc', 'mac'), 'sim', 'sistema incrociato: tutte le combinazioni con modificatori simulate');
  assert.deepEqual(S.giro('testo', 'pc').map((s) => s.practice), S.giro('testo', 'pc', 'it', 'pc').map((s) => s.practice));
});

test('Mac: Ctrl+Option e Opzione per scrivere simboli o accenti non contano; Opzione + frecce e Backspace sì', () => {
  assert.equal(S.eventCombo(ev('@', { ctrl: true, alt: true, code: 'KeyQ' }), 'mac'), null, 'Ctrl+Opzione ignorato anche su Mac');
  assert.ok(!S.isShortcutLike(ev('@', { ctrl: true, alt: true }), 'mac'));
  assert.ok(!S.isShortcutLike(ev('Dead', { alt: true, code: 'KeyE' }), 'mac'), 'Opzione+E per l’accento');
  assert.ok(!S.isShortcutLike(ev('€', { alt: true, code: 'KeyE' }), 'mac'), 'Opzione per un simbolo');
  assert.ok(!S.isShortcutLike(ev('[', { alt: true, shift: true, code: 'BracketLeft' }), 'mac'));
  assert.ok(S.isShortcutLike(ev('ArrowLeft', { alt: true, code: 'ArrowLeft' }), 'mac'), 'Opzione + freccia resta');
  assert.ok(S.matches(ev('ArrowRight', { alt: true, shift: true }), S.byId('seleziona-parola'), 'mac'));
  assert.ok(S.matches(ev('Backspace', { alt: true, code: 'Backspace' }), S.byId('cancella-parola'), 'mac'));
  assert.ok(S.matches(ev('Escape', { meta: true, alt: true, code: 'Escape' }), S.byId('uscita-forzata'), 'mac'), 'cmd+Opzione+Esc resta');
  assert.ok(S.matches(ev('∂', { meta: true, alt: true, code: 'KeyD' }), { combo: { mac: { mods: ['Meta', 'Alt'], key: 'd' } } }, 'mac'));
  // sul PC Alt + lettera resta una combinazione (Alt + D = indirizzi)
  assert.ok(S.matches(ev('d', { alt: true, code: 'KeyD' }), S.byId('indirizzi'), 'pc'));
});

test('testi per sistema: niente Ctrl sul Mac, niente cmd sul PC, dita coerenti con la presa', () => {
  for (const s of S.SHORTCUTS) {
    for (const p of ['pc', 'mac']) {
      if (!S.comboFor(s, p)) continue;
      const t = ['tip', 'warn', 'does', 'where', 'task'].map((k) => S.textFor(s, k, p) || '').join(' ');
      if (p === 'mac') assert.ok(!/Ctrl/.test(t), `${s.id} mac: ${t}`);
      else assert.ok(!/\bcmd\b/.test(t), `${s.id} pc: ${t}`);
    }
  }
  // seleziona tutto su Mac: pollice su cmd, mignolo sulla A (come fingersFor)
  const tip = S.textFor(S.byId('seleziona-tutto'), 'tip', 'mac');
  assert.match(tip, /pollice/i); assert.match(tip, /mignolo/i);
  assert.deepEqual(S.fingersFor(S.comboFor(S.byId('seleziona-tutto'), 'mac'), 'mac', 'it').map((x) => x.f3), ['lt', 'lp']);
  assert.match(S.textFor(S.byId('chiudi-scheda'), 'tip', 'mac'), /cmd \+ maiusc \+ T/);
  // parola successiva: Windows all'inizio della successiva, Mac alla fine della parola
  assert.match(S.textFor(S.byId('parola-dopo'), 'does', 'pc'), /inizio della parola successiva/);
  assert.match(S.textFor(S.byId('parola-dopo'), 'does', 'mac'), /fine della parola/);
  // Sistema: istruzioni di Windows, non di Linux; Win+V va attivato
  for (const id of ['desktop', 'appunti', 'ritaglio', 'blocca', 'alt-tab']) assert.match(S.textFor(S.byId(id), 'does', 'pc'), /Windows/, id);
  assert.match(S.textFor(S.byId('appunti'), 'does', 'pc'), /attiv/);
  assert.match(S.textFor(S.levelOf('sistema'), 'intro', 'pc'), /Linux/);
});

test('Scheda successiva su Mac: accettata anche cmd + option + → (guida Chrome)', () => {
  const sc = S.byId('scheda-dopo');
  assert.ok(S.matches(ev('ArrowRight', { meta: true, alt: true }), sc, 'mac'));
  assert.ok(S.matches(ev('Tab', { ctrl: true }), sc, 'mac'));
});

test('a memoria con un aiuto non vale come «al primo colpo»', () => {
  const s = new S.Session('browser', 'pc');
  while (s.step.pass === 1) s.ok();
  s.help(); s.ok();
  while (!s.finished) s.ok();
  const sum = s.summary();
  assert.equal(sum.errors, 0);
  assert.equal(sum.memoryHelped, 1);
  assert.equal(sum.memoryClean, sum.memory - 1);
  assert.doesNotMatch(S.summaryText(sum), /al primo colpo, anche a memoria/);
  assert.match(S.summaryText(sum), /1 scorciatoia da ripassare/);
  assert.equal(sum.per.find((p) => p.id === 'cerca').helped, 1);
  const g = new S.Session('browser', 'pc');
  g.help();
  assert.ok(!g.step.helped, 'nel giro guidato la combinazione è già in vista: nessun aiuto contato');
});

test('campo di prova: cosa è cambiato, in una frase', () => {
  const st = (v, a, b = a) => ({ v, a, b });
  const T1 = 'Il mare è calmo stasera.';
  // incolla nel buco
  let ch = S.describeChange(st('Il ___ è calmo stasera.', 3, 6), st(T1, 7));
  assert.deepEqual([ch.kind, ch.removed, ch.inserted], ['text', '___', 'mare']);
  assert.equal(S.changeText(ch), 'Al posto di «___» ora c’è «mare».');
  // annulla e ripeti
  assert.equal(S.changeText(S.describeChange(st(T1 + ' Domani piove.', 24, 38), st(T1, 24))), 'Tolto «Domani piove.».');
  assert.equal(S.changeText(S.describeChange(st(T1, 24), st(T1 + ' Domani piove.', 38))), 'Aggiunto «Domani piove.».');
  // selezione e cursore
  assert.equal(S.changeText(S.describeChange(st(T1, 0), st(T1, 0, T1.length))), `Selezionato: «${T1}».`);
  const T2 = 'Scrivere con dieci dita è come suonare il pianoforte.';
  assert.equal(S.changeText(S.describeChange(st(T2, 0), st(T2, 9))), 'Il cursore ora è qui: «Scrivere ▏con dieci dita è».');
  assert.equal(S.changeText(S.describeChange(st(T2, 8), st(T2, T2.length))), 'Il cursore ora è in fondo alla riga.');
  assert.equal(S.changeText(S.describeChange(st(T2 + '\n' + T1, 60), st(T2 + '\n' + T1, 0))), 'Il cursore ora è all’inizio del testo.');
  // niente di cambiato; testo lungo tagliato
  assert.equal(S.describeChange(st(T1, 3), st(T1, 3)).kind, 'none');
  assert.equal(S.changeText(S.describeChange(st(T1, 3), st(T1, 3))), '');
  assert.equal(S.quote('a'.repeat(50)).length, 42);
  assert.equal(S.quote(' '), '«spazio»');
});

test('livello del testo: ogni passo dal vivo parte da un campo in cui l’effetto si vede', () => {
  const T = (id) => S.byId(id).setup;
  const inc = T('incolla');
  assert.equal(inc.text.slice(inc.sel[0], inc.sel[1]), '___', 'Incolla: il buco è selezionato');
  assert.equal(inc.text.replace('___', inc.want), T('copia').text, 'la parola copiata completa la frase');
  assert.equal(T('copia').text.slice(...T('copia').sel), inc.want);
  const cut = T('taglia');
  const cutWord = cut.text.slice(cut.sel[0], cut.sel[1]);
  assert.equal(cutWord.trim(), cut.then.word);
  const rest = cut.text.slice(0, cut.sel[0]) + cut.text.slice(cut.sel[1]);
  assert.equal(rest.slice(0, cut.then.at) + cutWord + rest.slice(cut.then.at), 'Il mare è calmo stasera.', 'tagliata e rimessa al posto giusto');
  assert.match(T('annulla').prep, /^mark:/, 'Annulla: la modifica del gioco è evidenziata');
  assert.equal(T('ripeti').after, 'annulla');
  assert.equal(T('ripeti').prep.slice(9), T('annulla').prep.slice(5), 'Ripeti rimette quello che Annulla ha tolto');
  const order = S.giro('testo', 'pc').map((s) => s.id);
  for (let i = 0; i < order.length; i++) if (order[i] === 'ripeti') assert.equal(order[i - 1], 'annulla', 'Ripeti viene sempre subito dopo Annulla');
});

// ---------- formati (js/formati.js): tasti assenti con Fn ----------
const FMT = require('../js/formati.js');
test('formato senza il tasto: la combinazione passa da Fn, con le dita giuste', () => {
  const g60 = FMT.geometry('60', 'ansi', 'it', 'pc'), g75 = FMT.geometry('75', 'ansi', 'it', 'pc'), g65 = FMT.geometry('65', 'ansi', 'it', 'pc');
  const altF4 = S.comboFor(S.byId('chiudi-programma') || S.SHORTCUTS.find((s) => s.combo.pc && s.combo.pc.key === 'F4'), 'pc');
  assert.equal(S.label(altF4, 'pc', g75), 'Alt + F4');
  assert.equal(S.label(altF4, 'pc', g60), 'Alt + Fn + 4');
  assert.match(S.fnNote(altF4, g60), /Fn \+ 4/);
  assert.equal(S.fnNote(altF4, g75), '');
  const fs = S.fingersFor(altF4, 'pc', 'it', g60);
  assert.deepEqual(fs.map((f) => [f.code, f.f3, f.role]), [['AltLeft', 'lt', 'mod'], ['Fn', 'rt', 'mod'], ['Digit4', 'li', 'key']]);
  assert.match(S.fingerText(altF4, 'pc', 'it', g60), /pollice destro su Fn/);
  const home = { mods: ['Control'], key: 'Home' };
  assert.equal(S.label(home, 'pc', g65), 'Ctrl + Fn + ←');
  assert.equal(S.label(home, 'pc', g60), 'Ctrl + Fn + U');
  assert.equal(S.label(home, 'pc', null), 'Ctrl + Home');
  const right = { mods: ['Control'], key: 'ArrowRight' };
  assert.equal(S.label(right, 'pc', g60), 'Ctrl + Fn + L');
  assert.equal(S.parts(right, 'pc', g60).at(-1).stands, '→');
});
test('tastiera disegnata: sul 60% si suona con Fn agganciato', () => {
  const g60 = FMT.geometry('60', 'ansi', 'it', 'pc'), g75 = FMT.geometry('75', 'ansi', 'it', 'pc');
  const sc = S.SHORTCUTS.find((s) => s.combo.pc && s.combo.pc.key === 'F4');
  assert.ok(S.simMatch(sc, 'pc', 'it', g75, ['Alt'], 'F4'));
  assert.ok(!S.simMatch(sc, 'pc', 'it', g60, ['Alt'], 'Digit4'));
  assert.ok(S.simMatch(sc, 'pc', 'it', g60, ['Alt', 'Fn'], 'Digit4'));
  assert.ok(!S.simMatch(sc, 'pc', 'it', g75, ['Alt', 'Fn'], 'Digit4'));
  const ct = S.SHORTCUTS.find((s) => s.combo.pc && s.combo.pc.key === 't' && s.combo.pc.mods.length === 1);
  assert.ok(S.simMatch(ct, 'pc', 'it', g60, ['Control'], 'KeyT'), 'le lettere non cambiano');
});
test('Home e Fine: il dito della presa e della guida è quello del formato', () => {
  for (const s of FMT.SIZES) for (const std of ['ansi', 'iso']) {
    const g = FMT.geometry(s.id, std, 'it', 'pc');
    for (const key of ['Home', 'End', 'PageUp', 'ArrowRight']) for (const mods of [[], ['Control'], ['Shift']]) {
      const combo = { mods, key };
      const fs = S.fingersFor(combo, 'pc', 'it', g);
      const k = fs.find((f) => f.role === 'key');
      const sub = S.fnSub(combo, g, 'it');
      const want = g.at(sub ? sub.via : S.keyCode(key, 'it'));
      if (!want) continue;
      const wf = want.f === 'th' ? 'th' : want.f;
      assert.ok(k.finger === wf || fs.filter((f) => f.role === 'mod').some((m) => m.f3 === wf),
        `${s.id} ${std} ${mods.join('+')} ${key}: dito ${k.f3}, formato ${wf}`);
      // la riga delle dita nomina lo stesso dito della presa
      const LONG = { rm: 'medio destro', rp: 'mignolo destro', rr: 'anulare destro', ri: 'indice destro' };
      if (LONG[k.f3]) assert.match(S.fingerText(combo, 'pc', 'it', g), new RegExp(LONG[k.f3], 'i'));
    }
  }
});
test('consiglio scritto: solo se vale per il formato (Fine col medio solo dove Fine sta sopra le frecce)', () => {
  const fine = S.byId('fine-riga') || S.SHORTCUTS.find((s) => s.combo.pc && s.combo.pc.key === 'End' && !s.combo.pc.mods.length);
  const combo = S.comboFor(fine, 'pc');
  const ok = { 60: false, 65: false, 75: false, tkl: true, 96: false, 100: true };
  for (const [size, want] of Object.entries(ok)) assert.equal(S.tipFits(combo, 'pc', 'it', FMT.geometry(size, 'ansi', 'it', 'pc')), want, size);
  assert.equal(S.tipFits(combo, 'pc', 'it', null), true, 'senza formato: il consiglio scritto');
  const copia = S.comboFor(S.byId('copia'), 'pc');
  for (const s of FMT.SIZES) assert.equal(S.tipFits(copia, 'pc', 'it', FMT.geometry(s.id, 'ansi', 'it', 'pc')), true);
});
