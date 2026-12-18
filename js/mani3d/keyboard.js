/* Tastiera stilizzata in 3D: forma dal formato scelto (js/formati.js: 60%…100%, ANSI o ISO), caratteri e dita dal
 * layout di js/layouts.js.
 * Unità: metri. Asse x verso destra, y in alto, z verso chi guarda. La fila di casa sta a z = 0.
 * Ogni tasto del layout ha un cappuccio scuro con la scritta nel colore del suo dito; il tasto da premere
 * si accende nel colore del dito e scende quando il dito lo preme.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import '../formati.js';            // window.DD.Formati (anche nelle pagine che non lo caricano)
import '../dita.js';               // window.DD.Dita: colori delle dita, unica tabella

export const U = 0.019;            // passo tra i tasti (19 mm)
export const CAP_H = 0.0075;       // altezza del cappuccio sopra la piastra
export const TRAVEL = 0.0032;      // corsa del tasto premuto
const GAP = 0.0019;

const DITA = globalThis.DD.Dita;
/** Colori pieni delle dita (js/dita.js): sinistra più scura, destra più chiara; 'th' = pollice destro, 'th-l' = sinistro. */
export const FINGER_COLORS = Object.freeze({ ...DITA.FILL, th: DITA.fill('th'), 'th-l': DITA.fill('th-l') });

const CAP = new THREE.Color('#3a3141');
/** Inchiostro delle scritte sul tasto acceso (colore pieno del dito): contrasto ≥ 4,5:1 con tutti i colori dito. */
export const INK = DITA.INK;
const ERR = new THREE.Color('#c4364f');
const CAP_TOP = new THREE.Color('#463c4e');

function labelFor(key, label) {
  if (key.mod) return { main: label !== undefined && label !== null ? label : key.label, small: '' };
  if (key.k === ' ') return { main: '', small: '' };
  if (/^[a-z]$/.test(key.k)) return { main: key.k.toUpperCase(), small: '' };
  return { main: key.k, small: key.s !== key.k ? key.s : '' };
}

