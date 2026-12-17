/* Mani 3D per le scorciatoie: riusa le mani di Suona (js/mani3d/suona3d.js, Hands3D) senza modificarle.
 *  - KeyboardSc: la tastiera 3D di Suona nel formato scelto (js/formati.js: 60%…100%, ANSI o ISO, con fila F, frecce e
 *    tastierino quando il formato li ha) e la fila in basso del sistema scelto (PC: Ctrl Win Alt … ; Mac: control
 *    option cmd …). I tasti si cercano anche per codice fisico (KeyboardEvent.code: 'ControlLeft', 'F4', 'Fn', 'KeyC'…).
 *  - HandsSc: Hands3D con questa tastiera, dita indicate per nome (f3: lp…rp, lt, rt) e chord(presses): i modificatori
 *    scendono e restano giù (il basso), poi il dito del tasto finale preme (l'accordo), poi tutto risale.
 * Espone window.DDSc.HandsSc e window.DDSc.webglAvailable.
 */
import * as THREE from 'three';
import { Keyboard, TRAVEL, U } from '../mani3d/keyboard.js';
import { Motion } from '../mani3d/choreo.js';
import { Hands3D, webglAvailable } from '../mani3d/suona3d.js';

const FINGERS = ['lp', 'lr', 'lm', 'li', 'lt', 'rt', 'ri', 'rm', 'rr', 'rp'];
const SIDE_ROW = { l: ['lp', 'lr', 'lm', 'li'], r: ['ri', 'rm', 'rr', 'rp'] };
const PAD = new THREE.Vector3(0, 0.0058, 0.0035);

/** Tastiera 3D del formato scelto con la fila in basso del sistema (PC o Mac); i tasti si cercano anche per codice fisico. */
export class KeyboardSc extends Keyboard {
  constructor(layout, platform = 'pc', format = null) {
    super(layout, { size: (format && format.size) || '75', std: (format && format.std) || 'ansi', platform });
    this.platform = this.format.platform;
  }

  byId(id) { return this.byCode.get(id) || super.byId(id); }
}

export class HandsSc extends Hands3D {
  static async create(box, o) {
    const h = new HandsSc(box, o);
    h.platform = o.platform === 'mac' ? 'mac' : 'pc';
    if (o.format) h.format = { size: o.format.size, std: o.format.std };
    try {
      await h._init();
      if (h.destroyed) throw new Error('mani 3D smontate durante il caricamento');
    } catch (e) { h.destroy(); throw e; }
    return h;
  }

