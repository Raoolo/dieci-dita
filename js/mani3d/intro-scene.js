/* Scena 3D dell'animazione «Guarda come si fa»: la tastiera 3D e le mani di Suona, stile «Sagoma», inquadratura
 * «Dall'alto», luci e colori del palco (body[data-stage]). Niente stanza: solo quello che si vede giocando.
 * Il copione (tempi, tasti, note) è in intro-script.js; qui solo il disegno. Nessuna rete esterna.
 */
import * as THREE from 'three';
import { Keyboard, FINGER_COLORS, TRAVEL, CAP_H } from './keyboard.js';
import { loadHands, disposeHands, FINGER_OF } from './hands.js';
import { Motion, Track, HOVER } from './choreo.js';
import { CAMERAS, SKINS, STYLES, ACTIVE_OPACITY, STAGE_THEMES } from './settings.js';
import { T, DURATION, HUNT_FINGER, buildScript } from './intro-script.js';

const FINGERS = ['lp', 'lr', 'lm', 'li', 'lt', 'rt', 'ri', 'rm', 'rr', 'rp'];
const SIDE_ROW = { l: ['lp', 'lr', 'lm', 'li'], r: ['ri', 'rm', 'rr', 'rp'] };
const SYMPATHY = { rp: 0.16, pr: 0.12, rm: 0.14, mr: 0.14, mi: 0.08, im: 0.08 };
const PAD = new THREE.Vector3(0, 0.0058, 0.0035);
const MOVE_FULL = 0.02;
const MAX_OMEGA = 28;
const OUT = new THREE.Vector3(-0.03, 0.02, 0.24);      // mano sinistra fuori dalla tastiera, in basso (atto 1)
const smooth01 = (u) => { u = Math.min(1, Math.max(0, u)); return u * u * (3 - 2 * u); };
const fingerKey = (f) => FINGER_OF[f[1] === 't' ? 'h' : f[1]];

export class IntroScene {
  /** box: contenitore (la tela lo riempie). o: { layoutId, clock () => secondi, onFrame(t), onEnd(), onCreate(scene), base } */
  static async create(box, o) {
    const s = new IntroScene(box, o);
    // chi chiama tiene subito un riferimento distruggibile: la tela e il contesto nascono prima dei modelli
    if (o && o.onCreate) o.onCreate(s);
    try {
      await s._init();
      if (s.destroyed) throw new Error('animazione chiusa durante il caricamento');
    } catch (e) { s.destroy(); throw e; }
    return s;
  }

  constructor(box, { layoutId = 'it', clock = null, onFrame = null, onEnd = null, base = 'assets/mani/' } = {}) {
    this.box = box;
    this.layoutId = layoutId;
    this.clock = clock || (() => 0);
    this.onFrame = onFrame;
    this.onEnd = onEnd;
    this.base = base;
    this.destroyed = false;
    this.frames = 0;
    this.manual = null;
    this.ended = false;
    this.lastT = null;
    this.time = null;
    this.stage = STAGE_THEMES[document.body.dataset.stage] ? document.body.dataset.stage : 'classica';
  }

  async _init() {
    const st = STAGE_THEMES[this.stage];
    const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer = r;
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.setClearColor(0x000000, 0);
    r.domElement.setAttribute('aria-hidden', 'true');
    r.domElement.className = 'iv-canvas';
    this.box.prepend(r.domElement);

    // luci e piano d'ombra come le mani 3D di Suona (suona3d.js): il fondo è quello del palco (CSS)
    const scene = new THREE.Scene();
    this.scene = scene;
    this.camera = new THREE.PerspectiveCamera(30, 16 / 9, 0.01, 5);
    scene.add(new THREE.HemisphereLight(st.sky, '#2a2030', 1.15));
    const key = new THREE.DirectionalLight(st.key, 2.6);
    key.position.set(-0.25, 0.6, 0.3);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    Object.assign(key.shadow.camera, { left: -0.3, right: 0.3, top: 0.3, bottom: -0.3, near: 0.2, far: 1.2 });
    key.shadow.radius = 6; key.shadow.bias = -0.0004; key.shadow.normalBias = 0.002;
    scene.add(key);
    const rim = new THREE.DirectionalLight(st.rim, 0.6);
    rim.position.set(0.3, 0.25, -0.4);
    scene.add(rim);
    const fill = new THREE.DirectionalLight('#ffe2cc', 0.55);
    fill.position.set(0.05, 0.12, 0.5);
    scene.add(fill);
    const desk = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShadowMaterial({ opacity: 0.35 }));
    desk.rotation.x = -Math.PI / 2; desk.position.y = -0.012; desk.receiveShadow = true;
    scene.add(desk);

