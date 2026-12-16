/* Scena 3D dell'animazione «Guarda come si fa»: scrivania, monitor, una sagoma semplice di busto e testa, la tastiera
 * e le mani 3D di Suona. Le mani sono le stesse due volte: sulla tastiera con la pelle piena (le mani di chi scrive)
 * e, nell'ultimo atto, sul monitor in stile Sagoma, viste dalla camera del gioco (render su texture). Così sullo
 * schermo si muovono esattamente come quelle sulla tastiera.
 * Il copione (tempi, tasti, note, camera) è in intro-script.js; qui solo il disegno. Nessuna rete esterna.
 */
import * as THREE from 'three';
import { Keyboard, FINGER_COLORS, TRAVEL, CAP_H } from './keyboard.js';
import { loadHands, disposeHands, FINGER_OF } from './hands.js';
import { Motion, Track, HOVER } from './choreo.js';
import { CAMERAS, SKINS, STYLES, ACTIVE_OPACITY } from './settings.js';
import { T, DURATION, BACKSPACE, buildScript, cameraAt, typedAt } from './intro-script.js';

const FINGERS = ['lp', 'lr', 'lm', 'li', 'lt', 'rt', 'ri', 'rm', 'rr', 'rp'];
const SIDE_ROW = { l: ['lp', 'lr', 'lm', 'li'], r: ['ri', 'rm', 'rr', 'rp'] };
const SYMPATHY = { rp: 0.16, pr: 0.12, rm: 0.14, mr: 0.14, mi: 0.08, im: 0.08 };
const PAD = new THREE.Vector3(0, 0.0058, 0.0035);
const MOVE_FULL = 0.02;
const MAX_OMEGA = 28;
const LAYER_WORLD = 1;          // scrivania, monitor, sagoma: li vede solo la camera della scena, non quella del gioco
const smooth01 = (u) => { u = Math.min(1, Math.max(0, u)); return u * u * (3 - 2 * u); };
const lerp = (a, b, u) => a + (b - a) * u;

/** Colori per palco (body[data-stage]), in tono con Suona. */
const PALETTE = {
  classica: { room: '#1d1722', desk: '#4a3a33', body: '#8a6a5e', hair: '#2b1f1c', screen: '#16111b', plate: '#241d29', cap: '#3a3141', beam: '#ffe6b8', ink: '#f4ecdc' },
  pop: { room: '#22121a', desk: '#4b2f2c', body: '#97675f', hair: '#2e1c1a', screen: '#1d0f16', plate: '#2b1520', cap: '#472a39', beam: '#ffd1b8', ink: '#fff0e8' },
  elettronica: { room: '#070c14', desk: '#1d2533', body: '#6b6475', hair: '#1c1a22', screen: '#050a12', plate: '#0a1019', cap: '#18243a', beam: '#9ff0ff', ink: '#e6f4ff' },
  popolare: { room: '#21130e', desk: '#5a4030', body: '#8c6a54', hair: '#2a1c14', screen: '#1a100c', plate: '#2a1610', cap: '#3f2b25', beam: '#ffe8b0', ink: '#fff4e0' },
};

const MONITOR = { z: -0.4, y: 0.3, w: 0.6, h: 0.375 };
const SCREEN_W = 1024, SCREEN_H = 640;
const HANDS_FRAC = 0.66;        // parte bassa dello schermo dove compaiono le mani del gioco

