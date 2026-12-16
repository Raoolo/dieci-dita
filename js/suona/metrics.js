/* Suona: misure di apprendimento di un brano (quanto è difficile per le dita e quanto è veloce).
 * Solo calcoli, nessuna dipendenza e nessun DOM; richiedibile da Node.
 * Espone window.DDSuona.metrics(song, opts), window.DDSuona.MIN_NOTES_PER_SEC e module.exports = { metrics, ... }.
 *
 * Due misure separate, come le mostrerà il catalogo:
 *   1. TASTI (livello 1-7, `difficulty` 0-100, `suggestedLevel`): non dipende dal tempo. Conta quali caratteri servono
 *      (maiuscole, punteggiatura, cifre), quante lettere diverse, quanto le dita lasciano la fila di casa, quante volte
 *      lo stesso dito deve saltare su un tasto diverso, quanto le mani si alternano e quanto è lungo il brano.
 *   2. VELOCITÀ (`wpm`, `peakWpm`, `speedTier` 1-3): dipende dal tempo. Nella modalità normale si scrive un carattere
 *      per nota, quindi caratteri al minuto = note al minuto e parole al minuto = caratteri al minuto / 5 (la
 *      convenzione dei test di dattilografia: una «parola» = 5 battute).
 * Da qui `recommendedPct`: la percentuale del tempo del brano da cui partire, tale che la raffica più fitta (8 note di
 * fila) non superi il tetto di velocità del livello. Il 100% resta il traguardo.
 *
 * Soglie e perché (parole al minuto, wpm):
 *   - Dhakal, Feit, Kristensson, Oulasvirta, «Observations on Typing from 136 Million Keystrokes», CHI 2018
 *     (https://doi.org/10.1145/3173574.3174220, testo: https://research.aalto.fi/files/21495207/ELEC_Dhakal_et_al_Observations_CHI2018.pdf):
 *     circa 169.000 persone, media 51,56 wpm (deviazione standard 20,2). Un principiante del metodo a dieci dita è
 *     più lento della media generale: deve ancora cercare i tasti.
 *   - Il gioco stesso (AGENTS.md, «Soglie»): 15/25 wpm per due e tre note nelle prime cinque tappe, 20/35 dopo.
 *     Il tetto del livello 1 (20 wpm) è il traguardo «due note» delle tappe dopo le prime cinque; quello del livello
 *     7 (40 wpm) sta sotto la media degli adulti dello studio CHI 2018. Lo studio non convalida i singoli tetti né le
 *     raffiche: sono una scelta didattica, da tarare con le prove vere.
 *   - Studio lento, pratica comune con uno strumento: si parte dal tempo più veloce che si suona pulito e si sale a
 *     piccoli passi; per questo il risultato è arrotondato per difetto a passi del 5%.
 *   PEAK_WPM (tetto della raffica di 8 note, per livello 1..7): 20, 24, 28, 32, 36, 38, 40.
 *   SPEED_TIERS (velocità media al tempo dato): fascia 1 fino a 20 wpm (principiante), 2 fino a 30, 3 oltre.
 *   MIN_NOTES_PER_SEC = 0,8: scelta didattica (non una soglia di percezione dimostrata): sotto 0,8 note al secondo
 *   (48 bpm a quarti) la melodia tende a sfaldarsi in note isolate. È il minimo proposto per il gioco, al posto dei
 *   40 bpm fissi.
 *
 * recommendedPct è sempre una percentuale del tempo ORIGINALE del brano (song.bpm), qualunque bpm si passi in opzione:
 * le altre misure valgono al bpm dato, il consiglio resta lo stesso per brano. Precedenza, dalla più forte:
 *   1. limiti 25..100%; 2. il minimo di note al secondo in media (alza la percentuale anche sopra il tetto della
 *   raffica); 3. il tetto della raffica del livello. Un brano già più lento del minimo resta al 100% (non si accelera).
 *
 * Campo facoltativo `rest` di una nota (battiti): la parte finale di `beats` è silenzio, un respiro senza tasto.
 * `beats` resta la durata totale, quindi un motore che ignora `rest` suona il brano con lo stesso ritmo.
 */
