/* Tastiera ISO stilizzata in 3D, costruita dal layout di js/layouts.js (posizioni e dito di ogni tasto).
 * Unità: metri. Asse x verso destra, y in alto, z verso chi guarda. La fila di casa sta a z = 0.
 * Ogni tasto del layout ha un cappuccio scuro con la scritta nel colore del suo dito; il tasto da premere
 * si accende nel colore del dito e scende quando il dito lo preme.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export const U = 0.019;            // passo tra i tasti (19 mm)
export const CAP_H = 0.0075;       // altezza del cappuccio sopra la piastra
export const TRAVEL = 0.0032;      // corsa del tasto premuto
const GAP = 0.0019;
const ROW_W = 15;                  // larghezza di una fila completa, in tasti

export const FINGER_COLORS = {
  lp: '#b78ad8', lr: '#6eb2d8', lm: '#6fc293', li: '#e2b45c',
  ri: '#e59a6b', rm: '#6fc293', rr: '#6eb2d8', rp: '#b78ad8', th: '#c9bdd2',
};

const CAP = new THREE.Color('#3a3141');
/** Inchiostro delle scritte sul tasto acceso (colore pieno del dito): contrasto ≥ 4,5:1 con tutti i colori dito. */
export const INK = '#1d1622';
const ERR = new THREE.Color('#c4364f');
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
  g.fillStyle = color;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const font = '"Atkinson Hyperlegible Next", system-ui, sans-serif';
  if (key.mod) {
    g.font = `600 ${main.length > 2 ? 34 : 46}px ${font}`;
    g.globalAlpha = 0.75;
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

/** Posizioni dei tasti: per ogni fila la x di partenza e la larghezza, con i tasti di sola vista (Win, Menu). */
function rowPlan(layout) {
  const plan = [];
  layout.rows.forEach((row, r) => {
    let items = row.map((key) => ({ key, w: key.w }));
    if (r === 4) {
      // fila in basso ISO: Ctrl Win Alt [Spazio 6,25] AltGr Win Menu Ctrl = 15 tasti
      const [ctrlL, alt, space, altGr, ctrlR] = row;
      const extra = (label) => ({ key: { mod: true, label, f: null, k: null, s: null }, w: 1.25, visualOnly: true });
      items = [{ key: ctrlL, w: 1.25 }, extra('Win'), { key: alt, w: 1.25 }, { key: space, w: 6.25 },
        { key: altGr, w: 1.25 }, extra('Win'), extra('☰'), { key: ctrlR, w: 1.25 }];
    }
    const total = items.reduce((s, it) => s + it.w, 0);
    if (r === 3 && total < ROW_W) items[items.length - 1].w += ROW_W - total;   // Maiusc destro fino al bordo
    let x = 0;
    for (const it of items) { it.x = x + it.w / 2; x += it.w; }
    plan.push(items);
  });
  return plan;
}

export class Keyboard {
  constructor(layout) {
    this.layout = layout;
    this.group = new THREE.Group();
    this.keys = new Map();          // oggetto tasto del layout -> { mesh, top, base, color, press, glow }
    this.all = [];
    this.labels = [];
    this.capColor = CAP.clone();
    this.capTop = CAP_TOP.clone();
    this._build();
  }

  _build() {
    const plan = rowPlan(this.layout);
    const x0 = -ROW_W * U / 2;
    const zOf = (r) => (r - 2) * U;
    // piastra
    const caseGeo = new RoundedBoxGeometry(ROW_W * U + 0.018, 0.012, 5 * U + 0.018, 4, 0.006);
    const caseMat = new THREE.MeshStandardMaterial({ color: '#241d29', roughness: 0.85, metalness: 0 });
    this.caseMat = caseMat;
    const plate = new THREE.Mesh(caseGeo, caseMat);
    plate.position.set(0, -0.006, zOf(2));
    plate.receiveShadow = true;
    this.group.add(plate);

    const geoCache = new Map();
    const capGeo = (w, d = 1) => {
      const k = `${w}x${d}`;
      if (!geoCache.has(k)) geoCache.set(k, new RoundedBoxGeometry(w * U - GAP, CAP_H, d * U - GAP, 3, 0.0018));
      return geoCache.get(k);
    };
    plan.forEach((items, r) => {
      for (const it of items) {
        const key = it.key;
        const finger = key.f;
        const color = finger ? FINGER_COLORS[finger] : '#9c8fa4';
        const mat = new THREE.MeshStandardMaterial({ color: CAP.clone(), roughness: 0.62, metalness: 0, emissive: new THREE.Color(color), emissiveIntensity: 0 });
        const mesh = new THREE.Mesh(capGeo(it.w), mat);
        const cx = x0 + it.x * U;
        const cz = zOf(r);
        mesh.position.set(cx, CAP_H / 2, cz);
        mesh.castShadow = false; mesh.receiveShadow = true;
        this.group.add(mesh);
        // scritta sul cappuccio, nel colore del dito
        // due scritte: nel colore del dito (tasto spento) e a inchiostro scuro (tasto acceso, colore pieno)
        const tex = labelTexture(key, it.w, color);
        const ink = labelTexture(key, it.w, INK);
        const lab = new THREE.Mesh(new THREE.PlaneGeometry(it.w * U - GAP - 0.002, U - GAP - 0.002),
          new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false }));
        lab.userData = { tex, ink };
        lab.rotation.x = -Math.PI / 2;
        this.labels.push(lab);
        lab.position.y = CAP_H / 2 + 0.0002;
        mesh.add(lab);
        // segno al tatto su F e J
        if (key.k === 'f' || key.k === 'j') {
          const bump = new THREE.Mesh(new THREE.BoxGeometry(0.0045, 0.0006, 0.0008), new THREE.MeshStandardMaterial({ color: '#8d8095', roughness: 0.6 }));
          bump.position.set(0, CAP_H / 2 + 0.0003, 0.0052);
          mesh.add(bump);
        }
        const entry = { key, mesh, mat, label: lab, color: new THREE.Color(color), x: cx, z: cz, row: r, w: it.w, press: 0, glow: 0, err: 0 };
        this.all.push(entry);
        if (!it.visualOnly) this.keys.set(key, entry);
      }
    });
    // parte bassa dell'Invio ISO (fila di casa, a destra)
    const enter = this.layout.rows[1].find((k) => k.mod && k.label === '↵');
    if (enter) {
      const e = this.keys.get(enter);
      const lowW = ROW_W - this.layout.rows[2].reduce((s, k) => s + k.w, 0);
      if (lowW > 0.5) {
        const low = new THREE.Mesh(capGeo(lowW, 1 + GAP / U), e.mat);
        low.position.set((ROW_W / 2 - lowW / 2) * U - e.x, 0, U / 2 + GAP / 2);
        low.receiveShadow = true;
        e.mesh.add(low);
        // allarga la parte alta sopra la bassa: l'Invio resta un tasto solo
      }
    }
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
    for (const row of this.layout.rows) for (const k of row) if (!k.mod && k.k === id) return k;
    return null;
  }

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

  /** press: 0..1 (corsa del tasto); glow: 0..1 (luce del colore del dito). */
  set(key, press, glow) {
    const e = this.keys.get(key);
    if (!e) return;
    e.press = press; e.glow = glow;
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
      e.mat.color.copy(this.capColor).lerp(this.capTop, 0.3).lerp(e.color, e.glow);
      if (e.err > 0) e.mat.color.lerp(ERR, e.err);
      e.mat.emissiveIntensity = e.glow * 0.12;
      const lit = e.glow >= 0.45 || e.err >= 0.45;
      const map = lit ? e.label.userData.ink : e.label.userData.tex;
      if (e.label.material.map !== map) { e.label.material.map = map; e.label.material.needsUpdate = true; }
      e.lit = lit;
    }
  }
}
