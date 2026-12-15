/* Laboratorio "Duetto": interfaccia. Collega nucleo (core.js), suono (audio.js) e pagina (lab.html).
 * Tutto resta in memoria: niente localStorage, niente rete.
 */
(function () {
  'use strict';
  const L = window.DDLab;
  const $ = (id) => document.getElementById(id);
  const audio = new L.LabAudio();
  const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  // Versione di prova (?prova=1): ogni passo è raggiungibile subito, le modalità cambiano senza conferma.
  const PROVA = new URLSearchParams(location.search).get('prova') === '1';

  const S = {
    mode: 'duetto',
    run: null,
    review: null,        // proposta di ripasso per l'ultimo studio
    reviewRun: null,     // sessione di ripasso in corso (fuori dal confronto)
    reviewOutcome: null,
    results: {},         // modalità -> ultimo riepilogo
    favorite: null,
    lastSummary: null,
    called: new Set(),   // Duetto: inizi di frase già ascoltati nel passo
    hintShown: false,
    pendingMode: null,
    switchPaused: false,
    cadenceTimers: [],
    fx: [],              // gesti delle mani mostrati (per i test)
  };
  const confirmOpen = () => !$('switch-confirm').classList.contains('hidden');
  const active = () => S.reviewRun || S.run;

  // ---------- Tastiera ----------
  const keyEls = {};
  function buildKeyboard() {
    const kb = $('keyboard');
    kb.innerHTML = '';
    for (const row of L.KEY_ROWS) {
      const r = document.createElement('div');
      r.className = 'kb-row';
      for (const k of row) {
        const el = document.createElement('div');
        el.className = 'key' + (k.dim ? ' dim' : '') + (k.ch === ' ' ? ' space' : '');
        el.style.gridColumn = `span ${Math.round(k.w * 4)}`;
        const cap = document.createElement('span');
        cap.className = 'cap';
        cap.textContent = k.ch && k.ch !== ' ' ? k.ch.toUpperCase() : k.label;
        el.appendChild(cap);
        if (k.bump) { const b = document.createElement('i'); b.className = 'bump'; el.appendChild(b); }
        if (k.ch) {
          el.dataset.ch = k.ch;
          el.dataset.finger = k.finger;
          el.setAttribute('role', 'button');
          el.setAttribute('aria-label', k.ch === ' ' ? 'spazio' : k.ch);
          el.addEventListener('pointerdown', (e) => { e.preventDefault(); handleChar(k.ch); });
          keyEls[k.ch] = el;
        }
        r.appendChild(el);
      }
      kb.appendChild(r);
    }
  }

  // ---------- Mani ----------
  let hands = null;
  function buildHands() {
    hands = new L.Hands($('hands'), {
      fingerOf: L.fingerOf, fingerNames: L.FINGER_NAMES, label: $('finger'), keyFor: (ch) => keyEls[ch], log: S.fx,
      clock: () => (audio.ctx ? audio.ctx.currentTime : null),
    });
  }
  const handsShown = () => !$('hands').classList.contains('hidden');

  // ---------- Modalità ----------
  function selectMode(mode) {
    S.mode = mode;
    document.querySelectorAll('.mode').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.mode === mode)));
    document.body.dataset.mode = mode;
  }

  function requestMode(mode) {
    if (confirmOpen()) return;
    const r = active();
    if (mode === S.mode && !S.reviewRun) { if (r && r.begun && !r.done) focusCatcher(); return; }
    if (PROVA && r && r.begun && !r.done) {
      stopEverything();
      selectMode(mode);
      showIntro();
      say(`Ora sei in ${L.MODES[mode].name}. Scegli da quale passo partire.`);
      return;
    }
    if (r && r.begun && !r.done) {
      S.pendingMode = mode;
      S.switchPaused = r.state !== 'paused';
      if (S.switchPaused) pause('switch');
      $('switch-text').textContent = `Vuoi passare a ${L.MODES[mode].name}? Lo studio in corso riparte da capo.`;
      $('switch-yes').textContent = `Passa a ${L.MODES[mode].name}`;
      openConfirm();
      return;
    }
    stopEverything();
    selectMode(mode);
    showIntro();
  }

  // La conferma è modale: tutto il resto della pagina diventa inerte finché non si sceglie.
  function openConfirm() {
    $('switch-confirm').classList.remove('hidden');
    document.querySelector('.bar').inert = true;
    document.querySelector('main').inert = true;
    $('switch-yes').focus();
  }
  function closeConfirm() {
    $('switch-confirm').classList.add('hidden');
    document.querySelector('.bar').inert = false;
    document.querySelector('main').inert = false;
  }

  function confirmSwitch(yes) {
    if (!confirmOpen()) return;
    closeConfirm();
    const mode = S.pendingMode;
    S.pendingMode = null;
    if (yes) {
      stopEverything();
      selectMode(mode);
      showIntro();
      say(`Ora sei in ${L.MODES[mode].name}. Lo studio riparte da capo.`);
    } else if (S.switchPaused) {
      resume();
    } else {
      show('veil', true);   // era già in pausa: resta in pausa, con il velo
      $('btn-resume-veil').focus();
    }
    S.switchPaused = false;
  }

  // ---------- Viste ----------
  function show(id, on) { $(id).classList.toggle('hidden', !on); }

  function showIntro() {
    const m = L.MODES[S.mode];
    show('play', true); show('results', false);
    show('intro', true); show('sheet', false); show('veil', false); show('transport', false);
    $('intro-title').textContent = m.name;
    $('intro-about').textContent = m.about;
    show('audio-note', !audio.available);
    renderSteps(L.studySteps(0), -1);
    renderGuide(null);
    document.body.dataset.state = 'ready';
  }

  function renderSteps(steps, current, from = 0) {
    const ol = $('steps');
    ol.innerHTML = '';
    const jump = PROVA && !S.reviewRun;
    ol.classList.toggle('jump', jump);
    steps.forEach((s, i) => {
      const li = document.createElement('li');
      if (jump) {
        const b = document.createElement('button');
        b.className = 'step-jump';
        b.textContent = s.title;
        b.setAttribute('aria-label', `Vai al passo ${i + 1}: ${s.title}`);
        b.addEventListener('click', () => start({ startStep: i }));
        li.appendChild(b);
      } else li.textContent = s.title;
      if (i < current && i >= from) li.className = 'done';   // solo i passi suonati davvero in questa sessione
      if (i === current) { li.className = 'current'; li.setAttribute('aria-current', 'step'); }
      ol.appendChild(li);
    });
  }

  function renderSheet() {
    const r = active();
    const st = r.step;
    renderSteps(r.steps, r.done ? r.steps.length : r.stepIndex, r.startStep || 0);
    $('step-title').textContent = S.reviewRun ? st.title : `Passo ${r.stepIndex + 1} di ${r.steps.length}: ${st.title}`;
    $('step-tip').textContent = st.tip;
    const box = $('text');
    box.innerHTML = '';
    Array.from(st.text).forEach((c, i) => {
      const sp = document.createElement('span');
      sp.className = 'ch' + (c === ' ' ? ' sp' : '');
      sp.textContent = c === ' ' ? ' ' : c;
      sp.dataset.i = i;
      box.appendChild(sp);
    });
    box.classList.toggle('long', st.text.length > 18);
    renderCursor();
    renderGuide(r);
  }

  function renderCursor() {
    const r = active();
    const chars = $('text').children;
    for (let i = 0; i < chars.length; i++) {
      chars[i].classList.toggle('done', i < r.pos);
      const current = i === r.pos && !r.done;
      chars[i].classList.toggle('current', current);
      if (chars[i].classList.contains('sp')) chars[i].textContent = current ? '␣' : '\u00a0';
    }
    renderGuide(r);
  }

  function renderGuide(r, { hint = false } = {}) {
    const level = r && !r.done ? r.step.guide : -1;
    const g = level >= 0 ? L.guideOf(level) : L.guideOf(-1);
    // Durante l'esempio del Duetto il suggerimento tace: parlano le dita che suonano la frase.
    const listening = !!r && r.state === 'listening';
    const next = r && !r.done && !listening ? r.expected : null;
    const showNext = !!next && (g.next || hint);
    $('keyboard').classList.toggle('colors', g.colors);
    document.querySelectorAll('.key.is-next').forEach((k) => k.classList.remove('is-next'));
    if (showNext && keyEls[next]) keyEls[next].classList.add('is-next');
    $('hands').classList.toggle('hidden', !(g.hands || hint));
    if (!(listening && hands.label.dataset.kind === 'demo')) hands.suggest(showNext ? next : null);
  }

  function flashKey(ch, cls) {
    const el = keyEls[ch];
    if (!el) return;
    el.classList.remove('is-hit', 'is-wrong');
    void el.offsetWidth;
    el.classList.add(cls);
    setTimeout(() => el.classList.remove(cls), 360);
  }

  function say(msg) { $('status').textContent = msg; }

  function promptForInput(fallback) {
    if (active().expected !== ' ') return say(fallback);
    say(S.mode === 'duetto' ? 'Premi Spazio per ascoltare la prossima frase.' : 'Premi Spazio per continuare.');
  }

  // ---------- Studio ----------
  function start({ reviewSteps = null, startStep = 0 } = {}) {
    stopEverything();
    if (!audio.ensure()) show('audio-note', true);
    if (reviewSteps) {
      S.reviewRun = new L.LabRun({ mode: S.mode, steps: reviewSteps });
      S.reviewRun.begin();
    } else {
      S.run = new L.LabRun({ mode: S.mode, finalIndex: 0, startStep: PROVA ? startStep : 0 });
      S.run.begin();
      S.review = null; S.reviewOutcome = null;
    }
    S.called = new Set();
    S.hintShown = false;   // ogni sessione (anche un salto di passo) parte senza aiuti accesi
    show('play', true); show('results', false);
    show('intro', false); show('sheet', true); show('transport', true); show('veil', false);
    $('btn-replay').querySelector('span').textContent = 'Riascolta la frase';
    document.body.dataset.state = 'playing';
    renderSheet();
    if (S.mode === 'concerto') audio.startBacking();
    if (S.mode === 'improvvisazione') audio.startDrone();
    focusCatcher();
    say(active().step.tip);
    if (S.mode === 'duetto') callIfNeeded();
  }

  function chunkStarts(text) {
    const starts = []; let i = 0;
    for (const c of L.chunksOf(text)) { starts.push([i, c]); i += c.length; }
    return starts;
  }
  function currentChunk() {
    const r = active();
    let cur = null;
    for (const [i, c] of chunkStarts(r.step.text)) if (i <= r.pos) cur = [i, c];
    return cur;
  }

  /** Duetto: all'inizio di ogni parola si ascolta la frase prima di rispondere. */
  function callIfNeeded() {
    const r = active();
    if (!r || r.done || S.mode !== 'duetto') return;
    const [i, chunk] = currentChunk();
    const key = `${r.stepIndex}:${i}`;
    if (i !== r.pos || S.called.has(key)) return;
    S.called.add(key);
    playCall(i, chunk);
  }

  function playCall(i, chunk) {
    const r = active();
    const ph = L.phraseFor(chunk);
    if (!ph.notes.length) return;
    r.hold();
    document.body.dataset.state = 'listening';
    say(`Ascolta: «${chunk.trim()}»`);
    const spans = $('text').children;
    const g = L.guideOf(r.step.guide);
    hands.clearDemo();
    renderGuide(r);
    const letterIdx = Array.from(chunk).map((c, j) => [c, i + j]).filter(([c]) => L.keyPitch(c) !== null).map(([, j]) => j);
    audio.playPhrase(ph, {
      onNote: (k) => {
        const idx = letterIdx[k];
        if (spans[idx]) { spans[idx].classList.remove('call'); void spans[idx].offsetWidth; spans[idx].classList.add('call'); }
        if (g.hands) hands.demo(ph.notes[k].ch, { withKey: g.next });
      },
      onEnd: () => {
        if (r !== active() || r.done) return;
        r.release();
        hands.clearDemo();
        renderGuide(r);
        document.body.dataset.state = 'playing';
        promptForInput(`Tocca a te: «${chunk.trim()}»${chunk.endsWith(' ') ? ', poi premi Spazio.' : ''}`);
      },
    });
  }

  function replay() {
    const r = active();
    if (!r || r.done || r.state === 'paused') return;
    const [i, chunk] = currentChunk();
    audio.cancelPhrase();
    playCall(i, chunk);
    focusCatcher();
  }

  function handleChar(ch) {
    const r = active();
    if (!r || !r.begun || r.done || confirmOpen()) return;
    if (r.state === 'paused') { say('In pausa: premi Riprendi o Esc per continuare.'); return; }
    const wasListening = r.state === 'listening';
    if (wasListening) {
      audio.cancelPhrase();
      hands.clearDemo();
      document.body.dataset.state = 'playing';
    }
    const res = r.input(ch);
    // Uscita dall'ascolto senza avanzare (stonatura, maiuscola): torna subito la guida del passo.
    if (wasListening && res.result !== 'ok') renderGuide(r, { hint: S.hintShown });
    if (res.result === 'caps') {
      say(`Sembra attivo il blocco maiuscole: qui va «${res.expected}» minuscola.`);
      return;
    }
    if (res.result === 'error') {
      audio.error();
      flashKey(ch, 'is-wrong');
      const cur = $('text').children[r.pos];
      if (cur) { cur.classList.remove('wrong'); void cur.offsetWidth; cur.classList.add('wrong'); }
      const g = L.guideOf(r.step.guide);
      const want = res.expected === ' ' ? 'lo spazio' : `«${res.expected}»`;
      say(g.finger ? `Stonatura: qui va ${want}, ${L.withFinger(L.fingerOf(res.expected))}.` : `Stonatura: qui va ${want}.`);
      if (r.helpDue()) {
        r.useHelp();
        renderGuide(r, { hint: true });
        S.hintShown = true;
        say(`Ecco il tasto: ${want}, ${L.withFinger(L.fingerOf(res.expected))}.`);
      }
      return;
    }
    if (res.result !== 'ok') return;
    playKey(ch);
    flashKey(ch, 'is-hit');
    if (handsShown()) hands.tap(ch);
    S.hintShown = false;
    if (res.runDone) { finish(); return; }
    if (res.stepDone) {
      renderSheet();
      say(`Passo superato. Ora: ${r.step.title}. ${r.step.tip}`);
    } else {
      renderCursor();
      if (r.state === 'playing') {
        const previous = $('status').textContent;
        promptForInput(previous.startsWith('Tocca a te') ? previous : '');
      }
    }
    if (S.mode === 'duetto') callIfNeeded();
  }

  function playKey(ch) {
    if (ch === ' ') { audio.brush(); $('readout').textContent = ''; return; }
    let midi = L.keyPitch(ch);
    if (midi === null) return;
    if (S.mode === 'concerto') midi = L.snapToChord(midi, L.chordAt(audio.currentBar()));
    audio.note(midi, { vel: 0.62, row: L.rowOf(ch) });
    $('readout').textContent = L.noteName(midi);
  }

  // Guida leggera: se esiti, si accende il tasto
  setInterval(() => {
    const r = active();
    if (!r || r.state !== 'playing' || S.hintShown) return;
    if (r.step.guide !== 1) return;
    if (r.activeMs() - r._lastKeyActive > L.HESITATION_HINT_MS) {
      S.hintShown = true;
      renderGuide(r, { hint: true });
    }
  }, 200);

  function pause(reason) {
    const r = active();
    if (!r || r.state === 'paused' || r.done || !r.begun) return;
    hands.clearFx();
    if (r.state === 'listening') {
      audio.cancelPhrase();
      r.release();
      const [i] = currentChunk();
      S.called.delete(`${r.stepIndex}:${i}`);
      renderGuide(r, { hint: S.hintShown });   // a metà parola l'esempio non riparte: serve la guida
    }
    r.pause();
    audio.suspend();
    document.body.dataset.state = 'paused';
    show('veil', reason !== 'switch');
    $('btn-pause').querySelector('span').textContent = 'Riprendi';
    if (reason === 'hidden') say('Pausa automatica: hai cambiato finestra.');
    else if (reason !== 'switch') say('In pausa.');
  }

  function resume() {
    const r = active();
    if (!r || r.state !== 'paused') return;
    audio.resume();
    r.resume();
    show('veil', false);
    document.body.dataset.state = 'playing';
    $('btn-pause').querySelector('span').textContent = 'Pausa';
    promptForInput('Si riparte da dove eri.');
    renderGuide(r, { hint: S.hintShown });
    focusCatcher();
    if (S.mode === 'duetto') callIfNeeded();
  }

  function stopEverything() {
    if (confirmOpen()) closeConfirm();
    S.pendingMode = null;
    S.cadenceTimers.forEach(clearTimeout);
    S.cadenceTimers = [];
    audio.hardStop();
    audio.resume();
    if (hands) hands.clearFx();
    document.querySelectorAll('.key.is-hit, .key.is-wrong').forEach((k) => k.classList.remove('is-hit', 'is-wrong'));
    if (S.reviewRun) S.reviewRun = null;
    if (S.run && !S.run.done) S.run = null;
    show('veil', false);
    $('btn-pause').querySelector('span').textContent = 'Pausa';
  }

  function stop() {
    const wasReview = !!S.reviewRun;
    stopEverything();
    if (wasReview && S.lastSummary) { showResults(); say('Ripasso fermato. I risultati dello studio non cambiano.'); return; }
    showIntro();
    say('Studio fermato. Puoi ricominciare quando vuoi.');
  }

  function cadence() {
    const t = [60, 64, 67, 72];
    S.cadenceTimers = t.map((m, i) => setTimeout(() => audio.note(m, { vel: 0.5, dur: 2.2 }), i * 130));
  }

  function finish() {
    audio.stopBacking();
    audio.stopDrone();
    cadence();
    if (S.reviewRun) {
      const rr = S.reviewRun;
      const s = rr.summary();
      const left = s.keyErrors[S.review.letter] || 0;
      S.reviewOutcome = `Ripasso finito: ${left === 0 ? 'nessuna stonatura' : left === 1 ? '1 stonatura' : left + ' stonature'} sulla «${S.review.letter}» nelle tre battute (prima erano ${S.review.count}).`;
      S.reviewRun = null;
      showResults();
      say(S.reviewOutcome);
      return;
    }
    const s = S.run.summary();
    // Prova: uno studio iniziato a metà non entra nel confronto tra modalità.
    if (!s.startStep) S.results[S.mode] = s;
    S.lastSummary = s;
    S.review = L.reviewFor(s, s.finalText);
    showResults();
    say(`Studio finito in ${L.MODES[S.mode].name}.`);
  }

  function showResults() {
    const s = S.lastSummary;
    show('play', false); show('results', true);
    document.body.dataset.state = 'done';
    renderGuide(null);
    $('res-title').textContent = `Studio finito in ${L.MODES[s.mode].name}`;
    $('prova-partial').textContent = s.startStep ? `Prova: studio iniziato dal passo ${s.startStep + 1}, quindi non entra nel confronto.` : '';
    show('prova-partial', !!s.startStep);
    const items = [
      ['Finale senza aiuto', `${L.formatPct(s.finalAccuracy)} di intonazione` + (s.helps ? `, ${s.helps === 1 ? '1 aiuto' : s.helps + ' aiuti'}` : '')],
      ['Stonature in tutto', String(s.errors)],
      ['Pause lunghe', String(s.hesitations)],
      ['Tempo suonato', L.formatTime(s.activeMs)],
      ['Ritmo delle dita', s.steadiness || 'troppo poche note per dirlo'],
    ];
    const dl = $('res-metrics');
    dl.innerHTML = '';
    for (const [k, v] of items) {
      const d = document.createElement('div');
      d.innerHTML = '<dt></dt><dd></dd>';
      d.firstChild.textContent = k; d.lastChild.textContent = v;
      dl.appendChild(d);
    }
    const runs = L.MODE_ORDER.filter((m) => S.results[m]).map((m) => S.results[m]);
    $('res-compare').textContent = L.compareText(runs);
    const tb = $('res-table').querySelector('tbody');
    tb.innerHTML = '';
    for (const m of L.MODE_ORDER) {
      const r = S.results[m];
      const tr = document.createElement('tr');
      if (m === s.mode) tr.className = 'this';
      const cells = r ? [L.MODES[m].name, L.formatPct(r.finalAccuracy), String(r.errors), String(r.hesitations), L.formatTime(r.activeMs)]
        : [L.MODES[m].name, 'da provare', '', '', ''];
      cells.forEach((c, i) => {
        const td = document.createElement(i === 0 ? 'th' : 'td');
        if (i === 0) td.scope = 'row';
        td.textContent = c;
        tr.appendChild(td);
      });
      const td = document.createElement('td');
      if (r) {
        const b = document.createElement('button');
        b.className = 'fav';
        b.setAttribute('aria-pressed', String(S.favorite === m));
        b.setAttribute('aria-label', `Segna ${L.MODES[m].name} come preferita`);
        b.textContent = S.favorite === m ? 'Preferita' : 'Scegli';
        b.addEventListener('click', () => { S.favorite = S.favorite === m ? null : m; showResults(); });
        td.appendChild(b);
      }
      tr.appendChild(td);
      tb.appendChild(tr);
    }
    // Ripasso facoltativo
    show('review', !!S.review);
    if (S.review) {
      $('review-reason').textContent = S.review.reason;
      $('btn-review').textContent = S.reviewOutcome ? 'Rifai il ripasso' : `Ripassa la «${S.review.letter}» (3 battute)`;
      $('review-outcome').textContent = S.reviewOutcome || '';
      show('review-outcome', !!S.reviewOutcome);
    }
    const untried = L.MODE_ORDER.find((m) => !S.results[m]);
    const nb = $('btn-next');
    if (untried) { nb.textContent = `Prova ${L.MODES[untried].name}`; nb.dataset.mode = untried; show('btn-next', true); }
    else show('btn-next', false);
    $('btn-again').textContent = `Ripeti in ${L.MODES[s.mode].name}`;
    $('btn-again').dataset.mode = s.mode;
    $('res-title').focus && $('res-title').setAttribute('tabindex', '-1');
    $('res-title').focus();
  }

  // ---------- Input ----------
  const catcher = $('catcher');
  function focusCatcher() { if (!coarse) catcher.focus({ preventScroll: true }); }
  // Un tasto alla volta: incolla, trascina e inserimenti di più caratteri (completamento automatico) non valgono.
  catcher.addEventListener('paste', (e) => { e.preventDefault(); say('Il testo incollato non vale: suona un tasto alla volta.'); });
  catcher.addEventListener('drop', (e) => { e.preventDefault(); });
  document.addEventListener('drop', (e) => e.preventDefault());
  document.addEventListener('dragover', (e) => e.preventDefault());
  catcher.addEventListener('input', () => {
    const chars = Array.from(catcher.value);
    catcher.value = '';
    if (chars.length === 1) handleChar(chars[0]);
    else if (chars.length > 1) say('Suona un tasto alla volta: più lettere insieme non valgono.');
  });
  catcher.addEventListener('blur', () => {
    const r = active();
    if (r && r.state === 'playing' && !coarse) setTimeout(() => {
      if (document.activeElement !== catcher && active() && active().state === 'playing') say('Clicca sul foglio per scrivere con la tastiera.');
    }, 50);
  });
  $('stand').addEventListener('click', (e) => {
    if (e.target.closest('button')) return;
    const r = active();
    if (r && !r.done) { catcher.focus({ preventScroll: true }); if (r.state === 'playing') promptForInput(''); }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!$('switch-confirm').classList.contains('hidden')) { confirmSwitch(false); return; }
    const r = active();
    if (!r || r.done || !r.begun) return;
    e.preventDefault();
    if (r.state === 'paused') resume(); else pause();
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause('hidden'); });

  // ---------- Pulsanti ----------
  document.querySelectorAll('.mode').forEach((b) => b.addEventListener('click', () => requestMode(b.dataset.mode)));
  $('btn-start').addEventListener('click', () => start());
  $('btn-pause').addEventListener('click', () => (active() && active().state === 'paused' ? resume() : pause()));
  $('btn-resume-veil').addEventListener('click', resume);
  $('btn-replay').addEventListener('click', replay);
  $('btn-stop').addEventListener('click', stop);
  $('switch-yes').addEventListener('click', () => confirmSwitch(true));
  $('switch-no').addEventListener('click', () => confirmSwitch(false));
  $('btn-mute').addEventListener('click', () => {
    audio.setMuted(!audio.muted);
    $('btn-mute').setAttribute('aria-pressed', String(audio.muted));
    $('mute-label').textContent = audio.muted ? 'Muto' : 'Suono attivo';
    focusCatcher();
  });
  $('btn-next').addEventListener('click', () => { selectMode($('btn-next').dataset.mode); showIntro(); $('btn-start').focus(); });
  $('btn-again').addEventListener('click', () => { selectMode($('btn-again').dataset.mode); start(); });
  $('btn-review').addEventListener('click', () => start({ reviewSteps: S.review.steps }));

  if (PROVA) {
    document.body.classList.add('is-prova');
    document.title = 'Prova · ' + document.title;
    show('prova-banner', true);
    show('prova-entry', false);
  }

  buildKeyboard();
  buildHands();
  selectMode('duetto');
  showIntro();

  // Accesso per i test end-to-end (sola lettura dello stato e del registro audio)
  window.DDLabApp = { state: S, audio, active, prova: PROVA };
})();
