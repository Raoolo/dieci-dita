/* Layout fisici della tastiera: disposizione dei tasti e dito da usare.
 * Dita: lp/lr/lm/li = sinistra mignolo/anulare/medio/indice,
 *       rp/rr/rm/ri = destra mignolo/anulare/medio/indice, th = pollice.
 * Ogni tasto: { k: carattere base, s: carattere con Shift, f: dito, w: larghezza relativa, label }.
 */
(function (root) {
  'use strict';

  const FINGER_NAMES = {
    lp: 'mignolo sinistro', lr: 'anulare sinistro', lm: 'medio sinistro', li: 'indice sinistro',
    ri: 'indice destro', rm: 'medio destro', rr: 'anulare destro', rp: 'mignolo destro',
    th: 'pollice',
  };

  // Dita per colonna (tasti alfanumerici), uguali per tutti i layout QWERTY.
  const ROW_FINGERS = {
    digits: ['lp', 'lp', 'lr', 'lm', 'li', 'li', 'ri', 'ri', 'rm', 'rr', 'rp', 'rp', 'rp', 'rp'],
    top:    ['lp', 'lr', 'lm', 'li', 'li', 'ri', 'ri', 'rm', 'rr', 'rp', 'rp', 'rp', 'rp'],
    home:   ['lp', 'lr', 'lm', 'li', 'li', 'ri', 'ri', 'rm', 'rr', 'rp', 'rp', 'rp'],
    bottom: ['lp', 'lp', 'lr', 'lm', 'li', 'li', 'ri', 'ri', 'rm', 'rr', 'rp'],
  };

  function row(pairs, fingers) {
    return pairs.map((p, i) => ({ k: p[0], s: p[1], f: fingers[i], w: 1 }));
  }
  const mod = (label, f, w) => ({ k: null, s: null, f, w, label, mod: true });

  const LAYOUTS = {
    it: {
      id: 'it',
      name: 'Italiano (QWERTY IT)',
      homeRow: 'asdfghjklò',
      deadKeys: {},
      rows: [
        [...row([['\\', '|'], ['1', '!'], ['2', '"'], ['3', '£'], ['4', '$'], ['5', '%'], ['6', '&'], ['7', '/'],
          ['8', '('], ['9', ')'], ['0', '='], ["'", '?'], ['ì', '^']], ROW_FINGERS.digits), mod('⌫', 'rp', 2)],
        [mod('⇥', 'lp', 1.5), ...row([['q', 'Q'], ['w', 'W'], ['e', 'E'], ['r', 'R'], ['t', 'T'], ['y', 'Y'], ['u', 'U'],
          ['i', 'I'], ['o', 'O'], ['p', 'P'], ['è', 'é'], ['+', '*']], ROW_FINGERS.top), mod('↵', 'rp', 1.5)],
        [mod('⇪', 'lp', 1.8), ...row([['a', 'A'], ['s', 'S'], ['d', 'D'], ['f', 'F'], ['g', 'G'], ['h', 'H'], ['j', 'J'],
          ['k', 'K'], ['l', 'L'], ['ò', 'ç'], ['à', '°'], ['ù', '§']], ROW_FINGERS.home)],
        [mod('⇧', 'lp', 1.3), ...row([['<', '>'], ['z', 'Z'], ['x', 'X'], ['c', 'C'], ['v', 'V'], ['b', 'B'], ['n', 'N'],
          ['m', 'M'], [',', ';'], ['.', ':'], ['-', '_']], ROW_FINGERS.bottom), mod('⇧', 'rp', 2.5)],
        [mod('Ctrl', 'lp', 1.3), mod('Alt', 'th', 1.3), { k: ' ', s: ' ', f: 'th', w: 7, label: 'spazio' }, mod('AltGr', 'th', 1.3), mod('Ctrl', 'rp', 1.3)],
      ],
    },
    us: {
      id: 'us',
      name: 'English (US International)',
      homeRow: 'asdfghjkl;',
      // Tasti morti: il carattere accentato si ottiene premendo il tasto morto e poi la lettera.
      // Per ottenere il simbolo del tasto morto da solo: tasto morto + spazio.
      deadKeys: {
        'à': ['`', 'a'], 'è': ['`', 'e'], 'ì': ['`', 'i'], 'ò': ['`', 'o'], 'ù': ['`', 'u'],
        'À': ['`', 'A'], 'È': ['`', 'E'], 'Ì': ['`', 'I'], 'Ò': ['`', 'O'], 'Ù': ['`', 'U'],
        'á': ["'", 'a'], 'é': ["'", 'e'], 'í': ["'", 'i'], 'ó': ["'", 'o'], 'ú': ["'", 'u'],
        'É': ["'", 'E'], 'ç': ["'", 'c'], 'Ç': ["'", 'C'],
        '`': ['`', ' '], "'": ["'", ' '], '"': ['"', ' '], '^': ['^', ' '], '~': ['~', ' '],
      },
      rows: [
        [...row([['`', '~'], ['1', '!'], ['2', '@'], ['3', '#'], ['4', '$'], ['5', '%'], ['6', '^'], ['7', '&'],
          ['8', '*'], ['9', '('], ['0', ')'], ['-', '_'], ['=', '+']], ROW_FINGERS.digits), mod('⌫', 'rp', 2)],
        [mod('⇥', 'lp', 1.5), ...row([['q', 'Q'], ['w', 'W'], ['e', 'E'], ['r', 'R'], ['t', 'T'], ['y', 'Y'], ['u', 'U'],
          ['i', 'I'], ['o', 'O'], ['p', 'P'], ['[', '{'], [']', '}'], ['\\', '|']], [...ROW_FINGERS.top, 'rp'])],
        [mod('⇪', 'lp', 1.8), ...row([['a', 'A'], ['s', 'S'], ['d', 'D'], ['f', 'F'], ['g', 'G'], ['h', 'H'], ['j', 'J'],
          ['k', 'K'], ['l', 'L'], [';', ':'], ["'", '"']], ROW_FINGERS.home), mod('↵', 'rp', 2.2)],
        [mod('⇧', 'lp', 2.3), ...row([['z', 'Z'], ['x', 'X'], ['c', 'C'], ['v', 'V'], ['b', 'B'], ['n', 'N'],
          ['m', 'M'], [',', '<'], ['.', '>'], ['/', '?']], ROW_FINGERS.bottom.slice(1)), mod('⇧', 'rp', 2.7)],
        [mod('Ctrl', 'lp', 1.3), mod('Alt', 'th', 1.3), { k: ' ', s: ' ', f: 'th', w: 7, label: 'space' }, mod('AltGr', 'th', 1.3), mod('Ctrl', 'rp', 1.3)],
      ],
    },
  };

  /** Trova il tasto che produce il carattere `ch` (base o shift). */
  function findKey(layout, ch) {
    for (let r = 0; r < layout.rows.length; r++) {
      for (let c = 0; c < layout.rows[r].length; c++) {
        const key = layout.rows[r][c];
        if (key.mod) continue;
        if (key.k === ch) return { row: r, col: c, key, shift: false };
        if (key.s === ch) return { row: r, col: c, key, shift: true };
      }
    }
    return null;
  }

  /**
   * Sequenza di pressioni per ottenere `ch` sul layout.
   * Ritorna array di passi { key, shift, finger, char } (1 passo normale, 2 con tasto morto).
   * null se il carattere non è producibile.
   */
  function keystrokesFor(layout, ch) {
    const dead = layout.deadKeys[ch];
    const seq = dead ? dead : [ch];
    const steps = [];
    for (const c of seq) {
      const found = findKey(layout, c);
      if (!found) return null;
      steps.push({ key: found.key, shift: found.shift, finger: found.key.f, char: c, row: found.row, col: found.col });
    }
    return steps;
  }

  /** Dito dello shift da usare: mano opposta a quella del tasto. */
  function shiftFingerFor(finger) {
    return finger[0] === 'l' ? 'rp' : 'lp';
  }

  /** Tutti i caratteri producibili senza tasti morti (per filtrare i testi). */
  function producibleChars(layout) {
    const set = new Set();
    layout.rows.flat().forEach((key) => {
      if (key.mod) return;
      set.add(key.k);
      set.add(key.s);
    });
    Object.keys(layout.deadKeys).forEach((c) => set.add(c));
    return set;
  }

  // ---------- Aggiunte per le scorciatoie (non cambiano LAYOUTS né le funzioni sopra) ----------
  // Codice fisico (KeyboardEvent.code) di ogni posizione delle file di LAYOUTS, per layout.
  const L = (s) => s.split(' ').map((c) => (c.length === 1 ? 'Key' + c : c));
  const D10 = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0'];
  const ROW_CODES = {
    it: [
      ['Backquote', ...D10, 'Minus', 'Equal', 'Backspace'],
      ['Tab', ...L('Q W E R T Y U I O P'), 'BracketLeft', 'BracketRight', 'Enter'],
      ['CapsLock', ...L('A S D F G H J K L'), 'Semicolon', 'Quote', 'Backslash'],
      ['ShiftLeft', 'IntlBackslash', ...L('Z X C V B N M'), 'Comma', 'Period', 'Slash', 'ShiftRight'],
      ['ControlLeft', 'AltLeft', 'Space', 'AltRight', 'ControlRight'],
    ],
    us: [
      ['Backquote', ...D10, 'Minus', 'Equal', 'Backspace'],
      ['Tab', ...L('Q W E R T Y U I O P'), 'BracketLeft', 'BracketRight', 'Backslash'],
      ['CapsLock', ...L('A S D F G H J K L'), 'Semicolon', 'Quote', 'Enter'],
      ['ShiftLeft', ...L('Z X C V B N M'), 'Comma', 'Period', 'Slash', 'ShiftRight'],
      ['ControlLeft', 'AltLeft', 'Space', 'AltRight', 'ControlRight'],
    ],
  };
  /** Codice fisico del tasto in riga r, colonna c del layout (null se fuori). */
  function codeAt(layout, r, c) {
    const rows = ROW_CODES[layout.id] || ROW_CODES.it;
    return (rows[r] && rows[r][c]) || null;
  }
  const fk = (code, label, f, w = 1) => ({ code, label, f, w });
  /**
   * Tasti che le file di LAYOUTS non hanno: fila delle funzioni, blocco di navigazione, frecce e la fila in basso
   * completa per PC (Windows/Linux) e Mac. Ogni tasto: { code, label, f (dito), w (larghezza) }.
   */
  const EXTRA_KEYS = {
    fn: [fk('Escape', 'Esc', 'lp'), fk('F1', 'F1', 'lp'), fk('F2', 'F2', 'lr'), fk('F3', 'F3', 'lm'), fk('F4', 'F4', 'li'),
      fk('F5', 'F5', 'li'), fk('F6', 'F6', 'ri'), fk('F7', 'F7', 'ri'), fk('F8', 'F8', 'rm'), fk('F9', 'F9', 'rr'),
      fk('F10', 'F10', 'rp'), fk('F11', 'F11', 'rp'), fk('F12', 'F12', 'rp')],
    nav: [[fk('Insert', 'Ins', 'ri'), fk('Home', 'Home', 'rm'), fk('PageUp', 'Pag ↑', 'rr')],
      [fk('Delete', 'Canc', 'ri'), fk('End', 'Fine', 'rm'), fk('PageDown', 'Pag ↓', 'rr')]],
    arrows: [[null, fk('ArrowUp', '↑', 'rm'), null], [fk('ArrowLeft', '←', 'ri'), fk('ArrowDown', '↓', 'rm'), fk('ArrowRight', '→', 'rr')]],
    bottom: {
      pc: [fk('ControlLeft', 'Ctrl', 'lp', 1.25), fk('MetaLeft', 'Win', 'th', 1.25), fk('AltLeft', 'Alt', 'th', 1.25),
        fk('Space', '', 'th', 6.25), fk('AltRight', 'AltGr', 'th', 1.25), fk('MetaRight', 'Win', 'th', 1.25),
        fk('ContextMenu', '☰', 'rp', 1.25), fk('ControlRight', 'Ctrl', 'rp', 1.25)],
      mac: [fk('Fn', 'fn', 'lp', 1.1), fk('ControlLeft', 'control', 'lp', 1.25), fk('AltLeft', 'option', 'lr', 1.25),
        fk('MetaLeft', 'cmd', 'th', 1.5), fk('Space', '', 'th', 6), fk('MetaRight', 'cmd', 'th', 1.5),
        fk('AltRight', 'option', 'rr', 1.25), fk('ControlRight', 'control', 'rp', 1.15)],
    },
  };
  /** Nomi dei modificatori per piattaforma ('pc' | 'mac'), come li scrive l'interfaccia. */
  const MOD_LABELS = {
    pc: { Control: 'Ctrl', Alt: 'Alt', Shift: 'Maiusc', Meta: 'Win' },
    mac: { Control: 'control', Alt: 'option', Shift: 'maiusc', Meta: 'cmd' },
  };

  const api = { LAYOUTS, FINGER_NAMES, findKey, keystrokesFor, shiftFingerFor, producibleChars, ROW_CODES, codeAt, EXTRA_KEYS, MOD_LABELS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.DD = root.DD || {};
  Object.assign(root.DD, api);
})(typeof globalThis !== 'undefined' ? globalThis : this);
