/* Interfaccia del gioco: mappa delle tappe, lezione, tastiera virtuale, statistiche. */
(function () {
  'use strict';
  const DD = window.DD;
  const STORE_KEY = 'dieciDita.v1';
  const $ = (id) => document.getElementById(id);
  // Versione di prova (?prova=1): tutto aperto, niente salvato. Senza parametro tutto resta come prima.
  const PROVA = new URLSearchParams(location.search).get('prova') === '1';

  // ---------- stato persistente ----------
  const defaults = { lang: 'it', layout: 'it', sound: true, stages: {}, keyErrors: {}, history: [] };
  let state = loadState();
  function loadState() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      return raw ? Object.assign({}, defaults, JSON.parse(raw)) : Object.assign({}, defaults);
    } catch { return Object.assign({}, defaults); }
  }
  function saveState() { if (PROVA) return; localStorage.setItem(STORE_KEY, JSON.stringify(state)); }
  function stageRecord(lang, id) {
    state.stages[lang] = state.stages[lang] || {};
    state.stages[lang][id] = state.stages[lang][id] || { stars: 0, bestWpm: 0, bestAcc: 0 };
    return state.stages[lang][id];
  }

  // ---------- stato di sessione ----------
  let layout = DD.LAYOUTS[state.layout];
  let curriculum = DD.getCurriculum(state.lang, layout);
  let stage = null;         // tappa corrente
  let exIndex = 0;          // esercizio corrente (0..2)
  let exStart = 0;          // primo studio suonato in questa lezione (prova: si può partire da qualsiasi)
  let exResults = [];       // risultati degli esercizi della tappa corrente
  let session = null;       // TypingSession
  let deadPending = false;  // tasto morto premuto, in attesa della lettera
  let timer = null;
  let keyEls = new Map();   // "row:col" -> elemento tasto
  let charEls = [];         // span dei caratteri del testo

  // ---------- audio (vedi music.js) ----------
  const M = DD.music;
  function safe(fn) { try { return fn(); } catch { return undefined; } }
  /** Info posizione del tasto che produce `ch`, per scegliere la nota. */
  function keyInfoFor(ch) {
    const steps = DD.keystrokesFor(layout, ch);
    if (!steps) return null;
    const s = steps[steps.length - 1];
    const row = layout.rows[s.row];
    let colIndex = 0;
    for (let c = 0; c < s.col; c++) if (!row[c].mod) colIndex++;
    return { key: s.key, row: s.row, colIndex };
  }
  let melody = [];   // grado per ogni carattere dell'esercizio (modalità melodia per parola)
  let tune = null;   // melodia famosa dell'esercizio (modalità brano)
  let comp = null;   // composizione dell'esercizio (modalità groove): accordo e nota per ogni carattere
  /** Suona la nota del carattere in posizione `pos` e ritorna l'altezza per il pentagramma (null = pausa). */
  function playNote(ch, pos) {
    const mode = soundMode();
    if (mode === 'groove' || mode === 'band') {
      // la base segue il testo: entrando in una nuova battuta cambia accordo
      if (state.sound) safe(() => M.groove.setChord(comp.chords[pos]));
      const semi = comp.semis[pos];
      if (semi === null || semi === undefined) { if (state.sound) safe(() => M.groove.breath()); return null; }
      hitTimes.push(performance.now());
      if (hitTimes.length > 64) hitTimes.shift();
      if (state.sound) { if (bpmAuto()) safe(() => M.groove.followKeystroke()); safe(() => M.groove.play(semi)); }
      return Math.round(semi / 2) + 7;
    }
    if (mode === 'tune') {
      const s = tune.semis[pos];
      if (s === null || s === undefined) { if (state.sound) safe(() => M.noteDegree(M.TONIC - 5, true)); return null; }
      if (state.sound) safe(() => M.noteSemi(s));
      return Math.round(s / 2) + 7; // altezza sul pentagramma
    }
    if (mode === 'letter') {
      const info = keyInfoFor(ch);
      return state.sound ? safe(() => M.note(info)) : M.degreeFor(info);
    }
    const d = melody[pos];
    if (d === null || d === undefined) { if (state.sound) safe(() => M.noteDegree(M.TONIC - 5, true)); return null; } // spazio: respiro
    if (state.sound) safe(() => M.noteDegree(d));
    return d;
  }
  const playWrong = () => { if (state.sound) safe(() => M.stonatura()); };
  const soundMode = () => state.soundMode || 'band';
  const isGroove = () => soundMode() === 'groove' || soundMode() === 'band';   // motore a strati, con oscillatori (groove) o strumenti veri (band)
  /** BPM del groove per la tappa corrente (le lezioni salgono piano; la scrittura libera è a metà strada). */
  function currentBpm() { return M.bpmFor(stage ? (stage.customText ? 10 : stage.index) : 0, state.bpmOffset || 0); }
  const bpmAuto = () => state.bpmAuto === true;   // sperimentale: inseguimento del tempo; default tempo fisso + intensità a strati
  let hitTimes = [];   // istanti dei tasti giusti (ms) per misurare l'intensità
  /** Intensità della base dagli ultimi 3 secondi di digitazione; si applica a inizio battuta. */
  function updateIntensity() {
    const now = performance.now();
    hitTimes = hitTimes.filter((t) => now - t < 3000);
    const rate = hitTimes.length / 3;
    const recentAcc = session && session.keystrokes > 0 ? (session.pos / session.keystrokes) * 100 : 100;
    const L = M.groove.setIntensityFromRate(rate, recentAcc);
    const bars = $('intensity').children;
    for (let i = 0; i < bars.length; i++) bars[i].classList.toggle('on', i < L);
  }
  function onBeat(beat, level) {
    const cur = document.querySelector('#text-box .ch.cur');
    if (cur) { cur.classList.remove('beat'); void cur.offsetWidth; cur.classList.add('beat'); }
    const key = document.querySelector('#keyboard .key.next');
    if (key) { key.classList.remove('beat'); void key.offsetWidth; key.classList.add('beat'); }
    const dot = $('beat-dot');
    dot.classList.toggle('strong', beat === 0);
    dot.classList.remove('pulse'); void dot.offsetWidth; dot.classList.add('pulse');
    $('intensity').dataset.level = level;
  }
  M.groove.onBeat = onBeat;
  const showNotation = () => isGroove() && !!state.notation;   // note sopra le lettere + pentagramma: opzionali (distraggono dallo Spartito)
  function syncGroove() {
    const on = isGroove() && state.sound !== false && stage && !$('view-lesson').classList.contains('hidden');
    M.groove.auto = bpmAuto();
    M.groove.kitOn = soundMode() === 'band';
    $('band-status').textContent = soundMode() === 'band' ? (DD.band ? (DD.band.ready ? '' : DD.band.status) : 'strumenti non disponibili') : '';
    if (on) {
      // in auto il tempo della lezione è solo il punto di partenza; poi comanda la digitazione
      if (M.groove.running) { if (!bpmAuto()) M.groove.setBpm(currentBpm()); }
      else safe(() => M.groove.start(currentBpm()));
    } else M.groove.stop();
    $('bpm-box').classList.toggle('hidden', !isGroove());
    renderBpm();
  }
  function renderBpm() {
    $('bpm-value').textContent = M.groove.running ? M.groove.bpm : currentBpm();
    $('bpm-mode').textContent = bpmAuto() ? 'segue te' : 'fisso';
    $('bpm-auto').classList.toggle('on', bpmAuto());
  }
  const playArpeggio = () => { if (state.sound) safe(() => M.arpeggio()); };
  const playCadenza = () => { if (state.sound) safe(() => M.cadenza()); };

  // ---------- pentagramma: le note suonate scorrono sotto il testo ----------
  const STAVE_MAX = 36;
  function staveClear() { $('stave').querySelectorAll('.n').forEach((n) => n.remove()); }
  function staveAdd(degree, wrong) {
    const st = $('stave');
    const n = document.createElement('span');
    n.className = 'n' + (wrong ? ' wrong' : '');
    n.textContent = wrong ? '♭' : '♪';
    const d = Math.max(0, Math.min(16, degree));
    n.style.bottom = `${8 + d * 4}px`;
    st.appendChild(n);
    const all = st.querySelectorAll('.n');
    if (all.length > STAVE_MAX) all[0].remove();
  }

  // ---------- toast ----------
  let toastTimer = null;
  function toast(msg) {
    const t = $('toast');
    t.textContent = msg; t.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.add('hidden'), 2500);
  }

  // ---------- viste ----------
  function showView(id) {
    ['view-map', 'view-lesson', 'view-stats'].forEach((v) => $(v).classList.toggle('hidden', v !== id));
    $('result').classList.add('hidden');
    if (id !== 'view-lesson') { stopTimer(); M.groove.stop(); }
  }

  // ---------- mappa ----------
  function isUnlocked(i) {
    if (PROVA) return true;
    if (i === 0 || curriculum[i].free) return true;
    const prev = state.stages[state.lang]?.[curriculum[i - 1].id];
    return !!(prev && prev.stars > 0);
  }
  function starsText(n) { return '♪'.repeat(n) + '·'.repeat(3 - n); }
  const EX_NAMES = { drill: 'Scale', words: 'Arpeggi', mix: 'Scale e arpeggi', caps: 'Accordi (maiuscole)', acc: 'Ornamenti (accenti)', punct: 'Pause e respiri', digits: 'Battute (numeri)', sent: 'Brano', text: 'Concerto', free: 'La tua frase' };

  function renderMap() {
    const grid = $('stage-grid');
    grid.innerHTML = '';
    curriculum.forEach((s, i) => {
      const rec = state.stages[state.lang]?.[s.id];
      if (PROVA) { grid.appendChild(provaCard(s, i, rec)); return; }
      const unlocked = isUnlocked(i);
      const card = document.createElement('div');
      card.className = 'stage-card' + (unlocked ? '' : ' locked');
      card.innerHTML = `
        <div class="num">Lezione ${i + 1}${unlocked ? '' : ' 🔒'}</div>
        <div class="title">${s.title}</div>
        <div class="keys">${s.newChars ? escapeHtml(s.newChars.split('').join(' ')) : (s.free ? '∞' : 'Aa')}</div>
        <div class="stars">${starsText(rec?.stars || 0)}</div>
        <div class="best">${rec?.bestWpm ? `record ${rec.bestWpm} pm · ${rec.bestAcc}%` : 'mai suonata'}</div>`;
      if (unlocked) card.addEventListener('click', () => startStage(i));
      grid.appendChild(card);
    });
  }
  /** Prova: scheda con un pulsante per la lezione e uno per ogni studio, tutti aperti. */
  function provaCard(s, i, rec) {
    const card = document.createElement('div');
    card.className = 'stage-card prova';
    card.innerHTML = `
      <button class="prova-open" data-stage="${i}">
        <span class="num">Lezione ${i + 1}</span>
        <span class="title">${s.title}</span>
        <span class="keys">${s.newChars ? escapeHtml(s.newChars.split('').join(' ')) : (s.free ? '∞' : 'Aa')}</span>
      </button>
      <div class="stars" aria-label="note salvate: ${rec?.stars || 0} su 3">${starsText(rec?.stars || 0)}</div>
      <div class="prova-studies" role="group" aria-label="Studi della lezione ${i + 1}"><span class="lbl" aria-hidden="true">Studio</span>${
        s.exercises.map((t, k) => `<button class="small" data-stage="${i}" data-ex="${k}" title="${EX_NAMES[t] || t}" aria-label="Lezione ${i + 1}, studio ${k + 1}: ${EX_NAMES[t] || t}">${k + 1}</button>`).join('')}</div>`;
    card.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => startStage(+b.dataset.stage, +(b.dataset.ex || 0))));
    return card;
  }
  function escapeHtml(s) { return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

  // ---------- tastiera virtuale ----------
  function buildKeyboard(container, lay, opts = {}) {
    container.innerHTML = '';
    const map = new Map();
    lay.rows.forEach((row, r) => {
      const rowEl = document.createElement('div');
      rowEl.className = 'krow';
      row.forEach((key, c) => {
        const el = document.createElement('div');
        el.className = `key f-${key.f}` + (key.mod ? ' mod' : '');
        el.style.flexGrow = key.w;
        if (key.mod) {
          el.textContent = key.label;
        } else {
          const base = key.label || key.k;
          el.innerHTML = `<span class="shifted">${key.s !== key.k && key.s !== key.k.toUpperCase() ? escapeHtml(key.s) : ''}</span><span class="base">${escapeHtml(base)}</span>`;
          if (lay.homeRow.includes(key.k) && key.k !== ' ') el.classList.add('home');
          if (opts.learned && !opts.learned.has(key.k) && !opts.learned.has(key.s) && key.k !== ' ') el.classList.add('unlearned');
        }
        rowEl.appendChild(el);
        map.set(`${r}:${c}`, el);
      });
      container.appendChild(rowEl);
    });
    return map;
  }

  function findModKey(lay, label, side) {
    for (let r = 0; r < lay.rows.length; r++) {
      for (let c = 0; c < lay.rows[r].length; c++) {
        const k = lay.rows[r][c];
        if (k.mod && k.label === label && k.f[0] === side) return `${r}:${c}`;
      }
    }
    return null;
  }

  function clearHighlights() {
    keyEls.forEach((el) => el.classList.remove('next', 'next-shift'));
    document.querySelectorAll('#hands .finger').forEach((f) => f.classList.remove('active', 'shift'));
  }

  /** Evidenzia il prossimo tasto da premere (e lo shift se serve) + il dito. */
  function highlightNext() {
    clearHighlights();
    const hintEl = $('next-hint');
    if (!session || session.done) { hintEl.innerHTML = ''; return; }
    const ch = session.expected;
    const steps = DD.keystrokesFor(layout, ch);
    if (!steps) { hintEl.textContent = `Carattere "${ch}" non disponibile su questa tastiera`; return; }
    const stepIdx = deadPending && steps.length > 1 ? 1 : 0;
    const step = steps[stepIdx];
    const el = keyEls.get(`${step.row}:${step.col}`);
    if (el) el.classList.add('next');
    const fingerEl = document.querySelector(`#hands .finger.f-${step.finger}`);
    if (fingerEl) fingerEl.classList.add('active');
    let shiftHtml = '';
    if (step.shift) {
      const sf = DD.shiftFingerFor(step.finger);
      const shiftKey = findModKey(layout, '⇧', sf[0]);
      if (shiftKey) keyEls.get(shiftKey)?.classList.add('next-shift');
      document.querySelector(`#hands .finger.f-${sf}`)?.classList.add('shift');
      shiftHtml = ` + <b>⇧ Shift</b> (${DD.FINGER_NAMES[sf]})`;
    }
    const label = ch === ' ' ? 'spazio' : ch;
    const seq = steps.length > 1
      ? `premi <b>${escapeHtml(steps[0].key.k)}</b> poi <b>${escapeHtml(steps[1].char === ' ' ? 'spazio' : steps[1].char)}</b>`
      : '';
    const color = getComputedStyle(document.documentElement).getPropertyValue(`--f-${step.finger}`).trim();
    hintEl.innerHTML = `<div class="now">Prossima nota: <b>${escapeHtml(label)}</b> → <span class="finger" style="background:${color}">${DD.FINGER_NAMES[step.finger]}</span>${shiftHtml}` +
      (seq ? ` <span class="hint">(${seq}${deadPending ? ' — ora la lettera' : ''})</span>` : '') + '</div>' +
      lookaheadHtml();
  }

  const FINGER_SHORT = { lp: 'mignolo sx', lr: 'anulare sx', lm: 'medio sx', li: 'indice sx', ri: 'indice dx', rm: 'medio dx', rr: 'anulare dx', rp: 'mignolo dx', th: 'pollice' };
  const LOOKAHEAD = 6;
  /** Anteprima delle prossime lettere con il dito: allena a guardare avanti. */
  function lookaheadHtml() {
    const chips = [];
    for (let i = session.pos + 1; i < Math.min(session.text.length, session.pos + 1 + LOOKAHEAD); i++) {
      const ch = session.text[i];
      const steps = DD.keystrokesFor(layout, ch);
      const f = steps ? steps[steps.length - 1].finger : 'th';
      const shift = steps ? steps.some((s) => s.shift) : false;
      const color = getComputedStyle(document.documentElement).getPropertyValue(`--f-${f}`).trim();
      chips.push(`<span class="la" style="--c:${color}"><b>${ch === ' ' ? '␣' : escapeHtml(ch)}</b><small>${FINGER_SHORT[f]}${shift ? ' +⇧' : ''}</small></span>`);
    }
    return chips.length ? `<div class="lookahead"><span class="lbl">poi:</span>${chips.join('')}</div>` : '';
  }

  // ---------- mani (SVG) ----------
  function buildHands() {
    const c = $('hands');
    c.innerHTML = '';
    const make = (side) => {
      const ids = side === 'l' ? ['lp', 'lr', 'lm', 'li', 'th'] : ['th', 'ri', 'rm', 'rr', 'rp'];
      const xs = side === 'l' ? [20, 48, 76, 104, 140] : [30, 66, 94, 122, 150];
      const hs = side === 'l' ? [60, 85, 95, 80, 40] : [40, 80, 95, 85, 60];
      const ys = side === 'l' ? [50, 25, 15, 30, 85] : [85, 30, 15, 25, 50];
      let svg = `<svg viewBox="0 0 170 150"><path class="palm" d="M ${side === 'l' ? 12 : 28} 100 q 0 45 60 45 h 40 q 60 0 60 -45 v -20 h -160 z"/>`;
      ids.forEach((id, i) => {
        const thumb = id === 'th';
        svg += `<rect class="finger f-${id}" x="${xs[i] - (thumb ? 10 : 11)}" y="${ys[i]}" width="${thumb ? 24 : 22}" height="${hs[i]}" rx="11" ${thumb ? `transform="rotate(${side === 'l' ? -35 : 35} ${xs[i]} ${ys[i] + 20})"` : ''}/>`;
      });
      return svg + '</svg>';
    };
    c.innerHTML = make('l') + make('r');
  }

  // ---------- lezione ----------
  /** Frequenze della "canzone" di un testo nella modalità suono corrente (null = pausa), per l'anteprima. */
  function textToFreqs(text, pick) {
    const mode = soundMode();
    const chars = Array.from(text);
    if (mode === 'tune') return M.tuneForText(text, pick).semis.map((s) => (s === null ? null : M.semiToFreq(s)));
    if (mode === 'melody') return M.melodyForText(text).map((d) => (d === null ? null : M.degreeToFreq(d)));
    return chars.map((ch) => (ch === ' ' ? null : M.degreeToFreq(M.degreeFor(keyInfoFor(ch)))));
  }
  function listen(text, pick) {
    let secs;
    if (isGroove()) {
      // anteprima con accordi e basso al tempo della lezione (la base dal vivo si ferma intanto)
      M.groove.stop();
      const bpm = stage ? currentBpm() : M.bpmFor(10, state.bpmOffset || 0);
      secs = safe(() => M.previewComposition(M.composeFor(text), bpm)) || 0;
      if (stage) setTimeout(syncGroove, secs * 1000 + 300);
    } else {
      secs = safe(() => M.playSequence(textToFreqs(text, pick))) || 0;
    }
    toast(`🔊 Ascolto (${Math.round(secs)} s)`);
  }

  /** Scrittura libera: una frase scelta da chi gioca diventa uno studio singolo. */
  function startCustom(text) {
    const all = DD.producibleChars(layout);
    stage = { index: -1, id: 'free', title: 'Scrittura libera', hint: 'La tua frase. Nessun vincolo: ascolta come suona.',
      learned: Array.from(all).join(''), exercises: ['free'], free: true, thresholds: curriculum[curriculum.length - 1].thresholds, customText: text };
    exIndex = 0;
    exStart = 0;
    exResults = [];
    showView('view-lesson');
    $('lesson-title').textContent = '✍️ Scrittura libera';
    $('lesson-hint').textContent = stage.hint;
    keyEls = buildKeyboard($('keyboard'), layout, { learned: new Set(stage.learned + ' ') });
    buildHands();
    startExercise();
  }

  function startStage(i, ex = 0) {
    stage = curriculum[i];
    exIndex = Math.max(0, Math.min(stage.exercises.length - 1, ex));
    exStart = exIndex;
    exResults = [];
    showView('view-lesson');
    $('lesson-title').textContent = `Lezione ${i + 1}: ${stage.title}`;
    $('lesson-hint').textContent = stage.hint;
    keyEls = buildKeyboard($('keyboard'), layout, { learned: new Set(stage.learned + stage.learned.toUpperCase() + ' ') });
    buildHands();
    startExercise();
  }

  function startExercise() {
    const ex = stage.customText ? { type: 'free', text: stage.customText } : DD.generateExercise(stage, exIndex, state.lang, layout);
    session = new DD.TypingSession(ex.text);
    melody = M.melodyForText(ex.text);
    tune = M.tuneForText(ex.text, stage.customText ? undefined : stage.index * 3 + exIndex);
    comp = M.composeFor(ex.text);
    M.groove.chord = 0; M.groove.chordDirty = false; M.groove.resetFollow();
    hitTimes = []; M.groove.targetLevel = 0; M.groove.level = 0;
    deadPending = false;
    const tuneLabel = soundMode() === 'tune' && state.sound !== false ? ` · 🎵 ${tune.title}` : '';
    syncGroove();
    $('ex-name').textContent = `Studio ${exIndex + 1} di ${stage.exercises.length}: ${EX_NAMES[ex.type] || ex.type}${tuneLabel}`;
    renderProvaNav();
    staveClear();
    renderText();
    renderProgress();
    updateLiveStats();
    highlightNext();
    $('result').classList.add('hidden');
    focusCatcher();
    stopTimer();
    timer = setInterval(updateLiveStats, 250);
  }

  function renderText() {
    const box = $('text-box');
    box.innerHTML = '';
    charEls = session.text.map((ch, i) => {
      const s = document.createElement('span');
      s.className = 'ch pending' + (ch === ' ' ? ' space' : '');
      s.textContent = ch;
      if (showNotation() && comp.names[i]) s.dataset.note = comp.names[i];
      if (showNotation() && i % M.CHARS_PER_BAR === 0 && i > 0) s.classList.add('bar');
      box.appendChild(s);
      return s;
    });
    box.classList.toggle('with-notes', showNotation());
    $('stave').classList.toggle('hidden', isGroove() && !showNotation());
    paintCursor();
    staveRenderPlan();
  }

  /** Pentagramma: in groove mostra tutta la melodia composta in grigio; le note si accendono quando le suoni. */
  let staveEls = [];
  function staveRenderPlan() {
    staveClear();
    staveEls = [];
    if (!showNotation()) return;
    const st = $('stave');
    comp.semis.forEach((semi, i) => {
      const n = document.createElement('span');
      n.className = 'n plan' + (i % M.CHARS_PER_BAR === 0 && i > 0 ? ' bar' : '');
      if (semi === null) { n.classList.add('rest'); n.textContent = '𝐾'; n.style.bottom = '30px'; }
      else { n.textContent = '♪'; n.style.bottom = `${8 + (Math.round(semi / 2) + 7) * 4}px`; n.title = comp.names[i]; }
      st.appendChild(n);
      staveEls.push(n);
    });
  }
  function staveMark(pos, wrong) {
    const n = staveEls[pos];
    if (!n) return;
    n.classList.toggle('miss', !!wrong);
    if (!wrong) { n.classList.remove('plan'); n.classList.add('hit'); }
    n.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
  }

  function paintCursor() {
    const p = session.pos;
    charEls.forEach((el, i) => {
      el.classList.remove('cur', 'wrong');
      if (i < p) { el.classList.add('done'); el.classList.remove('pending'); if (session.errorAtPos.has(i)) el.classList.add('err'); }
      else if (i === p) { el.classList.add('cur'); el.classList.remove('pending'); }
    });
    if (charEls[p]) charEls[p].scrollIntoView({ block: 'nearest' });
  }

  function renderProgress() {
    const el = $('lesson-progress');
    el.innerHTML = '';
    stage.exercises.forEach((_, i) => {
      const s = document.createElement('span');
      if (i < exIndex && i >= exStart) s.classList.add('done');
      if (i === exIndex) s.classList.add('cur');
      el.appendChild(s);
    });
  }

  /** Prova: selettore della lezione e pulsanti degli studi sopra lo spartito. */
  function renderProvaNav() {
    $('prova-nav').classList.toggle('hidden', !PROVA || !!stage.customText);
    if (!PROVA || stage.customText) return;
    const sel = $('prova-stage');
    sel.innerHTML = curriculum.map((s, i) => `<option value="${i}">${i + 1}. ${escapeHtml(s.title)}</option>`).join('');
    sel.value = String(stage.index);
    const box = $('prova-studies');
    box.innerHTML = '';
    stage.exercises.forEach((t, k) => {
      const b = document.createElement('button');
      b.className = 'small';
      b.textContent = `${k + 1} · ${EX_NAMES[t] || t}`;
      b.setAttribute('aria-pressed', String(k === exIndex));
      b.addEventListener('click', () => { exResults = []; exIndex = k; exStart = k; startExercise(); });
      box.appendChild(b);
    });
  }

  function updateLiveStats() {
    if (isGroove()) { renderBpm(); updateIntensity(); }
    if (!session) return;
    const st = session.stats();
    $('st-wpm').textContent = Math.round(st.wpm);
    $('st-acc').textContent = Math.round(st.accuracy);
    $('st-err').textContent = st.errors;
    $('st-time').textContent = Math.round(st.elapsedMs / 1000);
  }

  function stopTimer() { if (timer) { clearInterval(timer); timer = null; } }

  function focusCatcher() {
    const c = $('catcher');
    c.value = '';
    c.focus({ preventScroll: true });
  }

  /** Gestisce un carattere digitato dall'utente. */
  function handleChar(ch) {
    if (!session || session.done) return;
    if (ch === '\n' || ch === '\r' || ch === '\t') return;
    const res = session.input(ch);
    deadPending = false;
    if (res.ok) {
      const deg = playNote(ch, session.pos - 1);
      if (isGroove()) staveMark(session.pos - 1, false);
      else if (deg !== null) staveAdd(deg, false);
      paintCursor();
    } else {
      playWrong();
      if (isGroove()) staveMark(session.pos, true); else staveAdd(0, true);
      const cur = charEls[session.pos];
      if (cur) cur.classList.add('wrong');
      const box = $('text-box');
      box.classList.remove('shake'); void box.offsetWidth; box.classList.add('shake');
      if (!PROVA) state.keyErrors[session.expected] = (state.keyErrors[session.expected] || 0) + 1;
    }
    updateLiveStats();
    highlightNext();
    if (res.done) finishExercise();
  }

  function finishExercise() {
    stopTimer();
    const st = session.stats();
    exResults.push(st);
    if (PROVA) return finishProva(st);
    state.history.unshift({ t: Date.now(), lang: state.lang, stage: stage.id, wpm: st.wpm, acc: st.accuracy, ms: st.elapsedMs });
    state.history = state.history.slice(0, 200);

    const isLast = exIndex >= stage.exercises.length - 1;
    let stars = DD.starsFor(stage, st.accuracy, st.wpm);
    let msg = '';
    if (isLast) {
      const avgAcc = exResults.reduce((a, r) => a + r.accuracy, 0) / exResults.length;
      const avgWpm = exResults.reduce((a, r) => a + r.wpm, 0) / exResults.length;
      stars = DD.starsFor(stage, avgAcc, avgWpm);
      const rec = stageRecord(state.lang, stage.id);
      rec.stars = Math.max(rec.stars, stars);
      rec.bestWpm = Math.max(rec.bestWpm, Math.round(avgWpm));
      rec.bestAcc = Math.max(rec.bestAcc, Math.round(avgAcc));
      if (stars > 0) {
        msg = `Lezione superata con intonazione media ${Math.round(avgAcc)}% e tempo ${Math.round(avgWpm)} parole/min. ` +
          (stars < 3 ? `Per ${stars + 1} note: almeno ${stars === 1 ? stage.thresholds.wpm2 : stage.thresholds.wpm3} parole/min.` : 'Da concerto!');
        playCadenza();
      } else {
        msg = `Intonazione media ${Math.round(avgAcc)}%: serve almeno ${stage.thresholds.acc}% per superare la lezione. Suona più lento, il tempo arriva da solo.`;
      }
      $('res-title').textContent = stars > 0 ? '🎶 Lezione completata!' : 'Lezione da ripetere';
      $('btn-next').textContent = stars > 0 && stage.index < curriculum.length - 1 ? 'Prossima lezione →' : 'Repertorio';
    } else {
      msg = st.accuracy >= stage.thresholds.acc ? 'Bene! Continua così.' : `Attenzione all'intonazione: obiettivo ${stage.thresholds.acc}%.`;
      $('res-title').textContent = `Studio ${exIndex + 1} di ${stage.exercises.length} eseguito`;
      $('btn-next').textContent = 'Avanti →';
      if (st.accuracy >= stage.thresholds.acc) playArpeggio();
    }
    saveState();
    $('res-stars').textContent = starsText(stars);
    $('res-wpm').textContent = Math.round(st.wpm);
    $('res-acc').textContent = Math.round(st.accuracy);
    $('res-err').textContent = st.errors;
    $('res-msg').textContent = msg;
    $('result').classList.remove('hidden');
    $('btn-next').focus();
  }

  /** Prova: risultato dello studio senza note, record, diario né salvataggio. */
  function finishProva(st) {
    const isLast = exIndex >= stage.exercises.length - 1;
    const hasNext = !stage.customText && stage.index < curriculum.length - 1;
    $('res-title').textContent = `Studio ${exIndex + 1} di ${stage.exercises.length} eseguito (prova)`;
    $('btn-next').textContent = !isLast ? 'Studio successivo →' : hasNext ? 'Lezione successiva →' : 'Repertorio';
    $('res-stars').textContent = '';
    $('res-wpm').textContent = Math.round(st.wpm);
    $('res-acc').textContent = Math.round(st.accuracy);
    $('res-err').textContent = st.errors;
    $('res-msg').textContent = 'Versione di prova: questo risultato non viene salvato e non sblocca niente.';
    $('result').classList.remove('hidden');
    $('btn-next').focus();
  }

  function nextStep() {
    const isLast = exIndex >= stage.exercises.length - 1;
    if (PROVA && isLast && !stage.customText && stage.index < curriculum.length - 1) { startStage(stage.index + 1); return; }
    if (!isLast) { exIndex++; startExercise(); return; }
    const rec = state.stages[state.lang]?.[stage.id];
    if (!stage.customText && rec?.stars > 0 && stage.index < curriculum.length - 1 && isUnlocked(stage.index + 1)) startStage(stage.index + 1);
    else { renderMap(); showView('view-map'); }
  }

  // ---------- statistiche ----------
  function renderStats() {
    const h = state.history;
    $('tot-sessions').textContent = h.length;
    $('tot-best').textContent = h.length ? Math.round(Math.max(...h.map((r) => r.wpm))) : 0;
    const last = h.slice(0, 10);
    $('tot-avg').textContent = last.length ? Math.round(last.reduce((a, r) => a + r.wpm, 0) / last.length) : 0;
    $('tot-time').textContent = Math.round(h.reduce((a, r) => a + (r.ms || 0), 0) / 60000);
    const map = buildKeyboard($('heat-keyboard'), layout);
    const max = Math.max(1, ...Object.values(state.keyErrors));
    layout.rows.forEach((row, r) => row.forEach((key, c) => {
      if (key.mod) return;
      const n = (state.keyErrors[key.k] || 0) + (key.s !== key.k ? (state.keyErrors[key.s] || 0) : 0);
      if (!n) return;
      const lvl = Math.min(4, Math.ceil((n / max) * 4));
      const el = map.get(`${r}:${c}`);
      el.classList.add(`h${lvl}`);
      el.insertAdjacentHTML('beforeend', `<span class="count">${n}</span>`);
    }));
    const tb = $('history').querySelector('tbody');
    tb.innerHTML = '';
    h.slice(0, 20).forEach((r) => {
      const d = new Date(r.t);
      const title = DD.STAGES.find((s) => s.id === r.stage)?.title || r.stage;
      tb.insertAdjacentHTML('beforeend', `<tr><td>${d.toLocaleDateString('it-IT')} ${d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}</td><td>${r.lang.toUpperCase()}</td><td>${title}</td><td>${Math.round(r.wpm)}</td><td>${Math.round(r.acc)}%</td></tr>`);
    });
  }

  // ---------- input ----------
  const catcher = $('catcher');
  catcher.addEventListener('input', () => {
    const v = catcher.value;
    catcher.value = '';
    for (const ch of v) handleChar(ch);
  });
  catcher.addEventListener('keydown', (e) => {
    if (e.key === 'Dead') { deadPending = true; highlightNext(); return; }
    if (e.key === 'Escape') { renderMap(); showView('view-map'); return; }
    if (e.key === 'Tab' && !PROVA) e.preventDefault();   // in prova Tab porta ai selettori di lezione e studio
    // Rilevamento automatico del layout fisico dal tasto a destra della L.
    if (e.code === 'Semicolon' && !e.ctrlKey && !e.altKey) {
      const detected = e.key === 'ò' || e.key === 'ç' ? 'it' : (e.key === ';' || e.key === ':' ? 'us' : null);
      if (detected && detected !== state.layout) { setLayout(detected); toast(`Tastiera rilevata: ${DD.LAYOUTS[detected].name}`); }
    }
    if (e.code === 'Quote' && !e.ctrlKey && !e.altKey) {
      const detected = e.key === 'à' || e.key === '°' ? 'it' : (e.key === "'" || e.key === '"' || e.key === 'Dead' ? 'us' : null);
      if (detected && detected !== state.layout) { setLayout(detected); toast(`Tastiera rilevata: ${DD.LAYOUTS[detected].name}`); }
    }
  });
  catcher.addEventListener('blur', () => { $('text-box').classList.remove('focused'); });
  catcher.addEventListener('focus', () => { $('text-box').classList.add('focused'); });
  $('text-box').addEventListener('click', focusCatcher);
  $('text-box').addEventListener('focus', focusCatcher);
  document.addEventListener('keydown', (e) => {
    // Se la lezione è aperta ma il focus è altrove, riportalo sull'input.
    if (!$('view-lesson').classList.contains('hidden') && $('result').classList.contains('hidden') &&
        document.activeElement !== catcher && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey &&
        !(PROVA && document.activeElement && document.activeElement.closest('#prova-nav'))) {
      focusCatcher();
    }
  });

  // ---------- controlli ----------
  function setLayout(id) {
    state.layout = id;
    layout = DD.LAYOUTS[id];
    $('sel-layout').value = id;
    curriculum = DD.getCurriculum(state.lang, layout);
    saveState();
    if (stage) {
      // Riallinea la tappa corrente al nuovo layout (il mignolo cambia tasto) e ridisegna.
      stage = curriculum[stage.index];
      keyEls = buildKeyboard($('keyboard'), layout, { learned: new Set(stage.learned + stage.learned.toUpperCase() + ' ') });
      highlightNext();
    }
  }
  function setLang(id) {
    state.lang = id;
    curriculum = DD.getCurriculum(id, layout);
    saveState();
    renderMap();
    if (stage) { stage = curriculum[stage.index]; startExercise(); }
  }

  $('sel-lang').value = state.lang;
  $('sel-layout').value = state.layout;
  $('sel-lang').addEventListener('change', (e) => setLang(e.target.value));
  $('prova-stage').addEventListener('change', (e) => startStage(+e.target.value));
  $('sel-layout').addEventListener('change', (e) => setLayout(e.target.value));
  // Suono: melodia per parola (default), una nota fissa per lettera, oppure muto.
  $('sel-sound').value = state.sound === false ? 'off' : soundMode();
  $('sel-sound').addEventListener('change', (e) => {
    const v = e.target.value;
    state.sound = v !== 'off';
    if (v !== 'off') state.soundMode = v;
    saveState();
    if (stage) startExercise(); else syncGroove();
    focusCatcher();
  });
  function bpmManual(delta) {
    // da auto a manuale: si parte dal tempo attuale della base, non da quello della lezione
    if (bpmAuto()) { state.bpmAuto = false; state.bpmOffset = (M.groove.running ? M.groove.bpm : currentBpm()) - M.bpmFor(stage ? (stage.customText ? 10 : stage.index) : 0); }
    state.bpmOffset = (state.bpmOffset || 0) + delta;
    saveState(); syncGroove(); focusCatcher();
  }
  $('bpm-minus').addEventListener('click', () => bpmManual(-4));
  $('bpm-plus').addEventListener('click', () => bpmManual(4));
  $('bpm-auto').addEventListener('click', () => { state.bpmAuto = !bpmAuto(); if (bpmAuto()) state.bpmOffset = 0; saveState(); syncGroove(); focusCatcher(); });
  function applyKbHidden() {
    document.querySelector('.zone-instrument').classList.toggle('collapsed', !!state.hideKb);
    $('btn-hide-kb').textContent = state.hideKb ? 'Mostra' : 'Nascondi';
  }
  document.addEventListener('band-ready', () => { toast('🎹 Strumenti veri pronti: pianoforte, TR-808, basso'); if (stage) syncGroove(); });
  document.addEventListener('band-error', (e) => { toast('Strumenti non caricati: ' + e.detail); if (stage) syncGroove(); });
  $('btn-notation').addEventListener('click', () => { state.notation = !state.notation; saveState(); $('btn-notation').classList.toggle('on', !!state.notation); if (session) { renderText(); } focusCatcher(); });
  $('btn-notation').classList.toggle('on', !!state.notation);
  $('btn-hide-kb').addEventListener('click', () => { state.hideKb = !state.hideKb; saveState(); applyKbHidden(); focusCatcher(); });
  applyKbHidden();
  $('btn-music').addEventListener('click', async () => {
    if (isGroove()) {
      // nel groove il sottofondo è la base ritmica: il pulsante la silenzia o la riaccende
      M.groove.backing = M.groove.backing > 0 ? 0 : 1;
      $('btn-music').classList.toggle('on', M.groove.backing > 0);
      toast(M.groove.backing > 0 ? '🎵 Base ritmica accesa' : 'Base ritmica silenziata (le note dei tasti restano)');
      focusCatcher();
      return;
    }
    const what = await safe(() => M.toggleBackground());
    const on = M.backgroundOn();
    $('btn-music').classList.toggle('on', on);
    toast(on ? `🎵 ${what}` : 'Sottofondo spento');
  });
  $('btn-music').classList.toggle('on', isGroove());
  $('btn-stats').addEventListener('click', () => { renderStats(); showView('view-stats'); });
  $('btn-map').addEventListener('click', () => { stage = null; renderMap(); showView('view-map'); });
  $('btn-retry').addEventListener('click', () => { exResults.pop(); startExercise(); });
  $('btn-listen').addEventListener('click', () => listen(session.text.join(''), stage.customText ? undefined : stage.index * 3 + exIndex));
  const freeText = () => $('free-text').value.replace(/\s+/g, ' ').trim();
  $('free-listen').addEventListener('click', () => { const t = freeText(); if (t) listen(t); else toast('Scrivi prima una frase'); });
  $('free-play').addEventListener('click', () => { const t = freeText(); if (t) startCustom(t); else toast('Scrivi prima una frase'); });
  $('btn-next').addEventListener('click', nextStep);
  $('btn-reset').addEventListener('click', () => {
    if (confirm('Cancellare davvero tutti i progressi e le statistiche?')) {
      state = Object.assign({}, defaults, { lang: state.lang, layout: state.layout, sound: state.sound, soundMode: state.soundMode, hideKb: state.hideKb, onboarded: true, stages: {}, keyErrors: {}, history: [] });
      saveState(); renderStats(); toast('Progressi azzerati');
    }
  });

  // ---------- minicorso ----------
  const course = { step: 0, steps: document.querySelectorAll('#onboarding .step') };
  function courseShow(step) {
    course.step = Math.max(0, Math.min(course.steps.length - 1, step));
    course.steps.forEach((s, i) => s.classList.toggle('active', i === course.step));
    $('course-dots').innerHTML = Array.from(course.steps, (_, i) => `<span class="${i === course.step ? 'on' : ''}"></span>`).join('');
    $('course-prev').style.visibility = course.step === 0 ? 'hidden' : 'visible';
    $('course-next').textContent = course.step === course.steps.length - 1 ? '🎹 Inizia la Lezione 1' : 'Avanti →';
    $('onboarding').classList.remove('hidden');
    $('course-next').focus();
  }
  function courseClose(startLesson) {
    $('onboarding').classList.add('hidden');
    state.onboarded = true;
    saveState();
    if (startLesson) startStage(0);
  }
  $('course-next').addEventListener('click', () => (course.step === course.steps.length - 1 ? courseClose(true) : courseShow(course.step + 1)));
  $('course-prev').addEventListener('click', () => courseShow(course.step - 1));
  $('course-skip').addEventListener('click', () => courseClose(false));
  $('btn-help').addEventListener('click', () => courseShow(0));
  document.addEventListener('keydown', (e) => {
    if ($('onboarding').classList.contains('hidden')) return;
    if (e.key === 'ArrowRight' || e.key === 'Enter') $('course-next').click();
    if (e.key === 'ArrowLeft') courseShow(course.step - 1);
    if (e.key === 'Escape') courseClose(false);
  });

  if (PROVA) {
    document.body.classList.add('is-prova');
    document.title = 'Prova · ' + document.title;
    $('prova-banner').classList.remove('hidden');
    $('prova-entry').classList.add('hidden');
    $('btn-reset').classList.add('hidden');
    $('prova-stats-note').classList.remove('hidden');
    $('text-box').tabIndex = -1;   // Maiusc+Tab dall'area di battitura non rimbalza sullo spartito
  }
  renderMap();
  showView('view-map');
  if (!state.onboarded && !PROVA) courseShow(0);
})();
