/* Suona: consigli del maestro sulla forma (postura, dita, tempo). Solo calcoli, nessun DOM; richiedibile da Node.
 * Dai dati veri del giro (stonature per tasto, cosa si è scritto al posto di cosa, ritmo, tempo raggiunto) e dei giri
 * precedenti esce al massimo UN consiglio, con priorità e motivo. Mai lo stesso consiglio due volte di fila.
 * Espone window.DDSuona.maestro e module.exports = { advise, candidates, TIPS, POSTURE }.
 *
 * Regole, dalla più importante:
 *   1. slow    accelerare mentre la precisione cala (rispetto al giro prima, o nel giro con «Segue te»): rallenta.
 *   2. shift   stonature sulle maiuscole (o sui segni con Maiusc): Maiusc col mignolo dell'altra mano.
 *   3. reach   lo stesso dito sbaglia tra due tasti vicini (r/t, u/y…): il dito si allunga e torna a casa.
 *   4. home    stonature sui tasti lontani dalla fila di casa: tornare su F e J dopo ogni nota.
 *   5. steady  raffiche e soste (regolarità bassa): tieni il tempo, la velocità arriva dopo.
 *   6. posture prima del primo brano e nei respiri lunghi: postura, a turno (polsi, dita curve, pollici, tocco, occhi).
 * Soglie: scelte didattiche, da tarare con le prove vere (non risultati di studi).
 */