function labelTexture(key, wUnits, color, label) {
  const px = 128;
  const c = document.createElement('canvas');
  c.width = Math.round(px * wUnits); c.height = px;
  const g = c.getContext('2d');
  const { main, small } = labelFor(key, label);
  g.fillStyle = color;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const font = '"Atkinson Hyperlegible Next", system-ui, sans-serif';
  if (key.mod) {
    const n = main.length * (wUnits < 1.2 ? 1.25 : 1);
    g.font = `600 ${n > 6 ? 24 : n > 4 ? 30 : n > 2 ? 34 : 46}px ${font}`;
    g.globalAlpha = 0.8;
    g.fillText(main, c.width / 2, px / 2);
  } else if (small) {
    g.font = `600 44px ${font}`;
    g.fillText(main, c.width / 2, px * 0.64);
    g.globalAlpha = 0.6;
    g.font = `600 32px ${font}`;
    g.fillText(small, c.width / 2, px * 0.28);
  } else if (main) {
    g.font = `700 62px ${font}`;
    g.fillText(main, c.width / 2, px / 2 + 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.userData = { color };
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Tastiera 3D di un formato (js/formati.js): new Keyboard(layout, { size, std, platform }).
 * Senza formato resta la tastiera di prima (60%, ISO per l'italiana e ANSI per la US): la usano l'animazione
 * «Guarda come si fa» e la pagina di prova mani3d.html. Il blocco delle lettere è sempre centrato su x = 0 e la fila di
 * casa sta a z = 0: le posizioni di riposo delle mani non cambiano col formato; i blocchi in più vanno a destra e in alto.
 * bounds = rettangolo della piastra (coordinate del gruppo), per l'inquadratura.
 */
export class Keyboard {
  constructor(layout, opts = {}) {
    this.layout = layout;
    const size = opts.size || '60';
    this.format = { size, std: opts.std || (opts.size ? 'ansi' : layout.id === 'it' ? 'iso' : 'ansi'), platform: opts.platform === 'mac' ? 'mac' : 'pc' };
    this.group = new THREE.Group();
    this.keys = new Map();          // oggetto tasto del layout -> { mesh, top, base, color, press, glow }
    this.byCode = new Map();        // codice fisico (KeyboardEvent.code) -> oggetto tasto
    this.all = [];
    this.labels = [];
    this.capColor = CAP.clone();
    this.capTop = CAP_TOP.clone();
    this._build();
  }

  _build() {
    const geo = window.DD.Formati.geometry(this.format.size, this.format.std, this.layout.id, this.format.platform);
    this.geo = geo;
    const x0 = -15 * U / 2;
    const zOf = (y) => (y - geo.yMain - 2) * U;
    const M = 0.009;
    this.bounds = { x0: x0 - M, x1: x0 + geo.width * U + M, z0: zOf(0) - U / 2 - M, z1: zOf(geo.height - 1) + U / 2 + M };
    // piastra
    const b = this.bounds;
    const caseGeo = new RoundedBoxGeometry(b.x1 - b.x0, 0.012, b.z1 - b.z0, 4, 0.006);
    const caseMat = new THREE.MeshStandardMaterial({ color: '#241d29', roughness: 0.85, metalness: 0 });
    this.caseMat = caseMat;
    const plate = new THREE.Mesh(caseGeo, caseMat);
    plate.position.set((b.x0 + b.x1) / 2, -0.006, (b.z0 + b.z1) / 2);
    plate.receiveShadow = true;
    this.group.add(plate);

    const geoCache = new Map();
    const capGeo = (w, d = 1) => {
      const k = `${w}x${d}`;
      if (!geoCache.has(k)) geoCache.set(k, new RoundedBoxGeometry(w * U - GAP, CAP_H, d * U - GAP, 3, 0.0018));
      return geoCache.get(k);
    };
    for (const it of geo.keys) {
      const key = it.key;
      const iso = it.shape === 'iso-enter';
      const h = iso ? 1 : it.h;
      const color = it.f ? FINGER_COLORS[it.f] : '#9c8fa4';
      const mat = new THREE.MeshStandardMaterial({ color: CAP.clone(), roughness: 0.62, metalness: 0, emissive: new THREE.Color(color), emissiveIntensity: 0 });
      const mesh = new THREE.Mesh(capGeo(it.w, h), mat);
      const cx = x0 + (it.x + it.w / 2) * U;
      const cz = zOf(it.y) + (h - 1) * U / 2;
      mesh.position.set(cx, CAP_H / 2, cz);
      mesh.castShadow = false; mesh.receiveShadow = true;
      this.group.add(mesh);
      // due scritte: nel colore del dito (tasto spento) e a inchiostro scuro (tasto acceso, colore pieno)
      const tex = labelTexture(key, it.w, color, it.label);
      const ink = labelTexture(key, it.w, INK, it.label);
      const lab = new THREE.Mesh(new THREE.PlaneGeometry(it.w * U - GAP - 0.002, U - GAP - 0.002),
        new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false }));
      lab.userData = { tex, ink };
      lab.rotation.x = -Math.PI / 2;
      this.labels.push(lab);
      lab.position.y = CAP_H / 2 + 0.0002;
      // tasti alti (+ e Invio del tastierino): la scritta in alto, come sui tasti veri
      if (h > 1) lab.position.z = -(h - 1) * U / 2;
      mesh.add(lab);
      // segno al tatto su F e J
      if (key.k === 'f' || key.k === 'j') {
        const bump = new THREE.Mesh(new THREE.BoxGeometry(0.0045, 0.0006, 0.0008), new THREE.MeshStandardMaterial({ color: '#8d8095', roughness: 0.6 }));
        bump.position.set(0, CAP_H / 2 + 0.0003, 0.0052);
        mesh.add(bump);
      }
      // Invio ISO: la parte bassa nella fila di casa, allineata a destra (l'Invio resta un tasto solo)
      if (iso) {
        const low = new THREE.Mesh(capGeo(1.25, 1 + GAP / U), mat);
        low.position.set((it.w / 2 - 0.625) * U, 0, U / 2 + GAP / 2);
        low.receiveShadow = true;
        mesh.add(low);
      }
      const entry = { key, code: it.code, mesh, mat, label: lab, color: new THREE.Color(color), use: new THREE.Color(color), x: cx, z: cz, row: it.y - geo.yMain, w: it.w, press: 0, glow: 0, err: 0 };
      this.all.push(entry);
      this.keys.set(key, entry);
      this.byCode.set(it.code, key);
    }
    if (geo.knob) this._knob(geo.knob, x0, zOf);
  }

  /** Manopola del volume (75%): cilindro zigrinato con una tacca. Non è un tasto: niente dito, niente luce, niente nota. */
  _knob(n, x0, zOf) {
    const r = U * 0.4, hgt = CAP_H * 1.9;
    const mat = new THREE.MeshStandardMaterial({ color: '#4a4152', roughness: 0.45, metalness: 0.35, flatShading: true });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(r, r, hgt, 24), mat);   // 24 facce piatte = zigrinatura
    body.position.set(x0 + (n.x + n.w / 2) * U, hgt / 2, zOf(n.y) + (n.h - 1) * U / 2);
    body.receiveShadow = true;
    body.name = 'knob';
    body.userData.label = n.label;
    const groove = new THREE.Mesh(new THREE.BoxGeometry(0.0012, 0.0004, r * 0.75), new THREE.MeshStandardMaterial({ color: '#d9cfe0', roughness: 0.5 }));
    groove.position.set(0, hgt / 2 + 0.0002, -r * 0.45);
    body.add(groove);
    this.group.add(body);
    this.knob = body;
  }

  entry(key) { return this.keys.get(key) || null; }

  /** Libera geometrie, materiali e texture (anche la seconda scritta, a inchiostro): al cambio di layout. */
  dispose() {
    const geos = new Set(), mats = new Set(), texs = new Set();
    this.group.traverse((o) => {
      if (o.geometry) geos.add(o.geometry);
      if (o.material) mats.add(o.material);
      if (o.userData && o.userData.tex) { texs.add(o.userData.tex); texs.add(o.userData.ink); }
    });
    for (const m of mats) { if (m.map) texs.add(m.map); m.dispose(); }
    for (const g of geos) g.dispose();
    for (const t of texs) t.dispose();
  }

  /** Tasto per id di Suona: carattere base del tasto, oppure 'shiftL' / 'shiftR'. */
  byId(id) {
    if (id === 'shiftL') return this.shiftKey('lp');
    if (id === 'shiftR') return this.shiftKey('rp');
    for (const row of this.layout.rows) for (const k of row) if (!k.mod && k.k === id && this.keys.has(k)) return k;
    return null;
  }

  /** Tasto per codice fisico (null se questo formato non lo ha). */
  byCodeOf(code) { return this.byCode.get(code) || null; }

  /** Colori del palco: piastra e cappucci (le scritte restano nel colore del dito). */
  setTheme({ plate, cap }) {
    if (plate) this.caseMat.color.set(plate);
    if (cap) { this.capColor.set(cap); this.capTop.set(cap).offsetHSL(0, 0, 0.05); }
  }

  /**
   * Scritte sopra le mani: tutte (stile «Lettere sopra le mani») oppure solo quelle dei tasti accesi, cioè il tasto
   * da premere (sempre). Le altre restano sui tasti, sotto le mani.
   */
  setLabelsOnTop(all) {
    for (const e of this.all) {
      const l = e.label;
      const on = all || e.glow > 0.05;
      l.material.depthTest = !on;
      l.material.opacity = all && e.glow <= 0.05 ? 0.82 : 1;
      l.renderOrder = on ? 10 : 0;
    }
  }

  /** Centro della faccia superiore del tasto a riposo, in coordinate del mondo. */
  topOf(key, target = new THREE.Vector3()) {
    const e = this.keys.get(key);
    target.set(e.x, CAP_H, e.z);
    return this.group.localToWorld(target);
  }

  /** Bordo sinistro o destro del tasto (x nel mondo). */
  edgeOf(key, side) {
    const e = this.keys.get(key);
    return this.group.localToWorld(new THREE.Vector3(e.x + (side === 'left' ? -1 : 1) * (e.w * U) / 2, 0, e.z)).x;
  }

  /** Tasti Maiusc: sinistro (mignolo sinistro) e destro (mignolo destro). */
  shiftKey(finger) {
    const row = this.layout.rows[3];
    return finger === 'lp' ? row[0] : row[row.length - 1];
  }

  spaceKey() { return this.layout.rows[4].find((k) => k.k === ' '); }

  /**
   * press: 0..1 (corsa del tasto); glow: 0..1 (luce del colore del dito). finger (lp…rp, lt, rt): il dito che preme
   * davvero, quando non è quello della geometria (Cmd o Alt col pollice sinistro, dito spostato perché occupato);
   * la luce prende il suo colore e lo tiene mentre sfuma.
   */
  set(key, press, glow, finger = null) {
    const e = this.keys.get(key);
    if (!e) return;
    e.press = press; e.glow = glow;
    if (finger && FINGER_COLORS[finger]) e.use.set(FINGER_COLORS[finger]);
    else if (!glow) e.use.copy(e.color);
  }

  /** Tasto sbagliato: 0..1 di rosso (come il tasto rosso della tastiera piatta). */
  setError(key, amount) {
    const e = this.keys.get(key);
    if (e) e.err = amount;
  }

  update() {
    for (const e of this.all) {
      e.mesh.position.y = CAP_H / 2 - e.press * TRAVEL;
      // acceso = colore pieno del dito; la scritta passa a inchiostro scuro appena il colore prevale
      e.mat.color.copy(this.capColor).lerp(this.capTop, 0.3).lerp(e.use, e.glow);
      if (e.err > 0) e.mat.color.lerp(ERR, e.err);
      e.mat.emissiveIntensity = e.glow * 0.12;
      const lit = e.glow >= 0.45 || e.err >= 0.45;
      const map = lit ? e.label.userData.ink : e.label.userData.tex;
      if (e.label.material.map !== map) { e.label.material.map = map; e.label.material.needsUpdate = true; }
      e.lit = lit;
    }
  }
}
