/* «Guarda come si fa»: animazione d'introduzione di Suona (scena in intro-scene.js, copione in intro-script.js).
 * Questo modulo è leggero e non carica three.js: lo fa solo quando l'animazione parte davvero.
 *
 *  - Si apre dal pulsante «Guarda come si fa» (#btn-howto) e, alla primissima visita, sopra la guida iniziale
 *    (cioè quando Suona apre la guida da sola al caricamento); vista una volta, non si riapre da sola
 *    (localStorage `dieciDita.intro.v1`, mai scritto con ?prova=1).
 *  - Pianoforte di Suona (DDSuona.Piano) a tempo con la scena: l'orologio è quello dell'audio.
 *  - Movimento ridotto, niente WebGL o pagina da file://: tre schede ferme. Senza WebGL la primissima visita
 *    la salta del tutto.
 *  - Chiusura: renderer, contesto WebGL, audio e tela distrutti; il fuoco torna dov'era.
 *  - Nei browser automatici (navigator.webdriver) non si apre da sola: i test la chiedono con
 *    window.DD_INTRO_FORCE = 'film' | 'cards' (e 'off' per escluderla).
 * Per i test e l'esportazione video espone window.DDIntro.
 */
import { DURATION, SUBTITLES, subtitleAt, actAt, buildScript, lineAt } from './intro-script.js';

const KEY = 'dieciDita.intro.v1';
const PROVA = new URLSearchParams(location.search).has('prova');
const $ = (id) => document.getElementById(id);

const store = {
  seen() { try { return JSON.parse(localStorage.getItem(KEY) || '{}').seen === true; } catch (e) { return false; } },
  markSeen() { if (PROVA) return; try { localStorage.setItem(KEY, JSON.stringify({ v: 1, seen: true })); } catch (e) { /* storage pieno o vietato */ } },
};

/** Le tre schede della versione ferma: stesso racconto, senza movimento. */
const CARDS = [
  { title: 'Con un dito solo vai piano', text: 'Cerchi ogni tasto con gli occhi, uno alla volta. Sbagli spesso: il tasto diventa rosso e la nota stona.', pic: 'one' },
  { title: 'Dieci dita, ognuna ai suoi tasti', text: 'Le dita stanno sulla fila di casa: A S D F e J K L Ò, i pollici sullo Spazio. Ogni dito suona i tasti della sua colonna.', pic: 'ten' },
  { title: 'Le mani del gioco ti guidano', text: 'Sullo schermo le mani ti mostrano quale dito usare, una nota prima di te. Guarda lo schermo, non la tastiera.', pic: 'next' },
];

/** Disegno delle schede: tre file di tasti nei colori delle dita, con i punti delle dita (niente persone né stanze). */
const ROWS = [
  ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
  ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l', 'ò'],
  ['z', 'x', 'c', 'v', 'b', 'n', 'm', ',', '.', '-'],
];
const COL_FINGER = ['lp', 'lr', 'lm', 'li', 'li', 'ri', 'ri', 'rm', 'rr', 'rp'];   // colori: css/dita.css
function cardPicture(kind) {
  const keys = [];
  ROWS.forEach((row, r) => row.forEach((ch, c) => {
    const x = 20 + r * 14 + c * 52, y = 20 + r * 52;
    const f = COL_FINGER[c];
    const wrong = kind === 'one' && ch === 'k';
    const lit = (kind === 'ten' && r === 1 && ch !== 'g' && ch !== 'h') || (kind === 'next' && ch === 'j') || (kind === 'one' && ch === 'l');
    keys.push(`<g class="iv-k${wrong ? ' wrong' : lit ? ' lit' : ''}" data-finger="${f}"><rect x="${x}" y="${y}" width="46" height="46" rx="8"/><text x="${x + 23}" y="${y + 30}" text-anchor="middle">${ch.toUpperCase()}</text></g>`);
  }));
  keys.push('<rect class="iv-k-space" x="160" y="178" width="280" height="30" rx="8"/>');
  let dots = '';
  if (kind === 'one') dots = '<circle class="iv-dot" cx="472" cy="98" r="9"/><path class="iv-path" d="M402 112 C430 140 452 128 466 106"/>';
  if (kind === 'ten' || kind === 'next') {
    for (const c of [0, 1, 2, 3, 6, 7, 8, 9]) dots += `<circle class="iv-dot" data-finger="${COL_FINGER[c]}" cx="${20 + 14 + c * 52 + 23}" cy="98" r="7"/>`;
    dots += '<circle class="iv-dot" data-finger="lt" cx="270" cy="193" r="7"/><circle class="iv-dot" data-finger="rt" cx="330" cy="193" r="7"/>';
  }
  if (kind === 'next') dots += '<path class="iv-path" d="M369 30 C372 50 372 70 369 84"/><path class="iv-arrow" d="M362 76l7 10 7-10"/>';
  return `<svg viewBox="0 0 600 220" aria-hidden="true" class="iv-pic iv-pic-${kind}">${keys.join('')}${dots}</svg>`;
}

