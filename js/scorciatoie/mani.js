/* Mani 3D per le scorciatoie: riusa le mani di Suona (js/mani3d/suona3d.js, Hands3D) senza modificarle.
 *  - KeyboardSc: la tastiera 3D di Suona con la fila Esc/F1-F12 sopra i numeri e la fila in basso completa del sistema
 *    scelto (PC: Ctrl Win Alt … ; Mac: fn control option cmd …). I tasti si cercano anche per codice fisico
 *    (KeyboardEvent.code: 'ControlLeft', 'MetaLeft', 'F4', 'KeyC'…). Frecce e Home/Fine restano solo sulla tastiera disegnata.
 *  - HandsSc: Hands3D con questa tastiera, dita indicate per nome (f3: lp…rp, lt, rt) e chord(presses): i modificatori
 *    scendono e restano giù (il basso), poi il dito del tasto finale preme (l'accordo), poi tutto risale.
 * Espone window.DDSc.HandsSc e window.DDSc.webglAvailable.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Keyboard, FINGER_COLORS, TRAVEL, CAP_H, U, INK } from '../mani3d/keyboard.js';
import { Motion } from '../mani3d/choreo.js';
import { Hands3D, webglAvailable } from '../mani3d/suona3d.js';

const FINGERS = ['lp', 'lr', 'lm', 'li', 'lt', 'rt', 'ri', 'rm', 'rr', 'rp'];
const SIDE_ROW = { l: ['lp', 'lr', 'lm', 'li'], r: ['ri', 'rm', 'rr', 'rp'] };
const PAD = new THREE.Vector3(0, 0.0058, 0.0035);
const GAP = 0.0019;
const ROW_W = 15;
const CAP = new THREE.Color('#3a3141');
const CAP_TOP = new THREE.Color('#463c4e');

function labelFor(key) {
  if (key.mod) return { main: key.label, small: '' };
  if (key.k === ' ') return { main: '', small: '' };
  if (/^[a-z]$/.test(key.k)) return { main: key.k.toUpperCase(), small: '' };
  return { main: key.k, small: key.s !== key.k ? key.s : '' };
}
function labelTexture(key, wUnits, color) {
  const px = 128;
  const c = document.createElement('canvas');
  c.width = Math.round(px * wUnits); c.height = px;
  const g = c.getContext('2d');
  const { main, small } = labelFor(key);
  g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle';
  const font = '"Atkinson Hyperlegible Next", system-ui, sans-serif';
  if (key.mod) {
    g.font = `600 ${main.length > 4 ? 30 : main.length > 2 ? 36 : 46}px ${font}`;
    g.globalAlpha = 0.85;
    g.fillText(main, c.width / 2, px / 2);
  } else if (small) {
    g.font = `600 44px ${font}`; g.fillText(main, c.width / 2, px * 0.64);
    g.globalAlpha = 0.6; g.font = `600 32px ${font}`; g.fillText(small, c.width / 2, px * 0.28);
  } else if (main) {
    g.font = `700 62px ${font}`; g.fillText(main, c.width / 2, px / 2 + 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export class KeyboardSc extends Keyboard {
  constructor(layout, platform = 'pc') {
    // Keyboard chiama _build() nel costruttore: la piattaforma deve esserci prima
    KeyboardSc._next = platform;
    super(layout);
  }

  _build() {
    this.platform = KeyboardSc._next || 'pc';
    this.byCode = new Map();
    const DD = window.DD;
    const layout = this.layout;
    const x0 = -ROW_W * U / 2;
    const zOf = (r) => (r - 2) * U;
    const plan = [];
    // fila delle funzioni (r = -1): Esc, F1-F4, F5-F8, F9-F12 a gruppi come sulle tastiere vere
    const fnX = [0.5, 2.5, 3.5, 4.5, 5.5, 7, 8, 9, 10, 11.5, 12.5, 13.5, 14.5];
    plan.push({ r: -1, z: zOf(-1) - 0.25 * U, items: DD.EXTRA_KEYS.fn.map((k, i) => ({ key: { mod: true, label: k.label, f: k.f, k: null, s: null, code: k.code }, w: 1, x: fnX[i] })) });
    for (let r = 0; r < 4; r++) {
      const items = layout.rows[r].map((key, c) => ({ key, w: key.w, code: DD.codeAt(layout, r, c) }));
      const total = items.reduce((s, it) => s + it.w, 0);
      if (r === 3 && total < ROW_W) items[items.length - 1].w += ROW_W - total;
      let x = 0;
      for (const it of items) { it.x = x + it.w / 2; x += it.w; }
      plan.push({ r, z: zOf(r), items });
    }
    const space = layout.rows[4].find((k) => k.k === ' ');
    const bottom = DD.EXTRA_KEYS.bottom[this.platform].map((k) => ({
      key: k.code === 'Space' ? space : { mod: true, label: k.label, f: k.f, k: null, s: null, code: k.code }, w: k.w, code: k.code }));
    let x = 0;
    for (const it of bottom) { it.x = x + it.w / 2; x += it.w; }
    plan.push({ r: 4, z: zOf(4), items: bottom });

    const caseGeo = new RoundedBoxGeometry(ROW_W * U + 0.018, 0.012, 6.25 * U + 0.018, 4, 0.006);
    this.caseMat = new THREE.MeshStandardMaterial({ color: '#241d29', roughness: 0.85, metalness: 0 });
    const plate = new THREE.Mesh(caseGeo, this.caseMat);
    plate.position.set(0, -0.006, zOf(1.375));
    plate.receiveShadow = true;
    this.group.add(plate);
    const geoCache = new Map();
    const capGeo = (w, d = 1) => {
      const k = `${w}x${d}`;
      if (!geoCache.has(k)) geoCache.set(k, new RoundedBoxGeometry(w * U - GAP, CAP_H, d * U - GAP, 3, 0.0018));
      return geoCache.get(k);
    };
    for (const row of plan) {
      for (const it of row.items) {
        const key = it.key;
        const color = key.f ? FINGER_COLORS[key.f] : '#9c8fa4';
        const mat = new THREE.MeshStandardMaterial({ color: CAP.clone(), roughness: 0.62, metalness: 0, emissive: new THREE.Color(color), emissiveIntensity: 0 });
        const mesh = new THREE.Mesh(capGeo(it.w), mat);
        const cx = x0 + it.x * U;
        mesh.position.set(cx, CAP_H / 2, row.z);
        mesh.receiveShadow = true;
        this.group.add(mesh);
        const tex = labelTexture(key, it.w, color);
        const ink = labelTexture(key, it.w, INK);
        const lab = new THREE.Mesh(new THREE.PlaneGeometry(it.w * U - GAP - 0.002, U - GAP - 0.002),
          new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false }));
        lab.userData = { tex, ink };
        lab.rotation.x = -Math.PI / 2;
        lab.position.y = CAP_H / 2 + 0.0002;
        mesh.add(lab);
        this.labels.push(lab);
        if (key.k === 'f' || key.k === 'j') {
          const bump = new THREE.Mesh(new THREE.BoxGeometry(0.0045, 0.0006, 0.0008), new THREE.MeshStandardMaterial({ color: '#8d8095', roughness: 0.6 }));
          bump.position.set(0, CAP_H / 2 + 0.0003, 0.0052);
          mesh.add(bump);
        }
        const entry = { key, mesh, mat, label: lab, color: new THREE.Color(color), x: cx, z: row.z, row: row.r, w: it.w, press: 0, glow: 0 };
        this.all.push(entry);
        this.keys.set(key, entry);
        const code = it.code || key.code;
        if (code) this.byCode.set(code, key);
      }
    }
    // Invio ISO: la parte bassa nella fila di casa
    const enter = layout.rows[1].find((k) => k.mod && k.label === '↵');
    if (enter) {
      const e = this.keys.get(enter);
      const lowW = ROW_W - layout.rows[2].reduce((s, k) => s + k.w, 0);
      if (lowW > 0.5) {
        const low = new THREE.Mesh(capGeo(lowW, 1 + GAP / U), e.mat);
        low.position.set((ROW_W / 2 - lowW / 2) * U - e.x, 0, U / 2 + GAP / 2);
        e.mesh.add(low);
      }
    }
  }

  byId(id) { return this.byCode.get(id) || super.byId(id); }
  /** Tasto per codice fisico (null se questa tastiera 3D non lo ha, per esempio le frecce). */
  byCodeOf(code) { return this.byCode.get(code) || null; }
}

export class HandsSc extends Hands3D {
  static async create(box, o) {
    const h = new HandsSc(box, o);
    h.platform = o.platform === 'mac' ? 'mac' : 'pc';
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
    this.kb = new KeyboardSc(layout, this.platform || 'pc');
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

  /** Dito scelto dalla pagina (f3), altrimenti la regola di Suona. */
  _fingerOf(p) { return p.f3 || super._fingerOf(p); }

  /** Inquadratura: come Suona, con la fila delle funzioni in più in alto. */
  _fit() {
    if (!this.renderer) return;
    const w = this.box.clientWidth, h = this.box.clientHeight;
    if (!w || !h) return;
    const cam = this.camera;
    cam.fov = 30;
    cam.aspect = w / h;
    cam.updateProjectionMatrix();
    const look = new THREE.Vector3(0, 0, -0.016);
    const dir = new THREE.Vector3(0, 0.62, 0.42).normalize();
    const box = [];
    for (const x of [-0.158, 0.158]) for (const y of [0, 0.02]) for (const z of [-0.072, 0.05]) box.push(new THREE.Vector3(x, y, z));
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

  /** Tasti dell'accordo che questa tastiera 3D ha davvero (le frecce no). */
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
