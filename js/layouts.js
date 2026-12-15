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

  const api = { LAYOUTS, FINGER_NAMES, findKey, keystrokesFor, shiftFingerFor, producibleChars };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.DD = root.DD || {};
  Object.assign(root.DD, api);
})(typeof globalThis !== 'undefined' ? globalThis : this);
