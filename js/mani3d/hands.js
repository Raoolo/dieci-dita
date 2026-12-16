/* Mani articolate: modelli "generic-hand" di WebXR Input Profiles (MIT), 25 articolazioni con i nomi WebXR.
 * Nei file le articolazioni sono tutte sorelle (pose in spazio mano, come le dà WebXR): qui si ricostruisce
 * la catena di ogni dito (metacarpo -> falangi -> punta), si piega ogni giunto attorno al suo asse X
 * (convenzione WebXR: -Z lungo l'osso, +Y sul dorso) e si scrivono le pose risultanti sulle ossa.
 *
 * Ogni dito ha una piccola IK numerica (Levenberg-Marquardt, 3 parametri): data la posizione voluta
 * della punta nel mondo trova apertura laterale e flessione, tenendo le articolazioni vicine a una posa
 * rilassata. Il polso si muove poco e solo nel piano della tastiera.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { loopSubdivide } from './subdivide.js';
import { createCornetto } from './charm.js';
import { bodyWeights, buildOffset, injectBuild, strandGeometry, hairMaterial, hairColorFor, hairDrawCount, HAIR_SHELLS } from './body.js';

const CHAINS = {
  thumb: ['thumb-metacarpal', 'thumb-phalanx-proximal', 'thumb-phalanx-distal', 'thumb-tip'],
  index: ['index-finger-metacarpal', 'index-finger-phalanx-proximal', 'index-finger-phalanx-intermediate', 'index-finger-phalanx-distal', 'index-finger-tip'],
  middle: ['middle-finger-metacarpal', 'middle-finger-phalanx-proximal', 'middle-finger-phalanx-intermediate', 'middle-finger-phalanx-distal', 'middle-finger-tip'],
  ring: ['ring-finger-metacarpal', 'ring-finger-phalanx-proximal', 'ring-finger-phalanx-intermediate', 'ring-finger-phalanx-distal', 'ring-finger-tip'],
  pinky: ['pinky-finger-metacarpal', 'pinky-finger-phalanx-proximal', 'pinky-finger-phalanx-intermediate', 'pinky-finger-phalanx-distal', 'pinky-finger-tip'],
};
/** Codici dito del gioco (js/layouts.js) -> dito del modello. */
export const FINGER_OF = { p: 'pinky', r: 'ring', m: 'middle', i: 'index', h: 'thumb' };

/** Mani un po' più piccole del modello (adulto grande): coprono meno tastiera e stanno meglio sui tasti da 19 mm. */
const HAND_SCALE = 0.9;
const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);

// Parametri per dito: [apertura laterale, flessione alla nocca, flessione delle falangi]; per il pollice
// [flessione e apertura al metacarpo, flessione delle falangi]. pref = posa rilassata, w = quanto ci tiene.
const SPEC = {
  // limiti anatomici: niente iperestensione alla nocca (al massimo ~6°), falangi solo in flessione, apertura laterale
  // entro ~23° (mignolo ~29°, raggiunge il Maiusc)
  finger: { lo: [-0.4, -0.1, 0.1], hi: [0.4, 1.4, 1.7], pref: [0, 0.55, 0.85], w: [4e-4, 2e-5, 3e-5] },
  thumb: { lo: [-0.6, -0.6, 0], hi: [0.6, 0.6, 1.2], pref: [0, 0, 0.35], w: [4e-5, 4e-5, 4e-5] },
};

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _v = new THREE.Vector3();

class Finger {
  constructor(name, bones, rest) {
    this.name = name;
    this.isThumb = name === 'thumb';
    this.bones = CHAINS[name].map((n) => bones[n]);
    // pose a riposo (spazio armatura) e trasformazioni locali tra un giunto e il successivo
    this.restW = CHAINS[name].map((n) => rest[n].clone());
    this.local = this.restW.map((w, i) => (i === 0 ? w.clone() : this.restW[i - 1].clone().invert().multiply(w)));
    this.spec = this.isThumb ? SPEC.thumb : SPEC.finger;
    if (name === 'pinky') this.spec = { ...SPEC.finger, lo: [-0.5, ...SPEC.finger.lo.slice(1)], hi: [0.5, ...SPEC.finger.hi.slice(1)] };
    else if (!this.isThumb) this.spec = { ...SPEC.finger, lo: [-0.3, ...SPEC.finger.lo.slice(1)], hi: [0.3, ...SPEC.finger.hi.slice(1)] };
    this.theta = this.spec.pref.slice();
    this.out = this.restW.map(() => new THREE.Matrix4());
    this.tip = new THREE.Vector3();
  }

  /** Rotazione del giunto i dati i parametri. Restituisce un quaternione (o null se il giunto è fermo). */
  _rot(i, th, q) {
    if (this.isThumb) {
      if (i === 0) return q.setFromAxisAngle(X, -th[0]).multiply(_q2.setFromAxisAngle(Y, th[1]));
      if (i === 1) return q.setFromAxisAngle(X, -th[2] * 0.7);
      if (i === 2) return q.setFromAxisAngle(X, -th[2] * 0.9);
      return null;
    }
    if (i === 1) return q.setFromAxisAngle(Y, th[0]).multiply(_q2.setFromAxisAngle(X, -th[1]));
    if (i === 2) return q.setFromAxisAngle(X, -th[2]);
    if (i === 3) return q.setFromAxisAngle(X, -th[2] * 0.4);
    return null;
  }