    this.layout = window.DD.LAYOUTS[this.layoutId] || window.DD.LAYOUTS.it;
    this.kb = new Keyboard(this.layout);
    this.kb.setTheme({ plate: st.plate, cap: st.cap });
    scene.add(this.kb.group);
    const hands = await loadHands(this.base);
    // smontata mentre arrivavano i modelli: le mani non entrano mai nella scena, si liberano subito
    if (this.destroyed) { disposeHands(hands); throw new Error('animazione chiusa durante il caricamento'); }
    this.hands = hands;
    scene.add(this.hands.left.root, this.hands.right.root);
    this._setupHands();
    this._applyLook();
    this.script = buildScript(window.DD, window.DDSuona, this.layout);
    this._buildMotions();

    this.resizeObs = new ResizeObserver(() => this._resize());
    this.resizeObs.observe(this.box);
    this._resize();
  }

  // ---------- mani: posa di riposo (come in Suona) ----------
  _setupHands() {
    const kb = this.kb, layout = this.layout;
    this.space = kb.spaceKey();
    this.topOf = (k) => kb.topOf(k).add(PAD);
    const home = { lp: 'a', lr: 's', lm: 'd', li: 'f', ri: 'j', rm: 'k', rr: 'l', rp: layout.homeRow[9] };
    const spaceTop = kb.topOf(this.space);
    this.homeTips = {};
    for (const [f, ch] of Object.entries(home)) this.homeTips[f] = this.topOf(kb.byId(ch)).add(new THREE.Vector3(0, 0.0006, 0));
    this.homeTips.lt = new THREE.Vector3(kb.topOf(kb.byId('v')).x + 0.004, spaceTop.y + PAD.y + 0.0012, spaceTop.z - 0.002);
    this.homeTips.rt = new THREE.Vector3(kb.topOf(kb.byId('n')).x - 0.004, spaceTop.y + PAD.y + 0.0012, spaceTop.z - 0.002);
    const mid = (fs) => fs.reduce((x, f) => x + this.homeTips[f].x, 0) / fs.length;
    const pose = {
      l: { wrist: new THREE.Vector3(mid(SIDE_ROW.l) - 0.009, 0.055, 0.12), yaw: 0.16, pitch: -0.1, roll: -0.12 },
      r: { wrist: new THREE.Vector3(mid(SIDE_ROW.r) + 0.009, 0.055, 0.12), yaw: -0.16, pitch: -0.1, roll: 0.12 },
    };
    for (const [side, hand] of [['l', this.hands.left], ['r', this.hands.right]]) {
      const p = pose[side];
      const fwd = new THREE.Vector3(Math.sin(p.yaw), -Math.sin(p.pitch), -Math.cos(p.yaw)).normalize();
      hand.place(p.wrist, fwd, new THREE.Vector3(0, 1, 0).applyAxisAngle(fwd, p.roll));
      for (const fi of Object.values(hand.fingers)) fi.theta = fi.spec.pref.slice();
    }
  }
  _hover(f, key) {
    const p = key === this.space ? new THREE.Vector3(this.homeTips[f].x, CAP_H + PAD.y, this.homeTips[f].z) : this.topOf(key);
    return p.add(new THREE.Vector3(0, HOVER, 0));
  }
  _contact(f, key) { return this._hover(f, key).add(new THREE.Vector3(0, -HOVER - TRAVEL * 0.92, 0)); }

  /** Aspetto delle mani del gioco: stile «Sagoma», pelle media, colori delle dita. */
  _applyLook() {
    const fc = (side) => Object.fromEntries(['thumb', 'index', 'middle', 'ring', 'pinky'].map((mf) => [mf,
      FINGER_COLORS[side + { thumb: 't', index: 'i', middle: 'm', ring: 'r', pinky: 'p' }[mf]]]));
    const look = { skin: SKINS.t3, opacity: STYLES.sagoma.opacity, rimBoost: STYLES.sagoma.rimBoost, fingerTint: 0,
      activeOpacity: ACTIVE_OPACITY, nail: { mode: 'nessuno', color: '#b3243b' }, build: 0, hair: null };
    this.hands.left.setLook({ ...look, fingerColors: fc('l') });
    this.hands.right.setLook({ ...look, fingerColors: fc('r') });
    this.kb.setLabelsOnTop(false);
  }

  /**
   * Movimenti: atto 1 a mano (Motion: il dito esita, preme, resta sopra il tasto), atto 3 a tempi noti (Track,
   * come l'ascolto di Suona). Al cambio le dita sono tutte a casa.
   */
  _buildMotions() {
    const fluent = {};
    for (const f of FINGERS) fluent[f] = [];
    const hunt = this.script.presses.filter((p) => p.kind === 'hunt');
    for (const p of this.script.presses) if (p.kind === 'fluent') fluent[p.finger].push(p);
    // arriva in `end` facendo un tratto `kind` iniziato non prima di `start` (se è in ritardo, il tratto si accorcia)
    const go = (m, start, end, kind, p, key) => {
      const s = Math.max(start, m.end);
      if (s > m.end) m.seg('hold', s - m.end, m.last.p, m.last.key);
      m.seg(kind, Math.max(0.02, end - s), p, key);
    };
    const f = HUNT_FINGER;
    const m = new Motion(this.homeTips[f], TRAVEL);
    for (const p of hunt) {
      const key = this.kb.byId(p.id);
      if (!key) continue;
      if (p.search) {
        const sk = this.kb.byId(p.search);
        go(m, p.t - 0.62, p.t - 0.4, 'move', this._hover(f, sk), sk);
        go(m, p.t - 0.3, p.t - 0.12, 'move', this._hover(f, key), key);
      } else go(m, p.t - 0.5, p.t - 0.12, 'move', this._hover(f, key), key);
      go(m, p.t - 0.12, p.t, 'down', this._contact(f, key), key);
      m.seg('hold', 0.1, this._contact(f, key), key);
      m.seg('up', 0.1, this._hover(f, key), null);
    }
    go(m, T.ten, T.home - 0.15, 'move', this.homeTips[f], null);
    this.hunt = m;
    this.fluent = {};
    for (const g of FINGERS) {
      const presses = fluent[g].map((p) => ({ key: this.kb.byId(p.id), tc: p.t, tr: p.tr })).filter((p) => p.key);
      this.fluent[g] = new Track(this.homeTips[g], presses, (k) => this._hover(g, k).sub(new THREE.Vector3(0, HOVER, 0)), TRAVEL);
    }
    // tasti sbagliati: rossi da quando si premono per mezzo secondo, poi sfumano
    this.wrong = hunt.filter((p) => p.wrong).map((p) => ({ t: p.t, key: this.kb.byId(p.id) }));
  }

  /** Quanto si è ancora «a un dito» (1) o a dieci dita (0). */
  _peck(t) { return 1 - smooth01((t - T.ten) / (T.home - T.ten)); }

  // ---------- un istante della storia ----------
  _animate(t) {
    const peck = this._peck(t);
    const ten = t >= T.home;
    const want = {}, press = new Map(), aim = new Map(), aimBy = new Map(), move = {}, src = {};
    for (const f of FINGERS) {
      const m = ten ? this.fluent[f] : f === HUNT_FINGER ? this.hunt : null;
      src[f] = m;
      want[f] = m ? m.at(t).clone() : this.homeTips[f].clone();
      if (m && m.contactKey) press.set(m.contactKey, Math.max(press.get(m.contactKey) || 0, m.depth));
      if (m && m.aimKey && m.aim >= (aim.get(m.aimKey) || 0)) { aim.set(m.aimKey, m.aim); aimBy.set(m.aimKey, f); }
      move[f] = Math.max(smooth01(want[f].distanceTo(this.homeTips[f]) / MOVE_FULL), m && m.aimKey ? m.aim : 0);
    }
    const delta = {};
    for (const f of FINGERS) delta[f] = want[f].clone().sub(this.homeTips[f]);
    // dieci dita: simpatia tra dita vicine e polso che segue poco (come in Suona)
    const normal = {};
    for (const f of FINGERS) normal[f] = want[f].clone();
    for (const side of ['l', 'r']) {
      const row = SIDE_ROW[side];
      row.forEach((f, i) => {
        if (delta[f].length() > 0.002) return;
        const off = new THREE.Vector3();
        for (const j of [i - 1, i + 1]) {
          const n = row[j];
          if (!n) continue;
          const k = SYMPATHY[f[1] + n[1]] || 0.08;
          off.x += delta[n].x * k * 0.5; off.z += delta[n].z * k * 0.5; off.y += Math.max(0, delta[n].y) * k;
        }
        normal[f].add(off);
      });
    }
    const wrist = {};
    for (const side of ['l', 'r']) {
      const goal = new THREE.Vector3();
      let wsum = 0;
      for (const f of SIDE_ROW[side]) { const d = delta[f].clone(); d.y = 0; const w = d.length(); goal.addScaledVector(d, w); wsum += w; }
      if (wsum > 1e-6) goal.multiplyScalar(0.4 / wsum);
      if (goal.length() > 0.02) goal.setLength(0.02);
      // un dito solo: la mano destra va dietro all'indice, sollevata; la sinistra è fuori dalla tastiera
      const solo = side === 'r'
        ? new THREE.Vector3(delta[HUNT_FINGER].x * 0.85, 0.016 + Math.max(0, delta[HUNT_FINGER].y) * 0.3, delta[HUNT_FINGER].z * 0.85)
        : OUT.clone();
      wrist[side] = goal.lerp(solo, peck);
      if (peck > 0) {
        for (const f of [...SIDE_ROW[side], side + 't']) {
          if (f === HUNT_FINGER) continue;
          // le altre dita restano chiuse e alte, dietro al polso
          const lifted = this.homeTips[f].clone().add(wrist[side]).add(new THREE.Vector3(0, 0.012, 0.004));
          normal[f].lerp(lifted, peck);
        }
      }
    }
    const dt = this.lastT === null ? Infinity : t - this.lastT;
    const maxStep = dt > 0 && dt <= 0.1 ? MAX_OMEGA * dt : Infinity;
    this.lastT = t;
    for (const side of ['l', 'r']) {
      const hand = side === 'l' ? this.hands.left : this.hands.right;
      hand.root.position.copy(hand.home).add(wrist[side]);
      hand.root.updateMatrixWorld(true);
    }
    for (const f of FINGERS) {
      const hand = f[0] === 'l' ? this.hands.left : this.hands.right;
      hand.reach(fingerKey(f), normal[f], maxStep);
    }
    this.hands.left.apply(); this.hands.right.apply();
    // come nel gioco: il dito che si muove si colora, il tasto mirato si accende, quello sbagliato diventa rosso
    const tints = { l: {}, r: {} };
    for (const f of FINGERS) {
      if (move[f] <= 0) continue;
      const m = src[f];
      tints[f[0]][fingerKey(f)] = [FINGER_COLORS[f], m && m.aimKey ? m.aim : 0, move[f]];
    }
    this.hands.left.setFingers(tints.l); this.hands.right.setFingers(tints.r);
    const err = new Map();
    for (const w of this.wrong) {
      const u = t - w.t;
      const a = u < 0 ? 0 : u < 0.5 ? 1 : 1 - smooth01((u - 0.5) / 0.25);
      if (a > 0) err.set(w.key, Math.max(err.get(w.key) || 0, a));
    }
    for (const e of this.kb.all) {
      const isErr = err.get(e.key) || 0;
      this.kb.set(e.key, press.get(e.key) || 0, isErr > 0 ? 0 : aim.get(e.key) || 0, aimBy.get(e.key) || null);
      this.kb.setError(e.key, isErr);
    }
    this.kb.update();
    this.kb.setLabelsOnTop(false);
    this.state = { press, aim, move, err };
  }

  /** Inquadratura «Dall'alto» di Suona: tastiera intera nel riquadro, centrata in verticale (come suona3d.js). */
  _fit() {
    const w = this.box.clientWidth, h = this.box.clientHeight;
    if (!w || !h) return;
    const c = CAMERAS.piombo, cam = this.camera;
    cam.fov = c.fov; cam.aspect = w / h; cam.updateProjectionMatrix();
    const look = new THREE.Vector3(-0.002, 0, -0.01);
    const dir = new THREE.Vector3(...c.pos).sub(new THREE.Vector3(...c.look)).normalize();
    const box = [];
    for (const x of [-0.158, 0.158]) for (const y of [0, 0.02]) for (const z of [-0.052, 0.047]) box.push(new THREE.Vector3(x, y, z));
    const fits = (d) => {
      cam.position.copy(look).addScaledVector(dir, d); cam.lookAt(look); cam.updateMatrixWorld(true);
      return box.every((p) => { const v = p.clone().project(cam); return Math.abs(v.x) <= 0.9 && Math.abs(v.y) <= 0.8 && v.z < 1; });
    };
    const fitDist = () => { let lo = 0.12, hi = 2; for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (fits(m)) hi = m; else lo = m; } fits(hi); };
    for (let k = 0; k < 4; k++) {
      fitDist();
      const ys = box.map((p) => p.clone().project(cam).y);
      const mid = (Math.max(...ys) + Math.min(...ys)) / 2;
      if (Math.abs(mid) < 0.02) break;
      look.z -= mid * 0.06;
    }
    fitDist();
  }

  _resize() {
    if (!this.renderer) return;
    const w = this.box.clientWidth, h = this.box.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this._fit();
    if (this.manual !== null) this.renderAt(this.manual);
  }

  _render(t) {
    this._animate(t);
    this.renderer.render(this.scene, this.camera);
    this.frames++;
    this.time = t;
    if (this.onFrame) this.onFrame(t);
  }

  /** Parte (o riparte) dal tempo che dà l'orologio. */
  play() {
    if (!this.renderer) return;
    this.manual = null;
    this.ended = false;
    this.lastT = null;
    this.renderer.setAnimationLoop(() => {
      if (this.destroyed) return;
      const t = Math.max(0, this.clock());
      this._render(Math.min(t, DURATION));
      if (t >= DURATION && !this.ended) {
        this.ended = true;
        this.renderer.setAnimationLoop(null);      // ultimo fotogramma fermo: niente lavoro per la scheda video
        if (this.onEnd) this.onEnd();
      }
    });
  }

  stop() { if (this.renderer) this.renderer.setAnimationLoop(null); }

  /** Un fotogramma fermo all'istante t (anteprima, test, esportazione video). */
  renderAt(t) {
    if (!this.renderer) return;
    this.renderer.setAnimationLoop(null);
    if (this.manual === null || t < this.manual || t - this.manual > 0.1) this.lastT = null;
    this.manual = t;
    this._render(t);
  }

  /** Test: tasti premuti adesso (id), tasti rossi, mano sinistra in vista e punte degli indici. */
  probe() {
    const ids = (m, min) => { const out = []; for (const [k, d] of m) if (d > min) out.push(k.k); return out; };
    const tip = (f) => { const h = f[0] === 'l' ? this.hands.left : this.hands.right; return h.tipWorld(fingerKey(f)).toArray(); };
    const lw = this.hands.left.tipWorld('index').project(this.camera);
    return { t: this.time, pressed: ids(this.state.press, 0.3), red: ids(this.state.err, 0.5), lit: ids(this.state.aim, 0.5),
      leftInView: Math.abs(lw.x) < 1 && Math.abs(lw.y) < 1, tips: { li: tip('li'), ri: tip('ri') }, frames: this.frames };
  }

  /** Smonta tutto: ciclo, osservatori, geometrie, texture, contesto WebGL e tela. */
  destroy() {
    this.destroyed = true;
    if (this.resizeObs) { this.resizeObs.disconnect(); this.resizeObs = null; }
    const r = this.renderer;
    if (r) r.setAnimationLoop(null);
    if (this.kb) { this.kb.dispose(); this.kb = null; }
    if (this.scene) {
      const geos = new Set(), mats = new Set(), texs = new Set();
      this.scene.traverse((o) => {
        if (o.geometry) geos.add(o.geometry);
        const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
        for (const m of ms) { mats.add(m); for (const v of Object.values(m)) if (v && v.isTexture) texs.add(v); }
      });
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
      for (const x of texs) x.dispose();
      this.scene.clear();
      this.scene = null;
    }
    if (r) {
      this.renderer = null;
      r.dispose();
      try { r.forceContextLoss(); } catch (e) { /* contesto già perso */ }
      r.domElement.remove();
    }
  }
}
