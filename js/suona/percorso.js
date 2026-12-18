/* Suona: percorso di studi a tappe. Solo dati e calcoli puri, nessun DOM; richiedibile da Node.
 * Caricato PRIMA di js/suona/songs.js, che unisce studi e canzoni nuove al catalogo e annota i brani del percorso.
 * Espone window.DDSuona.PERCORSO e module.exports = { STUDIES, PATH_SONGS, PATH, GROUPS, stages, annotate, … }.
 *
 * Perché: da «Passi di casa» (solo F J D K) a «Fra Martino» (parole vere con dieci lettere) il salto era troppo brusco.
 * Ogni studio aggiunge DUE lettere, in tre passi: le lettere nuove ripetute (kind 'lettere'), parole inventate che le
 * mescolano a quelle già note ('inventate'), parole italiane vere fatte solo di lettere già introdotte ('parole').
 * Dopo ogni gruppo di lettere una canzone facile di ripasso usa solo quelle.
 *
 * Ordine delle lettere (due alla volta):
 *   1. fila di casa: f j d k (Passi di casa), a l, s g  -> le dita restano ferme sui tasti di casa;
 *   2. e i: i medi salgono di una fila, ed e/i sono tra le vocali più frequenti dell'italiano;
 *   3. r o, n t: gli indici e l'anulare destro salgono e scendono; sono, con e a i, le lettere più frequenti
 *      dell'italiano (frequenze da corpora di testi italiani: e a i o n l r t s c d …);
 *   4. u c, m v: le ultime vocali e gli indici in basso, poi tutte le lettere di «Brilla brilla»;
 *   5. p h, b z: mignolo destro in alto, il digramma «ch», le lettere rare dell'italiano;
 *   6. q w, x y: lettere quasi solo di parole straniere (kiwi, taxi, yogurt), per avere tutta la tastiera.
 *
 * Studio = brano come gli altri (schema in songs.js) con in più: stage: true, newLetters, e per ogni frase kind.
 * Melodie originali, tutte a semiminime (un battito per nota) con una nota lunga e un respiro a fine frase.
 * Canzoni nuove: melodie tradizionali di pubblico dominio (fonti nel campo source), parole proprie in italiano.
 */