  /** Cinematica diretta: pose del dito in spazio armatura; restituisce la punta. */
  fk(th = this.theta, out = this.out) {
    for (let i = 0; i < this.local.length; i++) {
      if (i === 0) out[0].copy(this.local[0]);
      else out[i].multiplyMatrices(out[i - 1], this.local[i]);
      const q = this._rot(i, th, _q);
      if (q) out[i].multiply(_m.makeRotationFromQuaternion(q));
    }
    return this.tip.setFromMatrixPosition(out[out.length - 1]);
  }

  /** IK: porta la punta verso target (spazio armatura). Parte dalla soluzione precedente. */
  /**
   * maxStep: variazione massima di ogni angolo in questa chiamata (radianti), per non far scattare il dito tra
   * due fotogrammi; Infinity quando il tempo salta (cambio brano, test con tempo fermo).
   */
  solve(target, iters = 8, maxStep = Infinity) {
    const th = this.theta, { lo, hi, pref, w } = this.spec;
    const prev = th.slice();
    const { scratch, J, e, p } = this._ik || (this._ik = {
      scratch: this.restW.map(() => new THREE.Matrix4()),
      J: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()],
      e: new THREE.Vector3(), p: new THREE.Vector3(),
    });
    const h = 1e-4;
    for (let it = 0; it < iters; it++) {
      p.copy(this.fk(th, scratch));
      e.subVectors(target, p);
      if (e.lengthSq() < 1e-8) break;
      for (let k = 0; k < 3; k++) {
        const old = th[k];
        th[k] = old + h;
        J[k].copy(this.fk(th, scratch)).sub(p).divideScalar(h);
        th[k] = old;
      }
      // (JᵀJ + λI + W) Δ = Jᵀe + W (pref - θ)
      const lambda = 2e-6;
      const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], b = [0, 0, 0];
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 3; c++) A[r][c] = J[r].dot(J[c]);
        A[r][r] += lambda + w[r];
        b[r] = J[r].dot(e) + w[r] * (pref[r] - th[r]);
      }
      const d = solve3(A, b);
      if (!d) break;
      for (let k = 0; k < 3; k++) th[k] = Math.min(hi[k], Math.max(lo[k], th[k] + Math.max(-0.35, Math.min(0.35, d[k]))));
    }
    if (maxStep < Infinity) for (let k = 0; k < 3; k++) th[k] = prev[k] + Math.max(-maxStep, Math.min(maxStep, th[k] - prev[k]));
    return this.fk(th);
  }

  /** Scrive le pose calcolate sulle ossa. */
  apply() {
    this.fk();
    for (let i = 0; i < this.bones.length; i++) {
      this.out[i].decompose(this.bones[i].position, this.bones[i].quaternion, _v);
    }
  }
}

function solve3(A, b) {
  const [a, bb, c] = A[0], [d, e, f] = A[1], [g, h, i] = A[2];
  const det = a * (e * i - f * h) - bb * (d * i - f * g) + c * (d * h - e * g);
  if (Math.abs(det) < 1e-30) return null;
  const inv = [
    [(e * i - f * h), -(bb * i - c * h), (bb * f - c * e)],
    [-(d * i - f * g), (a * i - c * g), -(a * f - c * d)],
    [(d * h - e * g), -(a * h - bb * g), (a * e - bb * d)],
  ];
  return [0, 1, 2].map((r) => (inv[r][0] * b[0] + inv[r][1] * b[1] + inv[r][2] * b[2]) / det);
}

export class Hand {
  /** side: 'l' | 'r'; gltf: risultato di GLTFLoader. */
  constructor(side, gltf, material) {
    this.side = side;
    this.root = new THREE.Group();              // origine = polso, orientata nel mondo
    this.model = gltf.scene;
    this.root.add(this.model);
    const bones = {};
    this.model.traverse((o) => {
      if (o.isBone) bones[o.name] = o;
      if (o.isSkinnedMesh) this.mesh = o;
    });
    const m = this.mesh;
    this.bones = bones;
    const rest = {};
    for (const [n, b] of Object.entries(bones)) { b.updateMatrix(); rest[n] = b.matrix.clone(); }
    this.rest = rest;
    // dorso della mano in spazio armatura (+Y del polso, convenzione WebXR)
    this.back = Y.clone().applyQuaternion(new THREE.Quaternion().setFromRotationMatrix(rest.wrist)).normalize();
    // due passate di Loop: profilo morbido (circa 37 000 triangoli per mano); la prima serve anche ai peli
    const g1 = loopSubdivide(m.geometry);
    const g2 = loopSubdivide(g1);
    const boneNames = m.skeleton.bones.map((b) => b.name);
    bodyWeights(g2, boneNames, this.back);
    this._hairW1 = bodyWeights(g1, boneNames, this.back).hair;
    this._g1 = g1;
    m.geometry = g2;
    m.material = material;
    m.castShadow = true;
    m.frustumCulled = false;
    m.renderOrder = 2;
    this.material = material;
    this.wristRest = new THREE.Vector3().setFromMatrixPosition(rest.wrist);
    this.model.position.copy(this.wristRest).negate();
    this.fingers = {};
    for (const n of Object.keys(CHAINS)) this.fingers[n] = new Finger(n, bones, rest);
    this.armature = bones.wrist.parent;
    this._fingerAttributes();
    // mano velata senza "raggi X": prima una passata di sola profondità (dopo le scritte dei tasti, prima della
    // pelle), così la pelle semitrasparente disegna solo lo strato più vicino e non le dita dietro il palmo
    const preMat = new THREE.MeshBasicMaterial({ colorWrite: false, transparent: true });
    preMat.onBeforeCompile = (sh) => injectBuild(sh, material.userData.u);   // stessa corporatura della pelle
    const pre = new THREE.SkinnedMesh(m.geometry, preMat);
    pre.bind(m.skeleton, m.bindMatrix);
    pre.frustumCulled = false;
    pre.renderOrder = 1;
    m.parent.add(pre);
    this.depthMesh = pre;
    this._buildNails();
    this._buildForearm();
    this._buildHair();
  }

