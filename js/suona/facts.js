/* Suona: curiosità sulla dattilografia e la tastiera, solo con fonte verificata e citata nel dato. Nessun DOM.
 * Espone window.DDSuona.facts e module.exports = { FACTS, SOURCES, STUDY, pick, bell, bellCurve }.
 *
 * Regola: ogni numero qui sotto è stato letto nel testo della fonte (non in un riassunto). Le fonti:
 *   dhakal2018  Dhakal, Feit, Kristensson, Oulasvirta, «Observations on Typing from 136 Million Keystrokes», CHI 2018,
 *               doi:10.1145/3173574.3174220 (testo: userinterfaces.aalto.fi/136Mkeystrokes). Compito: copiare frasi.
 *               WPM medio 51,56 (SD 20,2), asimmetria 0,513; «veloci» = sopra il 90% dei partecipanti (circa 78 WPM),
 *               «lenti» = il 10% più lento (sotto circa 26 WPM); i più veloci 120 WPM e oltre (sezione Performance e
 *               Tabella 3). 47,6% dice di usare 9-10 dita; veloci 8,4 dita contro 5,3 dei lenti. Durata media di un
 *               tasto premuto 116 ms, simile per veloci e lenti. Rollover medio 25%, veloci 49,9%. Errori non
 *               corretti 1,167%.
 *   feit2016    Feit, Weir, Oulasvirta, «How We Type: Movement Strategies and Performance in Everyday Typing», CHI 2016,
 *               doi:10.1145/2858036.2858233. Tempo passato a guardare la tastiera: 0,2 (dieci dita) contro 0,41;
 *               con lettere a caso la velocità cala di circa il 50%; il metodo a dieci dita nasce negli anni 1890.
 *   jasmin2012  Jasmin, Casasanto, «The QWERTY effect: how typing shapes the meanings of words», Psychonomic Bulletin &
 *               Review 19 (2012) 499-504, doi:10.3758/s13423-012-0229-7 (abstract PubMed 22391999). Dati correlazionali.
 */
