/* Laboratorio "Duetto": nucleo senza DOM né audio, richiedibile anche da Node per i test.
 * Contiene il mini-studio, la tastiera compatta, l'identità sonora dei tasti, gli accordi
 * del Concerto, la frase del Duetto, la sessione (LabRun) e il testo del confronto finale.
 * Espone window.DDLab (separato da window.DD della versione 1).
 */
(function (root) {
  'use strict';

  // ---------- Tastiera compatta (zona lettere QWERTY, 15 unità per riga) ----------
  const FINGER_OF = {};
  const assign = (keys, f) => { for (const k of keys) FINGER_OF[k] = f; };
  assign('qaz', 'lp'); assign('wsx', 'lr'); assign('edc', 'lm'); assign('rfvtgb', 'li');
  assign('yhnujm', 'ri'); assign('ik', 'rm'); assign('ol', 'rr'); assign('p', 'rp');
  FINGER_OF[' '] = 'th';

  const FINGER_NAMES = {
    lp: 'mignolo sinistro', lr: 'anulare sinistro', lm: 'medio sinistro', li: 'indice sinistro',
    ri: 'indice destro', rm: 'medio destro', rr: 'anulare destro', rp: 'mignolo destro', th: 'pollice',
  };

  /** "con l'indice sinistro", "con il medio destro"… */
  const withFinger = (f) => (/^[aeiou]/.test(FINGER_NAMES[f]) ? `con l'${FINGER_NAMES[f]}` : `con il ${FINGER_NAMES[f]}`);

  const L = (ch) => ({ ch, label: ch, w: 1, finger: FINGER_OF[ch], bump: ch === 'f' || ch === 'j' });
  const X = (label, w = 1) => ({ ch: null, label, w, dim: true });
  const KEY_ROWS = [
    [X('tab', 1.5), ...'qwertyuiop'.split('').map(L), X(''), X(''), X('', 1.5)],
    [X('bloc maiusc', 1.75), ...'asdfghjkl'.split('').map(L), X(''), X(''), X('invio', 2.25)],
    [X('maiusc', 2.25), ...'zxcvbnm'.split('').map(L), X(''), X(''), X(''), X('maiusc', 2.75)],
    [X('ctrl', 1.25), X('alt', 1.25), X('cmd', 1.25), { ch: ' ', label: 'spazio', w: 6.25, finger: 'th' },
      X('cmd', 1.25), X('alt', 1.25), X('fn', 1.25), X('ctrl', 1.25)],
  ];
  const fingerOf = (ch) => FINGER_OF[ch] || null;

  // ---------- Il mini-studio ----------
  const FINALS = ['lei ride se fa freddo', 'radio rossa di sera', 'ero solo a dire addio'];
  const BASE_STEPS = [
    { id: 'fj', title: 'Le due note di casa', text: 'fj jf ff jj fj', guide: 3,
      tip: 'Appoggia gli indici sui due tasti con il rilievo: F e J.' },
    { id: 'dk', title: 'Arrivano D e K', text: 'fd jk dk kd fdjk', guide: 3,
      tip: 'I medi stanno accanto agli indici: D a sinistra, K a destra.' },
    { id: 'casa', title: 'Tutta la fila di casa', text: 'sala alla falda', guide: 2,
      tip: 'Otto dita sulla fila centrale. Prime parole vere.' },
    { id: 'sopra', title: 'Un passo in su', text: 'de ki fr lo dei', guide: 2,
      tip: 'Sali con lo stesso dito e torna subito a casa.' },
    { id: 'parole', title: 'Parole vere', text: 'le sere di sole', guide: 1,
      tip: 'La tastiera si accende solo se esiti.' },
  ];
  function studySteps(finalIndex = 0) {
    const k = ((finalIndex % FINALS.length) + FINALS.length) % FINALS.length;
    return [...BASE_STEPS.map((s) => ({ ...s, final: false })),
      { id: 'finale', title: 'Finale senza aiuto', text: FINALS[k], guide: 0, final: true,
        tip: 'Frase nuova, tastiera spenta. Fidati delle dita.' }];
  }

  // Guida progressivamente ridotta
  function guideOf(level) {
    return {
      colors: level >= 3,          // colori delle dita su tutti i tasti
      next: level >= 2,            // tasto da premere acceso
      hands: level >= 2,           // mani con il dito alzato
      finger: level >= 2,          // nome del dito
    };
  }
  const HESITATION_MS = 2500;      // pausa lunga tra due tasti
  const HESITATION_HINT_MS = 1800; // guida leggera: dopo questa attesa si accende il tasto
  const HELP_AFTER_ERRORS = 3;     // finale: dopo 3 stonature sullo stesso carattere si mostra il tasto

  // ---------- Identità sonora: pentatonica di Do ----------
  const PENTA = [0, 2, 4, 7, 9];
  const pentaMidi = (idx) => 48 + 12 * Math.floor(idx / 5) + PENTA[((idx % 5) + 5) % 5];
  const ROW_SHIFT = [2, 0, -2]; // fila sopra, casa, sotto (in gradi della scala)
  const PITCH = {};
  KEY_ROWS.slice(0, 3).forEach((row, r) => {
    let col = 0;
    for (const k of row) {
      if (!k.ch) continue;
      PITCH[k.ch] = pentaMidi(5 + col + ROW_SHIFT[r]);
      col++;
    }
  });
  const ROW_OF = {};
  KEY_ROWS.forEach((row, r) => row.forEach((k) => { if (k.ch) ROW_OF[k.ch] = r; }));
  const keyPitch = (ch) => (ch in PITCH ? PITCH[ch] : null);
  const rowOf = (ch) => (ch in ROW_OF ? ROW_OF[ch] : null);
  const NOTE_NAMES = ['Do', 'Do♯', 'Re', 'Re♯', 'Mi', 'Fa', 'Fa♯', 'Sol', 'Sol♯', 'La', 'La♯', 'Si'];
  const noteName = (midi) => NOTE_NAMES[((midi % 12) + 12) % 12];

  // ---------- Concerto: giro di accordi ----------
  const CHORDS = [
    { name: 'Do', root: 0, pcs: [0, 4, 7] },
    { name: 'Sol', root: 7, pcs: [7, 11, 2] },
    { name: 'La minore', root: 9, pcs: [9, 0, 4] },
    { name: 'Fa', root: 5, pcs: [5, 9, 0] },
  ];
  const CONCERT_BPM = 84;
  const chordAt = (bar) => CHORDS[((bar % CHORDS.length) + CHORDS.length) % CHORDS.length];
  function snapToChord(midi, chord) {
    for (const d of [0, 1, -1, 2, -2, 3, -3]) {
      const m = midi + d;
      if (chord.pcs.includes(((m % 12) + 12) % 12)) return m;
    }
    return midi;
  }

  // ---------- Duetto: frase da ascoltare ----------
  const chunksOf = (text) => text.match(/\S+\s?/g) || [];
  function phraseFor(chunk, step = 0.36) {
    const letters = Array.from(chunk).filter((c) => keyPitch(c) !== null);
    const notes = letters.map((ch, i) => ({ ch, midi: keyPitch(ch), t: i * step, dur: i === letters.length - 1 ? 0.9 : 0.32 }));
    const last = notes[notes.length - 1];
    return { notes, duration: last ? last.t + last.dur + 0.15 : 0 };
  }

  // ---------- Sessione ----------
  class LabRun {
    constructor({ mode, finalIndex = 0, now = () => performance.now(), steps = null, startStep = 0 }) {
      this.mode = mode;
      this.finalIndex = finalIndex;
      this.now = now;
      this.steps = steps || studySteps(finalIndex);
      this.keyErrors = {};     // carattere atteso -> stonature
      // Versione di prova: si può partire da qualsiasi passo, finale compreso.
      this.startStep = Math.max(0, Math.min(this.steps.length - 1, startStep | 0));
      this.stepIndex = this.startStep;
      this.pos = 0;
      this.errors = 0;
      this.keystrokes = 0;
      this.finalErrors = 0;
      this.finalKeystrokes = 0;
      this.helps = 0;
      this.errorsHere = 0;     // stonature sul carattere attuale
      this.intervals = [];     // ms attivi tra un tasto e il successivo
      this.begun = false;
      this.paused = false;
      this.held = false;
      this.done = false;
      this._acc = 0;
      this._since = null;
      this._lastKeyActive = 0;
      this._firstKeyOfStep = true;
    }

    get step() { return this.steps[this.stepIndex]; }
    get expected() { return this.done ? null : this.step.text[this.pos]; }
    get state() {
      if (this.done) return 'done';
      if (!this.begun) return 'ready';
      if (this.paused) return 'paused';
      if (this.held) return 'listening';
      return 'playing';
    }

    _running() { return this.begun && !this.paused && !this.held && !this.done; }
    _sync(fn) {
      const was = this._running();
      if (was) this._acc += this.now() - this._since;
      fn();
      if (this._running()) this._since = this.now();
    }
    activeMs() { return this._acc + (this._running() ? this.now() - this._since : 0); }

    begin() { this._sync(() => { this.begun = true; }); }
    pause() { this._sync(() => { this.paused = true; }); }
    resume() { this._sync(() => { this.paused = false; }); }
    hold() { this._sync(() => { this.held = true; }); }
    release() { this._sync(() => { this.held = false; }); }

    /** Un carattere digitato. result: ok | error | caps | ignored. */
    input(ch) {
      if (!this.begun || this.paused || this.done) return { result: 'ignored' };
      if (this.held) this.release();
      const exp = this.expected;
      if (ch !== exp && ch.toLowerCase() === exp && ch !== ch.toLowerCase()) return { result: 'caps', expected: exp };
      const t = this.activeMs();
      if (!this._firstKeyOfStep) this.intervals.push(t - this._lastKeyActive);
      this._lastKeyActive = t;
      this._firstKeyOfStep = false;
      this.keystrokes++;
      if (this.step.final) this.finalKeystrokes++;
      if (ch !== exp) {
        this.errors++;
        this.errorsHere++;
        this.keyErrors[exp] = (this.keyErrors[exp] || 0) + 1;
        if (this.step.final) this.finalErrors++;
        return { result: 'error', expected: exp };
      }
      this.errorsHere = 0;
      this.pos++;
      let stepDone = false;
      if (this.pos >= this.step.text.length) {
        stepDone = true;
        if (this.stepIndex === this.steps.length - 1) this._sync(() => { this.done = true; });
        else { this.stepIndex++; this.pos = 0; this._firstKeyOfStep = true; }
      }
      return { result: 'ok', char: exp, stepDone, runDone: this.done };
    }

    helpDue() { return !!(this.step && this.step.final && !this.done && this.errorsHere >= HELP_AFTER_ERRORS); }
    useHelp() { this.helps++; this.errorsHere = 0; }

    summary() {
      const pct = (ok, tot) => (tot ? Math.round((ok / tot) * 1000) / 10 : 100);
      const iv = this.intervals.filter((x) => x <= HESITATION_MS);
      let steadiness = null;
      if (iv.length >= 4) {
        const mean = iv.reduce((a, b) => a + b, 0) / iv.length;
        const sd = Math.sqrt(iv.reduce((a, b) => a + (b - mean) ** 2, 0) / iv.length);
        const cv = mean ? sd / mean : 0;
        steadiness = cv < 0.45 ? 'regolare' : cv < 0.8 ? 'abbastanza regolare' : 'irregolare';
      }
      return {
        mode: this.mode,
        finalIndex: this.finalIndex,
        startStep: this.startStep,
        finalText: this.steps[this.steps.length - 1].text,
        errors: this.errors,
        keystrokes: this.keystrokes,
        accuracy: pct(this.keystrokes - this.errors, this.keystrokes),
        finalErrors: this.finalErrors,
        finalAccuracy: pct(this.finalKeystrokes - this.finalErrors, this.finalKeystrokes),
        hesitations: this.intervals.filter((x) => x > HESITATION_MS).length,
        helps: this.helps,
        activeMs: Math.round(this.activeMs()),
        steadiness,
        keyErrors: { ...this.keyErrors },
      };
    }
  }

  // ---------- Modalità e confronto ----------
  const MODES = {
    duetto: { name: 'Duetto', short: 'Ascolta, poi rispondi',
      about: 'Prima ascolti una frase breve, poi la suoni tu, con calma. Ogni tasto risponde con la stessa nota che hai sentito.' },
    concerto: { name: 'Concerto', short: 'Suona sopra la base',
      about: 'Parte un accompagnamento leggero. Le tue note si intonano sempre con l\'accordo; il tempo non conta.' },
    improvvisazione: { name: 'Improvvisazione', short: 'Ogni tasto è una nota',
      about: 'Ogni tasto ha la sua nota fissa: a sinistra le gravi, a destra le acute. La frase che scrivi diventa una melodia.' },
  };
  const MODE_ORDER = ['duetto', 'concerto', 'improvvisazione'];

  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const nameOf = (m) => MODES[m].name;

  function compareText(runs) {
    if (!runs.length) return '';
    if (runs.length === 1) {
      const others = MODE_ORDER.filter((m) => m !== runs[0].mode).map(nameOf);
      return `Hai provato ${nameOf(runs[0].mode)}. Prova anche ${others.join(' e ')} con lo stesso studio per confrontarle.`;
    }
    // Conta solo il finale senza aiuto (precisione, poi aiuti); le pause lunghe sono un'informazione a parte.
    const rank = [...runs].sort((a, b) => b.finalAccuracy - a.finalAccuracy || a.helps - b.helps);
    const [best, second] = rank;
    const tie = best.finalAccuracy === second.finalAccuracy && best.helps === second.helps;
    let txt;
    if (tie) {
      txt = `Nel finale senza aiuto ${nameOf(best.mode)} e ${nameOf(second.mode)} sono alla pari: ${formatPct(best.finalAccuracy)} di intonazione.`;
    } else if (best.finalAccuracy !== second.finalAccuracy) {
      txt = `Il finale senza aiuto è andato meglio in ${nameOf(best.mode)}: ${plural(best.finalErrors, 'stonatura', 'stonature')}` +
        ` contro ${second.finalErrors} in ${nameOf(second.mode)}.`;
    } else {
      txt = `Il finale senza aiuto è andato meglio in ${nameOf(best.mode)}: stesse stonature di ${nameOf(second.mode)},` +
        ` ma ${best.helps === 0 ? 'senza aiuti' : plural(best.helps, 'aiuto', 'aiuti')} contro ${second.helps}.`;
    }
    const calm = [...runs].sort((a, b) => a.hesitations - b.hesitations);
    if ((tie || calm[0].mode !== best.mode) && calm[0].hesitations < calm[1].hesitations) {
      txt += ` Hai esitato meno in ${nameOf(calm[0].mode)} (${plural(calm[0].hesitations, 'pausa lunga', 'pause lunghe')}).`;
    }
    return txt;
  }

  // ---------- Ripasso facoltativo mirato (solo in memoria, fuori dal confronto) ----------
  const HOME_OF = { lp: 'a', lr: 's', lm: 'd', li: 'f', ri: 'j', rm: 'k', rr: 'l', rp: 'l' };
  const REVIEW_WORDS = ['lido', 'dose', 'sedia', 'idea', 'aria', 'filo', 'fede', 'rosa', 'sale', 'fiore', 'odio',
    'lago', 'dado', 'risa', 'sera', 'riso', 'fila', 'alici', 'ferro', 'delfino', 'isola', 'adesso'];
  /** Proposta di ripasso per la lettera attesa sbagliata più spesso; null se non ci sono stonature sulle lettere. */
  function reviewFor(summary, finalText = '') {
    let letter = null; let count = 0;
    for (const [ch, n] of Object.entries(summary.keyErrors || {})) {
      if (!/^[a-z]$/.test(ch)) continue;
      if (n > count) { letter = ch; count = n; }
    }
    if (!letter) return null;
    const anchor = HOME_OF[fingerOf(letter)] || 'f';
    const pair = anchor === letter ? (letter === 'f' ? 'j' : 'f') : anchor;
    const avoid = new Set(finalText.split(' '));
    const words = REVIEW_WORDS.filter((w) => w.includes(letter) && !avoid.has(w)).slice(0, 4);
    const bars = [`${pair}${letter} ${letter}${pair} ${letter}${letter}`];
    if (words.length >= 2) { bars.push(words.slice(0, 2).join(' ')); bars.push(words.slice(2, 4).join(' ') || words[0]); }
    else bars.push(`${letter}${pair}${letter} ${pair}${letter}${pair}`, `${letter}${pair} ${letter}${letter}`);
    const finger = withFinger(fingerOf(letter));
    return {
      letter, count, bars,
      reason: `Hai stonato ${count === 1 ? 'una volta' : count + ' volte'} sulla «${letter}», che si suona ${finger}. ` +
        `Tre battute brevi su questa lettera possono aiutarti.`,
      steps: [{ id: 'ripasso', title: `Ripasso della «${letter}»`, text: bars.join(' '), guide: 2, final: false,
        tip: `Tre battute sulla «${letter}». Il risultato dello studio non cambia.` }],
    };
  }

  /** 87.5 -> "87,5%" */
  const formatPct = (x) => `${String(x).replace('.', ',')}%`;

  function formatTime(ms) {
    const s = Math.round(ms / 1000);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  const api = {
    KEY_ROWS, FINGER_NAMES, fingerOf, withFinger, FINALS, studySteps, guideOf,
    HESITATION_MS, HESITATION_HINT_MS, HELP_AFTER_ERRORS,
    keyPitch, rowOf, noteName, CHORDS, CONCERT_BPM, chordAt, snapToChord,
    chunksOf, phraseFor, LabRun, MODES, MODE_ORDER, compareText, formatTime, formatPct, reviewFor,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.DDLab = Object.assign(root.DDLab || {}, api);
})(typeof globalThis !== 'undefined' ? globalThis : this);
