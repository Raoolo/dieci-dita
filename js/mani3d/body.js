/* Corpo delle mani: corporatura (da affusolata a robusta) e peli (shell texturing).
 *
 * Corporatura: nello shader la pelle si sposta lungo la normale, prima dello skinning, con un peso per zona
 * (aBuildW: dorso e polso pieni, falangi via via meno, punte quasi niente). Le ossa non cambiano, quindi le punte
 * restano sul centro dei tasti e l'IK non se ne accorge.
 *
 * Peli: ciuffi sottili veri (geometria), non gusci: ogni pelo è una coppia di lame triangolari incrociate, piantata
 * sulla pelle (mesh con una passata di Loop) e coricata verso le dita, lungo l'asse dell'avambraccio sul braccio.
 * Densità per zona (aHairW): avambraccio e polso fitti, dorso più rado, un accenno sulle falangi prossimali, mai su
 * palmo, dita e polpastrelli. Punte assottigliate e più trasparenti, colore dalla pelle o scelto, trasparenza che
 * segue l'opacità della mano. I peli della mano sono SkinnedMesh sulla stessa armatura. uCount (nome storico dei
 * «gusci») riduce la densità al volo se i fotogrammi calano.
 */
import * as THREE from 'three';

export const HAIR_SHELLS = 12;          // livelli di densità (setHairShells: 4..12 = un terzo .. tutti i peli)

/** Peso di corporatura per osso: quanto la pelle di quella zona si allarga. */
function buildWeightOf(name) {
  if (name === 'wrist') return 1;
  if (name === 'thumb-metacarpal') return 0.8;
  if (name.endsWith('-metacarpal')) return 1;
  if (name === 'thumb-phalanx-proximal') return 0.35;
  if (name.endsWith('-proximal')) return 0.4;
  if (name.endsWith('-intermediate')) return 0.25;
  return 0.15;                                       // falange distale e punta: «poco le dita»
}
/** Peso dei peli per osso: polso pieno, dorso più rado, appena un accenno sulle falangi prossimali, niente oltre. */
function hairWeightOf(name) {
  if (name === 'wrist') return 1;
  if (name === 'thumb-metacarpal') return 0.25;
  if (name.endsWith('-metacarpal')) return 0.5;
  if (name.endsWith('-proximal') && !name.startsWith('thumb')) return 0.14;
  return 0;
}

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * Pesi per vertice: aBuildW (corporatura) e aHairW (peli, solo sul dorso: la normale deve guardare dal lato del
 * dorso della mano, `back` in spazio armatura; sul polso anche i fianchi).
 */
export function bodyWeights(geo, boneNames, back) {
  const si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight, nrm = geo.attributes.normal;
  const n = si.count;
  const build = new Float32Array(n), hair = new Float32Array(n);
  const v = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    let b = 0, h = 0, wrist = 0;
    for (let k = 0; k < 4; k++) {
      const name = boneNames[si.getComponent(i, k)], w = sw.getComponent(i, k);
      if (!w) continue;
      b += w * buildWeightOf(name);
      h += w * hairWeightOf(name);
      if (name === 'wrist') wrist += w;
    }
    v.fromBufferAttribute(nrm, i);
    const facing = v.dot(back);
    const lo = -0.35 * wrist + 0.15 * (1 - wrist);
    build[i] = b;
    hair[i] = h * smooth(lo, lo + 0.4, facing);
  }
  geo.setAttribute('aBuildW', new THREE.BufferAttribute(build, 1));
  geo.setAttribute('aHairW', new THREE.BufferAttribute(hair, 1));
  return { build, hair };
}

/** Spostamento della pelle (metri) per un valore del cursore -1 (affusolata) .. 1 (robusta). */
export function buildOffset(build) {
  return build >= 0 ? build * 0.0036 : build * 0.0017;
}

/** Aggiunge la corporatura a un materiale (pelle, passata di profondità): uniform condivisa uBuild. */
export function injectBuild(shader, uniforms) {
  shader.uniforms.uBuild = uniforms.uBuild;
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nattribute float aBuildW; uniform float uBuild;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed += normal * aBuildW * uBuild;');
}

