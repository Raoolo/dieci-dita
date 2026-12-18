/* Mani 3D dentro Suona: adattatore con la stessa interfaccia delle mani disegnate (js/suona/keyhands.js) e lo stesso
 * registro dei gesti (S.fx), più tre comandi che usa solo la 3D: previewStart (ascolto a tempi noti), hold (modalità
 * pianista) e setLayout. ui.js lo crea al posto di KeyHands quando la grafica 3D è disponibile.
 *
 *  - suggest(presses, text): la prossima nota. Modo «Specchio»: il dito giusto si prepara sopra il tasto e aspetta.
 *    Modo «Avanti di una nota»: le mani suonano subito la nota che tocca a te (senza suono), poi restano lì sopra.
 *  - tap(ch, presses): hai suonato la nota giusta. In Specchio il dito preme insieme a te; in Avanti resta fermo.
 *  - hold(on): modalità pianista, il dito resta giù finché il tasto fisico è giù.
 *  - previewStart({ events, plans, clock, deadLead }) / clearDemo(): ascolto, le mani suonano da sole a tempo con il
 *    pianoforte (orologio audio); demo() allora registra solo il gesto.
 *  - clearFx(): pausa, nuovo giro o cambio brano: niente residui, dita a casa.
 *  - setCharm('cornetto' | null | 'auto'): portafortuna: anellino con cornetto sul mignolo destro (auto = con il palco «popolare»).
 * Una pressione è { id, finger }: id = carattere base del tasto o 'shiftL'/'shiftR'; finger come in js/layouts.js.
 */
import * as THREE from 'three';
import { Keyboard, FINGER_COLORS, TRAVEL, CAP_H } from './keyboard.js';
import { loadHands, disposeHands, FINGER_OF } from './hands.js';
import { Motion, Track, HOVER } from './choreo.js';
import {
  CAMERAS, CAMERA_IDS, SKINS, SKIN_IDS, STYLES, STYLE_IDS, NAIL_MODES, NAIL_PRESETS, OPACITY_MIN, ACTIVE_OPACITY,
  HAIR_COLOR_IDS, STAGE_THEMES, applyStyle, styleOf, cleanView, suonaView,
} from './settings.js';
import { HAIR_COLORS, HAIR_SHELLS } from './body.js';

const FINGERS = ['lp', 'lr', 'lm', 'li', 'lt', 'rt', 'ri', 'rm', 'rr', 'rp'];
const SIDE_ROW = { l: ['lp', 'lr', 'lm', 'li'], r: ['ri', 'rm', 'rr', 'rp'] };
const SYMPATHY = { rp: 0.16, pr: 0.12, rm: 0.14, mr: 0.14, mi: 0.08, im: 0.08 };
const MOVE_FULL = 0.02;     // m: oltre questa distanza da casa il dito è «in movimento» pieno (opacità)
const MAX_OMEGA = 28;       // rad/s: velocità angolare massima di un'articolazione
const PAD = new THREE.Vector3(0, 0.0058, 0.0035);   // dalla superficie del tasto alla punta (osso) del dito
const smooth01 = (u) => { u = Math.min(1, Math.max(0, u)); return u * u * (3 - 2 * u); };
export const REACH = 0.024;   // m: fin qui (in pianta, dal suo posto nella mano) il dito si allunga da solo: lettere e cifre
const REACH_FAR = 0.002;      // m: per i tasti lontani la mano si sposta finché il dito resta a questa distanza dal suo posto
const CARRY_LIFT = 0.007;     // m: le dita portate dalla mano passano sopra i tasti, non dentro
/** Quanto si allunga il dito quando il tasto è a distanza r dal suo posto: tutto fino a REACH, poi sempre meno fino a REACH_FAR. */
function residual(r) { return r <= REACH ? r : Math.max(REACH_FAR, REACH - 2 * (r - REACH)); }
/**
 * Spostamento in più della mano (in pianta) per il dito più lontano dal suo posto nella mano già spostata di `follow`:
 * zero finché ogni dito è a portata (lettere e cifre di Suona), poi cresce con continuità e sui tasti lontani (Home,
 * frecce, tastierino, tasti F) la mano porta il dito a REACH_FAR dal tasto, cioè quasi sopra.
 */
export function handShift(follow, deltas) {
  let far = null, best = REACH;
  for (const d of deltas) {
    const r = Math.hypot(d.x - follow.x, d.z - follow.z);
    if (r > best) { best = r; far = d; }
  }
  if (!far) return new THREE.Vector3();
  const rx = far.x - follow.x, rz = far.z - follow.z, k = 1 - residual(best) / best;
  return new THREE.Vector3(rx * k, 0, rz * k);
}
const nowS = () => performance.now() / 1000;

const STAGES = STAGE_THEMES;

/** La grafica 3D si può usare? (contesto WebGL creabile) */
/** three.js r187 disegna solo con WebGL2; il contesto di prova si rilascia subito. */
export function webglAvailable() {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return false;
    const lose = gl.getExtension('WEBGL_lose_context');
    if (lose) lose.loseContext();
    return true;
  } catch (e) { return false; }
}

