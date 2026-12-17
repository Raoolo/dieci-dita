/* Interfaccia della pagina Scorciatoie (scorciatoie.html). Logica pura in core.js, accordi in accordi.js,
 * mani 3D in mani.js (caricato solo se la grafica 3D si può usare).
 *
 * Tre modi di esercizio, decisi dal dato `practice` della scorciatoia:
 *  - field: dal vivo nel campo di prova. Il browser fa davvero l'azione (copia, incolla, annulla, frecce…);
 *    la pagina conta la combinazione e non la ferma mai.
 *  - live: dal vivo, la pagina la riceve e la ferma (preventDefault solo su queste: cerca, salva, stampa, preferiti,
 *    indirizzi, zoom) e dice cosa avrebbe fatto il browser.
 *  - sim: solo sulla tastiera disegnata, con clic. I tasti veri non si toccano mai (nessun preventDefault):
 *    Ctrl+W, Ctrl+T, Alt+F4, cmd+Q… una pagina non può fermarle.
 * La scrittura normale non conta mai come errore. AltGr (Ctrl+Alt su Windows) si ignora.
 * Progressi in localStorage `dieciDita.scorciatoie.v1`, mai con ?prova=1.
 * Sistema scelto diverso da quello rilevato (Mac su un PC o il contrario): le combinazioni con un modificatore diverso
 * da Maiusc, e Home/Fine, diventano solo simulate (D.practiceFor): cmd sarebbe il tasto Windows (Win + L blocca il
 * computer), Opzione + ← sarebbe Alt + ← (Indietro), Ctrl + frecce su un Mac cambiano spazio.
 * Campo di prova: vedi setupField (campo nuovo a ogni passo, Ripeti continua Annulla) ed effectText (cosa è cambiato);
 * dopo Taglia si rimette la parola con Incolla (S.after, «Vai avanti senza incollare»).
 * I passi dal vivo contano solo con il fuoco nel campo di prova; le ripetizioni di una scorciatoia fermata restano
 * fermate finché il tasto non torna su (S.hold).
 * Per i test: window.DDScApp; window.DD_HANDS_FORCE = '2d' | '3d', DD_HANDS_NO_GUARD, DD_SC_PLATFORM = 'pc' | 'mac',
 * DD_SC_DETECTED = 'pc' | 'mac' (sistema rilevato), DD_SC_FAST (attese brevi), DD_SC_LOG (registro dei messaggi in S.said).
 */