/** Generatore pseudo-casuale con seme: i peli sono sempre gli stessi a ogni caricamento. */
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/**
 * Peli come ciuffi sottili: ogni pelo sono due lame triangolari incrociate (base larga un decimo di millimetro, punta
 * a zero), piantate sulla pelle e coricate lungo `comb` (direzione del pelo, spazio della geometria), un po' sollevate.
 * Posizione e densità vengono dal peso per vertice `weights` (zona: polso e avambraccio pieni, dorso più rado,
 * falangi prossimali appena, dita niente); `count` = peli al massimo, campionati sui triangoli in proporzione ad
 * area × peso. Ogni pelo ha un numero aR (0..1): si vedono quelli con aR sotto la quantità scelta.
 * skinned = copia skinIndex/skinWeight del vertice più vicino (la mano); altrimenti porta aFade (avambraccio).
 * len(w, r) = lunghezza in metri dal peso della zona e da un numero a caso.
 */
export function strandGeometry(geo, weights, { count, comb, seed = 1, skinned = false, len, width = 0.00011, lift = 0.32 }) {
  const pos = geo.attributes.position, nrm = geo.attributes.normal, idx = geo.index.array;
  const fade = geo.attributes.aFade || null;
  const bw = geo.attributes.aBuildW || null;
  const tris = [], cum = [];
  let total = 0;
  const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3();
  for (let f = 0; f < idx.length; f += 3) {
    const i = idx[f], j = idx[f + 1], k = idx[f + 2];
    let w = (weights[i] + weights[j] + weights[k]) / 3;
    if (fade) w *= (fade.getX(i) + fade.getX(j) + fade.getX(k)) / 3;
    if (w <= 0.02) continue;
    A.fromBufferAttribute(pos, i); B.fromBufferAttribute(pos, j); C.fromBufferAttribute(pos, k);
    const area = B.clone().sub(A).cross(C.clone().sub(A)).length() / 2;
    total += area * w;
    tris.push(f); cum.push(total);
  }
  const rand = rng(seed);
  const V = count * 6;                       // due lame da tre vertici
  const P = new Float32Array(V * 3), N = new Float32Array(V * 3), BASE = new Float32Array(V * 3);
  const T = new Float32Array(V), R = new Float32Array(V), BW = new Float32Array(V);
  const SI = skinned ? new Float32Array(V * 4) : null, SW = skinned ? new Float32Array(V * 4) : null;
  const p = new THREE.Vector3(), n = new THREE.Vector3(), d = new THREE.Vector3(), s1 = new THREE.Vector3(), s2 = new THREE.Vector3();
  const tmp = new THREE.Vector3();
  const combN = comb.clone().normalize();
  for (let h = 0; h < count; h++) {
    // triangolo a caso, pesato
    const x = rand() * total;
    let lo = 0, hi = cum.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < x) lo = m + 1; else hi = m; }
    const f = tris[lo];
    const vi = [idx[f], idx[f + 1], idx[f + 2]];
    let u = rand(), v = rand();
    if (u + v > 1) { u = 1 - u; v = 1 - v; }
    const bc = [1 - u - v, u, v];
    p.set(0, 0, 0); n.set(0, 0, 0);
    let wz = 0, fz = 0, bz = 0;
    vi.forEach((q, k) => {
      p.addScaledVector(tmp.fromBufferAttribute(pos, q), bc[k]);
      n.addScaledVector(tmp.fromBufferAttribute(nrm, q), bc[k]);
      wz += weights[q] * bc[k];
      if (fade) fz += fade.getX(q) * bc[k];
      if (bw) bz += bw.getX(q) * bc[k];
    });
    n.normalize();
    // direzione: il pettine proiettato sulla pelle, un po' di disordine, poi sollevato dalla pelle
    d.copy(combN).addScaledVector(n, -combN.dot(n));
    if (d.lengthSq() < 1e-6) d.set(1, 0, 0).addScaledVector(n, -n.x);
    d.normalize().applyAxisAngle(n, (rand() - 0.5) * 0.7);
    const a = lift * (0.6 + 0.8 * rand());
    d.multiplyScalar(Math.cos(a)).addScaledVector(n, Math.sin(a)).normalize();
    const L = len(wz, rand());
    s1.crossVectors(d, n).normalize();       // lama coricata sulla pelle
    s2.crossVectors(d, s1).normalize();      // lama di taglio (si vede di profilo)
    // soglia del degrado crescente con l'indice (stratificata, stessa distribuzione di prima): i peli tenuti sono
    // sempre i primi, così drawRange può tagliare anche il lavoro sui vertici, non solo i triangoli
    const r = (h + rand()) / count;
    const main = vi[bc.indexOf(Math.max(...bc))];
    for (let blade = 0; blade < 2; blade++) {
      const side = blade ? s2 : s1;
      const pts = [p.clone().addScaledVector(side, -width / 2), p.clone().addScaledVector(side, width / 2), p.clone().addScaledVector(d, L)];
      pts.forEach((q, k) => {
        const o = h * 6 + blade * 3 + k;
        P.set([q.x, q.y, q.z], o * 3);
        N.set([n.x, n.y, n.z], o * 3);
        BASE.set([p.x, p.y, p.z], o * 3);
        T[o] = k === 2 ? 1 : 0;
        R[o] = r;
        BW[o] = fade ? fz : bz;
        if (skinned) {
          for (let c = 0; c < 4; c++) { SI[o * 4 + c] = geo.attributes.skinIndex.getComponent(main, c); SW[o * 4 + c] = geo.attributes.skinWeight.getComponent(main, c); }
        }
      });
    }
  }
  const out = new THREE.BufferGeometry();
  out.userData.strands = count;
  out.setAttribute('position', new THREE.BufferAttribute(P, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  out.setAttribute('aBase', new THREE.BufferAttribute(BASE, 3));
  out.setAttribute('aT', new THREE.BufferAttribute(T, 1));
  out.setAttribute('aR', new THREE.BufferAttribute(R, 1));
  out.setAttribute(fade ? 'aFade' : 'aBuildW', new THREE.BufferAttribute(BW, 1));
  if (skinned) {
    out.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint16Array(SI), 4));
    out.setAttribute('skinWeight', new THREE.BufferAttribute(SW, 4));
  }
  return out;
}

