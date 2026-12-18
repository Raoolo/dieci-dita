/* Prova "Suona": catalogo di brani extra (l'Inno alla gioia resta in core.js).
 * Solo dati, nessuna dipendenza, richiedibile da Node. Espone window.DDSuona.SONGS e module.exports = { SONGS }.
 *
 * Brano: { id, title, composer, style, bpm, level, recommendedPct?, focus, variant, layout?, beatsPerBar, pickup, phrases }
 *   style        'classica' | 'pop' | 'elettronica' | 'popolare italiana'
 *   bpm          tempo di riferimento, in quarti al minuto (60..160)
 *   level        1..7, dal più facile: 1-5 solo minuscole, 6 maiuscole e punteggiatura, 7 cifre e tutta la tastiera
 *                (nei brani nuovi = suggestedLevel di js/suona/metrics.js, la misura dei tasti)
 *   recommendedPct  tempo di partenza consigliato in % del bpm (25..100, passi di 5) = metrics(song).recommendedPct
 *   focus        cosa si allena, in breve
 *   variant      'estratto' (brano breve) | 'completa' (spartito intero con le riprese, 150..400 note)
 *   layout       'any' (predefinito) | 'it' se il testo usa caratteri scomodi sulla tastiera US (accentate, apostrofo)
 *   beatsPerBar  quarti per battuta (4 = 4/4, 3 = 3/4, 1.5 = 3/8)
 *   pickup       quarti di levare prima della prima battuta (0 se il brano parte in battere)
 *   phrases      [{ text, notes: [{ midi, beats, rest? }] }]: un carattere del testo per nota, Spazio compreso.
 *                rest (facoltativo, battiti): l'ultima parte di beats è un respiro senza tasto, a passi di sedicesimo,
 *                sempre meno di beats. beats resta la durata totale: un motore che ignora rest tiene lo stesso ritmo.
 *                Nei brani dei primi livelli segna la pausa a fine frase o la pausa dello spartito.
 *                Caratteri ammessi: lettere (anche maiuscole), à è é ì ò ù, cifre, , . ; : ! ? ' - e lo Spazio
 *                (mai agli estremi della frase); al massimo 24 caratteri per frase e 40 frasi per brano.
 *   lyrics       facoltativo, solo per testi veri di pubblico dominio (modalità «testo della canzone»):
 *                { lang: 'it'|'en'|'nap', title?, source (fonte citata, con URL), note, phrases: [{ syllables, text }] }.
 *                Una frase di lyrics per ogni frase musicale, una sillaba per nota (syllables.length === notes.length).
 *                text = le sillabe unite: senza spazio dentro la parola, uno Spazio tra le parole; maiuscole e
 *                punteggiatura del testo originale. Ogni sillaba comincia con una lettera; due parole cantate su una
 *                nota sola (sinalefe) formano una sillaba con uno Spazio dentro («da è»). Confini di parola e
 *                posizioni delle sillabe: lyricSpans(frase). La frase musicale `text` resta quella della modalità normale.
 * Arrangiamenti propri: melodie di pubblico dominio (tradizionali, Beethoven, Petzold, Cottrau, Denza, Grieg, Offenbach,
 * Rossini) trascritte a mano, brani originali. «'O sole mio» è esclusa: nel 2002 il Tribunale di Torino ha riconosciuto
 * coautore della musica Alfredo Mazzucchi (morto nel 1972), quindi la melodia è protetta fino al 2042.
 * Le pause del pezzo originale sono assorbite dalla nota che le precede (si suona una nota per tasto); le note legate
 * sono una nota sola.
 */
