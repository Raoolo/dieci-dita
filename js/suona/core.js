/* Prova "Suona": un brano vero a spartito fisso, una nota per carattere giusto (Spazio compreso).
 * Nucleo senza DOM né audio, richiedibile da Node. Tre concetti separati:
 *  - spartito (altezze + durate scritte), indipendente dal timbro;
 *  - testo (una lettera o uno spazio per ogni nota);
 *  - sessione di digitazione (SuonaRun): nessun timer, si avanza solo con il tasto giusto.
 * Il suono è affare di chi usa il nucleo (oggi un pianoforte campionato; domani altri strumenti).
 * Espone window.DDSuona.
 */
(function (root) {
  'use strict';
  const music = (root.DD && root.DD.music) || (typeof require === 'function' ? require('../music.js') : null);

  // ---------- Spartito: Inno alla gioia (Beethoven, pubblico dominio) ----------
  // Altezze da DD.music.TUNES (id "ode", semitoni da Do4); durate scritte in battiti (4/4).
  const ODE = music.TUNES.find((t) => t.id === 'ode');
  const PHRASE_SIZES = [15, 15, 17, 15];
  const q = (n) => Array(n).fill(1);
  const RHYTHM = [
    ...q(12), 1.5, 0.5, 2,                                          // E E F G | G F E D | C C D E | E. D D
    ...q(12), 1.5, 0.5, 2,                                          // ...      | D. C C
    1, 1, 1, 1, 1, 0.5, 0.5, 1, 1, 1, 0.5, 0.5, 1, 1, 1, 1, 2,      // D D E C | D EF E C | D EF E D | C D G,
    ...q(12), 1.5, 0.5, 2,
  ];

  function score() {
    const notes = ODE.notes.map((semi, i) => ({ midi: 60 + semi, beats: RHYTHM[i] }));
    const phrases = [];
    let k = 0;
    for (const n of PHRASE_SIZES) { phrases.push(notes.slice(k, k + n)); k += n; }
    return { id: 'ode', title: 'Inno alla gioia', composer: 'Ludwig van Beethoven', phrases };
  }

  // ---------- Testi ----------
  // Quattro frasi, lunghe esattamente quanto le note; la prima comincia con fj (i due Mi d'apertura).
  const BASE_TEXTS = ['fj la sera sale', 'e lei sa ridere', 'fa freddo di sera', 'fa sera e dorme'];

  // Parole vere con le lettere del brano (f j l a s e r i d o m), per le frasi mirate.
  const WORDS = ('a e i o la le lo di da fa sa se re mi ma si sei lei ora oro ama era ali olio sale sala alla ' +
    'sera sere sole sola solo rosa rose mare mela melo mele fame fede fila filo faro fido fiore forse ferma ' +
    'freddo ride dire dorme lido lira idea dado dama moda mese remo ramo rame mille mio mia raro rara sasso osso ' +
    'mira arma aria derma ridere dormire freddo sera').split(' ');
  // Parole in più per i brani del catalogo: coprono tutte le lettere che vi compaiono (k solo da parole prese in prestito).
  const MORE_WORDS = ('un uno una in con per tra tu su chi che ho ha hai qui qua quel quale quando quanto acqua cuore ' +
    'nave neve note notte vento vino voce volo uva bene bello bella buono barca bocca bianco blu gatto gelato gioco ' +
    'giro gusto pane pepe porta ponte pera piano poco tanto tutto tetto treno torta tempo zio zia zero zona zucca ' +
    'pizza piazza mezzo pozzo danza canto cane casa caldo cielo cena luce luna lupo nube naso nido nonno nonna onda ' +
    'ombra orto oca uomo uova bimbo bosco banco ciao cuoco gufo gallo gara gamba ghiro chiave occhi anche hotel ' +
    'kiwi koala karate kayak brillo balla vola cresce batte neon ritmo').split(' ');
  // La J (e qualche lettera senza parole italiane comuni) si allena con accordi da esercizio: lettera + indice di casa.
  const J_TOKENS = ['fj', 'jf'];
  const LEFT = 'qwertasdfgzxcvb';
  function drills(ch) {
    if (ch === 'j' || ch === 'f') return J_TOKENS;
    const home = LEFT.includes(ch) ? 'f' : 'j';
    return [home + ch, ch + home];
  }

  const count = (w, ch) => Array.from(w).filter((c) => c === ch).length;

  /** Frase di lunghezza esatta `len` ricca della lettera `ch` (deterministica, senza spazi finali). */
  function compose(len, ch, avoid = new Set(), { vocab = WORDS, drill = ch === 'j' ? J_TOKENS : [] } = {}) {
    const pool = [...drill, ...vocab]
      .filter((w) => w.length <= len)
      .map((w) => ({ w, score: count(w, ch) / w.length }))
      .sort((a, b) => b.score - a.score || b.w.length - a.w.length || (a.w < b.w ? -1 : 1));
    let best = null;
    const words = [];
    let budget = 20000;
    const value = (ws) => ws.reduce((s, w) => s + count(w, ch), 0);
    (function dfs(left) {
      if (--budget < 0) return;
      if (left === 0) {
        const v = value(words);
        if (!best || v > best.v) best = { v, words: [...words] };
        return;
      }
      for (const { w } of pool) {
        const need = words.length ? w.length + 1 : w.length;
        if (need > left) continue;
        const isDrill = drill.includes(w);                        // gli accordi da esercizio possono tornare, le parole no
        if (!isDrill && (words.includes(w) || avoid.has(w))) continue;
        if (isDrill && words.filter((x) => x === w).length >= 2) continue;
        if (w.length === 1 && words.some((x) => x.length === 1)) continue;
        const rest = left - need;
        if (rest === 1) continue;                                 // non resterebbe posto per spazio + parola
        if (rest === 0 && w.length === 1) continue;               // niente parola di una lettera in fondo
        words.push(w);
        dfs(rest);
        words.pop();
        if (best && best.v >= Math.floor(len * 0.5)) return;      // già molto mirata: basta
      }
    })(len);
    return best ? best.words.join(' ') : null;
  }

  /**
   * Frasi mirate sulla lettera, stessa melodia del brano (stesse lunghezze). Inno alla gioia: la prima resta aperta
   * da "fj " (i due Mi). Altri brani: parole vere; se la lettera è rara si aggiungono accordi da esercizio.
   */
  function targetedTexts(ch, song = null) {
    const used = new Set();
    if (!song || song.id === 'ode') {
      return PHRASE_SIZES.map((n, i) => {
        const t = i === 0 ? 'fj ' + compose(n - 3, ch, used) : compose(n, ch, used);
        t.split(' ').forEach((w) => used.add(w));
        return t;
      });
    }
    const vocab = [...new Set([...WORDS, ...MORE_WORDS])];
    return song.phrases.map((p) => {
      const n = p.notes.length;
      const want = Math.max(1, Math.ceil(n / 7));
      let t = compose(n, ch, used, { vocab, drill: [] });
      if (!t || count(t, ch) < want) t = compose(n, ch, used, { vocab, drill: drills(ch) }) || t;
      if (!t) throw new Error(`nessuna frase di ${n} caratteri per «${ch}»`);
      t.split(' ').forEach((w) => used.add(w));
      return t;
    });
  }
  /** Lettere del brano (senza lo Spazio), in ordine alfabetico: tutte si possono ripassare. */
  function lettersOf(song) {
    return [...new Set(song.phrases.map((p) => p.text).join('').replace(/ /g, ''))].sort();
  }

  // ---------- Brani ----------
  // L'Inno alla gioia resta il brano di partenza; gli altri arrivano da js/suona/songs.js (solo dati), se c'è.
  const ODE_SONG = (() => {
    const sc = score();
    return {
      id: 'ode', title: sc.title, composer: sc.composer, style: 'classica', bpm: 160, level: 2,
      focus: 'Fila di casa con E, R, I, O e M: parole vere su una melodia che conosci',
      beatsPerBar: 4, pickup: 0,
      phrases: sc.phrases.map((notes, i) => ({ text: BASE_TEXTS[i], notes: notes.map((n) => ({ midi: n.midi, beats: n.beats })) })),
    };
  })();
  function extraSongs() {
    if (root.DDSuona && Array.isArray(root.DDSuona.SONGS)) return root.DDSuona.SONGS;
    if (typeof require === 'function') { try { return require('./songs.js').SONGS; } catch (e) { /* catalogo assente */ } }
    return [];
  }
  /** Tutti i brani: Inno alla gioia per primo, poi il catalogo nell'ordine del file. */
  function catalog() { return [ODE_SONG, ...extraSongs().filter((s) => s.id !== 'ode')]; }
  function songById(id) { return catalog().find((s) => s.id === id) || null; }
  const meterOf = (song) => ({ beatsPerBar: song.beatsPerBar || 4, pickup: song.pickup || 0 });

  /** Brano pronto da suonare: testi (anche mirati) agganciati alle note, un carattere per nota. */
  function buildPiece(texts, song = ODE_SONG) {
    const tx = texts || song.phrases.map((p) => p.text);
    let start = 0;                   // battiti dall'inizio del brano: la frase sa dove cade nella battuta
    const phrases = song.phrases.map((p, i) => {
      const text = tx[i];
      if (typeof text !== 'string' || Array.from(text).length !== p.notes.length) throw new Error(`frase ${i + 1}: ${text && text.length} caratteri per ${p.notes.length} note`);
      const ph = { text, start, notes: p.notes.map((n, j) => ({ midi: n.midi, beats: n.beats, ch: text[j] })) };
      start += p.notes.reduce((a, n) => a + n.beats, 0);
      return ph;
    });
    const { id, title, composer, style, bpm, level, focus } = song;
    return { id, title, composer, style, bpm, level, focus, ...meterOf(song), phrases };
  }

  // ---------- Tempo ----------
  // Beethoven, finale della Nona (Allegro assai, tema «Freude»): minima = 80. Qui la pulsazione è la semiminima,
  // quindi 160. Fonte: M. Noorduin, «The metronome marks for Beethoven's Ninth Symphony in context»,
  // Early Music 49 (2021), 129-145, doi:10.1093/em/caab005.
  const BEETHOVEN_BPM = 160;
  const BPM_PRESETS = [{ bpm: 60 }, { bpm: 80 }, { bpm: 100 }, { bpm: BEETHOVEN_BPM, beethoven: true }];
  const BPM_CHOICES = BPM_PRESETS.map((p) => p.bpm);
  const BPM_MIN = 40, BPM_MAX = 200;
  /** Tempo scelto a mano: intero tra BPM_MIN e BPM_MAX; null se non è un numero. */
  function clampBpm(x) {
    const n = Number(x);
    if (x === '' || x === null || !Number.isFinite(n)) return null;
    return Math.max(BPM_MIN, Math.min(BPM_MAX, Math.round(n)));
  }

  /**
   * Guida del ritmo mentre si scrive: la nota appena suonata (durata scritta `beats`) dice quando cade la prossima.
   * Si parte dall'istante vero del tasto (`at`, ms): chi esita si riallinea da solo, non c'è una griglia da inseguire.
   */
  function cueAfter(at, beats, bpm) {
    const ms = beats * 60000 / bpm;
    return { from: at, due: at + ms, ms };
  }

  /** Anteprima: istanti e durate (secondi) delle note di una frase al tempo scelto. */
  function schedule(phrase, bpm = 60, meter = {}) {
    const beat = 60 / bpm;
    const m = { ...meter, start: meter.start !== undefined ? meter.start : phrase.start || 0 };
    let t = 0;
    return phrase.notes.map((n, i) => {
      const e = { ch: n.ch, midi: n.midi, t, dur: n.beats * beat, vel: expression(phrase.notes, i, m) };
      t += n.beats * beat;
      return e;
    });
  }
  /** Anteprima del brano dalla frase `from` alla fine, frasi una dopo l'altra; ogni evento sa la sua frase e posizione. */
  function schedulePiece(piece, bpm = 60, from = 0) {
    const out = [];
    let t0 = 0;
    piece.phrases.slice(from).forEach((ph, k) => {
      const ev = schedule(ph, bpm, { ...piece, start: ph.start });
      ev.forEach((e, i) => out.push({ ...e, t: t0 + e.t, phrase: from + k, i }));
      const last = ev.at(-1);
      t0 += last.t + last.dur;
    });
    return out;
  }

  // ---------- Fraseggio (indipendente dal timbro) ----------
  /**
   * Intensità (0..1) della nota i nella frase: arco della frase (cresce verso il centro, si posa alla fine),
   * accento leggero sul primo battito della battuta e un po' meno sul terzo, note brevi (crome) più leggere,
   * la seconda di due note uguali di seguito un filo più piano (Mi Mi d'apertura).
   */
  /** Posizione nella battuta (in quarti) della nota i: conta il punto del brano in cui comincia la frase e il levare. */
  function barOffset(beat, { beatsPerBar = 4, pickup = 0, start = 0 } = {}) {
    const bar = beatsPerBar;
    const x = (((start + beat - pickup) % bar) + bar) % bar;
    return Math.abs(x - bar) < 1e-6 ? 0 : Math.round(x * 1e6) / 1e6;
  }
  function barPos(piece, k, i) {
    const ph = piece.phrases[k];
    let beat = 0;
    for (let j = 0; j < i; j++) beat += ph.notes[j].beats;
    return barOffset(beat, { ...piece, start: ph.start });
  }
  function expression(notes, i, { beatsPerBar = 4, pickup = 0, start = 0 } = {}) {
    let beat = 0;
    for (let k = 0; k < i; k++) beat += notes[k].beats;
    const total = notes.reduce((s, n) => s + n.beats, 0);
    const x = beat / total;                                    // 0..1 lungo la frase
    let v = 0.5 + 0.14 * Math.sin(Math.PI * Math.min(1, x * 1.15));
    const bar = beatsPerBar;
    const inBar = barOffset(beat, { beatsPerBar, pickup, start });   // posizione nella battuta, levare compreso
    const on = (y) => Math.abs(inBar - y) < 1e-6;
    if (on(0)) v += 0.08; else if (bar === 4 && on(2)) v += 0.04;
    if (notes[i].beats < 1) v -= 0.06;
    if (i > 0 && notes[i - 1].midi === notes[i].midi) v -= 0.04;
    if (i === notes.length - 1) v -= 0.08;                     // fine frase posata
    return Math.round(Math.max(0.3, Math.min(0.8, v)) * 1000) / 1000;
  }

  // ---------- Sessione ----------
  class SuonaRun {
    constructor({ song = ODE_SONG, texts = null, now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()), target = null, only = null } = {}) {
      texts = texts || song.phrases.map((p) => p.text);
      this.song = song;
      this.piece = buildPiece(texts, song);
      if (only !== null && !(Number.isInteger(only) && only >= 0 && only < this.piece.phrases.length)) throw new Error(`frase ${only} inesistente`);
      this.texts = texts;
      this.target = target;          // lettera del giro mirato, se c'è
      this.only = only;              // indice della frase da suonare da sola; null = brano intero
      this.first = only === null ? 0 : only;
      this.last = only === null ? this.piece.phrases.length - 1 : only;
      this.now = now;
      this.phraseIndex = this.first;
      this.pos = 0;
      this.errors = 0;
      this.keystrokes = 0;
      this.keyErrors = {};
      this.letterSeen = {};
      this.begun = false;
      this.paused = false;
      this.held = false;             // in ascolto: si può ancora scrivere, ma il tempo suonato non corre
      this.done = false;
      this._acc = 0;
      this._since = null;
      this.onsets = [];              // istanti delle note giuste, per misurare il ritmo: { t, beats, gap }
      this._gap = true;              // il prossimo intervallo non conta (inizio, pausa, ascolto, errore)
    }
    get phrase() { return this.piece.phrases[this.phraseIndex]; }
    get expected() { return this.done ? null : this.phrase.text[this.pos]; }
    get note() { return this.done ? null : this.phrase.notes[this.pos]; }
    get state() { return this.done ? 'done' : !this.begun ? 'ready' : this.paused ? 'paused' : 'playing'; }
    get totalNotes() { return this.piece.phrases.slice(this.first, this.last + 1).reduce((s, p) => s + p.notes.length, 0); }
    get playedNotes() { if (this.done) return this.totalNotes; return this.piece.phrases.slice(this.first, this.phraseIndex).reduce((s, p) => s + p.notes.length, 0) + this.pos; }

    _running() { return this.begun && !this.paused && !this.held && !this.done; }
    _sync(fn) { if (this._running()) this._acc += this.now() - this._since; fn(); if (this._running()) this._since = this.now(); }
    activeMs() { return this._acc + (this._running() ? this.now() - this._since : 0); }
    begin() { this._sync(() => { this.begun = true; }); }
    pause() { this._sync(() => { this.paused = true; }); this._gap = true; }
    resume() { this._sync(() => { this.paused = false; }); }
    /** Ascolto in corso (true) o finito (false): il tempo dell'ascolto non conta nel tempo suonato. */
    hold(on) { this._sync(() => { this.held = !!on; }); if (on) this._gap = true; }

    /** result: ok (con la nota da suonare) | error | caps | ignored. Nessun avanzamento fuori da ok. */
    input(ch) {
      if (this.paused || this.done) return { result: 'ignored' };
      if (this.held) this.hold(false);       // scrivere chiude l'ascolto
      if (!this.begun) this.begin();
      const exp = this.expected;
      if (ch !== exp && ch.toLowerCase() === exp && ch !== ch.toLowerCase()) return { result: 'caps', expected: exp };
      this.keystrokes++;
      if (ch !== exp) {
        this._gap = true;
        this.errors++;
        this.keyErrors[exp] = (this.keyErrors[exp] || 0) + 1;
        return { result: 'error', expected: exp };
      }
      const note = { ...this.note, vel: expression(this.phrase.notes, this.pos, { ...this.piece, start: this.phrase.start }) };
      this.onsets.push({ t: this.now(), beats: note.beats, gap: this._gap });
      this._gap = false;
      this.letterSeen[exp] = (this.letterSeen[exp] || 0) + 1;
      this.pos++;
      let phraseDone = false;
      if (this.pos >= this.phrase.notes.length) {
        phraseDone = true;
        if (this.phraseIndex === this.last) this._sync(() => { this.done = true; });
        else { this.phraseIndex++; this.pos = 0; }
      }
      return { result: 'ok', char: exp, note, phraseDone, done: this.done };
    }

    /** Riepilogo; bpm = tempo scelto, solo per riferimento (il ritmo si misura dai tempi veri delle note). */
    summary({ bpm = null } = {}) {
      const ok = this.keystrokes - this.errors;
      return {
        song: this.song.id, bpm, rhythm: rhythmStats(this.onsets),
        accuracy: this.keystrokes ? Math.round((ok / this.keystrokes) * 1000) / 10 : 100,
        errors: this.errors, keyErrors: { ...this.keyErrors }, activeMs: this.activeMs(),
        notes: this.totalNotes, target: this.target, texts: this.texts, only: this.only,
        worst: worstLetter(this.keyErrors),
      };
    }
  }

  /** La lettera più sbagliata (lo spazio non conta: non c'è una frase "mirata" sullo spazio). */
  function worstLetter(keyErrors) {
    let best = null;
    for (const [ch, n] of Object.entries(keyErrors)) {
      if (ch === ' ' || !n) continue;
      if (!best || n > best.n || (n === best.n && ch < best.ch)) best = { ch, n };
    }
    return best;
  }

  /**
   * Ritmo dai tempi veri delle note (non dai tasti al minuto): ogni intervallo tra due note giuste vale la durata
   * scritta della prima. Tempo tenuto = mediana dei tempi equivalenti; regolarità = intervalli entro ±25% della durata
   * scritta a quel tempo. Non contano gli intervalli dopo una pausa, un ascolto o una stonatura.
   */
  function rhythmStats(onsets) {
    const iv = [];
    for (let i = 1; i < onsets.length; i++) {
      if (onsets[i].gap) continue;
      const ms = onsets[i].t - onsets[i - 1].t;
      if (ms > 0) iv.push({ ms, beats: onsets[i - 1].beats });
    }
    if (iv.length < 4) return null;
    const eq = iv.map((x) => x.beats * 60000 / x.ms).sort((a, b) => a - b);
    const m = eq.length >> 1;
    const tempo = eq.length % 2 ? eq[m] : (eq[m - 1] + eq[m]) / 2;
    const ok = iv.filter((x) => Math.abs(x.ms / (x.beats * 60000 / tempo) - 1) <= 0.25 + 1e-9).length;
    return { bpm: Math.round(tempo), steady: Math.round((100 * ok) / iv.length), intervals: iv.length };
  }

  /**
   * Proposta pratica a fine giro, mai un blocco: ripasso della lettera se si stona, tempo più alto o brano successivo
   * se il giro è pulito e regolare, altrimenti rifarlo. ctx: { bpm scelto, song }.
   */
  /** Ritmo misurato e credibile: almeno qualche intervallo valido e un tempo umano (fino a 300 battiti al minuto). */
  const RHYTHM_MAX = 300;
  const rhythmMeasurable = (r) => !!r && r.bpm <= RHYTHM_MAX;

  function nextSong(song) {
    const list = catalog();
    return list.filter((x) => x.id !== song.id && x.level >= song.level).sort((a, b) => a.level - b.level || list.indexOf(a) - list.indexOf(b))
      .find((x) => x.level > song.level) || list.find((x) => x.id !== song.id && x.level === song.level && list.indexOf(x) > list.indexOf(song)) || null;
  }

  function advice(s, { bpm, song }) {
    const r = s.rhythm;
    if (s.accuracy < 95 && s.worst) {
      return { kind: 'review', letter: s.worst.ch, text: `Ripassa la «${s.worst.ch}»: stessa melodia, parole piene di quella lettera.` };
    }
    if (s.accuracy < 95) return { kind: 'again', text: 'Le stonature sono solo sullo Spazio: rifallo con il pollice destro, senza fretta.' };
    const phrase = s.only !== null && s.only !== undefined;
    const next = phrase ? null : nextSong(song);
    // ritmo ignoto o fuori scala: si va avanti per precisione, senza dire nulla sul tempo
    if (!rhythmMeasurable(r)) {
      const why = r ? 'Il ritmo è troppo veloce per misurarlo' : 'Il ritmo non si è potuto misurare (poche note di seguito)';
      const tip = 'accendi la guida del ritmo per suonare le durate.';
      if (phrase) return { kind: 'whole', text: `Note tutte giuste. ${why}: ${tip} Poi prova il brano intero.` };
      if (next) return { kind: 'next', song: next.id, text: `Note tutte giuste. ${why}: ${tip} Oppure prova «${next.title}» (livello ${next.level} di 5).` };
      return { kind: 'again', text: `Note tutte giuste. ${why}: ${tip}` };
    }
    if (r.steady < 75) return { kind: 'again', text: `Rifallo a ${bpm}: le note giuste ci sono, prova a dare a ognuna la sua durata (regolarità ${r.steady}%).` };
    if (r.bpm < bpm * 0.9) return { kind: 'again', text: `Rifallo a ${bpm}: hai suonato a circa ${r.bpm} battiti al minuto, prova a tenere il tempo scelto.` };
    if (r.bpm > bpm * 1.15) return { kind: 'again', text: `Hai suonato a circa ${r.bpm} battiti al minuto, più veloce del tempo scelto (${bpm}). Rifallo seguendo la guida, oppure alza il tempo.` };
    if (phrase) return { kind: 'whole', text: `Frase pulita e a tempo. Ora prova il brano intero di «${song.title}».` };
    if (bpm < song.bpm) {
      const up = Math.min(song.bpm, bpm + 10);
      return { kind: 'faster', bpm: up, text: `Pulito e a tempo. Prossimo passo: ${up} battiti al minuto (il brano va a ${song.bpm}).` };
    }
    if (next) return { kind: 'next', song: next.id, text: `Pulito e a tempo pieno. Prova «${next.title}» (livello ${next.level} di 5).` };
    const up = Math.min(BPM_MAX, bpm + 10);
    return { kind: 'faster', bpm: up, text: `Pulito e a tempo pieno. Se vuoi, prova a ${up} battiti al minuto.` };
  }

  /** Lettere che si possono ripassare dopo un giro: quelle del brano e quelle del testo appena suonato. */
  function reviewLetters(song, texts = []) {
    return [...new Set([...lettersOf(song), ...texts.join('').replace(/ /g, '')])].sort();
  }

  /** Ambito di un giro: brano e frase (o brano intero). I confronti valgono solo dentro lo stesso ambito. */
  const scopeKey = (s) => `${s.song || 'ode'}/${s.only === null || s.only === undefined ? 'brano' : `frase-${s.only + 1}`}`;
  function previousOfScope(history, s) {
    const k = scopeKey(s);
    for (let i = history.length - 1; i >= 0; i--) if (scopeKey(history[i]) === k) return history[i];
    return null;
  }

  // ---------- Progressi (solo nel browser, solo dati aggregati) ----------
  // Per brano: migliore intonazione, miglior tempo misurato e regolare, giri completi, data dell'ultima prova;
  // in più il tempo scelto e l'ultimo brano. Nessun testo digitato, nessun dato verso la rete.
  const STORE_KEY = 'dieciDita.suona.v1';
  /** Data AAAA-MM-GG che esiste davvero (niente 99/99, niente 30 febbraio). */
  function validDay(x) {
    if (typeof x !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(x)) return false;
    const [y, m, d] = x.split('-').map(Number);
    const t = new Date(Date.UTC(y, m - 1, d));
    return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
  }
  const num = (x, lo, hi) => (typeof x === 'number' && Number.isFinite(x) && x >= lo && x <= hi ? x : null);
  function cleanEntry(e) {
    const o = e && typeof e === 'object' ? e : {};
    const runs = Number.isInteger(o.runs) && o.runs >= 0 ? o.runs : 0;
    if (!runs) return { bestAccuracy: null, bestTempo: null, runs: 0, last: null };   // nessun giro: nessun record
    const acc = num(o.bestAccuracy, 0, 100);
    // un miglior tempo vale solo con un'intonazione valida da record (≥95%), come quando lo si registra
    const tempo = acc !== null && acc >= 95 ? num(o.bestTempo, 1, RHYTHM_MAX) : null;
    return { bestAccuracy: acc, bestTempo: tempo, runs, last: validDay(o.last) ? o.last : null };
  }
  function cleanProgress(d) {
    const out = { v: 1, bpm: null, lastSong: null, songs: {} };
    if (!d || typeof d !== 'object' || Array.isArray(d) || d.v !== 1) return out;
    const b = num(d.bpm, BPM_MIN, BPM_MAX);
    out.bpm = b === null ? null : Math.round(b);
    out.lastSong = typeof d.lastSong === 'string' && d.lastSong ? d.lastSong : null;
    if (d.songs && typeof d.songs === 'object' && !Array.isArray(d.songs)) {
      for (const [id, e] of Object.entries(d.songs)) { const c = cleanEntry(e); if (id && c.runs) out.songs[id] = c; }
    }
    return out;
  }
  /**
   * Progressi nel browser. Ogni modifica rilegge lo storage e applica solo sé stessa ai dati aggiornati: un'altra
   * scheda aperta non perde giri altrui né fa tornare dati azzerati altrove. Se la lettura fallisce non si scrive.
   * Le modifiche non salvate (storage pieno o vietato) restano in coda in memoria e si riapplicano sopra ogni
   * rilettura finché la pagina è aperta; al primo salvataggio riuscito vanno nello storage tutte insieme.
   * `saved` dice se l'ultima modifica è stata salvata davvero.
   * Limite accettato: lettura e scrittura avvengono nello stesso passo sincrono ma non sono atomiche tra schede;
   * due schede che scrivono nello stesso istante possono ancora sovrascriversi (localStorage non ha transazioni).
   */
  class ProgressStore {
    /** storage: oggetto tipo localStorage, oppure null (prova o browser senza storage: si tiene tutto in memoria). */
    constructor(storage) {
      this.storage = storage || null;
      this.enabled = !!storage;
      this.saved = this.enabled;
      this._base = cleanProgress(null);   // ultimo stato letto dallo storage
      this._pending = [];                 // modifiche non ancora salvate, in ordine
      this.data = cleanProgress(null);
      this.reload();
    }
    /** Legge lo storage: { ok, data }. ok = false se la lettura lancia. */
    _read() {
      if (!this.storage) return { ok: false, data: null };
      let raw;
      try { raw = this.storage.getItem(STORE_KEY); } catch (e) { return { ok: false, data: null }; }
      let parsed = null;
      try { parsed = raw ? JSON.parse(raw) : null; } catch (e) { parsed = null; }
      return { ok: true, data: cleanProgress(parsed) };
    }
    /** Dati visibili = ultimo stato letto + modifiche in coda; restituisce l'esito dell'ultima modifica. */
    _replay() {
      const d = JSON.parse(JSON.stringify(this._base));
      let out;
      for (const op of this._pending) out = op(d);
      this.data = d;
      return out;
    }
    /** Rilegge (per esempio dopo un evento storage di un'altra scheda), senza perdere le modifiche non salvate. */
    reload() { const r = this._read(); if (r.ok) this._base = r.data; this._replay(); return r.ok; }
    get bpm() { return this.data.bpm; }
    get lastSong() { return this.data.lastSong; }
    song(id) { return this.data.songs[id] ? { ...this.data.songs[id] } : null; }
    /** Applica una modifica ai dati appena riletti (più quelle in coda) e prova a scrivere tutto. */
    _change(op) {
      const r = this._read();
      if (r.ok) this._base = r.data;
      this._pending.push(op);
      const out = this._replay();
      if (!this.storage || !r.ok) { this.saved = false; return out; }
      try {
        this.storage.setItem(STORE_KEY, JSON.stringify(this.data));
        this._base = JSON.parse(JSON.stringify(this.data));
        this._pending = [];
        this.saved = true;
      } catch (e) { this.saved = false; }
      return out;
    }
    setBpm(b) { this._change((d) => { d.bpm = clampBpm(b); }); }
    setLastSong(id) { this._change((d) => { d.lastSong = id; }); }
    /**
     * Registra un giro. Brano e tempo attivi si ricordano sempre (anche dopo un azzeramento); come giro del brano
     * contano solo quelli interi, ripassi mirati compresi (stessa melodia), non le frasi da sole. Il tempo vale come
     * record solo se misurabile, regolare (≥75%) e con intonazione ≥95%. Restituisce { prev, entry, first, records, saved } o null.
     */
    record(s, day, { bpm = null } = {}) {
      const out = this._change((d) => {
        d.lastSong = s.song;
        if (bpm !== null) d.bpm = clampBpm(bpm);
        if (s.only !== null && s.only !== undefined) return null;
        const prev = cleanEntry(d.songs[s.song]);
        const e = { ...prev, runs: prev.runs + 1, last: validDay(day) ? day : null };
        const records = { accuracy: false, tempo: false };
        if (e.bestAccuracy === null || s.accuracy > e.bestAccuracy) {
          records.accuracy = prev.bestAccuracy !== null;
          e.bestAccuracy = s.accuracy;
        }
        const r = s.rhythm;
        if (rhythmMeasurable(r) && r.steady >= 75 && s.accuracy >= 95 && (e.bestTempo === null || r.bpm > e.bestTempo)) {
          records.tempo = prev.bestTempo !== null;
          e.bestTempo = r.bpm;
        }
        d.songs[s.song] = e;
        return { prev, entry: { ...e }, first: prev.runs === 0, records };
      });
      if (out) out.saved = this.saved;     // l'esito del salvataggio accompagna il giro
      return out;
    }
    /** Azzera tutto. true solo se i dati sono davvero spariti dallo storage (o non c'era storage). */
    reset() {
      if (this.storage) {
        try { this.storage.removeItem(STORE_KEY); } catch (e) { this.reload(); return false; }
        this.saved = true;
      }
      this._base = cleanProgress(null);
      this._pending = [];
      this.data = cleanProgress(null);
      return true;
    }
  }
  const plural = (n, one, many) => (n === 1 ? `1 ${one}` : `${n} ${many}`);
  /** Confronto tra due giri: quello mirato contro il precedente, sulla stessa lettera. */
  function compareText(prev, cur) {
    if (!prev) return '';
    const L = cur.target;
    if (L) {
      const a = prev.keyErrors[L] || 0, b = cur.keyErrors[L] || 0;
      const head = `Sulla «${L}»: ${plural(a, 'stonatura', 'stonature')} prima, ${plural(b, 'stonatura', 'stonature')} adesso.`;
      return `${head} Intonazione dal ${fmtPct(prev.accuracy)} al ${fmtPct(cur.accuracy)}.`;
    }
    return `Intonazione dal ${fmtPct(prev.accuracy)} al ${fmtPct(cur.accuracy)}.`;
  }
  const fmtPct = (x) => `${String(x).replace('.', ',')}%`;
  const fmtTime = (ms) => { const s = Math.round(ms / 1000); return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`; };

  const NOTE_NAMES = ['Do', 'Do♯', 'Re', 'Re♯', 'Mi', 'Fa', 'Fa♯', 'Sol', 'Sol♯', 'La', 'La♯', 'Si'];
  const noteName = (midi) => NOTE_NAMES[((midi % 12) + 12) % 12];

  const api = {
    PHRASE_SIZES, RHYTHM, expression, BASE_TEXTS, WORDS, BPM_CHOICES, BPM_PRESETS, BEETHOVEN_BPM, BPM_MIN, BPM_MAX, clampBpm,
    cueAfter, scopeKey, previousOfScope, score, catalog, songById, schedulePiece, lettersOf, rhythmStats, advice, ODE_SONG,
    barPos, rhythmMeasurable, reviewLetters, RHYTHM_MAX, STORE_KEY, ProgressStore, validDay, buildPiece, schedule, compose, targetedTexts,
    SuonaRun, worstLetter, compareText, fmtPct, fmtTime, noteName,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.DDSuona = Object.assign(root.DDSuona || {}, api);
})(typeof globalThis !== 'undefined' ? globalThis : this);