/**
 * Materiale dei peli. arm = avambraccio (sfuma con aFade, corporatura più marcata verso il gomito).
 * uniforms: uHair (0..1: quanti peli e quanto lunghi), uCount (densità per il degrado: su HAIR_SHELLS), uHairColor,
 * uHairAlpha (segue l'opacità della mano), uBuild. Ogni pelo è più chiaro e trasparente verso la punta.
 */
/**
 * Peli da disegnare: gli aR crescono con l'indice, quindi bastano i primi ceil(strands * uHair * uCount / HAIR_SHELLS)
 * ciuffi completi (6 vertici l'uno). Restituisce il numero di vertici per setDrawRange.
 */
export function hairDrawCount(strands, amount, shells) {
  const k = Math.max(0, Math.min(1, (amount * shells) / HAIR_SHELLS));
  return Math.min(strands, Math.ceil(strands * k)) * 6;
}

export function hairMaterial(uniforms, { arm = false } = {}) {
  const mat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.85, metalness: 0, transparent: true, depthWrite: false, side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec3 aBase; attribute float aT; attribute float aR; attribute float ${arm ? 'aFade' : 'aBuildW'};
uniform float uHair; uniform float uCount; uniform float uBuild;
varying float vT; varying float vFadeH;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vT = aT;
vFadeH = ${arm ? 'smoothstep(0.0, 0.45, aFade)' : '1.0'};
float keepH = step(aR, uHair * uCount / ${HAIR_SHELLS.toFixed(1)});
transformed = aBase + (position - aBase) * (0.55 + 0.45 * uHair);
${arm ? 'transformed += normal * uBuild * (1.0 + (1.0 - aFade));' : 'transformed += normal * aBuildW * uBuild;'}
if (keepH < 0.5) transformed = aBase;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform vec3 uHairColor; uniform float uHairAlpha;
varying float vT; varying float vFadeH;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
diffuseColor.rgb = uHairColor * (0.5 + 0.25 * vT);
diffuseColor.a = uHairAlpha * 0.8 * (1.0 - 0.7 * vT) * vFadeH;`);
  };
  return mat;
}

/** Colori dei peli: «come la pelle» si ricava dal tono (più scuro e caldo). */
export const HAIR_COLORS = {
  auto: { label: 'Come la pelle' },
  castani: { label: 'Castani', color: '#4a3326' },
  neri: { label: 'Neri', color: '#161312' },
  biondi: { label: 'Biondi', color: '#b48f5a' },
  rossi: { label: 'Rossi', color: '#8a3b1f' },
  grigi: { label: 'Grigi', color: '#a39f99' },
};

export function hairColorFor(id, skinHex) {
  if (HAIR_COLORS[id] && HAIR_COLORS[id].color) return new THREE.Color(HAIR_COLORS[id].color);
  const c = new THREE.Color(skinHex);
  const hsl = {};
  c.getHSL(hsl);
  // castano della stessa famiglia del tono: tinta verso il marrone, poco saturo, molto più scuro della pelle
  return new THREE.Color().setHSL(0.07 + (hsl.h - 0.07) * 0.3, Math.min(0.45, hsl.s * 0.6 + 0.1), Math.max(0.06, hsl.l * 0.3));
}
