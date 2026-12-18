/* Prova "Suona": interfaccia. Collega nucleo (js/suona/core.js), layout di tastiera (js/layouts.js), pianoforte
 * (piano.js) e mani (keyhands.js). Progressi e preferenze solo nel browser (chiave dieciDita.suona.v2), mai in ?prova=1.
 *
 * Spartito: una sola striscia (il brano intero o una frase) che scorre verso la linea di battuta.
 *  - Scorrimento acceso (predefinito): dopo ogni tasto giusto le note corrono al tempo scelto secondo le durate
 *    scritte; se sei in ritardo la striscia si ferma sulla nota e ti aspetta, se sei in anticipo la nota suona subito
 *    e la striscia si riallinea. Il cerchio attorno alla lettera si stringe fino al momento giusto.
 *  - Scorrimento spento: la striscia avanza di una nota a ogni tasto giusto, senza tempi.
 *  - Movimento ridotto: niente scorrimento né cerchio; resta il segno sotto la lettera, che diventa pieno al momento giusto.
 *  - La striscia si trascina come una pellicola (puntatore) o si sposta con le frecce (è un cursore accessibile): in
 *    ascolto il brano riparte da quel punto; mentre scrivi si riparte dalla nota scelta (il giro non vale come record).
 * Palco: il genere del brano sceglie la scena grafica (body[data-stage]): classica, pop, elettronica, popolare.
 * Tempo: ogni brano parte dal tempo consigliato (recommendedPct) o da quello scelto l'ultima volta per quel brano.
 */
