/* Corpo delle mani: corporatura (da affusolata a robusta) e peli (shell texturing).
 *
 * Corporatura: nello shader la pelle si sposta lungo la normale, prima dello skinning, con un peso per zona
 * (aBuildW: dorso e polso pieni, falangi via via meno, punte quasi niente). Le ossa non cambiano, quindi le punte
 * restano sul centro dei tasti e l'IK non se ne accorge.
 *
 * Peli: N gusci della mano (mesh con una sola passata di Loop, solo i triangoli del dorso e del polso) spostati
 * lungo la normale; nel frammento una griglia 3D di «radici» ancorata alla posizione a riposo decide dove c'è un
 * pelo e quanto è sottile a quell'altezza. Seguono lo skinning perché sono SkinnedMesh sulla stessa armatura.
 * Mai sul palmo né sui polpastrelli (aHairW = 0 lì). Il numero di gusci attivi (uCount) si può ridurre al volo.
 */
import * as THREE from 'three';

export const HAIR_SHELLS = 12;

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
/** Peso dei peli per osso: polso e dorso, appena le falangi prossimali, niente oltre. */
function hairWeightOf(name) {
  if (name === 'wrist') return 1;
  if (name === 'thumb-metacarpal') return 0.5;
  if (name.endsWith('-metacarpal')) return 1;
  if (name.endsWith('-proximal') && !name.startsWith('thumb')) return 0.45;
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

/**
 * Geometria dei gusci: i triangoli con peli, ripetuti HAIR_SHELLS volte con l'indice del guscio (aShell 1..N).
 * Con skinIndex/skinWeight (mano) oppure senza (avambraccio, che ha aFade).
 */
export function shellGeometry(geo, keepTri) {
  const idx = geo.index.array;
  const tris = [];
  for (let f = 0; f < idx.length; f += 3) if (keepTri(idx[f], idx[f + 1], idx[f + 2])) tris.push(idx[f], idx[f + 1], idx[f + 2]);
  const used = [...new Set(tris)];
  const remap = new Map(used.map((v, i) => [v, i]));
  const nV = used.length;
  const out = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(geo.attributes)) {
    if (name === 'uv' || name === 'color') continue;
    const size = attr.itemSize;
    const Arr = attr.array.constructor;
    const data = new Arr(nV * size * HAIR_SHELLS);
    for (let s = 0; s < HAIR_SHELLS; s++) {
      used.forEach((v, i) => { for (let c = 0; c < size; c++) data[(s * nV + i) * size + c] = attr.array[v * size + c]; });
    }
    out.setAttribute(name, new THREE.BufferAttribute(data, size, attr.normalized));
  }
  const shell = new Float32Array(nV * HAIR_SHELLS);
  for (let s = 0; s < HAIR_SHELLS; s++) shell.fill(s + 1, s * nV, (s + 1) * nV);
  out.setAttribute('aShell', new THREE.BufferAttribute(shell, 1));
  const index = new Uint32Array(tris.length * HAIR_SHELLS);
  for (let s = 0; s < HAIR_SHELLS; s++) tris.forEach((v, i) => { index[s * tris.length + i] = s * nV + remap.get(v); });
  out.setIndex(new THREE.BufferAttribute(index, 1));
  return out;
}

/**
 * Materiale dei peli. arm = avambraccio (opacità che sfuma con aFade, corporatura più marcata verso il gomito).
 * uniforms: uHair (0..1 quantità), uHairLen (m), uCount (gusci attivi), uComb (direzione di pettinatura, spazio
 * modello), uHairColor, uHairAlpha (segue l'opacità della mano), uBuild.
 */
export function hairMaterial(uniforms, { arm = false } = {}) {
  const mat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.75, metalness: 0, transparent: true, depthWrite: false });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
attribute float aShell; attribute float aHairW; ${arm ? 'attribute float aFade;' : 'attribute float aBuildW;'}
uniform float uHair; uniform float uHairLen; uniform float uCount; uniform vec3 uComb; uniform float uBuild;
varying vec3 vRest; varying float vH; varying float vHairW;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vRest = position;
vH = aShell / uCount;
vHairW = aHairW${arm ? ' * aFade' : ''};
${arm ? 'transformed += normal * uBuild * (1.0 + (1.0 - aFade));' : 'transformed += normal * aBuildW * uBuild;'}
float hLen = uHairLen * (0.55 + 0.45 * aHairW);
transformed += (normal + uComb * 0.8 * vH) * vH * hLen;
if (aShell > uCount + 0.5 || uHair <= 0.0 || aHairW <= 0.001) transformed = vec3(0.0);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float uHair; uniform vec3 uHairColor; uniform float uHairAlpha;
varying vec3 vRest; varying float vH; varying float vHairW;
float hh(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
vec3 hh3(vec3 p) { return vec3(hh(p), hh(p + 19.19), hh(p + 47.47)); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
// radici dei peli: al massimo una cella su tre (0,9 mm) ha un pelo, secondo la quantità e la zona
vec3 q = vRest / 0.0009;
vec3 cell = floor(q);
vec3 ctr = cell + 0.25 + 0.5 * hh3(cell);
float present = step(1.0 - clamp(uHair * vHairW * 0.38, 0.0, 1.0), hh(cell + 7.0));
float r = 0.3 * (1.0 - vH * 0.8);
if (present < 0.5 || length(q - ctr) > r) discard;
diffuseColor.rgb = uHairColor * (0.55 + 0.6 * vH);
diffuseColor.a = uHairAlpha * 0.9 * (1.0 - 0.4 * vH)${arm ? ' * smoothstep(0.0, 0.35, vHairW)' : ''};`);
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
  return new THREE.Color().setHSL(hsl.h, Math.min(1, hsl.s * 0.9 + 0.1), Math.max(0.05, hsl.l * 0.4));
}
