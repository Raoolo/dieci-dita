/* Colori delle dita: unica tabella per tutto il gioco (Suona, mani e tastiera 3D, «Guarda come si fa», Scorciatoie).
 * Stesso colore per lo stesso dito sulle due mani: mignolo viola, anulare blu, medio verde, indice arancio, pollice
 * grigio. Due tonalità: mano sinistra più scura, mano destra più chiara (decisione Raul 2026-12-18).
 *
 *  - FILL: colore pieno (tasti accesi, sagome, punti, mani 3D). Inchiostro scuro sopra (INK) con contrasto ≥ 4,5:1;
 *    la tonalità sinistra e la destra dello stesso dito differiscono di almeno 1,6:1 in luminosità.
 *  - TEXT: lettere sulla carta chiara dei palchi (contrasto ≥ 4,5:1 sulla carta); sulla carta scura dell'elettronica
 *    le lettere usano FILL.
 * Codici come js/layouts.js: lp lr lm li (sinistra), ri rm rr rp (destra), lt / rt pollici. 'th' (lo Spazio, che di
 * solito preme il pollice destro) = rt; 'th-l' = lt.
 * Gli stessi valori stanno in css/dita.css (gettoni --f-* e --fi-*): tests/dita.test.mjs controlla che coincidano.
 * Script classico (anche da file://) e modulo Node; i moduli ES lo importano per effetto: window.DD.Dita.
 */
(function (root) {
  'use strict';
  const FILL = {
    lp: '#aa72e3', lr: '#3a91d4', lm: '#2f9f53', li: '#d77005', lt: '#8e8a97',
    rt: '#c7c4cf', ri: '#ffb583', rm: '#86d798', rr: '#90cbfe', rp: '#d8b8fe',
  };
  const TEXT = {
    lp: '#561585', lr: '#023d63', lm: '#01441b', li: '#5e2d00', lt: '#3c3843',
    rt: '#615d6a', ri: '#954b02', rm: '#006f30', rr: '#00639e', rp: '#7c43b1',
  };
  /** Inchiostro delle scritte sopra il colore pieno. */
  const INK = '#1d1622';
  const ALIAS = { th: 'rt', 'th-l': 'lt' };
  const NAMES = { p: 'mignolo', r: 'anulare', m: 'medio', i: 'indice', t: 'pollice' };
  const HUES = { p: 'viola', r: 'blu', m: 'verde', i: 'arancio', t: 'grigio' };
  const code = (f) => ALIAS[f] || f;
  /** Colore pieno del dito (codice di layouts.js o delle mani 3D); dito sconosciuto → grigio neutro. */
  const fill = (f) => FILL[code(f)] || '#9c8fa4';
  const text = (f) => TEXT[code(f)] || '#4f4260';
  /** Colori pieni per le mani 3D: { thumb, index, middle, ring, pinky } della mano 'l' o 'r'. */
  const handColors = (side) => ({ thumb: FILL[side + 't'], index: FILL[side + 'i'], middle: FILL[side + 'm'], ring: FILL[side + 'r'], pinky: FILL[side + 'p'] });

  const api = { FILL, TEXT, INK, ALIAS, NAMES, HUES, code, fill, text, handColors };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.DD = root.DD || {};
  root.DD.Dita = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