(function (root) {
  'use strict';

  // Nomi delle note in MIDI (Do4 = 60)
  const N = { G3: 55, A3: 57, C4: 60, D4: 62, E4: 64, F4: 65, G4: 67, Gs4: 68, A4: 69, B4: 71,
    C5: 72, Ds5: 75, D5: 74, E5: 76, F3: 53, B3: 59, Gs5: 80, Gs3: 56, Fs4: 66, F5: 77, A5: 81,
    As3: 58, Ds4: 63, As4: 70, Fs5: 78, G5: 79 };
  // Nomi bemolle degli stessi tasti, per leggere i brani in tonalità con i bemolle (Mi♭, Si♭)
  Object.assign(N, { Bb3: N.As3, Eb4: N.Ds4, Ab4: N.Gs4, Bb4: N.As4, Eb5: N.Ds5 });
  /** "C4:1 D4:.5 A4:2r1 …" -> [{ midi, beats, rest? }]: «r1» = l'ultimo battito della nota è un respiro (campo rest). */
  const seq = (s) => s.trim().split(/\s+/).map((tok) => {
    const [n, d] = tok.split(':');
    const [b, r] = d.split('r');
    if (!(n in N)) throw new Error('nota sconosciuta ' + n);
    return r === undefined ? { midi: N[n], beats: Number(b) } : { midi: N[n], beats: Number(b), rest: Number(r) };
  });
  const phrase = (text, notes) => ({ text, notes: seq(notes) });
  /**
   * "Fra' Mar|ti|no cam|pa|na|ro" -> { syllables, text }: '|' separa le sillabe di una parola, lo Spazio le parole,
   * '_' unisce due parole cantate su una nota sola (sinalefe: "da_è" = la sillaba «da è»).
   */
  const sung = (s) => ({ syllables: s.split(/[ |]/).map((x) => x.replace(/_/g, ' ')), text: s.replace(/\|/g, '').replace(/_/g, ' ') });
  /**
   * Posizione di ogni sillaba nel testo della frase: [{ start, end, wordEnd }] (end esclusivo; wordEnd = ultima
   * sillaba della parola, seguita da uno Spazio o dalla fine). null se sillabe e testo non combaciano.
   */
  function lyricSpans(lp) {
    if (!lp || !Array.isArray(lp.syllables) || typeof lp.text !== 'string') return null;
    const out = [];
    let pos = 0;
    for (const s of lp.syllables) {
      if (!s || !lp.text.startsWith(s, pos)) return null;
      const start = pos;
      pos += s.length;
      const wordEnd = pos === lp.text.length || lp.text[pos] === ' ';
      out.push({ start, end: pos, wordEnd });
      if (lp.text[pos] === ' ') pos++;
    }
    return pos === lp.text.length && !lp.text.endsWith(' ') ? out : null;
  }

  // ---------- Testi veri (pubblico dominio, fonti nel campo source) ----------
  // Fra Martino: versione italiana anonima di «Frère Jacques». Sillabe per le due frasi del giro (14 + 18 note).
  const FM_TEXT_A = "Fra' Mar|ti|no cam|pa|na|ro dor|mi tu? dor|mi tu?";
  const FM_TEXT_B = 'Suo|na le cam|pa|ne, suo|na le cam|pa|ne: Din! don! dan! din! don! dan!';
  const FM_LYRICS = {
    lang: 'it',
    source: "Testo tradizionale anonimo, dalla scheda Fra' Martino della Teca digitale del Club Alpino Italiano, «Patrimoni " +
      "musicali della cultura alpina» (https://tecadigitale.cai.it/musica/ricerca_dettaglio.php?id=192194&tipo=partitura). " +
      "Varianti nelle raccolte citate dalla scheda: Guido Gabrielli, «Canzoni della montagna», Trento 1937, «Din! dan! don!» " +
      "(https://tecadigitale.cai.it/partiture/000014277_009.pdf); Carlo Pettinato, «Canti dell'Alpe», «Din, Don, Dan» " +
      '(https://tecadigitale.cai.it/partiture/000078045_083.pdf). ' +
      "Il titolo «Fra Martino campanaro» (non il testo integrale) è attestato nel 1930: L'Avvenire d'Italia, 7 ottobre 1930, p. 4 " +
      '(https://manoscrittisbhu.comune.udine.it/uploads/PERIODICI/avvenire_d_italia/1930/avvenire_d_Italia_19301007.pdf).',
    note: 'Versione italiana anonima e tradizionale di «Frère Jacques» (Francia, XVIII secolo), in raccolte a stampa da oltre ' +
      "70 anni: pubblico dominio (opera anonima, l. 633/1941 art. 27; la data della variante esatta scelta qui non è " +
      "documentata). Varianti diffuse: «Fra Martino» senza apostrofo, «suonan le " +
      'campane», «din don dan» senza punti esclamativi. «Suo-na» si canta su due note.',
  };
  // Twinkle, Twinkle, Little Star (Jane Taylor): prima strofa come si canta, con i primi due versi ripetuti alla fine.
  const TWINKLE_LYRICS = {
    lang: 'en',
    title: 'Twinkle, Twinkle, Little Star',
    source: 'Jane Taylor (1783-1824), «The Star», in Rhymes for the Nursery, Londra 1806; testo da Wikisource ' +
      '(https://en.wikisource.org/wiki/Rhymes_for_the_Nursery/The_Star), scansione della prima edizione su Wikimedia ' +
      'Commons (https://upload.wikimedia.org/wikipedia/commons/8/82/Rhymes_for_the_nursery_%281806%29.pdf).',
    note: "Autrice morta nel 1824: pubblico dominio. Nella poesia la strofa ha quattro versi; nel canto i primi due " +
      'tornano alla fine (forma A B A della melodia). «Diamond» si canta su due note: dia-mond. Il testo italiano ' +
      '«Brilla brilla la stellina» è escluso: traduzione recente senza autore né data certi.',
    phrases: [
      sung('Twin|kle, twin|kle, lit|tle star,'), sung('How I won|der what you are!'),
      sung('Up a|bove the world so high,'), sung('Like a dia|mond in the sky.'),
      sung('Twin|kle, twin|kle, lit|tle star,'), sung('How I won|der what you are!'),
    ],
  };

  // ---------- Pezzi di spartito che le versioni complete ripetono ----------
  // Fra Martino, un giro di 8 battute in due frasi: Do Re Mi Do ×2 | Mi Fa Sol ×2 (14 note), poi
  // Sol La Sol Fa Mi Do ×2 | Do Sol Do ×2 (18 note).
  const FM_A = 'C4:1 D4:1 E4:1 C4:1 C4:1 D4:1 E4:1 C4:1 E4:1 F4:1 G4:2 E4:1 F4:1 G4:2';
  const FM_B = 'G4:.5 A4:.5 G4:.5 F4:.5 E4:1 C4:1 G4:.5 A4:.5 G4:.5 F4:.5 E4:1 C4:1 C4:1 G3:1 C4:2 C4:1 G3:1 C4:2';
  // Brilla brilla: A (4 battute) B (4 battute) A, 14 note per parte.
  const BR_A = 'C4:1 C4:1 G4:1 G4:1 A4:1 A4:1 G4:2 F4:1 F4:1 E4:1 E4:1 D4:1 D4:1 C4:2';
  const BR_B = 'G4:1 G4:1 F4:1 F4:1 E4:1 E4:1 D4:2 G4:1 G4:1 F4:1 F4:1 E4:1 E4:1 D4:2';
  // Per Elisa, mano destra della prima parte (Breitkopf & Härtel 1888, edizione Mutopia 931). Numeri di battuta
  // senza il levare. Batt. 13: il Mi6 dell'ottava alta è riportato al Mi5 per stare nell'estensione (fino al La5).
  const PE = {
    open: 'E5:.25 Ds5:.25 E5:.25 Ds5:.25 E5:.25 B4:.25 D5:.25 C5:.25 A4:.75 C4:.25 E4:.25 A4:.25',   // levare, 1-2
    rise: 'B4:.75 E4:.25 Gs4:.25 B4:.25 C5:.75 E4:.25 E5:.25 Ds5:.25',                               // 3-4
    again: 'E5:.25 Ds5:.25 E5:.25 B4:.25 D5:.25 C5:.25 A4:.75 C4:.25 E4:.25 A4:.25',                  // 5-6
    close: 'E5:.25 Ds5:.25 E5:.25 B4:.25 D5:.25 C5:.25 A4:.75 C4:.25 E4:.25 A4:.25 B4:.75 E4:.25 C5:.25 B4:.25', // 5-7
    toB: 'A4:.75 B4:.25 C5:.25 D5:.25',                                                            // 8: verso la parte in Do
    up: 'E5:.75 G4:.25 F5:.25 E5:.25 D5:.75 F4:.25 E5:.25 D5:.25 C5:.75 E4:.25 D5:.25 C5:.25',        // 9-11
    bridge: 'B4:.75 E4:.25 E5:.75 E5:.25 E5:.75 Ds5:.25 E5:.75 Ds5:.25 E5:.25 Ds5:.25 E5:.25 Ds5:.25 E5:.25 B4:.25 D5:.25 C5:.25', // 12-15
    back: 'A4:.75 C4:.25 E4:.25 A4:.25 B4:.75 E4:.25 Gs4:.25 B4:.25 C5:.75 E4:.25 E5:.25 Ds5:.25',  // 16-18
  };
  // Inno alla gioia: A e A' (4 battute), B (batt. 9-11), poi la ripresa di A' con l'anticipo di Beethoven:
  // il Mi che apre A' arriva sul quarto tempo della batt. 12 ed è legato oltre la stanghetta (una nota da 2 quarti).
  const ODE_A = 'E4:1 E4:1 F4:1 G4:1 G4:1 F4:1 E4:1 D4:1 C4:1 C4:1 D4:1 E4:1 E4:1.5 D4:.5 D4:2';
  const ODE_A2 = 'E4:1 E4:1 F4:1 G4:1 G4:1 F4:1 E4:1 D4:1 C4:1 C4:1 D4:1 E4:1 D4:1.5 C4:.5 C4:2';
  const ODE_B = 'D4:1 D4:1 E4:1 C4:1 D4:1 E4:.5 F4:.5 E4:1 C4:1 D4:1 E4:.5 F4:.5 E4:1 D4:1';
  const ODE_B_A2 = 'C4:1 D4:1 G3:1 E4:2 E4:1 F4:1 G4:1 G4:1 F4:1 E4:1 D4:1 C4:1 C4:1 D4:1 E4:1 D4:1.5 C4:.5 C4:2';
  // Minuetto in Sol (Petzold, BWV Anh. 114) trasposto in Do, 3/4, dal Quaderno di Anna Magdalena Bach (Mutopia):
  // prima parte 16 battute, seconda 16, ognuna ripetuta. Abbellimenti (mordenti, acciaccature) omessi.
  const MI = {
    a: 'G4:1 C4:.5 D4:.5 E4:.5 F4:.5 G4:1 C4:1 C4:1 A4:1 F4:.5 G4:.5 A4:.5 B4:.5 C5:1 C4:1 C4:1',       // 1-4, 9-12
    b: 'F4:1 G4:.5 F4:.5 E4:.5 D4:.5 E4:1 F4:.5 E4:.5 D4:.5 C4:.5 B3:1 C4:.5 D4:.5 E4:.5 C4:.5 D4:3',  // 5-8
    c: 'F4:1 G4:.5 F4:.5 E4:.5 D4:.5 E4:1 F4:.5 E4:.5 D4:.5 C4:.5 D4:1 E4:.5 D4:.5 C4:.5 B3:.5 C4:3',  // 13-16
    d: 'E5:1 C5:.5 D5:.5 E5:.5 C5:.5 D5:1 G4:.5 A4:.5 B4:.5 G4:.5 C5:1 A4:.5 B4:.5 C5:.5 G4:.5 Fs4:1 E4:.5 Fs4:.5 D4:1', // 17-20
    e: 'D4:.5 E4:.5 Fs4:.5 G4:.5 A4:.5 B4:.5 C5:1 B4:1 A4:1 B4:1 D4:1 Fs4:1 G4:3',                    // 21-24
    f: 'G4:1 C4:.5 B3:.5 C4:1 A4:1 C4:.5 B3:.5 C4:1 G4:1 F4:1 E4:1 D4:.5 C4:.5 B3:.5 C4:.5 D4:1',     // 25-28
    g: 'G3:.5 A3:.5 B3:.5 C4:.5 D4:.5 E4:.5 F4:1 E4:1 D4:1 E4:.5 G4:.5 C4:1 B3:1 C4:3',               // 29-32
  };

  const SONGS = [
    {
      // Preparazione: solo F J D K e Spazio, quarti regolari, scala di Do vicina. Niente crome: al primo brano una
      // raffica di note fitte fa correre lo scorrimento al doppio senza preavviso. La frase 3 sale al Sol e si ferma
      // (sospesa), la 4 scende e chiude sul Do con una nota lunga.
      id: 'passi', title: 'Passi di casa', composer: 'Dieci Dita (originale)', style: 'classica',
      bpm: 60, level: 1, focus: 'Indici e medi sulla fila di casa: F, J, D, K e lo Spazio',
      variant: 'estratto', beatsPerBar: 4, pickup: 0,
      phrases: [
        phrase('fjf jfj', 'C4:1 D4:1 E4:1 D4:1 C4:1 D4:1 C4:2'),
        phrase('dkd kdk', 'E4:1 F4:1 G4:1 F4:1 E4:1 D4:1 E4:2'),
        phrase('fj dk fj dk', 'C4:1 D4:1 E4:1 F4:1 G4:1 F4:1 E4:1 D4:1 E4:1 F4:1 G4:2'),
        phrase('dkfj jfkd', 'G4:1 F4:1 E4:1 D4:1 C4:1 D4:1 E4:1 D4:1 C4:4'),
      ],
    },
    {
      // Fra Martino (tradizionale), in Do: Do Re Mi Do ×2 | Mi Fa Sol ×2 | Sol La Sol Fa Mi Do ×2 | Do Sol Do ×2.
      id: 'fra-martino', title: 'Fra Martino', composer: 'Tradizionale', style: 'classica',
      bpm: 96, level: 2, focus: 'Fila di casa completa con le prime salite: E e I, più la G',
      variant: 'estratto', beatsPerBar: 4, pickup: 0,
      phrases: [
        phrase('le dalie', 'C4:1 D4:1 E4:1 C4:1 C4:1 D4:1 E4:1 C4:1'),
        phrase('gigli gialli', 'E4:1 F4:1 G4:2 E4:1 F4:1 G4:2 G4:.5 A4:.5 G4:.5 F4:.5 E4:1 C4:1'),
        phrase('gialle dalie', 'G4:.5 A4:.5 G4:.5 F4:.5 E4:1 C4:1 C4:1 G3:1 C4:2 C4:1 G3:1 C4:2'),
      ],
      // Testo vero: le frasi musicali qui sono 8 + 12 + 12 note, il testo si divide di conseguenza.
      lyrics: Object.assign({}, FM_LYRICS, { phrases: [
        sung("Fra' Mar|ti|no cam|pa|na|ro"),
        sung('dor|mi tu? dor|mi tu? Suo|na le cam|pa|ne,'),
        sung('suo|na le cam|pa|ne: Din! don! dan! din! don! dan!'),
      ] }),
    },
    {
      // Brilla brilla (melodia francese tradizionale, XVIII secolo), in Do, sei frasi di due battute.
      id: 'brilla', title: 'Brilla brilla', composer: 'Tradizionale', style: 'classica',
      bpm: 88, level: 2, focus: 'Parole brevi con R, O, U, N, M, V: lasciare la fila di casa e tornarci',
      variant: 'estratto', beatsPerBar: 4, pickup: 0,
      phrases: [
        phrase('la luna', 'C4:1 C4:1 G4:1 G4:1 A4:1 A4:1 G4:2'),
        phrase('il sole', 'F4:1 F4:1 E4:1 E4:1 D4:1 D4:1 C4:2'),
        phrase('il mare', 'G4:1 G4:1 F4:1 F4:1 E4:1 E4:1 D4:2'),
        phrase('la neve', 'G4:1 G4:1 F4:1 F4:1 E4:1 E4:1 D4:2'),
        phrase('di sera', 'C4:1 C4:1 G4:1 G4:1 A4:1 A4:1 G4:2'),
        phrase('sorridi', 'F4:1 F4:1 E4:1 E4:1 D4:1 D4:1 C4:2'),
      ],
      lyrics: TWINKLE_LYRICS,
    },
    {
      // Fra Martino come canone: in coro ogni voce entra due battute dopo l'altra; qui una voce sola canta il giro
      // cinque volte, con parole nuove a ogni giro.
      id: 'fra-martino-canone', title: 'Fra Martino (canone)', composer: 'Tradizionale', style: 'classica',
      bpm: 96, level: 3, focus: 'Testo lungo in minuscolo: cinque giri del canone, parole nuove a ogni giro',
      variant: 'completa', beatsPerBar: 4, pickup: 0,
      phrases: [
        phrase('fra martino va', FM_A), phrase('sale le scale buie', FM_B),
        phrase('poi tira forte', FM_A), phrase('e la campana suona', FM_B),
        phrase('il borgo dorme', FM_A), phrase('e piano si sveglia', FM_B),
        phrase('il fornaio ora', FM_A), phrase('sforna le pagnotte', FM_B),
        phrase('il frate canta', FM_A), phrase('e lieto va a letto', FM_B),
      ],
      // Testo vero: una voce del canone canta la strofa intera a ogni giro.
      lyrics: Object.assign({}, FM_LYRICS, {
        phrases: Array.from({ length: 10 }, (_, i) => sung(i % 2 ? FM_TEXT_B : FM_TEXT_A)),
      }),
    },
    {
      // Brilla brilla completa: quattro strofe sulla forma A B A.
      id: 'brilla-completa', lyricsWhy: 'testo solo nella versione breve', title: 'Brilla brilla (completa)', composer: 'Tradizionale', style: 'classica',
      bpm: 88, level: 3, focus: 'Quattro strofe in minuscolo: frasi vere da scrivere senza fermarsi',
      variant: 'completa', beatsPerBar: 4, pickup: 0,
      phrases: [
        phrase('brilla la luce', BR_A), phrase('sopra il mondo', BR_B), phrase('come una gemma', BR_A),
        phrase('quando il sole', BR_A), phrase('dorme nel mare', BR_B), phrase('tu ti risvegli', BR_A),
        phrase('guidi chi vaga', BR_A), phrase('nel bosco buio', BR_B), phrase('fino alla casa', BR_A),
        phrase('piccola stella', BR_A), phrase('brilla per noi', BR_B), phrase('fino al giorno', BR_A),
      ],
    },
    {
      // Per Elisa (Beethoven, WoO 59), estratto della prima parte in La minore, 3/8: sedicesimi = 0,25 quarti.
      // Levare Mi-Re♯; le pause della mano destra sono assorbite nella nota lunga (La, Si, Do).
      id: 'per-elisa', title: 'Per Elisa', composer: 'Ludwig van Beethoven', style: 'classica',
      bpm: 60, level: 3, focus: 'Fila in basso: M, N, V, C e la P; gruppi veloci di sedicesimi',
      variant: 'estratto', beatsPerBar: 1.5, pickup: 0.5,
      phrases: [
        phrase('la mano vola', 'E5:.25 Ds5:.25 E5:.25 Ds5:.25 E5:.25 B4:.25 D5:.25 C5:.25 A4:.75 C4:.25 E4:.25 A4:.25'),
        phrase('e scende', 'B4:.75 E4:.25 Gs4:.25 B4:.25 C5:.75 E4:.25 E5:.25 Ds5:.25'),
        phrase('poi torna lieve', 'E5:.25 Ds5:.25 E5:.25 B4:.25 D5:.25 C5:.25 A4:.75 C4:.25 E4:.25 A4:.25 B4:.75 E4:.25 C5:.25 B4:.25 A4:1'),
      ],
    },
    {
      // Motivo pop originale in Do, 4/4: sincopi (quarto puntato, croma puntata + semicroma) e ritornello che sale al Do alto.
      id: 'piazza-viva', title: 'Piazza viva', composer: 'Dieci Dita (originale)', style: 'pop',
      bpm: 104, level: 4, focus: 'Lettere rare: Q, Z, B e V, su un ritmo sincopato',
      variant: 'estratto', beatsPerBar: 4, pickup: 0,
      phrases: [
        phrase('quanta luce', 'E4:.5 G4:.5 A4:1 G4:.5 E4:.5 D4:1 C4:.5 D4:.5 E4:1.5 D4:.5 C4:1'),
        phrase('piazza viva', 'E4:.5 G4:.5 A4:1 G4:.5 C5:.5 B4:1 A4:.5 G4:.5 A4:1.5 B4:.5 C5:1'),
        phrase('e balla qui', 'C5:.75 C5:.25 B4:.5 A4:.5 G4:1 E4:1 F4:.5 G4:.5 A4:.5 G4:.5 E4:2'),
        phrase('un bel giro', 'C5:.75 C5:.25 B4:.5 A4:.5 G4:1 A4:1 G4:.5 E4:.5 D4:.5 E4:.5 C4:2'),
      ],
    },
    {
      // Per Elisa, prima parte completa con le due riprese: batt. 1-8 due volte (prima e seconda volta), poi la parte
      // in Do (batt. 9-22) due volte. Fine sul La della seconda volta, dove comincia la parte centrale in Fa.
      id: 'per-elisa-completa', title: 'Per Elisa (prima parte)', composer: 'Ludwig van Beethoven', style: 'classica',
      bpm: 60, level: 5, focus: 'Testo lungo in minuscolo sui sedicesimi: tutta la prima parte con le riprese',
      variant: 'completa', beatsPerBar: 1.5, pickup: 0.5,
      phrases: [
        phrase('la mano vola', PE.open),
        phrase('e scende', PE.rise),
        phrase('poi torna leggera', PE.close + ' A4:1 E5:.25 Ds5:.25'),
        phrase('ogni tasto', PE.again),
        phrase('una voce', PE.rise),
        phrase('che parla di elisa', PE.close + ' ' + PE.toB),
        phrase('poi di colpo', PE.up),
        phrase('il cielo si apre', PE.bridge),
        phrase('un raggio di', PE.back),
        phrase('sole tocca i vetri', PE.close + ' ' + PE.toB),
        phrase('poi di nuovo', PE.up),
        phrase('il cuore si apre', PE.bridge),
        phrase('e canta solo', PE.back),
        phrase('a te cara elisa', PE.close + ' A4:1'),
      ],
    },
    {
      // Brano elettronico originale in La minore, 4/4: arpeggi a crome regolari sul giro Lam | Fa | Sol | Do | Mi | Lam.
      id: 'impulso', title: 'Impulso', composer: 'Dieci Dita (originale)', style: 'elettronica',
      bpm: 124, level: 5, focus: 'Tutte le lettere, H compresa, su arpeggi a crome regolari',
      variant: 'estratto', beatsPerBar: 4, pickup: 0,
      phrases: [
        phrase('basso che batte', 'A3:.5 C4:.5 E4:.5 A4:.5 C5:.5 A4:.5 E4:.5 C4:.5 A3:.5 C4:.5 E4:.5 A4:.5 B4:.5 C5:.5 A4:1'),
        phrase('zig zag di luce', 'F3:.5 A3:.5 C4:.5 F4:.5 A4:.5 F4:.5 C4:.5 A3:.5 G3:.5 B3:.5 D4:.5 G4:.5 B4:.5 D5:.5 B4:1'),
        phrase('il ritmo cresce', 'C4:.5 E4:.5 G4:.5 C5:.5 E5:.5 C5:.5 G4:.5 E4:.5 E4:.5 Gs4:.5 B4:.5 E5:.5 Gs5:.5 E5:.5 B4:1'),
        phrase('notte di neon', 'A3:.5 C4:.5 E4:.5 A4:.5 C5:.5 E5:.5 C5:.5 A4:.5 C5:.5 B4:.5 A4:.5 E4:.5 A4:2'),
      ],
    },
    {
      // Inno alla gioia completo (Beethoven, Nona sinfonia): tema A A' | B A' | B A' con l'anticipo legato, due strofe
      // come nel finale (prima i violoncelli, poi le viole). Parole proprie, liberamente ispirate a Schiller.
      id: 'ode-completa', lyricsWhy: 'testo originale in tedesco, non adatto alla tastiera', title: 'Inno alla gioia (completo)', composer: 'Ludwig van Beethoven', style: 'classica',
      bpm: 160, level: 6, focus: 'Maiuscole e punteggiatura: virgole, due punti, punto esclamativo',
      variant: 'completa', beatsPerBar: 4, pickup: 0,
      phrases: [
        phrase('Gioia, sei luce', ODE_A), phrase('scesa dal sole:', ODE_A2),
        phrase('entriamo lieti', ODE_B), phrase('nel tuo regno! Ora', ODE_B_A2),
        phrase('siamo fratelli', ODE_B), phrase('e sorelle. Evviva!', ODE_B_A2),
        phrase('Chi trova amici', ODE_A), phrase('veri e sinceri,', ODE_A2),
        phrase('canti con noi:', ODE_B), phrase('la festa comincia!', ODE_B_A2),
        phrase('Abbracciatevi,', ODE_B), phrase('voi, milioni, ora!', ODE_B_A2),
      ],
    },
    {
      // Minuetto in Sol, BWV Anh. 114: di Christian Petzold (1677-1733), a lungo attribuito a Bach. In Do, 3/4,
      // tutte e due le parti con la ripresa. Il testo racconta la sua storia, con le date in cifre.
      id: 'minuetto', title: 'Minuetto in Sol', composer: 'Christian Petzold (attribuito a Bach)', style: 'classica',
      bpm: 100, level: 7, focus: 'Cifre, maiuscole e punteggiatura: date e numeri dentro frasi vere',
      variant: 'completa', beatsPerBar: 3, pickup: 0,
      phrases: [
        phrase('Autunno 1725: la', MI.a), phrase('giovane Anna, 24', MI.b),
        phrase('anni, riceve dal', MI.a), phrase('marito un album.', MI.c),
        phrase('Lei ci copia, al', MI.a), phrase('numero 4, questo', MI.b),
        phrase('Minuetto in Sol.', MI.a), phrase('Diventa celebre.', MI.c),
        phrase('Per molto tempo, in', MI.d), phrase('tanti pensano', MI.e),
        phrase('a Bach; solo nel', MI.f), phrase('1979 si scopre', MI.g),
        phrase('il suo vero autore:', MI.d), phrase('Petzold, nato', MI.e),
        phrase('nel 1677, attivo', MI.f), phrase('a Dresda. Bis!', MI.g),
      ],
    },
    {
      // Brano elettronico originale in La minore, 4/4: arpeggi a crome su Lam | Fa | Do | Sol, poi il conto alla
      // rovescia a un numero per tempo (cifra, virgola, Spazio sul La basso come un tic) che scende la scala fino al La.
      id: 'conto-alla-rovescia', title: 'Conto alla rovescia', composer: 'Dieci Dita (originale)', style: 'elettronica',
      bpm: 120, level: 7, focus: 'Tutta la tastiera: cifre, accenti, apostrofo, punto e virgola, trattino',
      variant: 'completa', layout: 'it', beatsPerBar: 4, pickup: 0,
      phrases: [
        phrase('Ultima notte del 2026:', 'A3:.5 C4:.5 E4:.5 A4:.5 C5:.5 E5:.5 C5:.5 A4:.5 F4:.5 C4:.5 A3:.5 C4:.5 F4:.5 A4:.5 C5:.5 A4:.5 G4:.5 E4:.5 C4:.5 E4:.5 G4:.5 C5:1.5'),
        phrase("in piazza c'è già gente;", 'A3:.5 C4:.5 E4:.5 A4:.5 C5:.5 E5:.5 C5:.5 A4:.5 F4:.5 C4:.5 A3:.5 C4:.5 F4:.5 A4:.5 C5:.5 A4:.5 D4:.5 B3:.5 G3:1 B3:.5 D4:1 G4:.5 E5:1 C5:3'),
        phrase('si balla e si ride.', 'A3:.5 C4:.5 F4:.5 A4:.5 C5:.5 A4:.5 F4:.5 C4:.5 G3:.5 B3:.5 D4:.5 G4:.5 B4:.5 D5:.5 B4:.5 G4:.5 E4:.5 C4:.5 A4:3'),
        phrase('Pronti? Tocca a noi!', 'A3:.5 C4:.5 F4:.5 A4:.5 C5:.5 A4:.5 F4:.5 C4:.5 G3:.5 B3:.5 D4:.5 G4:.5 B4:.5 D5:.5 B4:.5 G4:.5 E4:.5 B3:.5 Gs3:1 Gs4:2'),
        phrase('10, 9, 8, 7, 6, 5, 4, 3,', 'E5:.25 E5:.25 E5:.25 A3:.25 D5:.5 D5:.25 A3:.25 C5:.5 C5:.25 A3:.25 B4:.5 B4:.25 A3:.25 ' +
          'A4:.5 A4:.25 A3:.25 G4:.5 G4:.25 A3:.25 F4:.5 F4:.25 A3:.25 E4:.5 E4:.5'),
        phrase('2, 1, 0: Buon 2027!', 'D4:.5 D4:.25 A3:.25 C4:.5 C4:.25 A3:.25 B3:.5 B3:.5 A3:.5 C4:.5 E4:.5 A4:.5 C5:.5 E5:.5 ' +
          'E5:.25 D5:.25 C5:.25 B4:.25 A4:1'),
        phrase('Più luce, più città:', 'A3:.5 C4:.5 E4:.5 A4:.5 C5:.5 E5:.5 C5:.5 A4:.5 F4:.5 C4:.5 A3:.5 C4:.5 F4:.5 A4:.5 C5:.5 A4:.5 G4:.5 E4:.5 C4:1 C5:2'),
        phrase("l'anno nuovo è già qui.", 'A3:.5 C4:.5 F4:.5 A4:.5 C5:.5 A4:.5 F4:.5 C4:.5 G3:.5 B3:.5 D4:.5 G4:.5 B4:.5 D5:.5 B4:.5 G4:.5 G4:.5 E4:.5 C4:.5 E4:.5 G4:.5 C5:.5 C5:1'),
        phrase("Si balla fino all'una -", 'A3:.5 C4:.5 E4:.5 A4:.5 C5:.5 E5:.5 C5:.5 A4:.5 F4:.5 C4:.5 A3:.5 C4:.5 F4:.5 A4:.5 C5:.5 A4:.5 D4:.5 B3:.5 G3:.5 B3:.5 D4:.5 G4:.5 G4:1'),
        phrase('e ancora, e ancora!', 'A3:.5 C4:.5 F4:.5 A4:.5 C5:.5 A4:.5 F4:.5 C4:.5 G3:.5 B3:.5 D4:.5 G4:.5 B4:.5 D5:.5 B4:.5 G4:.5 E4:.5 C4:.5 A4:3'),
      ],
    },
  ];

  // ---------- Repertorio aggiunto: popolari italiane, classica veloce, elettronica ----------
  // Livello e recommendedPct vengono dalle misure di js/suona/metrics.js (i test controllano che coincidano).
  // Melismi (due note legate su una sillaba) diventano una nota sola: altezza della nota sul tempo, durata sommata;
  // se la prima è un passaggio cromatico (Mi naturale in Si bemolle) resta la nota d'arrivo. Così ogni nota ha la sua
  // sillaba anche nella modalità «testo della canzone».
  const SL_LYRICS = {
    lang: 'it',
    title: 'Santa Lucia',
    source: "Testo italiano di Enrico Cossovich (1822-1911) sulla barcarola di Teodoro Cottrau (1827-1879), pubblicata a " +
      "Napoli nel 1849; testo dalla voce «Santa Lucia (brano musicale)» di Wikipedia " +
      '(https://it.wikipedia.org/wiki/Santa_Lucia_(brano_musicale)), con le date di Cossovich; date di Cottrau dalla ' +
      'voce «Teodoro Cottrau» (https://it.wikipedia.org/wiki/Teodoro_Cottrau). I primi versi e la sinalefe «da è» su ' +
      'una nota sola sono confermati dalla stampa ottocentesca di G. Braga, «Santa Lucia, chanson napolitaine», su ' +
      'Wikimedia Commons (https://commons.wikimedia.org/wiki/File:Santa_Lucia_(IA_b10277377).pdf).',
    note: 'Autori morti nel 1879 (musica) e nel 1911 (testo italiano), oltre 70 anni fa: pubblico dominio. Prima strofa ' +
      'e ritornello. Due parole su una nota (sinalefe): «da è», «ro il», «te al». Il testo napoletano originale di ' +
      'Michele Zezza è escluso: date dell autore non verificate.',
    phrases: [
      sung("Sul ma|re luc|ci|ca l'a|stro d'ar|gen|to;"),
      sung("pla|ci|da_è l'on|da, pro|spe|ro_il ven|to."),
      sung("Ve|ni|te_al|l'a|gi|le bar|chet|ta mi|a!"),
      sung('San|ta Lu|ci|a, San|ta Lu|ci|a!'),
    ],
  };
  const FUN_LYRICS = {
    lang: 'nap',
    title: 'Funiculì funiculà',
    source: 'Peppino (Giuseppe) Turco (1846-1903) e Luigi Denza (1846-1922), «Funiculì-Funiculà, canzone popolare di ' +
      'Piedigrotta pel 1880», Milano, G. Ricordi & C. (lastra 47127), ritornello come stampato sotto la voce: scansione ' +
      'su Wikimedia Commons (https://commons.wikimedia.org/wiki/File:Funicul%C3%AC_Funicul%C3%A0_original_sheet_music.pdf). ' +
      'Date di Turco: https://it.wikipedia.org/wiki/Giuseppe_Turco; di Denza: https://it.wikipedia.org/wiki/Luigi_Denza.',
    note: 'Autori morti nel 1903 e nel 1922: pubblico dominio. Grafia della stampa Ricordi («Jammo», «ncoppa» senza ' +
      "apostrofo); altre edizioni scrivono «Jamme», «'ncoppa». Solo il ritornello: la strofa ha note tenute su più battute.",
    phrases: [
      sung('Jam|mo jam|mo ncop|pa, jam|mo, jà'),
      sung('jam|mo jam|mo ncop|pa, jam|mo,'),
      sung('jà Fu|ni|cu|lì fu|ni|cu|là fu|ni|cu|lì fu|ni|cu|là'),
      sung('ncop|pa jam|mo jà fu|ni|cu|lì fu|ni|cu|là'),
    ],
  };
  // In the Hall of the Mountain King (Grieg, Peer Gynt op. 23/46), tema in Si minore trasposto in La minore:
  // A = batt. 1-2 e 3-4, B = la risposta sulla dominante (Mi maggiore). Confronto: esempio LilyPond della voce
  // https://en.wikipedia.org/wiki/In_the_Hall_of_the_Mountain_King (melodia storica; la trascrizione qui è nostra).
  const TROLL = {
    a1: 'A3:.5 B3:.5 C4:.5 D4:.5 E4:.5 C4:.5 E4:1 Ds4:.5 B3:.5 Ds4:1 D4:.5 As3:.5 D4:1',
    a2: 'A3:.5 B3:.5 C4:.5 D4:.5 E4:.5 C4:.5 E4:.5 A4:.5 G4:.5 E4:.5 C4:.5 E4:.5 G4:2r1',
    b1: 'E4:.5 Fs4:.5 Gs4:.5 A4:.5 B4:.5 Gs4:.5 B4:1 C5:.5 Gs4:.5 C5:1 B4:.5 Gs4:.5 B4:1',
    b2: 'E4:.5 Fs4:.5 Gs4:.5 A4:.5 B4:.5 Gs4:.5 B4:1 C5:.5 Gs4:.5 C5:1 B4:2r1',
  };
  // Galop infernal (Offenbach, Orphée aux enfers), tema del can-can in Sol, battute da 4 quarti. Confronto: sezione
  // K:G (finali 1 e 4) dell'ABC di John Chambers, arrangiamento moderno della melodia storica:
  // https://abcnotation.com/tunePage?a=trillian.mit.edu/~jc/music/abc/classical/Offenbach_Jacques/Galop/0000
  const CAN = {
    a: 'G4:2 A4:.5 C5:.5 B4:.5 A4:.5 D5:1 D5:1 D5:.5 E5:.5 B4:.5 C5:.5',
    b: 'A4:1 A4:1 A4:.5 C5:.5 B4:.5 A4:.5 G4:.5 G5:.5 Fs5:.5 E5:.5 D5:.5 C5:.5 B4:.5 A4:.5',
    end: 'A4:1 A4:1 A4:.5 C5:.5 B4:.5 A4:.5 G4:.5 D5:.5 A4:.5 B4:.5 G4:2',
  };
  // Guglielmo Tell, finale dell'ouverture (Rossini): tema della cavalcata in Do, levare di due crome. Confronto: prime
  // otto battute dell'ABC «William Tell Overture» (arr. Hugh Barwell, moderno), Sol acuto legato su 2,5 battiti:
  // https://abcnotation.com/tunePage?a=trillian.mit.edu/~jc/music/abc/mirror/LesterBailey/melnets_big_abc_file/15528
  const TELL = {
    a: 'G4:.5 G4:.5 G4:1 G4:.5 G4:.5 G4:1 G4:1 C5:1 D5:1 E5:1 G4:.5 G4:.5',
    b: 'G4:1 G4:.5 G4:.5 C5:1 E5:1 D5:1 B4:1 G4:1 G4:.5 G4:.5',
    c: 'G4:1 G4:.5 G4:.5 G4:1 G4:1 C5:1 D5:1 E5:1 C5:.5 E5:.5',
    d: 'G5:2.5 F5:.5 E5:.5 D5:.5 C5:1 E5:1 C5:1',
  };

  const ADDED = [
    {
      // Santa Lucia (Cottrau), in Si bemolle, 3/4: prima strofa (8 battute) e ritornello con la seconda volta.
      id: 'santa-lucia', title: 'Santa Lucia', composer: 'Teodoro Cottrau', style: 'popolare italiana',
      bpm: 90, level: 3, recommendedPct: 100, focus: 'Fila di casa e prime salite a tempo di barcarola, con un respiro a fine frase',
      variant: 'estratto', beatsPerBar: 3, pickup: 0,
      phrases: [
        phrase('sul mare va', 'F4:1 F4:1.5 Bb4:.5 Bb4:.5 A4:.5 A4:2 Eb4:1 Eb4:1.5 G4:.5 G4:1 F4:2r1'),
        phrase('onda lenta', 'D4:1 G4:1.5 F4:.5 F4:1 Eb4:2 Eb4:1 D4:1 C4:1 G4:1 F4:2r1'),
        phrase('salpa piano', 'D5:1 C5:1 Bb4:1 A4:.5 G4:.5 C5:2 C5:1 Bb4:1 G4:1 F4:1 Bb4:2r1'),
        phrase('mare calmo', 'D5:1 Bb4:1 F4:1 Eb4:1 C5:2 C5:1 D5:1.5 C5:.5 C5:1 Bb4:2r1'),
      ],
      lyrics: SL_LYRICS,
    },
    {
      // Funiculì funiculà (Denza), ritornello in Mi bemolle, 6/8 contato in quarti (3 per battuta): «Jammo, jammo»
      // due volte, poi «funiculì, funiculà» sulla stessa nota mentre l'accompagnamento sale. Pause dello spartito
      // dentro la nota precedente (rest). La seconda frase sfocia nel «jà» della terza, come nello spartito.
      id: 'funiculi', title: 'Funiculì funiculà', composer: 'Luigi Denza', style: 'popolare italiana',
      bpm: 120, level: 3, recommendedPct: 85, focus: 'Note ribattute: la stessa lettera tre volte di fila senza perdere il tempo',
      variant: 'estratto', beatsPerBar: 3, pickup: 0,
      phrases: [
        phrase('sale sale', 'D5:1.5 C5:1.5r1 D5:1.5 C5:1.5r1 Eb5:1 D5:.5 C5:1 Eb5:.5 D5:3r.5'),
        phrase('corre su', 'D5:1.5 C5:1.5r1 D5:1.5 C5:1.5r1 Eb5:1 D5:.5 C5:1 Eb5:.5'),
        phrase('funicolare veloce', 'Bb4:1r.5 G4:.5 G4:1 G4:.5 G4:1 G4:.5 G4:1 G4:.5 G4:1 G4:.5 G4:1 G4:.5 G4:1 G4:.5 G4:1 G4:.5 Eb5:3'),
        phrase('fino al cielo', 'F5:1 Eb5:.5 C5:1 Eb5:.5 Bb4:1r.5 G4:.5 G4:1 Ab4:.5 Bb4:1 Ab4:.5 G4:1 F4:.5 Eb4:3r2'),
      ],
      lyrics: FUN_LYRICS,
    },
    {
      // Nell'antro del re della montagna (Grieg, 1875), tema a crome: A due volte, poi la risposta B.
      id: 're-della-montagna', title: "Nell'antro del re della montagna", composer: 'Edvard Grieg', style: 'classica',
      bpm: 138, level: 4, recommendedPct: 55, focus: 'Crome di fila che salgono a scala: dita regolari, poi la corsa',
      variant: 'estratto', beatsPerBar: 4, pickup: 0,
      phrases: [
        phrase('troll in fila', TROLL.a1), phrase('sotto la rupe', TROLL.a2),
        phrase('zitti e lenti', TROLL.a1), phrase('il re ci vede', TROLL.a2),
        phrase('ora tutti via', TROLL.b1), phrase('fuga veloce', TROLL.b2),
      ],
    },
    {
      // Can-can, dal Galop infernal di Orfeo all'inferno (Offenbach, 1858): prima parte con la ripresa e il finale.
      id: 'can-can', title: 'Can-can', composer: 'Jacques Offenbach', style: 'classica',
      bpm: 150, level: 3, recommendedPct: 45, focus: 'Crome veloci in salita e in discesa, con le note ribattute del galop',
      variant: 'estratto', beatsPerBar: 4, pickup: 0,
      phrases: [
        phrase('su le gambe', CAN.a), phrase('giro dopo giro', CAN.b),
        phrase('salta forte', CAN.a), phrase('gran finale', CAN.end),
      ],
    },
    {
      // Guglielmo Tell (Rossini, 1829), finale dell'ouverture: il ritmo di galoppo «ta-ta-tam» in Do.
      id: 'guglielmo-tell', title: 'Guglielmo Tell (finale)', composer: 'Gioachino Rossini', style: 'classica',
      bpm: 140, level: 3, recommendedPct: 75, focus: 'Ritmo di galoppo: due lettere rapide e una lunga, sempre a tempo',
      variant: 'estratto', beatsPerBar: 4, pickup: 1,
      phrases: [
        phrase('in sella ora', TELL.a), phrase('via veloce', TELL.b),
        phrase('la freccia', TELL.c), phrase('e vince', TELL.d),
      ],
    },
    {
      // Synthwave originale in La minore, lento e legato sul giro Lam | Fa | Do | Sol, note lunghe e respiri.
      id: 'viale-di-neon', title: 'Viale di neon', composer: 'Dieci Dita (originale)', style: 'elettronica',
      bpm: 88, level: 3, recommendedPct: 100, focus: 'Note lunghe e legate: parole intere a passo lento, con un respiro',
      variant: 'estratto', beatsPerBar: 4, pickup: 0,
      phrases: [
        phrase('neon sul viale', 'A4:1 C5:1 E5:1.5 D5:.5 C5:1 B4:1 A4:2 G4:1 A4:1 B4:1.5 C5:.5 B4:1 G4:1 E4:2r1'),
        phrase('auto nella notte', 'F4:1 A4:1 C5:1.5 B4:.5 A4:1 G4:1 F4:1 E4:1 F4:1 A4:1 C5:1 E5:1 D5:.5 C5:.5 B4:1 C5:2r1'),
        phrase('guido piano', 'A4:1 C5:1 E5:2 G5:1 F5:.5 E5:.5 D5:2 C5:1 D5:1 E5:2 E5:4r1'),
        phrase('fino al mare', 'E5:1 D5:1 C5:1.5 B4:.5 A4:1 G4:1 E4:2 F4:1 G4:1 A4:1 B4:1 A4:4r1'),
      ],
    },
    {
      // House originale in La minore, 4/4 a 124: riff di crome con l'accento in levare, come la cassa in quattro.
      id: 'quattro-quarti', title: 'Quattro quarti', composer: 'Dieci Dita (originale)', style: 'elettronica',
      bpm: 124, level: 3, recommendedPct: 55, focus: 'Riff di crome con il salto in levare, B e V comprese, su un ritmo che gira',
      variant: 'estratto', beatsPerBar: 4, pickup: 0,
      phrases: [
        phrase('batti il tempo', 'A4:.5 C5:.5 A4:.5 E5:1 D5:.5 C5:.5 A4:.5 G4:.5 A4:.5 C5:.5 A4:.5 G4:.5 E4:.5 A4:1'),
        phrase('basso che vibra', 'A4:.5 C5:.5 A4:.5 E5:.5 E5:.5 D5:.5 C5:.5 D5:.5 E5:.5 G5:.5 E5:.5 D5:.5 C5:.5 D5:.5 E5:1'),
        phrase('braccia in alto', 'F4:.5 A4:.5 F4:.5 C5:.5 C5:.5 B4:.5 A4:.5 F4:.5 G4:.5 B4:.5 D5:.5 B4:.5 G4:.5 B4:.5 D5:1'),
        phrase('fino a domani', 'A4:.5 C5:.5 A4:.5 E5:1 D5:.5 C5:.5 A4:.5 C5:.5 B4:.5 G4:.5 E4:.5 G4:.5 A4:1.5'),
      ],
    },
    {
      // Chiptune originale in Do, 4/4 a 140: arpeggi a crome come i giochi a 8 bit, testo da videogioco con
      // maiuscole e punteggiatura (nessuna cifra, nessun accento: suonabile anche con la tastiera US).
      id: 'otto-bit', title: 'Otto bit', composer: 'Dieci Dita (originale)', style: 'elettronica',
      bpm: 140, level: 6, recommendedPct: 55, focus: 'Maiuscole e punteggiatura su arpeggi a 8 bit: due punti, virgole, ? e !',
      variant: 'estratto', beatsPerBar: 4, pickup: 0,
      phrases: [
        phrase('Premi Start!', 'C5:.5 E5:.5 G5:.5 C5:.5 E5:.5 G5:.5 E5:.5 C5:.5 D5:.5 F5:.5 A5:1 G5:2'),
        phrase('Si parte: salta,', 'A4:.5 C5:.5 E5:.5 A5:.5 G5:.5 E5:.5 C5:.5 E5:.5 F4:.25 A4:.25 C5:.5 F5:.5 E5:.5 C5:.5 A4:.5 G4:1'),
        phrase('corri, prendi.', 'G4:.5 B4:.5 D5:.5 G5:.5 F5:.5 D5:.5 B4:.5 D5:.5 C5:.5 E5:.5 G5:.5 E5:.5 D5:1 G4:1'),
        phrase('Un mostro? Via!', 'E5:.5 E5:.5 G5:.5 E5:.5 C5:.5 C5:.5 C5:1 Ds5:.25 Ds5:.25 Fs5:.5 Ds5:.5 B4:.5 Ds5:.5 Fs5:.5 B4:1'),
        phrase('Ultimo salto...', 'A4:.5 C5:.5 E5:.5 A5:.5 G5:.5 E5:.5 D5:.5 E5:.5 F5:.5 E5:.5 D5:.5 C5:.5 B4:.5 C5:.5 D5:1'),
        phrase('Hai vinto!', 'G4:.5 B4:.5 D5:.5 F5:.5 E5:1 D5:1 C5:.5 E5:.5 G5:1 C5:2'),
      ],
    },
  ];
  // Il catalogo resta in ordine di livello: i brani aggiunti vanno dopo quelli esistenti dello stesso livello.
  SONGS.push(...ADDED);
  // Percorso a tappe (js/suona/percorso.js, caricato prima): studi e canzoni di ripasso nuove, poi le annotazioni
  // newLetters/letters sui brani del percorso (anche Passi di casa, Fra Martino e Brilla brilla).
  const P = (root.DDSuona && root.DDSuona.PERCORSO) || (typeof require === 'function' ? require('./percorso.js') : null);
  if (P) SONGS.push(...P.STUDIES, ...P.PATH_SONGS);
  SONGS.sort((a, b) => a.level - b.level);
  if (P) P.annotate(SONGS);

  if (typeof module !== 'undefined' && module.exports) module.exports = { SONGS, lyricSpans };
  root.DDSuona = Object.assign(root.DDSuona || {}, { SONGS, lyricSpans });
})(typeof globalThis !== 'undefined' ? globalThis : this);
