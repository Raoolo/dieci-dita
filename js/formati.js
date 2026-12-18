/* Formati fisici della tastiera: la forma (60%, 65%, 75%, TKL, 96%, 100%; ANSI o ISO), separata dalla disposizione dei
 * caratteri (IT / US Intl, in js/layouts.js). Logica pura, richiedibile da Node. Espone window.DD.Formati.
 *
 *  - geometry(size, std, layoutId, platform) → { size, std, width, height, yMain, keys, has(code), at(code) }
 *    Ogni tasto: { code (KeyboardEvent.code), x, y, w, h (unità di 19 mm), f (dito come js/layouts.js), key, label, block, shape }.
 *    key = l'oggetto tasto di LAYOUTS quando il codice è nelle file del layout (stessa identità che usano Suona e le mani
 *    3D), altrimenti un tasto solo disegnato { mod: true, label }. Il blocco delle lettere sta sempre da x = 0 a 15 e la
 *    fila dei numeri a y = yMain: le posizioni di riposo delle mani non cambiano col formato.
 *  - fnFor(geo, code) / fnText(geo, code): tasto assente sul formato → di solito Fn + un altro tasto (dipende dal modello).
 *  - layoutFromKey(code, key): il tasto a destra della L dice la disposizione (ò → 'it', ; → 'us').
 *  - Scelta ricordata in localStorage `dieciDita.tastiera.v1` ({ v: 1, size, std }), comune a Suona e Scorciatoie;
 *    save(..., { prova: true }) non scrive mai.
 * 75% = forma della NuPhy Air75 V3 ANSI (83 tasti e una manopola): fila Esc F1-F12, Stamp, Canc e la manopola del volume,
 * colonna destra Pag ↑ / Pag ↓ / Home / Fine, Maiusc destro 1,75 con ↑, in basso Alt Fn Ctrl da 1 unità e ← ↓ →. Fonte:
 * guida rapida ufficiale NuPhy (Air75_V3_Quick_Guide_FAQ.pdf, pagina «Backlight Settings»); la fila in alto a destra di F12
 * (Stamp, Canc, manopola) l'ha confermata Raul sulla sua tastiera il 2026-12-18. Niente Ins: lo diamo come Fn + Canc,
 * come la seconda scritta sul Canc delle NuPhy (da confermare sulla tastiera vera).
 * geo.knob = { x, y, w, h, label } se il formato ha una manopola (solo 75%), altrimenti null: non è un tasto, nessun dito
 * la usa e non suona; i disegni la mostrano accanto ai tasti.
 */