(function (root) {
  'use strict';

  const SOURCES = {
    dhakal2018: { short: 'Dhakal e altri, CHI 2018', title: 'Observations on Typing from 136 Million Keystrokes', doi: '10.1145/3173574.3174220' },
    feit2016: { short: 'Feit, Weir e Oulasvirta, CHI 2016', title: 'How We Type: Movement Strategies and Performance in Everyday Typing', doi: '10.1145/2858036.2858233' },
    jasmin2012: { short: 'Jasmin e Casasanto, Psychonomic Bulletin & Review 2012', title: 'The QWERTY effect: how typing shapes the meanings of words', doi: '10.3758/s13423-012-0229-7' },
  };

  /** Curiosità: testo breve, fonte (chiave di SOURCES) e il dato preciso della fonte su cui poggia. */
  const FACTS = [
    { id: 'media', source: 'dhakal2018', data: 'WPM medio 51,56 (circa 52; SD 20,2), 168.000 volontari',
      text: 'In uno studio con 168.000 volontari che copiavano frasi, la velocità media era di circa 52 parole al minuto.' },
    { id: 'veloci', source: 'dhakal2018', data: 'il 10% più veloce sopra circa 78 WPM; i più veloci 120 WPM e oltre',
      text: 'Nello stesso studio il 10% più veloce superava circa 78 parole al minuto, e i più veloci arrivavano a 120 e oltre.' },
    { id: 'dita', source: 'dhakal2018', data: '47,6% usa 9-10 dita; veloci 8,4 dita, lenti 5,3',
      text: 'Quasi metà delle persone dello studio (47,6%) diceva di usare 9 o 10 dita. I più veloci ne usavano in media 8,4, i più lenti 5,3.' },
    { id: 'tocco', source: 'dhakal2018', data: 'durata media del tasto premuto 116 ms, simile tra veloci e lenti',
      text: 'Un tasto resta premuto in media 116 millesimi di secondo, quasi uguale per chi è veloce e chi è lento: la velocità si guadagna tra un tasto e l\'altro.' },
    { id: 'rollover', source: 'dhakal2018', data: 'rollover medio 25%, veloci 49,9%',
      text: 'I più veloci premono spesso il tasto dopo prima di lasciare quello di prima: succede quasi una volta su due (49,9%), contro una su quattro (25%) in media.' },
    { id: 'errori', source: 'dhakal2018', data: 'errori non corretti 1,167% (circa 1 su 100)',
      text: 'Nello studio gli errori rimasti nel testo alla fine erano in media poco più di 1 carattere su 100.' },
    { id: 'sguardo', source: 'feit2016', data: 'tempo a guardare la tastiera: 0,2 (20%, dieci dita) contro 0,41 (41%)',
      text: 'Chi usava il metodo a dieci dita guardava la tastiera il 20% del tempo, chi non lo usava il 41%. Gli occhi restano sul testo.' },
    { id: 'caso', source: 'feit2016', data: 'lettere a caso: velocità circa -50% rispetto alle frasi',
      text: 'Con lettere messe a caso la velocità calava in media di circa la metà rispetto alle frasi vere: le dita imparano anche le parole.' },
    { id: '1890', source: 'feit2016', data: 'il metodo a dieci dita nasce negli anni 1890',
      text: 'Il metodo a dieci dita, con un posto di partenza per ogni dito sulla fila di mezzo, nasce negli anni 1890.' },
    { id: 'qwerty', source: 'jasmin2012', data: 'parole con più lettere a destra giudicate più positive; inglese, spagnolo, olandese; correlazione',
      text: 'Le parole scritte con più lettere della parte destra della tastiera vengono giudicate, in media, un po\' più positive: è l\'«effetto QWERTY», trovato in inglese, spagnolo e olandese.' },
  ];

  /** Riferimenti della distribuzione di Dhakal e altri (parole al minuto), per la campana del riepilogo. */
  const STUDY = { source: 'dhakal2018', mean: 51.56, sd: 20.2, p10: 26, p90: 78, max: 120, people: 168000 };

  /** Curiosità a turno: la prima non ancora vista (in ordine), poi si ricomincia. seen = id già mostrati. */
  function pick(seen = []) {
    const s = new Set(seen);
    return FACTS.find((f) => !s.has(f.id)) || FACTS[seen.length % FACTS.length];
  }
  const cite = (f) => SOURCES[f.source].short;

  /**
   * Dove sta la velocità media del giro rispetto ai riferimenti dello studio, detto con onestà: la velocità su una
   * melodia (con il tempo e le pause della musica) non è la scrittura libera dello studio, quindi niente percentuali
   * «sei più veloce del X%». wpm = velocità vera del giro (caratteri giusti / 5 al minuto, pause e ascolti esclusi);
   * chars e secs, se ci sono, si dicono nel testo. Le fasce si decidono sul numero detto (arrotondato): «sopra 78»
   * vale solo da 79 in su, «sotto 26» fino a 25.
   * Restituisce { wpm, text, zone: 'sotto10' | 'sottoMedia' | 'sopraMedia' | 'sopra90' }.
   */
  function bell(wpm, { chars = null, secs = null } = {}) {
    const w = Math.max(0, Math.round(wpm));
    const zone = w < STUDY.p10 ? 'sotto10' : w < STUDY.mean ? 'sottoMedia' : w <= STUDY.p90 ? 'sopraMedia' : 'sopra90';
    const how = Number.isFinite(chars) && Number.isFinite(secs) ? ` (${chars} caratteri giusti in ${Math.round(secs)} secondi, pause e ascolti esclusi)` : '';
    const head = `In questo giro hai scritto in media a ${w} parole al minuto${how}.`;
    const study = `Nello studio di ${SOURCES[STUDY.source].short}, con persone che copiavano frasi, la media è 52, il 10% più lento sta sotto 26 e il 10% più veloce sopra 78.`;
    const goal = zone === 'sotto10' || zone === 'sottoMedia' ? ' Il tuo obiettivo è la media: 52.' : zone === 'sopraMedia' ? ' Sei sopra la media dello studio: il prossimo riferimento è 78.' : ' Sei sopra 78, come il 10% più veloce dello studio.';
    const honest = 'La curva è disegnata da media e dispersione dello studio, non dai suoi dati; una melodia ha il suo tempo e le sue pause, quindi il confronto è solo indicativo.';
    return { wpm: w, zone, text: `${head} ${study}${goal} ${honest}` };
  }
  /**
   * Punti della campana da disegnare (0..maxW parole al minuto): curva normale approssimata con media e deviazione
   * standard dello studio, non la distribuzione osservata (la distribuzione vera è un po' asimmetrica, asimmetria 0,513). y normalizzata a 1 nel massimo.
   */
  function bellCurve(n = 48, maxW = 130) {
    const out = [];
    for (let i = 0; i <= n; i++) {
      const x = (maxW * i) / n;
      out.push({ x, y: Math.exp(-0.5 * ((x - STUDY.mean) / STUDY.sd) ** 2) });
    }
    return out;
  }

  const api = { FACTS, SOURCES, STUDY, pick, cite, bell, bellCurve };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.DDSuona = Object.assign(root.DDSuona || {}, { facts: api });
})(typeof globalThis !== 'undefined' ? globalThis : this);