function webgl2() {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return false;
    const lose = gl.getExtension('WEBGL_lose_context');
    if (lose) lose.loseContext();
    return true;
  } catch (e) { return false; }
}
const reduced = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

const S = {
  open: false, mode: null, phase: null, scene: null, ctx: null, piano: null, t0: 0, perf0: 0, useAudio: false,
  card: 0, returnFocus: null, closeGuide: false, sub: '', token: 0, errors: [],
  pending: null,        // scena in costruzione (ha già tela e contesto WebGL): si distrugge anche se si chiude prima
  startSeq: 0,          // avvii del film: vale solo l'ultimo (doppio clic su Guarda = un copione solo)
  inerted: [],          // parti della pagina rese inerti mentre la finestra è aperta
};
const hooks = window.DDIntro = {
  get state() { return { open: S.open, mode: S.mode, phase: S.phase, card: S.card, sub: S.sub, time: S.scene ? S.scene.time : null, errors: S.errors.slice(), pending: !!S.pending }; },
  open: (o) => open(o), close: () => close(), replay: () => replay(),
  DURATION, SUBTITLES, actAt, subtitleAt,
  get scene() { return S.scene; }, get piano() { return S.piano; },
  /** Copione (note e pressioni) per l'esportazione: stesse note della pagina. */
  script: () => buildScript(window.DD, window.DDSuona, (window.DD.LAYOUTS[layoutId()] || window.DD.LAYOUTS.it)),
  /** Esportazione e test: fotogramma fermo all'istante t, sottotitolo compreso. */
  renderAt(t) { if (!S.scene) return false; S.scene.renderAt(t); showSub(subtitleAt(t)); showLine(t); return true; },
  /** Test: riga di testo sopra la tastiera all'istante t. */
  lineAt: (t) => (S.scene ? lineAt(S.scene.script, t) : null),
  /** Test: salta all'istante t mentre l'animazione va (orologio spostato, audio già in calendario invariato). */
  seek(t) {
    if (!S.scene || S.phase !== 'playing') return false;
    if (S.useAudio && S.ctx) S.t0 = S.ctx.currentTime - t; else S.perf0 = performance.now() - t * 1000;
    return true;
  },
  /** Esportazione video: solo la scena, a tutto schermo, senza comandi. */
  exportMode() { const el = $('iv'); if (!el) return false; el.dataset.export = ''; setPhase('export'); if (S.scene) S.scene.stop(); return true; },
};

function layoutId() {
  const b = document.querySelector('[data-layout][aria-checked="true"]');
  return b ? b.dataset.layout : 'it';
}