(function (root) {
  'use strict';
  const KB = (root.DD && root.DD.LAYOUTS) ? root.DD : (typeof require === 'function' ? require('../layouts.js') : null);

  const T = {
    SLOW_TEMPO: 5,       // punti percentuali del brano in più rispetto al giro prima (o dentro il giro)
    SLOW_ACC: 2,         // punti di precisione in meno rispetto al giro prima
    SLOW_LATE: 3,        // stonature nella seconda metà del giro, almeno il doppio della prima
    SHIFT_MIN: 2, SHIFT_SHARE: 0.3,
    REACH_MIN: 2,
    HOME_MIN: 3, HOME_SHARE: 0.6,
    STEADY_MAX: 60, STEADY_INTERVALS: 8,
  };

  const HOME_KEY = { lp: 'A', lr: 'S', lm: 'D', li: 'F', ri: 'J', rm: 'K', rr: 'L' };
  const FINGER = (f) => (KB && KB.FINGER_NAMES[f]) || f;
  const name = (c) => (c === ' ' ? 'Spazio' : `«${c}»`);

  const TIPS = {
    slow: { priority: 1, title: 'Prima la precisione' },
    shift: { priority: 2, title: 'Le maiuscole' },
    reach: { priority: 3, title: 'Il dito torna a casa' },
    home: { priority: 4, title: 'Torna su F e J' },
    steady: { priority: 5, title: 'Tieni il tempo' },
  };
  /** Postura: un consiglio per volta, a turno. */
  const POSTURE = [
    { id: 'posture-polsi', title: 'I polsi', text: 'Tieni i polsi morbidi e un po\' sollevati, senza appoggiarli: le dita arrivano ai tasti senza fatica.' },
    { id: 'posture-dita', title: 'Le dita', text: 'Dita curve, come se tenessi una pallina in ogni mano: toccano i tasti con la punta.' },
    { id: 'posture-pollici', title: 'I pollici', text: 'I pollici restano sullo Spazio, leggeri. Le altre dita riposano su A S D F e J K L.' },
    { id: 'posture-tocco', title: 'Il tocco', text: 'Tocco leggero: basta sfiorare il tasto fino in fondo, poi il dito si rilassa. Non serve premere forte.' },
    { id: 'posture-occhi', title: 'Gli occhi', text: 'Occhi sullo schermo, non sulle mani: il colore della lettera ti dice quale dito usare.' },
  ];

  /** Il tasto che scrive ch: { row (0 cifre, 1 alta, 2 casa, 3 bassa, 4 Spazio), finger, shift, key } dell'ultimo passo. */
  function keyInfo(ch, layoutId) {
    if (!KB || typeof ch !== 'string') return null;
    const lay = KB.LAYOUTS[layoutId] || KB.LAYOUTS.it;
    const st = KB.keystrokesFor(lay, ch);
    if (!st) return null;
    const last = st[st.length - 1];
    return { row: last.row, finger: last.finger, shift: st.some((s) => s.shift), key: last.key.k };
  }
  const sum = (o) => Object.values(o || {}).reduce((a, n) => a + (n || 0), 0);
  /** Tempo del giro in percentuale del brano: quello raggiunto con «Segue te», altrimenti il ritmo misurato. */
  function tempoPct(s, songBpm) {
    if (s.follow && s.follow.measured) return s.follow.reachedPct;
    if (s.rhythm && songBpm) return Math.round((s.rhythm.bpm / songBpm) * 100);
    return null;
  }
  /** Giro con salti (striscia trascinata avanti o indietro): non si confronta, come per i record. */
  const jumped = (h) => !!(h.jumps && (h.jumps.back || h.jumps.skipped));
  const tempoModeOf = (h) => h.tempoMode || (h.follow ? 'segui' : 'fisso');
  // stesso brano, stessa frase, stesso modo (testo) e stesso modo del tempo (Segue te e tempo fisso non si confrontano)
  const sameScope = (a, b) => a.song === b.song && (a.only ?? null) === (b.only ?? null) && (a.mode || null) === (b.mode || null)
    && tempoModeOf(a) === tempoModeOf(b) && !jumped(a) && !jumped(b);

  /** Tutti i consigli che i dati giustificano, dal più importante: [{ id, priority, title, text, why }]. */
  function candidates({ run: s, history = [], song = null, layout = 'it' } = {}) {
    if (!s) return [];
    const out = [];
    const errs = s.errors || 0;
    const ke = s.keyErrors || {};
    const conf = s.confusions || {};
    const songBpm = song && song.bpm;

    // 1. accelerare con la precisione che cala
    const prev = [...history].reverse().find((h) => h !== s && sameScope(h, s));
    const tNow = tempoPct(s, songBpm), tPrev = prev ? tempoPct(prev, songBpm) : null;
    if (prev && tNow !== null && tPrev !== null && tNow - tPrev >= T.SLOW_TEMPO && prev.accuracy - s.accuracy >= T.SLOW_ACC) {
      out.push({ id: 'slow', why: `tempo dal ${tPrev}% al ${tNow}%, precisione dal ${fmt(prev.accuracy)} al ${fmt(s.accuracy)}`,
        text: 'Hai accelerato e le note giuste sono calate. Rallenta un poco: prima la precisione, la velocità torna da sola quando le dita sanno dove andare.' });
    } else if (s.follow && Array.isArray(s.errorAt) && s.notes) {
      const mid = s.notes / 2;
      const early = s.errorAt.filter((j) => j < mid).length, late = s.errorAt.length - early;
      const tr = s.follow.trace || [];
      const rise = tr.length > 2 ? tr[tr.length - 1] - tr[Math.floor((tr.length - 1) / 2)] : 0;
      if (late >= T.SLOW_LATE && late >= 2 * early && rise >= T.SLOW_TEMPO) {
        out.push({ id: 'slow', why: `${late} stonature nella seconda metà contro ${early} nella prima, mentre il tempo saliva`,
          text: 'Il tempo è salito e nella seconda metà sono arrivate le stonature. Quando senti che corre troppo, rallenta: prima la precisione.' });
      }
    }

    // 2. maiuscole (e segni con Maiusc): errori sui caratteri che vogliono Maiusc
    let shiftErr = 0;
    const shiftChars = [];
    for (const [c, n] of Object.entries(ke)) {
      const k = keyInfo(c, layout);
      if (k && k.shift && n) { shiftErr += n; shiftChars.push(c); }
    }
    if (shiftErr >= T.SHIFT_MIN && shiftErr >= T.SHIFT_SHARE * errs) {
      // quale mano: la prima maiuscola sbagliata dice il mignolo da usare
      const k = keyInfo(shiftChars[0], layout);
      const side = k && k.finger[0] === 'l' ? 'destro' : 'sinistro';
      out.push({ id: 'shift', why: `${shiftErr} stonature su ${shiftChars.map(name).join(' ')}`,
        text: `Per le maiuscole tieni premuto Maiusc con il mignolo dell'altra mano (per ${name(shiftChars[0])} il mignolo ${side}), poi premi la lettera. Lascia Maiusc solo dopo.` });
    }

    // 3. stesso dito tra due tasti vicini (atteso e scritto dello stesso dito, tasti diversi)
    const pairs = [];
    for (const [exp, got] of Object.entries(conf)) {
      const a = keyInfo(exp.toLowerCase(), layout);
      if (!a || a.finger === 'th') continue;
      for (const [g, n] of Object.entries(got)) {
        const b = keyInfo(g.toLowerCase(), layout);
        if (b && b.finger === a.finger && b.key !== a.key) pairs.push({ exp: exp.toLowerCase(), got: g.toLowerCase(), n, finger: a.finger });
      }
    }
    const reachN = pairs.reduce((x, p) => x + p.n, 0);
    if (reachN >= T.REACH_MIN) {
      const top = pairs.sort((x, y) => y.n - x.n || (x.exp < y.exp ? -1 : 1))[0];
      const home = HOME_KEY[top.finger];
      out.push({ id: 'reach', why: `${reachN} volte un tasto vicino dello stesso dito (${name(top.got)} al posto di ${name(top.exp)})`,
        text: `${name(top.exp)} e ${name(top.got)} li suona lo stesso dito, il ${FINGER(top.finger)}: allungalo verso il tasto giusto e poi riportalo${home ? ` su ${home}` : ' a casa'}. Il dito parte sempre da casa.` });
    }

    // 4. tasti lontani dalla fila di casa (cifre, fila alta e bassa; lo Spazio no)
    let far = 0, letters = 0;
    const farChars = [];
    for (const [c, n] of Object.entries(ke)) {
      const k = keyInfo(c, layout);
      if (!k || k.row === 4 || !n) continue;
      letters += n;
      if (k.row !== 2) { far += n; farChars.push(c); }
    }
    if (far >= T.HOME_MIN && far >= T.HOME_SHARE * letters) {
      out.push({ id: 'home', why: `${far} stonature su ${letters} lontano dalla fila di casa (${farChars.slice(0, 4).map(name).join(' ')})`,
        text: 'Le stonature arrivano sui tasti lontani dalla fila di casa. Dopo ogni nota riporta le dita su F e J: senti il rilievo e da lì ritrovi tutti gli altri tasti.' });
    }

    // 5. raffiche e soste
    const r = s.rhythm;
    if (r && r.intervals >= T.STEADY_INTERVALS && r.steady < T.STEADY_MAX) {
      out.push({ id: 'steady', why: `regolarità ${r.steady}% su ${r.intervals} intervalli`,
        text: 'Le note arrivano a raffiche e poi si fermano. Tieni un tempo uguale, anche lento, come con il metronomo: la velocità arriva dopo.' });
    }
    return out.map((c) => ({ ...c, ...TIPS[c.id], text: c.text, id: c.id })).sort((x, y) => x.priority - y.priority);
  }
  const fmt = (x) => `${String(x).replace('.', ',')}%`;

  /** Consiglio di postura a turno: quello dopo l'ultimo mostrato (mai lo stesso due volte di fila). */
  function posture(last = null, turn = 0) {
    const i = POSTURE.findIndex((p) => p.id === last);
    const p = POSTURE[i >= 0 ? (i + 1) % POSTURE.length : ((turn % POSTURE.length) + POSTURE.length) % POSTURE.length];
    return { ...p, priority: 6, why: 'postura' };
  }

  /**
   * Tappa del percorso con lettere nuove (song.newLetters): dove sta ogni lettera e quale dito la suona, con il
   * ritorno a casa. Es. ««r» con l'indice sinistro, in alto: allunga il dito e torna su F.»
   */
  function newLetters(song, layout = 'it') {
    const nl = song && typeof song.newLetters === 'string' ? song.newLetters : '';
    if (!nl) return null;
    const parts = [];
    for (const c of nl) {
      const k = keyInfo(c, layout);
      if (!k) continue;
      const f = FINGER(k.finger);
      const con = /^[aeiou]/.test(f) ? `con l'${f}` : `con il ${f}`;
      const home = HOME_KEY[k.finger];
      if (home && home.toLowerCase() === k.key.toLowerCase()) { parts.push(`${name(c)} ${con}: è il suo tasto di casa.`); continue; }
      const where = k.row === 1 ? 'in alto' : k.row === 3 ? 'in basso' : k.row === 0 ? 'sulla fila delle cifre' : 'di lato';
      parts.push(`${name(c)} ${con}, ${where}: allunga il dito e torna${home ? ` su ${home}` : ' a casa'}.`);
    }
    if (!parts.length) return null;
    return { id: `new-${song.id}`, priority: 0, title: parts.length > 1 ? 'Lettere nuove' : 'Lettera nuova', text: parts.join(' '),
      why: `lettere nuove di questa tappa: ${nl.split('').join(' ')}` };
  }

  /**
   * Il consiglio da mostrare adesso, o null. ctx:
   *   moment: 'start' (prima di cominciare), 'breath' (respiro lungo), 'phrase' (fine di una frase), 'end' (fine giro);
   *   run: riepilogo del giro (anche parziale); history: giri precedenti; song, layout;
   *   last: id dell'ultimo consiglio mostrato (mai ripetuto di fila); firstEver: nessun giro mai fatto; turn: turno postura.
   */
  function advise(ctx = {}) {
    const { moment = 'end', last = null, firstEver = false, turn = 0 } = ctx;
    // all'inizio: la postura la prima volta in assoluto, poi le lettere nuove della tappa (una volta, mai di fila)
    if (moment === 'start') {
      if (firstEver) return posture(last, turn);
      const nl = newLetters(ctx.song, ctx.layout);
      return nl && nl.id !== last ? nl : null;
    }
    if (moment === 'breath') return posture(last, turn);
    const list = candidates(ctx).filter((c) => c.id !== last);
    return list[0] || null;
  }

  const api = { advise, candidates, posture, newLetters, TIPS, POSTURE, THRESHOLDS: T };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.DDSuona = Object.assign(root.DDSuona || {}, { maestro: api });
})(typeof globalThis !== 'undefined' ? globalThis : this);
