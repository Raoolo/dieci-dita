/* Prova "Suona": catalogo di brani extra (l'Inno alla gioia resta in core.js).
 * Solo dati, nessuna dipendenza, richiedibile da Node. Espone window.DDSuona.SONGS e module.exports = { SONGS }.
 *
 * Brano: { id, title, composer, style, bpm, level, focus, beatsPerBar, pickup, phrases }
 *   style        'classica' | 'pop' | 'elettronica'
 *   bpm          tempo di riferimento, in quarti al minuto (60..160)
 *   level        1..5, dal più facile
 *   focus        cosa si allena, in breve
 *   beatsPerBar  quarti per battuta (4 = 4/4, 1.5 = 3/8)
 *   pickup       quarti di levare prima della prima battuta (0 se il brano parte in battere)
 *   phrases      [{ text, notes: [{ midi, beats }] }]: un carattere del testo per nota, Spazio compreso.
 * Arrangiamenti propri: melodie di pubblico dominio (tradizionali, Beethoven) trascritte a mano, due brani originali.
 * Le pause del pezzo originale sono assorbite dalla nota che le precede (si suona una nota per tasto).
 */
(function (root) {
  'use strict';

  // Nomi delle note in MIDI (Do4 = 60)
  const N = { G3: 55, A3: 57, C4: 60, D4: 62, E4: 64, F4: 65, G4: 67, Gs4: 68, A4: 69, B4: 71,
    C5: 72, Ds5: 75, D5: 74, E5: 76, F3: 53, B3: 59, Gs5: 80 };
  /** "C4:1 D4:.5 …" -> [{ midi, beats }] */
  const seq = (s) => s.trim().split(/\s+/).map((tok) => {
    const [n, b] = tok.split(':');
    if (!(n in N)) throw new Error('nota sconosciuta ' + n);
    return { midi: N[n], beats: Number(b) };
  });
  const phrase = (text, notes) => ({ text, notes: seq(notes) });

  const SONGS = [
    {
      // Preparazione: solo F J D K e Spazio, quarti regolari, scala di Do vicina.
      id: 'passi', title: 'Passi di casa', composer: 'Dieci Dita (originale)', style: 'classica',
      bpm: 72, level: 1, focus: 'Indici e medi sulla fila di casa: F, J, D, K e lo Spazio',
      beatsPerBar: 4, pickup: 0,
      phrases: [
        phrase('fjf jfj', 'C4:1 D4:1 E4:1 D4:1 C4:1 D4:1 C4:2'),
        phrase('dkd kdk', 'E4:1 F4:1 G4:1 F4:1 E4:1 D4:1 E4:2'),
        phrase('fj dk fj dk', 'C4:.5 D4:.5 E4:.5 F4:.5 G4:.5 F4:.5 E4:.5 D4:.5 E4:1 D4:1 C4:2'),
        phrase('dkfj jfkd', 'G4:.5 F4:.5 E4:.5 D4:.5 C4:1 D4:1 E4:1 D4:1 C4:2'),
      ],
    },
    {
      // Fra Martino (tradizionale), in Do: Do Re Mi Do ×2 | Mi Fa Sol ×2 | Sol La Sol Fa Mi Do ×2 | Do Sol Do ×2.
      id: 'fra-martino', title: 'Fra Martino', composer: 'Tradizionale', style: 'classica',
      bpm: 96, level: 2, focus: 'Fila di casa completa con le prime salite: E e I, più la G',
      beatsPerBar: 4, pickup: 0,
      phrases: [
        phrase('le dalie', 'C4:1 D4:1 E4:1 C4:1 C4:1 D4:1 E4:1 C4:1'),
        phrase('gigli gialli', 'E4:1 F4:1 G4:2 E4:1 F4:1 G4:2 G4:.5 A4:.5 G4:.5 F4:.5 E4:1 C4:1'),
        phrase('gialle dalie', 'G4:.5 A4:.5 G4:.5 F4:.5 E4:1 C4:1 C4:1 G3:1 C4:2 C4:1 G3:1 C4:2'),
      ],
    },
    {
      // Brilla brilla (melodia francese tradizionale, XVIII secolo), in Do, sei frasi di due battute.
      id: 'brilla', title: 'Brilla brilla', composer: 'Tradizionale', style: 'classica',
      bpm: 88, level: 2, focus: 'Parole brevi con R, O, U, N, M, V: lasciare la fila di casa e tornarci',
      beatsPerBar: 4, pickup: 0,
      phrases: [
        phrase('la luna', 'C4:1 C4:1 G4:1 G4:1 A4:1 A4:1 G4:2'),
        phrase('il sole', 'F4:1 F4:1 E4:1 E4:1 D4:1 D4:1 C4:2'),
        phrase('il mare', 'G4:1 G4:1 F4:1 F4:1 E4:1 E4:1 D4:2'),
        phrase('la neve', 'G4:1 G4:1 F4:1 F4:1 E4:1 E4:1 D4:2'),
        phrase('di sera', 'C4:1 C4:1 G4:1 G4:1 A4:1 A4:1 G4:2'),
        phrase('sorridi', 'F4:1 F4:1 E4:1 E4:1 D4:1 D4:1 C4:2'),
      ],
    },
    {
      // Per Elisa (Beethoven, WoO 59), estratto della prima parte in La minore, 3/8: sedicesimi = 0,25 quarti.
      // Levare Mi-Re♯; le pause della mano destra sono assorbite nella nota lunga (La, Si, Do).
      id: 'per-elisa', title: 'Per Elisa', composer: 'Ludwig van Beethoven', style: 'classica',
      bpm: 60, level: 3, focus: 'Fila in basso: M, N, V, C e la P; gruppi veloci di sedicesimi',
      beatsPerBar: 1.5, pickup: 0.5,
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
      beatsPerBar: 4, pickup: 0,
      phrases: [
        phrase('quanta luce', 'E4:.5 G4:.5 A4:1 G4:.5 E4:.5 D4:1 C4:.5 D4:.5 E4:1.5 D4:.5 C4:1'),
        phrase('piazza viva', 'E4:.5 G4:.5 A4:1 G4:.5 C5:.5 B4:1 A4:.5 G4:.5 A4:1.5 B4:.5 C5:1'),
        phrase('e balla qui', 'C5:.75 C5:.25 B4:.5 A4:.5 G4:1 E4:1 F4:.5 G4:.5 A4:.5 G4:.5 E4:2'),
        phrase('un bel giro', 'C5:.75 C5:.25 B4:.5 A4:.5 G4:1 A4:1 G4:.5 E4:.5 D4:.5 E4:.5 C4:2'),
      ],
    },
    {
      // Brano elettronico originale in La minore, 4/4: arpeggi a crome regolari sul giro Lam | Fa | Sol | Do | Mi | Lam.
      id: 'impulso', title: 'Impulso', composer: 'Dieci Dita (originale)', style: 'elettronica',
      bpm: 124, level: 5, focus: 'Tutte le lettere, H compresa, su arpeggi a crome regolari',
      beatsPerBar: 4, pickup: 0,
      phrases: [
        phrase('basso che batte', 'A3:.5 C4:.5 E4:.5 A4:.5 C5:.5 A4:.5 E4:.5 C4:.5 A3:.5 C4:.5 E4:.5 A4:.5 B4:.5 C5:.5 A4:1'),
        phrase('zig zag di luce', 'F3:.5 A3:.5 C4:.5 F4:.5 A4:.5 F4:.5 C4:.5 A3:.5 G3:.5 B3:.5 D4:.5 G4:.5 B4:.5 D5:.5 B4:1'),
        phrase('il ritmo cresce', 'C4:.5 E4:.5 G4:.5 C5:.5 E5:.5 C5:.5 G4:.5 E4:.5 E4:.5 Gs4:.5 B4:.5 E5:.5 Gs5:.5 E5:.5 B4:1'),
        phrase('notte di neon', 'A3:.5 C4:.5 E4:.5 A4:.5 C5:.5 E5:.5 C5:.5 A4:.5 C5:.5 B4:.5 A4:.5 E4:.5 A4:2'),
      ],
    },
  ];

  if (typeof module !== 'undefined' && module.exports) module.exports = { SONGS };
  root.DDSuona = Object.assign(root.DDSuona || {}, { SONGS });
})(typeof globalThis !== 'undefined' ? globalThis : this);