(function () {
  'use strict';
  const D = window.DDSc;
  const KB = window.DD;
  const $ = (id) => document.getElementById(id);
  const PROVA = new URLSearchParams(location.search).has('prova');
  const reducedMotion = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- progressi ----------
  const store = (() => {
    let data = D.emptyStore();
    try { const raw = localStorage.getItem(D.STORE_KEY); if (raw) data = D.cleanStore(JSON.parse(raw)); } catch (e) { /* storage chiuso */ }
    const save = () => { if (PROVA) return; try { localStorage.setItem(D.STORE_KEY, JSON.stringify(data)); } catch (e) { /* pieno o chiuso */ } };
    return {
      get data() { return data; },
      set(patch) { data = D.cleanStore({ ...data, ...patch }); save(); },
      record(sum) { data = D.recordRun(data, sum, new Date().toISOString().slice(0, 10)); save(); },
      reset() { data = D.cleanStore({ ...data, levels: {}, shortcuts: {} }); save(); },
    };
  })();
  /** Tastiera già scelta in Suona (solo lettura), poi italiana. */
  function suonaLayout() {
    try { const s = JSON.parse(localStorage.getItem('dieciDita.suona.v2') || 'null'); return s && (s.layout === 'us' || s.layout === 'it') ? s.layout : null; } catch (e) { return null; }
  }

  const S = {
    view: 'levels',
    platform: window.DD_SC_PLATFORM || store.data.platform || D.detectPlatform(navigator),
    layout: store.data.layout || suonaLayout() || 'it',
    detected: window.DD_SC_DETECTED || D.detectPlatform(navigator),
    level: null,
    session: null,
    latched: new Set(),      // modificatori agganciati sulla tastiera disegnata (nomi: Control, Shift…)
    shown: false,            // combinazione mostrata nel passo a memoria
    busy: false,             // tra un passo e l'altro (il campo mostra il risultato)
    timer: null,             // attesa dopo un passo giusto (annullata uscendo o ripartendo)
    lastStep: null,          // ultimo passo fatto (per fermare i tasti durante l'attesa finale)
    hold: null,              // scorciatoia dal vivo fermata: le sue ripetizioni si fermano fino al rilascio
    fx: null,                // passo dal vivo appena fatto: { st, sc, before } per dire cosa è cambiato nel campo
    after: null,             // dopo Taglia: si rimette la parola con Incolla ({ ses, st, before })
    clip: null,              // ultima cosa copiata o tagliata nel campo (dall'evento copy/cut)
    pasted: null,            // cosa incollata durante l'effetto in corso (Incolla o dopo Taglia), poi azzerata
    prepared: null,          // testo del campo appena preparato dal gioco (per riconoscere l'Annulla previsto)
    undone: null,            // passo Annulla che ha tolto proprio la modifica preparata (Ripeti può continuare)
    task: '',                // consegna del passo dal vivo (dipende da come si è preparato il campo)
    kbFocus: null,           // tasto della tastiera disegnata con la sola fermata Tab
    swapping: false,         // il campo di prova si sta ricreando (la perdita di fuoco non conta)
    sum: null,
    prevented: [],           // test: tasti fermati dalla pagina
    said: [],                // test (window.DD_SC_LOG): messaggi di stato in ordine
  };
  const audio = new D.Accordi();
  let hands = null;          // mani 3D (HandsSc) o null

  // ---------- intestazione ----------
  const mismatch = () => D.mismatch(S.platform, S.detected);
  /** Perché le combinazioni con cmd/Win sono solo sulla tastiera disegnata quando il sistema scelto non è questo. */
  function mismatchText() {
    return S.platform === 'mac'
      ? 'Hai scelto Mac, ma questo computer sembra un PC: qui cmd è il tasto Windows (Win + L blocca il computer) e Opzione è Alt (Alt + ← torna alla pagina prima). Le combinazioni con cmd, Opzione o Control si provano solo sulla tastiera disegnata.'
      : 'Hai scelto Windows / Linux, ma questo computer sembra un Mac: qui Ctrl + frecce cambiano spazio di lavoro e Home e Fine spesso non ci sono. Le combinazioni con Ctrl, Alt o il tasto Windows, e Home e Fine, si provano solo sulla tastiera disegnata.';
  }
  function renderTools() {
    const radios = (attr, val) => document.querySelectorAll(`[data-${attr}]`).forEach((b) => {
      const on = b.dataset[attr] === val;
      b.setAttribute('aria-checked', String(on));
      b.tabIndex = on ? 0 : -1;
    });
    radios('platform', S.platform);
    radios('layout', S.layout);
    const det = S.detected === 'mac' ? 'un Mac' : 'un PC con Windows o Linux';
    $('platform-note').textContent = mismatch() ? mismatchText() : S.platform === 'mac'
      ? `Combinazioni per Mac: cmd al posto di Ctrl. Questo browser sembra su ${det}; puoi cambiare in alto.`
      : `Combinazioni per Windows e Linux. Questo browser sembra su ${det}; se usi un Mac scegli «Mac» in alto.`;
  }
  // gruppi di scelta come radio veri: frecce per cambiare, una sola fermata Tab per gruppo
  document.querySelectorAll('.seg[role="radiogroup"]').forEach((g) => g.addEventListener('keydown', (e) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!step || e.ctrlKey || e.altKey || e.metaKey) return;
    const bs = [...g.querySelectorAll('[role="radio"]')];
    const i = bs.indexOf(document.activeElement);
    if (i < 0) return;
    e.preventDefault();
    const b = bs[(i + step + bs.length) % bs.length];
    b.click();
    b.focus();
  }));
  document.querySelectorAll('[data-platform]').forEach((b) => b.addEventListener('click', () => {
    if (b.dataset.platform === S.platform) return;
    S.platform = b.dataset.platform; store.set({ platform: S.platform });
    if (hands) hands.setPlatform(S.platform);
    renderTools(); buildKeyboard();
    if (S.view === 'play') startLevel(S.level.id); else renderLevels();
  }));
  document.querySelectorAll('[data-layout]').forEach((b) => b.addEventListener('click', () => {
    if (b.dataset.layout === S.layout) return;
    S.layout = b.dataset.layout; store.set({ layout: S.layout });
    if (hands) hands.setLayout(S.layout);
    renderTools(); buildKeyboard();
    // durante l'attesa dopo un passo giusto (o dopo Taglia, che aspetta Incolla) il passo dopo non si prepara ora:
    // ci pensa la fine dell'attesa, già con la tastiera nuova
    if (S.view === 'play') { if (!S.busy) renderStep(); } else renderLevels();
  }));
  $('btn-mute').addEventListener('click', () => {
    audio.setMuted(!audio.muted);
    $('btn-mute').setAttribute('aria-pressed', String(audio.muted));
    $('mute-label').textContent = audio.muted ? 'Suono spento' : 'Suono attivo';
  });

  function setView(v) {
    S.view = v;
    document.body.dataset.view = v;
    $('levels').classList.toggle('hidden', v !== 'levels');
    $('play').classList.toggle('hidden', v !== 'play');
    $('summary').classList.toggle('hidden', v !== 'summary');
  }

  // ---------- elenco dei livelli ----------
  const MODE_TEXT = { field: 'Dal vivo, in un campo di testo', live: 'Dal vivo: la pagina le ferma', sim: 'Sulla tastiera disegnata' };
  function renderLevels() {
    const ol = $('level-list');
    ol.innerHTML = '';
    for (const lv of D.LEVELS) {
      const list = D.shortcutsFor(lv.id, S.platform, S.layout);
      const sims = list.filter((sc) => D.practiceFor(sc, S.platform, S.detected) === 'sim').length;
      const mode = lv.practice !== 'sim' && sims ? (sims === list.length ? 'Sulla tastiera disegnata: ' : 'In parte sulla tastiera disegnata: ')
        + (S.platform === 'mac' ? 'combinazioni da Mac su un PC' : 'combinazioni da PC su un Mac') : MODE_TEXT[lv.practice];
      const st = store.data.levels[lv.id];
      const li = document.createElement('li');
      li.className = 'lv' + (lv.id === 'attenzione' ? ' lv-warn' : '') + (st && st.done ? ' lv-done' : '');
      li.dataset.level = lv.id;
      const prog = st && st.runs ? `Migliore ${st.best}% · ${st.runs === 1 ? '1 giro' : st.runs + ' giri'}${st.done ? ' · superato' : ''}` : 'Da fare';
      li.innerHTML = `<span class="lv-n" aria-hidden="true">${lv.n}</span>
        <div class="lv-body"><h2>${lv.title}</h2><p class="lv-short">${lv.short}</p><p class="lv-intro">${D.textFor(lv, 'intro', S.platform)}</p>
        <p class="lv-meta"><span class="lv-mode" data-mode="${lv.practice}">${mode}</span> · ${list.length} scorciatoie · <span class="lv-prog">${prog}</span></p></div>
        <button type="button" class="${st && st.runs ? 'secondary' : 'primary'}" data-start="${lv.id}">${st && st.runs ? 'Rifai' : 'Comincia'}<span class="sr"> ${lv.title}</span></button>`;
      ol.appendChild(li);
    }
    ol.querySelectorAll('[data-start]').forEach((b) => b.addEventListener('click', () => { audio.ensure(); startLevel(b.dataset.start); }));
    const n = Object.keys(store.data.levels).length;
    $('store-note').textContent = PROVA ? 'Versione di prova: i progressi non si salvano.'
      : n ? 'I progressi restano solo in questo browser.' : 'I progressi resteranno solo in questo browser.';
    $('btn-reset').classList.toggle('hidden', PROVA || !n);
  }
  let resetArm = null;
  $('btn-reset').addEventListener('click', () => {
    const b = $('btn-reset');
    if (!resetArm) {
      b.textContent = 'Sicuro? Clic di nuovo per azzerare';
      resetArm = setTimeout(() => { resetArm = null; b.textContent = 'Azzera i progressi'; }, 4000);
      return;
    }
    clearTimeout(resetArm); resetArm = null; b.textContent = 'Azzera i progressi';
    store.reset(); renderLevels();
  });

  // ---------- tastiera disegnata ----------
  const MOD_OF_CODE = { ControlLeft: 'Control', ControlRight: 'Control', ShiftLeft: 'Shift', ShiftRight: 'Shift', AltLeft: 'Alt', MetaLeft: 'Meta', MetaRight: 'Meta' };
  const WORD = { '⇥': 'Tab', '⇪': 'Bloc Maiusc', '⇧': 'Maiusc', '↵': 'Invio', '⌫': '⌫' };
  function keyText(key) {
    if (key.mod) return WORD[key.label] || key.label;
    if (key.k === ' ') return '';
    if (/^[a-zàèéìòù]$/.test(key.k)) return key.k.toUpperCase();
    return key.k;
  }
  function buildKeyboard() {
    const kb = $('fake-kb');
    const lay = KB.LAYOUTS[S.layout];
    const X = KB.EXTRA_KEYS;
    const keys = [];
    const add = (code, text, f, x, y, w = 1, extra = {}) => keys.push({ code, text, f, x, y, w, ...extra });
    const fnX = [0, 2, 3, 4, 5, 6.5, 7.5, 8.5, 9.5, 11, 12, 13, 14];
    X.fn.forEach((k, i) => add(k.code, k.label, k.f, fnX[i], 0));
    for (let r = 0; r < 4; r++) {
      let x = 0;
      const row = lay.rows[r];
      const total = row.reduce((s, k) => s + k.w, 0);
      row.forEach((k, c) => {
        let w = k.w;
        if (c === row.length - 1 && total < 15 && r === 3) w += 15 - total;
        add(KB.codeAt(lay, r, c), keyText(k), k.f, x, r + 1.25, w, { small: !k.mod && k.s !== k.k && !/^[a-z]$/.test(k.k) ? k.s : '' });
        x += w;
      });
      if (r === 2 && total < 15) add('', '', null, x, r + 1.25, 15 - total, { ghost: true });
    }
    let x = 0;
    for (const k of X.bottom[S.platform]) { add(k.code, k.code === 'Space' ? '' : k.label, k.f, x, 5.25, k.w); x += k.w; }
    X.nav.forEach((row, r) => row.forEach((k, c) => add(k.code, k.label, k.f, 15.5 + c, r + 1.25)));
    X.arrows.forEach((row, r) => row.forEach((k, c) => { if (k) add(k.code, k.label, k.f, 15.5 + c, r + 4.25); }));
    kb.innerHTML = '';
    for (const k of keys) {
      const el = document.createElement(k.ghost ? 'span' : 'button');
      el.className = 'k' + (k.ghost ? ' k-ghost' : '') + (MOD_OF_CODE[k.code] ? ' k-mod' : '') + (k.text.length > 4 || (k.text.length === 4 && k.text !== 'Ctrl') ? ' k-long' : '');
      el.style.setProperty('--x', k.x); el.style.setProperty('--y', k.y); el.style.setProperty('--w', k.w);
      el.dataset.cx = k.x + k.w / 2; el.dataset.cy = k.y;
      if (k.f) el.dataset.f = k.f;
      if (!k.ghost) {
        el.type = 'button';
        el.dataset.code = k.code;
        const name = k.code === 'Space' ? 'Spazio' : MOD_OF_CODE[k.code] ? D.parts({ mods: [MOD_OF_CODE[k.code]], key: 'x' }, S.platform)[0].text : k.text;
        el.setAttribute('aria-label', name || k.code);
        el.innerHTML = k.small ? `<small>${k.small}</small><span>${k.text}</span>` : `<span>${k.text}</span>`;
      } else el.setAttribute('aria-hidden', 'true');
      kb.appendChild(el);
    }
    kb.style.setProperty('--cols', 18.5);
    renderKeyboardState();
  }
  /** Tasti accesi (la presa del passo), agganciati (modificatori cliccati) e modo della tastiera. */
  function renderKeyboardState() {
    const kb = $('fake-kb');
    const st = S.session && S.session.step;
    const sim = !!st && st.practice === 'sim';
    kb.dataset.mode = sim ? 'sim' : 'show';
    kb.setAttribute('aria-label', sim ? 'Tastiera disegnata: clic sui tasti per suonare la scorciatoia' : 'Tastiera disegnata: mostra i tasti della scorciatoia');
    const show = st && (st.pass === 1 || S.shown);
    const fs = st && show ? D.fingersFor(D.comboFor(D.byId(st.id), S.platform), S.platform, S.layout) : [];
    const lit = new Map(fs.map((f) => [f.code, f]));
    // una sola fermata Tab: il tasto scelto con le frecce, o il primo della presa, o Esc
    const codes = [...kb.querySelectorAll('button.k')].map((b) => b.dataset.code);
    if (!codes.includes(S.kbFocus)) S.kbFocus = fs.length ? fs[0].code : 'Escape';
    kb.querySelectorAll('button.k').forEach((b) => {
      const f = lit.get(b.dataset.code);
      b.classList.toggle('on', !!f);
      if (f) b.dataset.use = f.f3; else delete b.dataset.use;
      const mod = MOD_OF_CODE[b.dataset.code];
      const latched = sim && mod && S.latched.has(mod);
      b.classList.toggle('latched', !!latched);
      if (sim) { b.tabIndex = b.dataset.code === S.kbFocus ? 0 : -1; b.setAttribute('aria-disabled', 'false'); if (mod) b.setAttribute('aria-pressed', String(!!latched)); else b.removeAttribute('aria-pressed'); }
      else { b.setAttribute('tabindex', '-1'); b.setAttribute('aria-disabled', 'true'); b.removeAttribute('aria-pressed'); }
    });
  }
  /** Frecce dentro la tastiera disegnata: il fuoco va al tasto vicino in quella direzione (navigazione spaziale). */
  $('fake-kb').addEventListener('keydown', (e) => {
    const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    const from = e.target.closest('button.k');
    if (!dir || !from || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    const fx = +from.dataset.cx, fy = +from.dataset.cy;
    let best = null, bestD = Infinity;
    $('fake-kb').querySelectorAll('button.k').forEach((b) => {
      if (b === from) return;
      const dx = +b.dataset.cx - fx, dy = +b.dataset.cy - fy;
      const along = dir[0] ? dx * dir[0] : dy * dir[1];
      const across = dir[0] ? Math.abs(dy) : Math.abs(dx);
      if (along <= 0.01 || (dir[0] && across > 0.5)) return;      // in orizzontale si resta sulla fila
      const d = dir[0] ? along : along * 4 + across;              // in verticale: la fila più vicina, poi il tasto più allineato
      if (d < bestD) { bestD = d; best = b; }
    });
    if (!best) return;
    S.kbFocus = best.dataset.code;
    $('fake-kb').querySelectorAll('button.k').forEach((b) => { b.tabIndex = b === best ? 0 : -1; });
    best.focus();
  });
  $('fake-kb').addEventListener('focusin', (e) => { const b = e.target.closest('button.k'); if (b) S.kbFocus = b.dataset.code; });
  // nei passi dal vivo la tastiera disegnata è solo da guardare: un clic non toglie il fuoco al campo di prova
  for (const id of ['fake-kb', 'btn-demo', 'btn-hands', 'btn-show']) {
    $(id).addEventListener('mousedown', (e) => { const st = S.session && S.session.step; if (st && st.practice !== 'sim' && S.view === 'play') e.preventDefault(); });
  }
  $('fake-kb').addEventListener('click', (e) => {
    const b = e.target.closest('button.k');
    if (!b) return;
    const st = S.session && S.session.step;
    if (!st || st.practice !== 'sim' || S.busy) return;
    audio.ensure();
    const mod = MOD_OF_CODE[b.dataset.code];
    const sc = D.byId(st.id);
    if (mod) {
      if (S.latched.has(mod)) S.latched.delete(mod); else S.latched.add(mod);
      if (S.latched.has(mod) && D.comboFor(sc, S.platform).mods.includes(mod)) audio.bass(st.chord.notes[0]);
      if (!S.latched.size) audio.releaseBass();
      renderKeyboardState();
      return;
    }
    const got = [...S.latched];
    S.latched.clear();
    const ok = D.combosFor(sc, S.platform).some((c) => D.keyCode(c.key, S.layout) === b.dataset.code
      && c.mods.length === got.length && c.mods.every((m) => got.includes(m)));
    const pressed = { mods: got, key: keyOfCode(b.dataset.code) };
    if (ok) success('click'); else mistake(pressed);
    renderKeyboardState();
  });
  /** Nome del tasto di un codice della tastiera disegnata (per dire cosa si è suonato). */
  function keyOfCode(code) {
    const lay = KB.LAYOUTS[S.layout];
    for (let r = 0; r < 5; r++) for (let c = 0; c < lay.rows[r].length; c++) if (KB.codeAt(lay, r, c) === code) { const k = lay.rows[r][c]; return k.mod ? (WORD[k.label] || k.label) : k.k === ' ' ? 'Space' : k.k; }
    return code.replace(/^Arrow/, 'Arrow');
  }

  // ---------- un livello ----------
  /** Annulla l'attesa dopo un passo giusto (uscita, nuovo giro). */
  function stopTimer() { if (S.timer) { clearTimeout(S.timer); S.timer = null; } S.busy = false; S.after = null; S.fx = null; S.pasted = null; S.undone = null; $('btn-skip').classList.add('hidden'); }
  function startLevel(id) {
    stopTimer();
    S.level = D.levelOf(id);
    S.session = new D.Session(id, S.platform, S.layout, S.detected);
    S.latched.clear();
    S.lastStep = null;
    document.body.dataset.stage = S.level.stage;
    document.body.dataset.level = id;
    setView('play');
    $('pl-title').textContent = `${S.level.n}. ${S.level.title}`;
    const dots = $('pl-dots');
    dots.innerHTML = S.session.steps.map((s) => `<li data-pass="${s.pass}"></li>`).join('');
    ensureHands();
    renderStep();
  }
  function comboHtml(combo) {
    const ps = D.parts(combo, S.platform);
    return ps.map((p, i) => `<kbd class="${p.kind}${p.kind === 'mod' ? ' bass' : ' note'}">${p.symbol ? `<i aria-hidden="true">${p.symbol}</i>` : ''}${p.text}</kbd>${i < ps.length - 1 ? '<span class="plus" aria-hidden="true">+</span>' : ''}`).join('');
  }
  const T = (sc, field) => D.textFor(sc, field, S.platform);
  /** Combinazione, dita e consiglio in vista, oppure nascosti (a memoria): nascosti non stanno nemmeno nella pagina. */
  function renderCombo(st) {
    const sc = D.byId(st.id);
    const combo = D.comboFor(sc, S.platform);
    const c = $('sc-combo');
    if (S.shown) {
      c.innerHTML = comboHtml(combo);
      c.setAttribute('aria-label', 'Combinazione: ' + D.label(combo, S.platform));
      $('sc-fingers').textContent = D.fingerText(combo, S.platform, S.layout) + '.';
      $('sc-tip').textContent = T(sc, 'tip');
      $('sc-warn-text').textContent = T(sc, 'warn');
    } else {
      c.innerHTML = '<kbd class="note">?</kbd>';
      c.setAttribute('aria-label', 'Combinazione nascosta: prova a ricordarla');
      $('sc-fingers').textContent = '';
      $('sc-tip').textContent = 'Prova a ricordarla. Se non ti viene, «Mostra la combinazione»: il passo non conterà come «a memoria».';
      // l'avvertenza nomina i tasti: a memoria resta in vista ma generica finché la combinazione è nascosta
      $('sc-warn-text').textContent = T(sc, 'warn') ? 'Questa combinazione chiude qualcosa. Il perché, con i tasti, lo leggi quando la combinazione è in vista.' : '';
    }
    c.classList.toggle('hidden-combo', !S.shown);
    $('btn-show').classList.toggle('hidden', S.shown);
  }
  /** Mostra la combinazione a memoria; `help` = chiesta con un pulsante (il passo non vale più «al primo colpo»). */
  function reveal(help) {
    const st = S.session && S.session.step;
    if (!st || S.shown) return;
    if (help) S.session.help();
    S.shown = true;
    renderCombo(st);
    renderKeyboardState();
    guideHands(false);
  }
  function renderStep() {
    const ses = S.session;
    const st = ses.step;
    if (!st) return;
    const sc = D.byId(st.id);
    const combo = D.comboFor(sc, S.platform);
    const sim = st.practice === 'sim';
    S.shown = st.pass === 1 || st.errors > 0 || st.helped;
    $('pl-count').textContent = `Passo ${ses.idx + 1} di ${ses.steps.length}`;
    [...$('pl-dots').children].forEach((li, i) => { li.className = i < ses.idx ? 'done' : i === ses.idx ? 'now' : ''; });
    const where = sim ? 'Solo sulla tastiera disegnata' : '';
    $('sc-pass').textContent = st.remedyOf ? (sim ? 'Solo sulla tastiera disegnata: il rimedio' : 'Il rimedio')
      : st.pass === 1 ? (sim ? `${where}: guarda la combinazione e fai clic sui tasti` : 'Guidato: guarda la combinazione e suonala')
        : (sim ? `${where}, a memoria: ricordi la combinazione?` : 'A memoria: ricordi la combinazione?');
    $('card').dataset.risk = sc.risk;
    $('card').dataset.practice = st.practice;
    $('sc-name').textContent = sc.label;
    renderCombo(st);
    $('sc-does').innerHTML = `<span class="does-line"><b>Cosa fa:</b> ${T(sc, 'does')}</span><span class="does-line"><b>Quando serve:</b> ${T(sc, 'where')}</span>`;
    $('sc-warn').classList.toggle('hidden', !T(sc, 'warn'));
    $('sc-mismatch').classList.toggle('hidden', !st.demoted);
    $('sc-mismatch-text').textContent = st.demoted ? mismatchText() : '';
    if (sim) {
      $('field-wrap').classList.add('hidden');
      const why = st.demoted ? '' : sc.risk === 'high' ? 'nel browser chiuderebbe davvero' : sc.level === 'sistema' ? 'il sistema la riceve prima del browser' : 'una pagina non può fermarla';
      $('sc-task').textContent = `Fai clic sulla tastiera disegnata qui sotto, un tasto alla volta: prima ${combo.mods.length ? 'i tasti del basso, poi ' : ''}l’ultimo tasto.${why ? ` Sulla tastiera vera no: ${why}.` : ''}`;
      $('kb-note').textContent = 'Clic sui tasti (o frecce e Invio): Ctrl, Maiusc, Alt e gli altri restano agganciati finché non premi l’ultimo tasto.';
    } else {
      $('field-wrap').classList.remove('hidden');
      setupField(sc, st);
      $('sc-task').textContent = st.practice === 'live' ? `Premi la combinazione sulla tua tastiera: la pagina la ferma prima che il browser agisca.` : S.task;
      $('kb-note').textContent = 'Questa la suoni sulla tua tastiera. La tastiera disegnata mostra dove sono i tasti.';
    }
    S.fx = null;
    S.pasted = null;
    $('btn-skip').classList.add('hidden');
    status('', '');
    renderKeyboardState();
    // passo simulato: il fuoco va sul nome della scorciatoia (se non è già sulla tastiera disegnata)
    if (sim && !(document.activeElement && document.activeElement.closest && document.activeElement.closest('#fake-kb'))) $('sc-name').focus();
    guideHands(true);
  }
  $('btn-show').addEventListener('click', () => {
    const st = S.session && S.session.step;
    if (!st || S.busy) return;
    reveal(true);
    if (st.practice !== 'sim') $('field').focus();
  });
  function status(text, kind) { const el = $('sc-status'); el.textContent = text; el.dataset.kind = kind; if (text && window.DD_SC_LOG) S.said.push(text); }

  /**
   * Campo di prova del passo. Di norma un campo nuovo (un textarea appena creato ha la cronologia di Annulla vuota:
   * cambiare solo `value` non la svuota in Chromium), con testo, selezione e una modifica facoltativa fatta col
   * comando del browser (execCommand insertText: entra nella cronologia, quindi Annulla e Ripeti la vedono).
   * Eccezione: un passo con `after` (Ripeti) che arriva subito dopo quel passo (Annulla) fatto in questo campo, col
   * testo tornato com'era e qualcosa da rifare: il campo resta quello, e Ripeti rifà proprio l'annullamento appena
   * fatto. Se no il gioco scrive e annulla da sé (e la consegna lo dice). Imposta S.task.
   */
  function setupField(sc, st) {
    const setup = sc.setup;
    S.task = T(sc, 'task');
    const prev = setup.after && S.session.steps[st.i - 1];
    let f = $('field');
    if (prev && prev.id === setup.after && prev.done && S.undone === prev && f.value === setup.text) {
      f.focus();
      if (document.queryCommandEnabled('redo')) return;
    }
    const fresh = f.cloneNode(false);
    S.swapping = true;                 // il vecchio campo perde il fuoco: non è l'utente che esce
    f.replaceWith(fresh);
    S.swapping = false;
    f = fresh;
    f.value = setup.text;
    f.rows = setup.text.split('\n').length;
    f.focus();
    f.setSelectionRange(setup.sel[0], setup.sel[1]);
    const m = /^(type|mark|typeUndo):(.*)$/.exec(setup.prep || '');
    if (m) {
      const at = f.selectionStart;
      document.execCommand('insertText', false, m[2]);
      if (m[1] === 'mark') f.setSelectionRange(at, at + m[2].length);
      if (m[1] === 'typeUndo') document.execCommand('undo');
    }
    S.prepared = f.value;
    if (setup.after && setup.alone) S.task = setup.alone;
    if (setup.want && S.clip != null) {
      S.task = S.clip === setup.want ? `Nella frase c’è un buco, «___», già selezionato. Incollaci ${D.quote(S.clip)}, che hai appena copiato.`
        : `${S.task} L’ultima cosa copiata qui è ${D.quote(S.clip)}: incollerai quella.`;
    }
  }
  const fieldState = () => { const f = $('field'); return { v: f.value, a: f.selectionStart, b: f.selectionEnd }; };
  const OUT_OF_FIELD = 'Fai clic nel campo di prova per continuare: fuori dal campo i tasti non contano.';
  // ascoltatori sul contenitore: il campo si ricrea a ogni passo
  const wrap = $('field-wrap');
  // fuori dal campo l'invito si sospende finché il campo non riprende il fuoco
  wrap.addEventListener('focusout', (e) => {
    if (e.target.id !== 'field' || !e.target.isConnected || S.swapping) return;
    const st = S.view === 'play' && S.session && S.session.step;
    if (st && st.practice !== 'sim' && !S.busy) status(OUT_OF_FIELD, 'hint');
  });
  wrap.addEventListener('focusin', () => { if ($('sc-status').textContent === OUT_OF_FIELD) status('', ''); });
  const grab = () => { const f = $('field'); S.clip = f.value.slice(f.selectionStart, f.selectionEnd) || S.clip; };
  wrap.addEventListener('copy', grab);
  wrap.addEventListener('cut', grab);
  // il contenuto incollato si guarda solo mentre serve (effetto di Incolla, attesa dopo Taglia) e poi si azzera
  wrap.addEventListener('paste', (e) => { if (S.fx || S.after) S.pasted = e.clipboardData ? e.clipboardData.getData('text/plain') : null; });
  wrap.addEventListener('input', (e) => {
    if (S.fx) setTimeout(sayEffect, 0);
    if (S.after) { const paste = e.inputType === 'insertFromPaste'; setTimeout(() => afterInput(paste), 0); }
  });

  /** Dopo un passo giusto nel campo: che cosa si vede cambiato, detto in una frase (accanto a «Giusto»). */
  function effectText(fx) {
    const { sc, before } = fx;
    const now = fieldState();
    const ch = D.describeChange(before, now);
    if (sc.id === 'copia') {
      return fx.clip != null ? `Negli appunti ora c’è ${D.quote(fx.clip)}; il testo resta dov’è.` : 'Non c’era niente di selezionato: gli appunti non sono cambiati.';
    }
    if (ch.kind === 'none') {
      const why = { annulla: 'non c’era niente da annullare', ripeti: 'non c’era niente da rifare', incolla: 'gli appunti erano vuoti',
        taglia: 'non c’era niente di selezionato' }[sc.id];
      return why ? `Il campo però non è cambiato: ${why}.` : '';
    }
    if (sc.id === 'incolla' && ch.kind === 'text') {
      const got = (S.pasted != null ? S.pasted : ch.inserted);
      const { text, sel, want } = sc.setup;
      const whole = text.slice(0, sel[0]) + want + text.slice(sel[1]);
      if (got.trim() === want && now.v !== whole) {
        return now.v.includes('___') ? `${D.changeText(ch)} Il buco «___» è ancora lì: Incolla mette il testo dove c’è il cursore, o al posto della selezione.`
          : `${D.changeText(ch)} La frase non è quella attesa: Incolla mette il testo dove c’è il cursore.`;
      }
      if (got.trim() === want) return `La frase è completa: al posto di «___» ora c’è ${D.quote(got)}.`;
      return `Negli appunti c’era ${D.quote(got)}, non ${D.quote(sc.setup.want)}: Incolla mette sempre l’ultima cosa copiata. Lo vedi nel campo.`;
    }
    if (sc.id === 'annulla' && ch.kind === 'text' && now.v === sc.setup.text) return `${D.changeText(ch)} Il campo è tornato com’era.`;
    if (sc.id === 'ripeti' && ch.kind === 'text' && ch.inserted && !ch.removed) return `Rimesso ${D.quote(ch.inserted)}: è tornato quello che avevi annullato.`;
    return D.changeText(ch);
  }
  function sayEffect() {
    const fx = S.fx;
    if (!fx || !S.session || S.session.steps[fx.st.i] !== fx.st) return;
    const t = effectText(fx);
    status(`${fx.ok}${t ? ' ' + t : ''}`, 'ok');
    fx.said = t;
  }
  /** Taglia fatto: il cursore va dove la parola torna bene, e si aspetta Incolla (o «Vai avanti»). */
  function startAfter(fx, ses) {
    const then = fx.sc.setup.then;
    const f = $('field');
    const cutOk = S.clip && S.clip.trim() === then.word && !f.value.includes(then.word);
    if (!cutOk) return false;
    f.setSelectionRange(then.at, then.at);
    const before = fieldState();
    S.after = { ses, st: fx.st, before, whole: before.v.slice(0, then.at) + S.clip + before.v.slice(then.at) };
    status(`Giusto: ${D.quote(then.word)} è negli appunti. Incollala dopo «${then.after}», dove c’è il cursore.`, 'ok');
    $('btn-skip').classList.remove('hidden');
    return true;
  }
  /** Input nel campo mentre si aspetta Incolla dopo Taglia. Solo un incolla chiude l'attesa; scrivere o annullare no. */
  function afterInput(paste) {
    const af = S.after;
    if (!af || S.session !== af.ses) return;
    if (!paste) {
      status(`Per rimettere ${D.quote(D.byId(af.st.id).setup.then.word)} usa Incolla, o «Vai avanti senza incollare».`, 'hint');
      return;
    }
    const now = fieldState();
    const ch = D.describeChange(af.before, now);
    S.after = null;
    S.pasted = null;
    $('btn-skip').classList.add('hidden');
    const word = D.byId(af.st.id).setup.then.word;
    status(now.v === af.whole ? `Fatto: ${D.quote(word)} è tornata al posto giusto.`
      : ch.kind === 'text' && ch.inserted.trim() === word ? `${D.changeText(ch)} Non è il posto giusto, ma tagliare e incollare sposta il testo.`
        : `${D.changeText(ch)} Tagliare e incollare sposta il testo.`, 'ok');
    advance(af.ses, 1500);
  }
  $('btn-skip').addEventListener('mousedown', (e) => e.preventDefault());
  $('btn-skip').addEventListener('click', () => {
    const af = S.after;
    if (!af) return;
    S.after = null;
    $('btn-skip').classList.add('hidden');
    advance(af.ses, 0);
  });

  // ---------- tasti veri ----------
  function onKeyDown(e) {
    // ripetizioni di una scorciatoia dal vivo appena fermata: fermate fino al rilascio, anche a giro finito
    if (S.hold && e.repeat) {
      const got = D.eventCombo(e, S.platform);
      if (got && D.sameCombo(got, S.hold)) { prevent(e); return; }
    }
    if (S.view !== 'play' || !S.session) return;
    const st = S.session.step;
    const ctx = st || S.lastStep;
    if (!st || e.repeat || S.busy) { if (ctx && D.shouldPrevent(e, ctx, S.platform, S.detected)) prevent(e); return; }
    if (st.practice === 'sim') {
      // mai preventDefault: le combinazioni vere qui le gestisce il browser o il sistema
      const inKb = e.target && e.target.closest && e.target.closest('#fake-kb');
      if (!inKb && D.isShortcutLike(e, S.platform)) status('Solo sulla tastiera disegnata: fai clic sui tasti, non premerli sulla tastiera vera.', 'hint');
      return;
    }
    if (D.isAltGr(e, S.platform) || D.isOptionTyping(e, S.platform)) return;
    const sc = D.byId(st.id);
    const inField = document.activeElement === $('field');
    if (D.shouldPrevent(e, st, S.platform, S.detected)) prevent(e);
    if (!inField) {
      // fuori dal campo (pulsanti, mani 3D…) non si conta niente: né giusto né stonatura
      if (D.isShortcutLike(e, S.platform)) status(OUT_OF_FIELD, 'hint');
      return;
    }
    flashKey(e.code);
    const before = fieldState();
    const combo = D.comboFor(sc, S.platform);
    if (['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) {
      if (combo.mods.includes(e.key)) audio.bass(st.chord.notes[0]);
      return;
    }
    if (D.matches(e, sc, S.platform)) {
      if (st.practice === 'field') {
        S.fx = { st, sc, before, clip: null };
        if (sc.id === 'copia' || sc.id === 'taglia') S.clip = null;   // gli eventi copy/cut di questo tasto la riempiono
        S.pasted = null;
      }
      success('keys', st.practice === 'live' && !e.defaultPrevented);
      return;
    }
    if (D.isShortcutLike(e, S.platform)) mistake(D.eventCombo(e, S.platform));
  }
  function prevent(e) {
    e.preventDefault();
    const got = D.eventCombo(e, S.platform);
    if (!e.repeat && got) S.hold = got;
    S.prevented.push(D.label(got, S.platform));
  }
  function onKeyUp(e) {
    S.hold = null;
    if (['Control', 'Alt', 'Shift', 'Meta'].includes(e.key) && !(e.ctrlKey || e.altKey || e.metaKey || e.shiftKey)) audio.releaseBass();
  }
  document.addEventListener('keydown', onKeyDown);
  document.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', () => { S.hold = null; audio.releaseBass(); });
  function flashKey(code) {
    const b = $('fake-kb').querySelector(`[data-code="${code}"]`);
    if (!b) return;
    b.classList.add('down');
    setTimeout(() => b.classList.remove('down'), 180);
  }

  /** Passo giusto. `notStopped`: scorciatoia dal vivo che la pagina non è riuscita a fermare (niente promesse). */
  function success(how, notStopped = false) {
    const ses = S.session;
    const st = ses.step;
    const sc = D.byId(st.id);
    audio.chord(st.chord.notes, { tense: !!st.chord.tense });
    if (hands) hands.chord(presses(st, true));
    ses.ok(how);
    S.lastStep = st;
    let msg = `Giusto: ${sc.label}.`;
    if (st.practice === 'live') msg = notStopped ? `Giusto: ${sc.label}. Questa volta la pagina non è riuscita a fermarla: il browser può averla eseguita.`
      : `Giusto. Senza la pagina ${sc.stopped}: qui l’abbiamo fermata.`;
    else if (sc.risk === 'high') { const d = T(sc, 'does'); msg = `Ecco dove sta. Sulla tastiera vera: ${d.charAt(0).toLowerCase() + d.slice(1)}`; }
    else if (st.remedyOf) msg = 'Risolto: la scheda chiusa sarebbe tornata.';
    status(msg, 'ok');
    S.busy = true;
    if (S.fx && S.fx.st === st) {
      // il browser fa l'azione dopo questo keydown: l'effetto si guarda subito dopo (e a ogni input)
      const fx = S.fx;
      fx.ok = msg;
      setTimeout(() => {
        if (fx.clip === null && sc.id === 'copia') fx.clip = S.clip;
        // Ripeti potrà continuare questo campo solo se Annulla ha tolto proprio la modifica preparata dal gioco
        if (sc.id === 'annulla') S.undone = fx.before.v === S.prepared && $('field').value === sc.setup.text ? st : null;
        if (S.fx !== fx) return;
        if (sc.setup.then && startAfter(fx, ses)) { S.fx = null; return; }
        sayEffect();
        advance(ses, 1600);
      }, 0);
      return;
    }
    advance(ses, st.practice === 'sim' ? 1100 : 900);
  }
  /** Al passo dopo (o al riepilogo) fra `wait` ms, se nel frattempo il giro non è cambiato. */
  function advance(ses, wait) {
    if (S.timer) clearTimeout(S.timer);
    S.timer = setTimeout(() => {
      S.timer = null;
      if (S.session !== ses || S.view !== 'play') return;     // giro lasciato o ricominciato nel frattempo
      S.busy = false;
      if (ses.finished) finishLevel(); else renderStep();
    }, window.DD_SC_FAST ? 30 : wait);
  }
  function mistake(combo) {
    const st = S.session.step;
    const sc = D.byId(st.id);
    S.session.err(combo ? D.label(combo, S.platform) : '');
    audio.releaseBass();
    const what = combo ? D.label(combo, S.platform) : 'un’altra combinazione';
    const right = D.label(D.comboFor(sc, S.platform), S.platform);
    status(st.practice === 'sim'
      ? `Solo sulla tastiera disegnata: fai clic su ${right}. Hai suonato ${what}: non è «${sc.label}».`
      : `Hai suonato ${what}: non è «${sc.label}». Riprova: ${right}.`, 'err');
    reveal(false);
  }

  // ---------- riepilogo ----------
  function finishLevel() {
    const sum = S.session.summary();
    S.sum = sum;
    store.record(sum);
    audio.releaseBass();
    setView('summary');
    $('su-title').textContent = `Livello finito: ${S.level.title}`;
    $('su-verdict').textContent = D.summaryText(sum);
    const idx = D.LEVELS.findIndex((l) => l.id === S.level.id);
    const next = D.LEVELS[idx + 1];
    const again = sum.memoryClean < sum.memory;
    $('btn-next').textContent = again ? 'Rifai il livello a memoria' : next ? `Prossimo livello: ${next.title}` : 'Torna ai livelli';
    $('btn-next').dataset.go = again ? S.level.id : next ? next.id : '';
    $('btn-again').classList.toggle('hidden', again);
    const helped = sum.memoryHelped ? ` <small>(${sum.memoryHelped === 1 ? '1 con un aiuto' : sum.memoryHelped + ' con un aiuto'})</small>` : '';
    $('su-numbers').innerHTML = `<div><dt>Intonazione</dt><dd>${sum.precision}%</dd></div><div><dt>Accordi giusti</dt><dd>${sum.done} su ${sum.steps}</dd></div>`
      + `<div><dt>Stonature</dt><dd>${sum.errors}</dd></div><div><dt>A memoria al primo colpo</dt><dd>${sum.memoryClean} su ${sum.memory}${helped}</dd></div>`;
    $('su-list').innerHTML = sum.per.map((p) => {
      const sc = D.byId(p.id);
      const res = (p.errors === 0 ? 'sempre al primo colpo' : p.errors === 1 ? '1 stonatura' : `${p.errors} stonature`)
        + (p.helped ? ', a memoria con un aiuto' : '');
      return `<li data-ok="${p.errors === 0 && !p.helped}"><span class="su-name">${sc.label}</span> ${comboHtml(D.comboFor(sc, S.platform))} <span class="su-res">${res}</span></li>`;
    }).join('');
    const st = store.data.levels[S.level.id];
    $('su-store').textContent = PROVA ? 'Versione di prova: questo giro non si salva.'
      : `Giri fatti in questo livello: ${st.runs}. Migliore intonazione: ${st.best}%.${st.done ? ' Livello superato.' : ' Si supera con il 90%.'}`;
    $('su-title').focus();
    if (hands) hands.clearFx();
  }
  function toLevels() { stopTimer(); audio.releaseBass(); if (hands) hands.clearFx(); setView('levels'); renderLevels(); }
  $('btn-next').addEventListener('click', () => { const go = $('btn-next').dataset.go; if (go) startLevel(go); else toLevels(); });
  $('btn-again').addEventListener('click', () => startLevel(S.level.id));
  $('btn-list').addEventListener('click', toLevels);
  $('btn-back').addEventListener('click', toLevels);

  // ---------- mani 3D ----------
  const H3 = { loading: null, block: null };
  const H3_WHY = {
    file: 'Aperta come file, la pagina non mostra le mani in 3D: guarda le dita sulla tastiera disegnata.',
    motion: 'Il sistema chiede meno animazioni: le dita giuste sono colorate sulla tastiera disegnata.',
    webgl: 'Questo browser non disegna la grafica 3D: le dita giuste sono colorate sulla tastiera disegnata.',
    error: 'Le mani 3D non si sono caricate: le dita giuste sono colorate sulla tastiera disegnata.',
    slow: 'Le mani 3D erano troppo lente su questo computer: restano le dita colorate sulla tastiera disegnata.',
    off: 'Mani 3D spente: le dita giuste sono colorate sulla tastiera disegnata.',
  };
  function webglOk() {
    try {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return false;
      const lose = gl.getExtension('WEBGL_lose_context');
      if (lose) lose.loseContext();
      return true;
    } catch (e) { return false; }
  }
  function handsBlock() {
    const force = window.DD_HANDS_FORCE;
    if (force === '2d') return 'off';
    if (force !== '3d' && !store.data.hands) return 'off';
    if (location.protocol === 'file:') return 'file';
    if (force !== '3d' && reducedMotion()) return 'motion';
    if (!webglOk()) return 'webgl';
    return null;
  }
  function renderHandsState() {
    const on = !!hands;
    document.body.dataset.hands = on ? '3d' : H3.loading ? 'loading' : '2d';
    $('stage-why').textContent = on ? '' : H3.loading ? 'Mani 3D in arrivo…' : (H3_WHY[H3.block] || '');
    $('btn-hands').setAttribute('aria-pressed', String(store.data.hands && H3.block !== 'off' ? true : !!hands));
    $('btn-demo').disabled = !on;
  }
  function ensureHands() {
    if (hands || H3.loading) { renderHandsState(); return; }
    H3.block = handsBlock();
    if (H3.block) { renderHandsState(); return; }
    H3.loading = (async () => {
      try {
        if (!D.HandsSc) await import(new URL('js/scorciatoie/mani.js', document.baseURI).href);
        const h = await D.HandsSc.create($('hands3d'), {
          layoutId: S.layout, platform: S.platform, log: [], clock: () => null, mode: 'specchio',
          onSlow: () => { H3.block = 'slow'; unmountHands(); }, guardFps: !window.DD_HANDS_NO_GUARD,
        });
        if (handsBlock()) { h.destroy(); return; }
        h.setLayout(S.layout);
        h.setCharm(null);
        hands = h;
        if (S.view === 'play') guideHands(true);
      } catch (e) {
        console.warn('Mani 3D non disponibili:', e);
        H3.block = 'error';
      } finally {
        H3.loading = null;
        renderHandsState();
      }
    })();
    renderHandsState();
  }
  function unmountHands() { if (hands) { hands.destroy(); hands = null; } renderHandsState(); }
  $('btn-hands').addEventListener('click', () => {
    const on = !hands && !H3.loading;
    store.set({ hands: on });
    if (on) { H3.block = null; ensureHands(); } else { H3.block = 'off'; unmountHands(); }
  });
  $('btn-demo').addEventListener('click', () => {
    const st = S.session && S.session.step;
    if (!hands || !st || S.busy) return;
    if (!S.shown) reveal(true);               // la presa mostra la combinazione: la si vede anche scritta (ed è un aiuto)
    hands.chord(presses(st, true));
  });
  /** Pressioni per le mani 3D: { id: codice fisico, finger, f3, role }. */
  function presses(st, all) {
    const fs = D.fingersFor(D.comboFor(D.byId(st.id), S.platform), S.platform, S.layout);
    return fs.filter((f) => all || f).map((f) => ({ id: f.code, finger: f.finger, f3: f.f3, role: f.role }));
  }
  /** Le dita della presa si preparano sopra i tasti; nei passi simulati guidati le mani mostrano la presa da sole. */
  function guideHands(fresh) {
    if (!hands || !S.session || !S.session.step) return;
    const st = S.session.step;
    if (!S.shown) { hands.clearFx(); return; }
    const ps = presses(st, true);
    hands.suggest(ps, '');
    if (fresh && st.practice === 'sim' && st.pass === 1 && !reducedMotion()) setTimeout(() => { if (S.session && S.session.step === st && hands) hands.chord(ps); }, 450);
    const missing = ps.length - hands.resolvable(ps).length;
    $('stage-why').textContent = missing ? 'Frecce, Home e Fine non sono sulla tastiera 3D: guarda la tastiera disegnata qui sotto.' : '';
  }

  // ---------- avvio ----------
  renderTools();
  buildKeyboard();
  renderLevels();
  setView('levels');
  renderHandsState();
  window.DDScApp = { S, store, audio, get hands() { return hands; }, startLevel, renderStep, PROVA };
})();