(function () {
  'use strict';
  const D = window.DDSuona;
  const KB = window.DD;                   // LAYOUTS, FINGER_NAMES (js/layouts.js)
  const $ = (id) => document.getElementById(id);
  const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  const FINGER_NAMES = KB.FINGER_NAMES;
  const withFinger = (f) => (/^[aeiou]/.test(FINGER_NAMES[f]) ? `con l'${FINGER_NAMES[f]}` : `con il ${FINGER_NAMES[f]}`);
  const reducedMotion = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  const S = {
    song: D.defaultSong(),
    shown: null,          // frase che sta alla linea di battuta (in ascolto può essere diversa da quella da suonare)
    run: null,
    bpm: 160,
    pct: 100,             // tempo scelto in percentuale del tempo del brano (per brano, ricordato)
    layout: 'it',
    preview: null,
    history: [],
    pendingTarget: null,
    fx: [],               // gesti delle mani (per i test)
    played: [],           // note suonate digitando: { ch, midi, at, t }
    tl: [], xs: [], cols: [], curJ: -1,
    geo: { w: 0, step: 48, hit: 0 },
    follow: { on: true, anchor: null, offset: 0, pos: 0, due: false, log: [], raf: 0, last: 0 },
    dead: false,          // tasto morto premuto, si aspetta la lettera
    vShift: false, vDead: null,   // tastiera a schermo: Maiusc e tasto morto toccati
    caps: false,
    intro: { open: false, card: 0 },
    pendingFrom: null,    // indice della striscia da cui sta per ripartire l'ascolto (in attesa dell'audio)
    pianist: false,       // modalità pianista: le note lunghe suonano finché il tasto resta giù
    lyrics: false,        // testo della canzone (preferenza; vale solo sui brani che lo hanno)
    hold: null,           // nota lunga tenuta adesso: { code, ev, j, t0, beats, bpm, timer, raf }
    holds: [],            // tenute del giro: { beats, ms, kept }
    longNotes: 0,         // note lunghe attaccate nel giro con la modalità pianista accesa
    listenAt: 'brano',    // ascolto al tempo del brano o «al mio tempo»
    tempoMode: 'segui',   // «Segue te» (il tempo segue chi suona) o «fisso» (percentuale scelta)
    maestro: true,        // consigli del maestro a margine del leggio
    tip: null,            // consiglio mostrato adesso sul leggio
    lastTip: null,        // id dell'ultimo consiglio mostrato (mai lo stesso due volte di fila)
    postureTurn: 0,
  };
  const F = S.follow;

  // ---------- Progressi e preferenze ----------
  const PROVA = new URLSearchParams(location.search).get('prova') === '1';
  function browserStorage() { try { const ls = window.localStorage; ls.getItem(D.STORE_KEY); return ls; } catch (e) { return null; } }
  const storage = PROVA ? null : browserStorage();
  const store = new D.ProgressStore(storage);
  // forma fisica della tastiera (js/formati.js), comune a Suona e Scorciatoie: dieciDita.tastiera.v1, mai in ?prova=1
  const FMT = KB.Formati;
  S.fmt = FMT.load(storage);
  S.store = store;
  if (!PROVA) {
    if (store.layout) S.layout = store.layout;
    F.on = store.scroll;
    S.pianist = store.pianist;
    S.lyrics = store.lyrics;
    S.tempoMode = store.tempoMode;
    S.maestro = store.maestro;
    S.listenAt = store.listenAt;
    const last = D.songById(store.lastSong);
    if (last && D.availability(last, S.layout).ok) S.song = last;
  }
  // test: window.DD_TEMPO_FORCE = 'fisso' | 'segui' sceglie la modalità del tempo all'apertura
  if (D.TEMPO_MODES.includes(window.DD_TEMPO_FORCE)) S.tempoMode = window.DD_TEMPO_FORCE;
  if (D.LISTEN_AT.includes(window.DD_LISTEN_FORCE)) S.listenAt = window.DD_LISTEN_FORCE;
  const following = () => S.tempoMode === 'segui';
  if (!D.availability(S.song, S.layout).ok) S.song = D.catalog().find((g) => D.availability(g, S.layout).ok) || S.song;
  /** Tempo di partenza del brano: quello scelto l'ultima volta per lui, altrimenti il consigliato. */
  const startPct = (g) => (!PROVA && store.tempo(g.id) !== null ? store.tempo(g.id) : D.recommendedPct(g));
  S.pct = startPct(S.song);
  S.bpm = D.bpmForPct(S.song, S.pct);
  const today = () => { const d = new Date(); const z = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`; };
  const fmtDay = (iso) => iso.split('-').reverse().join('/');

  // ---------- Audio ----------
  const AC = window.AudioContext || window.webkitAudioContext;
  const ctx = AC ? new AC() : null;
  const piano = ctx ? new D.Piano(ctx) : null;
  function pianoState(state, text) { const p = $('piano-state'); p.dataset.state = state; p.textContent = text; }
  if (!piano) pianoState('missing', 'Questo browser non produce suoni: puoi suonare lo stesso, in silenzio.');
  else {
    pianoState('loading', 'Pianoforte in arrivo…');
    piano.load().then((st) => {
      if (st === 'ready') pianoState('ready', 'Pianoforte pronto');
      else if (piano.missing.length < D.SAMPLES.length) pianoState('missing', `Pianoforte incompleto (manca ${piano.missing.join(', ')} in samples/): si suona in silenzio.`);
      else pianoState('missing', 'Pianoforte non trovato: mancano i campioni in samples/. Puoi suonare lo stesso, in silenzio.');
    });
  }
  function wakeAudio() {
    if (ctx && ctx.state === 'suspended' && !(S.run && S.run.paused)) return ctx.resume();
    return Promise.resolve();
  }
  const audioNow = () => (ctx ? ctx.currentTime : null);

  // ---------- Tasti: piani di pressione ----------
  const lay = () => KB.LAYOUTS[S.layout];
  const HOME = { lp: 'a', lr: 's', lm: 'd', li: 'f', ri: 'j', rm: 'k', rr: 'l', th: ' ', 'th-l': ' ' };
  const homeFor = (f) => (f === 'rp' ? lay().homeRow[9] : HOME[f]);
  /** Passi per scrivere ch: [[{ id, finger }, …], …]; ogni passo sono i tasti premuti insieme (lettera e Maiusc). */
  function planFor(ch) {
    const st = ch === null || ch === undefined ? null : D.strokesFor(S.layout, ch);
    if (!st) return null;
    return st.map((s) => {
      const ps = [{ id: s.key, finger: s.finger }];
      if (s.shift) ps.push({ id: s.shiftFinger === 'lp' ? 'shiftL' : 'shiftR', finger: s.shiftFinger });
      return ps;
    });
  }
  const keyName = (id) => (id === ' ' ? 'Spazio' : id === 'shiftL' ? 'Maiusc sinistro' : id === 'shiftR' ? 'Maiusc destro' : id.toUpperCase());
  const chName = (ch) => (ch === ' ' ? 'Spazio' : `«${ch}»`);
  /** Lettera nuova della tappa del percorso (song.newLetters): evidenziata su striscia e guida. */
  // (solo se la tappa ha anche lettere già note: in «Passi di casa» sono tutte nuove e il segno non distinguerebbe nulla)
  const isNewLetter = (ch) => {
    const g = S.song;
    return !!(ch && ch !== ' ' && g && g.newLetters && g.letters && g.letters.length > g.newLetters.length && g.newLetters.includes(ch.toLowerCase()));
  };
  /** Testo della guida: «f»: indice sinistro · «F»: indice sinistro + Maiusc destro con il mignolo destro · tasti morti. */
  function guideText(ch, plan, step = 0) {
    if (!plan) return '';
    const one = (ps) => {
      const [k, m] = ps;
      const base = ps.length === 1 && plan.length === 1 ? FINGER_NAMES[k.finger] : `${keyName(k.id)} ${withFinger(k.finger)}`;
      return m ? `${base} + ${keyName(m.id)}` : base;
    };
    // il Maiusc si preme sempre col mignolo della mano opposta: basta dire quale Maiusc (etichetta corta sotto la lettera)
    if (plan.length === 1) {
      const ps = plan[0];
      if (ps.length === 1) return `${chName(ch)}: ${FINGER_NAMES[ps[0].finger]}${isNewLetter(ch) ? ' · lettera nuova' : ''}`;
      return `${chName(ch)}: ${FINGER_NAMES[ps[0].finger]} + ${keyName(ps[1].id)}`;
    }
    if (step === 0) return `${chName(ch)}: prima ${keyName(plan[0][0].id)} ${withFinger(plan[0][0].finger)} (tasto morto), poi ${one(plan[1])}`;
    return `${chName(ch)}: ora ${one(plan[1])}`;
  }

  // ---------- Tastiera completa ----------
  const keyEls = {};       // carattere (base o con Maiusc) -> tasto
  const modEls = {};       // shiftL, shiftR, caps, tab, enter, back…
  const MODS = { '⇥': ['tab', 'Tab'], '⇪': ['caps', 'Bloc Maiusc'], '⇧': ['shift', 'Maiusc'], '↵': ['enter', 'Invio'], '⌫': ['back', 'Cancella'], Ctrl: ['ctrl', 'Ctrl'], Alt: ['alt', 'Alt'], AltGr: ['altgr', 'AltGr'] };
  const keyFor = (id) => modEls[id] || keyEls[id];
  const isLetterKey = (k) => /^\p{L}$/u.test(k.k) && k.s === k.k.toUpperCase();
  /**
   * Tastiera piatta nel formato scelto (js/formati.js): una griglia a quarti di tasto, ogni tasto al suo posto (tasti
   * alti e Invio ISO a L compresi). Suonano solo i tasti del layout; gli altri (F, frecce, tastierino…) sono disegnati.
   * Altezza: la tastiera resta alta come quella di 5 file (--rows-u), il 100% si stringe in larghezza (--kw).
   */
  function buildKeyboard() {
    if (hands && hands.setLayout) hands.setLayout(S.layout);   // tastiera 3D con lo stesso layout
    if (hands && hands.setFormat) hands.setFormat(S.fmt);
    const kb = $('keyboard');
    kb.innerHTML = '';
    for (const k of Object.keys(keyEls)) delete keyEls[k];
    for (const k of Object.keys(modEls)) delete modEls[k];
    S.vShift = false; S.vDead = null;
    const shifted = [];
    const geo = FMT.geometry(S.fmt.size, S.fmt.std, S.layout, 'pc');
    kb.dataset.format = `${geo.size}-${geo.std}`;
    if (geo.width > 17) kb.dataset.wide = ''; else delete kb.dataset.wide;
    kb.style.setProperty('--kw', geo.width);
    kb.style.setProperty('--rows-u', geo.height);
    kb.style.setProperty('--cols', Math.round(geo.width * 4));
    kb.style.setProperty('--rows', Math.round(geo.height * 4));
    const top = Math.round(geo.yMain * 4), rest = Math.round((geo.height - geo.yMain) * 4);
    kb.style.setProperty('--rows-phone', `${top ? `repeat(${top}, 0px) ` : ''}repeat(${rest}, calc(var(--key-h) / 4))`);
    const SHIFT_KIND = { ShiftLeft: 'shiftL', ShiftRight: 'shiftR' };
    for (const e of geo.keys) {
      const k = e.key;
      const el = document.createElement('div');
      el.className = 'key';
      el.style.gridColumn = `${Math.round(e.x * 4) + 1} / span ${Math.round(e.w * 4)}`;
      el.style.gridRow = `${Math.round(e.y * 4) + 1} / span ${Math.round(e.h * 4)}`;
      el.dataset.code = e.code;
      el.dataset.block = e.block;
      if (e.shape) el.classList.add(e.shape);
      if (e.w < 1.5) el.dataset.narrow = '';
      const cap = document.createElement('span');
      cap.className = 'cap';
      if (k.mod) {
        let [kind, word] = (!k.deco && MODS[k.label]) || ['other', e.label || k.label];
        if (kind === 'shift') kind = SHIFT_KIND[e.code];
        el.classList.add('mod');
        el.dataset.mod = kind;
        if (['shiftL', 'shiftR', 'tab', 'caps', 'enter', 'back'].includes(kind)) el.dataset.finger = k.f; else el.classList.add('dim');
        cap.innerHTML = '<span class="sym"></span><span class="word"></span>';
        cap.firstChild.textContent = kind === 'other' || /^[A-Z]/.test(k.label) ? '' : k.label;
        cap.lastChild.textContent = word;
        if (kind !== 'other') modEls[kind] = el;
        if (kind === 'shiftL' || kind === 'shiftR') {
          el.setAttribute('role', 'button');
          el.setAttribute('aria-label', word + (kind === 'shiftL' ? ' sinistro' : ' destro'));
          el.addEventListener('pointerdown', (ev) => { ev.preventDefault(); wakeAudio(); virtualShift(); });
        }
      } else {
        el.dataset.ch = k.k;
        el.dataset.finger = k.f;
        el.setAttribute('role', 'button');
        if (k.k === ' ') {
          el.classList.add('space');
          cap.textContent = 'spazio';
          el.setAttribute('aria-label', 'spazio');
        } else if (isLetterKey(k)) {
          cap.textContent = k.k.toUpperCase();
          el.setAttribute('aria-label', k.k);
        } else {
          el.classList.add('two');
          cap.innerHTML = '<span class="up"></span><span class="lo"></span>';
          cap.firstChild.textContent = k.s;
          cap.lastChild.textContent = k.k;
          el.setAttribute('aria-label', k.k);
        }
        if (k.k === lay().homeRow[9]) el.classList.add('rest');
        keyEls[k.k] = el;
        if (k.s && k.s !== k.k) shifted.push([k.s, el]);
        el.addEventListener('pointerdown', (ev) => { ev.preventDefault(); wakeAudio(); virtualKey(k); });
      }
      el.appendChild(cap);
      if (k.k === 'f' || k.k === 'j') { const b = document.createElement('i'); b.className = 'bump'; el.appendChild(b); }
      kb.appendChild(el);
    }
    if (geo.knob) {   // manopola del volume (75%): solo disegnata, nessun dito, nessuna nota
      const n = geo.knob, el = document.createElement('div');
      el.className = 'knob'; el.dataset.block = 'fn';
      el.style.gridColumn = `${Math.round(n.x * 4) + 1} / span ${Math.round(n.w * 4)}`;
      el.style.gridRow = `${Math.round(n.y * 4) + 1} / span ${Math.round(n.h * 4)}`;
      el.setAttribute('role', 'img'); el.setAttribute('aria-label', n.label); el.title = n.label;
      el.innerHTML = '<span class="dial"></span>';
      kb.appendChild(el);
    }
    for (const [c, el] of shifted) if (!keyEls[c]) keyEls[c] = el;
    if (modEls.caps) modEls.caps.classList.toggle('is-warn', S.caps);
    document.querySelectorAll('.kb-layout [data-layout]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.layout === S.layout)));
    renderFormat();
  }
  /** Scelta del formato nel pannello Impostazioni: forma (60%…100%) e Invio (ANSI / ISO). */
  function renderFormat() {
    const size = $('kb-size'), std = $('kb-std');
    if (!size || !std) return;
    if (!size.options.length) {
      // etichette corte (il pannello resta su due righe a 1366); la spiegazione sta nel title
      for (const f of FMT.SIZES) size.add(new Option(f.id === '75' ? '75% (Air75)' : f.name, f.id));
      for (const f of FMT.STDS) std.add(new Option(f.name, f.id));
    }
    size.value = S.fmt.size; std.value = S.fmt.std;
    const d = FMT.SIZES.find((f) => f.id === S.fmt.size);
    size.title = d ? `Forma della tastiera: ${d.desc}` : '';
    std.title = (FMT.STDS.find((f) => f.id === S.fmt.std) || {}).desc || '';
  }
  function setFormat(next) {
    S.fmt = FMT.clean({ ...S.fmt, ...next });
    FMT.save(storage, S.fmt, { prova: PROVA });
    buildKeyboard();
    buildIntroKeyboard();
    renderGuide();
    queueLink();
    say(`Tastiera ${FMT.formatName(S.fmt)}: la forma cambia, i caratteri restano quelli della tastiera ${D.LAYOUT_NAMES[S.layout]}.`);
  }
  /** Tastiera a schermo: Maiusc vale per il tasto successivo; i tasti morti (US) aspettano la lettera. */
  /** Tastiera a schermo: Maiusc e tasto morto toccati non sopravvivono a un giro nuovo o a un cambio di tastiera. */
  function clearVirtual() {
    S.vShift = false; S.vDead = null;
    for (const k of ['shiftL', 'shiftR']) if (modEls[k]) modEls[k].classList.remove('is-on');
  }
  function virtualShift() {
    S.vShift = !S.vShift;
    for (const k of ['shiftL', 'shiftR']) if (modEls[k]) modEls[k].classList.toggle('is-on', S.vShift);
  }
  const deadTriggers = () => new Set(Object.values(lay().deadKeys).filter((s) => s.length === 2).map((s) => s[0]));
  function virtualKey(k) {
    let ch = S.vShift && k.s ? k.s : k.k;
    if (S.vShift) virtualShift();
    if (S.vDead) {
      const d = S.vDead;
      S.vDead = null;
      const hit = Object.entries(lay().deadKeys).find(([, seq]) => seq[0] === d && seq[1] === ch);
      feed(hit ? hit[0] : d + ch, true);
      return;
    }
    if (deadTriggers().has(ch)) { S.vDead = ch; S.dead = true; renderGuide(); return; }
    handleChar(ch);
  }

  let hands = null;

  // ---------- Mani 3D (js/mani3d/suona3d.js) al posto della tastiera piatta ----------
  // La 3D si usa se la preferenza è accesa e il browser può: niente da file://, niente con «meno animazioni»,
  // niente senza WebGL; se i fotogrammi restano troppo bassi si torna alla tastiera piatta (solo per questa visita).
  // I test forzano un modo con window.DD_HANDS_FORCE = '2d' | '3d' (e DD_HANDS_NO_GUARD per il controllo fotogrammi).
  let hands2d = null;
  const H3 = { inst: null, loading: null, block: null, slowed: false, panel: null, choice: 0 };
  const H3_WHY = {
    file: 'Aperta come file, la pagina non può mostrare le mani in 3D: aprila dal sito.',
    motion: 'Il sistema chiede meno animazioni: le mani restano disegnate in piano.',
    webgl: 'Questo browser non disegna la grafica 3D: le mani restano disegnate in piano.',
    error: 'Le mani 3D non si sono caricate: restano quelle disegnate in piano.',
    slow: 'Le mani 3D erano troppo lente su questo computer: è tornata la tastiera piatta. Puoi riprovarle qui.',
    test: '',
  };
  const H3_MODES = {
    specchio: 'Le mani premono insieme a te; prima di ogni nota il dito giusto si prepara sopra il tasto.',
    avanti: 'Le mani suonano prima di te la nota che tocca a te, come un insegnante. Poi tocca a te.',
  };
  /** three.js r187 disegna solo con WebGL2; il contesto di prova si rilascia subito. */
  function webglOk() {
    try {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return false;
      const lose = gl.getExtension('WEBGL_lose_context');
      if (lose) lose.loseContext();
      return true;
    } catch (e) { return false; }
  }
  function hands3dBlock() {
    const force = window.DD_HANDS_FORCE;
    if (force === '2d') return 'test';
    if (location.protocol === 'file:') return 'file';
    if (force !== '3d' && reducedMotion()) return 'motion';
    if (!webglOk()) return 'webgl';
    return null;
  }
  function wants3d() { return window.DD_HANDS_FORCE === '3d' || (window.DD_HANDS_FORCE !== '2d' && store.hands.on && !H3.slowed); }
  async function loadHandsModule() {
    if (!D.Hands3D) await import(new URL('js/mani3d/suona3d.js', document.baseURI).href);
    if (!H3.panel && D.buildHandsLookPanel) {
      H3.panel = D.buildHandsLookPanel($('hp-look'), store.hands.look, (look) => { store.setHands({ look }); if (H3.inst) { H3.inst.setLook(look); queueLink(); } });
    }
  }
  /** Passa l'ascolto in corso alle mani nuove: stesso calendario, stesso orologio audio, nessuna interruzione. */
  function handOverPreview(h) {
    const p = S.preview;
    if (p && h.previewStart) h.previewStart({ events: p.events, plans: p.plans, clock: () => previewClock(p), deadLead: DEAD_LEAD });
  }
  function mount3d() {
    if (H3.inst || H3.loading) return H3.loading || Promise.resolve();
    H3.block = hands3dBlock();
    if (H3.block) { document.body.dataset.hands = '2d'; renderHandsPanel(); return Promise.resolve(); }
    document.body.dataset.hands = 'loading';
    H3.loading = (async () => {
      let inst = null;
      try {
        await loadHandsModule();
        inst = await D.Hands3D.create($('hands3d'), {
          layoutId: S.layout, format: S.fmt, log: S.fx, clock: audioNow, look: store.hands.look, mode: store.hands.mode, label: $('finger'),
          onSlow: () => onSlow3d(), guardFps: !window.DD_HANDS_NO_GUARD,
        });
        // durante il caricamento si può essere tornati alla piatta, aver cambiato tastiera, modo o aspetto
        const late = hands3dBlock();
        if (!wants3d() || late) { inst.destroy(); inst = null; if (late) H3.block = late; document.body.dataset.hands = '2d'; return; }
        inst.setLayout(S.layout);
        inst.setFormat(S.fmt);
        inst.setPaused(!!(S.run && S.run.paused));      // in pausa: solo l'indicazione, nessuna dimostrazione
        inst.setMode(store.hands.mode);
        if (store.hands.look) inst.setLook(store.hands.look);
        hands2d.clearFx();
        H3.inst = inst;
        hands = inst;
        document.body.dataset.hands = '3d';
        handOverPreview(inst);           // l'ascolto continua, ora con le mani 3D
        renderGuide();
        setTimeout(queueLink, 400);      // l'inquadratura si assesta dopo il primo disegno
      } catch (e) {
        console.warn('Mani 3D non disponibili:', e);
        if (inst) inst.destroy();
        if (hands === inst) { hands = hands2d; renderGuide(); }
        H3.inst = null;
        H3.block = 'error';
        document.body.dataset.hands = '2d';
      } finally {
        H3.loading = null;
        renderHandsPanel();
      }
    })();
    return H3.loading;
  }
  function unmount3d() {
    const inst = H3.inst;
    if (inst) {
      H3.inst = null;
      inst.destroy();
      hands = hands2d;                  // l'ascolto in corso continua con le mani disegnate (previewTick)
      hands.clearFx();
      renderGuide();
    }
    document.body.dataset.hands = '2d';
    renderHandsPanel();
  }
  function onSlow3d() {
    H3.slowed = true;
    unmount3d();
    H3.block = 'slow';
    renderHandsPanel();
    say(H3_WHY.slow);
  }
  function renderHandsPanel() {
    const on3d = !!H3.inst || (!!H3.loading && wants3d());
    document.querySelectorAll('[data-hview]').forEach((b) => b.setAttribute('aria-checked', String((b.dataset.hview === '3d') === on3d)));
    const mode = store.hands.mode;
    document.querySelectorAll('[data-hmode]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.hmode === mode)));
    $('hp-mode-d').textContent = H3_MODES[mode];
    $('hp-why').textContent = !on3d && H3.block ? H3_WHY[H3.block] || '' : '';
    $('hp-look').classList.toggle('off', !H3.panel);
    $('hp-look-note').textContent = H3.panel ? '' : 'L\'aspetto si sceglie con le mani 3D accese.';
  }
  function openHandsPanel(open = $('hands-panel').classList.contains('hidden')) {
    $('hands-panel').classList.toggle('hidden', !open);
    $('btn-hands').setAttribute('aria-expanded', String(open));
    if (open) $('hp-close').focus();
    else focusCatcher();
  }

  // ---------- Spartito a scorrimento ----------
  function pitchRange(piece) {
    const all = piece.phrases.flatMap((p) => p.notes.map((n) => n.midi));
    let lo = Math.min(...all), hi = Math.max(...all);
    if (hi - lo < 12) { const pad = (12 - (hi - lo)) / 2; lo -= pad; hi += pad; }
    return [lo, hi];
  }
  const fingerAttr = (ch) => D.fingerFor(S.layout, ch);
  /** Disegna tutte le note del giro (brano intero o frase) una volta; poi si sposta solo la striscia. */
  function renderScore() {
    const r = S.run;
    S.tl = D.timeline(r.piece, r.first, r.last);
    // passaggi più fitti: segno fisso «più fitto» sulla prima nota e riga di stato una volta per passaggio
    // (calcolati sul brano intero: una frase che comincia con le crome ha il passaggio dalla prima nota)
    S.denseRanges = D.denseRanges(r.piece, r.first, r.last);
    S.dense = new Set(S.denseRanges.map((x) => x.start));
    S.denseSaid = new Set();
    S.newSeen = new Set();
    const box = $('melody');
    box.innerHTML = '';
    const [lo, hi] = pitchRange(r.piece);
    const frag = document.createDocumentFragment();
    S.cols = S.tl.map((n, j) => {
      const col = document.createElement('span');
      const dotted = [0.75, 1.5, 3].includes(n.beats);
      col.className = 'col' + (n.ch === ' ' ? ' sp' : '') + (n.beats >= 2 ? ' long' : '') + (n.beats < 1 ? ' short' : '') + (dotted ? ' dotted' : '') + (n.rest ? ' breath' : '');
      if (j > 0 && n.i === 0) col.classList.add('phrase-start');
      else if (D.barPos(r.piece, n.phrase, n.i) === 0 && j > 0) col.classList.add('measure');
      col.dataset.i = n.i;
      col.dataset.phrase = n.phrase;
      const st = D.strokesFor(S.layout, n.ch);
      const f = fingerAttr(n.ch);
      if (f) col.dataset.finger = f;
      if (st) {
        const sh = st.find((x) => x.shift);
        if (sh) col.dataset.shift = sh.shiftFinger;
        if (st.length > 1) col.classList.add('dead');
      } else col.classList.add('nokey');
      col.style.setProperty('--h', ((n.midi - lo) / (hi - lo)).toFixed(3));
      col.style.setProperty('--w', String(Math.max(0.8, Math.min(1.6, 0.6 + n.beats * 0.4))));
      const head = document.createElement('i');
      head.className = 'head';
      head.title = D.noteName(n.midi);
      const chEl = document.createElement('b');
      chEl.className = 'ch';
      if (n.chars) {
        // testo della canzone: la sillaba intera, ogni lettera col colore del suo dito; la prima suona la nota
        col.classList.add('lyr');
        col.style.setProperty('--chars', String(n.chars.length));
        n.chars.forEach((c, k) => {
          const l = document.createElement('span');
          l.className = 'l' + (k === 0 ? ' attack' : '') + (c === ' ' ? ' sp' : '');
          if (c === ' ') l.innerHTML = '<i class="spk"><i class="spk-bar"></i></i>'; else l.textContent = c;
          const lf = fingerAttr(c);
          if (lf) l.dataset.finger = lf;
          chEl.appendChild(l);
        });
      } else if (n.ch === ' ') {
        // Spazio: un tasto-spazio stilizzato, largo, nel colore del pollice, alto come le lettere
        chEl.innerHTML = '<i class="spk"><i class="spk-bar"></i></i>';
        chEl.setAttribute('aria-label', 'Spazio');
      } else chEl.textContent = n.ch;
      if (!n.chars && isNewLetter(n.ch)) {
        // lettera nuova della tappa: anello sulla lettera e, la prima volta, l'etichetta «nuova»
        col.classList.add('new-letter');
        if (!S.newSeen.has(n.ch)) {
          S.newSeen.add(n.ch);
          const m = document.createElement('i');
          m.className = 'new-mark';
          m.textContent = 'nuova';
          col.appendChild(m);
        }
      }
      if (D.isLongNote(n.beats - (n.rest || 0))) col.classList.add('longnote');
      const dur = document.createElement('i');
      dur.className = 'dur';
      dur.innerHTML = '<i class="dur-fill"></i>';
      col.append(head, chEl, dur);
      // travatura sotto le note corte (solo col passo regolare; misura in measure)
      const beam = document.createElement('i');
      beam.className = 'beam';
      beam.setAttribute('aria-hidden', 'true');
      col.appendChild(beam);
      if (S.dense.has(j)) {
        const m = document.createElement('i');
        m.className = 'dense-mark';
        m.textContent = 'più fitto';
        m.title = 'Da qui le note sono più vicine: vai al tuo passo';
        col.classList.add('dense');
        col.appendChild(m);
      }
      if (n.rest) {
        // respiro: segno di fiato dopo la barretta, dove la nota tace prima della successiva
        const br = document.createElement('i');
        br.className = 'breath-mark';
        br.title = 'Respiro: nessun tasto, riporta le dita a casa';
        // pausa: arco sopra una zona larga quanto il respiro, con il segno di pausa (croma) al centro
        br.innerHTML = '<svg viewBox="0 0 20 32" aria-hidden="true"><circle cx="7.5" cy="9" r="3.6"/><path d="M7.5 12.6c3.4 0 6.4-1.4 8.6-4.4L8.6 29"/></svg>';
        col.appendChild(br);
      }
      frag.appendChild(col);
      return col;
    });
    box.appendChild(frag);
    S.curJ = -1;
    measure();
    F.offset = 0;
    F.pos = curBeat();
    applyPos(F.pos, true);
    renderCursor();
  }
  /**
   * Spaziatura proporzionale alle durate scritte (D.stripLayout: minimo leggibile, massimo per le note lunghe).
   * La linea di battuta sta al centro del foglio, sulla stessa verticale delle mani: lettera, colore e dito in colonna.
   */
  function measure() {
    const sc = $('score');
    const w = sc.clientWidth || 800;
    const narrow = w < 640;
    // lettere grandi (circa il doppio della versione precedente): il passo segue la larghezza del foglio
    const step = Math.max(30, Math.min(104, w / (narrow ? 9.5 : 11)));
    S.geo = { w, step, hit: Math.round(w / 2) };
    sc.style.setProperty('--step', step + 'px');
    sc.style.setProperty('--hit', S.geo.hit + 'px');
    // testo della canzone: una sillaba di più lettere chiede almeno lo spazio per scriverla
    const minW = S.tl.map((n) => (n.chars ? n.chars.length * step * 0.36 + step * 0.3 : 0));
    // passo regolare nel gioco normale; distanze fedeli alla durata solo con la modalità pianista (più difficile)
    const L = D.stripLayout(S.tl, step, D.shortestBeats(S.run.piece), minW, { uniform: !S.pianist });
    $('score').classList.toggle('even', !S.pianist);
    S.xs = L.xs;
    S.xEnd = L.end;
    S.cols.forEach((c, j) => {
      c.style.left = S.xs[j] + 'px'; c.style.setProperty('--dw', L.bars[j].toFixed(1) + 'px');
      const bm = L.beams && L.beams[j];
      if (bm) { c.dataset.beam = String(bm.n); c.style.setProperty('--bw', bm.w.toFixed(1) + 'px'); } else delete c.dataset.beam;
      if (S.tl[j].rest && L.rests[j]) { c.style.setProperty('--rx', L.rests[j].x.toFixed(1) + 'px'); c.style.setProperty('--rw', L.rests[j].w.toFixed(1) + 'px'); }
    });
    // testo della canzone: la lettera che suona (larga o stretta) ha il centro sulla linea di battuta
    for (const c of S.cols) {
      const a = c.classList.contains('lyr') && c.querySelector('.l.attack');
      if (a) c.style.setProperty('--aw', a.getBoundingClientRect().width.toFixed(1) + 'px');
    }
  }
  /** Ascissa sulla striscia per una posizione in battiti (lineare dentro ogni nota). */
  function xAt(beat) {
    const tl = S.tl;
    if (!tl.length) return 0;
    let lo = 0, hi = tl.length - 1;
    if (beat <= tl[0].beat) return S.xs[0];
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (tl[m].beat <= beat) lo = m; else hi = m - 1; }
    const n = tl[lo];
    const x1 = lo + 1 < tl.length ? S.xs[lo + 1] : S.xEnd;
    const k = Math.min(1, (beat - n.beat) / n.beats);
    return S.xs[lo] + (x1 - S.xs[lo]) * k;
  }
  const curJ = () => (S.run.done ? S.tl.length - 1 : S.run.playedNotes);
  const curBeat = () => (S.tl.length ? S.tl[Math.max(0, Math.min(S.tl.length - 1, curJ()))].beat : 0);
  function phraseAt(beat) {
    const tl = S.tl;
    let j = 0;
    while (j + 1 < tl.length && tl[j + 1].beat <= beat + 1e-6) j++;
    return tl[j] ? tl[j].phrase : 0;
  }
  function applyPos(pos, force = false) {
    if (!force && Math.abs(pos - F.pos) < 1e-4) return;
    F.pos = pos;
    $('melody').style.transform = `translate3d(${(S.geo.hit - xAt(pos)).toFixed(1)}px,0,0)`;
    const k = phraseAt(pos);
    if (k !== S.shown) { S.shown = k; renderNextPhrase(); }
  }
  function renderNextPhrase() {
    const r = S.run;
    if (S.preview && S.shown !== r.phraseIndex) { $('next-phrase').textContent = `In ascolto: frase ${S.shown + 1}`; return; }
    const next = r.phraseIndex < r.last ? r.piece.phrases[r.phraseIndex + 1] : null;
    $('next-phrase').textContent = r.done ? '' : r.only !== null ? `Frase ${r.only + 1} da sola` : next ? `Frase ${r.phraseIndex + 1} di ${r.piece.phrases.length}` : 'Ultima frase';
  }

  const PICK_OVER = 8;      // oltre 8 frasi: menu compatto con frecce invece dei pulsanti
  function renderPick() {
    const r = S.run, N = r.piece.phrases.length;
    const sel = $('ph-select');
    const cur = r.only !== null ? r.only : r.done ? r.last : r.phraseIndex;
    if (sel.options.length !== N + 1 || sel.dataset.song !== r.song.id) {
      sel.innerHTML = '';
      sel.dataset.song = r.song.id;
      sel.appendChild(new Option('', ''));
      for (let k = 0; k < N; k++) sel.appendChild(new Option(`Frase ${k + 1} di ${N}`, String(k)));
    }
    sel.options[0].textContent = `Frase ${cur + 1} di ${N} · brano intero`;
    sel.value = r.only === null ? '' : String(r.only);
    sel.classList.toggle('alone', r.only !== null);
    $('ph-prev').disabled = cur <= 0;
    $('ph-next').disabled = cur >= N - 1;
    $('scope-all').setAttribute('aria-pressed', String(r.only === null));
  }
  function pickPhrase(k) {
    const r = S.run;
    if (!Number.isInteger(k) || k < 0 || k >= r.piece.phrases.length) return;
    wakeAudio();
    const from = document.activeElement && document.activeElement.closest('#phrase-pick') ? document.activeElement : null;
    newRun({ texts: r.texts, target: r.target, only: k });
    // da tastiera il fuoco resta su freccia o menu (si può ripremere); con il mouse torna al foglio (gestore dei clic)
    if (from && !from.disabled) from.focus({ preventScroll: true });
    else if (from) $('ph-select').focus({ preventScroll: true });
  }
  // scelta col puntatore: si torna a scrivere; da tastiera il fuoco resta sul menu (frecce su e giù)
  let pickPointer = false;
  $('ph-select').addEventListener('pointerdown', () => { pickPointer = true; });
  $('ph-select').addEventListener('keydown', () => { pickPointer = false; });
  $('ph-select').addEventListener('change', () => {
    const v = $('ph-select').value; const r = S.run;
    const byPointer = pickPointer;
    pickPointer = false;
    if (v !== '') pickPhrase(Number(v));
    else newRun({ texts: r.texts, target: r.target });
    // il fuoco segue il modo della scelta: puntatore → si torna a scrivere; tastiera (anche su touch) → resta sul menu
    if (byPointer) { $('ph-select').blur(); focusCatcher(); } else $('ph-select').focus({ preventScroll: true });
  });
  $('ph-prev').addEventListener('click', () => { const r = S.run; pickPhrase((r.only !== null ? r.only : r.phraseIndex) - 1); });
  $('ph-next').addEventListener('click', () => { const r = S.run; pickPhrase((r.only !== null ? r.only : r.done ? r.last : r.phraseIndex) + 1); });

  function renderPhrases() {
    const ol = $('phrases');
    const r = S.run;
    const pick = r.piece.phrases.length > PICK_OVER;
    ol.classList.toggle('hidden', pick);
    show('phrase-pick', pick);
    if (pick) { renderPick(); return; }
    const many = r.piece.phrases.length > 4;
    ol.classList.toggle('many', many);
    if (ol.children.length !== r.piece.phrases.length || ol.dataset.song !== r.song.id) {
      ol.innerHTML = '';
      ol.dataset.song = r.song.id;
      r.piece.phrases.forEach((p, i) => {
        const li = document.createElement('li');
        li.innerHTML = '<button type="button"><span class="ph-name"></span><span class="ph-bar"><i></i></span></button>';
        // «Frase» si nasconde alla vista quando lo spazio è poco (testata su una riga), ma resta nel testo
        if (many) li.querySelector('.ph-name').textContent = String(i + 1);
        else li.querySelector('.ph-name').innerHTML = `<span class="ph-word">Frase </span>${i + 1}`;
        li.firstChild.dataset.scope = String(i);
        ol.appendChild(li);
      });
    }
    r.piece.phrases.forEach((p, i) => {
      const li = ol.children[i], btn = li.firstChild;
      const inRun = i >= r.first && i <= r.last;
      const done = inRun && (r.done || i < r.phraseIndex);
      const cur = inRun && !r.done && i === r.phraseIndex;
      li.className = done ? 'done' : cur ? 'current' : '';
      if (cur && r.only === null) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
      const n = done ? p.notes.length : cur ? r.pos : 0;
      li.querySelector('i').style.width = `${(n / p.notes.length) * 100}%`;
      btn.setAttribute('aria-pressed', String(r.only === i));
      btn.setAttribute('aria-label', `Frase ${i + 1}, da sola: ${p.text}. ${inRun ? `${n} note su ${p.notes.length}` : 'non in questo giro'}`);
    });
    $('scope-all').setAttribute('aria-pressed', String(r.only === null));
  }

  /** Lettere fatte, lettera attuale; aggiorna solo ciò che cambia (brani lunghi). */
  function renderCursor() {
    const r = S.run;
    const j = r.done ? S.tl.length : r.playedNotes;
    const prev = S.curJ;
    if (prev < 0 || j < prev) {
      S.cols.forEach((c, k) => { c.classList.toggle('done', k < j); c.classList.toggle('current', k === j); });
    } else {
      for (let k = Math.max(0, prev); k < Math.min(j, S.cols.length); k++) { S.cols[k].classList.add('done'); S.cols[k].classList.remove('current'); }
      if (S.cols[j]) S.cols[j].classList.add('current');
    }
    S.curJ = j;
    renderLetters();
    renderSlider();
    renderPhrases();
    renderNextPhrase();
    renderGuide();
  }

  /** Testo della canzone: lettere scritte e lettera da scrivere dentro la sillaba attuale. */
  let lettersCol = null;
  function renderLetters() {
    if (lettersCol) { lettersCol.querySelectorAll('.l.ok, .l.now').forEach((l) => l.classList.remove('ok', 'now')); lettersCol = null; }
    const r = S.run;
    const col = !r.done && S.cols[S.curJ];
    if (!col || !col.classList.contains('lyr')) return;
    const ls = col.querySelectorAll('.l');
    ls.forEach((l, k) => { l.classList.toggle('ok', k < r.sub); l.classList.toggle('now', k === r.sub); });
    lettersCol = col;
  }

  function renderGuide() {
    const r = S.run;
    const listening = !!S.preview;
    document.querySelectorAll('.key.is-next').forEach((k) => k.classList.remove('is-next'));
    const ch = r && !r.done && !listening ? r.expected : null;
    const plan = ch !== null ? planFor(ch) : null;
    if (!plan) { hands.suggest(null); if (!listening) placeCue(null); queueLink(); return; }
    const step = S.dead && plan.length > 1 ? 1 : 0;
    for (const p of plan[step]) { const el = keyFor(p.id); if (el) el.classList.add('is-next'); }
    hands.suggest(plan[step], guideText(ch, plan, step));
    placeCue(curJ(), ch, 'next');
    queueLink();
  }

  // ---------- Segno sotto la lettera e cerchio che si stringe ----------
  const cue = document.createElement('span');
  cue.className = 'cue';
  cue.innerHTML = '<i class="cue-fill"></i>';
  const cueFill = cue.firstChild;
  const ring = document.createElement('span');
  ring.className = 'ring';
  function placeCue(j, ch, kind) {
    const col = j === null ? null : S.cols[j];
    if (!col || ch === null || ch === undefined) { cue.remove(); ring.remove(); return; }
    const f = fingerAttr(ch);
    if (f) { cue.dataset.finger = f; ring.dataset.finger = f; } else { delete cue.dataset.finger; delete ring.dataset.finger; }
    cue.dataset.kind = kind;
    // testo della canzone: il segno sta sotto la lettera da scrivere (in ascolto sotto quella che suona)
    const host = col.classList.contains('lyr') ? col.querySelector(kind === 'next' ? '.l.now' : '.l.attack') || col : col;
    if (cue.parentNode !== host) host.appendChild(cue);
    // anello e segno sullo stesso carattere: quello da scrivere (nel testo della canzone anche dentro la sillaba)
    const rhost = host === col ? col : host;
    if (kind === 'next' && F.on && !reducedMotion()) { if (ring.parentNode !== rhost) rhost.appendChild(ring); } else ring.remove();
    paintApproach();
  }
  /** Cerchio e segno: 1 = appena suonata la nota prima, 0 = adesso. Prima del primo tasto il cerchio è fermo. */
  function paintApproach(st = null) {
    const timed = F.on && F.anchor && !S.preview;
    const a = timed ? (st ? st.approach : D.followAt(F.anchor, performance.now()).approach) : 0;
    ring.style.transform = `translate(-50%,-50%) scale(${(1 + 1.5 * a).toFixed(3)})`;
    ring.style.opacity = timed ? String(0.35 + 0.65 * (1 - a)) : '';
    ring.dataset.state = !timed ? 'ready' : a <= 0 ? 'now' : 'wait';
    cueFill.style.transform = timed && !reducedMotion() ? `scaleX(${(1 - a).toFixed(3)})` : '';
  }

  // ---------- Movimento della striscia ----------
  function targetPos(now) {
    if (S.preview) return previewPos();
    const r = S.run;
    if (!r || !S.tl.length) return 0;
    if (r.done) return S.tl.at(-1).beat + S.tl.at(-1).beats;
    if (F.on && F.anchor && !reducedMotion()) return D.followAt(F.anchor, now).beat;
    return curBeat();
  }
  /**
   * Disegno della striscia: sincrono, si può chiamare quando serve; dice se c'è ancora qualcosa da animare.
   * Non tocca F.raf: un solo callback di animazione alla volta, lo gestisce tick (rilievo: cicli moltiplicati).
   */
  function draw(now = performance.now()) {
    const dt = Math.min(100, now - (F.last || now));
    F.last = now;
    if (DRAG.moving && DRAG.id !== null) return false;   // la striscia la muove il puntatore
    if (S.preview) previewTick();
    if (reducedMotion()) F.offset = 0;
    else if (F.offset) { F.offset *= Math.exp(-dt / 70); if (Math.abs(F.offset) < 0.01) F.offset = 0; }
    applyPos(targetPos(now) + F.offset);
    let waiting = false;
    if (F.on && F.anchor && !S.preview) {
      const st = D.followAt(F.anchor, now);
      paintApproach(st);
      if (st.due && !F.due) {
        F.due = true;
        F.dueAt = now;
        cue.dataset.beat = 'now';
        const c = F.log.at(-1);
        if (c && c.shownAt === undefined) c.shownAt = now;
        if (!reducedMotion() && cue.animate) cue.animate([{ transform: 'translateX(-50%) scale(1.35)' }, { transform: 'translateX(-50%) scale(1)' }], { duration: 220, easing: 'cubic-bezier(.16,1,.3,1)' });
      }
      waiting = !st.due;
    }
    return !!(S.preview || F.offset || waiting) && !document.hidden;
  }
  /** Callback di animazione: l'unico che azzera e riaccoda F.raf. */
  function tick(now) {
    F.raf = 0;
    F.ticks = (F.ticks || 0) + 1;
    if (draw(now)) F.raf = requestAnimationFrame(tick);
  }
  function kick() { if (!F.raf) F.raf = requestAnimationFrame(tick); }
  /** Disegno subito e, se serve, animazione nei fotogrammi successivi (mai un secondo ciclo). */
  function frame() { if (draw()) kick(); }
  /** Ferma l'attesa a tempo: la striscia resta sulla nota attuale, il segno torna semplice. */
  function followReset() {
    F.anchor = null;
    F.due = false;
    delete cue.dataset.beat;
    cueFill.style.transform = '';
    paintApproach();
    F.offset = 0;
    applyPos(targetPos(performance.now()));
  }
  /**
   * Dopo il tasto giusto della nota j: la striscia corre verso la nota successiva al tempo `bpm` (quello dello
   * scorrimento); l'ancora tiene anche il tempo misurato (S.bpm), che decide le attese e quindi regolarità e record.
   */
  function followAfter(j, at, beats, bpm = S.bpm) {
    const before = F.pos;
    F.anchor = null;
    F.due = false;
    delete cue.dataset.beat;
    const r = S.run;
    if (F.on && !r.done && S.tl[j + 1]) {
      F.anchor = { fromBeat: S.tl[j].beat, toBeat: S.tl[j + 1].beat, at, bpm, measureBpm: S.bpm };
      const c = { from: at, due: at + (beats * 60000) / bpm, ms: (beats * 60000) / bpm, beats, phrase: S.tl[j].phrase, pos: S.tl[j].i, bpm, measureBpm: S.bpm };
      F.log.push(c);
      cue.dataset.beat = 'wait';
    }
    if (!reducedMotion()) F.offset = before - targetPos(performance.now());
    paintApproach();
    kick();
    frame();
  }
  function setScroll(on) {
    F.on = on;
    store.setScroll(on);
    followReset();
    $('btn-scroll').setAttribute('aria-pressed', String(on));
    renderGuide();
    renderModes('scroll');
    say(on
      ? 'Scorrimento acceso: dopo il primo tasto le note scorrono al tempo scelto. Premi quando il cerchio si chiude; se sei in ritardo, ti aspettano.'
      : 'Scorrimento spento: le note avanzano a ogni tasto giusto, al tempo che vuoi.');
  }

  // ---------- Striscia trascinabile (pellicola) e cursore da tastiera ----------
  /** Posizione in battiti per un'ascissa della striscia (inversa di xAt). */
  function beatAtX(x) {
    const tl = S.tl;
    if (!tl.length) return 0;
    if (x <= S.xs[0]) return tl[0].beat;
    let lo = 0, hi = tl.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (S.xs[m] <= x) lo = m; else hi = m - 1; }
    const x1 = lo + 1 < tl.length ? S.xs[lo + 1] : S.xEnd;
    const k = Math.max(0, Math.min(1, (x - S.xs[lo]) / Math.max(1e-6, x1 - S.xs[lo])));
    return tl[lo].beat + k * tl[lo].beats;
  }
  /** Nota della striscia più vicina alla linea di battuta per una posizione in battiti. */
  function noteAtBeat(beat) {
    const x = xAt(beat);
    let best = 0;
    S.xs.forEach((xj, j) => { if (Math.abs(xj - x) < Math.abs(S.xs[best] - x)) best = j; });
    return best;
  }
  const where = (j) => { const n = S.tl[j]; return n ? `${n.ch === ' ' ? 'lo Spazio' : `«${n.ch}»`}, frase ${n.phrase + 1}, nota ${n.i + 1}` : ''; };
  /**
   * Nota indicata dal cursore della striscia: in ascolto quella che suona (o quella da cui l'ascolto sta ripartendo),
   * altrimenti quella da scrivere. Unico punto di verità per ARIA e frecce.
   */
  function sliderIndex() {
    if (!S.tl.length) return 0;
    const p = S.preview;
    const j = S.pendingFrom !== null && S.pendingFrom !== undefined ? S.pendingFrom : p ? p.base + Math.max(0, p.k - 1) : curJ();
    return Math.max(0, Math.min(S.tl.length - 1, j));
  }
  function renderSlider() {
    const sc = $('score'), r = S.run;
    if (!r || !S.tl.length) return;
    const j = sliderIndex();
    sc.setAttribute('aria-valuemax', String(S.tl.length));
    sc.setAttribute('aria-valuenow', String(j + 1));
    sc.setAttribute('aria-valuetext', `Nota ${j + 1} di ${S.tl.length}: ${where(j)}`);
  }
  /**
   * Salto alla nota j della striscia. In ascolto: il brano riparte da lì. Mentre scrivi: si riparte da quella nota,
   * il giro conta il salto e non vale come record. Dopo la fine del giro non si salta.
   */
  function seekTo(j, { announce = true } = {}) {
    const r = S.run;
    if (!r || r.done || r.paused || !S.tl.length) return;
    j = Math.max(0, Math.min(S.tl.length - 1, j));
    if (S.preview || S.pendingFrom !== null) { startPreview({ from: j }); return; }
    endHold('reset');
    const moved = r.seek(j);
    followReset();
    S.curJ = -1;                         // ridisegna tutte le note (fatte e da fare) dalla nuova posizione
    renderCursor();
    F.offset = 0;
    applyPos(targetPos(performance.now()), true);
    if (moved && announce) say(`Si riparte da ${where(j)}. Un giro con la striscia spostata non vale come record.`);
    if (moved) { S.denseSaid = new Set(); S.denseEnd = undefined; denseNotice(j, { keep: announce, entry: true }); }
  }
  // Trascinamento: il puntatore si cattura alla pressione, così il rilascio arriva sempre qui (anche fuori dal foglio);
  // annullamento (pointercancel, perdita della cattura, Esc) = nessun salto, la striscia torna dov'era.
  const DRAG = { id: null, x0: 0, pos0: 0, moving: false, wasPreview: false, j: null };
  const scoreEl = $('score');
  function dragReset() {
    DRAG.id = null; DRAG.moving = false; DRAG.j = null;
    delete document.body.dataset.drag;
    S.cols.forEach((c) => c.classList.remove('drag-at'));
  }
  /** Gesto annullato: niente salto; se stava ascoltando, l'ascolto resta fermo. */
  function dragCancel() {
    if (DRAG.id === null) return false;
    const was = DRAG.moving, prev = DRAG.wasPreview;
    try { scoreEl.releasePointerCapture(DRAG.id); } catch (err) { /* già rilasciato */ }
    dragReset();
    if (was) {
      F.offset = 0;
      applyPos(targetPos(performance.now()), true);
      kick();
      say(prev ? 'Trascinamento annullato: ascolto fermato.' : 'Trascinamento annullato.');
    }
    return was;
  }
  scoreEl.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !S.run || S.run.done || S.run.paused) return;
    DRAG.id = e.pointerId; DRAG.x0 = e.clientX; DRAG.pos0 = F.pos; DRAG.moving = false; DRAG.j = null;
    try { scoreEl.setPointerCapture(e.pointerId); } catch (err) { /* puntatore già rilasciato */ }
  });
  scoreEl.addEventListener('pointermove', (e) => {
    if (DRAG.id !== e.pointerId) return;
    if (e.pointerType === 'mouse' && !(e.buttons & 1)) { dragCancel(); return; }   // tasto già rilasciato altrove
    const dx = e.clientX - DRAG.x0;
    if (!DRAG.moving) {
      if (Math.abs(dx) < 6) return;
      DRAG.moving = true;
      DRAG.wasPreview = !!S.preview;
      if (S.preview) stopPreview({ quiet: true });
      F.anchor = null; F.due = false; F.offset = 0;
      paintApproach();                   // anello fermo durante il trascinamento
      document.body.dataset.drag = 'on';
    }
    const pos = Math.max(0, Math.min(S.tl.at(-1).beat, beatAtX(xAt(DRAG.pos0) - dx)));
    F.pos = pos;
    $('melody').style.transform = `translate3d(${(S.geo.hit - xAt(pos)).toFixed(1)}px,0,0)`;
    DRAG.j = noteAtBeat(pos);
    S.cols.forEach((c, k) => c.classList.toggle('drag-at', k === DRAG.j));
  });
  function dragEnd(e) {
    if (DRAG.id !== e.pointerId) return;
    const moving = DRAG.moving, j0 = DRAG.j, prev = DRAG.wasPreview;
    try { scoreEl.releasePointerCapture(e.pointerId); } catch (err) { /* già rilasciato */ }
    dragReset();
    if (!moving) return;
    DRAG.justDragged = performance.now();
    const j = j0 === null ? curJ() : j0;
    if (prev) startPreview({ from: j });
    else seekTo(j);
    focusCatcher();
  }
  scoreEl.addEventListener('pointerup', dragEnd);
  scoreEl.addEventListener('pointercancel', (e) => { if (DRAG.id === e.pointerId) dragCancel(); });
  scoreEl.addEventListener('lostpointercapture', (e) => { if (DRAG.id === e.pointerId) dragCancel(); });
  scoreEl.addEventListener('keydown', (e) => {
    const r = S.run;
    if (!r || r.done || r.paused) return;
    const cur = sliderIndex();
    const startOf = (k) => S.tl.findIndex((n) => n.phrase === k);
    const ph = S.tl[cur] ? S.tl[cur].phrase : 0;
    let j = null;
    if (e.key === 'ArrowLeft') j = cur - 1;
    else if (e.key === 'ArrowRight') j = cur + 1;
    else if (e.key === 'PageUp') j = S.tl[cur] && S.tl[cur].i > 0 ? startOf(ph) : Math.max(0, startOf(ph - 1));
    else if (e.key === 'PageDown') { const k = startOf(ph + 1); j = k < 0 ? S.tl.length - 1 : k; }
    else if (e.key === 'Home') j = 0;
    else if (e.key === 'End') j = S.tl.length - 1;
    if (j === null) return;
    e.preventDefault();
    e.stopPropagation();
    seekTo(j);
  });

  // ---------- Interruttori: scorrimento a tempo, modalità pianista, testo della canzone ----------
  const PIANIST_NOTE = 'Per le note lunghe tieni premuto come al pianoforte. Quando scrivi davvero, premi e rilascia.';
  /** Perché il testo della canzone non c'è ('' = c'è): dati del brano o tastiera che non scrive qualche carattere. */
  function lyricsWhy(g) {
    const why = D.lyricsProblem(g);
    if (why) return why;
    const missing = [...new Set(Array.from(D.lyricTexts(g).join('')))].filter((c) => !D.strokesFor(S.layout, c));
    return missing.length ? `con questa tastiera non si scrive ${missing.map((c) => `«${c}»`).join(' ')}` : '';
  }
  let modeFocus = null;
  function renderModes(changed = null) {
    if (changed) modeFocus = changed;
    $('btn-pianist').setAttribute('aria-pressed', String(S.pianist));
    $('btn-maestro').setAttribute('aria-pressed', String(S.maestro));
    const why = lyricsWhy(S.song);
    const lb = $('btn-lyrics');
    lb.setAttribute('aria-pressed', String(S.lyrics && !why));
    if (why) { lb.setAttribute('aria-disabled', 'true'); lb.title = `Testo della canzone non disponibile: ${why}`; } else { lb.removeAttribute('aria-disabled'); lb.title = ''; }
    $('score').classList.toggle('pianist', S.pianist);
    const L = S.song.lyrics;
    const credit = $('lyrics-credit');
    const on = S.run && S.run.lyrics;
    credit.textContent = on ? `Testo di «${L.title || S.song.title}»: ${L.source}${L.note ? ' ' + L.note : ''}` : '';
    show('lyrics-credit', !!on);
    // una riga sola accanto agli interruttori: spiega l'ultimo toccato, poi pianista e testo se accesi
    let note = '';
    if (modeFocus === 'lyrics' && why) note = `Testo della canzone: non disponibile, ${why}.`;
    else if (modeFocus === 'lyrics' && on) note = `Si scrive il testo vero: la prima lettera di ogni sillaba suona la nota, le altre lettere e lo Spazio si scrivono in silenzio.`;
    else if (S.pianist) note = PIANIST_NOTE;
    else if (on) note = 'Testo della canzone: la prima lettera di ogni sillaba suona la nota.';
    else if (S.lyrics && why) note = `Testo della canzone non disponibile per questo brano: ${why}.`;
    $('mode-note').textContent = note;
  }
  function setPianist(on) {
    S.pianist = !!on;
    store.setPianist(S.pianist);
    // cambiata a giro iniziato: quel giro non vale per il traguardo del pianista
    if (S.run && S.run.begun && !S.run.done) S.pianistMixed = true;
    if (!S.pianist) endHold('keyup');
    if (S.run) { measure(); applyPos(F.pos, true); queueLink(); }
    renderModes('pianist');
    say(S.pianist ? `Modalità pianista accesa. ${PIANIST_NOTE}` : 'Modalità pianista spenta: ogni nota suona per la sua durata scritta.');
  }
  function setLyrics(on) {
    const why = lyricsWhy(S.song);
    // pulsante non disponibile: non cambia né la preferenza né il giro, dice solo il perché
    if (why) { modeFocus = 'lyrics'; renderModes('lyrics'); say(`Testo della canzone non disponibile per «${S.song.title}»: ${why}.`); return; }
    S.lyrics = !!on;
    store.setLyrics(S.lyrics);
    const r = S.run;
    newRun({ only: r ? r.only : null });
    renderModes('lyrics');
    say(S.lyrics ? `Testo della canzone: scrivi «${S.run.piece.phrases[S.run.phraseIndex].text}». La prima lettera di ogni sillaba suona la nota.` : 'Testo della canzone spento: si torna alle parole del brano.');
  }

  function say(msg) { $('status').textContent = msg; }

  // ---------- Consigli del maestro: una nota a margine sul leggio, mai un pop-up ----------
  const MA = D.maestro;
  /** Nessun giro mai fatto (in nessun brano) e nessuno in questa visita: la postura prima del primo brano. */
  const firstEver = () => !S.history.length && !Object.keys(store.data.songs).length;
  function showTip(tip) {
    if (!tip || !S.maestro) return false;
    if (tip.id === S.lastTip && S.tip && S.tip.id === tip.id) return false;
    S.tip = tip;
    S.tipRun = S.run;                    // giro in cui è comparso: dal giro dopo è «vecchio» e si può sostituire
    S.lastTip = tip.id;
    if (/^posture/.test(tip.id)) S.postureTurn++;
    const box = $('maestro');
    $('maestro-title').textContent = tip.title || '';
    $('maestro-text').textContent = tip.text;
    box.dataset.tip = tip.id;
    box.title = tip.why && tip.why !== 'postura' ? `Perché: ${tip.why}` : '';
    box.classList.remove('hidden');
    if (!reducedMotion() && box.animate) box.animate([{ opacity: 0, transform: 'translateY(-4px)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.16,1,.3,1)' });
    S.fx.push({ type: 'maestro', id: tip.id });
    return true;
  }
  function hideTip() { S.tip = null; S.tipRun = null; $('maestro').classList.add('hidden'); delete $('maestro').dataset.tip; }
  /** Inizio giro: resta il consiglio del giro prima; senza, la postura se non hai ancora mai suonato. */
  function maestroStart() {
    if (!S.maestro) { hideTip(); return; }
    if (S.tip) return;
    showTip(MA.advise({ moment: 'start', firstEver: firstEver(), last: S.lastTip, turn: S.postureTurn, song: S.song, layout: S.layout }));
  }
  /**
   * A fine frase (dati del giro finora) o in un respiro lungo (postura). Un consiglio comparso in questo giro resta
   * finché lo chiudi o finisce il giro; quello rimasto dal giro prima si può sostituire. true = consiglio mostrato.
   */
  function maestroCheck(moment) {
    if (!S.maestro || !S.run) return false;
    if (S.tip && S.tipRun === S.run) return false;
    if (moment === 'breath') {
      // respiro lungo: a turno un consiglio di postura e una curiosità verificata (con la fonte)
      S.breaths = (S.breaths || 0) + 1;
      if (S.breaths % 2 === 0) return showTip(factTip());
      return showTip(MA.advise({ moment, last: S.lastTip, turn: S.postureTurn }));
    }
    const t = MA.advise({ moment, run: S.run.summary({ bpm: S.bpm }), history: S.history, song: S.song, layout: S.layout, last: S.lastTip });
    return t ? showTip(t) : false;
  }
  // ---------- Curiosità verificate (js/suona/facts.js) e campana della velocità ----------
  const FX = D.facts;
  S.factsSeen = [];
  function nextFact() { const f = FX.pick(S.factsSeen); S.factsSeen.push(f.id); return f; }
  function factTip() { const f = nextFact(); return { id: 'fact-' + f.id, title: 'Lo sapevi?', text: `${f.text} Fonte: ${FX.cite(f)}.`, why: 'curiosità', priority: 7 }; }
  /**
   * Riepilogo: dove sta la velocità media vera del giro (caratteri giusti / 5 al minuto, pause e ascolti esclusi)
   * rispetto ai riferimenti dello studio, detto con onestà. Solo giri interi senza salti (avanti o indietro).
   */
  function renderBell(s) {
    const box = $('res-bell');
    const jumped = !!(s.jumps && (s.jumps.skipped || s.jumps.back));
    const chars = Math.max(0, s.keystrokes - s.errors), secs = s.activeMs / 1000;
    if (jumped || s.only !== null || secs < 5 || chars < 10) { box.classList.add('hidden'); return; }
    const b = FX.bell((chars / 5) / (secs / 60), { chars, secs });
    $('bell-text').textContent = b.text;
    const W = 260, H = 74, base = 52, top = 8, maxW = 130;
    const X = (w) => (Math.min(maxW, Math.max(0, w)) / maxW) * W;
    const pts = FX.bellCurve(52, maxW).map((p) => `${X(p.x).toFixed(1)},${(base - p.y * (base - top)).toFixed(1)}`);
    const mark = (w, label, cls = '') => `<line class="bm ${cls}" x1="${X(w)}" x2="${X(w)}" y1="${top - 2}" y2="${base}"/><text class="bl ${cls}" x="${X(w)}" y="${H - 6}">${label}</text>`;
    const st = FX.STUDY;
    $('bell-svg').innerHTML = `<polygon class="bf" points="0,${base} ${pts.join(' ')} ${W},${base}"/><polyline class="bc" points="${pts.join(' ')}"/>`
      + `<line class="bx" x1="0" x2="${W}" y1="${base}" y2="${base}"/>`
      + mark(st.p10, String(st.p10)) + mark(52, 'media 52') + mark(st.p90, String(st.p90))
      + `<circle class="you" cx="${X(b.wpm)}" cy="${base}" r="5.5"/><text class="youl" x="${X(b.wpm)}" y="${top + 2}">tu ${b.wpm}</text>`;
    $('bell-svg').setAttribute('aria-label', `Curva approssimata delle velocità dello studio: 10% più lento sotto ${st.p10}, media 52, 10% più veloce sopra ${st.p90} parole al minuto; tu ${b.wpm}.`);
    box.dataset.zone = b.zone;
    box.classList.remove('hidden');
  }
  /** Riepilogo, ogni due giri: una curiosità verificata con la fonte. */
  function renderFact() {
    const p = $('res-fact');
    if (S.history.length % 2 === 0) { p.classList.add('hidden'); return; }
    const f = nextFact();
    p.textContent = '';
    const b = document.createElement('strong');
    b.textContent = 'Lo sapevi? ';
    const src = document.createElement('span');
    src.className = 'fact-src';
    src.textContent = ` Fonte: ${FX.SOURCES[f.source].short}, «${FX.SOURCES[f.source].title}», doi:${FX.SOURCES[f.source].doi}.`;
    p.append(b, document.createTextNode(f.text), src);
    p.dataset.fact = f.id;
    p.classList.remove('hidden');
  }
  function setMaestro(on) {
    S.maestro = !!on;
    store.setMaestro(S.maestro);
    $('btn-maestro').setAttribute('aria-pressed', String(S.maestro));
    if (!S.maestro) { hideTip(); $('res-maestro').classList.add('hidden'); }
    else maestroStart();
    say(S.maestro ? 'Consigli del maestro accesi: una nota a margine sul leggio, ogni tanto. Si chiude con la crocetta.' : 'Consigli del maestro spenti.');
  }
  function nudge(j) {
    const c = S.cols[j];
    if (!c) return;
    c.classList.remove('wrong'); void c.offsetWidth; c.classList.add('wrong');
    clearTimeout(c._wrongTimer);
    c._wrongTimer = setTimeout(() => c.classList.remove('wrong'), 700);
  }

  // ---------- Giro ----------
  function newRun({ texts = null, target = null, only = null } = {}) {
    endHold('reset');
    S.holds = []; S.longNotes = 0; S.pianistMixed = false;
    stopPreview();
    if (piano) piano.silence();
    if (hands && hands.setPaused) hands.setPaused(false);
    if (hands) hands.clearFx();
    S.dead = false;
    clearVirtual();
    // testo della canzone se acceso e possibile; il ripasso mirato torna sempre alle parole generate
    const lyrics = S.lyrics && !target && lyricsWhy(S.song) === '';
    // «Segue te»: ogni giro parte dal tempo consigliato e poi segue chi suona; a tempo fisso la percentuale scelta
    S.run = new D.SuonaRun({ song: S.song, texts: target ? texts : null, target, only, lyrics, follow: following() ? D.recommendedPct(S.song) : null });
    S.bpm = S.run.follow ? S.run.follow.bpm : D.bpmForPct(S.song, S.pct);
    S.scrollBpm = null;
    S.scrollDense = false;
    S.denseEnd = undefined;
    S.liveTrend = 0;
    renderModes();
    F.anchor = null; F.due = false; delete cue.dataset.beat;
    S.intro2 = true;
    $('btn-listen').querySelector('span').textContent = only === null ? 'Ascolta il brano' : 'Ascolta la frase';
    if (document.body.dataset.view !== 'catalog') { show('play', true); show('results', false); }
    show('veil', false);
    document.body.dataset.state = 'ready';
    $('btn-pause').querySelector('span').textContent = 'Pausa';
    $('btn-pause').setAttribute('aria-pressed', 'false');
    S.shown = null;
    renderScore();
    const first = S.run.expected === ' ' ? 'lo Spazio' : `«${S.run.expected}»`;
    const where = only === null ? '' : `Frase ${only + 1} da sola. `;
    say(target
      ? `${where}Giro mirato sulla «${target}»: stessa melodia, parole nuove. Comincia da ${first}.`
      : only !== null
        ? `${where}Comincia da ${first}. Per tornare a tutto il brano scegli «Brano intero».`
        : `Appoggia le dita su A S D F e J K L ${lay().homeRow[9]}, i pollici sullo Spazio. Poi scrivi: la prima nota è ${first}.`);
    denseNotice(curJ(), { keep: true, entry: true });   // giro che comincia dentro un passaggio fitto
    markPresets();                       // col testo della canzone cambiano le parole al minuto
    maestroStart();
    focusCatcher();
  }

  /** Testo arrivato dal campo: un carattere alla volta; dopo un tasto morto due caratteri valgono in fila. */
  function feed(text, afterDead) {
    const chars = Array.from(text);
    if (!chars.length) return;
    if (chars.length === 1 || afterDead) { for (const c of chars) handleChar(c); return; }
    say('Suona un tasto alla volta: più lettere insieme non valgono.');
  }

  function handleChar(ch) {
    const r = S.run;
    if (S.intro.open || document.body.dataset.view === 'catalog') return;   // nel catalogo i tasti non suonano
    if (!r || r.done) return;
    if (r.paused) { say('In pausa: premi Riprendi o Esc per continuare.'); return; }
    S.dead = false;
    if (S.preview) { stopPreview(); say(''); }
    const j = curJ();
    const attack = r.attack;
    // attesa lunga dello scorrimento (oltre la durata scritta + 1 battito): non entra nella misura del ritmo.
    // La scadenza si calcola dall'ancora all'istante del tasto, non dal fotogramma che l'ha disegnata, e sempre al
    // tempo misurato (mai a quello ridotto dello scorrimento sui passaggi fitti).
    if (attack && F.on && F.anchor && D.scrollWait(F.anchor, performance.now())) r.markWait();
    const res = r.input(ch);
    document.body.dataset.state = 'playing';
    if (res.result === 'caps') { say(`Sembra attivo Bloc Maiusc: qui va «${res.expected}» minuscola. Spegnilo; per le maiuscole si usa Maiusc.`); renderGuide(); return; }
    if (res.result === 'error') {
      const exp = res.expected;
      const plan = planFor(exp);
      if (exp !== exp.toLowerCase() && ch === exp.toLowerCase() && plan) {
        const [k, m] = plan.at(-1);
        say(`Qui va «${exp}» maiuscola: tieni ${keyName(m.id)} ${withFinger(m.finger)} e premi ${keyName(k.id)} ${withFinger(k.finger)}.`);
      } else {
        const want = exp === ' ' ? 'lo Spazio' : `«${exp}»`;
        say(`Qui va ${want}, ${plan ? plan.length > 1 ? guideText(exp, plan, 0).replace(/^[^:]+: /, '') : withFinger(plan[0][0].finger) + (plan[0][1] ? ` e ${keyName(plan[0][1].id)} ${withFinger(plan[0][1].finger)}` : '') : 'ma questo carattere non c\'è sulla tua tastiera'}.`);
      }
      nudge(j);
      flashKey(ch, 'is-wrong');
      renderGuide();
      return;
    }
    if (res.result !== 'ok') return;
    const n = res.note;
    const pressedAt = performance.now();
    const plan = planFor(res.char);
    if (plan) { hands.tap(res.char, plan.at(-1)); for (const p of plan.at(-1)) flashKey(p.id, 'is-hit'); }
    if (!n) {
      // lettera silenziosa del testo: giusta, nessuna nota, nessuna scadenza
      if (res.done) { renderCursor(); finishAfterHold(); return; }
      const before = F.pos;
      renderCursor();
      // fine sillaba: senza un'ancora a tempo la striscia passa alla prossima sillaba (nessuna scadenza nuova)
      if (!(F.on && F.anchor && !reducedMotion())) { if (!reducedMotion()) F.offset = before - targetPos(performance.now()); kick(); frame(); }
      if (res.phraseDone && r.only === null) say(`Frase ${r.phraseIndex} suonata. Ora la frase ${r.phraseIndex + 1}.`);
      return;
    }
    // «Segue te»: tempo seguito (S.bpm, quello dei record) e tempo dello scorrimento per arrivare alla prossima nota,
    // che sui passaggi fitti non chiede più note al secondo di quelle che hai appena suonato (+15%)
    let playBpm = S.bpm;
    if (r.follow) {
      const b = r.follow.bpm, sc = r.follow.scrollBpm(n.beats);
      const was = S.scrollDense && S.scrollBpm ? S.scrollBpm : S.bpm;   // il tempo che l'indicatore mostrava
      S.bpm = b;
      // il tetto vale sempre per lo scorrimento e il suono; l'indicatore «note fitte» solo se si vede (≥ mezzo battito)
      S.scrollBpm = sc < b ? sc : null;
      S.scrollDense = sc < b - 0.5;
      playBpm = Math.min(b, sc);
      S.liveTrend = Math.sign(Math.round(S.scrollDense ? sc : b) - Math.round(was));
      renderLive();
    }
    endHold('next');                     // la nota nuova chiude la tenuta della precedente (legato)
    const sb = D.soundBeats(n);          // con il respiro la nota suona meno della sua distanza dalla successiva
    const long = S.pianist && D.isLongNote(sb);
    if (long) S.longNotes++;
    const holdCode = long && KEYS.last && KEYS.down.has(KEYS.last) ? KEYS.last : null;
    const cap = D.holdCapFor(n, S.bpm);  // con il respiro la tenuta finisce dove finisce il suono
    const ev = piano ? piano.play(n.midi, holdCode ? { vel: n.vel, dur: cap, sustain: true } : { vel: n.vel, dur: sb * 60 / playBpm }) : null;
    S.played.push({ ch: res.char, midi: n.midi, at: audioNow(), t: pressedAt, ev: !!ev });
    if (holdCode) startHold(holdCode, ev, j, sb, cap);
    else if (long) S.holds.push({ beats: sb, ms: 0, kept: false });
    if (res.done) { renderCursor(); finishAfterHold(); return; }
    renderCursor();
    // fine frase: prima i dati del giro; se non c'è niente da dire e la frase finisce con un respiro lungo, la postura
    const breath = sb < n.beats && n.beats - sb >= 1;
    if (!(res.phraseDone && maestroCheck('phrase')) && breath) maestroCheck('breath');
    if (res.phraseDone && r.only === null) say(`Frase ${r.phraseIndex} suonata. Ora la frase ${r.phraseIndex + 1}.`);
    else if (S.intro2 || /^(Qui va|Sembra|Appoggia|Giro mirato|Si riparte|Frase|Comincia|Scorrimento|Tempo|Bloc|«|Tastiera|Resti)/.test($('status').textContent)) say('');
    if (S.caps && res.char !== res.char.toLowerCase()) say('Maiuscola giusta, ma con Bloc Maiusc: per abitudine usa Maiusc con il mignolo dell\'altra mano.');
    denseNotice(curJ(), { keep: res.phraseDone && r.only === null });
    S.intro2 = false;
    followAfter(j, pressedAt, n.beats, playBpm);
  }
  /**
   * Preavviso del passaggio fitto: quando la prossima nota è la prima di un passaggio più fitto, una riga di stato
   * (una volta per passaggio, anche in ascolto); finito il passaggio la riga si toglie se è ancora quella.
   */
  const DENSE_TEXT = () => (following() ? 'Ora le note sono più vicine: vai al tuo passo, lo scorrimento ti segue.' : 'Ora le note sono più vicine: vai al tuo passo, se serve lo scorrimento ti aspetta.');
  /**
   * `entry`: si parte da qui (inizio del giro, salto della striscia, inizio dell'ascolto): avvisa anche se j è a metà
   * di un passaggio. `keep`: la riga di stato attuale resta e l'avviso si aggiunge.
   */
  function denseNotice(j, { keep = false, entry = false } = {}) {
    if (!S.denseRanges) return;
    if (S.denseEnd !== undefined && j > S.denseEnd) {
      if ($('status').textContent.includes('Ora le note sono più vicine')) say('');
      S.denseEnd = undefined;
    }
    const at = D.denseAt(S.denseRanges, j);
    if (!at || (at.start !== j && !entry) || S.denseSaid.has(at.start)) return;
    S.denseSaid.add(at.start);
    S.denseEnd = at.end;
    const before = keep ? $('status').textContent.trim() : '';
    say(before ? `${before} ${DENSE_TEXT()}` : DENSE_TEXT());
  }

  // ---------- Modalità pianista: tenuta delle note lunghe ----------
  // Tasti fisici giù (codice del tasto, senza i modificatori) e ultimo tasto premuto davvero: servono a ignorare le
  // ripetizioni automatiche del sistema e a sapere quale tasto tiene la nota lunga.
  const KEYS = { down: new Set(), last: null, fresh: false };
  const MOD_KEYS = /^(Shift|Control|Alt|Meta|CapsLock|AltGraph|Dead|Process|Unidentified)$/;
  function keyDown(e) {
    if (MOD_KEYS.test(e.key) || !e.code) return;
    KEYS.down.add(e.code); KEYS.last = e.code; KEYS.fresh = true;
  }
  function startHold(code, ev, j, beats, cap = D.holdCap(beats, S.bpm)) {
    const need = (beats * 60000) / S.bpm;
    const h = { code, ev, j, t0: performance.now(), beats, bpm: S.bpm, need, timer: 0, raf: 0, onEnd: null };
    h.cap = cap;
    h.timer = setTimeout(() => endHold('cap'), cap * 1000);
    S.hold = h;
    if (hands && hands.hold) hands.hold(true);           // mani 3D: il dito resta giù col tasto
    const col = S.cols[j];
    if (col) col.classList.add('holding');
    const fill = col && col.querySelector('.dur-fill');
    const paint = () => {
      if (S.hold !== h) return;
      const k = Math.min(1, (performance.now() - h.t0) / need);
      if (fill) fill.style.transform = `scaleX(${k.toFixed(3)})`;
      if (col) col.classList.toggle('held-ok', k >= 0.75);
      h.raf = requestAnimationFrame(paint);
    };
    paint();
  }
  /** Fine della tenuta: tasto rilasciato, nota successiva, tetto, pausa o nuovo giro. */
  function endHold(why) {
    const h = S.hold;
    if (!h) return;
    S.hold = null;
    if (hands && hands.hold) hands.hold(false);
    clearTimeout(h.timer);
    cancelAnimationFrame(h.raf);
    const ms = Math.min(performance.now() - h.t0, h.cap * 1000);
    if (piano && why !== 'cap' && why !== 'next') piano.release(h.ev, why === 'pause' ? 0.04 : undefined);
    const col = S.cols[h.j];
    const kept = D.holdKept(ms, h.beats, h.bpm);
    if (why !== 'reset') {
      S.holds.push({ beats: h.beats, ms: Math.round(ms), kept });
      if (col) {
        const fill = col.querySelector('.dur-fill');
        if (fill) fill.style.transform = `scaleX(${Math.min(1, ms / h.need).toFixed(3)})`;
        col.classList.toggle('held-ok', kept);
      }
    }
    if (col) col.classList.remove('holding');
    // nuovo giro o cambio di brano durante l'ultima tenuta: il giro vecchio si abbandona, niente risultati né record
    if (h.onEnd && why !== 'reset') h.onEnd();
  }
  /** Ultima nota tenuta: i risultati arrivano quando la si rilascia (o al tetto). */
  function finishAfterHold() { if (S.hold) S.hold.onEnd = finish; else finish(); }

  function flashKey(id, cls) {
    const el = keyFor(id);
    if (!el) return;
    el.classList.remove('is-hit', 'is-wrong');
    void el.offsetWidth;
    el.classList.add(cls);
    setTimeout(() => el.classList.remove(cls), 300);
  }

  // ---------- Ascolto: pianoforte, striscia e tastiera sullo stesso orologio audio ----------
  const DEAD_LEAD = 0.22;
  /** Tempo dell'ascolto: quello vero del brano (100%, per riconoscerlo) o il tempo di gioco attuale («al mio tempo»). */
  const listenBpm = () => (S.listenAt === 'mio' ? S.bpm : D.clampBpm(S.song.bpm, S.song));
  function setListenAt(m) {
    if (!D.LISTEN_AT.includes(m)) return;
    S.listenAt = m;
    store.setListenAt(m);
    markRadios('.listen-at', (b) => b.dataset.listen === m);
    if (S.preview) startPreview();
    else say(m === 'brano' ? 'Ascolti il brano alla sua velocità vera. Il tempo con cui suoni non cambia.' : 'Ascolti il brano alla velocità a cui stai suonando.');
  }   // il tasto morto si vede poco prima della lettera, che cade sulla nota
  /** Gruppo di scelte (role=radio): segna la scelta attiva, che è anche l'unica fermata Tab del gruppo. */
  function markRadios(sel, isOn) {
    document.querySelectorAll(`${sel} [role="radio"]`).forEach((b) => { const on = isOn(b); b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; });
  }
  /**
   * Scelte da tastiera come i radio veri: frecce per passare alla vicina e sceglierla, Spazio e Invio sul pulsante.
   * Scelta da tastiera: il fuoco resta sulla scelta (non va al campo di scrittura), così Tab porta avanti nel pannello.
   */
  function radioGroup(sel, pick) {
    const all = () => [...document.querySelectorAll(`${sel} [role="radio"]`)];
    const choose = (b, kb) => { pick(b); if (kb) b.focus({ preventScroll: true }); };
    all().forEach((b) => {
      b.addEventListener('click', (e) => choose(b, e.detail === 0));
      b.addEventListener('keydown', (e) => {
        const dir = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
        if (!dir) return;
        e.preventDefault();
        const bs = all(), i = bs.indexOf(b);
        choose(bs[(i + dir + bs.length) % bs.length], true);
      });
    });
  }
  /** Ascolto dal punto da suonare o, con `from` (indice della striscia), dalla nota scelta trascinando. */
  async function startPreview({ from = null } = {}) {
    const r = S.run;
    if (!r || r.done || r.paused) return;
    S.pendingFrom = from;                // durante l'attesa dell'audio il cursore dice già da dove riparte
    stopPreview({ quiet: true });
    followReset();
    endHold('preview');
    await wakeAudio();
    if (S.pendingFrom !== from) return;  // nel frattempo è partito un altro ascolto
    S.pendingFrom = null;
    if (S.run !== r || r.paused) { renderSlider(); return; }
    const at = from !== null && S.tl[from] ? S.tl[from] : { phrase: r.phraseIndex, i: 0 };
    const lb = listenBpm();
    const events = D.scheduleFrom(r.piece, lb, r.only === null ? at.phrase : r.phraseIndex, from !== null ? at.i : 0, r.only === null);
    const base = S.tl.findIndex((n) => n.phrase === events[0].phrase && n.i === events[0].i);
    const plans = events.map((e) => planFor(e.ch));
    const lead0 = plans[0] && plans[0].length > 1 ? DEAD_LEAD : 0;
    const t0 = ctx ? ctx.currentTime + 0.12 + lead0 : 0;
    const p = { events, plans, base, k: 0, dk: 0, timers: [], t0, bpm: lb, startedAt: performance.now() + (0.12 + lead0) * 1000, whole: r.only === null };
    S.preview = p;
    S.denseSaid = new Set();             // ogni ascolto avvisa di nuovo dei passaggi fitti
    S.denseEnd = undefined;
    if (piano && piano.status === 'ready') piano.scheduleEvents(events, t0);
    // mani 3D: tutte le note in anticipo, così il dito arriva sul tasto quando la nota suona
    if (hands.previewStart) hands.previewStart({ events, plans, clock: () => previewClock(p), deadLead: DEAD_LEAD });
    const end = events.at(-1);
    const endMs = (ctx ? (t0 - ctx.currentTime) * 1000 : (0.12 + lead0) * 1000) + (end.t + end.dur + (end.rest || 0)) * 1000 + 150;
    p.timers.push(setTimeout(() => { if (S.preview === p) { stopPreview({ silence: false }); say('Tocca a te. Riparti da dove eri.'); } }, endMs));
    r.hold(true);
    document.body.dataset.preview = 'on';
    $('btn-listen').querySelector('span').textContent = "Ferma l'ascolto";
    $('btn-listen').setAttribute('aria-pressed', 'true');
    renderGuide();
    renderSlider();
    const what = from !== null ? `da ${where(from)}` : !p.whole ? `la frase ${r.phraseIndex + 1}` : r.phraseIndex === 0 ? 'il brano intero' : `il brano dalla frase ${r.phraseIndex + 1}`;
    say(`Ascolta ${what} ${S.listenAt === 'brano' ? 'alla velocità del brano' : `alla tua velocità, ${effPct()}% del brano`}. Guarda i tasti che si accendono; trascina la striscia per ripartire da un altro punto.`);
    if (piano && piano.status !== 'ready') say('Pianoforte non disponibile: guarda i tasti, senza suono.');
    denseNotice(base, { keep: true, entry: true });   // ascolto che parte dentro un passaggio fitto
    kick();
  }
  const previewClock = (p) => (ctx ? ctx.currentTime - p.t0 : (performance.now() - p.startedAt) / 1000);
  /** Gesti dovuti a questo istante dell'orologio audio: tasto morto in anticipo, poi la lettera sulla nota. */
  function previewTick() {
    const p = S.preview;
    const t = previewClock(p);
    while (p.dk < p.events.length) {
      const e = p.events[p.dk], plan = p.plans[p.dk];
      if (!plan || plan.length < 2) { p.dk++; continue; }
      const prevDur = p.dk ? p.events[p.dk - 1].dur : DEAD_LEAD * 2;
      const lead = Math.min(DEAD_LEAD, prevDur * 0.45);
      if (t < e.t - lead - 0.004) break;
      if (p.dk >= p.k) hands.demo(e.ch, plan[0], { holdMs: Math.min(200, lead * 800), text: guideText(e.ch, plan, 0) });
      p.dk++;
    }
    while (p.k < p.events.length && p.events[p.k].t <= t + 0.004) {
      const e = p.events[p.k], plan = p.plans[p.k];
      const j = p.base + p.k;
      if (plan) hands.demo(e.ch, plan.at(-1), { holdMs: Math.min(380, e.dur * 1000 * 0.55), text: guideText(e.ch, plan, plan.length - 1) });
      placeCue(j, e.ch, 'demo');
      denseNotice(j + 1);
      const c = S.cols[j];
      if (c) { c.classList.remove('sing'); void c.offsetWidth; c.classList.add('sing'); }
      p.k++;
      renderSlider();
    }
  }
  function previewPos() {
    const p = S.preview;
    const t = previewClock(p);
    const c = p.k - 1;
    if (c < 0) return S.tl[p.base] ? S.tl[p.base].beat : 0;
    const e = p.events[c], n = S.tl[p.base + c];
    if (!n) return 0;
    if (reducedMotion()) return n.beat;          // movimento ridotto: si salta di nota in nota, niente scorrimento
    // la striscia percorre tutta la distanza fino alla nota dopo, respiro compreso (e.rest), non solo il suono
    return n.beat + Math.max(0, Math.min(1, (t - e.t) / (e.dur + (e.rest || 0)))) * n.beats;
  }

  function stopPreview({ silence = true, quiet = false } = {}) {
    const p = S.preview;
    if (!p) return;
    S.preview = null;
    S.denseSaid = new Set();             // tornando a suonare il preavviso vale di nuovo
    S.denseEnd = undefined;
    p.timers.forEach(clearTimeout);
    if (S.run && S.run.held) S.run.hold(false);
    if (silence && piano) piano.silence(0.06);
    hands.clearDemo();
    for (const c of S.cols) c.classList.remove('sing');
    delete document.body.dataset.preview;
    $('btn-listen').querySelector('span').textContent = S.run && S.run.only !== null ? 'Ascolta la frase' : 'Ascolta il brano';
    $('btn-listen').setAttribute('aria-pressed', 'false');
    // la striscia torna alla nota da suonare (non quando l'ascolto riparte da un altro punto)
    if (!quiet && !reducedMotion()) F.offset = F.pos - targetPos(performance.now());
    renderNextPhrase();
    renderGuide();
    renderSlider();
    kick();
    frame();
  }

  // ---------- Pausa ----------
  function pause(reason) {
    const r = S.run;
    if (!r || r.done || r.paused) return;
    stopPreview();
    followReset();
    endHold('pause');
    if (piano) piano.silence(0.04);
    r.pause();
    if (hands.setPaused) hands.setPaused(true);
    hands.clearFx();
    document.body.dataset.state = 'paused';
    show('veil', true);
    $('btn-pause').querySelector('span').textContent = 'Riprendi';
    $('btn-pause').setAttribute('aria-pressed', 'true');
    say(reason === 'hidden' ? 'Pausa automatica: hai cambiato finestra.' : 'In pausa.');
    $('btn-resume').focus();
  }
  function resume() {
    const r = S.run;
    if (!r || !r.paused) return;
    r.resume();
    wakeAudio();
    show('veil', false);
    document.body.dataset.state = 'playing';
    $('btn-pause').querySelector('span').textContent = 'Pausa';
    $('btn-pause').setAttribute('aria-pressed', 'false');
    say('Si riparte da dove eri.');
    if (hands.setPaused) hands.setPaused(false);
    renderGuide();
    focusCatcher();
  }

  // ---------- Fine ----------
  /** Barra del riepilogo: etichetta, barra con le tacche e, sotto, la scala e una nota (mai sovrapposte). */
  function bar(label, value, marks, okAt, note) {
    const d = document.createElement('div');
    d.className = 'path-row' + (okAt !== null && value >= okAt ? ' ok' : '');
    d.innerHTML = '<p class="path-label"></p><div class="path-bar"><i class="path-fill"></i></div><div class="path-scale" aria-hidden="true"></div><p class="path-note"></p>';
    d.querySelector('.path-label').textContent = label;
    d.querySelector('.path-note').textContent = note;
    d.querySelector('.path-fill').style.width = `${Math.max(0, Math.min(100, value))}%`;
    const b = d.querySelector('.path-bar'), sc = d.querySelector('.path-scale');
    for (const m of marks) {
      const t = document.createElement('span'); t.className = 'mark'; t.style.left = `${m.at}%`; b.appendChild(t);
      const l = document.createElement('span'); l.className = 'mark-label' + (m.at >= 90 && m.label.length > 4 ? ' end' : ''); l.style.left = `${m.at}%`; l.textContent = m.label; sc.appendChild(l);
    }
    return d;
  }
  /** Testo del pulsante grande: il passo successivo, sempre uno. */
  function adviceLabel(a, s) {
    if (a.kind === 'review') return `Giro mirato sulla «${a.letter}»`;
    if (a.kind === 'faster') return `Rifallo al ${a.pct}%`;
    if (a.kind === 'goal') return `Rifallo: obiettivo ${a.goal}%`;
    if (a.kind === 'next') { const g = D.songById(a.song); return g ? (a.stage ? `Prossima tappa: «${g.title}»` : `Prova «${g.title}»`) : 'Rifallo'; }
    if (a.kind === 'whole') return 'Suona il brano intero';
    if (a.kind === 'stage') return `Suona la tappa «${S.song.title}»`;
    return s.only === null ? 'Rifallo' : `Rifai la frase ${s.only + 1}`;
  }
  function finish() {
    if (S.hold) { S.hold.onEnd = null; endHold('finish'); }
    followReset();
    const s = S.run.summary({ bpm: S.bpm });
    const prev = D.previousOfScope(S.history, s);
    S.history.push(s);
    if (fsActive()) exitFs();
    show('play', false);
    if (document.body.dataset.view === 'catalog') S.viewBefore = 'results';   // si vede chiudendo il catalogo
    else show('results', true);
    document.body.dataset.state = 'done';
    hands.suggest(null);
    placeCue(null);
    const partial = !!(s.jumps && s.jumps.skipped);   // note saltate trascinando: non è un brano completato
    const what = (partial ? (s.only === null ? `Giro parziale di «${S.song.title}»` : `Giro parziale della frase ${s.only + 1}`)
      : s.only === null ? `«${S.song.title}» completato` : `Frase ${s.only + 1} completata`) + (s.mode === 'testo' ? ' (testo della canzone)' : '');
    $('res-title').textContent = s.target && !partial ? `Giro mirato sulla «${s.target}» completato${s.only === null ? '' : ` (frase ${s.only + 1})`}` : what;
    const r = s.rhythm;
    // 1. una frase che dice com'è andata, 2. il passo successivo con un pulsante grande, 3. i numeri sotto
    $('res-verdict').textContent = D.verdict(s, { song: S.song, bpm: S.bpm });
    const a = D.advice(s, { bpm: S.bpm, song: S.song, layout: S.layout });
    S.advice = a;
    const spaceOnly = s.errors > 0 && Object.keys(s.keyErrors).every((c) => c === ' ') && !/Spazio/.test(a.text) ? ' Le stonature sono solo sullo Spazio: usa il pollice destro, senza fretta.' : '';
    $('res-next').textContent = a.text + spaceOnly;
    const adv = $('btn-advice');
    adv.textContent = adviceLabel(a, s);
    $('btn-again').textContent = s.only === null ? 'Suona di nuovo lo stesso testo' : `Rifai la frase ${s.only + 1}`;
    show('btn-again', a.kind !== 'again');
    show('btn-whole', s.only !== null && a.kind !== 'whole');
    $('res-jump').textContent = D.jumpText(s.jumps);
    const items = [
      ['Intonazione', D.fmtPct(s.accuracy)],
      ['Stonature', String(s.errors)],
      ['Tempo suonato', D.fmtTime(s.activeMs)],
      ['Ritmo', (!r ? 'troppe poche note di seguito per misurarlo' : !D.rhythmMeasurable(r) ? 'troppo veloce per misurarlo' : `circa il ${Math.round((r.bpm / S.song.bpm) * 100)}% del brano, regolare al ${r.steady}%`)
        + (s.waits ? ` (${s.waits === 1 ? '1 attesa lunga esclusa' : `${s.waits} attese lunghe escluse`})` : '')],
      ['Lettera più difficile', s.worst ? `«${s.worst.ch}» (${s.worst.n})` : 'nessuna'],
    ];
    const fw = s.follow;
    if (fw) items.splice(3, 0, ['Tempo (ti segue)', fw.measured ? `dal ${fw.startPct}% al ${fw.reachedPct}% del brano` : `${fw.startPct}% del brano, non misurato`]);
    else items.splice(3, 0, ['Tempo (fisso)', `${effPct()}% del brano`]);
    const dl = $('res-metrics');
    dl.innerHTML = '';
    for (const [k, v] of items) {
      const d = document.createElement('div');
      d.innerHTML = '<dt></dt><dd></dd>';
      d.firstChild.textContent = k; d.lastChild.textContent = v;
      dl.appendChild(d);
    }
    // prima la precisione, poi la velocità: due barre esplicite (tacche: 95%; tempo consigliato e traguardo)
    const path = $('res-path');
    path.innerHTML = '';
    const measured = D.rhythmMeasurable(r);
    const eff = effPct();
    // «Segue te»: il tempo raggiunto è quello a cui il tempo ti ha portato; a tempo fisso il ritmo misurato
    const fMeasured = !!(fw && fw.measured);
    const reached = fw ? (fMeasured ? fw.reachedPct : fw.startPct) : measured ? Math.round((r.bpm / S.song.bpm) * 100) : eff;
    const limit = limitNote();
    const rec = D.recommendedPct(S.song);
    // due etichette vicine si sovrapporrebbero: oltre il 70% il consigliato resta una tacca, il testo va in fondo
    const marks = rec >= 100 ? [{ at: 100, label: 'brano originale 100%' }]
      : rec >= 70 ? [{ at: rec, label: '' }, { at: 100, label: `consigliato ${rec}% · brano originale 100%` }]
        : [{ at: rec, label: `consigliato ${rec}%` }, { at: 100, label: 'brano originale 100%' }];
    const miss = D.missingFor95(s);
    if (partial) {
      // giro parziale: niente invito ad accelerare né barra del tempo, che valgono solo su un giro intero
      path.append(bar(`Precisione sulle note suonate: ${D.fmtPct(s.accuracy)}`, s.accuracy, [{ at: 95, label: '95%' }], 95,
        'Per misurare precisione e tempo del brano suonalo dall\'inizio alla fine senza spostare la striscia.'));
    } else path.append(
      bar(`1. Precisione: ${D.fmtPct(s.accuracy)}`, s.accuracy, [{ at: 95, label: '95%' }], 95,
        s.accuracy >= 95 ? 'Ci sei: dal 95% in su si può accelerare.' : `Serve almeno il 95% prima di accelerare${miss ? `: con ${miss === 1 ? '1 stonatura' : `${miss} stonature`} in meno ci saresti` : ''}.`),
      fw ? bar(fMeasured ? `2. Tempo raggiunto: ${reached}% del brano` : `2. Tempo: ${reached}% del brano`, reached, marks, 100,
        fMeasured ? `Il tempo ti ha seguito: sei partito dal ${fw.startPct}% e sei arrivato al ${fw.reachedPct}% del brano (${fmtWpm(D.wpmAt(S.song, fw.reachedBpm, { lyrics: s.mode === 'testo' }))}).${s.accuracy < 95 ? ' Il record del tempo vale dal 95% di precisione.' : ''}`
          : 'Il tempo ti segue, ma le note di seguito erano troppo poche per sapere a che tempo sei arrivato.')
        : bar(measured ? `2. Tempo raggiunto: ${reached}% del brano` : `2. Tempo scelto: ${reached}% del brano`, reached, marks, 100,
        (measured ? `Tempo fisso al ${eff}%: hai suonato a circa il ${reached}% del brano.` : `Tempo fisso al ${eff}% del brano; il ritmo non si è potuto misurare.`) + (limit ? ` ${limit}` : '')),
    );
    $('res-compare').textContent = prev ? D.compareText(prev, s) : '';
    renderRecord(store.record(s, today(), { pct: following() ? null : S.pct }));
    renderPianist(s);
    renderMaestroEnd(s);
    renderBell(s);
    renderFact();
    renderProgressCards();
    const sel = $('review-letter');
    sel.innerHTML = '';
    const letters = D.reviewLetters(S.song, s.texts);
    for (const ch of letters) { const o = document.createElement('option'); o.value = ch; o.textContent = ch; sel.appendChild(o); }
    const L = D.reviewLetterOf(s.keyErrors);
    // il pulsante grande propone già la lettera più sbagliata: qui si parte da un'altra
    const other = a.kind === 'review' ? letters.find((c) => c !== a.letter) : null;
    sel.value = other || (L && letters.includes(L.ch) ? L.ch : letters[0]);
    S.pendingTarget = sel.value;
    updateTargetLabel();
    show('review-box', letters.length > 0);
    renderPhrases();
    say(s.target ? 'Giro mirato completato.' : s.only === null ? 'Brano completato.' : `Frase ${s.only + 1} completata.`);
    $('res-title').focus();
  }
  function renderRecord(rec) {
    const box = $('res-record');
    box.textContent = '';
    const unsaved = store.enabled && !store.saved ? ' Non è stato possibile salvarlo in questo browser: resta finché non chiudi la pagina.' : '';
    if (!rec) { box.textContent = unsaved.trim(); return; }
    const e = rec.entry;
    if (rec.jumped) { box.textContent = unsaved.trim(); return; }   // il perché lo dice già la riga dei salti
    const parts = [];
    if (rec.records.accuracy) parts.push(`intonazione ${D.fmtPct(e.bestAccuracy)} (prima ${D.fmtPct(rec.prev.bestAccuracy)})`);
    if (rec.records.tempo) parts.push(`tempo ${e.bestTempo} al minuto (prima ${rec.prev.bestTempo})`);
    if (parts.length) {
      const b = document.createElement('strong');
      b.textContent = 'Nuovo record: ';
      box.append(b, document.createTextNode(parts.join(', ') + `. Giri completi di questo brano: ${e.runs}.${unsaved}`));
    } else if (rec.first) {
      box.textContent = `Primo giro completo di «${S.song.title}».${unsaved}`;
    } else {
      const best = [`intonazione ${D.fmtPct(e.bestAccuracy)}`];
      if (e.bestTempo !== null) best.push(`tempo ${e.bestTempo} al minuto`);
      box.textContent = `Migliori finora: ${best.join(', ')}. Giri completi di questo brano: ${e.runs}.${unsaved}`;
    }
  }
  /** Modalità pianista: traguardo a parte (note lunghe tenute, migliore, brano completato da pianista). */
  function renderPianist(s) {
    const box = $('res-pianist');
    box.textContent = '';
    if (!S.pianist) return;
    const head = document.createElement('strong');
    head.textContent = 'Pianista: ';
    if (S.pianistMixed) {
      box.append(head, document.createTextNode('modalità cambiata a giro iniziato, questo giro non conta per il traguardo. Conta un giro intero con la modalità accesa dall\'inizio.'));
      box.classList.remove('reached');
      return;
    }
    const tally = D.pianistTally(S.run.piece, S.holds, { first: S.run.first, last: S.run.last });
    if (!tally) return;
    const { kept, total } = tally;
    const rec = store.recordPianist(s, { kept, total }, today());
    const pct = D.pianistPct(kept, total);
    let t = `note lunghe tenute ${kept} su ${total} (${pct}%)`;
    if (rec) {
      t += `, migliore ${rec.entry.best}%.`;
      if (rec.reached) t += ` Traguardo raggiunto: «${S.song.title}» completato da pianista.`;
      else if (rec.entry.done) t += ' Brano già completato da pianista.';
      else t += ` Traguardo: ${D.PIANIST_GOAL}% delle note lunghe tenute.`;
    } else t += '. Conta per il traguardo solo un giro intero, senza spostare la striscia.';
    box.append(head, document.createTextNode(t));
    box.classList.toggle('reached', !!(rec && rec.reached));
  }
  /** Fine giro: il consiglio del maestro anche nel riepilogo; resta poi sul leggio per il giro dopo. */
  function renderMaestroEnd(s) {
    const p = $('res-maestro');
    p.classList.add('hidden');
    if (!S.maestro) return;
    const t = MA.advise({ moment: 'end', run: s, history: S.history.slice(0, -1), song: S.song, layout: S.layout, last: S.lastTip });
    // scadenza: un consiglio rimasto dal giro prima ha avuto un giro intero; senza un consiglio nuovo sparisce
    if (!t) { if (S.tip && S.tipRun !== S.run) hideTip(); return; }
    showTip(t);
    p.textContent = '';
    const b = document.createElement('strong');
    b.textContent = `Il maestro: ${t.title}. `;
    p.append(b, document.createTextNode(t.text));
    p.classList.remove('hidden');
  }
  function updateTargetLabel() { $('btn-target').textContent = `Giro mirato sulla «${S.pendingTarget}»`; }
  function show(id, on) { $(id).classList.toggle('hidden', !on); }

  // ---------- Input ----------
  const catcher = $('catcher');
  let composing = false, deadAt = 0;
  function focusCatcher() { if (!coarse && !S.intro.open && document.body.dataset.view !== 'catalog') catcher.focus({ preventScroll: true }); }
  catcher.addEventListener('paste', (e) => { e.preventDefault(); say('Il testo incollato non vale: suona un tasto alla volta.'); });
  catcher.addEventListener('drop', (e) => e.preventDefault());
  // tasti morti: il sistema compone il carattere (composizione); conta solo il carattere finito, una nota sola
  // Il carattere finito è e.data di compositionend (il campo può avere ancora il segno provvisorio); e.data vuoto =
  // composizione annullata, nessuna nota. Alcuni browser mandano poi un input normale con lo stesso testo: finché
  // non arriva un nuovo tasto (keydown) o una nuova composizione, quel doppione si ignora.
  let afterComp = null;
  catcher.addEventListener('compositionstart', () => { composing = true; afterComp = null; });
  catcher.addEventListener('compositionend', (e) => {
    composing = false;
    const v = typeof e.data === 'string' ? e.data : '';
    catcher.value = '';
    afterComp = v || null;
    if (!v) { S.dead = false; renderGuide(); return; }
    KEYS.fresh = false;                  // il tasto ha già dato il suo carattere: un input dopo senza keydown è un doppione
    feed(v, true);
  });
  catcher.addEventListener('input', (e) => {
    if (composing || e.isComposing) return;
    const v = catcher.value;
    catcher.value = '';
    if (afterComp !== null && (e.data === afterComp || v === afterComp)) { afterComp = null; return; }
    afterComp = null;
    // carattere ripetuto dal sistema mentre il tasto resta giù (senza un nuovo keydown): mai una nota in più
    if (!KEYS.fresh && KEYS.down.size) return;
    KEYS.fresh = false;
    feed(v, performance.now() - deadAt < 1500);
  });
  catcher.addEventListener('keydown', (e) => {
    if (e.repeat) { e.preventDefault(); return; }       // ripetizione automatica: niente carattere, niente nota
    afterComp = null;
    if (e.key === 'Dead') { deadAt = performance.now(); S.dead = true; renderGuide(); }
  });
  catcher.addEventListener('blur', () => {
    const r = S.run;
    if (r && !r.done && !r.paused && !coarse) setTimeout(() => {
      // sul foglio (cursore della striscia) si scrive lo stesso: niente avviso
      if (document.activeElement !== catcher && S.run && !S.run.done && !S.run.paused && !S.intro.open && !document.activeElement.closest('button, select, input, #score')) say('Clicca sul foglio per scrivere con la tastiera.');
    }, 60);
  });
  $('stand').addEventListener('click', (e) => {
    if (e.target.closest('button') || (DRAG.justDragged && performance.now() - DRAG.justDragged < 300)) return;
    wakeAudio(); catcher.focus({ preventScroll: true });
  });
  function checkCaps(e) {
    if (!e.getModifierState) return;
    const on = !!e.getModifierState('CapsLock');
    if (on === S.caps) return;
    S.caps = on;
    if (modEls.caps) modEls.caps.classList.toggle('is-warn', on);
    if (on) say('Bloc Maiusc è attivo: spegnilo. Le maiuscole si fanno tenendo Maiusc con il mignolo dell\'altra mano.');
  }
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'CapsLock') checkCaps(e);
    else setTimeout(() => checkCaps(e), 0);
    if (S.intro.open) { introKey(e); return; }
    if (!e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) detectLayout(e);
    if (e.repeat && e.key.length === 1) { if (document.activeElement === catcher || !(document.activeElement && document.activeElement.closest('input, select'))) e.preventDefault(); return; }
    if (!e.repeat) keyDown(e);
    wakeAudio();
    if (e.key === 'Escape' && dragCancel()) { e.preventDefault(); return; }   // Esc durante il trascinamento: annullato
    if (e.key === 'Escape' && tipFor) { e.preventDefault(); tipHide(); return; }   // Esc chiude solo la spiegazione aperta
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && document.activeElement !== catcher && document.body.dataset.view !== 'catalog'
      && !(document.activeElement && document.activeElement.closest('button, a, input, select'))) {
      e.preventDefault();
      handleChar(e.key);
      return;
    }
    if (e.key !== 'Escape') return;
    if (document.body.dataset.view === 'catalog') { e.preventDefault(); openSongs(false); return; }
    if (closeAsk()) { e.preventDefault(); $('kb-ask-no').click(); return; }
    if (!$('hands-panel').classList.contains('hidden')) { e.preventDefault(); openHandsPanel(false); return; }
    // schermo intero: Esc esce e basta (il giro non va in pausa). Se il browser ha già usato Esc per uscire e la
    // passa anche alla pagina, quell'Esc non mette in pausa.
    if (fsActive()) { e.preventDefault(); exitFs(); return; }
    if (performance.now() - FS.exitedAt < 400) { e.preventDefault(); return; }
    const r = S.run;
    if (!r || r.done) return;
    e.preventDefault();
    if (r.paused) resume(); else pause();
  }, true);
  document.addEventListener('keyup', (e) => {
    KEYS.down.delete(e.code);
    if (S.hold && S.hold.code === e.code) endHold('keyup');
  }, true);
  window.addEventListener('blur', () => { KEYS.down.clear(); if (S.hold) endHold('keyup'); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause('hidden'); else kick(); });

  // ---------- Pulsanti ----------
  document.addEventListener('click', (e) => {
    const b = e.target.closest('.controls button, .settings button, .scope button, #btn-mute, .kb-layout button');
    if (!b || e.detail === 0) return;
    const r = S.run;
    if (!r || r.done || r.paused || document.activeElement === $('pct')) return;
    if (coarse) { if (document.activeElement && document.activeElement.closest('button')) document.activeElement.blur(); }
    else catcher.focus({ preventScroll: true });
  });
  $('btn-listen').addEventListener('click', () => { if (S.preview) { stopPreview(); say('Ascolto fermato.'); } else startPreview(); });

  // ---------- Tempo: percentuale della velocità del brano (100% = brano originale), dal consigliato in su ----------
  const wpmNow = () => Math.round(D.wpmAt(S.song, S.bpm, { lyrics: !!(S.run && S.run.lyrics) }));
  const fmtWpm = (w) => `${Math.round(w)} parole al minuto`;
  /** Battiti e parole al minuto: dettaglio per chi li conosce, mai nella barra principale. */
  const detailOf = (bpm) => `${fmtWpm(D.wpmAt(S.song, bpm, { lyrics: !!(S.run && S.run.lyrics) }))} · ${bpm} battiti al minuto`;
  /** Campo e cursore del tempo fisso hanno gli stessi limiti (minimo del brano, 200 battiti) e passo 1%. */
  function markPresets() {
    const rec = D.recommendedPct(S.song);
    const eff = effPct();
    const pr = $('preset-rec'), pg = $('preset-goal');
    const lyr = { lyrics: !!(S.run && S.run.lyrics) };        // stesse parole al minuto del dettaglio
    pr.textContent = `Consigliato ${rec}%`;
    pr.title = `Velocità consigliata per iniziare: ${rec}% del brano (${fmtWpm(D.wpmAt(S.song, D.bpmForPct(S.song, rec), lyr))})`;
    pr.setAttribute('aria-pressed', String(Math.abs(S.pct - rec) < 0.05));
    pr.classList.toggle('hidden', rec >= 100);
    pg.textContent = 'Brano originale 100%';
    pg.title = `La velocità vera del brano (${fmtWpm(D.wpmAt(S.song, S.song.bpm, lyr))}, ${S.song.bpm} battiti al minuto)`;
    pg.setAttribute('aria-pressed', String(Math.abs(S.pct - 100) < 0.05));
    // cursore: i due segni stanno sotto il punto del cursore che indicano
    const rg = $('pct-range'), { lo, hi } = D.pctRange(S.song);
    rg.min = String(lo); rg.max = String(hi);
    rg.value = String(Math.min(hi, Math.max(lo, eff)));
    rg.setAttribute('aria-valuetext', `${eff}% del brano`);
    const at = (p) => `${(((Math.min(hi, Math.max(lo, p)) - lo) / (hi - lo)) * 100).toFixed(1)}%`;
    pr.style.setProperty('--at', at(rec));
    pg.style.setProperty('--at', at(100));
    $('pct').value = String(eff);
    $('pct').min = String(lo);
    $('pct').max = String(hi);
    const asked = limited() ? ` (chiesto ${Math.round(S.pct)}%)` : '';
    // con «Ti segue» il dettaglio lo scrive renderLive, a ogni cambio del tempo seguito
    if (!following()) $('tempo-read').textContent = asked ? `Chiesto ${Math.round(S.pct)}%, si suona al ${eff}%: ${detailOf(S.bpm)}.` : `${detailOf(S.bpm)}.`;
    $('tempo-read').title = limitDetail();
    $('tl-fix-note').textContent = asked;
    $('tl-fix-note').title = limitNote();
    $('tempo-label').textContent = following() ? 'Il tempo ti segue:' : 'Tempo fisso:';
    $('pct-down').disabled = S.bpm <= D.minBpm(S.song);
    $('pct-up').disabled = S.bpm >= D.BPM_MAX;
    document.body.dataset.tmode = S.tempoMode;
    markRadios('.tempo-mode', (b) => b.dataset.tempo === S.tempoMode);
    renderLive();
  }
  /**
   * Barra principale con il tempo che ti segue: «ora 55% del brano», con «accelera» o «rallenta» quando cambia e
   * «note fitte» quando lo scorrimento rallenta per un passaggio fitto.
   */
  function renderLive() {
    if (!following()) return;
    // sui passaggi fitti lo scorrimento va più piano del tempo seguito: l'indicatore mostra quello dello scorrimento
    const dense = !!(S.scrollDense && S.scrollBpm);
    const p = Math.round(D.pctOf(S.song, dense ? S.scrollBpm : S.bpm)), mine = Math.round(D.pctOf(S.song, S.bpm));
    const trend = S.liveTrend > 0 ? 'up' : S.liveTrend < 0 ? 'down' : 'flat';
    $('tl-pct').textContent = `${p}%`;
    $('tl-note').textContent = dense ? 'note fitte' : trend === 'up' ? 'accelera' : trend === 'down' ? 'rallenta' : '';
    const live = $('tempo-live');
    live.dataset.trend = trend;
    if (dense) live.dataset.dense = 'on'; else delete live.dataset.dense;
    live.title = dense
      ? `Qui le note sono più vicine: lo scorrimento rallenta al ${p}% del brano per non chiederti più note di quelle che stai suonando. Il tuo tempo resta il ${mine}%.`
      : `Il tempo ti segue: adesso sei al ${p}% della velocità del brano. Accelera quando suoni sicuro e preciso; il 100% è il brano originale.`;
    $('tempo-read').textContent = `Ora: ${detailOf(S.bpm)}.`;   // dettaglio del pannello: il tempo seguito
    live.setAttribute('aria-label', dense ? `Note più vicine: scorrimento al ${p}% del brano, il tuo tempo resta il ${mine}%` : `Ora ${p}% del brano`);
  }
  /** Modalità del tempo: «Segue te» (predefinita) o «Tempo fisso». Il giro in corso ricomincia con la nuova. */
  function setTempoMode(m) {
    if (!D.TEMPO_MODES.includes(m) || m === S.tempoMode) { markPresets(); return; }
    S.tempoMode = m;
    store.setTempoMode(m);
    const r = S.run;
    if (r && !r.done) newRun({ texts: r.texts, target: r.target, only: r.only });
    else { S.bpm = m === 'segui' ? D.bpmForPct(S.song, D.recommendedPct(S.song)) : D.bpmForPct(S.song, S.pct); markPresets(); }
    say(tempoLine());
  }
  /** Percentuale effettiva: quella chiesta, salvo quando il minimo del brano o i 200 battiti la cambiano. */
  // senza limiti è quella scelta (i battiti arrotondati non la spostano: 105% di 72 = 76 battiti resta 105%)
  const effPct = () => Math.round(following() || limited() ? D.pctOf(S.song, S.bpm) : S.pct);
  /** Il limite interviene solo se i battiti chiesti (arrotondati) non sono quelli applicati: niente falsi limiti. */
  const wantBpm = () => Math.round((S.song.bpm * S.pct) / 100);
  const limited = () => !following() && wantBpm() !== S.bpm;
  /** Limite in parole semplici e in percentuale: stato, barra, riepilogo. */
  function limitNote() {
    if (!limited()) return '';
    return wantBpm() < S.bpm
      ? `Il ${Math.round(S.pct)}% di «${S.song.title}» è sotto il minimo di questo brano: si suona al ${effPct()}%.`
      : `Il ${Math.round(S.pct)}% di «${S.song.title}» supera il massimo della pagina: si suona al ${effPct()}%.`;
  }
  /** Lo stesso limite in battiti: solo nel dettaglio del pannello, l'unico posto dove compaiono i battiti. */
  function limitDetail() {
    if (!limited()) return '';
    return wantBpm() < S.bpm
      ? `Il ${Math.round(S.pct)}% di «${S.song.title}» sarebbe ${wantBpm()} battiti: si suona a ${S.bpm}, il minimo per questo brano (${String(D.MIN_NOTES_PER_SEC).replace('.', ',')} note al secondo).`
      : `Il ${Math.round(S.pct)}% di «${S.song.title}» sarebbe ${wantBpm()} battiti: si suona a ${S.bpm}, il massimo della pagina.`;
  }
  /** Frase del tempo per lo stato, con le stesse parole della barra e del pannello. */
  function tempoLine() {
    const rec = D.recommendedPct(S.song), eff = effPct();
    if (following()) return `Il tempo ti segue: parte dal ${rec}% del brano e accelera quando sei sicuro. All'inizio conta prendere le lettere giuste.`;
    if (eff === rec && rec < 100) return `Tempo fisso: ${rec}% del brano, la velocità consigliata per iniziare. Il brano originale è il 100%.`;
    if (eff === 100) return 'Tempo fisso: 100%, la velocità del brano originale.';
    if (eff > 100) return `Tempo fisso: ${eff}% del brano, più veloce dell'originale.`;
    return `Tempo fisso: ${eff}% del brano. Il brano originale è il 100%.`;
  }
  /** Cambio di tempo: vale per ascolto, scorrimento e durata delle note suonate. Si ricorda per questo brano. */
  function applyTempo({ bpm = null, pct = null }, { focus = true } = {}) {
    let b, p;
    if (pct !== null) { p = D.clampPct(pct); if (p === null) { markPresets(); return; } b = D.bpmForPct(S.song, p); }
    else { b = D.clampBpm(bpm, S.song); if (b === null) { markPresets(); return; } p = D.pctOf(S.song, b); }
    if (b !== D.bpmForPct(S.song, p)) p = D.pctOf(S.song, b);
    const changed = b !== S.bpm || p !== S.pct;
    S.bpm = b; S.pct = p;
    markPresets();
    if (changed) {
      store.setTempo(S.song.id, p);
      renderProgressCards();
      if (F.anchor) { F.anchor = { ...F.anchor, fromBeat: F.pos, at: performance.now(), bpm: b, measureBpm: b }; kick(); }
      if (S.preview) { if (S.listenAt === 'mio') startPreview(); }
      else if (S.run && !S.run.done) say(`${tempoLine()}${limitNote() ? ' ' + limitNote() : ''}`);
    }
    if (focus) focusCatcher();
  }
  /** Passi del 5% sulla percentuale effettiva, agganciati ai multipli di 5. */
  const stepPct = (dir) => { const e = effPct(); return dir > 0 ? Math.floor(e / 5) * 5 + 5 : Math.ceil(e / 5) * 5 - 5; };
  $('preset-rec').addEventListener('click', () => applyTempo({ pct: D.recommendedPct(S.song) }, { focus: false }));
  $('preset-goal').addEventListener('click', () => applyTempo({ pct: 100 }, { focus: false }));
  $('pct-down').addEventListener('click', () => applyTempo({ pct: Math.max(D.pctRange(S.song).lo, stepPct(-1)) }, { focus: false }));
  $('pct-up').addEventListener('click', () => applyTempo({ pct: stepPct(1) }, { focus: false }));
  /** Valore del campo: si applica solo se diverso da quello mostrato (il campo mostra la percentuale arrotondata). */
  function pctFromField(opts) {
    const v = $('pct').value;
    if (v !== '' && Number(v) === effPct()) { if (opts.focus) focusCatcher(); return; }
    applyTempo({ pct: v }, opts);
  }
  $('pct').addEventListener('change', () => pctFromField({ focus: false }));
  // cursore del pannello: mentre si trascina cambia solo la scritta, al rilascio (o a ogni freccia) il tempo
  $('pct-range').addEventListener('input', () => { $('pct-range').setAttribute('aria-valuetext', `${$('pct-range').value}% del brano`); });
  $('pct-range').addEventListener('change', () => applyTempo({ pct: Number($('pct-range').value) }, { focus: false }));
  // frecce sul cursore: passi del 5% dalla percentuale effettiva, come − e + (il trascinamento resta all'1%)
  $('pct-range').addEventListener('keydown', (e) => {
    const dir = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key];
    if (!dir) return;
    e.preventDefault();
    const { lo, hi } = D.pctRange(S.song);
    applyTempo({ pct: Math.min(hi, Math.max(lo, stepPct(dir))) }, { focus: false });
  });
  $('pct').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); pctFromField({ focus: true }); } });
  $('btn-scroll').addEventListener('click', () => setScroll(!F.on));
  radioGroup('.tempo-mode', (b) => setTempoMode(b.dataset.tempo));
  $('btn-maestro').addEventListener('click', () => setMaestro(!S.maestro));
  radioGroup('.listen-at', (b) => setListenAt(b.dataset.listen));
  $('maestro-close').addEventListener('click', () => { hideTip(); focusCatcher(); });
  $('btn-pianist').addEventListener('click', () => setPianist(!S.pianist));
  $('btn-hands').addEventListener('click', () => openHandsPanel());
  $('hp-close').addEventListener('click', () => openHandsPanel(false));
  document.querySelectorAll('[data-hview]').forEach((b) => b.addEventListener('click', () => {
    const on = b.dataset.hview === '3d';
    store.setHands({ on });
    const choice = ++H3.choice;          // una risposta arrivata dopo una scelta più recente non si dice
    if (on) {
      H3.slowed = false; H3.block = null;
      // si dice com'è andata solo a montaggio finito (o col perché del ripiego)
      mount3d().then(() => { if (choice === H3.choice) say(H3.inst ? 'Mani 3D accese.' : H3_WHY[H3.block] || 'Le mani 3D non sono disponibili qui.'); });
    } else { unmount3d(); say('Tastiera piatta: le mani restano disegnate in piano.'); }
    renderHandsPanel();
  }));
  document.querySelectorAll('[data-hmode]').forEach((b) => b.addEventListener('click', () => {
    store.setHands({ mode: b.dataset.hmode });
    if (H3.inst) H3.inst.setMode(b.dataset.hmode);
    renderHandsPanel();
    say(b.dataset.hmode === 'avanti' ? 'Avanti di una nota: le mani ti mostrano la nota prima che tocchi a te.' : 'Specchio: le mani suonano insieme a te.');
  }));
  $('btn-lyrics').addEventListener('click', () => setLyrics(!S.lyrics));
  document.querySelector('.scope').addEventListener('click', (e) => {
    const b = e.target.closest('[data-scope]');
    if (!b) return;
    wakeAudio();
    const r = S.run;
    newRun({ texts: r.texts, target: r.target, only: b.dataset.scope === 'all' ? null : Number(b.dataset.scope) });
  });
  $('btn-pause').addEventListener('click', () => (S.run && S.run.paused ? resume() : pause()));
  $('btn-resume').addEventListener('click', resume);
  $('btn-restart').addEventListener('click', () => { const r = S.run; newRun({ texts: r.texts, target: r.target, only: r.only }); say('Si ricomincia dalla prima nota.'); });
  $('btn-mute').addEventListener('click', () => {
    const m = !(piano && piano.muted);
    if (piano) piano.setMuted(m);
    $('btn-mute').setAttribute('aria-pressed', String(m));
    $('mute-label').textContent = m ? 'Muto' : 'Suono attivo';
  });
  $('review-letter').addEventListener('change', () => { S.pendingTarget = $('review-letter').value; updateTargetLabel(); });
  $('btn-target').addEventListener('click', () => { wakeAudio(); newRun({ texts: D.targetedTexts(S.pendingTarget, S.song), target: S.pendingTarget, only: S.history.at(-1).only }); });
  $('btn-advice').addEventListener('click', () => {
    wakeAudio();
    const a = S.advice, s = S.history.at(-1);
    if (a.kind === 'faster') { applyTempo({ pct: a.pct }, { focus: false }); newRun({ texts: s.texts, target: s.target, only: s.only }); }
    else if (a.kind === 'next') loadSong(a.song);
    else if (a.kind === 'whole') newRun({ texts: s.texts, target: s.target });
    else if (a.kind === 'stage') newRun();
    else if (a.kind === 'review') newRun({ texts: D.targetedTexts(a.letter, S.song), target: a.letter, only: s.only });
    else newRun({ texts: s.texts, target: s.target, only: s.only });
  });
  $('btn-again').addEventListener('click', () => { wakeAudio(); const s = S.history.at(-1); newRun({ texts: s.texts, target: s.target, only: s.only }); });
  $('btn-whole').addEventListener('click', () => { wakeAudio(); const s = S.history.at(-1); newRun({ texts: s.texts, target: s.target }); });

  // ---------- Tastiera scelta ----------
  /** Cambia tastiera. Se il brano aperto non si suona sulla nuova, prima si chiede (niente brano sostituito in silenzio). */
  function setLayout(id, { confirmed = false } = {}) {
    if (!KB.LAYOUTS[id] || id === S.layout) return;
    // dal catalogo si torna prima al brano: domanda e leggio non restano mai nascosti dietro il catalogo
    if (document.body.dataset.view === 'catalog') openSongs(false);
    if (!confirmed && !D.availability(S.song, id).ok) { askLayout(id); return; }
    closeAsk();
    $('kb-detect').classList.add('hidden');
    S.layout = id;
    store.setLayout(id);
    stopPreview();
    buildKeyboard();
    buildIntroKeyboard();
    markSongs();
    const r = S.run;
    if (!D.availability(S.song, id).ok) {
      const g = replacementFor(id);
      const why = D.availabilityText(S.song, id);
      loadSong(g.id, { quiet: true });
      say(`${why} Si passa a «${g.title}».`);
      return;
    }
    if (r && !r.done) newRun({ texts: r.texts, target: r.target, only: r.only });
    else renderGuide();
    renderModes();
    say(`Tastiera ${D.LAYOUT_NAMES[id]}: colori e tasti seguono questa disposizione.${id === 'us' ? ' Le lettere accentate si fanno con il tasto morto ` (o \') e poi la lettera.' : ''}`);
  }
  /** Brano da proporre quando quello aperto non si suona sulla tastiera scelta: il primo del percorso disponibile. */
  function replacementFor(id) {
    const order = D.GROUPS.flatMap((gr) => D.catalogGroup(gr.id));
    return order.find((g) => D.availability(g, id).ok) || D.catalog()[0];
  }
  let askFocus = null;
  function askLayout(id) {
    $('kb-detect').classList.add('hidden');
    const g = replacementFor(id);
    const box = $('kb-ask');
    box.dataset.layout = id;
    $('kb-ask-title').textContent = `«${S.song.title}» non si suona con la tastiera ${D.LAYOUT_NAMES[id]}`;
    $('kb-ask-text').textContent = `${D.availabilityText(S.song, id)} Vuoi cambiare tastiera e passare a «${g.title}»?`;
    $('kb-ask-yes').textContent = `Cambia tastiera e suona «${g.title}»`;
    $('kb-ask-no').textContent = `Resta sulla ${D.LAYOUT_NAMES[S.layout]}`;
    askFocus = document.activeElement;
    if (S.run && S.run.begun && !S.run.done && !S.run.paused) pause();
    show('kb-ask', true);
    $('kb-ask-no').focus();
    say(`Prima di cambiare tastiera: «${S.song.title}» con la tastiera ${D.LAYOUT_NAMES[id]} non si suona.`);
  }
  function closeAsk() {
    if ($('kb-ask').classList.contains('hidden')) return false;
    show('kb-ask', false);
    return true;
  }
  $('kb-ask-yes').addEventListener('click', () => setLayout($('kb-ask').dataset.layout, { confirmed: true }));
  $('kb-ask-no').addEventListener('click', () => {
    closeAsk();
    say(`Resti sulla tastiera ${D.LAYOUT_NAMES[S.layout]}.`);
    if (S.run && S.run.paused) $('btn-resume').focus(); else if (askFocus && askFocus.isConnected) askFocus.focus(); else focusCatcher();
  });
  document.querySelectorAll('.kb-layout [data-layout]').forEach((b) => b.addEventListener('click', () => setLayout(b.dataset.layout)));
  $('kb-size').addEventListener('change', (e) => setFormat({ size: e.target.value }));
  $('kb-std').addEventListener('change', (e) => setFormat({ std: e.target.value }));
  // la disposizione dal tasto a destra della L (ò = italiana, ; = US): si propone il cambio, mai forzato
  const DETECT = { said: new Set() };
  function detectLayout(e) {
    if (window.DD_DETECT_OFF) return;             // test: Playwright scrive come una tastiera US
    // durante una composizione o con un tasto morto in attesa il segno è provvisorio: niente proposta (e niente segnalazione consumata)
    if (e.isComposing || composing || S.dead) return;
    const id = FMT.layoutFromKey(e.code, e.key);
    if (!id || id === S.layout || DETECT.said.has(id) || !$('kb-ask').classList.contains('hidden')) return;
    DETECT.said.add(id);
    const box = $('kb-detect');
    box.dataset.layout = id;
    $('kb-detect-text').textContent = `Il tasto a destra della L ha scritto «${e.key}»: la tua tastiera sembra ${id === 'it' ? 'italiana' : 'US International'}.`;
    $('kb-detect-yes').textContent = `Passa alla tastiera ${D.LAYOUT_NAMES[id]}`;
    $('kb-detect-no').textContent = `Resta sulla ${D.LAYOUT_NAMES[S.layout]}`;
    box.classList.remove('hidden');
  }
  const closeDetect = () => $('kb-detect').classList.add('hidden');
  $('kb-detect-yes').addEventListener('click', () => {
    const id = $('kb-detect').dataset.layout;
    closeDetect();
    setLayout(id);
    // brano che non si suona con la tastiera nuova: setLayout apre la domanda e il fuoco resta lì
    if ($('kb-ask').classList.contains('hidden')) focusCatcher();
  });
  $('kb-detect-no').addEventListener('click', () => { closeDetect(); focusCatcher(); });

  // ---------- Brani: segno del genere, due misure, catalogo per percorso e generi ----------
  // Segni dei generi: forme semplici a tratto, stesso spessore delle altre icone
  const GENRE_ICON = {
    classica: '<path d="M10 17.5V5.5l8-1.8v11.8"/><circle cx="7.6" cy="17.6" r="2.4"/><circle cx="15.6" cy="15.6" r="2.4"/>',
    pop: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M6 11a6 6 0 0 0 12 0M12 17v4M9 21h6"/>',
    elettronica: '<path d="M2.5 13h3l2-6 3 11 3-14 3 12 2-3h3"/>',
    popolare: '<circle cx="10" cy="14" r="6"/><circle cx="10" cy="14" r="1.6"/><path d="M14.3 9.8L20.5 3.5M18.5 3l2.5 2.5"/>',
  };
  function genreSign(g, { label = true } = {}) {
    const ge = D.genreOf(g);
    const b = document.createElement('span');
    b.className = 'genre';
    b.dataset.stage = ge.stage;
    b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${GENRE_ICON[ge.stage]}</svg>`;
    if (label) b.append(document.createTextNode(ge.label));
    return b;
  }
  /** Tacche: n piene su max, che salgono. */
  function ticks(n, max, cls) {
    const b = document.createElement('span');
    b.className = 'ticks ' + cls;
    b.setAttribute('aria-hidden', 'true');
    for (let i = 1; i <= max; i++) { const x = document.createElement('i'); if (i <= n) x.className = 'on'; x.style.setProperty('--k', String(i / max)); b.appendChild(x); }
    return b;
  }
  const speedTier = (w) => (w <= D.METRIC_THRESHOLDS.SPEED_TIERS[0] ? 1 : w <= D.METRIC_THRESHOLDS.SPEED_TIERS[1] ? 2 : 3);
  /** Due misure: tasti (livello 1-7) e velocità (parole al minuto al tempo del brano, tre tacche). */
  function measures(g) {
    const box = document.createElement('span');
    box.className = 'measures';
    const w = D.wpmAt(g, g.bpm);
    const k = document.createElement('span');
    k.className = 'measure keys';
    k.append(document.createTextNode('Tasti '), ticks(g.level, D.maxLevel(), 'lv'), document.createTextNode(` ${g.level} di ${D.maxLevel()}`));
    const v = document.createElement('span');
    v.className = 'measure speed';
    v.append(document.createTextNode('Velocità '), ticks(speedTier(w), 3, 'sp'), document.createTextNode(` ${Math.round(w)} parole/min`));
    box.append(k, v);
    return box;
  }
  /** Palco del brano: la scena grafica del suo genere. */
  function applyStage() { document.body.dataset.stage = D.genreOf(S.song).stage; }
  function renderSongHead() {
    const g = S.song;
    applyStage();
    $('piece-title').textContent = g.title;
    $('fs-title').textContent = g.title;
    document.title = `Suona «${g.title}» · Dieci dita`;
    const meta = $('piece-meta');
    meta.innerHTML = '';
    const notes = g.phrases.reduce((a, p) => a + p.notes.length, 0);
    const who = document.createElement('span');
    who.textContent = g.composer + (notes > 120 ? ` · ${notes} note` : '');
    meta.append(genreSign(g), who);
    const st = D.stageOf(g.id);
    if (st) {
      const tag = document.createElement('span');
      tag.className = 'stage-tag' + (st.newLetters ? ' has-new' : '');
      tag.id = 'stage-tag';
      tag.textContent = `Tappa ${st.n} · ${D.stageLetters(st)}`;
      tag.title = `Tappa ${st.n} di ${D.pathStages().length} del percorso`;
      meta.prepend(tag);
    }
    meta.append(measures(g));
    meta.title = `Allena: ${g.focus}`;
    markPresets();
    for (const b of $('cat-groups').querySelectorAll('[data-song]')) {
      if (b.dataset.song === g.id) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
    }
  }
  const CAT = { genre: null };
  const GROUP_NOTE = {
    percorso: 'Si comincia da qui: due lettere nuove alla volta, poi una canzone di ripasso. Tutto resta aperto; «consigliato» segna la tappa da cui continuare.',
    inizio: 'Altri brani facili, a tempo calmo.',
    note: 'Melodie da riconoscere, con tutte le lettere minuscole e i primi passaggi veloci.',
    sfide: 'Brani lunghi o veloci, maiuscole, punteggiatura e cifre: tutta la tastiera.',
  };
  function songCard(g) {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'song';
    b.dataset.song = g.id;
    b.dataset.stage = D.genreOf(g).stage;
    b.innerHTML = '<span class="s-top"><b class="s-title"></b></span><span class="s-who"></span><span class="s-meas"></span><span class="s-start"></span><span class="s-avail"></span><span class="s-progress"></span><span class="s-pianist"></span>';
    b.querySelector('.s-top').prepend(genreSign(g, { label: false }));
    const st = D.stageOf(g.id);
    if (st) {
      // tappa del percorso: numero, lettere nuove (o ripasso) e stato dai progressi salvati
      b.dataset.stageN = String(st.n);
      const line = document.createElement('span');
      line.className = 's-stage';
      line.innerHTML = '<span class="s-n"></span><span class="s-new"></span>';
      const stat = document.createElement('span');
      stat.className = 's-status';
      b.querySelector('.s-top').appendChild(stat);
      line.querySelector('.s-n').textContent = `Tappa ${st.n}`;
      const nw = line.querySelector('.s-new');
      if (st.newLetters) {
        nw.append(document.createTextNode('nuove: '));
        for (const c of st.newLetters) { const k = document.createElement('kbd'); k.textContent = c; nw.appendChild(k); }
      } else nw.textContent = 'canzone di ripasso';
      b.querySelector('.s-top').after(line);
    }
    b.querySelector('.s-title').textContent = g.title;
    const notes = g.phrases.reduce((a, p) => a + p.notes.length, 0);
    b.querySelector('.s-who').textContent = `${g.composer} · ${D.genreOf(g).label.toLowerCase()}${g.variant === 'completa' ? ` · completo, ${notes} note` : ''}`;
    b.querySelector('.s-meas').appendChild(measures(g));
    const rec = D.recommendedPct(g);
    b.querySelector('.s-start').textContent = rec < 100
      ? `Si parte dal ${rec}% · ${Math.round(D.wpmAt(g, D.bpmForPct(g, rec)))} parole/min`
      : `Si parte dal tempo del brano · ${Math.round(D.wpmAt(g, g.bpm))} parole/min`;
    li.appendChild(b);
    return li;
  }
  function buildCatalog() {
    const f = $('cat-filters');
    if (!f.children.length) {
      for (const ge of [{ id: null, label: 'Tutti', stage: 'tutti' }, ...D.GENRES]) {
        if (ge.id && !D.catalog().some((g) => g.style === ge.id)) continue;
        const b = document.createElement('button');
        b.type = 'button';
        b.setAttribute('role', 'radio');
        b.dataset.genre = ge.id || '';
        b.dataset.stage = ge.stage;
        if (ge.id) b.appendChild(genreSign({ style: ge.id }, { label: false }));
        b.append(document.createTextNode(ge.label));
        const n = D.catalog().filter((g) => !ge.id || g.style === ge.id).length;
        const c = document.createElement('span'); c.className = 'count'; c.textContent = String(n);
        b.appendChild(c);
        b.setAttribute('aria-label', `${ge.label}, ${n} ${n === 1 ? 'brano' : 'brani'}`);
        f.appendChild(b);
      }
    }
    // gruppo radio: nel percorso del Tab c'è solo il filtro scelto, le frecce scelgono gli altri
    f.querySelectorAll('[data-genre]').forEach((b) => { const on = (b.dataset.genre || null) === CAT.genre; b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; });
    const box = $('cat-groups');
    box.innerHTML = '';
    for (const gr of D.GROUPS) {
      const list = D.catalogGroup(gr.id, CAT.genre);
      if (!list.length) continue;
      const sec = document.createElement('section');
      sec.className = 'cat-group';
      sec.dataset.group = gr.id;
      sec.innerHTML = '<div class="cat-group-head"><h2></h2><p></p></div><ul class="song-list"></ul>';
      sec.querySelector('h2').textContent = gr.label;
      sec.querySelector('p').textContent = GROUP_NOTE[gr.id] || '';
      const ul = sec.querySelector('ul');
      for (const g of list) ul.appendChild(songCard(g));
      box.appendChild(sec);
    }
    markSongs();
    renderProgressCards();
    renderSongHead();
  }
  function setGenre(id) {
    CAT.genre = id || null;
    buildCatalog();
    const b = $('cat-filters').querySelector(`[data-genre="${CSS.escape(id || '')}"]`);
    if (b) b.focus();
  }
  $('cat-filters').addEventListener('click', (e) => { const b = e.target.closest('[data-genre]'); if (b) setGenre(b.dataset.genre); });
  $('cat-filters').addEventListener('keydown', (e) => {
    const dir = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!dir) return;
    const bs = [...$('cat-filters').querySelectorAll('[data-genre]')];
    const i = bs.indexOf(document.activeElement);
    if (i < 0) return;
    e.preventDefault();
    setGenre(bs[(i + dir + bs.length) % bs.length].dataset.genre);
  });
  /** Brani che non si possono suonare sulla tastiera scelta: restano in elenco, spenti, con il perché. */
  function markSongs() {
    renderPathStatus();
    for (const b of $('cat-groups').querySelectorAll('[data-song]')) {
      const g = D.songById(b.dataset.song);
      const why = D.availabilityText(g, S.layout);
      b.querySelector('.s-avail').textContent = why;
      b.classList.toggle('off', !!why);
      if (why) b.setAttribute('aria-disabled', 'true'); else b.removeAttribute('aria-disabled');
      const w = Math.round(D.wpmAt(g, g.bpm));
      const st = D.stageOf(g.id);
      const stage = st ? `Tappa ${st.n} del percorso, ${st.newLetters ? 'lettere nuove ' + st.newLetters.split('').join(' ') : 'canzone di ripasso'}${b.dataset.path ? ', ' + b.dataset.path : ''}. ` : '';
      b.setAttribute('aria-label', `${stage}${g.title}, ${D.genreOf(g).label.toLowerCase()}. Tasti: livello ${g.level} di ${D.maxLevel()}. Velocità: ${w} parole al minuto al tempo del brano, si parte dal ${D.recommendedPct(g)}%. Allena: ${g.focus}${store.pianistOf(g.id) && store.pianistOf(g.id).done ? '. Completato da pianista' : ''}${why ? '. Non disponibile: ' + why : ''}`);
    }
  }
  function progressText(id) {
    const e = store.song(id);
    if (!e || !e.runs) return 'Non ancora suonato per intero';
    const parts = [];
    if (e.bestAccuracy !== null) parts.push(`migliore ${D.fmtPct(e.bestAccuracy)}`);
    if (e.bestTempo !== null) parts.push(`${e.bestTempo} al minuto`);
    parts.push(e.runs === 1 ? '1 giro' : `${e.runs} giri`);
    if (e.last) parts.push(`ultima prova ${fmtDay(e.last)}`);
    return parts.join(' · ');
  }
  /** Stato delle tappe del percorso (fatto / consigliato / da fare): solo un consiglio, nessun blocco. */
  function renderPathStatus() {
    const by = Object.fromEntries(D.pathStatus(store.data.stages).map((x) => [x.id, x]));
    for (const b of $('cat-groups').querySelectorAll('[data-stage-n]')) {
      const x = by[b.dataset.song];
      const el = b.querySelector('.s-status');
      if (!x || !el) continue;
      el.dataset.status = x.status;
      el.textContent = x.status === 'fatto' ? 'fatto' : x.status === 'consigliato' ? 'consigliato' : 'da fare';
      b.dataset.path = x.status;
    }
  }
  function renderProgressCards() {
    markSongs();
    for (const b of $('cat-groups').querySelectorAll('[data-song]')) {
      const pr = b.querySelector('.s-progress');
      const e = store.song(b.dataset.song);
      const lt = store.song(b.dataset.song + '~testo');
      // testo della canzone: record a parte, mostrati a parte (mai sommati)
      const hasLyricRuns = !!(lt && lt.runs);
      const base = (e && e.runs) || !hasLyricRuns ? progressText(b.dataset.song) : 'Note: non ancora suonato per intero';
      pr.textContent = base + (hasLyricRuns ? ` · Testo: ${progressText(b.dataset.song + '~testo')}` : '');
      pr.classList.toggle('done', !!((e && e.runs) || (lt && lt.runs)));
      // traguardo pianista: a parte, con un segno quando il brano è completato da pianista
      const pe = b.querySelector('.s-pianist');
      const pn = store.pianistOf(b.dataset.song), pl = store.pianistOf(b.dataset.song + '~testo');
      const best = [pn, pl].filter(Boolean).sort((x, y) => Number(y.done) - Number(x.done) || y.best - x.best)[0];
      pe.textContent = '';
      pe.classList.toggle('done', !!(best && best.done));
      if (best) {
        pe.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="14" rx="1.5"/><path d="M8.5 5v14M15.5 5v14M12 5v14"/></svg>';
        pe.append(document.createTextNode(best.done ? `Completato da pianista · ${best.kept} su ${best.total} note lunghe tenute`
          : `Pianista: migliore ${best.best}% delle note lunghe (traguardo ${D.PIANIST_GOAL}%)`));
      }
    }
    $('store-note').textContent = PROVA ? 'Versione di prova: i progressi non vengono salvati.'
      : !store.enabled ? 'Questo browser non permette di salvare: i progressi restano finché non chiudi la pagina.'
        : !store.saved ? 'Non riesco a salvare in questo browser: i progressi di adesso restano finché non chiudi la pagina.'
          : 'I progressi restano solo in questo browser.';
    $('store-note').classList.toggle('warn', store.enabled && !store.saved);
    show('btn-reset', store.enabled);
    $('res-fine').textContent = store.enabled && store.saved ? 'Migliori risultati e giri completi restano in questo browser.' : 'I risultati restano finché non chiudi la pagina.';
  }
  $('btn-reset').addEventListener('click', () => {
    const ok = window.confirm('Vuoi azzerare i progressi di tutti i brani? Si cancellano migliori risultati, giri fatti, tempo scelto e ultimo brano. Non si può annullare.');
    if (!ok) return;
    const done = store.reset();
    renderProgressCards();
    say(done ? 'Progressi azzerati.' : 'Azzeramento non riuscito: il browser non ha permesso di cancellare i progressi.');
  });
  window.addEventListener('storage', (e) => {
    if (e.key !== D.STORE_KEY && e.key !== null) return;
    store.reload();
    renderProgressCards();
  });
  /** Catalogo: vista dedicata a tutta altezza al posto del leggio; si chiude con «Torna al brano» o Esc. */
  function openSongs(on) {
    const was = document.body.dataset.view === 'catalog';
    // ultima nota ancora tenuta (pianista): il giro è finito, il riepilogo arriva adesso e il catalogo torna lì
    if (on && !was && S.hold && S.hold.onEnd) endHold('keyup');
    if (on && !was) {
      if (S.preview) stopPreview();
      if (S.run && S.run.begun && !S.run.done && !S.run.paused) pause();
      S.viewBefore = $('results').classList.contains('hidden') ? 'play' : 'results';
    }
    document.body.dataset.view = on ? 'catalog' : 'play';
    show('catalog', on);
    if (on) { show('play', false); show('results', false); } else if (S.viewBefore === 'results' && S.run && S.run.done) show('results', true); else show('play', true);
    $('btn-songs').setAttribute('aria-expanded', String(on));
    if (on) {
      buildCatalog();
      window.scrollTo(0, 0);
      $('cat-title').focus({ preventScroll: true });
    } else if (was) {
      window.scrollTo(0, 0);             // il catalogo può essere stato scorso: il leggio torna in cima
      if (S.run && S.run.paused) $('btn-resume').focus({ preventScroll: true }); else focusCatcher();
    }
  }
  /** Cambio di brano: si ferma ogni suono; il tempo riparte da quello scelto per il brano o dal consigliato. */
  function loadSong(id, { quiet = false } = {}) {
    const g = D.songById(id);
    if (!g) return;
    const why = D.availabilityText(g, S.layout);
    if (why) { say(`«${g.title}» non è disponibile: ${why}`); return; }
    if (S.song !== g) hideTip();          // il consiglio era per l'altro brano
    S.song = g;
    S.pct = startPct(g);
    S.bpm = D.bpmForPct(g, S.pct);
    store.setLastSong(g.id);
    S.viewBefore = 'play';
    openSongs(false);
    renderSongHead();
    newRun();
    renderProgressCards();
    if (!quiet) say(`«${g.title}». ${tempoLine()}`);
  }
  $('btn-songs').addEventListener('click', () => openSongs(document.body.dataset.view !== 'catalog'));
  $('cat-close').addEventListener('click', () => openSongs(false));
  $('cat-groups').addEventListener('click', (e) => { const b = e.target.closest('[data-song]'); if (b) { wakeAudio(); loadSong(b.dataset.song); } });

  /** Crediti completi, dal catalogo: melodie di pubblico dominio e brani originali. */
  function renderCredits() {
    const cat = D.catalog();
    const orig = cat.filter((g) => /Dieci Dita/i.test(g.composer));
    const pd = cat.filter((g) => !orig.includes(g));
    const byWho = new Map();
    for (const g of pd) { const k = g.composer; if (!byWho.has(k)) byWho.set(k, []); const t = g.title.replace(/\s*\((completo|completa|prima parte|canone|finale)\)$/i, ''); if (!byWho.get(k).includes(t)) byWho.get(k).push(t); }
    const list = [...byWho].map(([who, ts]) => `${ts.map((t) => `«${t}»`).join(', ')} (${who})`).join('; ');
    const studies = orig.filter((g) => D.stageOf(g.id) && g.newLetters && g.id !== 'passi');
    const own = [...new Set(orig.filter((g) => !studies.includes(g)).map((g) => `«${g.title}»`))].join(', ') + (studies.length ? ` e gli studi del percorso (${studies.length})` : '');
    $('credits-songs').textContent = `Melodie di pubblico dominio, arrangiate per una nota a tasto: ${list}. Brani originali di Dieci dita: ${own}.`;
  }
  // ---------- Guida iniziale: tre schede, saltabile, riapribile ----------
  function colored(text) {
    const p = document.createElement('p');
    p.className = 'intro-sample';
    for (const ch of text) {
      const b = document.createElement('b');
      b.textContent = ch === ' ' ? ' ' : ch;
      const f = fingerAttr(ch);
      if (f) b.dataset.finger = f;
      p.appendChild(b);
    }
    return p;
  }
  const CARDS = [
    {
      title: 'Dieci dita, ognuna al suo posto',
      body: () => [
        'Come al pianoforte, ogni dito ha la sua zona della tastiera. Il colore unisce il dito ai suoi tasti: viola i mignoli, blu gli anulari, verde i medi, arancio gli indici, grigio i pollici. La mano sinistra ha i colori scuri, la destra quelli chiari.',
      ],
      kb: 'colors',
    },
    {
      title: 'Parti sempre dalla fila di casa',
      body: () => [
        `Appoggia la mano sinistra su A S D F e la destra su J K L ${lay().homeRow[9].toUpperCase()}. Su F e J senti un piccolo rilievo: lo trovi senza guardare. I pollici stanno sullo Spazio.`,
        'Dopo ogni tasto il dito torna a casa. Per una maiuscola tieni premuto Maiusc con il mignolo dell\'altra mano.',
      ],
      kb: 'home',
    },
    {
      title: 'Guarda lo schermo, non le mani',
      body: () => [
        'Ogni lettera ha il colore del dito che la suona, e il tasto da premere si accende dello stesso colore. Le note scorrono verso la linea: premi quando il cerchio si chiude. Se sei in ritardo, la musica ti aspetta.',
        'All\'inizio vai piano e preciso: sembrerà lento e vorrai correre. La velocità arriva da sola quando le dita sanno dove andare. Per questo il tempo parte piano e ti segue: accelera quando sei sicuro. Il 100% è la velocità del brano originale.',
      ],
      sample: 'Ciao, sole!',
      kb: 'look',
    },
  ];
  function buildIntroKeyboard() {
    const box = $('intro-kb');
    const kb = $('keyboard').cloneNode(true);
    kb.removeAttribute('id');
    kb.querySelectorAll('[id]').forEach((x) => x.removeAttribute('id'));
    kb.querySelectorAll('.is-next, .is-hit, .is-wrong, .is-demo').forEach((x) => x.classList.remove('is-next', 'is-hit', 'is-wrong', 'is-demo'));
    const home = new Set([...'asdfjkl', lay().homeRow[9], ' ']);
    kb.querySelectorAll('.key[data-ch]').forEach((k) => { if (home.has(k.dataset.ch)) k.classList.add('home'); });
    const lit = kb.querySelector('.key[data-ch="s"]');
    if (lit) lit.classList.add('lit');
    box.innerHTML = '';
    box.appendChild(kb);
  }
  function renderIntro() {
    const i = S.intro.card, c = CARDS[i];
    const box = $('intro');
    box.dataset.card = c.kb;
    $('intro-count').textContent = `${i + 1} di ${CARDS.length}`;
    $('intro-title').textContent = c.title;
    const body = $('intro-body');
    body.innerHTML = '';
    for (const t of c.body()) { const p = document.createElement('p'); p.textContent = t; body.appendChild(p); }
    if (i === 2) body.lastChild.className = 'intro-slow';
    if (c.sample) body.insertBefore(colored(c.sample), body.firstChild);
    box.querySelectorAll('.intro-dots i').forEach((d, k) => d.classList.toggle('on', k === i));
    show('intro-back', i > 0);
    $('intro-next').textContent = i === CARDS.length - 1 ? 'Inizia a suonare' : 'Avanti';
    $('intro-title').focus();
  }
  function openIntro() {
    if (S.run && !S.run.done && S.run.begun && !S.run.paused) pause();
    stopPreview();
    S.intro = { open: true, card: 0 };
    buildIntroKeyboard();
    show('intro', true);
    document.body.dataset.intro = 'on';
    renderIntro();
  }
  function closeIntro() {
    if (!S.intro.open) return;
    S.intro.open = false;
    if (document.activeElement && document.activeElement.closest('#intro')) document.activeElement.blur();
    show('intro', false);
    delete document.body.dataset.intro;
    store.setGuideSeen();
    if (S.run && S.run.paused) $('btn-resume').focus(); else focusCatcher();
  }
  function introKey(e) {
    if (e.key === 'Escape') { e.preventDefault(); closeIntro(); return; }
    if (e.key === 'ArrowRight') { e.preventDefault(); introStep(1); return; }
    if (e.key === 'ArrowLeft') { e.preventDefault(); introStep(-1); return; }
    if (e.key === 'Tab') {                 // il fuoco resta nella guida
      const f = [...$('intro').querySelectorAll('button:not(.hidden)')];
      const i = f.indexOf(document.activeElement);
      if (e.shiftKey && i <= 0) { e.preventDefault(); f.at(-1).focus(); } else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
      return;
    }
    if (e.key.length === 1 && !e.target.closest('button')) e.preventDefault();
  }
  function introStep(d) {
    const i = S.intro.card + d;
    if (i < 0) return;
    if (i >= CARDS.length) { closeIntro(); return; }
    S.intro.card = i;
    renderIntro();
  }
  $('intro-next').addEventListener('click', () => introStep(1));
  $('intro-back').addEventListener('click', () => introStep(-1));
  $('intro-skip').addEventListener('click', closeIntro);
  $('btn-guide').addEventListener('click', openIntro);

  // ---------- Spiegazioni al passaggio e al fuoco (una frase per comando) ----------
  // Il testo sta anche in un elemento nascosto collegato con aria-describedby: lo legge anche chi usa un lettore.
  const TIP_TEXT = {
    'btn-listen': 'Senti il brano e guarda quali tasti si accendono. Il tempo con cui suoni non cambia.',
    'listen-brano': 'Senti il brano alla sua velocità vera, così lo riconosci.',
    'listen-mio': 'Senti il brano alla velocità a cui stai suonando adesso.',
    'btn-scroll': 'Le note corrono verso la linea al tuo tempo; se sei in ritardo, ti aspettano.',
    'btn-pianist': 'Più difficile e fedele allo spartito: le lettere stanno distanti quanto durano e le note lunghe si tengono premute.',
    'btn-lyrics': 'Scrivi le parole vere della canzone: la prima lettera di ogni sillaba suona la nota.',
    'btn-maestro': 'Ogni tanto una nota a margine del leggio con un consiglio su mani, dita e tempo.',
    'btn-hands': 'Scegli come vedere le mani: in 3D o sulla tastiera piatta, e il loro aspetto.',
    'btn-settings': 'Come va il tempo, come ascoltare il brano e i modi di gioco. Il pannello resta aperto o chiuso come lo lasci.',
    'btn-full': 'Solo spartito e tastiera, a tutto schermo. Esc per uscire.',
    'btn-pause': 'Ferma il giro; riprendi da dove eri con lo stesso pulsante o con Esc.',
    'btn-restart': 'Ricomincia il giro dalla prima nota.',
  };
  const tipEl = document.createElement('div');
  tipEl.className = 'tip hidden';
  tipEl.setAttribute('aria-hidden', 'true');
  document.body.appendChild(tipEl);
  let tipFor = null, tipTimer = 0;
  function tipShow(el) {
    clearTimeout(tipTimer);
    tipFor = el;
    tipEl.textContent = el.dataset.tip;
    tipEl.classList.remove('hidden');
    const r = el.getBoundingClientRect(), w = tipEl.offsetWidth, h = tipEl.offsetHeight;
    const left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2));
    // sotto o sopra il comando: la prima posizione che sta nello schermo e non copre altri comandi
    const sides = [{ side: 'below', top: r.bottom + 8 }, { side: 'above', top: r.top - 8 - h }]
      .filter((c) => c.top >= 0 && c.top + h <= innerHeight);
    const box = (c) => ({ left, right: left + w, top: c.top, bottom: c.top + h });
    const pick = sides.find((c) => !coversControl(box(c), el)) || sides[0] || { side: 'below', top: r.bottom + 8 };
    tipEl.style.left = `${left + scrollX}px`;
    tipEl.style.top = `${pick.top + scrollY}px`;
    tipEl.dataset.side = pick.side;
    // se copre comunque un comando, il puntatore la attraversa: il clic arriva al comando sotto
    tipEl.dataset.passive = coversControl(box(pick), el) ? 'true' : 'false';
    tipEl.style.setProperty('--ax', `${r.left + r.width / 2 - left}px`);
  }
  /** La spiegazione in quella posizione coprirebbe un comando visibile (diverso da quello che spiega)? */
  function coversControl(b, own) {
    for (const c of document.querySelectorAll('button, input:not([type="hidden"]):not(#catcher), select, a[href], [role="slider"], [tabindex]:not([tabindex="-1"])')) {
      if (c === own || c.closest('.tip') || c.closest('[hidden], .hidden')) continue;
      const q = c.getBoundingClientRect();
      if (!q.width || !q.height) continue;
      if (q.left < b.right && q.right > b.left && q.top < b.bottom && q.bottom > b.top) return true;
    }
    return false;
  }
  function tipHide(el = null) { clearTimeout(tipTimer); if (el && el !== tipFor) return; tipFor = null; tipEl.classList.add('hidden'); }
  function setupTips() {
    const targets = {
      'btn-listen': $('btn-listen'), 'btn-scroll': $('btn-scroll'), 'btn-pianist': $('btn-pianist'), 'btn-lyrics': $('btn-lyrics'),
      'btn-maestro': $('btn-maestro'), 'btn-hands': $('btn-hands'), 'btn-pause': $('btn-pause'), 'btn-restart': $('btn-restart'),
      'btn-settings': $('btn-settings'), 'btn-full': $('btn-full'),
      'listen-brano': document.querySelector('[data-listen="brano"]'), 'listen-mio': document.querySelector('[data-listen="mio"]'),
    };
    const hiddenBox = document.createElement('div');
    hiddenBox.hidden = true;
    document.body.appendChild(hiddenBox);
    for (const [k, el] of Object.entries(targets)) {
      if (!el) continue;
      el.dataset.tip = TIP_TEXT[k];
      const d = document.createElement('span');
      d.id = 'tip-' + k;
      d.textContent = TIP_TEXT[k];
      hiddenBox.appendChild(d);
      el.setAttribute('aria-describedby', [d.id, el.getAttribute('aria-describedby')].filter(Boolean).join(' '));
      el.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') { clearTimeout(tipTimer); tipTimer = setTimeout(() => tipShow(el), 350); } });
      // uscendo dal comando la spiegazione resta un attimo: si può passare sopra il testo per leggerlo (WCAG 1.4.13)
      el.addEventListener('pointerleave', () => { clearTimeout(tipTimer); if (tipFor === el) tipTimer = setTimeout(() => tipHide(el), 300); else tipHide(el); });
      el.addEventListener('focus', () => { if (el.matches(':focus-visible')) tipShow(el); });
      el.addEventListener('blur', () => tipHide(el));
      el.addEventListener('click', () => tipHide(el));
    }
    tipEl.addEventListener('pointerenter', () => clearTimeout(tipTimer));
    tipEl.addEventListener('pointerleave', () => tipHide());
    tipEl.addEventListener('pointerdown', () => tipHide());     // un clic sulla spiegazione la chiude, non resta d'intralcio
    addEventListener('scroll', () => tipHide(), { passive: true });
  }

  // ---------- Pannello Impostazioni e schermo intero ----------
  // Impostazioni: ascolto, modo del tempo, modi di gioco. Chiuso di default (così spartito e tastiera stanno nello
  // schermo); aperto o chiuso si ricorda. I test lo aprono con window.DD_SETTINGS_FORCE = 'open'.
  function setSettings(on, { save = true } = {}) {
    S.settingsOpen = !!on;
    show('settings', S.settingsOpen);
    $('btn-settings').setAttribute('aria-expanded', String(S.settingsOpen));
    if (save) store.setSettingsOpen(S.settingsOpen);
    queueLink();
  }
  $('btn-settings').addEventListener('click', () => setSettings(!S.settingsOpen));
  // Schermo intero sul leggio (#play) con la Fullscreen API; se manca o il browser rifiuta, ripiego CSS (il leggio
  // copre la finestra). Esc esce in entrambi i casi senza mettere in pausa; la pausa resta Esc fuori dallo schermo
  // intero, o il pulsante Pausa nella barra.
  const FS = { css: false, exitedAt: -1e9 };
  function fsActive() { return FS.css || (!!document.fullscreenElement && document.fullscreenElement === $('play')); }
  function renderFs() {
    const on = fsActive();
    if (on) document.body.dataset.fs = FS.css ? 'css' : 'api'; else delete document.body.dataset.fs;
    // il campo che riceve i tasti deve stare dentro l'elemento a schermo intero, altrimenti non prende il fuoco
    const home = on ? $('play') : document.body;
    if (catcher.parentNode !== home) home.appendChild(catcher);
    // fuori dal leggio niente deve prendere il fuoco: nel ripiego CSS la pagina resta sotto, con Tab ci si finirebbe
    // (solo ciò che rendiamo inerte noi si riattiva: l'animazione iniziale gestisce i suoi)
    if (on && !FS.inerted) {
      const play = $('play');
      FS.inerted = [document.querySelector('header.site'), document.querySelector('footer'),
        ...[...(play.parentNode ? play.parentNode.children : [])].filter((c) => c !== play && c.tagName !== 'SCRIPT')]
        .filter((el, i, all) => el && !el.inert && all.indexOf(el) === i);
      for (const el of FS.inerted) el.inert = true;
    } else if (!on && FS.inerted) {
      for (const el of FS.inerted) el.inert = false;
      FS.inerted = null;
    }
    $('btn-full').setAttribute('aria-pressed', String(on));
    $('full-label').textContent = on ? 'Esci' : 'Schermo intero';
    $('btn-full').setAttribute('aria-label', on ? 'Esci dallo schermo intero' : 'Schermo intero');
    if (on && !$('hands-panel').classList.contains('hidden')) openHandsPanel(false);
    queueLink();
  }
  async function enterFs() {
    if (fsActive() || document.body.dataset.view === 'catalog' || $('play').classList.contains('hidden')) return;
    const el = $('play');
    let api = false;
    if (window.DD_FS_FORCE !== 'css' && document.fullscreenEnabled && el.requestFullscreen) {
      try { await el.requestFullscreen({ navigationUI: 'hide' }); api = document.fullscreenElement === el; } catch (e) { api = false; }
    }
    if (!api) FS.css = true;
    renderFs();
    say('Schermo intero: premi Esc per uscire.');
    focusCatcher();
  }
  function exitFs() {
    FS.exitedAt = performance.now();
    // la pagina torna attiva subito, non al fullscreenchange: a fine giro il riepilogo deve poter prendere il fuoco
    if (FS.inerted) { for (const el of FS.inerted) el.inert = false; FS.inerted = null; }
    if (FS.css) { FS.css = false; renderFs(); }
    if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
    if (S.run && !S.run.done) focusCatcher();   // a fine giro il fuoco va al riepilogo, non al campo dei tasti
  }
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement) FS.exitedAt = performance.now();
    renderFs();
    if (S.run && !S.run.done) focusCatcher();
    // uscendo dallo schermo intero il browser riporta il fuoco alla pagina: a fine giro torna sul riepilogo
    else if (!document.fullscreenElement && !$('results').classList.contains('hidden') && document.activeElement === document.body) $('res-title').focus({ preventScroll: true });
  });
  $('btn-full').addEventListener('click', () => (fsActive() ? exitFs() : enterFs()));
  // altezza dell'intestazione: in gioco main occupa il resto dello schermo
  const siteH = () => { const h = document.querySelector('header.site'); if (h) document.documentElement.style.setProperty('--site-h', `${Math.ceil(h.getBoundingClientRect().height)}px`); };
  siteH();
  if (window.ResizeObserver) new ResizeObserver(siteH).observe(document.querySelector('header.site'));

  // ---------- Segno che unisce la linea di battuta al tasto da premere ----------
  /** Dal piede della linea di battuta (sotto il foglio) al tasto da premere, nel colore del dito. */
  function updateLink() {
    const svg = $('link'), path = $('link-path'), dot = $('link-dot');
    const desk = $('desk');
    const r = S.run;
    const ch = r && !r.done && !S.preview ? r.expected : null;
    const plan = ch !== null ? planFor(ch) : null;
    let to = null;
    if (plan && document.body.dataset.view !== 'catalog') {
      const step = S.dead && plan.length > 1 ? 1 : 0;
      const id = plan[step][0].id;
      const d = desk.getBoundingClientRect();
      if (H3.inst && hands === H3.inst) {
        // tasto da premere sulla tastiera 3D (proiezione della scena); se le mani non lo espongono, l'ultimo gesto
        let p = null;
        try { const k = H3.inst.kb && H3.inst.kb.byId(id); p = k && H3.inst._project ? H3.inst._project(k) : null; } catch (e) { p = null; }
        if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) p = H3.inst.dotPos();
        if (p && (!Number.isFinite(p.x) || !Number.isFinite(p.y))) p = null;
        const b = $('hands3d').getBoundingClientRect();
        if (p && b.width) to = { x: b.left - d.left + p.x, y: b.top - d.top + p.y };
      } else {
        const el = keyFor(id);
        const k = el && el.getBoundingClientRect();
        if (k && k.width) to = { x: k.left - d.left + k.width / 2, y: k.top - d.top + 3 };
      }
      if (to) svg.dataset.finger = plan[step][0].finger;
    }
    if (!to) { svg.classList.remove('on'); return; }
    const d = desk.getBoundingClientRect(), st = $('stand').getBoundingClientRect(), hl = document.querySelector('.hitline').getBoundingClientRect();
    const from = { x: hl.left - d.left + hl.width / 2, y: st.bottom - d.top };
    const my = (from.y + to.y) / 2;
    path.setAttribute('d', `M${from.x.toFixed(1)} ${from.y.toFixed(1)} C${from.x.toFixed(1)} ${my.toFixed(1)} ${to.x.toFixed(1)} ${my.toFixed(1)} ${to.x.toFixed(1)} ${to.y.toFixed(1)}`);
    dot.setAttribute('cx', to.x.toFixed(1)); dot.setAttribute('cy', to.y.toFixed(1));
    svg.classList.add('on');
  }
  let linkRaf = 0;
  const queueLink = () => { if (!linkRaf) linkRaf = requestAnimationFrame(() => { linkRaf = 0; updateLink(); }); };

  // ---------- Avvio ----------
  buildCatalog();
  renderCredits();
  buildKeyboard();
  $('btn-scroll').setAttribute('aria-pressed', String(F.on));
  hands = new D.KeyHands($('picto'), {
    wrap: $('kb-wrap'), keyFor, homeFor, label: $('finger'), log: S.fx, clock: audioNow,
  });
  hands2d = hands;
  renderHandsPanel();
  // con la tastiera piatta scelta non si prova nemmeno la grafica 3D (niente contesto di prova, niente download)
  if (wants3d()) mount3d(); else { document.body.dataset.hands = '2d'; renderHandsPanel(); }
  // «meno animazioni» cambiato a pagina aperta: la scena si smonta o torna
  if (window.matchMedia) {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onMotion = () => {
      if (mq.matches && window.DD_HANDS_FORCE !== '3d') { if (H3.inst || H3.loading) { unmount3d(); H3.block = 'motion'; renderHandsPanel(); } }
      else if (wants3d()) mount3d();
    };
    if (mq.addEventListener) mq.addEventListener('change', onMotion);
  }
  setupTips();
  setSettings(window.DD_SETTINGS_FORCE === 'open' ? true : window.DD_SETTINGS_FORCE === 'closed' ? false : store.settingsOpen, { save: false });
  markRadios('.listen-at', (b) => b.dataset.listen === S.listenAt);
  $('btn-maestro').setAttribute('aria-pressed', String(S.maestro));
  renderSongHead();
  newRun();
  if (window.ResizeObserver) new ResizeObserver(queueLink).observe($('desk'));
  if (window.ResizeObserver) new ResizeObserver(() => { if (!S.run) return; const w = $('score').clientWidth; if (w && w !== S.geo.w) { measure(); applyPos(F.pos, true); } }).observe($('score'));
  if (!store.guideSeen) openIntro();

  // Accesso per i test (sola lettura dello stato, del pianoforte e delle mani)
  window.DDSuonaApp = {
    state: S, piano, ctx, keyEls, modEls, cue, ring, planFor, guideText, xAt, openIntro, closeIntro,
    get hands() { return hands; }, get hands3d() { return H3.inst; }, mount3d, unmount3d, h3: H3, fs: FS, fsActive,
  };
})();
