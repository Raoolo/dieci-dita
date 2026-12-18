/* Mani in 3D (prova): due mani articolate suonano la prima frase di un brano sulla tastiera italiana,
 * a tempo con il pianoforte di Suona. Scena three.js locale, nessuna rete esterna.
 * Dati: js/layouts.js (window.DD), js/suona/songs.js + core.js + piano.js (window.DDSuona).
 * Per i test espone window.mani3d (stato, posizioni delle punte e dei tasti, tempo fermo).
 */
import * as THREE from 'three';
import { Keyboard, FINGER_COLORS, TRAVEL, CAP_H, U, INK } from './keyboard.js';
import { loadHands, FINGER_OF } from './hands.js';
import { HAIR_COLORS, HAIR_SHELLS } from './body.js';
import { buildPresses, Track, HOME_KEYS, FINGERS } from './choreo.js';
import { CAMERAS, CAMERA_IDS, SKINS, SKIN_IDS, NAIL_MODES, NAIL_PRESETS, OPACITY_MIN, ACTIVE_OPACITY, STYLES, STYLE_IDS, applyStyle, styleOf, loadSettings, saveSettings } from './settings.js';

const DD = window.DD;
const DDS = window.DDSuona;
const LAYOUT = DD.LAYOUTS.it;
const LEAD = 1.2;                     // secondi di attesa prima della prima nota
const SONG_IDS = ['fra-martino', 'ode-completa'];

const $ = (s) => document.querySelector(s);
const stage = $('#stage');
const stateEl = $('#state');
const playBtn = $('#play');

const hooks = window.mani3d = { ready: false, webgl: false, error: null, frames: 0, fps: 0, updateMs: 0 };

function webglOk() {
  try {
    const c = document.createElement('canvas');
    return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
  } catch (e) { return false; }
}

// ---------- Scena ----------
let renderer;
if (!webglOk()) {
  $('#fallback').classList.remove('hidden');
  stateEl.textContent = 'Grafica 3D non disponibile';
  hooks.error = 'webgl';
} else {
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  } catch (e) {
    $('#fallback').classList.remove('hidden');
    stateEl.textContent = 'Grafica 3D non disponibile';
    hooks.error = 'webgl';
  }
}

if (renderer) start().catch((e) => {
  console.error(e);
  hooks.error = String(e && e.message || e);
  stateEl.textContent = 'Le mani non si sono caricate';
});