(function (root) {
  'use strict';
  const KB = () => (root.DD && root.DD.LAYOUTS ? root.DD : (typeof require === 'function' ? require('./layouts.js') : null));

  const SIZES = [
    { id: '60', name: '60%', desc: 'Solo lettere e numeri: niente tasti F, niente frecce. Si fanno con Fn.' },
    { id: '65', name: '65%', desc: 'Lettere, frecce e una colonna a destra. Niente fila dei tasti F.' },
    { id: '75', name: '75%', desc: 'Tasti F, frecce e colonna a destra, tutto vicino (come la NuPhy Air75 V3).' },
    { id: 'tkl', name: 'TKL (80%)', desc: 'Senza tastierino numerico: tasti F staccati, frecce e tasti di spostamento a parte.' },
    { id: '96', name: '96%', desc: 'Con tastierino numerico, tutto vicino.' },
    { id: '100', name: '100%', desc: 'Completa: tasti di spostamento e tastierino numerico staccati.' },
  ];
  const STDS = [
    { id: 'ansi', name: 'ANSI', desc: 'Invio lungo su una riga, Maiusc sinistro lungo.' },
    { id: 'iso', name: 'ISO', desc: 'Invio a L su due righe, tasto < > tra Maiusc e Z.' },
  ];
  const DEFAULT = { size: '75', std: 'ansi' };
  const STORE_KEY = 'dieciDita.tastiera.v1';

  // ---------- nomi dei tasti che non scrivono ----------
  const LABEL = {
    Escape: 'Esc', PrintScreen: 'Stamp', ScrollLock: 'Bloc Scorr', Pause: 'Pausa', Insert: 'Ins', Delete: 'Canc',
    Home: 'Home', End: 'Fine', PageUp: 'Pag ↑', PageDown: 'Pag ↓',
    ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
    NumLock: 'Bloc Num', NumpadDivide: '/', NumpadMultiply: '*', NumpadSubtract: '-', NumpadAdd: '+', NumpadEnter: 'Invio',
    NumpadDecimal: '.', Fn: 'Fn', ContextMenu: '☰', MetaLeft: 'Win', MetaRight: 'Win',
    ControlLeft: 'Ctrl', ControlRight: 'Ctrl', AltLeft: 'Alt', AltRight: 'AltGr', Space: '',
  };
  for (let i = 0; i <= 9; i++) LABEL['Numpad' + i] = String(i);
  for (let i = 1; i <= 12; i++) LABEL['F' + i] = 'F' + i;
  const MAC_LABEL = { ControlLeft: 'control', ControlRight: 'control', AltLeft: 'option', AltRight: 'option', MetaLeft: 'cmd', MetaRight: 'cmd', Fn: 'fn' };
  const FN_FINGERS = ['lp', 'lp', 'lr', 'lm', 'li', 'li', 'ri', 'ri', 'rm', 'rr', 'rp', 'rp', 'rp'];   // Esc, F1…F12
  const NUM_FINGERS = { NumLock: 'ri', NumpadDivide: 'rm', NumpadMultiply: 'rr', NumpadSubtract: 'rp', NumpadAdd: 'rp', NumpadEnter: 'rp',
    Numpad7: 'ri', Numpad4: 'ri', Numpad1: 'ri', Numpad8: 'rm', Numpad5: 'rm', Numpad2: 'rm', Numpad9: 'rr', Numpad6: 'rr', Numpad3: 'rr',
    Numpad0: 'th', NumpadDecimal: 'rr' };

  // ---------- blocco delle lettere ----------
  const LET = (s) => s.split(' ').map((c) => ['Key' + c, 1]);
  const DIG = ['Backquote', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0', 'Minus', 'Equal'];
  function mainRows(std, shiftR) {
    const r1 = [...DIG.map((c) => [c, 1]), ['Backspace', 2]];
    if (std === 'iso') {
      return [r1,
        [['Tab', 1.5], ...LET('Q W E R T Y U I O P'), ['BracketLeft', 1], ['BracketRight', 1], ['Enter', 1.5, { h: 2, shape: 'iso-enter' }]],
        [['CapsLock', 1.75], ...LET('A S D F G H J K L'), ['Semicolon', 1], ['Quote', 1], ['Backslash', 1]],
        [['ShiftLeft', 1.25], ['IntlBackslash', 1], ...LET('Z X C V B N M'), ['Comma', 1], ['Period', 1], ['Slash', 1], ['ShiftRight', shiftR]]];
    }
    return [r1,
      [['Tab', 1.5], ...LET('Q W E R T Y U I O P'), ['BracketLeft', 1], ['BracketRight', 1], ['Backslash', 1.5]],
      [['CapsLock', 1.75], ...LET('A S D F G H J K L'), ['Semicolon', 1], ['Quote', 1], ['Enter', 2.25]],
      [['ShiftLeft', 2.25], ...LET('Z X C V B N M'), ['Comma', 1], ['Period', 1], ['Slash', 1], ['ShiftRight', shiftR]]];
  }
  /** Fila in basso: [codice, larghezza, dito]. Compatta (65/75/96) = Alt Fn Ctrl da 1 unità e le frecce a destra. */
  function bottomRow(size, platform) {
    const compact = size === '65' || size === '75' || size === '96';
    if (platform === 'mac') {
      if (size === '60') return [['ControlLeft', 1.25, 'lp'], ['AltLeft', 1.25, 'lr'], ['MetaLeft', 1.5, 'th'], ['Space', 6, 'th'],
        ['MetaRight', 1.5, 'th'], ['AltRight', 1.25, 'rr'], ['Fn', 1.25, 'th'], ['ControlRight', 1, 'rp']];
      if (compact) return [['ControlLeft', 1.25, 'lp'], ['AltLeft', 1.25, 'lr'], ['MetaLeft', 1.25, 'th'], ['Space', 6.25, 'th'],
        ['MetaRight', 1, 'th'], ['Fn', 1, 'th'], ['ControlRight', 1, 'rp']];
      return [['Fn', 1.1, 'lp'], ['ControlLeft', 1.25, 'lp'], ['AltLeft', 1.25, 'lr'], ['MetaLeft', 1.5, 'th'], ['Space', 6, 'th'],
        ['MetaRight', 1.5, 'th'], ['AltRight', 1.25, 'rr'], ['ControlRight', 1.15, 'rp']];
    }
    const left = [['ControlLeft', 1.25, 'lp'], ['MetaLeft', 1.25, 'th'], ['AltLeft', 1.25, 'th'], ['Space', 6.25, 'th']];
    if (size === '60') return [...left, ['AltRight', 1.25, 'th'], ['Fn', 1.25, 'th'], ['ContextMenu', 1.25, 'rp'], ['ControlRight', 1.25, 'rp']];
    if (compact) return [...left, ['AltRight', 1, 'th'], ['Fn', 1, 'th'], ['ControlRight', 1, 'rp']];
    return [...left, ['AltRight', 1.25, 'th'], ['MetaRight', 1.25, 'th'], ['ContextMenu', 1.25, 'rp'], ['ControlRight', 1.25, 'rp']];
  }

  /** Tasti fuori dal blocco delle lettere: [codice, x, y (relativa alla fila dei numeri; -1 = fila F), dito, w, h]. */
  function extraKeys(size) {
    const out = [];
    const fRow = (xs, y) => ['Escape', 'F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10', 'F11', 'F12']
      .forEach((c, i) => out.push([c, xs[i], y, FN_FINGERS[i]]));
    const arrowsCompact = () => {
      out.push(['ArrowUp', 14, 3, 'rm'], ['ArrowLeft', 13, 4, 'ri'], ['ArrowDown', 14, 4, 'rm'], ['ArrowRight', 15, 4, 'rr']);
    };
    const navBlock = (x) => {
      out.push(['PrintScreen', x, -1.25, 'rp'], ['ScrollLock', x + 1, -1.25, 'rp'], ['Pause', x + 2, -1.25, 'rp']);
      out.push(['Insert', x, 0, 'ri'], ['Home', x + 1, 0, 'rm'], ['PageUp', x + 2, 0, 'rr']);
      out.push(['Delete', x, 1, 'ri'], ['End', x + 1, 1, 'rm'], ['PageDown', x + 2, 1, 'rr']);
      out.push(['ArrowUp', x + 1, 3, 'rm'], ['ArrowLeft', x, 4, 'ri'], ['ArrowDown', x + 1, 4, 'rm'], ['ArrowRight', x + 2, 4, 'rr']);
    };
    const numpad = (x, compact) => {
      const n = (c, dx, y, w = 1, h = 1) => out.push([c, x + dx, y, NUM_FINGERS[c], w, h]);
      n('NumLock', 0, 0); n('NumpadDivide', 1, 0); n('NumpadMultiply', 2, 0); n('NumpadSubtract', 3, 0);
      n('Numpad7', 0, 1); n('Numpad8', 1, 1); n('Numpad9', 2, 1); n('NumpadAdd', 3, 1, 1, 2);
      n('Numpad4', 0, 2); n('Numpad5', 1, 2); n('Numpad6', 2, 2);
      n('Numpad1', 0, 3); n('Numpad2', 1, 3); n('Numpad3', 2, 3); n('NumpadEnter', 3, 3, 1, 2);
      if (compact) { n('Numpad0', 1, 4); n('NumpadDecimal', 2, 4); } else { n('Numpad0', 0, 4, 2); n('NumpadDecimal', 2, 4); }
    };
    const TIGHT = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
    const SPREAD = [0, 2, 3, 4, 5, 6.5, 7.5, 8.5, 9.5, 11, 12, 13, 14];
    if (size === '65') {
      out.push(['Delete', 15, 0, 'rp'], ['PageUp', 15, 1, 'rp'], ['PageDown', 15, 2, 'rp'], ['End', 15, 3, 'rp']);
      arrowsCompact();
    } else if (size === '75') {
      fRow(TIGHT, -1);
      out.push(['PrintScreen', 13, -1, 'rp'], ['Delete', 14, -1, 'rp']);   // a x = 15 la manopola (KNOBS)
      out.push(['PageUp', 15, 0, 'rp'], ['PageDown', 15, 1, 'rp'], ['Home', 15, 2, 'rp'], ['End', 15, 3, 'rp']);
      arrowsCompact();
    } else if (size === '96') {
      fRow(TIGHT, -1);
      out.push(['PrintScreen', 13, -1, 'rp'], ['Delete', 14, -1, 'rp'], ['Home', 15, -1, 'rp'], ['End', 16, -1, 'rp'],
        ['PageUp', 17, -1, 'rp'], ['PageDown', 18, -1, 'rp']);
      arrowsCompact();
      numpad(15, true);
    } else if (size === 'tkl' || size === '100') {
      fRow(SPREAD, -1.25);
      navBlock(15.25);
      if (size === '100') numpad(18.5, false);
    }
    return out;
  }
  const DIMS = {
    60: { width: 15, yMain: 0 }, 65: { width: 16, yMain: 0 }, 75: { width: 16, yMain: 1 },
    tkl: { width: 18.25, yMain: 1.25 }, 96: { width: 19, yMain: 1 }, 100: { width: 22.5, yMain: 1.25 },
  };

  /** Manopole (non tasti): [x, y relativa alla fila dei numeri]. */
  const KNOBS = { 75: [15, -1] };
  const KNOB_LABEL = 'Manopola del volume';

  const cache = new Map();
  /** Tasti del formato con i caratteri del layout. Stessi argomenti → stesso oggetto (identità dei tasti stabile). */
  function geometry(size, std, layoutId = 'it', platform = 'pc') {
    size = DIMS[size] ? String(size) : DEFAULT.size;
    std = std === 'iso' ? 'iso' : 'ansi';
    platform = platform === 'mac' ? 'mac' : 'pc';
    const lib = KB();
    const layout = lib.LAYOUTS[layoutId] || lib.LAYOUTS.it;
    const ck = [size, std, layout.id, platform].join('/');
    if (cache.has(ck)) return cache.get(ck);
    // codice fisico → tasto del layout (lettere, segni e modificatori delle file di LAYOUTS)
    const byCode = new Map();
    const rowsC = lib.ROW_CODES[layout.id] || lib.ROW_CODES.it;
    layout.rows.forEach((row, r) => row.forEach((k, c) => { const code = rowsC[r] && rowsC[r][c]; if (code) byCode.set(code, k); }));
    const { width, yMain } = DIMS[size];
    const compact = size === '65' || size === '75' || size === '96';
    const keys = [];
    const deco = (code, f, label) => ({ k: null, s: null, f, w: 1, mod: true, label, code, deco: true });
    const push = (code, x, y, w, h, f, block, extra = {}) => {
      let key = byCode.get(code);
      let label = platform === 'mac' && MAC_LABEL[code] ? MAC_LABEL[code] : LABEL[code];
      if (!key) {
        // US Intl su ISO: il tasto in più tra Maiusc e Z scrive \ come quello sopra l'Invio
        if (code === 'IntlBackslash') label = '\\';
        key = deco(code, f, label);
      } else if (key.mod) {
        if (label === undefined) label = key.label;
      } else if (code === 'Space') label = '';
      if (f === null || f === undefined) f = key.f;
      keys.push({ code, x, y, w, h, f, key, label, block, ...extra });
    };
    mainRows(std, compact ? 1.75 : 2.75).forEach((row, r) => {
      let x = 0;
      for (const [code, w, ex] of row) {
        const key = byCode.get(code);
        // ISO: la parte bassa dell'Invio occupa la fine della fila di casa
        push(code, x, yMain + r, w, (ex && ex.h) || 1, key ? key.f : (code === 'IntlBackslash' ? 'lp' : 'rp'), 'main', ex && ex.shape ? { shape: ex.shape } : {});
        x += w;
      }
    });
    let x = 0;
    for (const [code, w, f] of bottomRow(size, platform)) { push(code, x, yMain + 4, w, 1, f, 'main'); x += w; }
    for (const [code, ex, ey, f, w = 1, h = 1] of extraKeys(size)) {
      // block: 'fn' = fila in alto (tasti F e quelli accanto), 'arrows', 'num' (tastierino), 'nav' (spostamento)
      const block = ey < 0 ? 'fn'
        : /^Arrow/.test(code) ? 'arrows' : /^Num/.test(code) ? 'num' : 'nav';
      push(code, ex, yMain + ey, w, h, f, block);
    }
    const minY = Math.min(...keys.map((k) => k.y));
    if (minY < 0) throw new Error('formato ' + size + ': fila sopra il bordo');
    const height = Math.max(...keys.map((k) => k.y + k.h));
    const at = new Map(keys.map((k) => [k.code, k]));
    const kn = KNOBS[size];
    const knob = kn ? { x: kn[0], y: yMain + kn[1], w: 1, h: 1, label: KNOB_LABEL } : null;
    const geo = {
      size, std, layoutId: layout.id, platform, width, height, yMain, keys, knob,
      has: (code) => at.has(code),
      at: (code) => at.get(code) || null,
      /** Elemento del tasto del layout (oggetto di LAYOUTS), se è sulla tastiera. */
      ofKey: (key) => keys.find((k) => k.key === key) || null,
    };
    cache.set(ck, geo);
    return geo;
  }

  // ---------- tasti assenti: Fn ----------
  const FN_DIGITS = { Escape: 'Backquote', F1: 'Digit1', F2: 'Digit2', F3: 'Digit3', F4: 'Digit4', F5: 'Digit5', F6: 'Digit6',
    F7: 'Digit7', F8: 'Digit8', F9: 'Digit9', F10: 'Digit0', F11: 'Minus', F12: 'Equal' };
  const FN_ARROWS = { Home: 'ArrowLeft', End: 'ArrowRight', PageUp: 'ArrowUp', PageDown: 'ArrowDown' };
  const FN_LETTERS = { ArrowUp: 'KeyI', ArrowLeft: 'KeyJ', ArrowDown: 'KeyK', ArrowRight: 'KeyL', Home: 'KeyU', End: 'KeyO', PageUp: 'KeyY', PageDown: 'KeyH' };
  /** Il tasto `code` manca su questo formato: di solito si ottiene con Fn + { via }. null se c'è (o se non si sa). */
  function fnFor(geo, code) {
    if (!geo || geo.has(code) || !geo.has('Fn')) return null;
    let via = FN_DIGITS[code] || null;
    if (!via && geo.has('ArrowLeft') && FN_ARROWS[code]) via = FN_ARROWS[code];
    if (!via && FN_LETTERS[code]) via = FN_LETTERS[code];
    // Canc = Fn + Backspace su molte compatte. Ins: Fn + Canc solo sulla 75% (NuPhy Air75 V3, scritta secondaria sul
    // Canc, da confermare); sugli altri formati non c'è una variante comune: meglio non inventarla
    if (!via && code === 'Delete') via = 'Backspace';
    if (!via && code === 'Insert' && geo.size === '75') via = 'Delete';
    return via && geo.has(via) ? { via } : null;
  }
  /** Nome del tasto per la riga di spiegazione: «Home», «F4», «←», «J». */
  function keyName(geo, code) {
    if (LABEL[code] !== undefined && LABEL[code] !== '') return LABEL[code];
    const e = geo && geo.at(code);
    if (e && e.key && !e.key.mod && e.key.k) return /^[a-zàèéìòù]$/.test(e.key.k) ? e.key.k.toUpperCase() : e.key.k;
    if (e && e.label) return e.label === '⌫' ? 'Backspace' : e.label;
    return code.replace(/^Key|^Digit/, '');
  }
  function formatName(f) {
    const s = SIZES.find((x) => x.id === (f && f.size)) || SIZES.find((x) => x.id === DEFAULT.size);
    return `${s.name} ${f && f.std === 'iso' ? 'ISO' : 'ANSI'}`;
  }
  /** Riga di spiegazione per un tasto assente: «Sulla tastiera 60% non c'è Home: di solito si fa con Fn + U. …». */
  function fnText(geo, code) {
    const r = fnFor(geo, code);
    if (!r) return '';
    const size = (SIZES.find((x) => x.id === geo.size) || SIZES[0]).name;
    const what = /^F\d/.test(code) ? `il tasto ${keyName(geo, code)}` : code === 'Escape' ? 'un tasto Esc a parte' : `il tasto ${keyName(geo, code)}`;
    const extra = code === 'Escape' ? ' Su molte tastiere Esc è il tasto in alto a sinistra e il segno ` si fa con Fn.' : '';
    return `Sulla tastiera ${size} non c'è ${what}: di solito si fa con Fn + ${keyName(geo, r.via)}. Dipende dalla tastiera: guarda i simboli stampati sui tasti.${extra}`;
  }

  // ---------- disposizione dei caratteri dal tasto a destra della L ----------
  /** 'it' se il tasto Semicolon scrive ò (o ç con Maiusc), 'us' se scrive ; o :, altrimenti null. */
  function layoutFromKey(code, key) {
    if (code !== 'Semicolon' || typeof key !== 'string' || key.length !== 1) return null;
    if (key === 'ò' || key === 'ç' || key === 'Ò') return 'it';
    if (key === ';' || key === ':') return 'us';
    return null;
  }

  // ---------- scelta ricordata ----------
  function clean(d) {
    const size = d && SIZES.some((s) => s.id === d.size) ? d.size : DEFAULT.size;
    const std = d && (d.std === 'iso' || d.std === 'ansi') ? d.std : DEFAULT.std;
    return { v: 1, size, std };
  }
  function load(storage) {
    try { const raw = storage && storage.getItem(STORE_KEY); return clean(raw ? JSON.parse(raw) : null); } catch (e) { return clean(null); }
  }
  function save(storage, d, { prova = false } = {}) {
    if (prova || !storage) return;
    try { storage.setItem(STORE_KEY, JSON.stringify(clean(d))); } catch (e) { /* pieno o chiuso */ }
  }

  const api = { SIZES, STDS, DEFAULT, STORE_KEY, LABEL, geometry, fnFor, fnText, keyName, formatName, layoutFromKey, clean, load, save };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.DD = root.DD || {};
  root.DD.Formati = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