export class IntroScene {
  /** box: contenitore (la tela lo riempie). o: { layoutId, clock () => secondi, onFrame(t), onEnd(), base } */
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
    this.stage = PALETTE[document.body.dataset.stage] ? document.body.dataset.stage : 'classica';
  }

  async _init() {
    const pal = PALETTE[this.stage];
    this.pal = pal;
    const r = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    this.renderer = r;
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.shadowMap.autoUpdate = false;
    r.domElement.setAttribute('aria-hidden', 'true');
    r.domElement.className = 'iv-canvas';
    this.box.appendChild(r.domElement);

    const scene = new THREE.Scene();
    this.scene = scene;
    this.roomColor = new THREE.Color(pal.room);
    this.screenColor = new THREE.Color(pal.screen);
    scene.background = this.roomColor;
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.01, 6);
    this.camera.layers.enable(LAYER_WORLD);

    // luci come in Suona, più una luce calda dello schermo sul viso
    scene.add(new THREE.HemisphereLight('#fff3e6', '#2a2030', 1.1));
    const key = new THREE.DirectionalLight('#fff1e0', 2.4);
    key.position.set(-0.3, 0.7, 0.35);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    Object.assign(key.shadow.camera, { left: -0.3, right: 0.3, top: 0.3, bottom: -0.3, near: 0.2, far: 1.6 });
    key.shadow.radius = 6; key.shadow.bias = -0.0004; key.shadow.normalBias = 0.002;
    scene.add(key);
    const rim = new THREE.DirectionalLight('#c9b8ff', 0.6);
    rim.position.set(0.3, 0.25, -0.4);
    scene.add(rim);
    const fill = new THREE.DirectionalLight('#ffe2cc', 0.5);
    fill.position.set(0.05, 0.12, 0.5);
    scene.add(fill);
    this.glowLight = new THREE.PointLight(pal.beam, 0.12, 1.2, 2);
    this.glowLight.position.set(0, MONITOR.y, MONITOR.z + 0.08);
    scene.add(this.glowLight);

    const world = (m) => { m.traverse((o) => o.layers.set(LAYER_WORLD)); scene.add(m); return m; };
    // scrivania
    const desk = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.04, 0.95), new THREE.MeshStandardMaterial({ color: pal.desk, roughness: 0.9 }));
    desk.position.set(0, -0.032, -0.15);
    desk.receiveShadow = true;
    world(desk);
    // monitor: cornice, piede, schermo (testo su canvas) e, sotto, le mani del gioco (render su texture)
    const dark = new THREE.MeshStandardMaterial({ color: '#141016', roughness: 0.55, metalness: 0.2 });
    const bezel = new THREE.Mesh(new THREE.BoxGeometry(MONITOR.w + 0.025, MONITOR.h + 0.025, 0.018), dark);
    bezel.position.set(0, MONITOR.y, MONITOR.z - 0.01);
    world(bezel);
    const neck = new THREE.Mesh(new THREE.BoxGeometry(0.04, MONITOR.y - MONITOR.h / 2 + 0.02, 0.02), dark);
    neck.position.set(0, (MONITOR.y - MONITOR.h / 2) / 2 - 0.01, MONITOR.z - 0.035);
    world(neck);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.008, 0.13), dark);
    foot.position.set(0, -0.008, MONITOR.z - 0.03);
    world(foot);
    this.screenCanvas = document.createElement('canvas');
    this.screenCanvas.width = SCREEN_W; this.screenCanvas.height = SCREEN_H;
    this.screenTex = new THREE.CanvasTexture(this.screenCanvas);
    this.screenTex.colorSpace = THREE.SRGBColorSpace;
    this.screenTex.anisotropy = 4;
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(MONITOR.w, MONITOR.h), new THREE.MeshBasicMaterial({ map: this.screenTex, toneMapped: false }));
    screen.position.set(0, MONITOR.y, MONITOR.z);
    world(screen);
    this.rt = new THREE.WebGLRenderTarget(1024, Math.round(1024 * (MONITOR.h * HANDS_FRAC) / MONITOR.w), { samples: 4 });
    this.rt.texture.colorSpace = THREE.SRGBColorSpace;
    const handsH = MONITOR.h * HANDS_FRAC;
    this.handsPane = new THREE.Mesh(new THREE.PlaneGeometry(MONITOR.w, handsH),
      new THREE.MeshBasicMaterial({ map: this.rt.texture, transparent: true, opacity: 0, toneMapped: false }));
    this.handsPane.position.set(0, MONITOR.y - MONITOR.h / 2 + handsH / 2, MONITOR.z + 0.0006);
    world(this.handsPane);
    this.gameCam = new THREE.PerspectiveCamera(26, MONITOR.w / handsH, 0.01, 5);

    this._buildPerson();

    this.layout = window.DD.LAYOUTS[this.layoutId] || window.DD.LAYOUTS.it;
    this.kb = new Keyboard(this.layout);
    this.kb.setTheme({ plate: pal.plate, cap: pal.cap });
    scene.add(this.kb.group);
    const hands = await loadHands(this.base);
    // smontata mentre arrivavano i modelli: le mani non entrano mai nella scena, si liberano subito
    if (this.destroyed) { disposeHands(hands); throw new Error('animazione chiusa durante il caricamento'); }
    this.hands = hands;
    scene.add(this.hands.left.root, this.hands.right.root);
    this._setupHands();
    this.script = buildScript(window.DD, window.DDSuona, this.layout);
    this._buildMotions();
    this._fitGameCam();

    this.resizeObs = new ResizeObserver(() => this._resize());
    this.resizeObs.observe(this.box);
    this._resize();
    this._drawScreen(0, true);
  }

  // ---------- sagoma: busto, testa, braccia ----------
  _buildPerson() {
    const mat = new THREE.MeshStandardMaterial({ color: this.pal.body, roughness: 0.9 });
    this.bodyMat = mat;
    const person = new THREE.Group();
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.13, 0.26, 6, 18), mat);
    torso.scale.set(1.25, 1, 0.75);
    torso.position.set(0, 0.06, 0.53);
    this.torso = torso;
    person.add(torso);
    // testa: perno sul collo, si china verso la tastiera e si alza verso lo schermo
    const headPivot = new THREE.Group();
    headPivot.position.set(0, 0.33, 0.5);
    const neckM = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.08, 14), mat);
    neckM.position.y = 0.02;
    headPivot.add(neckM);
    // testa: un ovale morbido con i capelli, senza viso disegnato (lo sguardo lo dice il fascio di luce)
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.09, 32, 24), mat);
    head.scale.set(0.84, 1.12, 0.96);
    head.position.set(0, 0.12, -0.01);
    headPivot.add(head);
    // capelli: calotta concentrica alla testa (figlia della testa, quindi stessa forma ovale), appena più grande
    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.09 * 1.05, 48, 20, 0, Math.PI * 2, 0, Math.PI * 0.56),
      new THREE.MeshStandardMaterial({ color: this.pal.hair, roughness: 0.8 }));
    hair.rotation.x = 0.5;                      // copre la nuca e la cima, lascia libera la fronte
    head.add(hair);
    this.eyeLocal = new THREE.Vector3(0, 0.13, -0.1);
    this.headPivot = headPivot;
    person.add(headPivot);
    // braccia: spalla, gomito, polso (il polso segue la mano)
    this.limbs = {};
    for (const side of ['l', 'r']) {
      const sx = side === 'l' ? -1 : 1;
      const upper = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 14, 1, true), mat);
      const fore = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 14, 1, true), mat);
      const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.03, 14, 10), mat);
      const shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.042, 16, 12), mat);
      person.add(upper, fore, elbow, shoulder);
      this.limbs[side] = { upper, fore, elbow, shoulder,
        S: new THREE.Vector3(sx * 0.165, 0.29, 0.52), E: new THREE.Vector3(sx * 0.2, 0.035, 0.36) };
      shoulder.position.copy(this.limbs[side].S);
      elbow.position.copy(this.limbs[side].E);
    }
    person.traverse((o) => { o.layers.set(LAYER_WORLD); if (o.isMesh) o.castShadow = false; });
    this.scene.add(person);
    this.person = person;
    // sguardo: un fascio tenue dagli occhi al punto guardato
    const beamGeo = new THREE.CylinderGeometry(0.003, 0.02, 1, 20, 1, true);
    beamGeo.translate(0, -0.5, 0);
    this.beam = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color: this.pal.beam, transparent: true, opacity: 0.16,
      depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false }));
    this.beam.layers.set(LAYER_WORLD);
    this.scene.add(this.beam);
    this.gaze = new THREE.Vector3(0, 0, 0.02);
  }

  _limb(mesh, a, b, r0, r1) {
    const d = b.clone().sub(a);
    mesh.position.copy(a).addScaledVector(d, 0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
    mesh.scale.set((r0 + r1) / 2, d.length(), (r0 + r1) / 2);
  }

  // ---------- mani: posa di riposo (come in Suona) ----------
  _setupHands() {
    const kb = this.kb, layout = this.layout;
    const shiftL = kb.shiftKey('lp'), shiftR = kb.shiftKey('rp');
    this.space = kb.spaceKey();
    this.backspace = layout.rows[0].find((k) => k.label === BACKSPACE) || null;
    this.topOf = (k) => {
      const p = kb.topOf(k).add(PAD);
      if (k === shiftL) p.x = kb.edgeOf(k, 'right') - 0.55 * 0.019;
      if (k === shiftR) p.x = kb.edgeOf(k, 'left') + 0.6 * 0.019;
      return p;
    };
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
      hand.armDir = fwd.clone().negate();
    }
  }
  _key(id) { return id === BACKSPACE ? this.backspace : this.kb.byId(id); }
  _hover(f, key) {
    const p = key === this.space ? new THREE.Vector3(this.homeTips[f].x, CAP_H + PAD.y, this.homeTips[f].z) : this.topOf(key);
    return p.add(new THREE.Vector3(0, HOVER, 0));
  }
  _contact(f, key) { return this._hover(f, key).add(new THREE.Vector3(0, -HOVER - TRAVEL * 0.92, 0)); }

  /**
   * Movimenti: atto 1 a mano (Motion: il dito esita, cerca, preme, resta sopra il tasto), atto 3 a tempi noti
   * (Track, come l'ascolto di Suona). Al cambio le dita sono tutte a casa.
   */
  _buildMotions() {
    const hunt = {}, fluent = {};
    for (const f of FINGERS) { hunt[f] = []; fluent[f] = []; }
    for (const p of this.script.presses) (p.kind === 'hunt' ? hunt : fluent)[p.finger].push(p);
    // arriva in `end` facendo un tratto `kind` iniziato non prima di `start` (se è in ritardo, il tratto si accorcia)
    const go = (m, start, end, kind, p, key) => {
      const s = Math.max(start, m.end);
      if (s > m.end) m.seg('hold', s - m.end, m.last.p, m.last.key);
      m.seg(kind, Math.max(0.02, end - s), p, key);
    };
    this.hunt = {};
    for (const f of FINGERS) {
      const m = new Motion(this.homeTips[f], TRAVEL);
      const list = hunt[f];
      list.forEach((p, i) => {
        const key = this._key(p.id);
        if (!key) return;
        const tc = p.t;
        if (p.search) {
          const sk = this._key(p.search);
          go(m, tc - 1.15, tc - 0.8, 'move', this._hover(f, sk), sk);
          go(m, tc - 0.45, tc - 0.14, 'move', this._hover(f, key), key);
        } else go(m, tc - 0.6, tc - 0.12, 'move', this._hover(f, key), key);
        go(m, tc - 0.12, tc, 'down', this._contact(f, key), key);
        m.seg('hold', 0.12, this._contact(f, key), key);
        m.seg('up', 0.1, this._hover(f, key), null);
        const next = list[i + 1];
        // pausa lunga: il dito torna a casa; poi alla fine dell'atto tutte le dita tornano a casa
        if (!next || next.t - tc > 2.2) go(m, tc + 0.45, tc + 0.85, 'move', this.homeTips[f], null);
      });
      if (m.last.p.distanceTo(this.homeTips[f]) > 1e-4) go(m, T.look, T.home - 0.1, 'move', this.homeTips[f], null);
      this.hunt[f] = m;
      const presses = fluent[f].map((p) => ({ key: this._key(p.id), tc: p.t, tr: p.tr })).filter((p) => p.key);
      fluent[f] = new Track(this.homeTips[f], presses, (k) => this._hover(f, k).sub(new THREE.Vector3(0, HOVER, 0)), TRAVEL);
    }
    this.fluent = fluent;
  }

  /** Quanto le mani sono «a caccia» (1) o a dieci dita (0). */
  _peck(t) { return 1 - smooth01((t - T.look) / (T.home - T.look)); }

  // ---------- un istante della storia ----------
  _animate(t) {
    const peck = this._peck(t);
    const fluentNow = t >= T.home;
    const want = {}, press = new Map(), aim = new Map(), move = {}, src = {};
    for (const f of FINGERS) {
      const m = fluentNow ? this.fluent[f] : this.hunt[f];
      src[f] = m;
      want[f] = m.at(t).clone();
      if (m.contactKey) press.set(m.contactKey, Math.max(press.get(m.contactKey) || 0, m.depth));
      if (m.aimKey) aim.set(m.aimKey, Math.max(aim.get(m.aimKey) || 0, m.aim));
      move[f] = Math.max(smooth01(want[f].distanceTo(this.homeTips[f]) / MOVE_FULL), m.aimKey ? m.aim : 0);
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
      // a caccia: la mano intera va dietro all'indice, sollevata; le altre dita restano chiuse e alte
      const idx = side + 'i';
      const hunt = new THREE.Vector3(delta[idx].x * 0.85, 0.016 + Math.max(0, delta[idx].y) * 0.3, delta[idx].z * 0.85);
      wrist[side] = goal.lerp(hunt, peck);
      if (peck > 0) {
        for (const f of [...SIDE_ROW[side], side + 't']) {
          if (f === idx) continue;
          const own = src[f].contactKey || delta[f].length() > 0.004;
          const lifted = this.homeTips[f].clone().add(wrist[side]).add(new THREE.Vector3(0, 0.012, 0.004));
          normal[f].lerp(own ? want[f] : lifted, peck);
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
      hand.reach(FINGER_OF[f[1] === 't' ? 'h' : f[1]], normal[f], maxStep);
    }
    this.hands.left.apply(); this.hands.right.apply();
    this.state = { press, aim, move, src };
    this._animatePerson(t, peck);
  }

  _animatePerson(t, peck) {
    // testa china sulla tastiera (con piccoli scatti verso il tasto cercato), poi su verso lo schermo
    const look = 1 - smooth01((t - T.look) / 1.3);
    const target = new THREE.Vector3();
    if (look > 0.001) {
      // atto 1: guarda il dito che cerca (quello che si sta muovendo di più)
      let best = null, bd = -1;
      for (const f of ['li', 'ri', 'rt']) { const d = this.state.move[f]; if (d > bd) { bd = d; best = f; } }
      const hand = best[0] === 'l' ? this.hands.left : this.hands.right;
      const tip = hand.tipWorld(FINGER_OF[best[1] === 't' ? 'h' : best[1]]);
      target.copy(bd > 0.05 ? tip : new THREE.Vector3(0, 0, 0.01));
    }
    const screen = new THREE.Vector3(0, MONITOR.y + 0.03, MONITOR.z);
    target.lerp(screen, 1 - look);
    const dt = this.lastPersonT === undefined || this.lastPersonT === null ? Infinity : t - this.lastPersonT;
    this.lastPersonT = t;
    const k = Number.isFinite(dt) && dt > 0 && dt < 0.2 ? 1 - Math.exp(-dt / 0.18) : 1;
    this.gaze.lerp(target, k);
    // la testa guarda il punto: inclinazione e rotazione dal perno del collo
    const pv = this.headPivot;
    const eye = new THREE.Vector3(0, pv.position.y + 0.13, pv.position.z - 0.1);
    const d = this.gaze.clone().sub(eye);
    const pitch = Math.atan2(d.y, Math.hypot(d.z, d.x)) * 0.75;
    const yaw = Math.atan2(-d.x, -d.z) * 0.6;
    pv.rotation.set(pitch, yaw, 0, 'YXZ');
    this.torso.rotation.x = -0.12 * peck;
    this.torso.position.z = 0.53 - 0.025 * peck;
    pv.position.z = 0.5 - 0.05 * peck;
    pv.position.y = 0.33 - 0.015 * peck;
    pv.updateMatrixWorld(true);
    const eyeW = pv.localToWorld(this.eyeLocal.clone());
    const bd = this.gaze.clone().sub(eyeW);
    this.beam.position.copy(eyeW);
    this.beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), bd.clone().normalize());
    this.beam.scale.set(1, bd.length(), 1);
    // il fascio sfuma quando compaiono le mani sul monitor
    this.beam.material.opacity = 0.16 * (1 - smooth01((t - T.screen) / 1.2));
    this.beam.visible = this.beam.material.opacity > 0.005;
    // braccia: dal polso della mano al gomito e alla spalla
    for (const side of ['l', 'r']) {
      const L = this.limbs[side];
      const hand = side === 'l' ? this.hands.left : this.hands.right;
      const W = hand.root.position.clone().addScaledVector(hand.armDir, 0.045);
      const E = L.E.clone().add(new THREE.Vector3(0, 0.6, 0.15).multiplyScalar(hand.root.position.y - hand.home.y));
      L.elbow.position.copy(E);
      this._limb(L.fore, W, E, 0.021, 0.028);
      this._limb(L.upper, E, L.S, 0.03, 0.038);
    }
  }

  // ---------- schermo del monitor ----------
  _drawScreen(t, force = false) {
    const typed = typedAt(this.script.typing, t);
    const lineIdx = t >= T.act3 - 0.4 ? 1 : 0;
    const up = smooth01((t - T.screen) / 0.9);
    const blink = Math.floor(t * 2) % 2;
    const sig = `${lineIdx}|${typed[lineIdx].length}|${typed[lineIdx].map((c) => c.ch + c.ok).join('')}|${Math.round(up * 30)}|${blink}`;
    if (!force && sig === this.screenSig) return;
    this.screenSig = sig;
    const c = this.screenCanvas.getContext('2d');
    const W = SCREEN_W, H = SCREEN_H;
    const g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, this.pal.screen); g.addColorStop(1, '#000000');
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    // in alto il nome, come la pagina del gioco
    c.fillStyle = this.pal.ink; c.globalAlpha = 0.55;
    c.font = '600 26px "Atkinson Hyperlegible Next", system-ui, sans-serif';
    c.textBaseline = 'top';
    c.fillText('Dieci dita · Suona', 36, 26);
    c.globalAlpha = 1;
    const target = this.script.lines[lineIdx];
    const line = typed[lineIdx];
    const size = Math.min(lineIdx ? 52 : 96, (W - 120) / (Math.max(target.length, 8) * 0.62));
    c.font = `600 ${size}px "Chakra Petch", ui-monospace, monospace`;
    c.textBaseline = 'middle';
    const adv = size * 0.62;
    // prima al centro dello schermo; quando arrivano le mani sale in alto, come la striscia di Suona
    const y = lerp(H * 0.5, H * (1 - HANDS_FRAC) * 0.62, up);
    const shown = Math.max(target.length, line.length);
    const x0 = (W - shown * adv) / 2;
    for (let i = 0; i < shown; i++) {
      const x = x0 + i * adv + adv / 2;
      const typedCh = line[i];
      c.textAlign = 'center';
      if (typedCh) {
        c.fillStyle = typedCh.ok ? (FINGER_COLORS[typedCh.finger] || this.pal.ink) : '#ff6b6b';
        c.fillText(typedCh.ch === ' ' ? '·' : typedCh.ch, x, y);
        if (!typedCh.ok) { c.fillRect(x - adv * 0.4, y + size * 0.5, adv * 0.8, 5); }
      } else if (target[i]) {
        c.fillStyle = this.pal.ink; c.globalAlpha = 0.22;
        c.fillText(target[i] === ' ' ? '·' : target[i], x, y);
        c.globalAlpha = 1;
      }
    }
    if (blink && t < T.end) {
      c.fillStyle = this.pal.ink;
      c.fillRect(x0 + line.length * adv + 2, y - size * 0.48, 4, size * 0.96);
    }
    this.screenTex.needsUpdate = true;
  }

  /** Camera del gioco (inquadratura «Davanti» di Suona) per le mani sul monitor: tastiera intera nel riquadro. */
  _fitGameCam() {
    const c = CAMERAS.attuale, cam = this.gameCam;
    cam.fov = c.fov; cam.updateProjectionMatrix();
    const look = new THREE.Vector3(-0.002, 0, -0.01);
    const dir = new THREE.Vector3(...c.pos).sub(new THREE.Vector3(...c.look)).normalize();
    const box = [];
    for (const x of [-0.158, 0.158]) for (const y of [0, 0.02]) for (const z of [-0.052, 0.047]) box.push(new THREE.Vector3(x, y, z));
    const fits = (d) => {
      cam.position.copy(look).addScaledVector(dir, d); cam.lookAt(look); cam.updateMatrixWorld(true);
      return box.every((p) => { const v = p.clone().project(cam); return Math.abs(v.x) <= 0.95 && Math.abs(v.y) <= 0.9 && v.z < 1; });
    };
    let lo = 0.12, hi = 2;
    for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (fits(m)) hi = m; else lo = m; }
    fits(hi);
  }

  _resize() {
    if (!this.renderer) return;
    const w = this.box.clientWidth, h = this.box.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.aspect = w / h;
    if (this.manual !== null) this.renderAt(this.manual);
  }

  _placeCamera(t) {
    const k = cameraAt(t);
    const cam = this.camera;
    // schermi stretti (telefono in verticale): apertura più ampia, così mani e monitor restano in vista
    const widen = this.aspect < 1.5 ? Math.min(1.9, 1.5 / this.aspect) : 1;
    cam.fov = Math.min(80, k.fov * widen);
    cam.aspect = this.aspect || 16 / 9;
    cam.position.set(...k.pos);
    cam.lookAt(new THREE.Vector3(...k.look));
    cam.updateProjectionMatrix();
  }

  _look(game) {
    const fc = (side) => Object.fromEntries(['thumb', 'index', 'middle', 'ring', 'pinky'].map((mf) => [mf,
      FINGER_COLORS[mf === 'thumb' ? 'th' : side + { index: 'i', middle: 'm', ring: 'r', pinky: 'p' }[mf]]]));
    const look = game
      ? { skin: SKINS.t3, opacity: STYLES.sagoma.opacity, rimBoost: STYLES.sagoma.rimBoost, activeOpacity: ACTIVE_OPACITY }
      : { skin: SKINS.t3, opacity: 1, rimBoost: 0, activeOpacity: 1 };
    const nail = { mode: 'nessuno', color: '#b3243b' };
    this.hands.left.setLook({ ...look, nail, fingerColors: fc('l'), build: 0, hair: null });
    this.hands.right.setLook({ ...look, nail, fingerColors: fc('r'), build: 0, hair: null });
    // il gioco colora la punta del dito che suona e accende il tasto; sulla tastiera «vera» niente luci
    const tints = { l: {}, r: {} };
    if (game) {
      for (const f of FINGERS) {
        const m = this.state.src[f], mv = this.state.move[f];
        if (mv <= 0) continue;
        tints[f[0]][FINGER_OF[f[1] === 't' ? 'h' : f[1]]] = [FINGER_COLORS[f[1] === 't' ? 'th' : f], m.aimKey ? m.aim : 0, mv];
      }
    }
    this.hands.left.setFingers(tints.l); this.hands.right.setFingers(tints.r);
    for (const e of this.kb.all) this.kb.set(e.key, this.state.press.get(e.key) || 0, game ? (this.state.aim.get(e.key) || 0) : 0);
    this.kb.update();
    this.kb.setLabelsOnTop(false);
  }

  _render(t) {
    this._animate(t);
    this._drawScreen(t);
    this._placeCamera(t);
    const r = this.renderer;
    r.shadowMap.needsUpdate = true;
    const show = smooth01((t - T.screen) / 1.0);
    this.handsPane.material.opacity = show;
    this.handsPane.visible = show > 0.001;
    this.glowLight.intensity = 0.12 + 0.18 * show;
    if (this.handsPane.visible) {
      // le stesse mani, come le disegna il gioco, sul monitor
      this._look(true);
      this.scene.background = this.screenColor;
      r.setRenderTarget(this.rt);
      r.render(this.scene, this.gameCam);
      r.setRenderTarget(null);
      r.shadowMap.needsUpdate = false;
    }
    this._look(false);
    this.scene.background = this.roomColor;
    r.render(this.scene, this.camera);
    this.frames++;
    this.time = t;
    if (this.onFrame) this.onFrame(t);
  }

  /** Parte (o riparte) dal tempo che dà l'orologio. */
  play() {
    if (!this.renderer) return;
    this.manual = null;
    this.ended = false;
    this.lastT = null; this.lastPersonT = null;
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
    if (this.manual === null || t < this.manual || t - this.manual > 0.1) this.lastT = null, this.lastPersonT = null;
    this.manual = t;
    this._render(t);
  }

  /** Test: tasti premuti adesso (id) e dita in movimento. */
  probe() {
    const ids = [];
    for (const [k, d] of this.state.press) if (d > 0.3) ids.push(k === this.backspace ? BACKSPACE : k.k);
    const tip = (f) => { const h = f[0] === 'l' ? this.hands.left : this.hands.right; return h.tipWorld(FINGER_OF[f[1] === 't' ? 'h' : f[1]]).toArray(); };
    return { t: this.time, pressed: ids, handsOnScreen: this.handsPane.material.opacity, tips: { li: tip('li'), ri: tip('ri') }, frames: this.frames };
  }

  /** Smonta tutto: ciclo, osservatori, geometrie, texture, render target, contesto WebGL e tela. */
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
    if (this.screenTex) this.screenTex.dispose();
    if (this.rt) { this.rt.dispose(); this.rt = null; }
    if (r) {
      this.renderer = null;
      r.dispose();
      try { r.forceContextLoss(); } catch (e) { /* contesto già perso */ }
      r.domElement.remove();
    }
  }
}
