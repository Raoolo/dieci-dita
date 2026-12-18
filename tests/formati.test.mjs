/* Formati fisici della tastiera (js/formati.js): forma separata dalla disposizione dei caratteri (IT / US). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const KB = require('../js/layouts.js');
const F = require('../js/formati.js');

const SIZES = ['60', '65', '75', 'tkl', '96', '100'];
const all = [];
for (const size of SIZES) for (const std of ['ansi', 'iso']) for (const lay of ['it', 'us']) for (const pl of ['pc', 'mac']) all.push([size, std, lay, pl]);
const at = (g, code) => g.keys.find((k) => k.code === code);

test('elenco dei formati e predefinito 75% ANSI', () => {
  assert.deepEqual(F.SIZES.map((s) => s.id), SIZES);
  assert.deepEqual(F.DEFAULT, { size: '75', std: 'ansi' });
  assert.equal(F.STORE_KEY, 'dieciDita.tastiera.v1');
  for (const s of F.SIZES) assert.ok(s.name && s.desc, s.id);
});

test('numero di tasti per formato (ANSI su PC; ISO ne ha uno in più)', () => {
  const want = { 60: 61, 65: 68, 75: 83, tkl: 87, 96: 100, 100: 104 };
  for (const size of SIZES) {
    assert.equal(F.geometry(size, 'ansi', 'us', 'pc').keys.length, want[size], `${size} ANSI`);
    assert.equal(F.geometry(size, 'iso', 'it', 'pc').keys.length, want[size] + 1, `${size} ISO`);
  }
});

test('nessun tasto si sovrappone e tutti stanno nel formato', () => {
  for (const [size, std, lay, pl] of all) {
    const g = F.geometry(size, std, lay, pl);
    const name = `${size}/${std}/${lay}/${pl}`;
    const codes = new Set();
    for (const k of g.keys) {
      assert.ok(k.code && !codes.has(k.code), `${name}: codice doppio o vuoto ${k.code}`);
      codes.add(k.code);
      assert.ok(k.x >= 0 && k.y >= 0 && k.x + k.w <= g.width + 1e-9 && k.y + k.h <= g.height + 1e-9, `${name}: ${k.code} fuori`);
      assert.ok(k.f, `${name}: ${k.code} senza dito`);
    }
    // l'Invio ISO è a L: due rettangoli (sopra largo 1,5, sotto 1,25 allineato a destra)
    const rects = (k) => (k.shape === 'iso-enter'
      ? [{ x: k.x, y: k.y, w: k.w, h: 1 }, { x: k.x + k.w - 1.25, y: k.y + 1, w: 1.25, h: 1 }] : [k]);
    const ov = (a, b) => a.x < b.x + b.w - 1e-9 && b.x < a.x + a.w - 1e-9 && a.y < b.y + b.h - 1e-9 && b.y < a.y + a.h - 1e-9;
    for (let i = 0; i < g.keys.length; i++) for (let j = i + 1; j < g.keys.length; j++) {
      const a = g.keys[i], b = g.keys[j];
      const over = rects(a).some((ra) => rects(b).some((rb) => ov(ra, rb)));
      assert.ok(!over, `${name}: ${a.code} si sovrappone a ${b.code}`);
    }
  }
});

test('il blocco delle lettere è nello stesso posto in tutti i formati (le mani non cambiano casa)', () => {
  for (const [size, std, lay, pl] of all) {
    const g = F.geometry(size, std, lay, pl);
    const a = at(g, 'KeyA'), j = at(g, 'KeyJ'), sp = at(g, 'Space');
    assert.equal(a.x, 1.75); assert.equal(j.x, 7.75);
    assert.equal(a.y, g.yMain + 2); assert.equal(sp.y, g.yMain + 4);
    // ogni fila del blocco principale finisce a 15 unità
    for (let r = 0; r < 4; r++) {
      const y = g.yMain + r;
      const row = g.keys.filter((k) => k.block === 'main' && k.y <= y && y < k.y + k.h);
      const end = Math.max(...row.map((k) => k.x + k.w));
      // nei formati compatti il Maiusc destro è corto (1,75) e lascia posto alla freccia ↑
      assert.equal(end, r === 3 && ['65', '75', '96'].includes(size) ? 14 : 15, `${size}/${std} fila ${r}`);
    }
  }
});

test('ogni carattere del layout ha il suo tasto, con il dito del layout', () => {
  for (const [size, std, lay] of all) {
    const g = F.geometry(size, std, lay, 'pc');
    const layout = KB.LAYOUTS[lay];
    for (const row of layout.rows) for (const key of row) {
      if (key.mod) continue;
      const e = g.keys.find((k) => k.key === key);
      if (lay === 'it' && std === 'ansi' && key.k === '<') { assert.equal(e, undefined, 'su ANSI il tasto < > non c\'è'); continue; }
      assert.ok(e, `${size}/${std}/${lay}: manca ${key.k}`);
      assert.equal(e.f, key.f);
    }
  }
});

test('ANSI e ISO: Invio, Maiusc sinistro, tasto < >', () => {
  const ansi = F.geometry('75', 'ansi', 'it', 'pc'), iso = F.geometry('75', 'iso', 'it', 'pc');
  assert.equal(at(ansi, 'Enter').w, 2.25); assert.equal(at(ansi, 'Enter').h, 1); assert.equal(at(ansi, 'Enter').y, ansi.yMain + 2);
  assert.equal(at(ansi, 'ShiftLeft').w, 2.25);
  assert.equal(at(ansi, 'IntlBackslash'), undefined);
  assert.equal(at(ansi, 'Backslash').key.k, 'ù', 'IT su ANSI: ù sopra l\'Invio');
  assert.equal(at(ansi, 'Backslash').y, ansi.yMain + 1);
  const e = at(iso, 'Enter');
  assert.equal(e.h, 2); assert.equal(e.shape, 'iso-enter'); assert.equal(e.y, iso.yMain + 1); assert.equal(e.x, 13.5);
  assert.equal(at(iso, 'ShiftLeft').w, 1.25);
  assert.equal(at(iso, 'IntlBackslash').x, 1.25); assert.equal(at(iso, 'IntlBackslash').key.k, '<');
  assert.equal(at(iso, 'Backslash').y, iso.yMain + 2);
  const usIso = F.geometry('75', 'iso', 'us', 'pc');
  assert.equal(at(usIso, 'Backslash').key.k, '\\');
  assert.ok(at(usIso, 'IntlBackslash').key.mod, 'US su ISO: il tasto in più è solo disegnato');
});

test('75%: la forma della NuPhy Air75 V3 (fila F, colonna a destra, frecce in basso)', () => {
  const g = F.geometry('75', 'ansi', 'us', 'pc');
  assert.equal(g.width, 16); assert.equal(g.height, 6); assert.equal(g.yMain, 1);
  const row0 = g.keys.filter((k) => k.y === 0).sort((a, b) => a.x - b.x).map((k) => k.code);
  assert.deepEqual(row0, ['Escape', 'F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10', 'F11', 'F12', 'PrintScreen', 'Delete']);
  assert.equal(g.has('Insert'), false, 'niente Ins: si fa con Fn + Canc');
  assert.deepEqual(g.knob, { x: 15, y: 0, w: 1, h: 1, label: 'Manopola del volume' });
  assert.ok(!g.keys.some((k) => k.x === 15 && k.y === 0), 'la manopola non si sovrappone a un tasto');
  const col = ['PageUp', 'PageDown', 'Home', 'End'];
  col.forEach((c, i) => { assert.equal(at(g, c).x, 15, c); assert.equal(at(g, c).y, 1 + i, c); });
  assert.equal(at(g, 'ShiftRight').w, 1.75);
  assert.deepEqual([at(g, 'ArrowUp').x, at(g, 'ArrowUp').y], [14, 4]);
  assert.deepEqual(['ArrowLeft', 'ArrowDown', 'ArrowRight'].map((c) => [at(g, c).x, at(g, c).y]), [[13, 5], [14, 5], [15, 5]]);
  assert.deepEqual(['AltRight', 'Fn', 'ControlRight'].map((c) => [at(g, c).x, at(g, c).w]), [[10, 1], [11, 1], [12, 1]]);
  assert.equal(at(g, 'Space').w, 6.25);
});

test('blocchi presenti per formato', () => {
  const has = (size, code) => F.geometry(size, 'ansi', 'us', 'pc').has(code);
  for (const s of SIZES) {
    assert.equal(has(s, 'F4'), !['60', '65'].includes(s), `${s} F4`);
    assert.equal(has(s, 'ArrowLeft'), s !== '60', `${s} frecce`);
    assert.equal(has(s, 'Home'), !['60', '65'].includes(s), `${s} Home`);
    assert.equal(has(s, 'End'), s !== '60', `${s} End`);
    assert.equal(has(s, 'Numpad5'), ['96', '100'].includes(s), `${s} tastierino`);
  }
  const tkl = F.geometry('tkl', 'ansi', 'us', 'pc');
  assert.equal(tkl.width, 18.25);
  assert.ok(at(tkl, 'Insert').x >= 15.25 && at(tkl, 'ArrowLeft').x >= 15.25, 'TKL: navigazione staccata');
  const full = F.geometry('100', 'iso', 'it', 'pc');
  assert.equal(full.width, 22.5);
  assert.equal(at(full, 'NumpadAdd').h, 2); assert.equal(at(full, 'NumpadEnter').h, 2); assert.equal(at(full, 'Numpad0').w, 2);
  assert.ok(at(full, 'NumLock').x >= 18.5, '100%: tastierino staccato');
  assert.equal(F.geometry('96', 'ansi', 'us', 'pc').width, 19);
});

test('dita: frecce e navigazione alla mano destra, Fn col pollice', () => {
  for (const s of SIZES) {
    const g = F.geometry(s, 'ansi', 'it', 'pc');
    for (const k of g.keys) if (/^(Arrow|Page|Home|End|Numpad|Insert|Delete)/.test(k.code)) assert.ok(/^r|^th/.test(k.f), `${s} ${k.code}`);
    if (g.has('Fn')) assert.equal(at(g, 'Fn').f, 'th');
  }
  assert.equal(at(F.geometry('75', 'ansi', 'it', 'pc'), 'F4').f, 'li');
});

test('Mac: etichette del sistema nella fila in basso', () => {
  const g = F.geometry('75', 'ansi', 'us', 'mac');
  assert.deepEqual(g.keys.filter((k) => k.y === 5).sort((a, b) => a.x - b.x).map((k) => k.label || ''),
    ['control', 'option', 'cmd', '', 'cmd', 'fn', 'control', '←', '↓', '→']);
  assert.equal(F.geometry('tkl', 'ansi', 'us', 'mac').has('Fn'), true);
});

test('tasti assenti: combinazione con Fn', () => {
  const g60 = F.geometry('60', 'ansi', 'it', 'pc'), g65 = F.geometry('65', 'ansi', 'it', 'pc'), g75 = F.geometry('75', 'ansi', 'it', 'pc');
  assert.deepEqual(F.fnFor(g60, 'F4'), { via: 'Digit4' });
  assert.deepEqual(F.fnFor(g60, 'F12'), { via: 'Equal' });
  assert.deepEqual(F.fnFor(g60, 'ArrowLeft'), { via: 'KeyJ' });
  assert.deepEqual(F.fnFor(g60, 'Home'), { via: 'KeyU' });
  assert.deepEqual(F.fnFor(g60, 'Escape'), { via: 'Backquote' });
  assert.deepEqual(F.fnFor(g65, 'Home'), { via: 'ArrowLeft' });
  assert.equal(F.fnFor(g65, 'End'), null);
  assert.equal(F.fnFor(g75, 'Home'), null);
  assert.equal(F.fnFor(g75, 'F5'), null);
  assert.deepEqual(F.fnFor(g75, 'Insert'), { via: 'Delete' });
  assert.match(F.fnText(g75, 'Insert'), /non c'è il tasto Ins: di solito si fa con Fn \+ Canc/);
  assert.equal(F.fnFor(g65, 'Insert'), null, 'Ins + Fn + Canc solo dove lo sappiamo (75%)');
  for (const s of SIZES) if (s !== '75') assert.equal(F.geometry(s, 'ansi', 'it', 'pc').knob, null, `${s}: niente manopola`);
  for (const g of [g60, g65]) for (const c of ['F1', 'F5', 'Home', 'End', 'ArrowUp', 'Escape']) {
    const r = F.fnFor(g, c);
    if (r) assert.ok(g.has(r.via) && g.has('Fn'), `${g.size} ${c} → ${r.via}`);
  }
  assert.match(F.fnText(g60, 'Home', 'pc'), /Home/);
  assert.match(F.fnText(g60, 'Home', 'pc'), /Fn \+ U/);
  assert.match(F.fnText(g60, 'Home', 'pc'), /dipende/i);
});

test('scelta ricordata: pulizia, lettura, mai scritta in prova', () => {
  assert.deepEqual(F.clean(null), { v: 1, size: '75', std: 'ansi' });
  assert.deepEqual(F.clean({ size: '100', std: 'iso' }), { v: 1, size: '100', std: 'iso' });
  assert.deepEqual(F.clean({ size: 'x', std: 'jis' }), { v: 1, size: '75', std: 'ansi' });
  const mem = {};
  const st = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); } };
  assert.deepEqual(F.load(st), { v: 1, size: '75', std: 'ansi' });
  F.save(st, { size: '60', std: 'iso' }, { prova: true });
  assert.equal(mem[F.STORE_KEY], undefined, 'in prova niente scrittura');
  F.save(st, { size: '60', std: 'iso' });
  assert.deepEqual(F.load(st), { v: 1, size: '60', std: 'iso' });
  mem[F.STORE_KEY] = '{rotto';
  assert.deepEqual(F.load(st), { v: 1, size: '75', std: 'ansi' });
  assert.equal(F.formatName({ size: 'tkl', std: 'iso' }), 'TKL (80%) ISO');
});

test('disposizione dal tasto a destra della L', () => {
  assert.equal(F.layoutFromKey('Semicolon', 'ò'), 'it');
  assert.equal(F.layoutFromKey('Semicolon', 'ç'), 'it');
  assert.equal(F.layoutFromKey('Semicolon', ';'), 'us');
  assert.equal(F.layoutFromKey('Semicolon', ':'), 'us');
  assert.equal(F.layoutFromKey('KeyL', 'l'), null);
  assert.equal(F.layoutFromKey('Semicolon', 'Dead'), null);
});

test('Fn: ogni tasto sostituito ha un tasto suo, Ins senza variante nota', () => {
  const g60 = F.geometry('60', 'ansi', 'it', 'pc');
  assert.equal(F.fnFor(g60, 'Insert'), null, 'Ins su 60%: variante non nota');
  assert.deepEqual(F.fnFor(g60, 'Delete'), { via: 'Backspace' });
  const ALL = ['Escape', ...Array.from({ length: 12 }, (_, i) => 'F' + (i + 1)), 'Insert', 'Delete', 'Home', 'End', 'PageUp', 'PageDown',
    'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PrintScreen'];
  for (const s of F.SIZES) for (const std of ['ansi', 'iso']) for (const p of ['pc', 'mac']) {
    const g = F.geometry(s.id, std, 'it', p);
    const seen = new Map();
    for (const c of ALL) {
      const r = F.fnFor(g, c);
      if (!r) continue;
      assert.ok(!seen.has(r.via), `${s.id} ${std} ${p}: Fn + ${r.via} sia per ${seen.get(r.via)} sia per ${c}`);
      seen.set(r.via, c);
    }
  }
});
