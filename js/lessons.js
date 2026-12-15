/* Curriculum progressivo e generatore di esercizi.
 * Dipende da layouts.js (DD.keystrokesFor) e corpus.js (DD.WORDS, DD.SENTENCES).
 */
(function (root) {
  'use strict';

  const DD = root.DD || (typeof require !== 'undefined'
    ? Object.assign({}, require('./layouts.js'), require('./corpus.js'))
    : {});

  const VOWELS = 'aeiou';

  // Parole con apostrofo / contrazioni, usate nella lezione "accenti e apostrofo".
  const APOSTROPHE_WORDS = {
    it: ["c'è", "l'amico", "un'ora", "dell'acqua", "l'anno", "d'accordo", "nell'aria", "quest'anno", "l'uomo", "sull'albero", "com'è", "dov'è", "un'idea", "all'alba", "l'ultimo"],
    en: ["don't", "can't", "it's", "I'm", "you're", "we'll", "they've", "isn't", "let's", "that's", "wasn't", "didn't", "I'll", "she's", "we're"],
  };

  const PUNCT_SENTENCES = {
    it: [
      'Ciao! Come stai? Bene, grazie.',
      'Serve tutto: pane, latte e uova.',
      'Hai detto "domani"; io ho capito "oggi".',
      'Il treno (quello delle otto) è in ritardo.',
      'Davvero? Non ci credo!',
      'Due cose: calma e pazienza.',
      'Il gatto - quello nero - dorme.',
      'Chi viene? Marco, Anna; forse Luca.',
      '"Andiamo!" disse lei.',
      'Ok, va bene: ci vediamo alle 9 (circa).',
    ],
    en: [
      'Hello! How are you? Fine, thanks.',
      'We need everything: bread, milk and eggs.',
      'You said "tomorrow"; I heard "today".',
      'The train (the eight o\'clock one) is late.',
      'Really? I can\'t believe it!',
      'Two things: calm and patience.',
      'The cat - the black one - is sleeping.',
      'Who is coming? Mark, Anna; maybe Luke.',
      '"Let\'s go!" she said.',
      'Ok, fine: see you at 9 (more or less).',
    ],
  };

  /**
   * Definizione delle tappe. `chars` può contenere il segnaposto {hp} = tasto a destra di L
   * (ò sul layout italiano, ; su quello US). `charsByLang` sovrascrive per lingua.
   */
  const STAGES = [
    { id: 'fj', title: 'Gli indici', chars: 'fj', hint: 'Metti gli indici sui tasti F e J: senti le tacche in rilievo.', ex: ['drill', 'drill', 'drill'] },
    { id: 'dk', title: 'I medi', chars: 'dk', hint: 'Medi su D e K. Le altre dita restano appoggiate.', ex: ['drill', 'drill', 'drill'] },
    { id: 'sl', title: 'Gli anulari', chars: 'sl', hint: 'Anulari su S e L.', ex: ['drill', 'drill', 'mix'] },
    { id: 'ap', title: 'I mignoli', chars: 'a{hp}', hint: 'Mignolo sinistro su A, mignolo destro sul tasto dopo la L.', ex: ['drill', 'mix', 'mix'] },
    { id: 'gh', title: 'Riga centrale completa', chars: 'gh', hint: 'G e H si raggiungono con gli indici, allungandoli verso il centro.', ex: ['drill', 'words', 'mix'] },
    { id: 'ei', title: 'E ed I', chars: 'ei', hint: 'Medi verso l\'alto: E a sinistra, I a destra. Poi torna sulla riga centrale.', ex: ['drill', 'words', 'mix'] },
    { id: 'ru', title: 'R ed U', chars: 'ru', hint: 'Indici verso l\'alto.', ex: ['drill', 'words', 'mix'] },
    { id: 'ty', title: 'T e Y', chars: 'ty', hint: 'Indici in alto, allungati verso il centro.', ex: ['drill', 'words', 'mix'] },
    { id: 'wo', title: 'W ed O', chars: 'wo', hint: 'Anulari verso l\'alto.', ex: ['drill', 'words', 'mix'] },
    { id: 'qp', title: 'Q e P', chars: 'qp', hint: 'Mignoli verso l\'alto. Riga superiore completata!', ex: ['drill', 'words', 'mix'] },
    { id: 'vm', title: 'V ed M', chars: 'vm', hint: 'Indici verso il basso.', ex: ['drill', 'words', 'mix'] },
    { id: 'bn', title: 'B ed N', chars: 'bn', hint: 'Indici in basso, allungati verso il centro.', ex: ['drill', 'words', 'mix'] },
    { id: 'cv', title: 'C e la virgola', chars: 'c,', hint: 'Medi verso il basso.', ex: ['drill', 'words', 'mix'] },
    { id: 'xp', title: 'X e il punto', chars: 'x.', hint: 'Anulari verso il basso.', ex: ['drill', 'words', 'mix'] },
    { id: 'z', title: 'Z', chars: 'z', hint: 'Mignolo sinistro in basso. Tutte le lettere sono tue!', ex: ['drill', 'words', 'mix'] },
    { id: 'caps', title: 'Maiuscole', chars: '', hint: 'Lo Shift si preme con il mignolo della mano OPPOSTA a quella che scrive la lettera.', ex: ['caps', 'caps', 'caps'] },
    { id: 'acc', title: 'Accenti e apostrofo', charsByLang: { it: "àèìòùé'", en: "'" }, hint: 'Sul layout US International gli accenti si fanno con il tasto morto ` seguito dalla vocale; l\'apostrofo con \' seguito da spazio.', ex: ['acc', 'acc', 'acc'] },
    { id: 'punct', title: 'Punteggiatura', chars: '?!:;"()-', hint: 'Molti segni richiedono lo Shift: usa sempre il mignolo opposto.', ex: ['punct', 'punct', 'punct'] },
    { id: 'digits', title: 'Numeri', chars: '0123456789', hint: 'La riga dei numeri si raggiunge dalla riga superiore senza guardare.', ex: ['digits', 'digits', 'digits'] },
    { id: 'words', title: 'Parole', chars: '', hint: 'Parole vere, tutte le lettere.', ex: ['words', 'words', 'words'], free: true },
    { id: 'sent', title: 'Frasi', chars: '', hint: 'Frasi complete con maiuscole e punteggiatura.', ex: ['sent', 'sent', 'sent'], free: true },
    { id: 'text', title: 'Testo libero', chars: '', hint: 'Paragrafi interi. Qui si misura la velocità vera.', ex: ['text', 'text', 'text'], free: true },
  ];

  const THRESHOLDS = { acc: 94, wpm2: 20, wpm3: 35 };
  const EARLY_THRESHOLDS = { acc: 94, wpm2: 15, wpm3: 25 };

  function homePinky(layout) {
    return layout.id === 'it' ? 'ò' : ';';
  }

  /** Curriculum risolto per lingua e layout: ogni tappa ha newChars e learned (tutti i char finora). */
  function getCurriculum(lang, layout) {
    let learned = '';
    return STAGES.map((s, i) => {
      let chars = s.charsByLang ? (s.charsByLang[lang] || '') : s.chars;
      chars = chars.replace('{hp}', homePinky(layout));
      learned += chars;
      const idx = i;
      return {
        index: idx,
        id: s.id,
        title: s.title,
        hint: s.hint,
        newChars: chars,
        learned,
        letters: learned.replace(/[^a-zàèìòùé]/g, ''),
        exercises: s.ex.slice(),
        free: !!s.free,
        thresholds: idx < 5 ? EARLY_THRESHOLDS : THRESHOLDS,
      };
    });
  }

  // ----- utilità casuali -----
  function pick(arr, rng) { return arr[Math.floor(rng() * arr.length)]; }
  function shuffle(arr, rng) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function producible(layout, text) {
    for (const ch of text) {
      if (ch === ' ') continue;
      if (!DD.keystrokesFor(layout, ch)) return false;
    }
    return true;
  }

  function fitsAllowed(word, allowedSet) {
    for (const ch of word) if (!allowedSet.has(ch)) return false;
    return true;
  }

  function joinToLength(tokens, maxLen) {
    const out = [];
    let len = 0;
    for (const t of tokens) {
      if (len + t.length + (out.length ? 1 : 0) > maxLen) break;
      out.push(t);
      len += t.length + (out.length > 1 ? 1 : 0);
    }
    return out.join(' ');
  }

  // ----- generatori -----
  function genDrill(stage, rng, maxLen = 48) {
    const fresh = stage.newChars.split('');
    const old = stage.learned.split('').filter((c) => !fresh.includes(c));
    const tokens = [];
    while (tokens.length < 40) {
      const n = 2 + Math.floor(rng() * 3);
      let t = '';
      for (let i = 0; i < n; i++) {
        const useFresh = old.length === 0 || rng() < 0.6;
        t += useFresh ? pick(fresh, rng) : pick(old, rng);
      }
      if (!fresh.some((c) => t.includes(c))) t = pick(fresh, rng) + t.slice(1);
      tokens.push(t);
    }
    return joinToLength(tokens, maxLen);
  }

  function pseudoWord(letters, rng) {
    const v = letters.filter((c) => VOWELS.includes(c));
    const k = letters.filter((c) => !VOWELS.includes(c));
    if (!v.length || !k.length) {
      let t = '';
      const n = 3 + Math.floor(rng() * 3);
      for (let i = 0; i < n; i++) t += pick(letters, rng);
      return t;
    }
    let t = '';
    let cons = rng() < 0.7;
    const n = 3 + Math.floor(rng() * 4);
    for (let i = 0; i < n; i++) {
      t += cons ? pick(k, rng) : pick(v, rng);
      cons = !cons;
    }
    return t;
  }

  function candidateWords(lang, allowedSet, layout) {
    return DD.WORDS[lang].filter((w) => fitsAllowed(w, allowedSet) && producible(layout, w));
  }

  function genWords(stage, lang, layout, rng, maxLen = 60) {
    const letters = stage.letters.split('');
    const allowed = new Set(letters);
    const cands = candidateWords(lang, allowed, layout);
    const fresh = stage.newChars.split('').filter((c) => letters.includes(c));
    let pool;
    if (cands.length >= 10) {
      const withFresh = cands.filter((w) => fresh.some((c) => w.includes(c)));
      const others = cands.filter((w) => !withFresh.includes(w));
      pool = [...shuffle(withFresh, rng), ...shuffle(others, rng)];
      // Mescola un po' per non avere sempre prima le nuove
      pool = shuffle(pool.slice(0, 25), rng);
    } else {
      pool = [];
      while (pool.length < 20) pool.push(pseudoWord(letters, rng));
      cands.forEach((w) => pool.push(w));
      pool = shuffle(pool, rng);
    }
    return joinToLength(pool, maxLen);
  }

  function genMix(stage, lang, layout, rng) {
    return genDrill(stage, rng, 26) + ' ' + genWords(stage, lang, layout, rng, 30);
  }

  function capitalize(w) { return w.charAt(0).toUpperCase() + w.slice(1); }

  function genCaps(stage, lang, layout, rng) {
    const allowed = new Set(stage.letters.split(''));
    const cands = candidateWords(lang, allowed, layout).filter((w) => /^[a-z]/.test(w));
    const pool = shuffle(cands, rng).slice(0, 20).map((w, i) => (i % 3 === 2 && w.length <= 4 ? w.toUpperCase() : capitalize(w)));
    return joinToLength(pool, 58);
  }

  function genAccents(stage, lang, layout, rng) {
    const special = stage.newChars.split('');
    const fromCorpus = DD.WORDS[lang].filter((w) => special.some((c) => w.includes(c)) && producible(layout, w));
    const pool = shuffle([...fromCorpus, ...APOSTROPHE_WORDS[lang].filter((w) => producible(layout, w))], rng);
    return joinToLength(pool, 60);
  }

  function genPunct(stage, lang, layout, rng) {
    const sents = PUNCT_SENTENCES[lang].filter((s) => producible(layout, s));
    return pick(sents, rng) + ' ' + pick(sents, rng);
  }

  function genDigits(stage, lang, layout, rng) {
    const tokens = [];
    for (let i = 0; i < 20; i++) {
      const n = 1 + Math.floor(rng() * 4);
      let t = '';
      for (let j = 0; j < n; j++) t += String(Math.floor(rng() * 10));
      tokens.push(t);
    }
    const words = shuffle(DD.WORDS[lang].filter((w) => w.length <= 6 && producible(layout, w)), rng).slice(0, 6);
    const merged = tokens.map((t, i) => (i % 3 === 1 && words[i % 6] ? words[i % 6] : t));
    return joinToLength(merged, 50);
  }

  function genFullWords(stage, lang, layout, rng) {
    const pool = shuffle(DD.WORDS[lang].filter((w) => producible(layout, w)), rng);
    return joinToLength(pool, 65);
  }

  function genSentences(lang, layout, rng, count) {
    const pool = shuffle(DD.SENTENCES[lang].filter((s) => producible(layout, s)), rng);
    return pool.slice(0, count).join(' ');
  }

  /** Genera il testo dell'esercizio `exIndex` della tappa. */
  function generateExercise(stage, exIndex, lang, layout, rng = Math.random) {
    const type = stage.exercises[exIndex % stage.exercises.length];
    let text;
    switch (type) {
      case 'drill': text = genDrill(stage, rng); break;
      case 'words': text = stage.free ? genFullWords(stage, lang, layout, rng) : genWords(stage, lang, layout, rng); break;
      case 'mix': text = genMix(stage, lang, layout, rng); break;
      case 'caps': text = genCaps(stage, lang, layout, rng); break;
      case 'acc': text = genAccents(stage, lang, layout, rng); break;
      case 'punct': text = genPunct(stage, lang, layout, rng); break;
      case 'digits': text = genDigits(stage, lang, layout, rng); break;
      case 'sent': text = genSentences(lang, layout, rng, 2); break;
      case 'text': text = genSentences(lang, layout, rng, 4); break;
      default: text = genDrill(stage, rng);
    }
    return { type, text: text.replace(/\s+/g, ' ').trim() };
  }

  /** Stelle ottenute: 0 = non superato. */
  function starsFor(stage, acc, wpm) {
    const t = stage.thresholds;
    if (acc < t.acc) return 0;
    if (wpm >= t.wpm3) return 3;
    if (wpm >= t.wpm2) return 2;
    return 1;
  }

  const api = { STAGES, getCurriculum, generateExercise, starsFor, APOSTROPHE_WORDS, PUNCT_SENTENCES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.DD = root.DD || {};
  Object.assign(root.DD, api);
})(typeof globalThis !== 'undefined' ? globalThis : this);