// ---------- finestra ----------
function build() {
  if ($('iv')) return;
  const el = document.createElement('div');
  el.id = 'iv';
  el.className = 'iv';
  el.hidden = true;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-labelledby', 'iv-title');
  el.innerHTML = `
    <div class="iv-box">
      <h2 id="iv-title" class="iv-title" tabindex="-1">Guarda come si fa</h2>
      <div id="iv-stage" class="iv-stage">
        <p id="iv-line" class="iv-line" aria-hidden="true"></p>
        <p id="iv-sub" class="iv-sub" aria-live="polite"></p>
        <p id="iv-wait" class="iv-wait">Preparo la scena…</p>
        <div id="iv-poster" class="iv-poster">
          <button id="iv-play" type="button" class="primary iv-big">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10-6.5z"/></svg>
            <span>Guarda (${Math.round(DURATION)} secondi)</span>
          </button>
          <p class="iv-poster-note">Perché si suona con dieci dita, sulla tastiera del gioco.</p>
        </div>
        <div id="iv-end" class="iv-end">
          <p class="iv-end-title">Nel gioco le mani ti mostrano quale dito usare.</p>
          <div class="iv-end-actions">
            <button id="iv-go" type="button" class="primary iv-big">Inizia a suonare</button>
            <button id="iv-again" type="button" class="ghost">Rivedi</button>
          </div>
        </div>
      </div>
      <div id="iv-cards" class="iv-cards">
        <div id="iv-card-pic" class="iv-card-pic"></div>
        <div class="iv-card-words">
          <p class="iv-count"><span id="iv-card-n"></span></p>
          <h3 id="iv-card-title"></h3>
          <p id="iv-card-text"></p>
        </div>
      </div>
      <div class="iv-bar">
        <button id="iv-skip" type="button" class="link-btn">Salta</button>
        <span id="iv-note" class="iv-note"></span>
        <span class="iv-spacer"></span>
        <button id="iv-replay" type="button" class="ghost">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.4-5.7"/><path d="M4 4v4h4"/></svg><span>Rivedi</span>
        </button>
        <button id="iv-back" type="button" class="ghost">Indietro</button>
        <button id="iv-next" type="button" class="primary">Avanti</button>
      </div>
    </div>`;
  document.body.appendChild(el);
  $('iv-skip').addEventListener('click', () => close());
  $('iv-go').addEventListener('click', () => close());
  $('iv-again').addEventListener('click', () => replay());
  $('iv-replay').addEventListener('click', () => replay());
  $('iv-play').addEventListener('click', () => { if ($('iv-play').disabled) return; $('iv-play').disabled = true; wakeAudio(); start(); });
  $('iv-next').addEventListener('click', () => step(1));
  $('iv-back').addEventListener('click', () => step(-1));
}

function setPhase(p) {
  S.phase = p;
  $('iv').dataset.phase = p;
  if (p === 'poster') $('iv-play').disabled = false;
  if (p !== 'playing') showSub('');
}

/** Riga di testo sopra la tastiera, come la striscia del gioco: lettere suonate nel colore del dito, la prossima
 * sottolineata (rossa dopo una stonatura), le altre tenui. */
function showLine(t) {
  const el = $('iv-line');
  if (!el || !S.scene) return;
  const L = lineAt(S.scene.script, t);
  const sig = `${L.line}|${L.done}|${L.wrong}`;
  if (sig === S.lineSig) return;
  S.lineSig = sig;
  const fingers = S.scene.script.typing.filter((e) => e.line === L.line && e.ok).map((e) => e.finger);
  el.textContent = '';
  Array.from(L.text).forEach((ch, i) => {
    const sp = document.createElement('span');
    sp.className = i < L.done ? 'done' : i === L.done ? (L.wrong ? 'now wrong' : 'now') : 'todo';
    if (i < L.done && fingers[i]) sp.dataset.finger = fingers[i];
    sp.textContent = ch === ' ' ? '\u2423' : ch;
    if (ch === ' ') sp.classList.add('sp');
    el.appendChild(sp);
  });
}

function showSub(text) {
  if (text === S.sub) return;
  S.sub = text;
  const el = $('iv-sub');
  if (el) { el.textContent = text; el.classList.toggle('on', !!text); }
}

/** Suona si ferma mentre guardi: giro in pausa, ascolto interrotto. */
function pauseGame() {
  const app = window.DDSuonaApp;
  const run = app && app.state && app.state.run;
  if (run && run.begun && !run.done && !run.paused) { const b = $('btn-pause'); if (b) b.click(); }
  if (document.body.dataset.preview) { const b = $('btn-listen'); if (b) b.click(); }
}

function guideOpen() { const g = $('intro'); return !!(g && !g.classList.contains('hidden') && !g.hidden); }