  /** Copia di Hands3D._setupLayout con la tastiera delle scorciatoie. */
  _setupLayout(id) {
    const layout = window.DD.LAYOUTS[id] || window.DD.LAYOUTS.it;
    this.layoutId = layout.id;
    if (this.kb) { this.scene.remove(this.kb.group); this.kb.dispose(); }
    this.kb = new KeyboardSc(layout, this.platform || 'pc', this.format);
    this.scene.add(this.kb.group);
    if (this.theme) this.kb.setTheme(this.theme);
    const kb = this.kb;
    const shiftL = kb.shiftKey('lp'), shiftR = kb.shiftKey('rp');
    this.space = kb.spaceKey();
    this.topOf = (k) => {
      const p = kb.topOf(k).add(PAD);
      if (k === shiftL) p.x = kb.edgeOf(k, 'right') - 0.55 * 0.019;
      if (k === shiftR) p.x = kb.edgeOf(k, 'left') + 0.6 * 0.019;
      // tasti larghi della fila in basso (Ctrl, cmd…): il dito li prende sul lato verso il centro
      const e = kb.entry(k);
      if (e && e.row === 4 && k !== this.space && e.w > 1.05) p.x += (e.x < 0 ? 1 : -1) * (e.w - 1) * 0.3 * U;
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

  setPlatform(p) {
    const next = p === 'mac' ? 'mac' : 'pc';
    if (!this.kb || next === this.platform) { this.platform = next; return; }
    this.platform = next;
    this._setupLayout(this.layoutId);
  }
  setLayout(id) {
    if (!this.kb || id === this.layoutId) return;
    this._setupLayout(id);
  }
  // setFormat: da Hands3D (rifà la tastiera con this.format e la piattaforma)

  /** Dito scelto dalla pagina (f3), altrimenti la regola di Suona. */
  _fingerOf(p) { return p.f3 || super._fingerOf(p); }

  /** Inquadratura: tutta la piastra del formato (con fila F, frecce e tastierino se ci sono). */
  _fit() {
    if (!this.renderer) return;
    const w = this.box.clientWidth, h = this.box.clientHeight;
    if (!w || !h) return;
    const cam = this.camera;
    cam.fov = 30;
    cam.aspect = w / h;
    cam.updateProjectionMatrix();
    const b = this.kb.bounds;
    const look = new THREE.Vector3((b.x0 + b.x1) / 2, 0, (b.z0 + b.z1) / 2 - 0.01);
    const dir = new THREE.Vector3(0, 0.62, 0.42).normalize();
    const box = [];
    for (const x of [b.x0 - 0.0065, b.x1 + 0.0065]) for (const y of [0, 0.02]) for (const z of [b.z0 + 0.0045, b.z1 - 0.0065]) box.push(new THREE.Vector3(x, y, z));
    const fits = (d) => {
      cam.position.copy(look).addScaledVector(dir, d);
      cam.lookAt(look);
      cam.updateMatrixWorld(true);
      return box.every((p) => { const v = p.clone().project(cam); return Math.abs(v.x) <= 0.97 && Math.abs(v.y) <= 0.94 && v.z < 1; });
    };
    const fitDist = () => {
      let lo = 0.12, hi = 2;
      for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (fits(m)) hi = m; else lo = m; }
      fits(hi);
    };
    for (let k = 0; k < 4; k++) {
      fitDist();
      const ys = box.map((p) => p.clone().project(cam).y);
      const m = (Math.max(...ys) + Math.min(...ys)) / 2;
      if (Math.abs(m) < 0.02) break;
      look.z -= m * 0.06;
    }
    fitDist();
  }

  /** Id di un tasto 3D: il codice fisico se c'è (ControlLeft, F4…), altrimenti come Suona. */
  idOf(key) {
    if (!key) return null;
    for (const [code, k] of this.kb.byCode) if (k === key && !/^Key|^Digit/.test(code)) return code;
    return super.idOf(key);
  }

  /** Tasti dell'accordo che questa tastiera 3D ha davvero (sul 60% niente frecce né tasti F: si usa Fn). */
  resolvable(presses) { return (presses || []).filter((p) => this.kb && this.kb.byId(p.id)); }

  /**
   * La presa: i modificatori scendono e restano giù, il dito del tasto finale preme, poi tutto risale.
   * presses: [{ id (codice fisico), finger, f3, role: 'mod'|'key' }].
   */
  chord(presses, { hold = 0.5 } = {}) {
    const rs = this._resolve(presses).map((x, i) => ({ ...x, role: presses.find((p) => p.id === x.id).role }));
    if (!rs.length) return;
    const now = this._now();
    this.timeline = null;
    this.held = [];
    const mods = rs.filter((x) => x.role === 'mod'), keys = rs.filter((x) => x.role !== 'mod');
    mods.forEach((x, i) => {
      this._press(x.f, x.key, this._freeAt(x.f, now) + i * 0.08, { hold: hold + 0.12 + (mods.length - i) * 0.08, approach: 0.2 });
    });
    const tKey = now + 0.2 + mods.length * 0.1;
    for (const x of keys) this._press(x.f, x.key, Math.max(tKey, this._freeAt(x.f, now)), { hold: 0.16, approach: 0.2 });
    for (const x of rs) { delete this.goals[x.f]; this._settle(x.f, this.busy[x.f]); }
    this._log('chord', '', rs);
  }
}

window.DDSc = Object.assign(window.DDSc || {}, { HandsSc, webglAvailable });
window.dispatchEvent(new Event('dd-sc-hands-module'));