export class Hands3D {
  /**
   * @param {HTMLElement} box contenitore della scena (prende il posto della tastiera piatta)
   * @param {object} o layoutId, log (S.fx), clock (orologio audio per il registro), look (aspetto salvato),
   *   mode ('specchio' | 'avanti'), onSlow(fps) se i fotogrammi restano troppo bassi, guardFps, base (cartella modelli)
   */
  static async create(box, o) {
    const h = new Hands3D(box, o);
    try {
      await h._init();
      if (h.destroyed) throw new Error('mani 3D smontate durante il caricamento');
    } catch (e) {
      h.destroy();               // niente tele, contesti o osservatori lasciati a metà nella pagina
      throw e;
    }
    return h;
  }

  constructor(box, { layoutId = 'it', format = null, log = [], clock = () => null, look = null, mode = 'avanti', onSlow = null, guardFps = true, base = 'assets/mani/', label = null } = {}) {
    this.label = label;
    this.box = box;
    this.layoutId = layoutId;
    this.format = format ? { size: format.size, std: format.std } : { size: '75', std: 'ansi' };
    this.log = log;
    this.clock = clock;
    this.look = cleanView({ ...suonaView(), ...(look || {}) }, suonaView());
    this.mode = mode === 'specchio' ? 'specchio' : 'avanti';
    this.onSlow = onSlow;
    this.guardFps = guardFps;
    this.base = base;
    this.goals = {};            // dito -> tasto su cui prepararsi (Specchio) o null = a casa
    this.busy = {};             // dito -> fine della pressione in corso (le preparazioni partono dopo)
    this.held = [];             // dita tenute giù (modalità pianista): [{ f, key, contactT }]
    this.lastTap = [];          // dita dell'ultima pressione (per hold)
    this.lastHand = 'r';
    this.timeline = null;       // ascolto: { tracks, clock }
    this.lastDemo = { sig: '', t: -1 };
    this.keyGlow = new Map();
    this.frames = 0;
    this.fps = 0;
    this.hairShells = HAIR_SHELLS;
    this.manualClock = null;    // test: tempo fermo
    this.destroyed = false;
    this.stage = document.body.dataset.stage || 'classica';
  }

  async _init() {
    const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer = r;
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.setClearColor(0x000000, 0);
    r.domElement.setAttribute('aria-hidden', 'true');
    this.box.appendChild(r.domElement);

    const scene = new THREE.Scene();
    this.scene = scene;
    this.camera = new THREE.PerspectiveCamera(26, 1, 0.01, 5);
    this.hemi = new THREE.HemisphereLight('#fff3e6', '#2a2030', 1.15);
    scene.add(this.hemi);
    const key = new THREE.DirectionalLight('#fff1e0', 2.6);
    key.position.set(-0.25, 0.6, 0.3);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    Object.assign(key.shadow.camera, { left: -0.34, right: 0.34, top: 0.24, bottom: -0.24, near: 0.2, far: 1.2 });
    key.shadow.radius = 6; key.shadow.bias = -0.0004; key.shadow.normalBias = 0.002;
    scene.add(key);
    this.keyLight = key;
    this.rim = new THREE.DirectionalLight('#c9b8ff', 0.6);
    this.rim.position.set(0.3, 0.25, -0.4);
    scene.add(this.rim);
    const fill = new THREE.DirectionalLight('#ffe2cc', 0.55);
    fill.position.set(0.05, 0.12, 0.5);
    scene.add(fill);
    // piano d'appoggio: solo ombra, il fondo è quello del palco (CSS)
    const desk = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShadowMaterial({ opacity: 0.35 }));
    desk.rotation.x = -Math.PI / 2; desk.position.y = -0.012; desk.receiveShadow = true;
    scene.add(desk);