(function (root) {
  'use strict';

  // Gradi della scala maggiore -> semitoni sopra la tonica (5, 6, 7, = ottava sotto; 8 9 = ottava sopra)
  const DEG = { '5,': -5, '6,': -3, '7,': -1, 1: 0, 2: 2, 3: 4, 4: 5, 5: 7, 6: 9, 7: 11, 8: 12, 9: 14 };
  const KEYS = { Do: 60, Re: 62, Fa: 65 };
  /**
   * Una frase di studio: un grado per carattere (Spazio compreso), tutte semiminime; l'ultima nota dura quanto serve
   * per chiudere la battuta di 4/4 (2, 3 o 4 battiti) e l'ultimo battito è un respiro.
   */
  function line(kind, text, degrees, key) {
    const ds = degrees.trim().split(/\s+/);
    if (ds.length !== text.length) throw new Error(`percorso: «${text}» ha ${text.length} caratteri e ${ds.length} note`);
    const last = 4 - ((text.length - 1) % 4);
    if (last < 2) throw new Error(`percorso: «${text}» non chiude la battuta con una nota lunga`);
    const notes = ds.map((d, i) => {
      if (!(d in DEG)) throw new Error('percorso: grado sconosciuto ' + d);
      const midi = KEYS[key] + DEG[d];
      return i < ds.length - 1 ? { midi, beats: 1 } : { midi, beats: last, rest: 1 };
    });
    return { kind, text, notes };
  }
  /** Studio: { id, newLetters, style, bpm, key, lines: [[kind, text, gradi], …] }. */
  function study(o) {
    const up = o.newLetters.toUpperCase().split('');
    return {
      id: o.id, title: `Studio: ${up.join(' e ')}`, composer: 'Dieci Dita (originale)', style: o.style,
      bpm: o.bpm, level: o.level, focus: o.focus, variant: 'estratto', beatsPerBar: 4, pickup: 0,
      stage: true, newLetters: o.newLetters,
      lyricsWhy: 'studio senza testo cantato',
      phrases: o.lines.map(([kind, text, deg]) => line(kind, text, deg, o.key)),
    };
  }

  const STUDIES = [
    study({ id: 'studio-al', newLetters: 'al', style: 'classica', bpm: 66, level: 1, key: 'Do',
      focus: 'A con il mignolo sinistro e L con l\'anulare destro, sui tasti di casa',
      lines: [
        ['lettere', 'aaa lll ala', '1 1 1 2 3 3 3 4 5 4 3'],
        ['inventate', 'fal jak dal', '5 4 3 2 3 4 5 4 3 2 2'],
        ['parole', 'dalla falla', '3 2 1 2 3 4 3 2 1 7, 1'],
      ] }),
    study({ id: 'studio-sg', newLetters: 'sg', style: 'pop', bpm: 66, level: 1, key: 'Fa',
      focus: 'S con l\'anulare sinistro, G con l\'indice sinistro che si sposta di un tasto',
      lines: [
        ['lettere', 'sss ggg sgs', '1 1 1 3 5 5 5 3 1 3 5'],
        ['inventate', 'sag gal das', '6 5 4 3 4 5 6 5 4 3 2'],
        ['parole', 'salsa falsa', '3 4 5 3 1 2 4 3 2 7, 1'],
        ['parole', 'alga salda', '5 6 5 3 2 4 3 2 7, 1'],
      ] }),
    study({ id: 'studio-ei', newLetters: 'ei', style: 'elettronica', bpm: 72, level: 2, key: 'Do',
      focus: 'E e I: i medi salgono di una fila e tornano su D e K',
      lines: [
        ['lettere', 'eee iii eie', '3 3 3 4 5 5 5 4 3 4 5'],
        ['inventate', 'fej kis ged', '8 7 6 5 6 5 4 3 4 3 2'],
        ['parole', 'idea di lei', '1 3 5 3 4 2 4 3 5 4 3'],
        ['parole', 'esile e agile', '5 6 5 4 3 4 2 3 4 3 2 7, 1'],
      ] }),
    study({ id: 'studio-ro', newLetters: 'ro', style: 'classica', bpm: 72, level: 2, key: 'Re',
      focus: 'R con l\'indice sinistro in alto, O con l\'anulare destro in alto',
      lines: [
        ['lettere', 'rrr ooo ror', '5 5 5 4 3 3 3 2 1 2 3'],
        ['inventate', 'rok fod lor', '1 2 3 4 3 2 1 2 3 4 5'],
        ['parole', 'rosa e oro', '5 6 5 3 4 2 3 4 3 2'],
        ['parole', 'oro e argilla', '3 4 5 1 2 3 4 5 6 5 4 2 1'],
      ] }),
    study({ id: 'studio-nt', newLetters: 'nt', style: 'pop', bpm: 72, level: 2, key: 'Fa',
      focus: 'N con l\'indice destro in basso, T con l\'indice sinistro in alto',
      lines: [
        ['lettere', 'nnn ttt ntn', '3 3 3 2 1 1 1 2 3 5 3'],
        ['inventate', 'tan nod tir', '5 6 5 3 4 5 4 2 3 4 2'],
        ['parole', 'notte stellata', '1 2 3 3 2 1 5 6 5 5 4 3 2 3'],
        ['parole', 'tante onde', '5 6 5 4 3 2 4 3 2 1'],
      ] }),
    study({ id: 'studio-uc', newLetters: 'uc', style: 'elettronica', bpm: 76, level: 2, key: 'Do',
      focus: 'U con l\'indice destro in alto, C con il medio sinistro in basso',
      lines: [
        ['lettere', 'uuu ccc ucu', '5 5 5 3 1 1 1 3 5 6 5'],
        ['inventate', 'cun tuc duc', '6 5 4 5 3 2 3 4 2 1 2'],
        ['parole', 'cuore di luce', '3 4 5 6 5 4 3 2 3 4 5 6 5'],
        ['parole', 'cucina etrusca', '8 7 6 5 4 3 4 5 4 3 2 3 2 1'],
      ] }),
    study({ id: 'studio-mv', newLetters: 'mv', style: 'classica', bpm: 76, level: 2, key: 'Re',
      focus: 'M con l\'indice destro e V con l\'indice sinistro, tutti e due in basso',
      lines: [
        ['lettere', 'mmm vvv mvm', '3 3 3 4 5 5 5 6 5 4 3'],
        ['inventate', 'vam mev muv', '1 2 3 3 2 1 7, 1 2 3 2'],
        ['parole', 'vento di mare', '5 6 5 4 3 4 5 2 3 4 5 6 5'],
        ['parole', 'voce amica', '8 7 6 5 4 3 4 2 7, 1'],
      ] }),
    study({ id: 'studio-ph', newLetters: 'ph', style: 'pop', bpm: 76, level: 2, key: 'Fa',
      focus: 'P con il mignolo destro in alto, H con l\'indice destro di lato: il «ch» di che e chi',
      lines: [
        ['lettere', 'ppp hhh php', '5 5 5 6 8 8 8 6 5 6 5'],
        ['inventate', 'hap pih ohp', '3 4 5 4 3 2 1 2 3 4 2'],
        ['parole', 'chi parte', '1 3 5 5 6 5 4 3 2'],
        ['parole', 'pane e pepe', '3 2 1 2 3 3 5 4 3 2 1'],
      ] }),
    study({ id: 'studio-bz', newLetters: 'bz', style: 'elettronica', bpm: 80, level: 2, key: 'Do',
      focus: 'B con l\'indice sinistro in basso, Z con il mignolo sinistro in basso',
      lines: [
        ['lettere', 'bbb zzz bzb', '1 1 1 3 5 5 5 6 8 6 5'],
        ['inventate', 'zab bez zub', '8 6 5 6 5 3 4 3 2 3 2'],
        ['parole', 'bella pizza', '3 4 5 5 6 5 4 3 3 2 3'],
        ['parole', 'zaino blu', '5 6 5 4 3 4 2 7, 1'],
      ] }),
    study({ id: 'studio-qw', newLetters: 'qw', style: 'classica', bpm: 80, level: 2, key: 'Re',
      focus: 'Q con il mignolo sinistro e W con l\'anulare sinistro, in alto',
      lines: [
        ['lettere', 'qqq www qwq', '5 5 5 4 3 3 3 2 1 2 3'],
        ['inventate', 'quw waq wiq', '1 2 3 4 5 4 3 2 3 4 5'],
        ['parole', 'quattro wafer', '5 6 5 5 4 3 2 3 4 5 4 3 2'],
        ['parole', 'un kiwi qui', '3 4 5 1 2 3 4 5 2 7, 1'],
      ] }),
    study({ id: 'studio-xy', newLetters: 'xy', style: 'pop', bpm: 80, level: 2, key: 'Fa',
      focus: 'X con l\'anulare sinistro in basso, Y con l\'indice destro in alto',
      lines: [
        ['lettere', 'xxx yyy xyx', '1 1 1 2 3 3 3 4 5 4 5'],
        ['inventate', 'yax xey yox', '6 5 4 5 3 2 3 4 2 3 2'],
        ['parole', 'taxi e yoga', '5 6 8 6 5 4 5 3 4 3 2'],
        ['parole', 'box di yogurt', '3 4 5 1 3 2 1 5 6 5 4 2 1'],
      ] }),
  ];

  // ---------- Canzoni di ripasso nuove (melodie tradizionali, parole proprie) ----------
  const N = { G3: 55, A3: 57, B3: 59, C4: 60, D4: 62, E4: 64, F4: 65, G4: 67, A4: 69, B4: 71, C5: 72 };
  const seq = (s) => s.trim().split(/\s+/).map((tok) => {
    const [n, d] = tok.split(':');
    const [b, r] = d.split('r');
    if (!(n in N)) throw new Error('percorso: nota sconosciuta ' + n);
    return r === undefined ? { midi: N[n], beats: Number(b) } : { midi: N[n], beats: Number(b), rest: Number(r) };
  });
  const phrase = (text, notes) => ({ text, notes: seq(notes) });
  // Au clair de la lune (Francia, XVIII secolo): A A B A, 11 note per frase.
  const LUNA_A = 'C4:1 C4:1 C4:1 D4:1 E4:2 D4:2 C4:1 E4:1 D4:1 D4:1 C4:4r1';
  const LUNA_B = 'D4:1 D4:1 D4:1 D4:1 A3:2 A3:2 D4:1 C4:1 B3:1 A3:1 G3:4r1';
  // Mary Had a Little Lamb (Stati Uniti, 1830 circa): due frasi da 13 note, ripetute con parole nuove.
  const MARY_A = 'E4:1 D4:1 C4:1 D4:1 E4:1 E4:1 E4:2 D4:1 D4:1 D4:2 E4:1 G4:1 G4:2r1';
  const MARY_B = 'E4:1 D4:1 C4:1 D4:1 E4:1 E4:1 E4:1 E4:1 D4:1 D4:1 E4:1 D4:1 C4:4r1';
  // London Bridge Is Falling Down (Inghilterra, tradizionale): 13 + 11 note, ripetute con parole nuove.
  const PONTE_A = 'G4:1 A4:1 G4:1 F4:1 E4:1 F4:1 G4:2 D4:1 E4:1 F4:2 E4:1 F4:1 G4:2r1';
  const PONTE_B = 'G4:1 A4:1 G4:1 F4:1 E4:1 F4:1 G4:2 D4:2 G4:2 E4:1 C4:3r1';
  // Jingle Bells (James Lord Pierpont, 1857), ritornello semplificato a semiminime (il quarto puntato e le crome
  // di «jingle all the way» e «one horse open sleigh» diventano semiminime).
  const JB_A = 'E4:1 E4:1 E4:2 E4:1 E4:1 E4:2 E4:1 G4:1 C4:1 D4:1 E4:4r1';
  const JB_B = 'F4:1 F4:1 F4:1 F4:1 F4:1 E4:1 E4:1 E4:1 E4:1 D4:1 D4:1 E4:1 D4:2 G4:2r1';
  const JB_C = 'F4:1 F4:1 F4:1 F4:1 F4:1 E4:1 E4:1 E4:1 G4:1 G4:1 F4:1 D4:1 C4:4r1';

  const PATH_SONGS = [
    {
      id: 'chiaro-di-luna', title: 'Al chiaro di luna', composer: 'Tradizionale', style: 'classica',
      bpm: 80, level: 1, focus: 'Ripasso della fila di casa: solo A S D F G J K L e lo Spazio',
      variant: 'estratto', beatsPerBar: 4, pickup: 0, stage: true,
      lyricsWhy: 'testo originale in francese, qui parole nuove',
      source: '«Au clair de la lune», canzone popolare francese del XVIII secolo (melodia anonima, pubblico dominio): ' +
        'https://fr.wikipedia.org/wiki/Au_clair_de_la_lune',
      phrases: [phrase('fa la salsa', LUNA_A), phrase('salsa falsa', LUNA_A), phrase('dalla falla', LUNA_B), phrase('fa la la la', LUNA_A)],
    },
    {
      id: 'agnellino', title: "L'agnellino di Mary", composer: 'Tradizionale', style: 'classica',
      bpm: 88, level: 2, focus: 'Ripasso con R O N T: parole vere sulla fila di casa e sulle prime salite',
      variant: 'estratto', beatsPerBar: 4, pickup: 0, stage: true,
      lyricsWhy: 'testo originale in inglese, qui parole nuove',
      source: '«Mary Had a Little Lamb», filastrocca di Sarah Josepha Hale (1830) su melodia tradizionale americana, ' +
        'pubblico dominio: https://en.wikipedia.org/wiki/Mary_Had_a_Little_Lamb',
      phrases: [phrase('torna la sera', MARY_A), phrase('sole e stelle', MARY_B), phrase('salta la rana', MARY_A), phrase('sogna le rose', MARY_B)],
    },
    {
      id: 'ponte-di-londra', title: 'Il ponte di Londra', composer: 'Tradizionale', style: 'classica',
      bpm: 92, level: 2, focus: 'Ripasso con P H B Z',
      variant: 'estratto', beatsPerBar: 4, pickup: 0, stage: true,
      lyricsWhy: 'testo originale in inglese, qui parole nuove',
      source: '«London Bridge Is Falling Down», filastrocca tradizionale inglese (XVII-XVIII secolo), pubblico dominio: ' +
        'https://en.wikipedia.org/wiki/London_Bridge_Is_Falling_Down',
      phrases: [phrase('il ponte cade', PONTE_A), phrase('mia signora', PONTE_B), phrase('che bel ponte', PONTE_A), phrase('senza paura', PONTE_B)],
    },
    {
      id: 'jingle-bells', title: 'Jingle Bells', composer: 'James Lord Pierpont', style: 'pop',
      bpm: 100, level: 2, focus: 'Ripasso di tutta la tastiera delle lettere, con Q W X Y',
      variant: 'estratto', beatsPerBar: 4, pickup: 0, stage: true,
      lyricsWhy: 'testo originale in inglese, qui parole nuove',
      source: '«Jingle Bells» (One Horse Open Sleigh), James Lord Pierpont (1822-1893), pubblicata nel 1857: pubblico ' +
        'dominio. https://en.wikipedia.org/wiki/Jingle_Bells',
      phrases: [phrase('taxi veloce', JB_A), phrase('quattro yogurt', JB_B), phrase('web e wafer', JB_A), phrase('suona il jazz', JB_C)],
    },
  ];

  /**
   * Il percorso, in ordine. newLetters = lettere nuove della tappa ('' = canzone di ripasso). I gruppi chiudono con
   * la canzone di ripasso. Passi di casa, Fra Martino e Brilla brilla sono brani già nel catalogo.
   */
  const GROUPS = [
    { id: 'casa', label: 'Fila di casa', stages: ['passi', 'studio-al', 'studio-sg', 'chiaro-di-luna'] },
    { id: 'medi', label: 'I medi salgono', stages: ['studio-ei', 'fra-martino'] },
    { id: 'frequenti', label: 'Le lettere più frequenti', stages: ['studio-ro', 'studio-nt', 'agnellino'] },
    { id: 'basso', label: 'Ultime vocali e fila in basso', stages: ['studio-uc', 'studio-mv', 'brilla'] },
    { id: 'rare', label: 'Lettere rare', stages: ['studio-ph', 'studio-bz', 'ponte-di-londra'] },
    { id: 'straniere', label: 'Lettere straniere', stages: ['studio-qw', 'studio-xy', 'jingle-bells'] },
  ];
  const NEW = { passi: 'fjdk' };
  for (const s of STUDIES) NEW[s.id] = s.newLetters;
  /** Le tappe in fila: [{ id, n (1..), group, newLetters, letters (tutte quelle introdotte fin qui, in ordine), song (bool) }]. */
  function stages() {
    const out = [];
    let letters = '';
    for (const g of GROUPS) {
      for (const id of g.stages) {
        const nl = NEW[id] || '';
        letters += nl;
        out.push({ id, n: out.length + 1, group: g.id, groupLabel: g.label, newLetters: nl, letters, review: !nl });
      }
    }
    return out;
  }
  const PATH = stages();
  const stageOf = (id) => PATH.find((s) => s.id === id) || null;
  /** Lettere minuscole a-z usate dal testo di un brano (in ordine alfabetico). */
  const lettersIn = (song) => [...new Set(song.phrases.map((p) => p.text).join('').toLowerCase().replace(/[^a-z]/g, ''))].sort().join('');
  /** Aggiunge newLetters e letters ai brani del percorso (schema additivo, i brani fuori percorso restano uguali). */
  function annotate(songs) {
    for (const s of songs) {
      const st = stageOf(s.id);
      if (!st) continue;
      s.newLetters = st.newLetters;
      s.letters = st.letters;
      s.stage = true;
    }
    return songs;
  }

  const api = { STUDIES, PATH_SONGS, GROUPS, PATH, stageOf, lettersIn, annotate };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.DDSuona = Object.assign(root.DDSuona || {}, { PERCORSO: api });
})(typeof globalThis !== 'undefined' ? globalThis : this);