  /** Peli: ciuffi sottili sulla mano (con lo skinning) e sull'avambraccio. Nascosti finché la quantità è 0. */
  _buildHair() {
    const u = this.material.userData.u;
    const knuckle = new THREE.Vector3().setFromMatrixPosition(this.rest['middle-finger-phalanx-proximal']);
    this.hairU = {
      uHair: { value: 0 }, uCount: { value: HAIR_SHELLS },
      uComb: { value: knuckle.clone().sub(this.wristRest).normalize() },
      uHairColor: { value: new THREE.Color('#4a3326') }, uHairAlpha: { value: 1 }, uBuild: u.uBuild,
    };
    const hw = this._hairW1;
    const comb = this.hairU.uComb.value;
    // mano: dorso rado e corto, polso più fitto; verso le dita
    const geo = strandGeometry(this._g1, hw, { count: 1800, comb, width: 0.00014, seed: this.side === 'l' ? 11 : 12, skinned: true,
      len: (w, r) => 0.0014 + 0.0018 * w + 0.0009 * r });
    const hand = new THREE.SkinnedMesh(geo, hairMaterial(this.hairU));
    hand.bind(this.mesh.skeleton, this.mesh.bindMatrix);
    hand.frustumCulled = false;
    hand.renderOrder = 3;
    hand.visible = false;
    this.mesh.parent.add(hand);
    this.hairMeshes = [hand];
    if (this.forearm) {
      const tg = this.forearm.geometry;
      const nrm = tg.attributes.normal, n = nrm.count;
      const hwArm = new Float32Array(n);
      const v = new THREE.Vector3();
      // avambraccio: fitto sul lato del dorso, rado sui fianchi, niente sotto
      for (let i = 0; i < n; i++) { v.fromBufferAttribute(nrm, i); const f = v.dot(this.back); hwArm[i] = Math.min(1, Math.max(0, (f + 0.35) / 0.7)); }
      tg.setAttribute('aHairW', new THREE.BufferAttribute(hwArm, 1));
      // i peli dell'avambraccio vanno verso la mano, lungo il braccio
      const ag = strandGeometry(tg, hwArm, { count: 2600, comb, seed: this.side === 'l' ? 21 : 22,
        len: (w, r) => 0.0026 + 0.0012 * w + 0.0016 * r, width: 0.00012, lift: 0.26 });
      const arm = new THREE.Mesh(ag, hairMaterial(this.hairU, { arm: true }));
      arm.frustumCulled = false;
      arm.renderOrder = 3;
      arm.visible = false;
      this.armature.add(arm);
      this.hairMeshes.push(arm);
    }
    this.hairTriangles = this.hairMeshes.reduce((s, mm) => s + mm.geometry.attributes.position.count / 3, 0);
  }