    const hands = await loadHands(this.base);
    // smontata mentre arrivavano i modelli: le mani non entrano mai nella scena, si liberano subito
    if (this.destroyed) { disposeHands(hands); throw new Error('mani 3D smontate durante il caricamento'); }
    this.hands = hands;
    scene.add(this.hands.left.root, this.hands.right.root);
    this._setupLayout(this.layoutId);
    this.applyStage();
    this.stageObs = new MutationObserver(() => this.applyStage());
    this.stageObs.observe(document.body, { attributes: true, attributeFilter: ['data-stage'] });
    this.resizeObs = new ResizeObserver(() => this._resize());
    this.resizeObs.observe(this.box);
    this._resize();
    this._lastFrame = performance.now();
    this._win = { t0: performance.now(), n: 0, slow: 0 };
    r.setAnimationLoop(() => this._frame());
  }

  // ---------- tastiera, posa di riposo ----------
  _setupLayout(id) {
    const layout = window.DD.LAYOUTS[id] || window.DD.LAYOUTS.it;
    this.layoutId = layout.id;
    if (this.kb) { this.scene.remove(this.kb.group); this.kb.dispose(); }
    this.kb = new Keyboard(layout, this.format);
    this.scene.add(this.kb.group);
    if (this.theme) this.kb.setTheme(this.theme);
    const kb = this.kb;
    const shiftL = kb.shiftKey('lp'), shiftR = kb.shiftKey('rp');
    this.space = kb.spaceKey();
    // i Maiusc sono larghi: il mignolo li preme sul lato vicino alle lettere, non al centro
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
    }
    this.motions = {};
    for (const f of FINGERS) this.motions[f] = new Motion(this.homeTips[f], TRAVEL);
    this.goals = {}; this.busy = {}; this.held = []; this.timeline = null; this.keyGlow.clear();
    this.lastAnimT = null;
    this._fit();
  }

  setLayout(id) {
    if (!this.kb || id === this.layoutId) return;
    this._rebuild(() => this._setupLayout(id));
  }
  /** Rifà la tastiera; se c'è un ascolto, le tracce si rifanno sui tasti nuovi con lo stesso calendario e orologio. */
  _rebuild(fn) {
    const pv = this.timeline && this._preview;
    fn();
    if (pv) { this.lastHand = pv.lastHand; this.previewStart(pv); }
  }

  /** Formato fisico (js/formati.js): { size, std }. Le dita restano dove sono; cambiano i tasti intorno e l'inquadratura. */
  setFormat(f) {
    const next = { size: f && f.size ? f.size : '75', std: f && f.std === 'iso' ? 'iso' : 'ansi' };
    if (next.size === this.format.size && next.std === this.format.std) return;
    this.format = next;
    if (this.kb) this._rebuild(() => this._setupLayout(this.layoutId));
  }

  // ---------- da pressione di Suona a dito e tasto ----------
  _fingerOf(p, mainFinger) {
    if (p.finger !== 'th') return p.finger;
    // lo Spazio lo preme il pollice della mano opposta all'ultima lettera
    return this.lastHand === 'l' ? 'rt' : 'lt';
  }
  _resolve(presses) {
    const out = [];
    for (const p of presses || []) {
      const key = this.kb.byId(p.id);
      if (!key) continue;
      const f = this._fingerOf(p);
      out.push({ f, key, id: p.id, finger: p.finger, shift: /^shift/.test(p.id) });
    }
    return out;
  }
  _noteHand(rs) {
    const main = rs.find((x) => !x.shift && x.f[1] !== 't');
    if (main) this.lastHand = main.f[0];
  }
  _hover(f, key) {
    const p = key === this.space ? new THREE.Vector3(this.homeTips[f].x, CAP_H + PAD.y, this.homeTips[f].z) : this.topOf(key);
    return p.add(new THREE.Vector3(0, HOVER, 0));
  }
  _contact(f, key) { return this._hover(f, key).add(new THREE.Vector3(0, -HOVER - TRAVEL * 0.92, 0)); }

  // ---------- movimenti (orologio della pagina, secondi) ----------
  /** Dopo la pressione in corso il dito va dove deve stare adesso: sopra il tasto da preparare o a casa. */
  _settle(f, t) {
    const m = this.motions[f];
    const goal = this.goals[f] || null;
    const to = goal ? this._hover(f, goal) : this.homeTips[f];
    // già diretto lì (o già lì): non si riparte da capo
    if (m.last.p.distanceTo(to) < 0.0008 && m.last.t >= t - 1e-6) return;
    if (m.last.p.distanceTo(to) < 0.0008 && m.end <= t) return;
    m.cut(t);
    const d = m.last.p.distanceTo(to);
    if (d < 0.0008) return;
    m.seg('move', Math.min(0.3, Math.max(0.14, d / 0.28)), to, goal);
  }
  /** Pressione su key a partire da t: (spostamento rapido se serve), discesa, tenuta, risalita. Restituisce l'istante del contatto. */
  _press(f, key, t, { hold = 0.07, approach = null } = {}) {
    const m = this.motions[f];
    m.cut(t);
    const hover = this._hover(f, key), contact = this._contact(f, key);
    const d = m.last.p.distanceTo(hover);
    if (d > 0.003) m.seg('move', approach !== null ? approach : Math.min(0.12, Math.max(0.05, d / 0.5)), hover, key);
    else m.last.key = key;
    m.seg('down', 0.045, contact, key);
    const contactT = m.end;
    m.seg('hold', hold, contact, key);
    m.seg('up', 0.075, hover, null);
    this.busy[f] = m.end;
    return contactT;
  }
  _freeAt(f, now) { return Math.max(now, this.busy[f] || 0); }

  // ---------- interfaccia di KeyHands ----------
  /** Etichetta del dito sotto la striscia, come le mani disegnate: «f»: indice sinistro. */
  _setLabel(text, f, kind) {
    if (!this.label) return;
    this.label.textContent = f ? text : '';
    this.label.dataset.kind = f ? kind : '';
    if (f) this.label.dataset.finger = f; else delete this.label.dataset.finger;
  }

  suggest(presses, text = '') {
    this._suggested = { presses, text };
    const first = (presses || []).find((p) => !/^shift/.test(p.id)) || (presses || [])[0];
    this._setLabel(text, first ? first.finger : null, 'next');
    if (this.timeline) return;
    const now = this._now();
    const rs = this._resolve(presses);
    const goals = {};
    for (const x of rs) goals[x.f] = x.key;
    if (this.mode === 'avanti' && rs.length && !this._quiet && !this.paused) {
      const sig = rs.map((x) => x.f + ':' + x.id).join(',');
      const again = sig === this.lastDemo.sig && now - this.lastDemo.t < 1.5;
      this.goals = goals;
      for (const f of FINGERS) if (!goals[f] && !this._isHeld(f)) this._settle(f, this._freeAt(f, now));
      if (!again) {
        this.lastDemo = { sig, t: now };
        // l'insegnante suona la nota che tocca a te: prima il Maiusc, poi la lettera
        for (const x of rs) {
          const t0 = this._freeAt(x.f, now) + (x.shift ? 0.02 : 0.1);
          this._press(x.f, x.key, t0, { hold: x.shift ? 0.26 : 0.13, approach: 0.18 });
          this._settle(x.f, this.busy[x.f]);
        }
        this._log('demo', rs.find((x) => !x.shift) ? this._chOf(presses) : '', rs);
      }
      return;
    }
    this.goals = goals;
    for (const f of FINGERS) if (!this._isHeld(f)) this._settle(f, this._freeAt(f, now));
  }

  tap(ch, presses) {
    const rs = this._resolve(presses);
    this._noteHand(rs);
    if (!rs.length) return;
    const now = this._now();
    if (this.mode === 'specchio' && !this.timeline) {
      this.lastTap = [];
      for (const x of rs) {
        this._releaseHeld(x.f, now);
        const contactT = this._press(x.f, x.key, now, { hold: x.shift ? 0.1 : 0.07 });
        if (!x.shift) this.lastTap.push({ f: x.f, key: x.key, contactT });
        // dopo la pressione il dito torna a prepararsi (la prossima nota la decide suggest, subito dopo)
        delete this.goals[x.f];
        this._settle(x.f, this.busy[x.f]);
      }
    }
    // nota giusta: la prossima indicazione è un passo nuovo anche se è la stessa lettera (le doppie, «gialli»)
    if (this.mode === 'avanti') this.lastDemo = { sig: '', t: -1 };
    this._log('tap', ch, rs);
  }

  /** Modalità pianista: il dito dell'ultima nota resta giù finché il tasto fisico è giù (on = false lo rilascia). */
  hold(on) {
    const now = this._now();
    if (on) {
      if (this.mode !== 'specchio' || this.timeline) return;
      for (const h of this.lastTap) {
        const m = this.motions[h.f];
        m.cut(Math.max(now, h.contactT));
        m.seg('hold', 1e5, this._contact(h.f, h.key), h.key);
        this.busy[h.f] = Infinity;
        this.held.push({ ...h });
      }
      return;
    }
    for (const h of this.held.splice(0)) {
      const m = this.motions[h.f];
      const t = Math.max(now, h.contactT);
      m.cut(t);
      m.seg('up', 0.08, this._hover(h.f, h.key), null);
      this.busy[h.f] = m.end;
      this._settle(h.f, this.busy[h.f]);
    }
  }
  _isHeld(f) { return this.held.some((h) => h.f === f); }
  _releaseHeld(f, now) {
    const i = this.held.findIndex((h) => h.f === f);
    if (i < 0) return;
    this.held.splice(i, 1);
    this.busy[f] = now;
  }

  demo(ch, presses, { holdMs = 240, text = '' } = {}) {
    const rs = this._resolve(presses);
    const first = (presses || []).find((p) => !/^shift/.test(p.id)) || (presses || [])[0];
    if (first) this._setLabel(text, first.finger, 'demo');
    this._noteHand(rs);
    if (!this.timeline && rs.length) {
      // ascolto senza calendario (non dovrebbe capitare): gesto immediato
      const now = this._now();
      for (const x of rs) { this._press(x.f, x.key, now, { hold: holdMs / 1000 }); this._settle(x.f, this.busy[x.f]); }
    }
    this._log('demo', ch, rs);
  }

  /**
   * Ascolto: tutte le note col loro istante (secondi dall'inizio, orologio audio). Le dita arrivano sul tasto
   * esattamente quando la nota suona; il tasto morto (US) poco prima della lettera; il Maiusc un attimo prima.
   */
  previewStart({ events, plans, clock, deadLead = 0.22 }) {
    this._preview = { events, plans, clock, deadLead, lastHand: this.lastHand };
    const presses = [];
    let lastHand = this.lastHand, prevT = -1;
    events.forEach((e, i) => {
      const plan = plans[i];
      if (!plan) return;
      const prevDur = i ? events[i - 1].dur : deadLead * 2;
      plan.forEach((step, k) => {
        const tc = plan.length > 1 && k === 0 ? e.t - Math.min(deadLead, prevDur * 0.45) : e.t;
        const hold = Math.min(0.13, e.dur * 0.45);
        for (const p of step) {
          const key = this.kb.byId(p.id);
          if (!key) continue;
          let f = p.finger;
          if (f === 'th') f = lastHand === 'l' ? 'rt' : 'lt';
          else if (!/^shift/.test(p.id)) lastHand = f[0];
          if (/^shift/.test(p.id)) {
            const lead = Math.min(0.14, Math.max(0.06, (tc - prevT) * 0.4));
            presses.push({ f, key, tc: tc - lead, tr: tc + hold + 0.04, shift: true });
          } else presses.push({ f, key, tc, tr: tc + hold });
        }
        prevT = tc;
      });
    });
    presses.sort((a, b) => a.tc - b.tc);
    for (let i = 0; i < presses.length; i++) {
      const p = presses[i];
      const next = presses.slice(i + 1).find((q) => q.f === p.f);
      if (next) p.tr = Math.min(p.tr, p.tc + Math.max(0.03, (next.tc - p.tc) * 0.3));
    }
    const tracks = {};
    for (const f of FINGERS) {
      const top = (k) => this._hover(f, k).sub(new THREE.Vector3(0, HOVER, 0));
      tracks[f] = new Track(this.homeTips[f], presses.filter((p) => p.f === f), top, TRAVEL);
    }
    this.held = [];
    this.timeline = { tracks, clock, presses };
    this.lastHand = lastHand;
  }

  /** Fine dell'ascolto: le dita ripartono da dove sono e tornano a prepararsi. */
  clearDemo() {
    if (this.timeline) this._leaveTimeline();
    if (this._suggested) this.suggest(this._suggested.presses, this._suggested.text);
  }

  /** Pausa, nuovo giro, cambio brano: niente residui, le dita tornano a casa. */
  clearFx() {
    if (this.timeline) this._leaveTimeline();
    const now = this._now();
    this.held = []; this.goals = {}; this.lastTap = [];
    // i gesti già in calendario si cancellano: si riparte da dove sono le dita, verso casa
    for (const f of FINGERS) { this.busy[f] = now; this.motions[f].cut(now); this._settle(f, now); }
    this.keyGlow.clear();
    // l'indicazione resta (come le mani disegnate), ma senza ripetere la dimostrazione di Avanti: la vecchia nota
    // non si risuona in pausa né al cambio di frase; la nota nuova la porta il prossimo suggest
    this.lastDemo = { sig: '', t: -1 };
    if (this._suggested) {
      this._quiet = true;
      try { this.suggest(this._suggested.presses, this._suggested.text); } finally { this._quiet = false; }
    }
  }

  _leaveTimeline() {
    const now = this._now();
    for (const f of FINGERS) {
      const pos = this._want && this._want[f] ? this._want[f].clone() : this.homeTips[f].clone();
      const m = new Motion(this.homeTips[f], TRAVEL);
      m.wps[0].p.copy(pos);
      m.wps[0].t = now - 1;
      this.motions[f] = m;
      this.busy[f] = now;
    }
    this.timeline = null;
  }

  /** Posizione (contenitore della scena, px) del tasto dell'ultimo gesto. */
  dotPos() { return this._lastTo ? { ...this._lastTo } : null; }

  /** Giro in pausa: resta solo l'indicazione del tasto, nessuna dimostrazione (Avanti) finché non si riprende. */
  setPaused(on) { this.paused = !!on; }

  setMode(mode) {
    this.mode = mode === 'avanti' ? 'avanti' : 'specchio';
    this.lastDemo = { sig: '', t: -1 };
    if (this.mode !== 'specchio') this.hold(false);
    if (this._suggested) this.suggest(this._suggested.presses, this._suggested.text);
  }

  setLook(look) {
    this.look = cleanView({ ...this.look, ...look }, suonaView());
    this._fit();
  }

  // ---------- registro dei gesti (come KeyHands) ----------
  _chOf(presses) { return presses && presses[0] ? presses[0].id : ''; }
  _project(key) {
    if (!key || !this.kb) return null;
    const v = this.kb.topOf(key).project(this.camera);
    const w = this.box.clientWidth, h = this.box.clientHeight;
    return { x: Math.round(((v.x + 1) / 2) * w), y: Math.round(((1 - v.y) / 2) * h) };
  }
  _log(kind, ch, rs) {
    if (!rs.length) return;
    const main = rs.find((x) => !x.shift) || rs[0];
    const homeKey = this.kb.byId(main.f[1] === 't' ? ' ' : ({ lp: 'a', lr: 's', lm: 'd', li: 'f', ri: 'j', rm: 'k', rr: 'l', rp: this.kb.layout.homeRow[9] })[main.f]);
    const to = this._project(main.key), home = this._project(homeKey);
    this._lastTo = to;
    const entry = { kind, ch, finger: main.finger, fingers: rs.map((x) => x.finger), t: performance.now(), at: this.clock(), to, home, three: true };
    if (kind === 'demo') entry.keys = rs.map((x) => x.id);
    this.log.push(entry);
  }

  // ---------- palco, inquadratura ----------
  applyStage() {
    const id = document.body.dataset.stage in STAGES ? document.body.dataset.stage : 'classica';
    const st = STAGES[id];
    this.stage = id;
    this.theme = { plate: st.plate, cap: st.cap };
    if (this.kb) this.kb.setTheme(this.theme);
    this.keyLight.color.set(st.key);
    this.rim.color.set(st.rim);
    this.hemi.color.set(st.sky);
    this._applyCharm();
  }

  /**
   * Portafortuna (anellino con cornetto sul mignolo destro): 'cornetto', null (niente) o 'auto' (predefinito: il cornetto compare con il palco
   * «popolare», cioè con i brani di musica popolare italiana; ui.js imposta già body[data-stage] al cambio brano).
   */
  setCharm(kind = 'auto') {
    this.charmPref = kind === 'cornetto' || kind === null ? kind : 'auto';
    this._applyCharm();
  }
  _applyCharm() {
    if (!this.hands) return;
    const pref = this.charmPref === undefined ? 'auto' : this.charmPref;
    this.hands.right.setCharm(pref === 'auto' ? (this.stage === 'popolare' ? 'cornetto' : null) : pref);
  }
  /** Test: portafortuna montato adesso ('cornetto' o null). */
  charm() { return this.hands && this.hands.right.charm ? this.hands.right.charm.kind : null; }

  _resize() {
    if (!this.renderer) return;
    const w = this.box.clientWidth, h = this.box.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this._fit();
  }

  /**
   * Inquadratura: direzione e apertura dal preset, distanza scelta perché tastiera e dita stiano nel riquadro
   * (il contenitore di Suona è largo e basso, le mani possono uscire in basso dove sfumano).
   */
  _fit() {
    if (!this.renderer) return;
    const w = this.box.clientWidth, h = this.box.clientHeight;
    if (!w || !h) return;
    const c = CAMERAS[this.look.cam] || CAMERAS.attuale;
    const cam = this.camera;
    cam.fov = c.fov;
    cam.aspect = w / h;
    cam.updateProjectionMatrix();
    // tutta la tastiera del formato (piastra), con le punte delle dita; le mani escono in basso. Il formato largo
    // (100%) allontana la camera e la sposta a destra, verso il centro della piastra
    const b = this.kb.bounds;
    const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
    const look = new THREE.Vector3(cx - 0.002, 0, cz - 0.01);
    const dir = new THREE.Vector3(...c.pos).sub(new THREE.Vector3(...c.look)).normalize();
    const box = [];
    for (const x of [b.x0 - 0.0065, b.x1 + 0.0065]) for (const y of [0, 0.02]) for (const z of [b.z0 + 0.0045, b.z1 - 0.0095]) box.push(new THREE.Vector3(x, y, z));
    const fits = (d) => {
      cam.position.copy(look).addScaledVector(dir, d);
      cam.lookAt(look);
      cam.updateMatrixWorld(true);
      return box.every((p) => { const v = p.clone().project(cam); return Math.abs(v.x) <= 0.97 && Math.abs(v.y) <= 0.94 && v.z < 1; });
    };
    const fitDist = () => {
      let lo = 0.12, hi = 2;
      for (let i = 0; i < 24; i++) { const mid = (lo + hi) / 2; if (fits(mid)) hi = mid; else lo = mid; }
      fits(hi);
    };
    // centra in verticale: se il contenuto sta in basso nel riquadro, il punto guardato si avvicina (e viceversa)
    for (let k = 0; k < 4; k++) {
      fitDist();
      const ys = box.map((p) => p.clone().project(cam).y);
      const mid = (Math.max(...ys) + Math.min(...ys)) / 2;
      if (Math.abs(mid) < 0.02) break;
      look.z -= mid * 0.06;
    }
    fitDist();
  }

  // ---------- ciclo ----------
  _now() { return this.manualClock !== null ? this.manualClock : nowS(); }

  _animate(now) {
    const tl = this.timeline;
    const tT = tl ? tl.clock() : now;
    const want = {};
    const press = new Map();
    const glowWant = new Map();
    const glowBy = new Map();            // tasto -> dito che lo punta (il colore della luce è quello del dito)
    const move = {};
    for (const f of FINGERS) {
      const m = tl ? tl.tracks[f] : this.motions[f];
      want[f] = m.at(tT).clone();
      if (m.contactKey) press.set(m.contactKey, Math.max(press.get(m.contactKey) || 0, m.depth));
      if (m.aimKey && m.aim >= (glowWant.get(m.aimKey) || 0)) { glowWant.set(m.aimKey, m.aim); glowBy.set(m.aimKey, f); }
      move[f] = Math.max(smooth01(want[f].distanceTo(this.homeTips[f]) / MOVE_FULL), m.aimKey ? m.aim : 0);
    }
    if (!tl) for (const f of FINGERS) if (this.motions[f].wps.length > 40) this.motions[f].prune(now - 2);
    // luce dei tasti: sale con il dito che si avvicina, sfuma in un decimo di secondo quando se ne va
    const dt = this.lastAnimT === null ? Infinity : now - this.lastAnimT;
    const decay = Number.isFinite(dt) && dt > 0 ? Math.exp(-dt / 0.12) : 0;
    for (const e of this.kb.all) {
      const prev = this.keyGlow.get(e.key) || 0;
      const g = Math.max(glowWant.get(e.key) || 0, prev * decay);
      if (g > 0.01) this.keyGlow.set(e.key, g); else this.keyGlow.delete(e.key);
      this.kb.set(e.key, press.get(e.key) || 0, g > 0.01 ? g : 0, glowBy.get(e.key) || null);
    }
    this.kb.update();
    // punta e opacità del dito che si muove, nel colore del suo dito
    const tints = { l: {}, r: {} };
    for (const f of FINGERS) {
      if (move[f] <= 0) continue;
      const m = tl ? tl.tracks[f] : this.motions[f];
      const color = FINGER_COLORS[f];
      tints[f[0]][FINGER_OF[f[1] === 't' ? 'h' : f[1]]] = [color, m.aimKey ? m.aim : 0, move[f]];
    }
    this.hands.left.setFingers(tints.l); this.hands.right.setFingers(tints.r);
    // dita vicine per simpatia (pochi millimetri, mai verso i tasti)
    const delta = {};
    for (const f of FINGERS) delta[f] = want[f].clone().sub(this.homeTips[f]);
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
    // polso: segue poco le dita lontane da casa, media pesata continua
    for (const side of ['l', 'r']) {
      const goal = new THREE.Vector3();
      let wsum = 0;
      for (const f of SIDE_ROW[side]) { const d = delta[f].clone(); d.y = 0; const w = d.length(); goal.addScaledVector(d, w); wsum += w; }
      if (wsum > 1e-6) goal.multiplyScalar(0.4 / wsum);
      if (goal.length() > 0.02) goal.setLength(0.02);
      // tasti lontani (Home, frecce, tastierino, tasti F): come una persona vera tutta la mano si sposta verso il
      // blocco, il dito resta a portata (REACH dal suo posto nella mano spostata) e le altre dita vanno con la mano
      const extra = handShift(goal, [...SIDE_ROW[side], side + 't'].map((f) => delta[f]));
      if (extra.lengthSq() > 0) {
        const lift = smooth01(extra.length() / 0.012) * CARRY_LIFT;
        for (const f of [...SIDE_ROW[side], side + 't']) {
          if (Math.hypot(delta[f].x, delta[f].z) > 0.004) continue;    // dito che lavora: resta sul suo tasto
          want[f].add(extra); want[f].y += lift;
        }
        goal.add(extra);
      }
      const hand = side === 'l' ? this.hands.left : this.hands.right;
      hand.root.position.copy(hand.home).add(goal);
      hand.root.updateMatrixWorld(true);
    }
    const maxStep = dt > 0 && dt <= 0.1 ? MAX_OMEGA * dt : Infinity;
    this.lastAnimT = now;
    for (const f of FINGERS) {
      const hand = f[0] === 'l' ? this.hands.left : this.hands.right;
      hand.reach(FINGER_OF[f[1] === 't' ? 'h' : f[1]], want[f], maxStep);
    }
    this.hands.left.apply(); this.hands.right.apply();
    this._want = want;
  }

  _applyLook() {
    const v = this.look;
    const skin = SKINS[v.skin] || SKINS.t3;
    const st = styleOf(v);
    const look = { skin, opacity: v.opacity, nail: v.nail, rimBoost: st.rimBoost, fingerTint: st.fingerTint, activeOpacity: ACTIVE_OPACITY, build: v.build || 0, hair: v.hair };
    const fc = (side) => Object.fromEntries(['thumb', 'index', 'middle', 'ring', 'pinky'].map((mf) => [mf,
      FINGER_COLORS[side + { thumb: 't', index: 'i', middle: 'm', ring: 'r', pinky: 'p' }[mf]]]));
    this.hands.left.setLook({ ...look, fingerColors: fc('l') });
    this.hands.right.setLook({ ...look, fingerColors: fc('r') });
    this.kb.setLabelsOnTop(st.labels);
  }

  _frame() {
    if (this.destroyed || !this.renderer) return;
    const pnow = performance.now();
    // coperta dall'animazione «Guarda come si fa» (body[data-howto]): niente disegno e niente misura dei fotogrammi,
    // altrimenti il costo della dimostrazione farebbe sembrare lento il computer e smonterebbe le mani 3D
    const visible = !document.hidden && !document.body.dataset.howto && this.box.offsetParent !== null && this.box.clientWidth > 0;
    if (!visible) { this._lastFrame = pnow; this._win = { t0: pnow, n: 0, slow: this._win.slow }; return; }
    this._applyLook();
    this._animate(this._now());
    this.renderer.render(this.scene, this.camera);
    this.frames++;
    // fotogrammi al secondo, finestre di 4 s: due finestre lente di fila = troppo lento per questo computer
    const w = this._win;
    w.n++;
    if (pnow - w.t0 >= 4000) {
      this.fps = Math.round((w.n * 1000) / (pnow - w.t0));
      const anyHair = this.look.hair && this.look.hair.amount > 0;
      if (anyHair) {
        if (this.fps < 32 && this.hairShells > 4) this.hairShells -= 2;
        else if (this.fps > 55 && this.hairShells < HAIR_SHELLS) this.hairShells += 2;
        this.hands.left.setHairShells(this.hairShells); this.hands.right.setHairShells(this.hairShells);
      }
      w.slow = this.fps < 18 && this.manualClock === null ? w.slow + 1 : 0;
      w.t0 = pnow; w.n = 0;
      if (w.slow >= 2 && this.guardFps && this.onSlow) { const cb = this.onSlow; this.onSlow = null; cb(this.fps); }
    }
  }

  /** Test: tempo fermo (secondi dell'orologio della pagina) e un fotogramma disegnato subito. */
  renderAt(t) {
    if (!this.renderer) return;
    this.manualClock = t;
    this._applyLook();
    this._animate(t);
    this.renderer.render(this.scene, this.camera);
    this.frames++;
  }
  release() { this.manualClock = null; }

  /** Id di Suona di un tasto 3D (carattere base o shiftL/shiftR). */
  idOf(key) {
    if (!key) return null;
    if (key === this.kb.shiftKey('lp')) return 'shiftL';
    if (key === this.kb.shiftKey('rp')) return 'shiftR';
    return key.k;
  }
  /** Test: istanti in cui il dito tocca il fondo di un tasto, nella traiettoria attuale (o dell'ascolto). */
  contacts(f) {
    const m = this.timeline ? this.timeline.tracks[f] : this.motions[f];
    const out = [];
    m.wps.forEach((w, i) => { if (i && m.wps[i - 1].kind === 'down' && w.key) out.push({ t: w.t, id: this.idOf(w.key) }); });
    return out;
  }
  /** Test: punta di un dito (mondo) e punto del tasto. */
  tip(f) { const hand = f[0] === 'l' ? this.hands.left : this.hands.right; return hand.tipWorld(FINGER_OF[f[1] === 't' ? 'h' : f[1]]).toArray(); }
  keyTop(id) { const k = this.kb.byId(id); return k ? this.kb.topOf(k).toArray() : null; }

  /** Smonta tutto: ciclo, osservatori, risorse della tastiera, contesto WebGL e tela. Si può chiamare più volte. */
  destroy() {
    this.destroyed = true;
    if (this.stageObs) { this.stageObs.disconnect(); this.stageObs = null; }
    if (this.resizeObs) { this.resizeObs.disconnect(); this.resizeObs = null; }
    if (this.kb) { this.kb.dispose(); }
    const r = this.renderer;
    if (r) {
      this.renderer = null;
      r.setAnimationLoop(null);
      r.dispose();
      try { r.forceContextLoss(); } catch (e) { /* contesto già perso */ }
      r.domElement.remove();
    }
  }
}

