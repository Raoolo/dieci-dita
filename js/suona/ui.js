/* Prova "Suona": interfaccia. Collega nucleo (js/suona/core.js), pianoforte (piano.js), mani (keyhands.js).
 * Tutto in memoria: niente localStorage, niente rete esterna (i campioni sono file locali in samples/).
 */
(function () {
  'use strict';
  const D = window.DDSuona;
  const L = window.DDLab;                 // tastiera compatta e dita, condivise con il laboratorio
  const $ = (id) => document.getElementById(id);
  const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;

  const S = {
    song: D.catalog()[0],  // brano scelto (l'Inno alla gioia all'apertura)
    shown: null,          // frase mostrata sul leggio (in anteprima del brano può essere diversa da quella da suonare)
    run: null,
    bpm: 60,
    preview: null,        // { timers, t0 } mentre suona l'anteprima
    history: [],          // riepiloghi dei giri di questa sessione
    pendingTarget: null,  // lettera proposta per il prossimo giro
    fx: [],               // gesti delle mani (per i test)
    played: [],           // note suonate digitando: { ch, midi, at } (per i test)
    rhythm: { on: false, cue: null, timer: 0, anim: null, log: [] },   // guida del ritmo mentre si scrive
  };
  // Progressi: solo nel browser (chiave dieciDita.suona.v1), mai nella versione di prova (?prova=1).
  const PROVA = new URLSearchParams(location.search).get('prova') === '1';
  function browserStorage() { try { const ls = window.localStorage; ls.getItem(D.STORE_KEY); return ls; } catch (e) { return null; } }
  const storage = PROVA ? null : browserStorage();
  const store = new D.ProgressStore(storage);
  S.store = store;
  S.song = D.songById(store.lastSong) || S.song;
  if (store.bpm) S.bpm = store.bpm;
  const today = () => { const d = new Date(); const z = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`; };
  const fmtDay = (iso) => iso.split('-').reverse().join('/');
  const reducedMotion = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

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
  /** Il browser accende l'audio solo dopo un gesto: lo riattiviamo a ogni tasto o clic, se serve. */
  function wakeAudio() {
    if (ctx && ctx.state === 'suspended' && !(S.run && S.run.paused)) return ctx.resume();
    return Promise.resolve();
  }
  const audioNow = () => (ctx ? ctx.currentTime : null);

  // ---------- Tastiera ----------
  const keyEls = {};
  function buildKeyboard() {
    const kb = $('keyboard');
    kb.innerHTML = '';
    L.KEY_ROWS.forEach((row, ri) => {
      const r = document.createElement('div');
      r.className = 'kb-row';
      let afterL = false;
      for (const k of row) {
        const el = document.createElement('div');
        el.className = 'key' + (k.dim ? ' dim' : '') + (k.ch === ' ' ? ' space' : '');
        el.style.gridColumn = `span ${Math.round(k.w * 4)}`;
        const cap = document.createElement('span');
        cap.className = 'cap';
        let label = k.ch && k.ch !== ' ' ? k.ch.toUpperCase() : k.label;
        // il tasto dopo la L è il posto di riposo del mignolo destro (ò sulla tastiera italiana)
        if (ri === 1 && afterL && !k.ch && !keyEls['ò']) { label = 'ò'; el.classList.add('rest'); el.dataset.finger = 'rp'; keyEls['ò'] = el; }
        if (k.ch === 'l') afterL = true;
        cap.textContent = label;
        el.appendChild(cap);
        if (k.bump) { const b = document.createElement('i'); b.className = 'bump'; el.appendChild(b); }
        if (k.ch) {
          el.dataset.ch = k.ch;
          el.dataset.finger = k.finger;
          el.setAttribute('role', 'button');
          el.setAttribute('aria-label', k.ch === ' ' ? 'spazio' : k.ch);
          el.addEventListener('pointerdown', (e) => { e.preventDefault(); wakeAudio(); handleChar(k.ch); });
          keyEls[k.ch] = el;
        }
        r.appendChild(el);
      }
      kb.appendChild(r);
    });
  }

  let hands = null;

  // ---------- Disegno ----------
  /** Estensione del brano sul pentagramma: almeno un'ottava, centrata (Inno alla gioia: Sol3..Sol4 come prima). */
  function pitchRange(piece) {
    const all = piece.phrases.flatMap((p) => p.notes.map((n) => n.midi));
    let lo = Math.min(...all), hi = Math.max(...all);
    if (hi - lo < 12) { const pad = (12 - (hi - lo)) / 2; lo -= pad; hi += pad; }
    return [lo, hi];
  }
  function renderPhrases() {
    const ol = $('phrases');
    const r = S.run;
    if (ol.children.length !== r.piece.phrases.length) {
      ol.innerHTML = '';
      r.piece.phrases.forEach((p, i) => {
        const li = document.createElement('li');
        li.innerHTML = '<button type="button"><span class="ph-name"></span><span class="ph-bar"><i></i></span></button>';
        li.querySelector('.ph-name').textContent = `Frase ${i + 1}`;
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

  /** Disegna una frase sul leggio: quella da suonare o, in anteprima del brano, quella che sta suonando. */
  function renderMelody(view = null) {
    const r = S.run;
    const box = $('melody');
    box.innerHTML = '';
    const k = view === null ? (r.done ? r.last : r.phraseIndex) : view;
    S.shown = k;
    const ph = r.piece.phrases[k];
    const [lo, hi] = pitchRange(r.piece);
    box.style.setProperty('--n', String(ph.notes.length));
    ph.notes.forEach((n, i) => {
      const col = document.createElement('span');
      const dotted = [0.75, 1.5, 3].includes(n.beats);
      col.className = 'col' + (n.ch === ' ' ? ' sp' : '') + (n.beats >= 2 ? ' long' : '') + (n.beats < 1 ? ' short' : '') + (dotted ? ' dotted' : '');
      col.dataset.i = i;
      col.style.setProperty('--h', ((n.midi - lo) / (hi - lo)).toFixed(3));
      col.style.setProperty('--w', String(Math.max(0.8, Math.min(1.6, 0.6 + n.beats * 0.4))));
      const head = document.createElement('i');
      head.className = 'head';
      head.title = D.noteName(n.midi);
      const ch = document.createElement('b');
      ch.className = 'ch';
      ch.textContent = n.ch === ' ' ? '␣' : n.ch;
      col.append(head, ch);
      box.appendChild(col);
    });
    if (view !== null && view !== r.phraseIndex) {
      $('next-phrase').textContent = `In ascolto: frase ${k + 1}`;
      for (const c of box.children) c.classList.add('done');   // solo da guardare: nessuna lettera da scrivere qui
      return;
    }
    const next = r.phraseIndex < r.last ? r.piece.phrases[r.phraseIndex + 1] : null;
    $('next-phrase').textContent = r.done ? '' : next ? `Poi: ${next.text}` : r.only !== null ? `Frase ${r.only + 1} da sola` : 'Ultima frase';
    renderCursor();
  }

  function renderCursor() {
    const r = S.run;
    if (S.shown !== (r.done ? r.last : r.phraseIndex)) { renderMelody(); return; }
    const cols = $('melody').children;
    for (let i = 0; i < cols.length; i++) {
      cols[i].classList.toggle('done', r.done || i < r.pos);
      cols[i].classList.toggle('current', !r.done && i === r.pos);
    }
    renderPhrases();
    renderGuide();
  }

  function renderGuide() {
    const r = S.run;
    const listening = !!S.preview;
    const next = r && !r.done && !listening ? r.expected : null;
    document.querySelectorAll('.key.is-next').forEach((k) => k.classList.remove('is-next'));
    if (next && keyEls[next]) keyEls[next].classList.add('is-next');
    hands.suggest(next);
    if (!listening) placeCue(r && !r.done ? r.pos : null, next, 'next');
  }

  // ---------- Segno sotto la lettera (colore del dito) e guida del ritmo ----------
  const cue = document.createElement('span');
  cue.className = 'cue';
  cue.innerHTML = '<i class="cue-fill"></i>';
  const cueFill = cue.firstChild;
  /** Mette il segno sotto la colonna i, con il colore del dito della lettera. null = lo toglie. */
  function placeCue(i, ch, kind) {
    const col = i === null ? null : $('melody').children[i];
    if (!col || !ch) { cue.remove(); return; }
    const f = L.fingerOf(ch);
    if (f) cue.dataset.finger = f; else delete cue.dataset.finger;
    cue.dataset.kind = kind;
    if (cue.parentNode !== col) col.appendChild(cue);
  }

  /** Ferma la guida del ritmo: si riparte dal prossimo tasto giusto. */
  function rhythmReset() {
    const R = S.rhythm;
    clearTimeout(R.timer);
    if (R.anim) R.anim.cancel();
    R.timer = 0; R.anim = null; R.cue = null;
    delete cue.dataset.beat;
    cueFill.style.transform = '';
  }
  /** Dopo un tasto giusto: quando cade la prossima nota secondo la durata scritta di quella appena suonata. */
  function rhythmAfter(at, beats) {
    const R = S.rhythm, r = S.run;
    rhythmReset();
    if (!R.on || !r || r.done || r.paused) return;
    const c = D.cueAfter(at, beats, S.bpm);
    R.cue = { ...c, phrase: r.phraseIndex, pos: r.pos, bpm: S.bpm, beats };
    R.log.push(R.cue);
    cue.dataset.beat = 'wait';
    if (!reducedMotion() && cueFill.animate) {
      R.anim = cueFill.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: c.ms, easing: 'linear', fill: 'forwards' });
    }
    R.timer = setTimeout(() => {
      if (S.rhythm.cue !== R.cue) return;
      cue.dataset.beat = 'now';
      R.cue.shownAt = performance.now();
      if (!reducedMotion() && cue.animate) cue.animate([{ transform: 'translateX(-50%) scale(1.35)' }, { transform: 'translateX(-50%) scale(1)' }], { duration: 220, easing: 'cubic-bezier(.16,1,.3,1)' });
    }, Math.max(0, c.due - performance.now()));
  }
  function setRhythm(on) {
    S.rhythm.on = on;
    rhythmReset();
    $('btn-rhythm').setAttribute('aria-pressed', String(on));
    say(on
      ? `Guida del ritmo attiva a ${S.bpm} battiti al minuto. Dopo il primo tasto, il segno sotto la lettera si riempie: premi quando è pieno. Se aspetti, ti aspetta.`
      : 'Guida del ritmo spenta: suoni al tempo che vuoi.');
  }

  function say(msg) { $('status').textContent = msg; }
  function nudge(i) {
    const c = $('melody').children[i];
    if (!c) return;
    c.classList.remove('wrong'); void c.offsetWidth; c.classList.add('wrong');
    clearTimeout(c._wrongTimer);
    c._wrongTimer = setTimeout(() => c.classList.remove('wrong'), 700);
  }

  // ---------- Giro ----------
  function newRun({ texts = null, target = null, only = null } = {}) {
    stopPreview();
    rhythmReset();
    if (piano) piano.silence();
    if (hands) hands.clearFx();
    S.run = new D.SuonaRun({ song: S.song, texts, target, only });
    S.intro = true;                 // il messaggio d'avvio sparisce al primo tasto giusto
    $('btn-listen').querySelector('span').textContent = only === null ? 'Ascolta il brano' : 'Ascolta la frase';
    show('play', true); show('results', false); show('veil', false);
    document.body.dataset.state = 'ready';
    $('btn-pause').querySelector('span').textContent = 'Pausa';
    renderMelody();
    const first = S.run.expected === ' ' ? 'lo Spazio' : `«${S.run.expected}»`;
    const where = only === null ? '' : `Frase ${only + 1} da sola. `;
    say(target
      ? `${where}Giro mirato sulla «${target}»: stessa melodia, parole nuove. Comincia da ${first}.`
      : only !== null
        ? `${where}Comincia da ${first}. Per tornare a tutto il brano scegli «Brano intero».`
        : `Appoggia le dita su A S D F e J K L ò, i pollici sullo Spazio. Poi scrivi: la prima nota è ${first}.`);
    focusCatcher();
  }

  function handleChar(ch) {
    const r = S.run;
    if (!r || r.done) return;
    if (r.paused) { say('In pausa: premi Riprendi o Esc per continuare.'); return; }
    if (S.preview) { stopPreview(); say(''); }       // scrivere interrompe l'ascolto: niente note in anticipo
    const res = r.input(ch);
    document.body.dataset.state = 'playing';
    if (res.result === 'caps') { say(`Sembra attivo il blocco maiuscole: qui va «${res.expected}» minuscola.`); return; }
    if (res.result === 'error') {
      const want = res.expected === ' ' ? 'lo Spazio' : `«${res.expected}»`;
      say(`Qui va ${want}, ${L.withFinger(L.fingerOf(res.expected))}.`);
      nudge(r.pos);
      flashKey(ch, 'is-wrong');
      renderGuide();
      return;
    }
    if (res.result !== 'ok') return;
    const n = res.note;
    const ev = piano ? piano.play(n.midi, { vel: n.vel, dur: n.beats * 60 / S.bpm }) : null;
    const pressedAt = performance.now();
    S.played.push({ ch: res.char, midi: n.midi, at: audioNow(), t: pressedAt, ev: !!ev });
    hands.tap(res.char);
    flashKey(res.char, 'is-hit');
    if (res.done) { finish(); return; }
    if (res.phraseDone) {
      renderMelody();
      say(`Frase ${r.phraseIndex} suonata. Ora la frase ${r.phraseIndex + 1}.`);
    } else {
      renderCursor();
      if (S.intro || /^(Qui va|Sembra|Appoggia|Giro mirato|Si riparte|Frase|Comincia|Guida del ritmo|Tempo:)/.test($('status').textContent)) say('');
    }
    S.intro = false;
    rhythmAfter(pressedAt, n.beats);
  }

  function flashKey(ch, cls) {
    const el = keyEls[ch];
    if (!el) return;
    el.classList.remove('is-hit', 'is-wrong');
    void el.offsetWidth;
    el.classList.add(cls);
    setTimeout(() => el.classList.remove(cls), 300);
  }

  // ---------- Anteprima ----------
  async function startPreview() {
    const r = S.run;
    if (!r || r.done || r.paused) return;
    stopPreview();
    rhythmReset();
    await wakeAudio();
    if (S.run !== r || r.paused) return;
    // brano intero: dalla frase in corso alla fine; frase sola: solo quella
    const events = r.only === null
      ? D.schedulePiece(r.piece, S.bpm, r.phraseIndex)
      : D.schedule(r.phrase, S.bpm, r.piece).map((e, i) => ({ ...e, phrase: r.phraseIndex, i }));
    const t0 = ctx ? ctx.currentTime + 0.12 : 0;
    const p = { timers: [], t0, bpm: S.bpm, startedAt: performance.now(), whole: r.only === null };
    S.preview = p;
    if (piano && piano.status === 'ready') piano.scheduleEvents(events, t0);
    const lead = ctx ? (t0 - ctx.currentTime) * 1000 : 120;
    const cols = $('melody').children;
    events.forEach((e) => p.timers.push(setTimeout(() => {
      if (S.shown !== e.phrase) renderMelody(e.phrase);      // l'anteprima del brano gira le pagine da sola
      hands.demo(e.ch, { holdMs: Math.min(380, e.dur * 1000 * 0.55) });
      placeCue(e.i, e.ch, 'demo');
      const c = cols[e.i];
      if (c) { c.classList.remove('sing'); void c.offsetWidth; c.classList.add('sing'); }
    }, lead + e.t * 1000)));
    const end = events.at(-1);
    p.timers.push(setTimeout(() => { if (S.preview === p) { stopPreview({ silence: false }); say('Tocca a te. Riparti da dove eri.'); } }, lead + (end.t + end.dur) * 1000 + 150));
    r.hold(true);                                    // il tempo dell'ascolto non conta nel tempo suonato
    document.body.dataset.preview = 'on';
    $('btn-listen').querySelector('span').textContent = "Ferma l'ascolto";
    $('btn-listen').setAttribute('aria-pressed', 'true');
    renderGuide();
    const what = !p.whole ? `la frase ${r.phraseIndex + 1}` : r.phraseIndex === 0 ? 'il brano intero' : `il brano dalla frase ${r.phraseIndex + 1}`;
    say(`Ascolta ${what} a ${S.bpm} battiti al minuto. Guarda il dito colorato e il segno sotto la lettera.`);
    if (piano && piano.status !== 'ready') say('Pianoforte non disponibile: guarda le dita, senza suono.');
  }

  function stopPreview({ silence = true } = {}) {
    const p = S.preview;
    if (!p) return;
    S.preview = null;
    p.timers.forEach(clearTimeout);
    if (S.run && S.run.held) S.run.hold(false);
    if (silence && piano) piano.silence(0.06);
    hands.clearDemo();
    for (const c of $('melody').children) c.classList.remove('sing');
    delete document.body.dataset.preview;
    if (S.run && S.shown !== (S.run.done ? S.run.last : S.run.phraseIndex)) renderMelody();
    $('btn-listen').querySelector('span').textContent = S.run && S.run.only !== null ? 'Ascolta la frase' : 'Ascolta il brano';
    $('btn-listen').setAttribute('aria-pressed', 'false');
    renderGuide();
  }

  // ---------- Pausa ----------
  function pause(reason) {
    const r = S.run;
    if (!r || r.done || r.paused) return;
    stopPreview();
    rhythmReset();
    if (piano) piano.silence(0.04);
    r.pause();
    hands.clearFx();
    document.body.dataset.state = 'paused';
    show('veil', true);
    $('btn-pause').querySelector('span').textContent = 'Riprendi';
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
    say('Si riparte da dove eri.');
    renderGuide();
    focusCatcher();
  }

  // ---------- Fine ----------
  function finish() {
    rhythmReset();
    const s = S.run.summary({ bpm: S.bpm });
    const prev = D.previousOfScope(S.history, s);
    S.history.push(s);
    show('play', false); show('results', true);
    document.body.dataset.state = 'done';
    hands.suggest(null);
    placeCue(null);
    const what = s.only === null ? `«${S.song.title}» completato` : `Frase ${s.only + 1} completata`;
    $('res-title').textContent = s.target ? `Giro mirato sulla «${s.target}» completato${s.only === null ? '' : ` (frase ${s.only + 1})`}` : what;
    const r = s.rhythm;
    const items = [
      ['Intonazione', D.fmtPct(s.accuracy)],
      ['Stonature', String(s.errors)],
      ['Tempo suonato', D.fmtTime(s.activeMs)],
      ['Ritmo', !r ? 'troppe poche note di seguito per misurarlo' : !D.rhythmMeasurable(r) ? 'troppo veloce per misurarlo' : `circa ${r.bpm} al minuto, regolare al ${r.steady}%`],
      ['Lettera più difficile', s.worst ? `«${s.worst.ch}» (${s.worst.n})` : 'nessuna'],
    ];
    const dl = $('res-metrics');
    dl.innerHTML = '';
    for (const [k, v] of items) {
      const d = document.createElement('div');
      d.innerHTML = '<dt></dt><dd></dd>';
      d.firstChild.textContent = k; d.lastChild.textContent = v;
      dl.appendChild(d);
    }
    $('res-compare').textContent = prev ? D.compareText(prev, s) : '';
    renderRecord(store.record(s, today(), { bpm: S.bpm }));
    renderProgressCards();
    const a = D.advice(s, { bpm: S.bpm, song: S.song });
    S.advice = a;
    const spaceOnly = s.errors > 0 && !s.worst && !/Spazio/.test(a.text) ? ' Le stonature sono solo sullo Spazio: usa il pollice destro, senza fretta.' : '';
    $('res-next').textContent = (D.rhythmMeasurable(r) ? `Tempo scelto ${S.bpm}. ` : '') + a.text + spaceOnly;
    // ripasso mirato: sempre disponibile, per qualsiasi lettera del brano; proposta la più sbagliata
    const sel = $('review-letter');
    sel.innerHTML = '';
    for (const ch of D.reviewLetters(S.song, s.texts)) { const o = document.createElement('option'); o.value = ch; o.textContent = ch.toUpperCase(); sel.appendChild(o); }
    sel.value = s.worst ? s.worst.ch : sel.options[0].value;
    S.pendingTarget = sel.value;
    updateTargetLabel();
    const adv = $('btn-advice');
    const label = { faster: `Rifallo a ${a.bpm}`, next: `Prova «${a.song && D.songById(a.song) ? D.songById(a.song).title : ''}»`, whole: 'Suona il brano intero' }[a.kind];
    adv.textContent = label || '';
    show('btn-advice', !!label);
    $('btn-target').className = a.kind === 'review' ? 'primary' : 'secondary';
    $('btn-again').textContent = s.only === null ? 'Suona di nuovo lo stesso testo' : `Rifai la frase ${s.only + 1}`;
    show('btn-whole', s.only !== null && a.kind !== 'whole');
    renderPhrases();
    say(s.target ? 'Giro mirato completato.' : s.only === null ? 'Brano completato.' : `Frase ${s.only + 1} completata.`);
    $('res-title').focus();
  }
  /** Riga sobria sui progressi del brano a fine giro: record battuti o migliori finora. */
  function renderRecord(rec) {
    const box = $('res-record');
    box.textContent = '';
    const unsaved = store.enabled && !store.saved ? ' Non è stato possibile salvarlo in questo browser: resta finché non chiudi la pagina.' : '';
    if (!rec) { box.textContent = unsaved.trim(); return; }   // frase da sola: non è un giro del brano
    const e = rec.entry;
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
  function updateTargetLabel() { $('btn-target').textContent = `Giro mirato sulla «${S.pendingTarget}»`; }

  function show(id, on) { $(id).classList.toggle('hidden', !on); }

  // ---------- Input ----------
  const catcher = $('catcher');
  function focusCatcher() { if (!coarse) catcher.focus({ preventScroll: true }); }
  catcher.addEventListener('paste', (e) => { e.preventDefault(); say('Il testo incollato non vale: suona un tasto alla volta.'); });
  catcher.addEventListener('drop', (e) => e.preventDefault());
  catcher.addEventListener('input', () => {
    const chars = Array.from(catcher.value);
    catcher.value = '';
    if (chars.length === 1) handleChar(chars[0]);
    else if (chars.length > 1) say('Suona un tasto alla volta: più lettere insieme non valgono.');
  });
  catcher.addEventListener('blur', () => {
    const r = S.run;
    if (r && !r.done && !r.paused && !coarse) setTimeout(() => {
      if (document.activeElement !== catcher && S.run && !S.run.done && !S.run.paused && !document.activeElement.closest('button')) say('Clicca sul foglio per scrivere con la tastiera.');
    }, 60);
  });
  // un clic sul foglio è una scelta esplicita: si mette a fuoco anche su schermi touch con tastiera fisica
  $('stand').addEventListener('click', (e) => { if (!e.target.closest('button')) { wakeAudio(); catcher.focus({ preventScroll: true }); } });
  document.addEventListener('keydown', (e) => {
    wakeAudio();
    // tastiera fisica senza focus sul campo (es. tablet): il tasto vale lo stesso, una volta sola
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && document.activeElement !== catcher
      && !(document.activeElement && document.activeElement.closest('button, a, input, select'))) {
      e.preventDefault();          // niente fuoco spostato qui: il carattere finirebbe anche nel campo (doppione)
      handleChar(e.key);
      return;
    }
    if (e.key !== 'Escape') return;
    if (!$('songs').classList.contains('hidden')) { e.preventDefault(); openSongs(false); $('btn-songs').focus(); return; }
    const r = S.run;
    if (!r || r.done) return;
    e.preventDefault();
    if (r.paused) resume(); else pause();
  }, true);
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause('hidden'); });

  // ---------- Pulsanti ----------
  /**
   * Dopo un clic (mouse o dito) su un comando si torna a scrivere: il pulsante non trattiene il fuoco, così Spazio
   * e lettere suonano invece di ripremerlo. Con la tastiera (Invio/Spazio sul comando, detail = 0) il fuoco resta lì.
   */
  document.addEventListener('click', (e) => {
    const b = e.target.closest('.controls button, .scope button, #btn-mute');
    if (!b || e.detail === 0) return;
    // il listener sul documento parte dopo quello del pulsante: subito, così il tasto successivo non si perde
    const r = S.run;
    if (!r || r.done || r.paused || document.activeElement === $('bpm')) return;
    if (coarse) { if (document.activeElement && document.activeElement.closest('button')) document.activeElement.blur(); }
    else catcher.focus({ preventScroll: true });
  });
  $('btn-listen').addEventListener('click', () => { if (S.preview) { stopPreview(); say('Ascolto fermato.'); } else startPreview(); });
  /** Un solo preset scelto: il primo uguale al tempo (il tempo del brano può coincidere con 60, 80 o 100). */
  function markPresets() {
    let hit = false;
    document.querySelectorAll('.presets [data-bpm]').forEach((x) => {
      const on = !hit && Number(x.dataset.bpm) === S.bpm;
      if (on) hit = true;
      x.setAttribute('aria-checked', String(on));
    });
  }
  /** Cambio di tempo: vale per ascolto, guida del ritmo e durata delle note suonate. Ferma pulito ciò che era in corso. */
  function setBpm(v, { focus = true } = {}) {
    const b = D.clampBpm(v);
    if (b === null) { $('bpm').value = String(S.bpm); return; }
    const changed = b !== S.bpm;
    S.bpm = b;
    $('bpm').value = String(b);
    markPresets();
    if (changed) {
      store.setBpm(b);
      renderProgressCards();
      rhythmReset();
      if (S.preview) startPreview();
      else if (S.run && !S.run.done) say(`Tempo: ${b} battiti al minuto${b === S.song.bpm ? (S.song.id === 'ode' ? ', quello scritto da Beethoven' : ', quello del brano') : ''}.`);
    }
    if (focus) focusCatcher();
  }
  document.querySelectorAll('.presets [data-bpm]').forEach((b) => b.addEventListener('click', () => setBpm(b.dataset.bpm, { focus: false })));
  $('bpm-down').addEventListener('click', () => setBpm(S.bpm - 5, { focus: false }));
  $('bpm-up').addEventListener('click', () => setBpm(S.bpm + 5, { focus: false }));
  $('bpm').addEventListener('change', () => setBpm($('bpm').value, { focus: false }));
  $('bpm').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); setBpm($('bpm').value); } });
  $('btn-rhythm').addEventListener('click', () => setRhythm(!S.rhythm.on));
  // cosa suonare: brano intero o una frase sola, con il testo del giro in corso (anche mirato)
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
    if (a.kind === 'faster') { setBpm(a.bpm, { focus: false }); newRun({ texts: s.texts, target: s.target, only: s.only }); }
    else if (a.kind === 'next') loadSong(a.song);
    else if (a.kind === 'whole') newRun({ texts: s.texts, target: s.target });
  });
  $('btn-again').addEventListener('click', () => { wakeAudio(); const s = S.history.at(-1); newRun({ texts: s.texts, target: s.target, only: s.only }); });
  $('btn-whole').addEventListener('click', () => { wakeAudio(); const s = S.history.at(-1); newRun({ texts: s.texts, target: s.target }); });

  // ---------- Brani ----------
  const STYLE = { classica: 'classica', pop: 'pop', elettronica: 'elettronica' };
  function levelBars(n) {
    const b = document.createElement('span');
    b.className = 'level';
    b.setAttribute('aria-hidden', 'true');
    for (let i = 1; i <= 5; i++) { const x = document.createElement('i'); if (i <= n) x.className = 'on'; b.appendChild(x); }
    return b;
  }
  function renderSongHead() {
    const g = S.song;
    $('piece-title').textContent = g.title;
    document.title = `Suona «${g.title}» · Dieci dita`;
    const meta = $('piece-meta');
    meta.innerHTML = '';
    const parts = [g.composer, STYLE[g.style] || g.style];
    meta.append(document.createTextNode(parts.join(' · ') + ' · '));
    const lv = document.createElement('span');
    lv.className = 'meta-level';
    lv.append(levelBars(g.level), document.createTextNode(` livello ${g.level} di 5`));
    meta.append(lv, document.createTextNode(` · tempo del brano ${g.bpm}`));
    $('piece-focus').textContent = `Allena: ${g.focus}`;
    const ps = $('preset-song');
    ps.dataset.bpm = String(g.bpm);
    const ode = g.id === 'ode';
    ps.textContent = ode ? 'Beethoven' : 'Del brano';
    ps.setAttribute('aria-label', ode ? 'Beethoven, 160 battiti al minuto' : `Tempo del brano, ${g.bpm} battiti al minuto`);
    ps.title = ode ? 'Il tempo scritto da Beethoven: una minima vale 80, cioè 160 battiti al minuto' : `Il tempo di riferimento di «${g.title}»: ${g.bpm} battiti al minuto`;
    markPresets();
    for (const b of $('song-list').querySelectorAll('[data-song]')) {
      if (b.dataset.song === g.id) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
    }
  }
  function buildSongList() {
    const ul = $('song-list');
    ul.innerHTML = '';
    const cat = D.catalog();
    const sorted = [...cat].sort((a, b) => a.level - b.level || cat.indexOf(a) - cat.indexOf(b));   // dal più facile
    for (const g of sorted) {
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'song';
      b.dataset.song = g.id;
      b.innerHTML = '<span class="s-top"><b class="s-title"></b><span class="s-lv"></span></span><span class="s-meta"></span><span class="s-focus"></span>';
      b.querySelector('.s-title').textContent = g.title;
      b.querySelector('.s-lv').append(levelBars(g.level), document.createTextNode(` ${g.level}`));
      b.querySelector('.s-meta').textContent = `${g.composer} · ${STYLE[g.style] || g.style} · ${g.phrases.length} ${g.phrases.length === 1 ? 'frase' : 'frasi'} · tempo ${g.bpm}`;
      b.querySelector('.s-focus').textContent = g.focus;
      const pr = document.createElement('span');
      pr.className = 's-progress';
      b.appendChild(pr);
      b.setAttribute('aria-label', `${g.title}, livello ${g.level} di 5, ${STYLE[g.style] || g.style}, tempo del brano ${g.bpm}. Allena: ${g.focus}`);
      li.appendChild(b);
      ul.appendChild(li);
    }
  }
  /** Progressi nelle schede del pannello: sobri, una riga per brano. */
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
  function renderProgressCards() {
    for (const b of $('song-list').querySelectorAll('[data-song]')) {
      const pr = b.querySelector('.s-progress');
      const e = store.song(b.dataset.song);
      pr.textContent = progressText(b.dataset.song);
      pr.classList.toggle('done', !!(e && e.runs));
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
  // un'altra scheda ha cambiato o azzerato i progressi: le schede del pannello mostrano lo stato vero
  window.addEventListener('storage', (e) => {
    if (e.key !== D.STORE_KEY && e.key !== null) return;
    store.reload();
    renderProgressCards();
  });
  function openSongs(on) {
    show('songs', on);
    $('btn-songs').setAttribute('aria-expanded', String(on));
    if (on) {
      if (S.preview) stopPreview();
      const cur = $('song-list').querySelector('[aria-current="true"]');
      (cur || $('song-list').querySelector('button')).focus();
    }
  }
  /** Cambio di brano: si ferma ogni suono, giro nuovo con statistiche nuove; il tempo scelto resta quello dell'utente. */
  function loadSong(id) {
    const g = D.songById(id);
    if (!g) return;
    S.song = g;
    store.setLastSong(g.id);
    renderProgressCards();
    openSongs(false);
    renderSongHead();
    newRun();
    say(`«${g.title}», livello ${g.level} di 5. Allena: ${g.focus}. Prima nota: ${S.run.expected === ' ' ? 'lo Spazio' : `«${S.run.expected}»`}.`);
  }
  $('btn-songs').addEventListener('click', (e) => { e.stopPropagation(); openSongs($('songs').classList.contains('hidden')); });
  // il pannello copre il leggio: se il fuoco esce (Tab dopo l'ultimo brano, Maiusc+Tab prima di «Cambia brano») si chiude
  for (const el of [$('songs'), $('btn-songs')]) el.addEventListener('focusout', (e) => {
    const to = e.relatedTarget;
    if ($('songs').classList.contains('hidden') || !to) return;
    if (!to.closest('#songs, #btn-songs')) openSongs(false);
  });
  $('song-list').addEventListener('click', (e) => { const b = e.target.closest('[data-song]'); if (b) { wakeAudio(); loadSong(b.dataset.song); } });
  document.addEventListener('pointerdown', (e) => {
    if (!$('songs').classList.contains('hidden') && !e.target.closest('#songs, #btn-songs')) openSongs(false);
  });

  buildSongList();
  renderProgressCards();
  $('bpm').value = String(S.bpm);
  buildKeyboard();
  hands = new D.KeyHands($('picto'), {
    wrap: $('kb-wrap'), keyFor: (ch) => keyEls[ch], fingerOf: L.fingerOf, fingerNames: L.FINGER_NAMES,
    label: $('finger'), log: S.fx, clock: audioNow,
  });
  renderSongHead();
  newRun();

  // Accesso per i test (sola lettura dello stato, del pianoforte e delle mani)
  window.DDSuonaApp = { state: S, piano, ctx, hands, keyEls, cue };
})();