  /** Gusci di peli attivi (per alleggerire se i fotogrammi calano). */
  setHairShells(n) { this.hairU.uCount.value = Math.max(2, Math.min(HAIR_SHELLS, n)); this._hairRange(); }
  /** Solo i ciuffi tenuti passano dalla GPU (anche skinning e vertici), non solo dalla rasterizzazione. */
  _hairRange() {
    const hu = this.hairU;
    if (!hu || !this.hairMeshes) return;
    for (const hm of this.hairMeshes) hm.geometry.setDrawRange(0, hairDrawCount(hm.geometry.userData.strands, hu.uHair.value, hu.uCount.value));
  }
  /**
   * Avambraccio che sfuma nel buio: si estrude l'anello aperto del polso (il bordo della mesh) all'indietro,
   * allargandolo appena, con opacità che scende a zero. Così il taglio del modello non si vede da nessuna
   * inquadratura. Vive nello spazio armatura (il polso non si muove rispetto alla mano).
   */
  _buildForearm() {
    const pos = this.mesh.geometry.attributes.position;
    const knuckle = new THREE.Vector3().setFromMatrixPosition(this.rest['middle-finger-phalanx-proximal']);
    const back = this.wristRest.clone().sub(knuckle).normalize();
    const V = [];
    let m = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      const v = new THREE.Vector3().fromBufferAttribute(pos, i);
      V.push(v);
      m = Math.max(m, v.dot(back));
    }
    // sezione del polso: i vertici della parete appena prima del tappo piatto
    const wall = V.filter((v) => { const d = v.dot(back); return d > m - 0.014 && d < m - 0.003; });
    if (wall.length < 12) return;
    const e1 = new THREE.Vector3(0, 1, 0).addScaledVector(back, -back.y).normalize();
    const e2 = new THREE.Vector3().crossVectors(back, e1).normalize();
    const c = wall.reduce((s, v) => s.add(v), new THREE.Vector3()).divideScalar(wall.length);
    // asse principale dell'ellisse (PCA 2x2) e raggi = estensione massima
    let sxx = 0, syy = 0, sxy = 0;
    const uv = wall.map((v) => { const d = v.clone().sub(c); const x = d.dot(e1), y = d.dot(e2); sxx += x * x; syy += y * y; sxy += x * y; return [x, y]; });
    const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy);
    const ax = [Math.cos(ang), Math.sin(ang)], ay = [-Math.sin(ang), Math.cos(ang)];
    const ra = Math.max(...uv.map(([x, y]) => Math.abs(x * ax[0] + y * ax[1])));
    const rb = Math.max(...uv.map(([x, y]) => Math.abs(x * ay[0] + y * ay[1])));
    const A = e1.clone().multiplyScalar(ax[0]).addScaledVector(e2, ax[1]);
    const B = e1.clone().multiplyScalar(ay[0]).addScaledVector(e2, ay[1]);
    const c0 = c.clone().addScaledVector(back, m - c.dot(back));     // centro del tappo del polso
    // anelli: i primi nascono dentro la mano, più stretti, e si allargano fino a uscire dalla pelle senza scalino
    const LEN = 0.1, SEG = 40;
    const S = [-0.009, -0.006, -0.003, 0, 0.002];
    for (let k = 1; k <= 9; k++) S.push(0.002 + (k / 9) * (LEN - 0.002));
    const RINGS = S.length;
    const verts = [], fade = [], index = [], normals = [];
    for (const sPos of S) {
      const grow = sPos < 0.002 ? 0.97 + 0.08 * ((sPos + 0.009) / 0.011) : 1.05 + 0.06 * (sPos / LEN);
      const center = c0.clone().addScaledVector(back, sPos);
      const f = sPos <= 0.004 ? 1 : Math.pow(1 - (sPos - 0.004) / (LEN - 0.004), 2);
      for (let k = 0; k < SEG; k++) {
        const t = (k / SEG) * Math.PI * 2;
        const q = center.clone().addScaledVector(A, Math.cos(t) * ra * grow).addScaledVector(B, Math.sin(t) * rb * grow);
        verts.push(q.x, q.y, q.z);
        fade.push(f);
        // normale dell'ellisse, senza la pendenza del cono: ombreggiatura continua con il polso
        const nv = A.clone().multiplyScalar(Math.cos(t) / ra).addScaledVector(B, Math.sin(t) / rb).normalize();
        normals.push(nv.x, nv.y, nv.z);
      }
    }
    for (let r = 0; r < RINGS - 1; r++) {
      for (let k = 0; k < SEG; k++) {
        const a = r * SEG + k, b = r * SEG + (k + 1) % SEG, c2 = (r + 1) * SEG + k, d = (r + 1) * SEG + (k + 1) % SEG;
        index.push(a, c2, b, b, c2, d);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setAttribute('aFade', new THREE.Float32BufferAttribute(fade, 1));
    geo.setIndex(index);
    // verso delle facce: se i triangoli guardano dentro il tubo si girano (le normali sono quelle radiali)
    geo.computeVertexNormals();
    const probe = new THREE.Vector3().fromBufferAttribute(geo.attributes.normal, SEG * 6);
    if (probe.dot(new THREE.Vector3(normals[SEG * 18], normals[SEG * 18 + 1], normals[SEG * 18 + 2])) < 0) {
      for (let i = 0; i < index.length; i += 3) { const t = index[i + 1]; index[i + 1] = index[i + 2]; index[i + 2] = t; }
      geo.setIndex(index);
    }
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    const mat = forearmMaterial(this.material);
    const arm = new THREE.Mesh(geo, mat);
    arm.renderOrder = 2;
    arm.frustumCulled = false;
    this.armature.add(arm);
    this.forearm = arm;
    // passata di profondità dell'avambraccio (dove è ancora quasi opaco): con le mani velate non lascia vedere il
    // tappo del polso che sta dentro
    const preMat = new THREE.MeshBasicMaterial({ colorWrite: false, transparent: true });
    const uB = this.material.userData.u;
    preMat.onBeforeCompile = (sh) => {
      sh.uniforms.uBuild = uB.uBuild;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aFade; varying float vFade; uniform float uBuild;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFade = aFade;\ntransformed += normal * uBuild * (1.0 + (1.0 - aFade));');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vFade;')
        .replace('void main() {', 'void main() {\n  if (vFade < 0.6) discard;');
    };
    const armPre = new THREE.Mesh(geo, preMat);
    armPre.renderOrder = 1;
    armPre.frustumCulled = false;
    this.armature.add(armPre);
  }

  /**
   * Attributi per lo shader della pelle: dito del vertice (1..5, 0 = palmo), quanto sta sulle ultime falangi
   * (colore del dito) e quanto appartiene al dito intero (opacità del dito attivo).
   */
  _fingerAttributes() {
    const g = this.mesh.geometry;
    const si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
    const joints = this.mesh.skeleton.bones.map((b) => b.name);
    const fingerOf = {}, tipW = {}, ownW = {};
    for (const [f, chain] of Object.entries(CHAINS)) {
      chain.forEach((n, i) => {
        fingerOf[n] = f;
        tipW[n] = i >= chain.length - 3 ? 1 : i === chain.length - 4 && f !== 'thumb' ? 0.35 : 0;
        ownW[n] = i === 0 ? (f === 'thumb' ? 0.8 : 0.25) : 1;
      });
    }
    const n = si.count;
    const aFinger = new Float32Array(n), aTip = new Float32Array(n), aOwn = new Float32Array(n);
    for (let v = 0; v < n; v++) {
      const acc = {}, own = {};
      for (let k = 0; k < 4; k++) {
        const name = joints[si.getComponent(v, k)], w = sw.getComponent(v, k);
        const f = fingerOf[name];
        if (!f || !w) continue;
        acc[f] = (acc[f] || 0) + w * tipW[name];
        own[f] = (own[f] || 0) + w * ownW[name];
      }
      let best = null, bw = -1;
      for (const [f, w] of Object.entries(own)) if (w > bw) { bw = w; best = f; }
      aFinger[v] = best ? FINGER_ORDER.indexOf(best) + 1 : 0;
      aTip[v] = best ? Math.min(1, acc[best] || 0) : 0;
      aOwn[v] = best ? Math.min(1, bw) : 0;
    }
    g.setAttribute('aFinger', new THREE.BufferAttribute(aFinger, 1));
    g.setAttribute('aTipW', new THREE.BufferAttribute(aTip, 1));
    g.setAttribute('aOwnW', new THREE.BufferAttribute(aOwn, 1));
  }

  /**
   * Unghie stilizzate: una calotta sottile sul dorso dell'ultima falange di ogni dito, figlia dell'osso
   * (segue il dito). Posizione e misure ricavate dalla pelle ammorbidita a riposo, nel riferimento dell'osso.
   */
  _buildNails() {
    const g = this.mesh.geometry;
    const pos = g.attributes.position, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
    const joints = this.mesh.skeleton.bones.map((b) => b.name);
    this.nails = {};
    const nailGroup = [];
    for (const [f, chain] of Object.entries(CHAINS)) {
      const distal = chain[chain.length - 2], tip = chain[chain.length - 1];
      const inv = this.rest[distal].clone().invert();
      const tipLocal = new THREE.Vector3().setFromMatrixPosition(this.rest[tip]).applyMatrix4(inv);
      const L = tipLocal.length();
      const axis = tipLocal.clone().normalize();
      const dorsal = Y.clone().addScaledVector(axis, -Y.dot(axis)).normalize();
      const across = new THREE.Vector3().crossVectors(dorsal, axis).normalize();
      // vertici dell'ultima falange nel riferimento (across, dorsal, axis)
      const pts = [];
      const v = new THREE.Vector3();
      for (let i = 0; i < pos.count; i++) {
        let w = 0;
        for (let k = 0; k < 4; k++) {
          const nm = joints[si.getComponent(i, k)];
          if (nm === distal || nm === tip) w += sw.getComponent(i, k);
        }
        if (w < 0.6) continue;
        v.fromBufferAttribute(pos, i).applyMatrix4(inv);
        pts.push([v.dot(across), v.dot(dorsal), v.dot(axis)]);
      }
      // l'unghia copre la parte alta dell'ultima falange e finisce poco prima della punta
      const maxS = Math.max(...pts.map((p) => p[2]));
      const sEnd = maxS - 0.0011, len = 0.6 * L, sc = sEnd - len / 2;
      const ring = pts.filter((p) => Math.abs(p[2] - sc) < 0.002 && p[1] > 0);
      if (ring.length < 6) continue;
      const halfW = Math.max(...ring.map((p) => Math.abs(p[0])));
      const w = 2 * 0.64 * halfW, th = 0.00085;
      // altezza della pelle sotto un punto (x, s): il punto più sul dorso tra i vertici vicini
      const dorsalPts = pts.filter((p) => p[1] > 0 && p[2] > sc - len && p[2] < sEnd + 0.003);
      const surf = (x, z) => {
        let best = -Infinity, rad = 0.0012;
        while (best === -Infinity && rad < 0.005) {
          for (const p of dorsalPts) if (Math.abs(p[0] - x) < rad && Math.abs(p[2] - z) < rad && p[1] > best) best = p[1];
          rad *= 1.6;
        }
        return best;
      };
      const geo = new THREE.SphereGeometry(1, 28, 14);
      const gp = geo.attributes.position;
      for (let i = 0; i < gp.count; i++) {
        const x = gp.getX(i) * w / 2, z = sc + gp.getZ(i) * len / 2;
        // calotta: sopra la pelle fino a th al centro, sotto la pelle dall'altra parte (non si vede)
        const y = surf(x, z) + 0.00012 + th * gp.getY(i);
        gp.setXYZ(i, x, y, z);
      }
      geo.computeVertexNormals();
      const mat = new THREE.MeshPhysicalMaterial({ color: '#c0392b', roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.15, transparent: true });
      const nail = new THREE.Mesh(geo, mat);
      nail.renderOrder = 4;
      nail.castShadow = false;
      // vertici già nel riferimento (across, dorsal, axis) dell'osso: basta la rotazione di quel riferimento
      nail.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(across, dorsal, axis));
      this.bones[distal].add(nail);
      nail.userData.dorsal = dorsal.clone();
      this.nails[f] = nail;
      nailGroup.push(nail);
    }
  }

  /**
   * Stato delle dita per lo shader: { index: [colore, 0..1], ... } = dito che sta per suonare (colore della punta
   * e opacità piena). Le dita assenti tornano pelle.
   */
  /**
   * Anello del portafortuna sul mignolo (spazio armatura, a riposo): a metà della falange prossimale, raggio dalla
   * pelle intorno a quell'osso. Calcolato una volta.
   */
  _pinkyRing() {
    if (this._ring) return this._ring;
    const bone = 'pinky-finger-phalanx-proximal';
    const pp = (n) => new THREE.Vector3().setFromMatrixPosition(this.rest[n]);
    const p0 = pp(bone), p1 = pp('pinky-finger-phalanx-intermediate');
    const axis = p1.clone().sub(p0);
    const len = axis.length();
    axis.normalize();
    const c0 = p0.clone().addScaledVector(axis, len * 0.45);
    const g = this.mesh.geometry, pos = g.attributes.position, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
    const bi = this.mesh.skeleton.bones.findIndex((b) => b.name === bone);
    const d = [];
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      let w = 0;
      for (let k = 0; k < 4; k++) if (si.getComponent(i, k) === bi) w += sw.getComponent(i, k);
      if (w < 0.6) continue;
      v.fromBufferAttribute(pos, i).sub(c0);
      const along = v.dot(axis);
      if (Math.abs(along) > len * 0.12) continue;
      d.push(v.addScaledVector(axis, -along).length());
    }
    d.sort((a, b) => a - b);
    const r = d.length ? d[Math.floor(d.length * 0.6)] : 0.0075;
    const B = this.back.clone().addScaledVector(axis, -this.back.dot(axis)).normalize();
    const A = new THREE.Vector3().crossVectors(B, axis).normalize();
    const ulnar = p0.clone().sub(pp('index-finger-phalanx-proximal')).normalize();
    this._ring = { bone, c0, A, B, ra: r, rb: r, back: axis, dorsal: this.back.clone(), ulnar };
    return this._ring;
  }

  /** Portafortuna: 'cornetto' (anellino sul mignolo) oppure null. Segue il dito; trasparenza dallo stile (setLook). */
  setCharm(kind) {
    const want = kind === 'cornetto' ? kind : null;
    if ((this.charm ? this.charm.kind : null) === want) return;
    if (this.charm) { this.charm.group.removeFromParent(); this.charm.dispose(); this.charm = null; }
    if (!want) return;
    const ring = this._pinkyRing();
    const c = createCornetto(ring, this.side);
    c.kind = want;
    c.setOpacity(this._opacity ?? 1);
    // dallo spazio armatura a riposo allo spazio dell'osso: poi segue la falange
    c.group.applyMatrix4(this.rest[ring.bone].clone().invert());
    this.bones[ring.bone].add(c.group);
    this.charm = c;
  }

  /** Quanto la mano sta suonando (0..1): il dito più attivo. */
  activity() { return Math.max(0, ...Object.values(this.active || {}).map((s) => s[1])); }

  /**
   * Stato delle dita: { index: [colore, punta 0..1, movimento 0..1], ... }. La punta prende il colore del dito
   * quando sta per suonare; il movimento alza l'opacità del dito mentre parte, arriva e torna.
   */
  setFingers(map) {
    const u = this.material.userData.u;
    FINGER_ORDER.forEach((f, i) => {
      const s = map[f];
      u.uI.value[i + 1] = s ? s[1] : 0;
      u.uA.value[i + 1] = s ? (s[2] ?? s[1]) : 0;
      if (s) u.uTint.value[i + 1].set(s[0]);
    });
    this.active = map;
  }

  /** Aspetto della vista: tono della pelle, opacità di base, smalto ({ mode, color }, colori per dito). */
  setLook({ skin, opacity, nail, fingerColors, rimBoost = 0, activeOpacity = 0.78, build = 0, hair = null, fingerTint = 0 }) {
    this._opacity = opacity;
    if (this.charm) this.charm.setOpacity(opacity);
    // stile «Dita colorate»: ogni dito tinto appena del suo colore, più verso la punta
    const uu = this.material.userData.u;
    uu.uTintAll.value = fingerTint;
    if (fingerColors) FINGER_ORDER.forEach((f, i) => uu.uFC.value[i + 1].set(fingerColors[f] || '#ffffff'));
    const off = buildOffset(build);
    this.material.userData.u.uBuild.value = off;
    const amount = hair ? hair.amount : 0;
    const hu = this.hairU;
    if (hu) {
      hu.uHair.value = amount;
      hu.uHairColor.value.copy(hairColorFor(hair ? hair.color : 'auto', skin.color));
      // i peli si attenuano con l'opacità della mano: con la Sagoma restano leggeri
      hu.uHairAlpha.value = Math.min(1, Math.pow(opacity, 1.5) * 1.15);
      for (const hm of this.hairMeshes) hm.visible = amount > 0;
      this._hairRange();
    }
    for (const n of Object.values(this.nails || {})) {
      // l'unghia segue la pelle che si allarga (poco: le punte cambiano appena)
      n.position.copy(n.userData.dorsal).multiplyScalar(off * 0.15);
    }
    const m = this.material;
    m.color.set(skin.color);
    m.sheenColor.set(skin.sheen);
    m.sheen = skin.sheenAmount;
    m.roughness = skin.roughness;
    m.userData.u.uBase.value = opacity;
    m.userData.u.uActiveOp.value = activeOpacity;
    m.userData.u.uRim.value = (skin.rim || 0) + rimBoost;
    m.userData.u.uRimColor.value.set(rimBoost ? '#fff1e4' : skin.sheen);
    m.transparent = true;
    if (this.forearm) {
      const fm = this.forearm.material;
      fm.color.copy(m.color); fm.sheenColor.copy(m.sheenColor); fm.sheen = m.sheen; fm.roughness = m.roughness;
      fm.userData.u.uBase.value = opacity;
      fm.userData.u.uRim.value = (skin.rim || 0) + rimBoost;
      fm.userData.u.uRimColor.value.set(rimBoost ? '#fff1e4' : skin.sheen);
    }
    for (const [f, n] of Object.entries(this.nails)) {
      n.visible = nail.mode !== 'nessuno';
      if (!n.visible) continue;
      n.material.color.set(nail.mode === 'dita' ? fingerColors[f] : nail.color);
      const st = this.active && this.active[f];
      const act = st ? (st[2] ?? st[1]) : 0;
      n.material.opacity = opacity + (Math.max(opacity, activeOpacity) - opacity) * act;
    }
  }

  /** Riferimento della mano a riposo (spazio modello): avanti (polso -> nocca del medio), dorso, lato pollice. */
  restFrame() {
    const p = (n) => new THREE.Vector3().setFromMatrixPosition(this.rest[n]);
    const w = this.wristRest;
    const fwd = p('middle-finger-phalanx-proximal').sub(w).normalize();
    const across = p('index-finger-phalanx-proximal').sub(p('pinky-finger-phalanx-proximal'));
    let up = new THREE.Vector3().crossVectors(fwd, across).normalize();
    const back = Y.clone().applyQuaternion(new THREE.Quaternion().setFromRotationMatrix(this.rest.wrist));
    if (up.dot(back) < 0) up.negate();
    const side = new THREE.Vector3().crossVectors(up, fwd).normalize();
    up.crossVectors(fwd, side).normalize();
    return new THREE.Matrix4().makeBasis(side, up, fwd);
  }

  /**
   * Posiziona la mano: polso in `wrist` (mondo), dita verso `fwd`, dorso verso `up` (vettori del mondo).
   */
  place(wrist, fwd, up) {
    const f = fwd.clone().normalize();
    const s = new THREE.Vector3().crossVectors(up, f).normalize();
    const u = new THREE.Vector3().crossVectors(f, s).normalize();
    const world = new THREE.Matrix4().makeBasis(s, u, f);
    const R = world.multiply(this.restFrame().transpose());
    this.root.quaternion.setFromRotationMatrix(R);
    this.root.position.copy(wrist);
    this.root.scale.setScalar(HAND_SCALE);
    this.home = wrist.clone();
    this.root.updateMatrixWorld(true);
  }

  /** Converte un punto del mondo in spazio armatura (dove vivono le ossa). */
  toArmature(v, out = new THREE.Vector3()) {
    this.root.updateMatrixWorld(true);
    return this.armature.worldToLocal(out.copy(v));
  }
  toWorld(v, out = new THREE.Vector3()) {
    return this.armature.localToWorld(out.copy(v));
  }

  /** Porta la punta del dito `name` sul punto del mondo `target`. */
  reach(name, target, maxStep = Infinity) {
    const f = this.fingers[name];
    f.solve(this.toArmature(target, _v), 8, maxStep);
  }

  /** Posizione della punta del dito nel mondo (dopo apply). */
  tipWorld(name, out = new THREE.Vector3()) {
    const f = this.fingers[name];
    f.fk();
    return this.toWorld(f.tip, out);
  }

  apply() { for (const f of Object.values(this.fingers)) f.apply(); }
}