async function open({ auto = false, mode = null } = {}) {
  if (S.open) return;
  build();
  const force = window.DD_INTRO_FORCE;
  let m = mode || (force === 'film' || force === 'cards' ? force : null);
  if (!m) m = reduced() || location.protocol === 'file:' || !webgl2() ? 'cards' : 'film';
  S.open = true;
  S.mode = m;
  S.card = 0;
  S.token++;
  S.returnFocus = document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
  S.closeGuide = false;
  if (!auto) pauseGame();
  const el = $('iv');
  $('iv-note').textContent = '';
  delete el.dataset.export;
  el.dataset.mode = m;
  el.hidden = false;
  document.body.dataset.howto = 'on';
  // il resto della pagina diventa inerte: né il fuoco né i clic arrivano ai comandi sotto la finestra
  S.inerted = [...document.body.children].filter((c) => c !== el && !c.inert && c.tagName !== 'SCRIPT');
  for (const c of S.inerted) c.inert = true;
  window.addEventListener('keydown', onKey, true);
  $('iv-title').focus();
  if (m === 'cards') { setPhase('cards'); renderCard(); return; }
  setPhase('loading');
  if (!auto) wakeAudio();          // clic sul pulsante: l'audio si può accendere subito
  const token = S.token;
  try {
    const mod = await import('./intro-scene.js');
    if (token !== S.token || !S.open) return;
    const scene = await mod.IntroScene.create($('iv-stage'), {
      layoutId: layoutId(),
      clock: () => clock(),
      onFrame: (t) => { showSub(subtitleAt(t)); showLine(t); },
      onEnd: () => { setPhase('end'); store.markSeen(); $('iv-go').focus(); },
      onCreate: (sc) => { S.pending = sc; },
    });
    S.pending = null;
    if (token !== S.token || !S.open) { scene.destroy(); return; }
    S.scene = scene;
    scene.renderAt(0);
    if (auto && !(S.ctx && S.ctx.state === 'running')) { setPhase('poster'); $('iv-play').focus(); return; }
    await start();
  } catch (e) {
    S.errors.push(String(e && e.message || e));
    console.warn('Animazione non disponibile, mostro le schede', e);
    if (token !== S.token || !S.open) return;
    teardownFilm();
    $('iv-note').textContent = 'L\'animazione non si è caricata: ecco la versione a schede.';
    S.mode = 'cards';
    el.dataset.mode = 'cards';
    setPhase('cards');
    renderCard();
  }
}

// ---------- audio e orologio ----------
function wakeAudio() {
  if (S.ctx) { if (S.ctx.state === 'suspended') S.ctx.resume().catch(() => {}); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC || !window.DDSuona || !window.DDSuona.Piano) return;
  try {
    S.ctx = new AC();
    S.ctx.resume().catch(() => {});
    S.piano = new window.DDSuona.Piano(S.ctx, { base: 'samples/' });
    S.pianoLoad = S.piano.load();
    const mute = $('btn-mute');
    if (mute && mute.getAttribute('aria-pressed') === 'true') S.piano.setMuted(true);
  } catch (e) { S.ctx = null; S.piano = null; }
}

function clock() {
  if (S.useAudio && S.ctx) return S.ctx.currentTime - S.t0;
  return (performance.now() - S.perf0) / 1000;
}

async function start() {
  if (!S.scene) return;
  const token = S.token, seq = ++S.startSeq;
  if (S.pianoLoad) { try { await S.pianoLoad; } catch (e) { /* muto */ } }
  if (token !== S.token || !S.open || seq !== S.startSeq) return;     // un avvio più recente ha già preso il posto
  const ready = S.piano && S.piano.status === 'ready' && S.ctx && S.ctx.state === 'running';
  S.useAudio = !!(S.ctx && S.ctx.state === 'running');
  if (S.useAudio) {
    S.t0 = S.ctx.currentTime + 0.12;
    if (ready) for (const n of S.scene.script.notes) S.piano.play(n.midi, { when: S.t0 + n.t, vel: n.vel, dur: n.dur });
  } else S.perf0 = performance.now() + 120;
  setPhase('playing');
  S.scene.play();
}

function replay() {
  if (!S.open) return;
  if (S.mode === 'cards') { S.card = 0; renderCard(); return; }
  if (!S.scene) return;
  if (S.piano) S.piano.silence(0.04);
  wakeAudio();
  start();
  $('iv-title').focus();
}