(function (root) {
  'use strict';

  const PEAK_WPM = [20, 24, 28, 32, 36, 38, 40];     // tetto della raffica di 8 note, livelli 1..7
  const SPEED_TIERS = [20, 30];                      // wpm medi: ≤20 fascia 1, ≤30 fascia 2, oltre fascia 3
  const MIN_NOTES_PER_SEC = 0.8;
  const PEAK_WINDOW = 8;

  // Dito per tasto, tastiera italiana (le lettere sono uguali sulla US). lp/lr/lm/li = mano sinistra, ri/rm/rr/rp destra.
  const COLS = [
    ['lp', 'qaz1!'], ['lr', 'wsx2'], ['lm', 'edc3'], ['li', 'rtfgvb45'],
    ['ri', 'yuhjnm67'], ['rm', 'ik,;8'], ['rr', 'ol.:9'], ['rp', "pòàùèéì'?-0"],
  ];
  const FINGER = {};
  for (const [f, keys] of COLS) for (const k of keys) FINGER[k] = f;
  // Fila: 0 cifre, 1 alta, 2 casa, 3 bassa. Costo di spostamento dalla fila di casa.
  const ROW = {};
  for (const k of "1234567890!'?ì") ROW[k] = 0;   // sulla tastiera IT apostrofo, ? e ì stanno sulla fila delle cifre
  for (const k of 'qwertyuiopèé') ROW[k] = 1;
  for (const k of 'asdfghjklòàù;') ROW[k] = 2;
  for (const k of 'zxcvbnm,.:-') ROW[k] = 3;
  const ROW_COST = [1.3, 0.7, 0, 1];
  // Tasto fisico: i segni con Maiusc stanno sul tasto del carattere base
  const BASE = { '!': '1', '?': "'", ';': ',', ':': '.', 'é': 'è' };

  const lower = (c) => c.toLowerCase();
  const keyOf = (c) => { const l = lower(c); return BASE[l] || l; };
  const fingerOf = (c) => FINGER[lower(c)] || FINGER[keyOf(c)] || null;
  const handOf = (c) => { const f = fingerOf(c); return f ? f[0] : null; };

  const isLetter = (c) => /\p{L}/u.test(c);
  const isUpper = (c) => isLetter(c) && c !== c.toLowerCase();
  const PUNCT = /[,.;:!?'\-]/;

  /** Pezzi di testo per nota nella modalità «testo della canzone» (sillaba + quello che segue fino alla prossima). */
  function lyricChunks(lp, n) {
    if (!lp || !Array.isArray(lp.syllables) || lp.syllables.length !== n) return null;
    const starts = [];
    let pos = 0;
    for (const s of lp.syllables) {
      const at = lp.text.indexOf(s, pos);
      if (at < 0) return null;
      starts.push(at);
      pos = at + s.length;
    }
    return starts.map((a, i) => lp.text.slice(a, i + 1 < starts.length ? starts[i + 1] : lp.text.length));
  }

  /** Note del brano in fila, ognuna con i caratteri da scrivere: [{ midi, beats, rest, chars }]. */
  function flatten(song, lyrics) {
    const out = [];
    song.phrases.forEach((p, i) => {
      const chunks = lyrics && song.lyrics ? lyricChunks(song.lyrics.phrases[i], p.notes.length) : null;
      // col testo vero si scrive tutto il pezzo, Spazi compresi (gli stessi caratteri che chiede core.lyricChunks)
      const chars = chunks ? chunks.map((c) => Array.from(c)) : Array.from(p.text).map((c) => [c]);
      p.notes.forEach((n, j) => out.push({ midi: n.midi, beats: n.beats, rest: n.rest || 0, chars: chars[j] || [] }));
    });
    return out;
  }

  const round = (x, d = 2) => Math.round(x * 10 ** d) / 10 ** d;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

  /** Velocità di una finestra: caratteri al minuto dentro `k` note consecutive (la durata scritta le separa). */
  function peakCpm(notes, k, bpm) {
    if (!notes.length) return 0;
    const w = Math.min(k, notes.length);
    let best = 0;
    for (let i = 0; i + w <= notes.length; i++) {
      let beats = 0, chars = 0;
      for (let j = i; j < i + w; j++) { beats += notes[j].beats; chars += Math.max(1, notes[j].chars.length); }
      best = Math.max(best, (chars / beats) * bpm);
    }
    return best;
  }

  /** Misura delle dita: indipendente dal tempo. */
  function keyStats(notes) {
    const chars = notes.flatMap((n) => n.chars);
    const text = chars.join('');
    const letters = chars.filter(isLetter).map(lower);
    const distinctLetters = new Set(letters.filter((c) => /[a-z]/.test(c))).size;
    const distinctChars = new Set(chars.map(lower).filter((c) => c !== ' ')).size;
    const hasCaps = chars.some(isUpper);
    const hasDigits = /[0-9]/.test(text);
    const punctKinds = new Set(chars.filter((c) => PUNCT.test(c))).size;
    const hasPunct = punctKinds > 0;
    const accents = chars.some((c) => /[àèéìòù]/.test(lower(c)));
    // file: costo medio di spostamento dalla fila di casa sui tasti (Spazio escluso)
    const keys = chars.filter((c) => c !== ' ' && ROW[keyOf(c)] !== undefined);
    const rowCost = keys.length ? keys.reduce((a, c) => a + ROW_COST[ROW[keyOf(c)]], 0) / keys.length / 1.3 : 0;
    // coppie consecutive (lo Spazio, battuto col pollice, interrompe la coppia)
    let pairs = 0, alt = 0, sameFinger = 0;
    for (let i = 1; i < chars.length; i++) {
      const a = chars[i - 1], b = chars[i];
      if (a === ' ' || b === ' ') continue;
      const fa = fingerOf(a), fb = fingerOf(b);
      if (!fa || !fb) continue;
      pairs++;
      if (fa[0] !== fb[0]) alt++;
      if (fa === fb && keyOf(a) !== keyOf(b)) sameFinger++;
    }
    const handAlternation = pairs ? alt / pairs : 0;
    const sameFingerRate = pairs ? sameFinger / pairs : 0;
    return { distinctLetters, distinctChars, hasCaps, hasDigits, hasPunct, punctKinds, accents, rowCost,
      handAlternation, sameFingerRate, count: notes.length };
  }

  /**
   * Difficoltà per le dita, 0-100 (pesi in punti):
   *   lettere diverse fino a 21 → 28; distanza media dalla fila di casa → 18; stesso dito su tasti diversi
   *   (≥ 12% delle coppie = pieno) → 12; poca alternanza delle mani → 6; lunghezza fino a 250 note → 6;
   *   maiuscole 8, punteggiatura fino a 4 segni 8, cifre 10 (accentate e apostrofo valgono come punteggiatura).
   */
  function difficultyOf(k) {
    let d = 0;
    d += 28 * Math.min(1, k.distinctLetters / 21);
    d += 18 * Math.min(1, k.rowCost);
    d += 12 * Math.min(1, k.sameFingerRate / 0.12);
    d += 6 * (1 - k.handAlternation);
    d += 6 * Math.min(1, k.count / 250);
    if (k.hasCaps) d += 8;
    d += 8 * Math.min(1, (k.punctKinds + (k.accents ? 1 : 0)) / 4);
    if (k.hasDigits) d += 10;
    return Math.round(clamp(d, 0, 100));
  }
  /** Livello per le dita: 7 con le cifre, 6 con maiuscole o punteggiatura, altrimenti 1-5 dalla difficoltà. */
  const LEVEL_BANDS = [12, 30, 40, 48];   // difficoltà massima dei livelli 1..4 (solo minuscole); oltre = 5
  function levelOf(k, difficulty) {
    if (k.hasDigits) return 7;
    if (k.hasCaps || k.hasPunct || k.accents) return 6;
    const i = LEVEL_BANDS.findIndex((t) => difficulty <= t);
    return i < 0 ? 5 : i + 1;
  }

  /** Percentuale di partenza: la raffica non supera il tetto del livello, la media non scende sotto il minimo. */
  function recommendedPctFor(peakWpm, notesPerSec, level) {
    const cap = PEAK_WPM[clamp(level, 1, 7) - 1];
    let pct = peakWpm > 0 ? Math.floor((cap / peakWpm) * 100 / 5) * 5 : 100;
    if (notesPerSec > 0) pct = Math.max(pct, Math.ceil((MIN_NOTES_PER_SEC / notesPerSec) * 100 / 5) * 5);
    return clamp(pct, 25, 100);
  }

  /**
   * Misure di un brano (o di una sola frase con opts.phrase = indice).
   * opts: { bpm (predefinito il bpm del brano), lyrics (modalità testo della canzone), level (per il tetto; predefinito
   * il livello del brano o quello suggerito) }.
   */
  function metrics(song, opts = {}) {
    const one = Number.isInteger(opts.phrase) ? { ...song, phrases: [song.phrases[opts.phrase]],
      lyrics: song.lyrics ? { ...song.lyrics, phrases: [song.lyrics.phrases[opts.phrase]] } : undefined } : song;
    const bpm = opts.bpm || song.bpm;
    const notes = flatten(one, !!opts.lyrics);
    const beats = notes.reduce((a, n) => a + n.beats, 0);
    const chars = notes.reduce((a, n) => a + Math.max(1, n.chars.length), 0);
    const seconds = (beats * 60) / bpm;
    const notesPerSec = notes.length / seconds;
    const cps = chars / seconds;
    const k = keyStats(notes);
    const difficulty = difficultyOf(k);
    const suggestedLevel = levelOf(k, difficulty);
    const peak8 = peakCpm(notes, PEAK_WINDOW, bpm) / 5;
    const peak4 = peakCpm(notes, 4, bpm) / 5;
    const wpm = (cps * 60) / 5;
    const breaths = notes.filter((n) => n.beats >= 2 || n.rest >= 1).length;
    const level = opts.level || song.level || suggestedLevel;
    // il consiglio si calcola sempre al tempo originale del brano, così resta stabile per brano
    const base = opts.bpm && opts.bpm !== song.bpm ? metrics(song, { ...opts, bpm: song.bpm }) : null;
    return {
      bpm,
      notes: notes.length,
      seconds: round(seconds, 1),
      notesPerSec: round(notesPerSec),
      wpm: round(wpm, 1),
      peakWpm: round(peak8, 1),
      peakWpm4: round(peak4, 1),
      breathShare: round(notes.length ? breaths / notes.length : 0),
      distinctChars: k.distinctChars,
      distinctLetters: k.distinctLetters,
      hasCaps: k.hasCaps,
      hasDigits: k.hasDigits,
      hasPunct: k.hasPunct || k.accents,
      handAlternation: round(k.handAlternation),
      sameFingerRate: round(k.sameFingerRate, 3),
      rowCost: round(k.rowCost),
      difficulty,
      suggestedLevel,
      speedTier: wpm <= SPEED_TIERS[0] ? 1 : wpm <= SPEED_TIERS[1] ? 2 : 3,
      recommendedPct: base ? base.recommendedPct : recommendedPctFor(peak8, notesPerSec, level),
    };
  }
  /** Misure frase per frase (stesso tempo). */
  const phraseMetrics = (song, opts = {}) => song.phrases.map((_, i) => metrics(song, { ...opts, phrase: i }));

  const THRESHOLDS = { PEAK_WPM, SPEED_TIERS, LEVEL_BANDS, PEAK_WINDOW };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { metrics, phraseMetrics, MIN_NOTES_PER_SEC, THRESHOLDS, fingerOf, handOf, recommendedPctFor };
  }
  // Nella pagina: DDSuona.metrics(song, { bpm }), DDSuona.phraseMetrics, DDSuona.MIN_NOTES_PER_SEC, DDSuona.METRIC_THRESHOLDS
  root.DDSuona = Object.assign(root.DDSuona || {}, { metrics, phraseMetrics, MIN_NOTES_PER_SEC, METRIC_THRESHOLDS: THRESHOLDS });
})(typeof globalThis !== 'undefined' ? globalThis : this);
