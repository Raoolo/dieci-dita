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
  /** Layout di tastiera (js/layouts.js): nel browser da window.DD, in Node con require. */
  const KB = (root.DD && root.DD.LAYOUTS) ? root.DD : (typeof require === 'function' ? require('../layouts.js') : null);
  /** Misure di difficoltà e velocità (js/suona/metrics.js): nel browser caricate prima, in Node con require. */
  const MX = () => (root.DDSuona && root.DDSuona.metrics ? root.DDSuona : (typeof require === 'function' ? require('./metrics.js') : null));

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
    // tappa del percorso: solo parole fatte di lettere già introdotte (più quelle dello studio stesso)
    const allowed = typeof song.letters === 'string' && song.letters ? new Set(song.letters) : null;
    const fits = (w) => !allowed || Array.from(w).every((c) => allowed.has(c));
    const own = allowed ? song.phrases.flatMap((p) => p.text.split(' ')) : [];
    const vocab = [...new Set([...WORDS, ...MORE_WORDS, ...own])].filter(fits);
    const cache = new Map();          // brani lunghi: stessa lunghezza, stesso calcolo (le parole usate cambiano poco)
    return song.phrases.map((p) => {
      const n = p.notes.length;
      const want = Math.max(1, Math.ceil(n / 7));
      let t = compose(n, ch, used, { vocab, drill: [] });
      if (!t || count(t, ch) < want) t = compose(n, ch, used, { vocab, drill: drills(ch) }) || t;
      if (!t) t = cache.get(n) || compose(n, ch, new Set(), { vocab, drill: drills(ch) });   // vocabolario finito: si ripete
      if (!t) t = fallbackText(n, ch);
      cache.set(n, t);
      t.split(' ').forEach((w) => used.add(w));
      return t;
    });
  }
  /** Ultima risorsa per frasi cortissime o strane: la lettera ripetuta a gruppi, lunghezza esatta, mai spazio ai bordi. */
  function fallbackText(n, ch) {
    const out = [];
    for (let i = 0; i < n; i++) out.push(i % 4 === 3 && i < n - 1 ? ' ' : ch);
    return out.join('');
  }
  /** Lettere che si possono ripassare: a-z (le maiuscole contano come la loro minuscola), in ordine alfabetico. */
  const reviewable = (c) => /^[a-z]$/.test(c);
  function lettersOf(song) {
    return [...new Set(Array.from(song.phrases.map((p) => p.text).join('').toLowerCase()).filter(reviewable))].sort();
  }

  // ---------- Brani ----------
  // L'Inno alla gioia resta il brano di partenza; gli altri arrivano da js/suona/songs.js (solo dati), se c'è.
  const ODE_SONG = (() => {
    const sc = score();
    return {
      id: 'ode', title: sc.title, composer: sc.composer, style: 'classica', bpm: 160, level: 2,
      focus: 'Fila di casa con E, R, I, O e M: parole vere su una melodia che conosci',
      beatsPerBar: 4, pickup: 0,
      // testo di Schiller non incluso (scelta del catalogo): il perché si mostra sull'interruttore del testo
      lyricsWhy: 'testo originale in tedesco, non adatto alla tastiera',
      phrases: sc.phrases.map((notes, i) => ({ text: BASE_TEXTS[i], notes: notes.map((n) => ({ midi: n.midi, beats: n.beats })) })),
    };
  })();
  function extraSongs() {
    if (root.DDSuona && Array.isArray(root.DDSuona.SONGS)) return root.DDSuona.SONGS;
    if (typeof require === 'function') { try { return require('./songs.js').SONGS; } catch (e) { /* catalogo assente */ } }
    return [];
  }
  /** Perché un brano del catalogo non si può usare (null = va bene). Un brano rotto si salta, non blocca la pagina. */
  function songProblem(g) {
    if (!g || typeof g !== 'object' || typeof g.id !== 'string' || !g.id) return 'brano senza id';
    if (!Array.isArray(g.phrases) || !g.phrases.length) return `${g.id}: nessuna frase`;
    if (!(Number(g.bpm) > 0)) return `${g.id}: tempo mancante`;
    for (let i = 0; i < g.phrases.length; i++) {
      const p = g.phrases[i];
      if (!p || typeof p.text !== 'string' || !Array.isArray(p.notes) || !p.notes.length) return `${g.id} frase ${i + 1}: testo o note mancanti`;
      if (Array.from(p.text).length !== p.notes.length) return `${g.id} frase ${i + 1}: ${Array.from(p.text).length} caratteri per ${p.notes.length} note`;
      if (p.notes.some((n) => !n || !Number.isFinite(n.midi) || !(n.beats > 0))) return `${g.id} frase ${i + 1}: nota non valida`;
    }
    return null;
  }
  const warned = new Set();
  /** Tutti i brani: Inno alla gioia per primo, poi il catalogo nell'ordine del file (i brani rotti restano fuori). */
  function catalog() {
    return [ODE_SONG, ...extraSongs().filter((s) => {
      const why = songProblem(s);
      if (why && !warned.has(why)) { warned.add(why); if (typeof console !== 'undefined') console.warn('Suona: brano scartato, ' + why); }
      return !why && s.id !== 'ode';
    })];
  }
  /** Livello più alto del catalogo (almeno 5): «livello 3 di 7». */
  function maxLevel() { return Math.max(5, ...catalog().map((g) => g.level || 1)); }
  function songById(id) { return catalog().find((s) => s.id === id) || null; }
  /** Brano della prima visita: la prima tappa del percorso, sulla fila di casa e lenta. */
  const DEFAULT_SONG = 'passi';
  const defaultSong = () => songById(DEFAULT_SONG) || catalog()[0];
  /** Generi del catalogo, nell'ordine dei filtri; `stage` = palco grafico del genere. */
  const GENRES = [
    { id: 'classica', label: 'Classica', stage: 'classica' },
    { id: 'pop', label: 'Pop', stage: 'pop' },
    { id: 'elettronica', label: 'Elettronica', stage: 'elettronica' },
    { id: 'popolare italiana', label: 'Popolare italiana', stage: 'popolare' },
  ];
  const genreOf = (song) => GENRES.find((g) => g.id === song.style) || GENRES[0];
  /**
   * Percorso del catalogo: «Per cominciare» (livelli 1-2), «Sfide» (livello 5 in su: tutta la tastiera o brani
   * lunghi e veloci), «Melodie note» il resto. Dentro ogni gruppo: livello, poi velocità al tempo del brano.
   */
  const GROUPS = [
    { id: 'percorso', label: 'Percorso' },
    { id: 'inizio', label: 'Per cominciare' },
    { id: 'note', label: 'Melodie note' },
    { id: 'sfide', label: 'Sfide' },
  ];
  const groupOf = (song) => (stageOf(song.id) ? 'percorso' : song.level <= 2 ? 'inizio' : song.level >= 5 ? 'sfide' : 'note');
  /** Brani di un gruppo (e di un genere, se dato), nell'ordine del percorso. Le tappe del percorso stanno solo lì. */
  function catalogGroup(group, genre = null) {
    const cat = catalog();
    if (group === 'percorso') return pathStages().map((st) => st.song).filter((g) => !genre || g.style === genre);
    return cat.filter((g) => groupOf(g) === group && (!genre || g.style === genre))
      .map((g) => ({ g, w: wpmAt(g, g.bpm) }))
      .sort((a, b) => a.g.level - b.g.level || a.w - b.w || cat.indexOf(a.g) - cat.indexOf(b.g))
      .map((x) => x.g);
  }
  const meterOf = (song) => ({ beatsPerBar: song.beatsPerBar || 4, pickup: song.pickup || 0 });

  // ---------- Percorso a tappe (dati in js/suona/percorso.js) ----------
  function percorso() {
    if (root.DDSuona && root.DDSuona.PERCORSO) return root.DDSuona.PERCORSO;
    if (typeof require === 'function') { try { return require('./percorso.js'); } catch (e) { /* percorso assente */ } }
    return null;
  }
  /** La tappa di un brano ({ id, n, group, groupLabel, newLetters, letters, review }) o null. */
  function stageOf(id) { const P = percorso(); return P ? P.stageOf(id) : null; }
  /** Tappe con il loro brano, nell'ordine (le tappe senza brano nel catalogo si saltano). */
  function pathStages() {
    const P = percorso();
    if (!P) return [];
    return P.PATH.map((st) => ({ ...st, song: songById(st.id) })).filter((st) => st.song);
  }
  /**
   * Tappa fatta: voce della mappa `stages` di ProgressStore, scritta solo da un giro che supera la tappa (stagePassed).
   * Mai dedotta dai record musicali del brano: quelli contano anche i giri mirati, che non usano le lettere nuove.
   */
  const stageDone = (e) => !!e;
  /**
   * Stato del percorso dalle tappe superate (mappa id -> { last } di ProgressStore.data.stages): [{ ...tappa, song, status, entry }],
   * status 'fatto' | 'consigliato' (la prima tappa non fatta) | 'da fare'. Tutto resta aperto: è solo un consiglio.
   */
  function pathStatus(songs = {}) {
    let rec = false;
    return pathStages().map((st) => {
      const e = songs[st.id] || null;
      const done = stageDone(e);
      const status = done ? 'fatto' : !rec ? 'consigliato' : 'da fare';
      if (!done && !rec) rec = true;
      return { ...st, status, entry: e };
    });
  }
  /** La tappa dopo quella del brano (null se è l'ultima o il brano non è nel percorso). */
  function nextStage(id, layoutId = null) {
    const list = pathStages();
    const i = list.findIndex((st) => st.id === id);
    if (i < 0) return null;
    return list.slice(i + 1).find((st) => !layoutId || availability(st.song, layoutId).ok) || null;
  }
  /** «nuove: r o» / «ripasso» per una tappa. */
  const stageLetters = (st) => (st && st.newLetters ? `nuove: ${st.newLetters.split('').join(' ')}` : 'ripasso');

  // ---------- Testo della canzone ----------
  /**
   * Pezzi di testo di una frase cantata, uno per nota: la sillaba con quello che la segue fino alla sillaba dopo
   * (punteggiatura e lo Spazio tra le parole). La prima lettera di ogni pezzo suona la nota, le altre si scrivono in
   * silenzio. null se sillabe e testo non combaciano (sillaba mancante, testo avanzato, numero di note diverso).
   */
  function lyricChunks(lp, nNotes) {
    if (!lp || typeof lp.text !== 'string' || !Array.isArray(lp.syllables) || lp.syllables.length !== nNotes) return null;
    const starts = [];
    let pos = 0;
    for (const syl of lp.syllables) {
      if (typeof syl !== 'string' || !syl) return null;
      const at = lp.text.indexOf(syl, pos);
      if (at < 0 || (starts.length && lp.text.slice(pos, at).trim().replace(/[^\p{L}\p{N}]/gu, '') !== '')) return null;
      if (!starts.length && at !== 0) return null;
      starts.push(at);
      pos = at + syl.length;
    }
    if (lp.text.slice(pos).replace(/[^\p{L}\p{N}]/gu, '') !== '') return null;
    return starts.map((a, i) => lp.text.slice(a, i + 1 < starts.length ? starts[i + 1] : lp.text.length));
  }
  /** Perché la modalità testo non c'è per questo brano ('' = c'è). */
  function lyricsProblem(song) {
    const L = song && song.lyrics;
    if (!L) return song && typeof song.lyricsWhy === 'string' ? song.lyricsWhy : 'brano strumentale';
    if (!Array.isArray(L.phrases) || L.phrases.length !== song.phrases.length) return 'testo non allineato alle frasi';
    for (let k = 0; k < song.phrases.length; k++) if (!lyricChunks(L.phrases[k], song.phrases[k].notes.length)) return `testo non allineato alla frase ${k + 1}`;
    return '';
  }
  const hasLyrics = (song) => !lyricsProblem(song);
  /** Testi da scrivere in modalità testo, una frase cantata per frase musicale. */
  const lyricTexts = (song) => song.lyrics.phrases.map((p) => p.text);

  // ---------- Respiri ----------
  /**
   * Campo `rest` di una nota (battiti): l'ultima parte di `beats` è silenzio, un respiro senza tasto. La nota suona per
   * `beats - rest`, la successiva cade comunque dopo `beats`. Valido solo se 0 < rest < beats; altrimenti si ignora.
   */
  const restOf = (n) => (n && n.rest > 0 && n.rest < n.beats ? n.rest : 0);
  /** Battiti in cui la nota suona davvero (senza il respiro). */
  const soundBeats = (n) => n.beats - restOf(n);
  /** Copia il respiro sulla nota costruita solo se c'è: le note dei brani senza respiri restano identiche. */
  function withRest(out, n) { const r = restOf(n); if (r) out.rest = r; return out; }

  /**
   * Brano pronto da suonare: testi (anche mirati) agganciati alle note, un carattere per nota.
   * lyrics = true: si scrive il testo della canzone, ogni nota ha il suo pezzo (`chars`) e suona alla prima lettera.
   */
  function buildPiece(texts, song = ODE_SONG, { lyrics = false } = {}) {
    if (lyrics) {
      if (lyricsProblem(song)) throw new Error(`${song.id}: ${lyricsProblem(song)}`);
      let start = 0;
      const phrases = song.phrases.map((p, i) => {
        const lp = song.lyrics.phrases[i];
        const chunks = lyricChunks(lp, p.notes.length);
        const ph = { text: lp.text, start, notes: p.notes.map((n, j) => withRest({ midi: n.midi, beats: n.beats, ch: Array.from(chunks[j])[0], chars: Array.from(chunks[j]) }, n)) };
        start += p.notes.reduce((a, n) => a + n.beats, 0);
        return ph;
      });
      const { id, title, composer, style, bpm, level, focus } = song;
      return { id, title, composer, style, bpm, level, focus, ...meterOf(song), phrases, lyrics: true };
    }
    const tx = texts || song.phrases.map((p) => p.text);
    let start = 0;                   // battiti dall'inizio del brano: la frase sa dove cade nella battuta
    const phrases = song.phrases.map((p, i) => {
      const text = tx[i];
      const chars = typeof text === 'string' ? Array.from(text) : null;
      if (!chars || chars.length !== p.notes.length) throw new Error(`frase ${i + 1}: ${chars && chars.length} caratteri per ${p.notes.length} note`);
      const ph = { text, start, notes: p.notes.map((n, j) => withRest({ midi: n.midi, beats: n.beats, ch: chars[j] }, n)) };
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
  // Limiti assoluti del tempo in battiti. Il vero minimo di un brano è in note al secondo (minBpm), non in battiti:
  // un brano a sedicesimi può scendere molto sotto i 40 battiti senza sfaldarsi.
  const BPM_MIN = 10, BPM_MAX = 200;
  const MIN_NOTES_PER_SEC = 0.8;     // uguale a DDSuona.MIN_NOTES_PER_SEC di metrics.js (un test lo controlla)
  /** Battiti totali e note di un brano. */
  const sizeOf = (song) => song.phrases.reduce((a, p) => ({ beats: a.beats + p.notes.reduce((s, n) => s + n.beats, 0), notes: a.notes + p.notes.length }), { beats: 0, notes: 0 });
  /**
   * Tempo minimo del brano: quello che dà in media MIN_NOTES_PER_SEC note al secondo. Un brano già più lento di così
   * al suo tempo non si rallenta (minimo = tempo del brano).
   */
  function minBpm(song) {
    const { beats, notes } = sizeOf(song);
    if (!notes || !beats) return BPM_MIN;
    const b = Math.ceil((MIN_NOTES_PER_SEC * 60 * beats) / notes - 1e-9);
    return Math.max(BPM_MIN, Math.min(Math.round(song.bpm), b));
  }
  /** Tempo scelto a mano: intero tra il minimo (del brano, se c'è) e BPM_MAX; null se non è un numero. */
  function clampBpm(x, song = null) {
    const n = Number(x);
    if (x === '' || x === null || !Number.isFinite(n)) return null;
    return Math.max(song ? minBpm(song) : BPM_MIN, Math.min(BPM_MAX, Math.round(n)));
  }
  // Il tempo si sceglie in percentuale del tempo del brano (così cambiando brano resta coerente): 50, 75, 100%.
  const PCT_PRESETS = [50, 75, 100];
  const PCT_MIN = 10, PCT_MAX = 400;
  /** Percentuale valida (una cifra decimale) o null. */
  function clampPct(x) {
    const n = Number(x);
    if (x === '' || x === null || x === undefined || !Number.isFinite(n)) return null;
    return Math.round(Math.max(PCT_MIN, Math.min(PCT_MAX, n)) * 10) / 10;
  }
  /** Battiti al minuto per una percentuale del tempo del brano, sempre tra il minimo del brano e BPM_MAX. */
  const bpmForPct = (song, pct) => clampBpm((song.bpm * (clampPct(pct) || 100)) / 100, song);
  /** Percentuale più bassa che il brano permette (il suo minimo in note al secondo). */
  const minPct = (song) => Math.ceil((minBpm(song) / song.bpm) * 100 - 1e-9);
  /**
   * Tempo consigliato per iniziare, in percentuale del tempo del brano (passi di 5): quello scritto nel catalogo o,
   * se manca, quello calcolato da metrics.js. Mai sotto il minimo del brano.
   */
  function recommendedPct(song) {
    let p = Number.isFinite(song.recommendedPct) ? song.recommendedPct : null;
    if (p === null) { const m = MX(); p = m ? m.metrics(song).recommendedPct : 100; }
    return Math.max(p, minPct(song));
  }
  /** Parole al minuto (5 battute = 1 parola) richieste dal brano a quel tempo; col testo della canzone più lettere. */
  function wpmAt(song, bpm, { lyrics = false } = {}) {
    const m = MX();
    if (m) return m.metrics(song, { bpm, lyrics: lyrics && !!song.lyrics }).wpm;
    const { beats, notes } = sizeOf(song);
    return Math.round(((notes / ((beats * 60) / bpm)) * 60) / 5 * 10) / 10;
  }
  /** Percentuale del tempo del brano che corrisponde a un tempo in battiti (una cifra decimale). */
  const pctOf = (song, bpm) => Math.round((bpm / song.bpm) * 1000) / 10;
  /**
   * Limiti della percentuale per campo e cursore: dal minimo del brano (minBpm) ai 200 battiti, in interi.
   * Il massimo arrotondato come la percentuale mostrata; un test controlla su tutto il catalogo che diano minimo e 200 battiti.
   */
  const pctRange = (song) => ({
    lo: Math.max(PCT_MIN, Math.floor(pctOf(song, minBpm(song)))),   // per difetto: arrotondato potrebbe dare un battito in più
    hi: Math.min(PCT_MAX, Math.round(pctOf(song, BPM_MAX))),
  });
  const fmtPctTempo = (p) => `${String(Math.round(p)).replace('.', ',')}%`;

  // ---------- Linea del tempo e scorrimento ----------
  /**
   * Note in fila dalla frase `first` all'ultima `last`: { phrase, i, beat (inizio, dal primo), beats, ch, midi }.
   * Serve allo spartito che scorre: una sola striscia per il brano intero, anche lungo.
   */
  function timeline(piece, first = 0, last = piece.phrases.length - 1) {
    const out = [];
    let beat = 0;
    for (let k = first; k <= last; k++) {
      piece.phrases[k].notes.forEach((n, i) => { const e = { phrase: k, i, beat, beats: n.beats, ch: n.ch, midi: n.midi }; if (n.chars) e.chars = n.chars; if (restOf(n)) e.rest = restOf(n); out.push(e); beat += n.beats; });
    }
    return out;
  }
  /**
   * Striscia dello spartito in pixel: la distanza tra due lettere è proporzionale alla durata scritta della nota
   * (passaggio veloce = fitto, lento = largo). L'unità per battito si allarga quanto serve perché la nota più corta
   * del brano (`shortest`) resti leggibile (minimo `MIN` passi), le note lunghe si fermano a `MAX` passi; tra due
   * frasi c'è un respiro in più. `bars` = lunghezza della barretta sotto ogni lettera (durata, stile piano roll).
   */
  const STRIP = { MIN: 0.62, MAX: 3.2, PHRASE: 0.45, PAD: 0.16, EVEN: 1.05, REST: 0.8 };
  /** Durata più frequente del brano (battiti): nel passo regolare è la barretta a metà. */
  function commonBeats(tl) {
    const c = new Map();
    for (const n of tl) c.set(n.beats, (c.get(n.beats) || 0) + 1);
    let best = 1, k = 0;
    for (const [b, m] of c) if (m > k || (m === k && b < best)) { best = b; k = m; }
    return best;
  }
  /**
   * Passo regolare (uniform, il gioco normale): ogni lettera occupa lo stesso spazio (EVEN passi), così il testo si
   * legge bene; la durata si vede solo nella barretta sotto la lettera (metà per la durata più frequente del brano,
   * piena dal doppio in su, mai sotto un quinto) e nel cerchio che si stringe. Lo scorrimento resta a tempo perché la
   * posizione dentro ogni nota va in proporzione ai battiti: cambia la velocità, non la distanza.
   */
  function stripLayout(tl, step, shortest = Math.min(...tl.map((n) => n.beats)), minW = null, { uniform = false } = {}) {
    if (uniform) {
      const ref = commonBeats(tl);
      let x = 0;
      const xs = [], gaps = [], bars = [], rests = [];
      tl.forEach((n, j) => {
        if (j > 0 && n.i === 0) x += step * STRIP.PHRASE;
        const lo = step * STRIP.EVEN;
        const base = minW && minW[j] > lo ? minW[j] : lo;
        // respiro: uno spazio in più dopo la lettera, con la sua zona (la lettera non si stringe)
        const g = n.rest ? base + step * STRIP.REST : base;
        const full = base - step * STRIP.PAD;
        const k = Math.max(0.2, Math.min(1, (n.beats - (n.rest || 0)) / (2 * ref)));
        const bar = Math.max(3, full * k);
        if (n.rest) rests[j] = { x: base - step * 0.1, w: step * (STRIP.REST - 0.06) };
        xs.push(x); gaps.push(g); bars.push(bar);
        x += g;
      });
      // travatura (come sullo spartito): sotto le note più corte della durata più frequente una linea (due fino a un
      // quarto di quella durata) che unisce le note corte vicine della stessa frase. Così le note fitte si vedono a
      // gruppi anche con il passo regolare, dove la distanza tra le lettere è sempre la stessa.
      const beams = [];
      const lines = (n) => (n.beats - (n.rest || 0) <= ref / 4 + 1e-9 ? 2 : n.beats < ref - 1e-9 ? 1 : 0);
      tl.forEach((n, j) => {
        const c = lines(n);
        if (!c) return;
        const nx = tl[j + 1];
        const joined = nx && nx.i !== 0 && !n.rest && lines(nx) > 0;
        beams[j] = { n: c, w: joined ? gaps[j] : bars[j] };
      });
      return { xs, gaps, bars, rests, beams, end: x, unit: step, uniform: true };
    }
    const unit = Math.max(step, (STRIP.MIN * step) / (shortest > 0 && Number.isFinite(shortest) ? shortest : 1));
    const lo = STRIP.MIN * step, hi = STRIP.MAX * step;
    let x = 0;
    const xs = [], gaps = [], bars = [], rests = [];
    tl.forEach((n, j) => {
      if (j > 0 && n.i === 0) x += step * STRIP.PHRASE;
      // minW[j]: spazio minimo per scrivere la sillaba (testo della canzone); vince anche sul tetto delle note lunghe
      const w = minW && minW[j] > lo ? minW[j] : lo;
      const g = Math.max(w, Math.min(Math.max(hi, w), n.beats * unit));
      // respiro: la barretta copre solo la parte che suona, il resto della distanza è silenzio
      const full = g - step * STRIP.PAD;
      const bar = Math.max(3, n.rest ? (full * (n.beats - n.rest)) / n.beats : full);
      if (n.rest) rests[j] = { x: bar + step * 0.06, w: Math.max(step * 0.3, full - bar - step * 0.06) };
      xs.push(x); gaps.push(g); bars.push(bar);
      x += g;
    });
    return { xs, gaps, bars, rests, end: x, unit };
  }
  /**
   * Passaggi più fitti: indici della striscia dove le note si accorciano e la densità (note per battito) delle prossime
   * DENSE.AHEAD note è almeno DENSE.RATIO volte quella delle DENSE.BEHIND note prima. Una sola nota corta in mezzo ai
   * quarti non conta (servono almeno due note corte di fila); un passaggio lungo si segnala una volta sola.
   * Servono al preavviso sulla striscia («più fitto») e alla riga di stato.
   */
  const DENSE = { RATIO: 1.5, AHEAD: 4, BEHIND: 4 };
  function densePassages(tl) {
    const out = [];
    const avg = (a) => a.reduce((s, n) => s + n.beats, 0) / a.length;
    let until = -1;
    for (let j = 1; j < tl.length; j++) {
      if (j <= until) continue;
      const prev = tl.slice(Math.max(0, j - DENSE.BEHIND), j), next = tl.slice(j, j + DENSE.AHEAD);
      if (prev.length < 2 || next.length < 2) continue;
      if (!(tl[j].beats < tl[j - 1].beats - 1e-9) || !(tl[j + 1].beats <= tl[j].beats + 1e-9)) continue;
      if (avg(prev) / avg(next) < DENSE.RATIO - 1e-9) continue;
      out.push(j);
      until = denseEnd(tl, j);
    }
    return out;
  }
  /** Fine di un passaggio fitto che comincia in j: finché le note restano corte come la prima. */
  function denseEnd(tl, j) {
    let end = j;
    while (end + 1 < tl.length && tl[end + 1].beats <= tl[j].beats + 1e-9) end++;
    return end;
  }
  /**
   * Passaggi fitti come intervalli { start, end } di indici della striscia del giro (frasi first..last). Si calcolano
   * sul brano intero e si proiettano nel giro: una frase che comincia con le crome (o a metà di un passaggio) ha il
   * passaggio dalla prima nota, anche se dentro la sola frase non c'è un cambio di densità da vedere.
   */
  function denseRanges(piece, first = 0, last = piece.phrases.length - 1) {
    const whole = timeline(piece);
    let off = 0;
    for (let k = 0; k < first; k++) off += piece.phrases[k].notes.length;
    const len = timeline(piece, first, last).length;
    return densePassages(whole)
      .map((j) => ({ start: Math.max(0, j - off), end: Math.min(len - 1, denseEnd(whole, j) - off) }))
      .filter((x) => x.end >= 0 && x.start < len && x.start <= x.end);
  }
  /** Passaggio fitto che contiene la nota j della striscia (null se nessuno). */
  const denseAt = (ranges, j) => ranges.find((x) => j >= x.start && j <= x.end) || null;

  /** Nota più corta di un brano, in battiti: decide la scala della striscia (uguale per il brano intero e le frasi). */
  const shortestBeats = (piece) => Math.min(...piece.phrases.flatMap((p) => p.notes.map((n) => n.beats)));

  /**
   * Scorrimento in attesa: dopo il tasto giusto della nota k (all'istante `at`, ms) la posizione corre al tempo scelto
   * verso l'inizio della nota successiva e lì si ferma finché non arriva il tasto giusto (mai note automatiche).
   * Restituisce { beat, approach (1 appena suonato → 0 al momento giusto), due }.
   */
  function followAt({ fromBeat, toBeat, at, bpm }, now) {
    const span = Math.max(1e-9, toBeat - fromBeat);
    const run = Math.max(0, now - at) * bpm / 60000;
    const beat = Math.min(toBeat, fromBeat + run);
    return { beat, approach: Math.max(0, (toBeat - beat) / span), due: beat >= toBeat - 1e-9 };
  }
  /**
   * Attesa dello scorrimento: il tasto arriva oltre la durata scritta + 1 battito. Si misura sempre al tempo misurato
   * (`measureBpm`, il tempo seguito o quello fisso), mai al tempo ridotto dello scorrimento sui passaggi fitti: così
   * attese, regolarità e record non dipendono dal tetto. Senza `measureBpm` vale il tempo dell'ancora.
   */
  function scrollWait(anchor, now) {
    const b = anchor.measureBpm > 0 ? anchor.measureBpm : anchor.bpm;
    const due = anchor.at + ((anchor.toBeat - anchor.fromBeat) * 60000) / b;
    return now - due > 60000 / b;
  }

  // ---------- Tempo che segue chi suona («Segue te») ----------
  /**
   * Modalità predefinita del tempo: si parte dal tempo consigliato e lo scorrimento insegue la velocità vera di chi
   * suona. Ogni intervallo tra due note giuste dà un tempo equivalente (durata scritta della prima nota / tempo vero);
   * l'obiettivo è la mediana degli ultimi WINDOW intervalli validi e il tempo ci si avvicina di GAIN alla volta, mai
   * più di UP (in su) o DOWN (in giù) punti percentuali del brano per nota: niente scatti, e si rallenta più piano di
   * quanto si acceleri. Non contano gli intervalli dopo una stonatura, una pausa, un ascolto, un'attesa lunga o un salto
   * (gap), né quelli che attraversano un respiro. Dopo una stonatura il tempo non sale per CALM note giuste: gli errori
   * non accelerano mai. Limiti: il minimo del brano (0,8 note al secondo) e il 200% del brano (al massimo 200 battiti).
   * Il tempo può scendere sotto il tempo di partenza solo fino al minimo del brano.
   * Attese dello scorrimento (wait: il tasto è arrivato oltre la durata scritta + 1 battito): non entrano nella mediana,
   * ma pesano. Se nella finestra c'è un'attesa il tempo non sale (lo scorrimento ha dovuto aspettarti); se ce ne sono
   * almeno WAITS l'obiettivo diventa il ritmo vero della finestra (battiti / tempo, attese comprese), così chi suona a
   * raffiche e poi si ferma va verso la sua velocità sostenuta e non verso quella delle raffiche.
   * Regolarità (steady): quota di intervalli entro ±25% della mediana della finestra; le attese contano come irregolari.
   */
  /*
   * Scorrimento che non corre (LEAD): il tempo dello scorrimento per la prossima nota non chiede mai più note al
   * secondo di quelle dimostrate di recente (`rate`) più il 15%. Sui passaggi fitti (crome dopo i quarti) il tempo in
   * battiti cala per quel passaggio e le note al secondo restano continue; finito il passaggio torna al tempo seguito.
   * Il tetto vale solo per lo scorrimento: il tempo misurato (value), il riepilogo e i record non cambiano.
   */
  /*
   * Nel solo `rate` un'attesa pesa al massimo WAIT_CAP battiti oltre la durata scritta (al tempo seguito) e solo finché
   * è tra gli ultimi WAIT_FRESH intervalli: una pausa lunga per pensare non frena lo scorrimento per sempre, e appena
   * si riprende a suonare il tetto torna al passo vero. Chi alterna raffiche e attese resta frenato.
   */
  const FOLLOW = { WINDOW: 6, MIN_SAMPLES: 3, GAIN: 0.4, UP: 3, DOWN: 2, CALM: 3, MAX_PCT: 200, WAITS: 2, STEADY_TOL: 0.25, LEAD: 0.15, WAIT_CAP: 2, WAIT_FRESH: 3 };
  class TempoFollow {
    constructor(song, startPct) {
      this.song = song;
      this.min = minBpm(song);
      this.max = Math.min(BPM_MAX, (song.bpm * FOLLOW.MAX_PCT) / 100);
      this.value = Math.max(this.min, Math.min(this.max, bpmForPct(song, startPct)));
      this.start = this.value;
      this.peak = this.value;
      this.samples = [];             // ultimi intervalli { bpm equivalente, ms, beats, wait }
      this.used = 0;                 // intervalli validi (non attese) in tutto il giro
      this.waits = 0;                // attese dello scorrimento in tutto il giro
      this.steadyOk = 0;             // intervalli regolari (entro ±25% della mediana della finestra)
      this.steadyN = 0;              // intervalli giudicati per la regolarità (attese comprese)
      this.calm = 0;                 // note giuste ancora da fare prima di poter accelerare dopo una stonatura
      this.trace = [];               // tempo dopo ogni nota giusta, in percentuale del brano
    }
    get bpm() { return Math.round(this.value); }
    get pct() { return Math.round((this.value / this.song.bpm) * 1000) / 10; }
    /** Abbastanza intervalli validi per dire a che tempo si è arrivati. */
    get measured() { return this.used >= FOLLOW.MIN_SAMPLES; }
    /**
     * Note al secondo dimostrate di recente: mediana degli intervalli validi della finestra (null con meno di
     * MIN_SAMPLES); se nella finestra c'è un'attesa dello scorrimento, al massimo il ritmo vero della finestra.
     */
    get rate() {
      const plain = this.samples.filter((x) => !x.wait).map((x) => 1000 / x.ms).sort((a, b) => a - b);
      if (plain.length < FOLLOW.MIN_SAMPLES) return null;
      const m = plain.length >> 1;
      let r = plain.length % 2 ? plain[m] : (plain[m - 1] + plain[m]) / 2;
      const n = this.samples.length;
      if (this.samples.some((x, k) => x.wait && k >= n - FOLLOW.WAIT_FRESH)) {
        // le attese vecchie escono dal conto, quelle recenti pesano al massimo fino al loro tetto
        const use = this.samples.filter((x, k) => !x.wait || k >= n - FOLLOW.WAIT_FRESH);
        r = Math.min(r, (1000 * use.length) / use.reduce((a, x) => a + (x.wait ? Math.min(x.ms, x.cap) : x.ms), 0));
      }
      return r;
    }
    /**
     * Tempo dello scorrimento (battiti al minuto, non arrotondato) per arrivare alla prossima nota dopo una nota di
     * `beats` battiti: il tempo seguito, ma mai più di rate × (1 + LEAD) note al secondo. Non cambia lo stato.
     */
    scrollBpm(beats) {
      const r = this.rate;
      if (!r || !(beats > 0)) return this.value;
      return Math.min(this.value, r * (1 + FOLLOW.LEAD) * 60 * beats);
    }
    /** Stonatura: niente accelerazione per le prossime CALM note giuste. */
    error() { this.calm = FOLLOW.CALM; }
    /**
     * Nota giusta. iv = { ms, beats, rest } dall'attacco precedente, oppure null se l'intervallo non vale (primo tasto,
     * dopo stonatura, pausa, ascolto, attesa lunga, salto). Restituisce il tempo nuovo in battiti al minuto (intero).
     */
    note(iv) {
      const calm = this.calm > 0;
      if (this.calm > 0) this.calm--;
      // il tempo si muove solo quando arriva un intervallo valido: le attese, le pause, gli ascolti, i salti e i
      // respiri non devono far ripetere il passo verso una mediana vecchia (prima saliva anche senza suonare)
      let fresh = false;
      if (iv && iv.ms > 0 && iv.beats > 0 && !(iv.rest > 0)) {
        const wait = !!iv.wait;
        this.samples.push({ bpm: (iv.beats * 60000) / iv.ms, ms: iv.ms, beats: iv.beats, wait, cap: ((iv.beats + FOLLOW.WAIT_CAP) * 60000) / this.value });
        if (this.samples.length > FOLLOW.WINDOW) this.samples.shift();
        if (wait) this.waits++; else this.used++;
        fresh = true;
        const ref = this.samples.filter((x) => !x.wait).map((x) => x.bpm).sort((a, b) => a - b);
        if (this.samples.length >= FOLLOW.MIN_SAMPLES && ref.length) {
          const m = ref.length >> 1, med = ref.length % 2 ? ref[m] : (ref[m - 1] + ref[m]) / 2;
          this.steadyN++;
          if (!wait && Math.abs(med / this.samples.at(-1).bpm - 1) <= FOLLOW.STEADY_TOL + 1e-9) this.steadyOk++;
        } else if (wait) this.steadyN++;
      }
      const plain = this.samples.filter((x) => !x.wait).map((x) => x.bpm).sort((a, b) => a - b);
      if (fresh && plain.length >= FOLLOW.MIN_SAMPLES) {
        const m = plain.length >> 1;
        let target = plain.length % 2 ? plain[m] : (plain[m - 1] + plain[m]) / 2;
        const waits = this.samples.filter((x) => x.wait).length;
        if (waits >= FOLLOW.WAITS) {
          const beats = this.samples.reduce((a, x) => a + x.beats, 0), ms = this.samples.reduce((a, x) => a + x.ms, 0);
          target = Math.min(target, (beats * 60000) / ms);
        }
        const up = calm || waits ? 0 : (FOLLOW.UP * this.song.bpm) / 100, down = (FOLLOW.DOWN * this.song.bpm) / 100;
        const step = Math.max(-down, Math.min(up, (target - this.value) * FOLLOW.GAIN));
        this.value = Math.max(this.min, Math.min(this.max, this.value + step));
        this.peak = Math.max(this.peak, this.value);
      }
      this.trace.push(this.pct);
      return this.bpm;
    }
    summary() {
      const pct = (b) => Math.round((b / this.song.bpm) * 100);
      return { startPct: pct(this.start), reachedPct: pct(this.value), reachedBpm: this.bpm, peakPct: pct(this.peak),
        measured: this.measured, intervals: this.used, waits: this.waits,
        steady: this.steadyN ? Math.round((100 * this.steadyOk) / this.steadyN) : null, trace: [...this.trace] };
    }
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
      const e = { ch: n.ch, midi: n.midi, t, dur: soundBeats(n) * beat, vel: expression(phrase.notes, i, m) };
      if (restOf(n)) e.rest = restOf(n) * beat;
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
      t0 += last.t + last.dur + (last.rest || 0);   // il respiro finale della frase resta silenzio prima della successiva
    });
    return out;
  }

  /**
   * Anteprima dalla nota `i` della frase `from` (striscia trascinata in ascolto): gli eventi del brano da lì, con gli
   * istanti spostati in modo che la nota scelta cada a 0. whole = false: solo il resto di quella frase.
   */
  function scheduleFrom(piece, bpm, from = 0, i = 0, whole = true) {
    const ev = whole ? schedulePiece(piece, bpm, from) : schedule(piece.phrases[from], bpm, piece).map((e, k) => ({ ...e, phrase: from, i: k }));
    const k = ev.findIndex((e) => e.phrase === from && e.i === i);
    if (k <= 0) return ev;
    const t0 = ev[k].t;
    return ev.slice(k).map((e) => ({ ...e, t: e.t - t0 }));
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

  // ---------- Modalità pianista ----------
  /** Note da tenere premute in modalità pianista: dalla minima (2 battiti) in su. */
  const HOLD_BEATS = 2;
  const isLongNote = (beats) => beats >= HOLD_BEATS - 1e-9;   // chi chiama passa i battiti che suonano (soundBeats)
  /** Tetto della tenuta in secondi: durata scritta + 1 battito, poi la nota si spegne comunque. */
  const holdCap = (beats, bpm) => ((beats + 1) * 60) / bpm;
  /**
   * Tetto della tenuta di una nota: durata scritta + 1 battito, ma una nota col respiro si spegne alla fine della parte
   * che suona (il respiro resta silenzio anche tenendo premuto). Secondi.
   */
  const holdCapFor = (n, bpm) => (restOf(n) ? (soundBeats(n) * 60) / bpm : holdCap(n.beats, bpm));
  /** Tenuta riuscita: almeno il 75% della durata scritta. */
  const holdKept = (heldMs, beats, bpm) => heldMs >= 0.75 * (beats * 60000) / bpm - 1e-6;

  // ---------- Sessione ----------
  class SuonaRun {
    constructor({ song = ODE_SONG, texts = null, now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()), target = null, only = null, lyrics = false, follow = null } = {}) {
      this.lyrics = !!lyrics && !texts && !target;      // il ripasso mirato torna sempre alle parole generate
      texts = this.lyrics ? lyricTexts(song) : texts || song.phrases.map((p) => p.text);
      this.song = song;
      this.piece = buildPiece(texts, song, { lyrics: this.lyrics });
      if (only !== null && !(Number.isInteger(only) && only >= 0 && only < this.piece.phrases.length)) throw new Error(`frase ${only} inesistente`);
      this.texts = texts;
      this.target = target;          // lettera del giro mirato, se c'è
      this.only = only;              // indice della frase da suonare da sola; null = brano intero
      this.first = only === null ? 0 : only;
      this.last = only === null ? this.piece.phrases.length - 1 : only;
      this.now = now;
      this.phraseIndex = this.first;
      this.pos = 0;
      this.sub = 0;                  // modalità testo: lettera dentro il pezzo della nota (0 = quella che suona)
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
      this.waits = 0;                // attese lunghe dello scorrimento escluse dal ritmo
      this._waitPending = false;
      this._gap = true;              // il prossimo intervallo non conta (inizio, pausa, ascolto, errore)
      this._hard = true;             // gap per inizio, pausa, ascolto, errore o salto (non solo un'attesa dello scorrimento)
      this.jumps = { back: 0, skipped: 0 };   // striscia trascinata: salti indietro e note saltate in avanti
      this._attacked = new Set();    // note diverse suonate davvero (con i salti indietro una nota si ripete)
      this.confusions = {};          // stonature: carattere atteso -> { carattere scritto: volte } (per il maestro)
      this.errorAt = [];             // posizione nel giro (nota) di ogni stonatura
      // «Segue te»: follow = percentuale di partenza; il tempo insegue chi suona. null = tempo fisso.
      this.follow = follow !== null && follow !== undefined ? new TempoFollow(song, follow) : null;
    }
    get phrase() { return this.piece.phrases[this.phraseIndex]; }
    get expected() { if (this.done) return null; const n = this.phrase.notes[this.pos]; return n.chars ? n.chars[this.sub] : n.ch; }
    /** Il prossimo tasto giusto fa suonare una nota (false sulle lettere silenziose del testo). */
    get attack() { return !this.done && this.sub === 0; }
    /** Posizione nella fila di note del giro (0 = prima nota del giro). */
    get index() { return this.playedNotes; }
    get note() { return this.done ? null : this.phrase.notes[this.pos]; }
    get state() { return this.done ? 'done' : !this.begun ? 'ready' : this.paused ? 'paused' : 'playing'; }
    get totalNotes() { return this.piece.phrases.slice(this.first, this.last + 1).reduce((s, p) => s + p.notes.length, 0); }
    get playedNotes() { if (this.done) return this.totalNotes; return this.piece.phrases.slice(this.first, this.phraseIndex).reduce((s, p) => s + p.notes.length, 0) + this.pos; }

    _running() { return this.begun && !this.paused && !this.held && !this.done; }
    _sync(fn) { if (this._running()) this._acc += this.now() - this._since; fn(); if (this._running()) this._since = this.now(); }
    activeMs() { return this._acc + (this._running() ? this.now() - this._since : 0); }
    begin() { this._sync(() => { this.begun = true; }); }
    pause() { this._sync(() => { this.paused = true; }); this._gap = this._hard = true; }
    resume() { this._sync(() => { this.paused = false; }); }
    /** Ascolto in corso (true) o finito (false): il tempo dell'ascolto non conta nel tempo suonato. */
    hold(on) { this._sync(() => { this.held = !!on; }); if (on) this._gap = this._hard = true; }

    /**
     * Lo scorrimento ha aspettato più di un battito oltre la durata scritta: il prossimo intervallo non entra nel
     * ritmo (come dopo una pausa o un ascolto) e, alla nota giusta, conta come attesa lunga esclusa.
     */
    markWait() { this._gap = true; this._waitPending = true; }
    /** Il giro ha avuto salti (indietro o in avanti): non vale come record. */
    get jumped() { return this.jumps.back > 0 || this.jumps.skipped > 0; }
    /**
     * Striscia trascinata mentre si scrive: si riparte dalla nota `j` del giro (0 = prima nota del giro). Un salto
     * indietro si conta, uno in avanti conta le note saltate; il prossimo intervallo non entra nel ritmo.
     * Restituisce true se la posizione è cambiata.
     */
    seek(j) {
      if (this.done || !Number.isInteger(j)) return false;
      const n = Math.max(0, Math.min(this.totalNotes - 1, j));
      const cur = this.playedNotes;
      if (n === cur && this.sub === 0) return false;
      if (n < cur || (n === cur && this.sub > 0)) this.jumps.back++;
      else this.jumps.skipped += n - cur;
      let k = this.first, left = n;
      while (left >= this.piece.phrases[k].notes.length) { left -= this.piece.phrases[k].notes.length; k++; }
      this.phraseIndex = k;
      this.pos = left;
      this.sub = 0;
      this._gap = this._hard = true;
      this._waitPending = false;
      return true;
    }
    /** result: ok (con la nota da suonare) | error | caps | ignored. Nessun avanzamento fuori da ok. */
    input(ch) {
      if (this.paused || this.done) return { result: 'ignored' };
      if (this.held) this.hold(false);       // scrivere chiude l'ascolto
      if (!this.begun) this.begin();
      const exp = this.expected;
      if (ch !== exp && ch.toLowerCase() === exp && ch !== ch.toLowerCase()) return { result: 'caps', expected: exp };
      this.keystrokes++;
      if (ch !== exp) {
        this._gap = this._hard = true;
        this.errors++;
        this.keyErrors[exp] = (this.keyErrors[exp] || 0) + 1;
        const c = this.confusions[exp] || (this.confusions[exp] = {});
        c[ch] = (c[ch] || 0) + 1;
        this.errorAt.push(this.playedNotes);
        if (this.follow) this.follow.error();
        return { result: 'error', expected: exp };
      }
      this.letterSeen[exp] = (this.letterSeen[exp] || 0) + 1;
      const cur = this.note;
      if (cur.chars && this.sub > 0) {
        // lettera silenziosa del testo: va scritta giusta, non suona e non ha scadenza (il ritmo resta sugli attacchi)
        this.sub++;
        if (this.sub < cur.chars.length) return { result: 'ok', char: exp, note: null, silent: true, phraseDone: false, done: false };
        return this._advance(exp, null);
      }
      const note = { ...cur, vel: expression(this.phrase.notes, this.pos, { ...this.piece, start: this.phrase.start }) };
      delete note.chars;
      const t = this.now(), prev = this.onsets[this.onsets.length - 1];
      // un'attesa dello scorrimento (e nient'altro) arriva a «Segue te» come intervallo marcato: non entra nella
      // mediana ma pesa (frena la salita e, se frequente, porta il tempo verso il ritmo vero)
      const waitOnly = this._gap && !this._hard && this._waitPending;
      if (this.follow) this.follow.note(prev && (!this._gap || waitOnly) ? { ms: t - prev.t, beats: prev.beats, rest: prev.rest, wait: waitOnly } : null);
      this.onsets.push({ t, beats: note.beats, gap: this._gap, rest: restOf(cur) });
      this._attacked.add(this.playedNotes);
      if (this._waitPending) { this.waits++; this._waitPending = false; }
      this._gap = this._hard = false;
      if (cur.chars && cur.chars.length > 1) { this.sub = 1; return { result: 'ok', char: exp, note, phraseDone: false, done: false }; }
      return this._advance(exp, note);
    }
    _advance(exp, note) {
      this.sub = 0;
      this.pos++;
      let phraseDone = false;
      if (this.pos >= this.phrase.notes.length) {
        phraseDone = true;
        if (this.phraseIndex === this.last) this._sync(() => { this.done = true; });
        else { this.phraseIndex++; this.pos = 0; }
      }
      return { result: 'ok', char: exp, note, silent: !note, phraseDone, done: this.done };
    }

    /** Riepilogo; bpm = tempo scelto, solo per riferimento (il ritmo si misura dai tempi veri delle note). */
    summary({ bpm = null } = {}) {
      const ok = this.keystrokes - this.errors;
      return {
        song: this.song.id, bpm, rhythm: rhythmStats(this.onsets),
        accuracy: this.keystrokes ? Math.round((ok / this.keystrokes) * 1000) / 10 : 100,
        errors: this.errors, keystrokes: this.keystrokes, keyErrors: { ...this.keyErrors }, activeMs: this.activeMs(),
        notes: this.totalNotes, target: this.target, texts: this.texts, only: this.only,
        worst: worstLetter(this.keyErrors), waits: this.waits, mode: this.lyrics ? 'testo' : null,
        jumps: { ...this.jumps }, attacked: this._attacked.size,
        confusions: JSON.parse(JSON.stringify(this.confusions)), errorAt: [...this.errorAt],
        tempoMode: this.follow ? 'segui' : 'fisso', follow: this.follow ? this.follow.summary() : null,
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

  /**
   * Regolarità del giro nella modalità del tempo attiva: «Segue te» = quella del tempo seguito (attese comprese), tempo
   * fisso = quella del ritmo misurato. null = non misurata (o ritmo fuori scala). Stessa misura per verdetto, consiglio,
   * record di tempo e tappa fatta.
   */
  function runSteady(s) {
    const f = s.follow;
    if (f) return f.measured && typeof f.steady === 'number' && Number.isFinite(f.steady) ? f.steady : null;
    return rhythmMeasurable(s.rhythm) ? s.rhythm.steady : null;
  }
  /** Giro con la striscia spostata (salti indietro o in avanti). */
  const jumpedRun = (s) => !!(s && s.jumps && (s.jumps.back || s.jumps.skipped));
  /** Giro intero del testo della tappa: niente frase sola, giro mirato, testo della canzone o salti. */
  const wholeStageRun = (s) => !!stageOf(s.song) && (s.only === null || s.only === undefined) && !s.target && s.mode !== 'testo' && !jumpedRun(s);
  /** Tappa superata: giro intero del suo testo, intonazione ≥95% e ritmo misurato e regolare (≥75%). */
  function stagePassed(s) {
    if (!s || !wholeStageRun(s) || !(s.accuracy >= 95)) return false;
    const st = runSteady(s);
    return st !== null && st >= 75;
  }

  function nextSong(song, layoutId = null) {
    const list = catalog().filter((x) => !layoutId || availability(x, layoutId).ok);
    return list.filter((x) => x.id !== song.id && x.level >= song.level).sort((a, b) => a.level - b.level || list.indexOf(a) - list.indexOf(b))
      .find((x) => x.level > song.level) || list.find((x) => x.id !== song.id && x.level === song.level && list.indexOf(x) > list.indexOf(song)) || null;
  }

  /** La lettera da ripassare: la più sbagliata tra a-z (una maiuscola sbagliata conta per la sua minuscola). */
  function reviewLetterOf(keyErrors) {
    const by = {};
    for (const [ch, n] of Object.entries(keyErrors || {})) { const c = ch.toLowerCase(); if (reviewable(c) && n) by[c] = (by[c] || 0) + n; }
    return worstLetter(by);
  }

  /**
   * Proposta a fine giro, mai un blocco. Prima la precisione, poi la velocità:
   *  - intonazione sotto 95%: ripasso della lettera più sbagliata (o rifarlo, se si stona su spazi e segni);
   *  - pulito e a tempo: +10% del tempo del brano fino al 100%, poi il brano successivo.
   * ctx: { bpm scelto, song, layout }.
   */
  function advice(s, { bpm, song, layout = null }) {
    const r = s.rhythm;
    const pct = pctOf(song, bpm);
    const at = (p) => `${fmtPctTempo(p)} del brano`;
    const played = r ? `${Math.round((r.bpm / song.bpm) * 100)}% del brano` : '';   // ritmo misurato, con le stesse parole della barra
    // note saltate trascinando la striscia: esercizio parziale, niente passo avanti né brano successivo
    if (s.jumps && s.jumps.skipped) return { kind: 'again', text: 'Hai saltato delle note: per un giro che conta suonalo dall\'inizio alla fine senza spostare la striscia.' };
    if (s.accuracy < 95) {
      const L = reviewLetterOf(s.keyErrors) || (s.worst && reviewable(s.worst.ch.toLowerCase()) ? { ch: s.worst.ch.toLowerCase() } : null);
      if (L) return { kind: 'review', letter: L.ch, text: `Prima la precisione: ripassa la «${L.ch}», stessa melodia, parole piene di quella lettera.` };
      const onlySpace = !s.keyErrors || Object.keys(s.keyErrors).every((c) => c === ' ');
      if (onlySpace) return { kind: 'again', text: 'Le stonature sono solo sullo Spazio: rifallo con il pollice destro, senza fretta.' };
      const w = s.worst ? `la «${s.worst.ch}»` : 'qualche segno';
      return { kind: 'again', text: `Prima la precisione: rifallo con calma. Ti ha fatto stonare soprattutto ${w}; guarda i tasti accesi, anche Maiusc.` };
    }
    const phrase = s.only !== null && s.only !== undefined;
    // tappa del percorso: un giro mirato pulito riporta al testo intero della tappa (solo quello la supera)
    if (s.target && !phrase && stageOf(song.id)) {
      return { kind: 'stage', stage: true, text: `Giro mirato pulito. Ora suona «${song.title}» per intero: la tappa vale fatta solo con il suo testo.` };
    }
    // giro intero della tappa (non mirato, non col testo): le stesse regole della tappa fatta
    const path = !phrase && !s.target && s.mode !== 'testo' ? pathAdvice(s, { song, layout }) : null;
    if (path) return path;
    const next = phrase ? null : nextSong(song, layout);
    if (s.follow) return followAdvice(s, { song, phrase, next });
    // ritmo ignoto o fuori scala: si va avanti per precisione, senza dire nulla sul tempo
    if (!rhythmMeasurable(r)) {
      const why = r ? 'Il ritmo è troppo veloce per misurarlo' : 'Il ritmo non si è potuto misurare (poche note di seguito)';
      const tip = 'lascia acceso lo scorrimento e premi quando il cerchio si chiude.';
      const ok = s.errors ? 'Precisione dal 95% in su.' : 'Note tutte giuste.';
      if (phrase) return { kind: 'whole', text: `${ok} ${why}: ${tip} Poi prova il brano intero.` };
      if (next) return { kind: 'next', song: next.id, text: `${ok} ${why}: ${tip} Oppure prova «${next.title}» (livello ${next.level} di ${maxLevel()}).` };
      return { kind: 'again', text: `${ok} ${why}: ${tip}` };
    }
    if (r.steady < 75) return { kind: 'again', text: `Rifallo al ${at(pct)}: le note giuste ci sono, prova a dare a ognuna la sua durata (regolarità ${r.steady}%).` };
    if (r.bpm < bpm * 0.9) return { kind: 'again', text: `Rifallo al ${at(pct)}: hai suonato a circa il ${played}. Premi quando il cerchio si chiude.` };
    if (r.bpm > bpm * 1.15) return { kind: 'again', text: `Hai suonato a circa il ${played}, più veloce del tempo scelto (${fmtPctTempo(pct)}). Rifallo seguendo lo scorrimento.` };
    if (phrase) return { kind: 'whole', text: `Frase pulita e a tempo. Ora prova il brano intero di «${song.title}».` };
    if (pct < 100 - 0.5) {
      const up = Math.min(100, Math.round(pct) + 10);
      return { kind: 'faster', pct: up, bpm: bpmForPct(song, up), text: `Pulito e a tempo. Prossimo passo: ${at(up)}.` };
    }
    // oltre il 100% non è «la velocità dell'originale»: si dice che è più veloce, con la percentuale
    const speed = pct > 100.5 ? `più veloce del brano originale (${fmtPctTempo(pct)})` : 'alla velocità del brano originale';
    if (next) return { kind: 'next', song: next.id, text: `Pulito e ${speed}. Prova «${next.title}» (livello ${next.level} di ${maxLevel()}).` };
    return { kind: 'again', text: `Pulito e ${speed}: hai finito il percorso. Rifallo quando vuoi, o prova un brano a scelta.` };
  }

  /**
   * Percorso: «Prossima tappa» solo se il giro supera la tappa (stagePassed: le stesse regole che la segnano fatta), a
   * qualunque tempo; altrimenti si ripete la tappa, nominando quella dopo (mai un blocco). null = brano fuori percorso
   * o ultima tappa.
   */
  function pathAdvice(s, { song, layout = null }) {
    if (!stageOf(song.id)) return null;
    const nx = nextStage(song.id, layout);
    if (!nx) return null;
    const steady = runSteady(s);
    const ok = s.errors ? 'Precisione dal 95% in su' : 'Note tutte giuste';
    const then = `poi passa a «${nx.song.title}».`;
    if (jumpedRun(s)) {
      return { kind: 'again', stage: true, text: `${ok}, ma hai spostato la striscia: ripeti «${song.title}» dall'inizio alla fine, ${then}` };
    }
    if (steady === null) {
      const why = s.follow || !s.rhythm ? 'il ritmo non si è potuto misurare (poche note di seguito)' : 'il ritmo è troppo veloce per misurarlo';
      return { kind: 'again', stage: true, text: `${ok}, ma ${why}: ripeti «${song.title}» senza fermarti, premendo quando il cerchio si chiude, ${then}` };
    }
    if (!stagePassed({ ...s, song: song.id })) {
      return { kind: 'again', stage: true, text: `${ok}, ma il ritmo è ancora irregolare (regolarità ${steady}%): ripeti «${song.title}» dando a ogni nota la sua durata, ${then}` };
    }
    return { kind: 'next', song: nx.id, stage: true, text: `${ok} e ritmo regolare (${steady}%). Prossima tappa: «${nx.song.title}» (${stageLetters(nx)}).` };
  }

  /**
   * Proposta di «Segue te» quando la precisione c'è (≥95%): il tempo raggiunto e il prossimo obiettivo (la decina
   * sopra, fino al 100%), poi il brano successivo. kind 'goal' = rifarlo puntando a quel tempo.
   */
  function followAdvice(s, { song, phrase, next }) {
    const f = s.follow, R = f.reachedPct;
    const ok = s.errors ? 'Precisione dal 95% in su.' : 'Note tutte giuste.';
    if (!f.measured) {
      const why = 'Il tempo non si è potuto misurare (poche note di seguito): suona senza fermarti e il tempo ti seguirà.';
      if (phrase) return { kind: 'whole', text: `${ok} ${why} Poi prova il brano intero.` };
      if (next) return { kind: 'next', song: next.id, text: `${ok} ${why} Oppure prova «${next.title}» (livello ${next.level} di ${maxLevel()}).` };
      return { kind: 'again', text: `${ok} ${why}` };
    }
    if (phrase) return { kind: 'whole', text: `${ok} Sei arrivato al ${R}% del brano. Ora prova il brano intero di «${song.title}».` };
    if (R < 100) {
      const goal = Math.min(100, Math.floor(R / 10) * 10 + 10);
      return { kind: 'goal', goal, text: `${ok} Sei arrivato al ${R}% del brano: prossimo obiettivo il ${goal}%.` };
    }
    const speed = R > 100 ? 'più veloce dell\'originale' : 'la velocità dell\'originale';
    if (next) return { kind: 'next', song: next.id, text: `${ok} Sei arrivato al ${R}% del brano, ${speed}. Prova «${next.title}» (livello ${next.level} di ${maxLevel()}).` };
    return { kind: 'again', text: `${ok} Sei arrivato al ${R}% del brano, ${speed}: hai finito il percorso. Rifallo quando vuoi, o prova un brano a scelta.` };
  }

  /** Arrotondamento dell'intonazione come nel riepilogo (una cifra decimale). */
  const accOf = (ok, keys) => (keys ? Math.round((ok / keys) * 1000) / 10 : 100);
  /**
   * Stonature in meno che sarebbero servite per arrivare al 95% (0 se ci sei già). Con una stonatura in meno c'è
   * anche un tasto in meno: l'intonazione si ricalcola su keystrokes - n.
   */
  function missingFor95(s) {
    const keys = s.keystrokes !== undefined ? s.keystrokes : null;
    if (keys === null || s.accuracy >= 95) return 0;
    const ok = keys - s.errors;
    for (let n = 1; n <= s.errors; n++) if (accOf(ok, keys - n) >= 95) return n;
    return s.errors;
  }
  /**
   * Una frase che dice com'è andata, prima dei numeri. s: riepilogo; ctx: { song, bpm }.
   * Il passo successivo lo dice advice(); qui solo il verdetto.
   */
  function verdict(s, { song, bpm } = {}) {
    const notes = s.notes;
    if (s.jumps && s.jumps.skipped) {
      // note diverse suonate davvero (i salti ripetuti non le sommano due volte)
      const done = Number.isInteger(s.attacked) ? s.attacked : Math.max(0, notes - s.jumps.skipped);
      return `Giro parziale: ${plural(done, 'nota suonata', 'note suonate')} su ${notes}, ${plural(s.errors, 'stonatura', 'stonature')}.`;
    }
    if (s.accuracy >= 95) {
      const r = s.rhythm;
      // stessi limiti del consiglio: dal 90% al 115% del tempo scelto
      // con «Segue te» il tempo è il tuo: conta solo la regolarità
      // regolarità della modalità attiva (con «Segue te» quella del tempo seguito, come consiglio e record)
      const st = runSteady(s);
      const steady = st !== null && st >= 75 && (s.follow || !bpm || (r.bpm >= bpm * 0.9 && r.bpm <= bpm * 1.15));
      // «a tempo» solo vicino al tempo vero del brano (≥95%): più lento è «regolare» (Segue te: tempo raggiunto;
      // tempo fisso: ritmo misurato). Senza brano si giudica solo sul tempo scelto, come prima.
      const reached = !song || !song.bpm ? null : s.follow ? (s.follow.measured ? s.follow.reachedPct : null)
        : rhythmMeasurable(r) ? (100 * r.bpm) / song.bpm : null;
      const head = !steady ? null : reached === null || reached >= 95 ? 'Pulito e a tempo' : 'Pulito e regolare';
      if (!s.errors) return head ? `${head}: ${notes} note, nessuna stonatura.` : `Tutte le ${notes} note giuste, nessuna stonatura.`;
      return `${head || 'Pulito'}: ${plural(s.errors, 'stonatura', 'stonature')} su ${notes} note.`;
    }
    const n = missingFor95(s);
    const head = `Intonazione ${fmtPct(s.accuracy)}`;
    if (n === 1) return `${head}: con 1 stonatura in meno saresti al 95%.`;
    if (n > 1 && n <= 3) return `${head}: con ${n} stonature in meno saresti al 95%.`;
    return `${head}: ${plural(s.errors, 'stonatura', 'stonature')} su ${notes} note. Prima la precisione, poi la velocità.`;
  }
  /** Frase sul perché un giro con la striscia trascinata non vale come record ('' se non ci sono salti). */
  function jumpText(j) {
    if (!j || (!j.back && !j.skipped)) return '';
    const parts = [];
    if (j.back) parts.push(j.back === 1 ? 'indietro 1 volta' : `indietro ${j.back} volte`);
    if (j.skipped) parts.push(j.skipped === 1 ? 'avanti di 1 nota' : `avanti di ${j.skipped} note`);
    return `Hai spostato la striscia ${parts.join(' e ')}: questo giro non vale come record.`;
  }

  /** Lettere che si possono ripassare dopo un giro: quelle del brano e quelle del testo appena suonato. */
  function reviewLetters(song, texts = []) {
    return [...new Set([...lettersOf(song), ...Array.from(texts.join('').toLowerCase()).filter(reviewable)])].sort();
  }

  /** Ambito di un giro: brano e frase (o brano intero). I confronti valgono solo dentro lo stesso ambito. */
  const scopeKey = (s) => `${s.song || 'ode'}${s.mode ? '~' + s.mode : ''}/${s.only === null || s.only === undefined ? 'brano' : `frase-${s.only + 1}`}`;
  /** Chiave dei record: il testo della canzone ha record suoi (più lettere che note, non si confronta con le parole). */
  const recordKey = (s) => (s.mode === 'testo' ? `${s.song}~testo` : s.song);
  /** Ultimo giro confrontabile: stesso ambito e nessuno dei due con la striscia spostata (sarebbero giri diversi). */
  function previousOfScope(history, s) {
    if (jumpedRun(s)) return null;
    const k = scopeKey(s);
    for (let i = history.length - 1; i >= 0; i--) if (scopeKey(history[i]) === k && !jumpedRun(history[i])) return history[i];
    return null;
  }

  // ---------- Tastiera: come si produce ogni carattere ----------
  const LAYOUT_IDS = ['it', 'us'];
  const layoutOf = (id) => KB.LAYOUTS[id] || KB.LAYOUTS.it;
  /**
   * Passi per scrivere `ch` sul layout: [{ key (carattere base del tasto), shift, finger, shiftFinger, dead }] oppure
   * null se il carattere non si può scrivere. Un passo con shift = Maiusc con il mignolo della mano opposta + tasto.
   * Sul layout US gli accenti sono due passi: tasto morto, poi la lettera (una nota sola, a carattere completato).
   */
  const strokeCache = {};
  function strokesFor(layoutId, ch) {
    const c = strokeCache[layoutId] || (strokeCache[layoutId] = new Map());
    if (c.has(ch)) return c.get(ch);
    const lay = layoutOf(layoutId);
    const steps = typeof ch === 'string' && Array.from(ch).length === 1 ? KB.keystrokesFor(lay, ch) : null;
    const out = steps ? steps.map((st, i) => ({
      key: st.key.k, shift: st.shift, finger: st.finger, shiftFinger: st.shift ? KB.shiftFingerFor(st.finger) : null,
      dead: steps.length > 1 && i < steps.length - 1,
    })) : null;
    c.set(ch, out);
    return out;
  }
  /** Il dito che suona il carattere (quello dell'ultimo passo; lo Spazio è del pollice). */
  const fingerFor = (layoutId, ch) => { const s = strokesFor(layoutId, ch); return s ? s[s.length - 1].finger : null; };
  /**
   * Si può suonare il brano su questo layout? { ok, missing: caratteri impossibili, reason: null|'layout'|'chars' }.
   * layout: 'it' nel brano = pensato solo per la tastiera italiana.
   */
  function availability(song, layoutId) {
    if (song.layout && song.layout !== 'any' && song.layout !== layoutId) return { ok: false, missing: [], reason: 'layout' };
    const chars = new Set(Array.from(song.phrases.map((p) => p.text).join('')));
    const missing = [...chars].filter((c) => !strokesFor(layoutId, c)).sort();
    return { ok: !missing.length, missing, reason: missing.length ? 'chars' : null };
  }
  const LAYOUT_NAMES = { it: 'italiana', us: 'US International' };
  /** Spiegazione breve di un brano non disponibile, o '' se si può suonare. */
  function availabilityText(song, layoutId) {
    const a = availability(song, layoutId);
    if (a.ok) return '';
    if (a.reason === 'layout') return `Pensato per la tastiera italiana: con la tastiera ${LAYOUT_NAMES[layoutId] || layoutId} non si suona.`;
    return `Con la tastiera ${LAYOUT_NAMES[layoutId] || layoutId} non si possono scrivere ${a.missing.map((c) => `«${c}»`).join(' ')}.`;
  }

  // ---------- Progressi (solo nel browser, solo dati aggregati) ----------
  // Per brano: migliore intonazione, miglior tempo misurato e regolare, giri completi, data dell'ultima prova;
  // in più il tempo scelto e l'ultimo brano. Nessun testo digitato, nessun dato verso la rete.
  // v2: tempo per brano (`tempos`). La chiave cambia perché una scheda aperta con la versione precedente riscriverebbe
  // la v1 senza `tempos`; la v1 si importa finché la v2 non esiste, poi non si legge più (nemmeno dopo l'azzeramento).
  const STORE_KEY = 'dieciDita.suona.v2';
  const LEGACY_KEY = 'dieciDita.suona.v1';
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
  // ---------- Preferenze delle mani 3D (inquadratura, stile, pelle…: le valida per bene js/mani3d/settings.js) ----------
  const HAND_MODES = ['specchio', 'avanti'];
  const shortStr = (x) => (typeof x === 'string' && /^[#a-z0-9-]{1,24}$/i.test(x) ? x : undefined);
  const unit = (x, lo, hi) => (typeof x === 'number' && Number.isFinite(x) && x >= lo && x <= hi ? x : undefined);
  /** Aspetto delle mani: solo le chiavi note, solo stringhe brevi e numeri in scala; il resto si scarta. */
  function cleanHandsLook(l) {
    if (!l || typeof l !== 'object' || Array.isArray(l)) return null;
    const out = {};
    const put = (o, k, v) => { if (v !== undefined) o[k] = v; };
    put(out, 'cam', shortStr(l.cam));
    put(out, 'style', shortStr(l.style));
    put(out, 'opacity', unit(l.opacity, 0, 1));
    put(out, 'skin', shortStr(l.skin));
    if (l.nail && typeof l.nail === 'object') { const n = {}; put(n, 'mode', shortStr(l.nail.mode)); put(n, 'color', shortStr(l.nail.color)); out.nail = n; }
    if (l.hair && typeof l.hair === 'object') { const h = {}; put(h, 'amount', unit(l.hair.amount, 0, 1)); put(h, 'color', shortStr(l.hair.color)); out.hair = h; }
    put(out, 'build', unit(l.build, -1, 1));
    return out;
  }
  /**
   * Preferenze delle mani. v: 2 = predefiniti di dicembre 2026 (modo «Avanti di una nota», inquadratura «Dall'alto»).
   * Dati senza v (salvati prima): i vecchi predefiniti (Specchio, Davanti) non erano distinguibili da una scelta,
   * quindi passano ai nuovi; ogni valore diverso resta. Da v: 2 in poi ogni valore è una scelta e si conserva.
   */
  function cleanHands(h) {
    const out = { v: 2, on: true, mode: 'avanti', look: null };
    if (!h || typeof h !== 'object' || Array.isArray(h)) return out;
    const legacy = h.v !== 2;
    if (h.on === false) out.on = false;
    if (HAND_MODES.includes(h.mode) && !(legacy && h.mode === 'specchio')) out.mode = h.mode;
    out.look = cleanHandsLook(h.look);
    if (legacy && out.look && out.look.cam === 'attuale') out.look.cam = 'piombo';
    return out;
  }

  // ---------- Modalità pianista: traguardo a parte ----------
  /** Brano completato da pianista: almeno il 90% delle note lunghe tenute in un giro intero. */
  const PIANIST_GOAL = 90;
  const pianistPct = (kept, total) => (total > 0 ? Math.round((100 * kept) / total) : 0);
  /**
   * Conto del pianista a fine giro: il denominatore sono TUTTE le note lunghe del giro (non solo quelle suonate con la
   * modalità accesa), così accenderla sull'ultima nota non basta. whole = false (modalità cambiata a giro iniziato):
   * il giro non vale per il traguardo (null).
   */
  function pianistTally(piece, holds, { first = 0, last = piece.phrases.length - 1, whole = true } = {}) {
    if (!whole) return null;
    const total = timeline(piece, first, last).filter((n) => isLongNote(soundBeats(n))).length;
    if (!total) return null;
    return { kept: Math.min(total, holds.filter((h) => h.kept).length), total };
  }
  /** Voce pianista di un brano: miglior giro (percentuale, tenute, note lunghe), giri, data. null se non valida. */
  function cleanPianist(e) {
    const o = e && typeof e === 'object' && !Array.isArray(e) ? e : {};
    const runs = Number.isInteger(o.runs) && o.runs > 0 ? o.runs : 0;
    const total = Number.isInteger(o.total) && o.total > 0 && o.total <= 10000 ? o.total : 0;
    const kept = Number.isInteger(o.kept) && o.kept >= 0 && o.kept <= total ? o.kept : null;
    if (!runs || !total || kept === null) return null;
    return { best: pianistPct(kept, total), kept, total, runs, last: validDay(o.last) ? o.last : null };
  }
  const TEMPO_MODES = ['segui', 'fisso'];
  /** Ascolto: al tempo vero del brano (predefinito, per riconoscerlo) o al tempo di gioco attuale. */
  const LISTEN_AT = ['brano', 'mio'];

  function cleanProgress(d) {
    // tempos: tempo scelto per ogni brano, in percentuale del suo tempo (senza voce = si parte dal consigliato)
    // tempoMode: «segui» (predefinito, il tempo segue chi suona) o «fisso»; maestro: consigli a margine accesi;
    // pianistSongs: traguardo della modalità pianista per brano, separato dai record del giro
    // settings: pannello delle impostazioni aperto (chiuso di default, così spartito e tastiera stanno nello schermo)
    const out = { v: 2, tempos: {}, lastSong: null, layout: null, guide: false, scroll: true, pianist: false, lyrics: false, hands: cleanHands(null), songs: {},
      tempoMode: 'segui', maestro: true, listenAt: 'brano', pianistSongs: {}, settings: false, stages: {} };
    if (!d || typeof d !== 'object' || Array.isArray(d) || (d.v !== 1 && d.v !== 2)) return out;
    out.lastSong = typeof d.lastSong === 'string' && d.lastSong ? d.lastSong : null;
    if (d.tempos && typeof d.tempos === 'object' && !Array.isArray(d.tempos)) {
      for (const [id, p] of Object.entries(d.tempos)) { const c = clampPct(num(p, PCT_MIN, PCT_MAX)); if (id && c !== null) out.tempos[id] = c; }
    }
    // versioni precedenti: un tempo solo per tutti i brani, in percentuale (pct) o ancora prima in battiti (bpm).
    // Diventa il tempo del brano salvato (o dell'Inno, il brano di allora quando non ce n'era uno); gli altri brani
    // partono dal tempo consigliato. I record non cambiano.
    const legacyId = out.lastSong || 'ode';
    if (out.tempos[legacyId] === undefined) {
      let p = clampPct(num(d.pct, PCT_MIN, PCT_MAX));
      if (p === null && d.pct === undefined) {
        const b = num(d.bpm, BPM_MIN, BPM_MAX);
        const g = b === null ? null : songById(legacyId);
        if (g) p = clampPct(pctOf(g, Math.round(b)));
      }
      if (p !== null) out.tempos[legacyId] = p;
    }
    out.layout = LAYOUT_IDS.includes(d.layout) ? d.layout : null;
    out.guide = d.guide === true;
    out.scroll = d.scroll !== false;
    out.pianist = d.pianist === true;
    out.lyrics = d.lyrics === true;
    out.hands = cleanHands(d.hands);
    out.tempoMode = TEMPO_MODES.includes(d.tempoMode) ? d.tempoMode : 'segui';
    out.maestro = d.maestro !== false;
    out.listenAt = LISTEN_AT.includes(d.listenAt) ? d.listenAt : 'brano';
    out.settings = d.settings === true;
    if (d.pianistSongs && typeof d.pianistSongs === 'object' && !Array.isArray(d.pianistSongs)) {
      for (const [id, e] of Object.entries(d.pianistSongs)) { const c = cleanPianist(e); if (id && c) out.pianistSongs[id] = c; }
    }
    // stages: tappe del percorso superate (id -> { last }), solo id di tappe vere
    if (d.stages && typeof d.stages === 'object' && !Array.isArray(d.stages)) {
      for (const [id, e] of Object.entries(d.stages)) {
        if (id && stageOf(id) && e && typeof e === 'object' && !Array.isArray(e)) out.stages[id] = { last: validDay(e.last) ? e.last : null };
      }
    }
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
      try {
        raw = this.storage.getItem(STORE_KEY);
        if (raw === null) raw = this.storage.getItem(LEGACY_KEY);     // importazione dalla v1 (sola lettura)
      } catch (e) { return { ok: false, data: null }; }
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
    /** Tempo scelto per il brano (percentuale del suo tempo) o null se non è mai stato scelto. */
    tempo(id) { return this.data.tempos[id] !== undefined ? this.data.tempos[id] : null; }
    get lastSong() { return this.data.lastSong; }
    get layout() { return this.data.layout; }
    get guideSeen() { return this.data.guide; }
    get scroll() { return this.data.scroll; }
    get pianist() { return this.data.pianist; }
    get lyrics() { return this.data.lyrics; }
    /** Modalità del tempo: 'segui' (predefinita) o 'fisso'. */
    get tempoMode() { return this.data.tempoMode; }
    /** Consigli del maestro accesi. */
    get maestro() { return this.data.maestro; }
    /** Tempo dell'ascolto: 'brano' (100%, predefinito) o 'mio' (il tempo di gioco). */
    get listenAt() { return this.data.listenAt; }
    /** Traguardo pianista del brano (chiave come i record: `<id>` o `<id>~testo`) o null. done = traguardo raggiunto. */
    pianistOf(key) { const e = cleanPianist(this.data.pianistSongs[key]); return e ? { ...e, done: e.best >= PIANIST_GOAL } : null; }
    /** Pannello delle impostazioni aperto. */
    get settingsOpen() { return this.data.settings; }
    /** Mani 3D: { v, on (3D o tastiera piatta), mode ('avanti' | 'specchio'), look (aspetto o null) }. */
    get hands() { return JSON.parse(JSON.stringify(this.data.hands)); }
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
    setTempo(id, p) { const c = clampPct(p); if (id && c !== null) this._change((d) => { d.tempos[id] = c; }); }
    setLayout(id) { if (LAYOUT_IDS.includes(id)) this._change((d) => { d.layout = id; }); }
    setGuideSeen() { this._change((d) => { d.guide = true; }); }
    setScroll(on) { this._change((d) => { d.scroll = !!on; }); }
    setPianist(on) { this._change((d) => { d.pianist = !!on; }); }
    setLyrics(on) { this._change((d) => { d.lyrics = !!on; }); }
    setTempoMode(m) { if (TEMPO_MODES.includes(m)) this._change((d) => { d.tempoMode = m; }); }
    setMaestro(on) { this._change((d) => { d.maestro = !!on; }); }
    setListenAt(m) { if (LISTEN_AT.includes(m)) this._change((d) => { d.listenAt = m; }); }
    setSettingsOpen(on) { this._change((d) => { d.settings = !!on; }); }
    /**
     * Giro con la modalità pianista: tenute delle note lunghe, a parte dai record del giro (non tocca intonazione né
     * tempo). Conta solo un giro intero, senza salti, con almeno una nota lunga. Restituisce
     * { prev, entry, record (miglior percentuale nuova), reached (traguardo raggiunto adesso) } o null.
     */
    recordPianist(s, { kept, total }, day) {
      if (!s || (s.only !== null && s.only !== undefined) || jumpedRun(s)) return null;
      if (!(Number.isInteger(total) && total > 0 && Number.isInteger(kept) && kept >= 0 && kept <= total)) return null;
      const out = this._change((d) => {
        const key = recordKey(s);
        const prev = cleanPianist(d.pianistSongs[key]);
        const pct = pianistPct(kept, total);
        const better = !prev || pct > prev.best;
        const e = better ? { kept, total, runs: (prev ? prev.runs : 0) + 1 } : { kept: prev.kept, total: prev.total, runs: prev.runs + 1 };
        e.last = validDay(day) ? day : null;
        d.pianistSongs[key] = e;
        const entry = cleanPianist(e);
        return { prev: prev ? { ...prev, done: prev.best >= PIANIST_GOAL } : null, entry: { ...entry, done: entry.best >= PIANIST_GOAL },
          pct, record: !!prev && better, reached: entry.best >= PIANIST_GOAL && !(prev && prev.best >= PIANIST_GOAL) };
      });
      if (out) out.saved = this.saved;
      return out;
    }
    /** Aggiorna le preferenze delle mani con le sole chiavi date (on, mode, look). */
    setHands(patch) { this._change((d) => { d.hands = cleanHands({ ...d.hands, ...patch }); }); }
    setLastSong(id) { this._change((d) => { d.lastSong = id; }); }
    /**
     * Registra un giro. Brano e tempo attivi (in percentuale del brano) si ricordano sempre (anche dopo un azzeramento); come giro del brano
     * contano solo quelli interi, ripassi mirati compresi (stessa melodia), non le frasi da sole né i giri con la
     * striscia spostata (salti indietro o in avanti). Il tempo vale come record solo se misurabile, regolare (≥75%) e
     * con intonazione ≥95%. Restituisce { prev, entry, first, records, saved }, { jumped: true, … } o null.
     */
    record(s, day, { pct = null } = {}) {
      const out = this._change((d) => {
        d.lastSong = s.song;
        if (pct !== null && clampPct(pct) !== null) d.tempos[s.song] = clampPct(pct);
        if (s.only !== null && s.only !== undefined) return null;
        if (s.jumps && (s.jumps.back || s.jumps.skipped)) {
          const prev = cleanEntry(d.songs[recordKey(s)]);
          return { prev, entry: { ...prev }, first: false, records: { accuracy: false, tempo: false }, jumped: true };
        }
        const key = recordKey(s);
        const prev = cleanEntry(d.songs[key]);
        const e = { ...prev, runs: prev.runs + 1, last: validDay(day) ? day : null };
        const records = { accuracy: false, tempo: false };
        if (e.bestAccuracy === null || s.accuracy > e.bestAccuracy) {
          records.accuracy = prev.bestAccuracy !== null;
          e.bestAccuracy = s.accuracy;
        }
        // tempo da record: con «Segue te» quello raggiunto (misurato e regolare: attese comprese), a tempo fisso il
        // ritmo misurato e regolare; sempre e solo con intonazione ≥95%
        const r = s.rhythm;
        const st = runSteady(s);
        const t = st === null || st < 75 ? null : s.follow ? s.follow.reachedBpm : r.bpm;
        if (t !== null && t <= RHYTHM_MAX && s.accuracy >= 95 && (e.bestTempo === null || t > e.bestTempo)) {
          records.tempo = prev.bestTempo !== null;
          e.bestTempo = t;
        }
        d.songs[key] = e;
        // tappa del percorso: a parte dal record (che conta anche i giri mirati), solo col giro intero del suo testo
        const stage = stagePassed(s);
        if (stage) d.stages[s.song] = { last: validDay(day) ? day : null };
        return { prev, entry: { ...e }, first: prev.runs === 0, records, stage };
      });
      if (out) out.saved = this.saved;     // l'esito del salvataggio accompagna il giro
      return out;
    }
    /**
     * Azzera progressi (traguardi pianista compresi), tempi scelti e ultimo brano. Le preferenze (tastiera, guida vista,
     * scorrimento, pianista, testo, mani, modalità del tempo, maestro) restano.
     * true solo se i progressi sono davvero spariti dallo storage (o non c'era storage).
     */
    reset() {
      const keep = { layout: this.data.layout, guide: this.data.guide, scroll: this.data.scroll, pianist: this.data.pianist, lyrics: this.data.lyrics, hands: this.data.hands,
        tempoMode: this.data.tempoMode, maestro: this.data.maestro, listenAt: this.data.listenAt, settings: this.data.settings };
      const fresh = { ...cleanProgress(null), ...keep };
      if (this.storage) {
        try {
          // si scrive sempre la v2 (mai cancellarla): altrimenti alla prossima apertura tornerebbero i dati della v1
          this.storage.setItem(STORE_KEY, JSON.stringify(fresh));
        } catch (e) { this.reload(); return false; }
        this.saved = true;
      }
      this._base = JSON.parse(JSON.stringify(fresh));
      this._pending = [];
      this.data = JSON.parse(JSON.stringify(fresh));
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
    barPos, rhythmMeasurable, reviewLetters, RHYTHM_MAX, STORE_KEY, LEGACY_KEY, ProgressStore, holdCapFor, validDay, buildPiece, schedule, compose, targetedTexts,
    SuonaRun, worstLetter, compareText, fmtPct, fmtTime, noteName,
    PCT_PRESETS, PCT_MIN, PCT_MAX, pctRange, clampPct, bpmForPct, pctOf, fmtPctTempo, timeline, STRIP, stripLayout, shortestBeats, followAt, scrollWait, DENSE, densePassages, denseRanges, denseAt,
    lyricChunks, lyricsProblem, hasLyrics, lyricTexts, HOLD_BEATS, isLongNote, holdCap, holdKept, recordKey, songProblem,
    LAYOUT_IDS, LAYOUT_NAMES, maxLevel, strokesFor, fingerFor, availability, availabilityText, reviewLetterOf, nextSong,
    MIN_NOTES_PER_SEC, minBpm, minPct, recommendedPct, wpmAt, restOf, soundBeats, scheduleFrom, missingFor95, verdict, jumpText,
    DEFAULT_SONG, defaultSong, GENRES, genreOf, GROUPS, groupOf, catalogGroup,
    stageOf, pathStages, pathStatus, stageDone, nextStage, stageLetters, pathAdvice, stagePassed, runSteady,
    FOLLOW, TempoFollow, followAdvice, PIANIST_GOAL, pianistPct, pianistTally, TEMPO_MODES, LISTEN_AT,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.DDSuona = Object.assign(root.DDSuona || {}, api);
})(typeof globalThis !== 'undefined' ? globalThis : this);