// ---------- schede ferme ----------
function renderCard() {
  const c = CARDS[S.card];
  $('iv-card-n').textContent = `${S.card + 1} di ${CARDS.length}`;
  $('iv-card-pic').innerHTML = cardPicture(c.pic);
  $('iv-card-title').textContent = c.title;
  $('iv-card-text').textContent = c.text;
  $('iv-back').hidden = S.card === 0;
  $('iv-next').textContent = S.card === CARDS.length - 1 ? 'Inizia a suonare' : 'Avanti';
}
function step(d) {
  const i = S.card + d;
  if (i < 0) return;
  if (i >= CARDS.length) { close(); return; }
  S.card = i;
  renderCard();
  $('iv-card-title').setAttribute('tabindex', '-1');
  $('iv-card-title').focus();
}

// ---------- tastiera: mentre la finestra è aperta, i tasti non arrivano a Suona ----------
function onKey(e) {
  if (!S.open) return;
  e.stopImmediatePropagation();
  if (e.key === 'Escape') { e.preventDefault(); close(); return; }
  if (S.mode === 'cards' && (e.key === 'ArrowRight' || e.key === 'ArrowLeft') && !e.target.closest('input, select')) {
    e.preventDefault(); step(e.key === 'ArrowRight' ? 1 : -1); return;
  }
  if (e.key === 'Tab') {
    // il fuoco gira solo tra i pulsanti davvero visibili della finestra, nei due versi
    e.preventDefault();
    const f = focusables();
    if (!f.length) { $('iv-title').focus(); return; }
    const i = f.indexOf(document.activeElement);
    const j = i < 0 ? (e.shiftKey ? f.length - 1 : 0) : (i + (e.shiftKey ? -1 : 1) + f.length) % f.length;
    f[j].focus();
  }
}

/** Pulsanti della finestra che si vedono e si possono usare (niente nascosti, invisibili o disattivati). */
function focusables() {
  return [...$('iv').querySelectorAll('button')].filter((b) => !b.disabled && !b.hidden && b.getClientRects().length > 0
    && getComputedStyle(b).visibility !== 'hidden');
}

function teardownFilm() {
  if (S.pending) { S.pending.destroy(); S.pending = null; }     // chiusa mentre arrivavano i modelli
  if (S.scene) { S.scene.destroy(); S.scene = null; }
  if (S.piano) { try { S.piano.silence(0.03); } catch (e) { /* già chiuso */ } }
  if (S.ctx) { const c = S.ctx; S.ctx = null; c.close().catch(() => {}); }
  S.piano = null; S.pianoLoad = null; S.useAudio = false; S.lineSig = '';
  const line = $('iv-line');
  if (line) line.textContent = '';
  // tele rimaste da un caricamento interrotto
  const st = $('iv-stage');
  if (st) st.querySelectorAll('canvas').forEach((c) => c.remove());
}

function close() {
  if (!S.open) return;
  S.open = false;
  S.token++;
  window.removeEventListener('keydown', onKey, true);
  teardownFilm();
  store.markSeen();
  const el = $('iv');
  el.hidden = true;
  for (const c of S.inerted) c.inert = false;
  S.inerted = [];
  delete document.body.dataset.howto;
  S.mode = null; S.phase = null;
  showSub('');
  // il fuoco torna alla guida, se è aperta sotto, altrimenti a chi ha aperto la finestra
  if (guideOpen()) { const t = $('intro-title'); if (t) t.focus(); }
  else if (S.returnFocus && S.returnFocus.isConnected) S.returnFocus.focus();
}

// ---------- avvio ----------
function boot() {
  const btn = $('btn-howto');
  // il pulsante nasce nascosto: compare solo se questo modulo si è caricato (da file:// molti browser non caricano i
  // moduli e il pulsante resterebbe senza effetto)
  if (btn) { btn.addEventListener('click', () => open()); btn.hidden = false; }
  const force = window.DD_INTRO_FORCE;
  if (force === 'off' || store.seen()) return;
  if (navigator.webdriver && !force) return;     // 'auto' = come un visitatore vero, anche nei test
  // primissima visita = Suona ha appena aperto la guida da sola: l'animazione viene prima, sopra la guida
  if (!guideOpen()) return;
  if (!webgl2() && !reduced() && force !== 'cards') return;      // senza WebGL si salta
  open({ auto: true });
}
boot();