const FINGER_ORDER = ['thumb', 'index', 'middle', 'ring', 'pinky'];

/**
 * Pelle: MeshPhysical opaca con un filo di sheen (luce radente morbida, utile sui toni scuri) e uno shader che
 * colora la punta del dito attivo e alza la sua opacità sopra quella di base della vista.
 */
function skinMaterial() {
  const mat = new THREE.MeshPhysicalMaterial({
    color: '#d9b59b', roughness: 0.62, metalness: 0, transparent: true,
    sheen: 0.35, sheenColor: new THREE.Color('#ffcbb0'), sheenRoughness: 0.5,
  });
  const u = {
    uBase: { value: 1 },
    uI: { value: [0, 0, 0, 0, 0, 0] },
    uA: { value: [0, 0, 0, 0, 0, 0] },
    uActiveOp: { value: 0.78 },
    uTint: { value: Array.from({ length: 6 }, () => new THREE.Color('#ffffff')) },
    uRim: { value: 0.06 },
    uRimColor: { value: new THREE.Color('#ffd9c4') },
    uBuild: { value: 0 },
    uTintAll: { value: 0 },
    uFC: { value: Array.from({ length: 6 }, () => new THREE.Color('#ffffff')) },
  };
  mat.userData.u = u;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    injectBuild(sh, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
attribute float aFinger; attribute float aTipW; attribute float aOwnW;
uniform float uI[6]; uniform float uA[6]; uniform vec3 uTint[6]; uniform float uTintAll; uniform vec3 uFC[6];
varying float vTintK; varying float vAlphaK; varying vec3 vTint; varying float vBaseK; varying vec3 vFC;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
int fIdx = int(aFinger + 0.5);
float fAct = uI[fIdx];
vTint = uTint[fIdx];
vTintK = clamp(aTipW * fAct * 0.85, 0.0, 1.0);
vAlphaK = clamp(aOwnW * uA[fIdx], 0.0, 1.0);
// «Dita colorate»: tinta tenue del dito, dalla nocca (quasi niente) alla punta; il dito che suona più pieno
vFC = uFC[fIdx];
vBaseK = clamp(uTintAll * aOwnW * (0.3 + 0.7 * aTipW) * (1.0 + 1.1 * uA[fIdx]), 0.0, 0.85);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float uBase; uniform float uActiveOp; uniform float uRim; uniform vec3 uRimColor;
varying float vTintK; varying float vAlphaK; varying vec3 vTint; varying float vBaseK; varying vec3 vFC;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
diffuseColor.rgb = mix(diffuseColor.rgb, vFC, vBaseK);
diffuseColor.rgb = mix(diffuseColor.rgb, vTint, vTintK);
diffuseColor.a *= mix(uBase, max(uBase, uActiveOp), vAlphaK);`)
      .replace('#include <opaque_fragment>', `float rimF = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 2.5);
outgoingLight += uRimColor * rimF * uRim;
#include <opaque_fragment>`);
  };
  return mat;
}