async function start() {
  hooks.webgl = true;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  stage.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  // una camera per vista (A e B); l'inquadratura viene da settings.js
  const cameras = [new THREE.PerspectiveCamera(26, 1, 0.01, 5), new THREE.PerspectiveCamera(26, 1, 0.01, 5)];
  const camera = cameras[0];

  // luce morbida: cielo caldo e pavimento scuro, una luce principale dall'alto a sinistra con ombre tenui
  scene.add(new THREE.HemisphereLight('#fff3e6', '#2a2030', 1.15));
  const key = new THREE.DirectionalLight('#fff1e0', 2.6);
  key.position.set(-0.25, 0.6, 0.3);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.left = -0.25; key.shadow.camera.right = 0.25;
  key.shadow.camera.top = 0.2; key.shadow.camera.bottom = -0.2;
  key.shadow.camera.near = 0.2; key.shadow.camera.far = 1.2;
  key.shadow.radius = 6; key.shadow.bias = -0.0004; key.shadow.normalBias = 0.002;
  scene.add(key);
  const rim = new THREE.DirectionalLight('#c9b8ff', 0.6);
  rim.position.set(0.3, 0.25, -0.4);
  scene.add(rim);
  // luce morbida da davanti-basso: schiarisce il lato delle dita verso chi guarda (conta sui toni scuri)
  const fill = new THREE.DirectionalLight('#ffe2cc', 0.55);
  fill.position.set(0.05, 0.12, 0.5);
  scene.add(fill);

  // tavolo
  const desk = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshStandardMaterial({ color: '#1b1520', roughness: 0.95 }));
  desk.rotation.x = -Math.PI / 2; desk.position.y = -0.012; desk.receiveShadow = true;
  scene.add(desk);

  const kb = new Keyboard(LAYOUT);
  scene.add(kb.group);

  stateEl.textContent = 'Carico le mani…';
  const hands = await loadHands();
  scene.add(hands.left.root, hands.right.root);

  // ---------- Posa di riposo ----------
  const PAD = new THREE.Vector3(0, 0.0058, 0.0035);   // dalla superficie del tasto alla punta (osso) del dito
  const keyOf = (ch) => DD.findKey(LAYOUT, ch).key;
  // i Maiusc sono larghi: il mignolo li preme sul lato vicino alle lettere, non al centro
  const shiftL = kb.shiftKey('lp'), shiftR = kb.shiftKey('rp');
  const topOf = (k) => {
    const p = kb.topOf(k).add(PAD);
    if (k === shiftL) p.x = kb.edgeOf(k, 'right') - 0.55 * 0.019;
    if (k === shiftR) p.x = kb.edgeOf(k, 'left') + 0.6 * 0.019;
    return p;
  };
  const space = kb.spaceKey();
  const spaceTop = kb.topOf(space);
  const homeTips = {};
  for (const [f, ch] of Object.entries(HOME_KEYS)) homeTips[f] = topOf(keyOf(ch)).add(new THREE.Vector3(0, 0.0006, 0));
  homeTips.lt = new THREE.Vector3(kb.topOf(keyOf('v')).x + 0.004, spaceTop.y + PAD.y + 0.0012, spaceTop.z - 0.002);
  homeTips.rt = new THREE.Vector3(kb.topOf(keyOf('n')).x - 0.004, spaceTop.y + PAD.y + 0.0012, spaceTop.z - 0.002);
  const thumbTop = (f) => (k) => (k === space ? new THREE.Vector3(homeTips[f].x, spaceTop.y + PAD.y, homeTips[f].z) : topOf(k));

  // polso: un po' fuori dal centro dei tasti di casa della sua mano, dietro la fila di casa; dorso quasi in piano
  const homeMid = (fs) => fs.reduce((x, f) => x + homeTips[f].x, 0) / fs.length;
  const POSE = {
    l: { wrist: new THREE.Vector3(homeMid(['lp', 'lr', 'lm', 'li']) - 0.009, 0.055, 0.12), yaw: 0.16, pitch: -0.1, roll: -0.12 },
    r: { wrist: new THREE.Vector3(homeMid(['ri', 'rm', 'rr', 'rp']) + 0.009, 0.055, 0.12), yaw: -0.16, pitch: -0.1, roll: 0.12 },
  };
  hooks.pose = POSE;
  function placeHands() {
    for (const [side, hand] of [['l', hands.left], ['r', hands.right]]) {
      const p = POSE[side];
      const fwd = new THREE.Vector3(Math.sin(p.yaw), -Math.sin(p.pitch), -Math.cos(p.yaw)).normalize();
      const up = new THREE.Vector3(0, 1, 0).applyAxisAngle(fwd, p.roll);
      hand.place(p.wrist, fwd, up);
    }
  }
  placeHands();
  const handOf = (f) => (f[0] === 'l' ? hands.left : hands.right);
  const modelFinger = (f) => FINGER_OF[f[1] === 't' ? 'h' : f[1]];

  // ---------- Brano ----------
  let songId = SONG_IDS[0];
  let pct = 100;
  let plan = null;          // { song, notes, presses, end, tracks }
  function buildPlan() {
    const song = DDS.songById(songId);
    const bpm = DDS.bpmForPct(song, pct);
    const { notes, presses, end } = buildPresses(song, 0, bpm, LAYOUT, DD, DDS);
    const tracks = {};
    for (const f of FINGERS) {
      const own = presses.filter((p) => p.finger === f);
      const top = f === 'lt' || f === 'rt' ? thumbTop(f) : topOf;
      tracks[f] = new Track(homeTips[f], own, top, TRAVEL);
    }
    plan = { song, bpm, notes, presses, end, tracks };
    renderLyric();
    hooks.plan = { songId, bpm, end, notes: notes.map((n) => ({ ...n })), presses: presses.map((p) => ({ finger: p.finger, tc: p.tc, tr: p.tr, ch: p.ch, note: p.note, shift: !!p.shift, label: p.key.k === ' ' ? 'spazio' : (p.key.k || p.key.label) })) };
  }

  // ---------- Testo ----------
  const lyricEl = $('#lyric');
  let lyricSpans = [];
  function renderLyric() {
    lyricEl.textContent = '';
    lyricSpans = plan.notes.map((n) => {
      const s = document.createElement('span');
      s.textContent = n.ch === ' ' ? '·' : n.ch;
      if (n.ch === ' ') s.classList.add('sp');
      const st = DD.keystrokesFor(LAYOUT, n.ch);
      if (st) s.style.setProperty('--c', FINGER_COLORS[st[st.length - 1].finger]);
      lyricEl.append(s);
      return s;
    });
  }
  let lyricAt = -2;
  function updateLyric(t) {
    let k = -1;
    for (let i = 0; i < plan.notes.length; i++) if (plan.notes[i].t <= t + 0.25) k = i;
    if (k === lyricAt) return;
    lyricAt = k;
    lyricSpans.forEach((s, i) => { s.classList.toggle('done', i < k); s.classList.toggle('now', i === k); });
  }

  // ---------- Audio e orologio ----------
  let ctx = null, piano = null;
  let playing = false;
  let pos = -LEAD;           // tempo del brano quando fermo
  let t0 = 0;                // ctx.currentTime (o ms/1000) che corrisponde al tempo 0 del brano
  let frozen = null;         // tempo fermo per i test
  const clock = () => (ctx ? ctx.currentTime : performance.now() / 1000);
  const songTime = () => (frozen !== null ? frozen : playing ? clock() - t0 : pos);

  async function ensureAudio() {
    if (ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    piano = new DDS.Piano(ctx, { base: 'samples/' });
    hooks.piano = piano;
    const st = await piano.load();
    if (st !== 'ready') stateEl.textContent = location.protocol === 'file:' ? 'Pianoforte muto: apri la pagina dal server' : 'Pianoforte muto: campioni mancanti';
  }

  function setPlaying(on) {
    playing = on;
    playBtn.querySelector('.ic-play').classList.toggle('hidden', on);
    playBtn.querySelector('.ic-pause').classList.toggle('hidden', !on);
    $('#play-label').textContent = on ? 'Pausa' : pos > -LEAD + 0.01 ? 'Riprendi' : 'Guarda';
  }

  async function play() {
    await ensureAudio();
    if (ctx && ctx.state === 'suspended') await ctx.resume();
    if (pos >= plan.end + 0.5) pos = -LEAD;
    t0 = clock() + 0.08 - pos;
    if (piano && piano.status === 'ready') {
      for (const n of plan.notes) if (n.t >= pos - 1e-3) piano.play(n.midi, { when: t0 + n.t, vel: n.vel, dur: n.dur });
      stateEl.textContent = `${plan.song.title} · ${pct}% (${Math.round(plan.bpm)} battiti al minuto)`;
    }
    setPlaying(true);
  }
  function pause() {
    pos = songTime();
    if (piano) piano.silence();
    setPlaying(false);
  }
  playBtn.addEventListener('click', () => { if (playing) pause(); else play(); });

  // cambio brano o velocità: si riparte dall'inizio della frase (o dallo stesso punto in battiti se cambia la velocità)
  document.querySelectorAll('[data-song]').forEach((b) => b.addEventListener('click', () => {
    if (b.dataset.song === songId) return;
    const was = playing;
    if (playing) pause();
    songId = b.dataset.song;
    document.querySelectorAll('[data-song]').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
    pos = -LEAD; buildPlan(); setPlaying(false);
    if (was) play();
  }));
  document.querySelectorAll('[data-pct]').forEach((b) => b.addEventListener('click', () => {
    const next = Number(b.dataset.pct);
    if (next === pct) return;
    const was = playing;
    if (playing) pause();
    const oldBpm = plan.bpm;
    pct = next;
    document.querySelectorAll('[data-pct]').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
    buildPlan();
    if (pos > 0) pos = pos * oldBpm / plan.bpm;
    setPlaying(false);
    if (was) play();
  }));

  // ---------- Animazione ----------
  const wristShift = { l: new THREE.Vector3(), r: new THREE.Vector3() };
  const MOVE_FULL = 0.02;      // m: oltre questa distanza da casa il dito è «in movimento» pieno
  const MAX_OMEGA = 28;         // rad/s: velocità angolare massima di un'articolazione
  const SIDE_ROW = { l: ['lp', 'lr', 'lm', 'li'], r: ['ri', 'rm', 'rr', 'rp'] };
  // quanto un dito fermo segue il vicino: anulare e mignolo, anulare e medio sono più legati
  const SYMPATHY = { rp: 0.16, pr: 0.12, rm: 0.14, mr: 0.14, mi: 0.08, im: 0.08 };
  let lastAnimT = null;
  function animate(t) {
    // 1) punte volute dalla coreografia, corsa e luce dei tasti
    const want = {};
    const press = new Map();
    for (const f of FINGERS) {
      const tr = plan.tracks[f];
      want[f] = tr.at(t).clone();
      if (tr.contactKey) press.set(tr.contactKey, Math.max(press.get(tr.contactKey) || 0, tr.depth));
    }
    const glow = new Map(), glowBy = new Map();     // luce del tasto nel colore del dito che lo preme
    for (const p of plan.presses) {
      const g = glowOf(p, t);
      if (g > 0 && g >= (glow.get(p.key) || 0)) { glow.set(p.key, g); glowBy.set(p.key, p.finger); }
    }
    for (const e of kb.all) kb.set(e.key, press.get(e.key) || 0, glow.get(e.key) || 0, glowBy.get(e.key) || null);
    // 2) movimento di ogni dito (0 a casa, 1 lontano da casa): alza la sua opacità mentre parte, arriva e torna
    const move = {};
    for (const f of FINGERS) move[f] = smooth01(want[f].distanceTo(homeTips[f]) / MOVE_FULL);
    // anche la luce della nota in arrivo fa salire l'opacità: transizione graduale pure sui tasti di casa
    for (const p of plan.presses) { const g = glowOf(p, t); if (g > move[p.finger]) move[p.finger] = g; }
    // punta del dito che sta per suonare nel colore del suo dito (come le mani disegnate di Suona)
    const tints = { l: {}, r: {} };
    for (const p of plan.presses) {
      const g = glowOf(p, t);
      if (g <= 0) continue;
      const f = p.finger, mf = modelFinger(f);
      const cur = tints[f[0]][mf];
      if (!cur || cur[1] < g) tints[f[0]][mf] = [FINGER_COLORS[f], g, 0];
    }
    for (const f of FINGERS) {
      const mf = modelFinger(f), cur = tints[f[0]][mf];
      if (cur) cur[2] = move[f];
      else if (move[f] > 0) tints[f[0]][mf] = [FINGER_COLORS[f], 0, move[f]];
    }
    hands.left.setFingers(tints.l); hands.right.setFingers(tints.r);
    kb.update();
    // 3) dita vicine per simpatia: un dito fermo segue appena (pochi gradi) il vicino che si muove, senza mai
    //    scendere verso i tasti
    const delta = {};
    for (const f of FINGERS) delta[f] = want[f].clone().sub(homeTips[f]);
    for (const side of ['l', 'r']) {
      const row = SIDE_ROW[side];
      row.forEach((f, i) => {
        if (delta[f].length() > 0.002) return;
        const off = new THREE.Vector3();
        for (const j of [i - 1, i + 1]) {
          const n = row[j];
          if (!n) continue;
          const k = SYMPATHY[f[1] + n[1]] || 0.08;
          off.x += delta[n].x * k * 0.5; off.z += delta[n].z * k * 0.5;
          off.y += Math.max(0, delta[n].y) * k;
        }
        want[f].add(off);
      });
    }
    // 4) il polso segue poco le dita lontane da casa (solo nel piano della tastiera): media pesata sulla distanza,
    //    continua anche quando il dito più lontano cambia
    for (const side of ['l', 'r']) {
      const goal = new THREE.Vector3();
      let wsum = 0;
      for (const f of SIDE_ROW[side]) {
        const d = delta[f].clone(); d.y = 0;
        const w = d.length();
        goal.addScaledVector(d, w); wsum += w;
      }
      if (wsum > 1e-6) goal.multiplyScalar(0.4 / wsum);
      if (goal.length() > 0.02) goal.setLength(0.02);
      wristShift[side].copy(goal);
      const hand = side === 'l' ? hands.left : hands.right;
      hand.root.position.copy(hand.home).add(wristShift[side]);
      hand.root.updateMatrixWorld(true);
    }
    // 5) IK di ogni dito, con un tetto alla velocità angolare (niente scatti tra un fotogramma e l'altro);
    //    se il tempo salta (cambio brano, tempo fermo dei test) la posa si ricalcola da capo
    const dt = lastAnimT === null ? Infinity : t - lastAnimT;
    lastAnimT = t;
    const maxStep = dt > 0 && dt <= 0.1 ? MAX_OMEGA * dt : Infinity;
    for (const f of FINGERS) handOf(f).reach(modelFinger(f), want[f], maxStep);
    updateCue(t, dt);
    hooks.lastWant = want;
    hands.left.apply(); hands.right.apply();
    updateLyric(t);
  }
  // ---------- Segnale che collega il testo al tasto ----------
  // la lettera da suonare compare grande sopra il bordo alto della tastiera, sulla colonna del suo tasto, come un
  // tasto acceso (colore del dito, inchiostro scuro); un filo sottile dello stesso colore scende fino al tasto
  const KB_BACK_Z = -2.5 * U - 0.012;
  const cue = { x: null, press: null, alpha: 0 };
  const cueLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
    new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.6, depthTest: false, toneMapped: false }));
  cueLine.renderOrder = 11;
  cueLine.frustumCulled = false;
  scene.add(cueLine);
  const cueEls = [...document.querySelectorAll('.cue')];
  function cuePress(t) {
    // la nota in arrivo o che suona adesso (il tasto principale, non il Maiusc)
    return plan.presses.find((p) => !p.shift && p.tr >= t && t >= p.tc - 0.9) || null;
  }
  function updateCue(t, dt) {
    const p = cuePress(t);
    cue.alpha = p ? Math.min(1, cue.alpha + (Number.isFinite(dt) && dt > 0 ? dt * 6 : 1)) : 0;
    cue.press = p;
    if (!p) { cueLine.visible = false; return; }
    const keyTop = kb.topOf(p.key);
    const tx = p.key.k === ' ' ? homeTips[p.finger].x : keyTop.x;
    // il segnale scivola lungo il bordo da un tasto all'altro (se il tempo salta, si sposta subito)
    cue.x = cue.x === null || !Number.isFinite(dt) || dt <= 0 || dt > 0.1 ? tx : cue.x + (tx - cue.x) * Math.min(1, dt * 14);
    cue.anchor = new THREE.Vector3(cue.x, CAP_H + 0.003, KB_BACK_Z);
    const keyPt = p.key.k === ' ' ? new THREE.Vector3(tx, CAP_H, keyTop.z) : keyTop;
    cueLine.geometry.setFromPoints([cue.anchor, keyPt]);
    cueLine.material.color.set(FINGER_COLORS[p.finger]);
    cueLine.material.opacity = 0.55 * cue.alpha;
    cueLine.visible = true;
  }
  /** Posiziona il segnale HTML della vista i sopra il punto d'aggancio proiettato con la sua camera. */
  function placeCue(i, x0, w, h) {
    const el = cueEls[i];
    if (!el) return;
    const p = cue.press;
    if (!p || !cue.anchor || i >= viewCount()) { el.hidden = true; return; }
    const v = cue.anchor.clone().project(cameras[i]);
    el.hidden = false;
    el.textContent = p.ch === ' ' ? '␣' : p.ch;
    el.style.setProperty('--c', FINGER_COLORS[p.finger]);
    el.style.left = `${x0 + (v.x + 1) / 2 * w}px`;
    el.style.top = `${(1 - v.y) / 2 * h}px`;
    el.style.opacity = String(cue.alpha);
  }

  /** Luce di una pressione: sale nei 0,35 s prima della nota, resta finché il tasto è giù, poi sfuma. */
  const GLOW_LEAD = 0.35;
  function glowOf(p, t) {
    if (t >= p.tc - GLOW_LEAD && t < p.tc) return smooth01((t - (p.tc - GLOW_LEAD)) / GLOW_LEAD);
    if (t >= p.tc && t <= p.tr) return 1;
    if (t > p.tr && t < p.tr + 0.35) return 1 - (t - p.tr) / 0.35;
    return 0;
  }
  const smooth01 = (u) => { u = Math.min(1, Math.max(0, u)); return u * u * (3 - 2 * u); };

  // ---------- Viste (una sola, oppure A e B affiancate) ----------
  let settings = loadSettings();
  const fingerColors = (side) => Object.fromEntries(['thumb', 'index', 'middle', 'ring', 'pinky'].map((mf) => {
    const code = side + { thumb: 't', index: 'i', middle: 'm', ring: 'r', pinky: 'p' }[mf];
    return [mf, FINGER_COLORS[code]];
  }));
  const FC = { l: fingerColors('l'), r: fingerColors('r') };
  function setCamera(cam, id, aspect) {
    const c = CAMERAS[id] || CAMERAS.attuale;
    const look = new THREE.Vector3(...c.look);
    const pos = new THREE.Vector3(...c.pos);
    cam.fov = c.fov;
    cam.aspect = aspect;
    // su viste strette la camera si allontana per tenere in vista tastiera e mani
    const fit = Math.max(1, 1.62 / aspect);
    cam.position.copy(look).add(pos.sub(look).multiplyScalar(fit));
    cam.lookAt(look);
    cam.updateProjectionMatrix();
  }
  function applyLook(v) {
    const skin = SKINS[v.skin] || SKINS.t3;
    const st = styleOf(v);
    const look = { skin, opacity: v.opacity, nail: v.nail, rimBoost: st.rimBoost, fingerTint: st.fingerTint, activeOpacity: ACTIVE_OPACITY,
      build: v.build || 0, hair: v.hair };
    hands.left.setLook({ ...look, fingerColors: FC.l });
    hands.right.setLook({ ...look, fingerColors: FC.r });
    kb.setLabelsOnTop(st.labels);
  }
  function viewCount() { return settings.split ? 2 : 1; }
  let size = { w: 1, h: 1 };
  function resize() {
    size = { w: stage.clientWidth, h: stage.clientHeight };
    renderer.setSize(size.w, size.h, false);
    const n = viewCount();
    for (let i = 0; i < n; i++) setCamera(cameras[i], settings.views[i].cam, size.w / n / size.h);
  }
  window.addEventListener('resize', resize);

  function renderViews() {
    const n = viewCount();
    const w = size.w / n;
    renderer.shadowMap.needsUpdate = true;        // ombre calcolate una volta per fotogramma, servono a tutte e due
    renderer.setScissorTest(n > 1);
    for (let i = 0; i < n; i++) {
      applyLook(settings.views[i]);
      renderer.setViewport(i * w, 0, w, size.h);
      renderer.setScissor(i * w, 0, w, size.h);
      renderer.render(scene, cameras[i]);
      renderer.shadowMap.needsUpdate = false;
      placeCue(i, i * w, w, size.h);
    }
    for (let i = n; i < cueEls.length; i++) cueEls[i].hidden = true;
  }
  renderer.shadowMap.autoUpdate = false;

  // ---------- Pannelli delle impostazioni ----------
  const panels = [$('#view-a'), $('#view-b')];
  function buildPanel(el, i) {
    const id = (x) => `v${i}-${x}`;
    el.innerHTML = `
      <span class="tag" aria-hidden="true">${i ? 'B' : 'A'}</span>
      <div class="pick">
        <label>Inquadratura <select id="${id('cam')}">${CAMERA_IDS.map((c) => `<option value="${c}">${CAMERAS[c].label}</option>`).join('')}</select></label>
        <small id="${id('cam-d')}"></small>
      </div>
      <div class="pick">
        <label>Stile delle mani <select id="${id('style')}">${STYLE_IDS.map((k) => `<option value="${k}">${STYLES[k].label}</option>`).join('')}</select></label>
        <small id="${id('style-d')}"></small>
      </div>
      <label>Opacità <input id="${id('op')}" type="range" min="${OPACITY_MIN * 100}" max="100" step="5"><output id="${id('opv')}"></output></label>
      <span class="swatches" role="radiogroup" aria-label="Colore della pelle, vista ${i ? 'B' : 'A'}">${SKIN_IDS.map((k) => `<button role="radio" class="sw" data-skin="${k}" title="${SKINS[k].label}" aria-label="${SKINS[k].label}" style="--c:${SKINS[k].color}"></button>`).join('')}</span>
      <label>Peli <input id="${id('hair')}" type="range" min="0" max="100" step="5" aria-describedby="${id('hair-v')}"><output id="${id('hair-v')}"></output>
        <select id="${id('hairc')}" aria-label="Colore dei peli">${Object.entries(HAIR_COLORS).map(([k, c]) => `<option value="${k}">${c.label}</option>`).join('')}</select></label>
      <label>Corporatura <span class="ends">affusolata</span><input id="${id('build')}" type="range" min="-100" max="100" step="10"><span class="ends">robusta</span></label>
      <label>Smalto <select id="${id('nail')}">${Object.entries(NAIL_MODES).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
      <span class="nail-colors" id="${id('nc')}">${NAIL_PRESETS.map((c) => `<button class="sw nail" data-nail="${c}" aria-label="Smalto ${c}" style="--c:${c}"></button>`).join('')}<input id="${id('pick')}" type="color" aria-label="Scegli un colore per lo smalto"></span>`;
    const v = () => settings.views[i];
    const changed = () => { saveSettings(settings); syncPanels(); resize(); };
    el.querySelector(`#${id('cam')}`).addEventListener('change', (e) => { v().cam = e.target.value; changed(); });
    el.querySelector(`#${id('style')}`).addEventListener('change', (e) => { settings.views[i] = applyStyle(v(), e.target.value); changed(); });
    el.querySelector(`#${id('op')}`).addEventListener('input', (e) => { v().opacity = Number(e.target.value) / 100; changed(); });
    el.querySelectorAll('[data-skin]').forEach((b) => b.addEventListener('click', () => { v().skin = b.dataset.skin; changed(); }));
    el.querySelector(`#${id('nail')}`).addEventListener('change', (e) => { v().nail.mode = e.target.value; changed(); });
    el.querySelector(`#${id('hair')}`).addEventListener('input', (e) => { v().hair = { ...v().hair, amount: Number(e.target.value) / 100 }; changed(); });
    el.querySelector(`#${id('hairc')}`).addEventListener('change', (e) => { v().hair = { ...v().hair, color: e.target.value }; changed(); });
    el.querySelector(`#${id('build')}`).addEventListener('input', (e) => { v().build = Number(e.target.value) / 100; changed(); });
    el.querySelectorAll('[data-nail]').forEach((b) => b.addEventListener('click', () => { v().nail = { mode: 'uno', color: b.dataset.nail }; changed(); }));
    el.querySelector(`#${id('pick')}`).addEventListener('input', (e) => { v().nail = { mode: 'uno', color: e.target.value }; changed(); });
  }
  function syncPanels() {
    panels.forEach((el, i) => {
      const v = settings.views[i];
      const id = (x) => `#v${i}-${x}`;
      el.querySelector(id('cam')).value = v.cam;
      el.querySelector(id('cam-d')).textContent = CAMERAS[v.cam].desc;
      el.querySelector(id('style')).value = v.style;
      el.querySelector(id('style-d')).textContent = STYLES[v.style].desc;
      el.querySelector(id('op')).value = Math.round(v.opacity * 100);
      el.querySelector(id('opv')).textContent = `${Math.round(v.opacity * 100)}%`;
      el.querySelectorAll('[data-skin]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.skin === v.skin)));
      el.querySelector(id('nail')).value = v.nail.mode;
      el.querySelector(id('hair')).value = Math.round(v.hair.amount * 100);
      el.querySelector(id('hair-v')).textContent = v.hair.amount ? `${Math.round(v.hair.amount * 100)}%` : 'nessuno';
      el.querySelector(id('hairc')).value = v.hair.color;
      el.querySelector(id('build')).value = Math.round(v.build * 100);
      el.querySelector(id('nc')).classList.toggle('off', v.nail.mode !== 'uno');
      el.querySelector(id('pick')).value = v.nail.color;
      el.querySelectorAll('[data-nail]').forEach((b) => b.setAttribute('aria-pressed', String(v.nail.mode === 'uno' && b.dataset.nail === v.nail.color)));
    });
    panels[1].classList.toggle('hidden', !settings.split);
    document.body.classList.toggle('split', settings.split);
    $('#ab').setAttribute('aria-pressed', String(settings.split));
    $('#ab-label').textContent = settings.split ? 'Una vista' : 'Confronta A/B';
    $('#swap').classList.toggle('hidden', !settings.split);
  }
  panels.forEach(buildPanel);
  // A/B: due combinazioni di inquadratura e stile, ognuna con le sue impostazioni
  $('#ab').addEventListener('click', () => { settings.split = !settings.split; saveSettings(settings); syncPanels(); resize(); });
  $('#swap').addEventListener('click', () => { settings.views.reverse(); saveSettings(settings); syncPanels(); resize(); });
  syncPanels();
  resize();

  let lastFrame = performance.now(), acc = 0, accN = 0, updAcc = 0, rndAcc = 0;
  let hairShells = HAIR_SHELLS;
  const loop = () => {
    const now = performance.now();
    acc += now - lastFrame; accN++; lastFrame = now;
    if (acc > 1000) {
      hooks.fps = Math.round((accN * 1000) / acc);
      hooks.updateMs = Math.round((updAcc / accN) * 100) / 100;
      hooks.renderMs = Math.round((rndAcc / accN) * 100) / 100;
      // peli: se i fotogrammi scendono sotto 32 al secondo si tolgono gusci (fino a 4), sopra 55 si rimettono
      const hairy = settings.views.slice(0, viewCount()).some((v) => v.hair && v.hair.amount > 0);
      if (hairy && playing) {
        if (hooks.fps < 32 && hairShells > 4) hairShells -= 2;
        else if (hooks.fps > 55 && hairShells < HAIR_SHELLS) hairShells += 2;
        hands.left.setHairShells(hairShells); hands.right.setHairShells(hairShells);
      }
      hooks.hairShells = hairShells;
      acc = 0; accN = 0; updAcc = 0; rndAcc = 0;
    }
    const t = songTime();
    const u0 = performance.now();
    animate(t);
    const u1 = performance.now();
    updAcc += u1 - u0;
    if (playing && frozen === null && t > plan.end + 0.8) { pos = -LEAD; setPlaying(false); }
    renderViews();
    rndAcc += performance.now() - u1;
    hooks.frames++;
  };
  renderer.setAnimationLoop(loop);

  buildPlan();
  animate(-LEAD);
  playBtn.disabled = false;
  stateEl.textContent = 'Pronte: premi Guarda';

  // ---------- Agganci per i test ----------
  Object.assign(hooks, {
    ready: true,
    THREE,
    /** Ferma il tempo del brano a t secondi (null = di nuovo libero). */
    freeze(t) { frozen = t; },
    /** Per i video dei test: ciclo fermo e un fotogramma disegnato a richiesta all'istante t. */
    manual(on) { renderer.setAnimationLoop(on ? null : loop); },
    renderAt(t) { frozen = t; animate(t); renderViews(); hooks.frames++; },
    settings: () => JSON.parse(JSON.stringify(settings)),
    /** Angoli di tutte le dita: { lp: [apertura, nocca, falangi], ... } (pollici: metacarpo x2, falangi). */
    thetas: () => Object.fromEntries(FINGERS.map((f) => [f, handOf(f).fingers[modelFinger(f)].theta.slice()])),
    /** Posizione delle articolazioni di un dito nel mondo (metacarpo … punta). */
    joints(f) {
      const h = handOf(f), fi = h.fingers[modelFinger(f)];
      fi.fk();
      return fi.out.map((m) => h.toWorld(new THREE.Vector3().setFromMatrixPosition(m)).toArray());
    },
    cue: () => ({ press: cue.press && { ch: cue.press.ch, finger: cue.press.finger }, line: cueLine.visible,
      els: cueEls.map((e) => ({ hidden: e.hidden, text: e.textContent, left: e.style.left, top: e.style.top })) }),
    keyLit(label) {
      const k = label === 'spazio' ? space : label === '⇧L' ? shiftL : label === '⇧R' ? shiftR : keyOf(label);
      const e = kb.entry(k);
      return { lit: !!e.lit, cap: '#' + e.mat.color.getHexString(), finger: '#' + e.color.getHexString(), ink: INK,
        inkMap: e.label.material.map === e.label.userData.ink, onTop: !e.label.material.depthTest, glow: e.glow };
    },
    setSettings(next) { settings = next; saveSettings(settings); syncPanels(); resize(); },
    nails: (side) => Object.fromEntries(Object.entries((side === 'l' ? hands.left : hands.right).nails).map(([f, n]) => {
      n.updateWorldMatrix(true, false);
      return [f, { visible: n.visible, color: '#' + n.material.color.getHexString(), pos: new THREE.Vector3().setFromMatrixPosition(n.matrixWorld).toArray() }];
    })),
    /** Un fotogramma con un aspetto preciso, per i controlli sui materiali. */
    look(i) { applyLook(settings.views[i]); return { opacity: hands.left.material.userData.u.uBase.value, color: '#' + hands.left.material.color.getHexString() }; },
    selectSong(id) { document.querySelector(`[data-song="${id}"]`).click(); },
    setPct(p) { document.querySelector(`[data-pct="${p}"]`).click(); },
    tip(f) {
      const hand = handOf(f);
      return hand.tipWorld(modelFinger(f)).toArray();
    },
    want(f) { return plan.tracks[f].at(songTime()).toArray(); },
    keyTop(label) {
      const k = label === 'spazio' ? space : label === '⇧L' ? shiftL : label === '⇧R' ? shiftR : keyOf(label);
      return kb.topOf(k).toArray();
    },
    /** Punto del tasto dove il dito mira (sui Maiusc il lato vicino alle lettere). */
    keyAim(label) {
      const k = label === 'spazio' ? space : label === '⇧L' ? shiftL : label === '⇧R' ? shiftR : keyOf(label);
      return topOf(k).sub(PAD).toArray();
    },
    keyPress(label) {
      const k = label === 'spazio' ? space : keyOf(label);
      return kb.entry(k).press;
    },
    songTime,
    isPlaying: () => playing,
    camera, cameras, scene, renderer, hands, kb, placeHands, animate,
  });
}