/**
 * Pannello dell'aspetto delle mani (dentro il pannello «Mani» di Suona): inquadratura e stile con una riga di
 * spiegazione, opacità, pelle, smalto, peli, corporatura. onChange(look) a ogni modifica.
 */
export function buildLookPanel(el, look, onChange) {
  let v = cleanView({ ...suonaView(), ...(look || {}) }, suonaView());
  el.innerHTML = `
    <div class="hp-row"><label>Inquadratura <select data-k="cam">${CAMERA_IDS.map((c) => `<option value="${c}">${CAMERAS[c].label}</option>`).join('')}</select></label>
      <small data-d="cam"></small></div>
    <div class="hp-row"><label>Stile delle mani <select data-k="style">${STYLE_IDS.map((k) => `<option value="${k}">${STYLES[k].label}</option>`).join('')}</select></label>
      <small data-d="style"></small></div>
    <div class="hp-row"><label>Opacità <input data-k="opacity" type="range" min="${OPACITY_MIN * 100}" max="100" step="5"><output data-o="opacity"></output></label></div>
    <div class="hp-row"><span class="hp-label">Pelle</span><span class="swatches" role="radiogroup" aria-label="Colore della pelle">${SKIN_IDS.map((k) => `<button type="button" role="radio" class="sw" data-skin="${k}" title="${SKINS[k].label}" aria-label="${SKINS[k].label}" style="--c:${SKINS[k].color}"></button>`).join('')}</span></div>
    <div class="hp-row"><label>Smalto <select data-k="nail">${Object.entries(NAIL_MODES).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
      <span class="nail-colors">${NAIL_PRESETS.map((c) => `<button type="button" class="sw nail" data-nail="${c}" aria-label="Smalto ${c}" style="--c:${c}"></button>`).join('')}<input data-k="nailc" type="color" aria-label="Scegli un colore per lo smalto"></span></div>
    <div class="hp-row"><label>Peli <input data-k="hair" type="range" min="0" max="100" step="5"><output data-o="hair"></output></label>
      <select data-k="hairc" aria-label="Colore dei peli">${HAIR_COLOR_IDS.map((k) => `<option value="${k}">${HAIR_COLORS[k].label}</option>`).join('')}</select></div>
    <div class="hp-row"><label>Corporatura <span class="ends">affusolata</span><input data-k="build" type="range" min="-100" max="100" step="10"><span class="ends">robusta</span></label></div>`;
  const q = (s) => el.querySelector(s);
  const sync = () => {
    q('[data-k="cam"]').value = v.cam; q('[data-d="cam"]').textContent = CAMERAS[v.cam].desc;
    q('[data-k="style"]').value = v.style; q('[data-d="style"]').textContent = STYLES[v.style].desc;
    q('[data-k="opacity"]').value = Math.round(v.opacity * 100); q('[data-o="opacity"]').textContent = `${Math.round(v.opacity * 100)}%`;
    el.querySelectorAll('[data-skin]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.skin === v.skin)));
    q('[data-k="nail"]').value = v.nail.mode; q('[data-k="nailc"]').value = v.nail.color;
    q('.nail-colors').classList.toggle('off', v.nail.mode !== 'uno');
    el.querySelectorAll('[data-nail]').forEach((b) => b.setAttribute('aria-pressed', String(v.nail.mode === 'uno' && b.dataset.nail === v.nail.color)));
    q('[data-k="hair"]').value = Math.round(v.hair.amount * 100); q('[data-o="hair"]').textContent = v.hair.amount ? `${Math.round(v.hair.amount * 100)}%` : 'nessuno';
    q('[data-k="hairc"]').value = v.hair.color;
    q('[data-k="build"]').value = Math.round(v.build * 100);
  };
  const change = (next) => { v = cleanView(next, suonaView()); sync(); onChange(JSON.parse(JSON.stringify(v))); };
  q('[data-k="cam"]').addEventListener('change', (e) => change({ ...v, cam: e.target.value }));
  q('[data-k="style"]').addEventListener('change', (e) => change(applyStyle(v, e.target.value)));
  q('[data-k="opacity"]').addEventListener('input', (e) => change({ ...v, opacity: Number(e.target.value) / 100 }));
  el.querySelectorAll('[data-skin]').forEach((b) => b.addEventListener('click', () => change({ ...v, skin: b.dataset.skin })));
  q('[data-k="nail"]').addEventListener('change', (e) => change({ ...v, nail: { ...v.nail, mode: e.target.value } }));
  el.querySelectorAll('[data-nail]').forEach((b) => b.addEventListener('click', () => change({ ...v, nail: { mode: 'uno', color: b.dataset.nail } })));
  q('[data-k="nailc"]').addEventListener('input', (e) => change({ ...v, nail: { mode: 'uno', color: e.target.value } }));
  q('[data-k="hair"]').addEventListener('input', (e) => change({ ...v, hair: { ...v.hair, amount: Number(e.target.value) / 100 } }));
  q('[data-k="hairc"]').addEventListener('change', (e) => change({ ...v, hair: { ...v.hair, color: e.target.value } }));
  q('[data-k="build"]').addEventListener('input', (e) => change({ ...v, build: Number(e.target.value) / 100 }));
  sync();
  return { set(next) { v = cleanView({ ...v, ...next }, suonaView()); sync(); } };
}

window.DDSuona = Object.assign(window.DDSuona || {}, { Hands3D, buildHandsLookPanel: buildLookPanel, webglAvailable });
window.dispatchEvent(new Event('dd-hands3d-module'));