/** Materiale dell'avambraccio: come la pelle, con opacità che sfuma lungo il braccio (attributo aFade). */
function forearmMaterial(skin) {
  const mat = new THREE.MeshPhysicalMaterial({
    color: skin.color, roughness: skin.roughness, sheen: skin.sheen, sheenColor: skin.sheenColor,
    sheenRoughness: 0.5, transparent: true, depthWrite: false,
  });
  const u = { uBase: { value: 1 }, uRim: { value: 0 }, uRimColor: { value: new THREE.Color('#ffd9c4') }, uBuild: skin.userData.u.uBuild };
  mat.userData.u = u;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aFade; varying float vFade; uniform float uBuild;')
      // corporatura: l'avambraccio si allarga come il polso all'attacco e il doppio verso il gomito
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFade = aFade;\ntransformed += normal * uBuild * (1.0 + (1.0 - aFade));');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uBase; uniform float uActiveOp; uniform float uRim; uniform vec3 uRimColor; varying float vFade;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= vFade * uBase;')
      .replace('#include <opaque_fragment>', 'float rimF = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 2.5);\noutgoingLight += uRimColor * rimF * uRim;\n#include <opaque_fragment>');
  };
  return mat;
}

/**
 * Libera geometrie, materiali e texture di una coppia di mani mai aggiunte alla scena (scena smontata mentre i
 * modelli arrivavano): senza questo restano in memoria finché la pagina vive.
 */
export function disposeHands(hands) {
  if (!hands) return;
  const geos = new Set(), mats = new Set(), texs = new Set();
  for (const h of [hands.left, hands.right]) {
    if (!h || !h.root) continue;
    if (h.charm) { h.charm.dispose(); h.charm = null; }
    h.root.traverse((o) => {
      if (o.geometry) geos.add(o.geometry);
      const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (const m of ms) { mats.add(m); for (const v of Object.values(m)) if (v && v.isTexture) texs.add(v); }
    });
    if (h._g1) geos.add(h._g1);
    h.root.removeFromParent();
    h.root.clear();
  }
  for (const g of geos) g.dispose();
  for (const m of mats) m.dispose();
  for (const t of texs) t.dispose();
}

export async function loadHands(base = 'assets/mani/') {
  const loader = new GLTFLoader();
  const [l, r] = await Promise.all([loader.loadAsync(base + 'left.glb'), loader.loadAsync(base + 'right.glb')]);
  return { left: new Hand('l', l, skinMaterial()), right: new Hand('r', r, skinMaterial()) };
}
