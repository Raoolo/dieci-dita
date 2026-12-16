/* Suddivisione di Loop per una mesh con pelle (skinIndex/skinWeight): ogni triangolo diventa quattro e i vertici
 * si spostano verso la media dei vicini, così il profilo della mano perde gli spigoli del modello a bassa risoluzione.
 * I pesi delle ossa dei vertici nuovi sono la media dei due estremi dello spigolo (si tengono le 4 ossa più pesanti).
 * Le UV si scartano (la pelle non ha texture); le normali si ricalcolano sulla mesh saldata, senza cuciture.
 */
import * as THREE from 'three';

function weld(geo) {
  const pos = geo.attributes.position, si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight;
  const map = new Map(), remap = new Int32Array(pos.count);
  const P = [], J = [], W = [];
  for (let i = 0; i < pos.count; i++) {
    const k = `${Math.round(pos.getX(i) * 1e5)},${Math.round(pos.getY(i) * 1e5)},${Math.round(pos.getZ(i) * 1e5)}`;
    let id = map.get(k);
    if (id === undefined) {
      id = P.length / 3;
      map.set(k, id);
      P.push(pos.getX(i), pos.getY(i), pos.getZ(i));
      for (let c = 0; c < 4; c++) { J.push(si.getComponent(i, c)); W.push(sw.getComponent(i, c)); }
    }
    remap[i] = id;
  }
  const idx = geo.index ? Array.from(geo.index.array, (i) => remap[i]) : Array.from(remap);
  return { P, J, W, idx };
}

function mixSkin(J, W, a, b) {
  const acc = new Map();
  for (const v of [a, b]) for (let c = 0; c < 4; c++) {
    const j = J[v * 4 + c], w = W[v * 4 + c];
    if (w > 0) acc.set(j, (acc.get(j) || 0) + w / 2);
  }
  const top = [...acc.entries()].sort((x, y) => y[1] - x[1]).slice(0, 4);
  const sum = top.reduce((s, e) => s + e[1], 0) || 1;
  const j = [0, 0, 0, 0], w = [0, 0, 0, 0];
  top.forEach((e, i) => { j[i] = e[0]; w[i] = e[1] / sum; });
  return { j, w };
}

export function loopSubdivide(geo) {
  const { P, J, W, idx } = weld(geo);
  const nV = P.length / 3;
  const edges = new Map();
  const ek = (a, b) => (a < b ? a * 1e6 + b : b * 1e6 + a);
  const nbr = Array.from({ length: nV }, () => new Set());
  for (let f = 0; f < idx.length; f += 3) {
    for (let e = 0; e < 3; e++) {
      const a = idx[f + e], b = idx[f + (e + 1) % 3], c = idx[f + (e + 2) % 3];
      const k = ek(a, b);
      let ed = edges.get(k);
      if (!ed) { ed = { a, b, opp: [] }; edges.set(k, ed); }
      ed.opp.push(c);
      nbr[a].add(b); nbr[b].add(a);
    }
  }
  const NP = P.slice(), NJ = J.slice(), NW = W.slice();
  // vertici originali spostati (regola di Loop; sul bordo, il taglio del polso, solo i vicini di bordo)
  const boundaryNbr = Array.from({ length: nV }, () => []);
  for (const ed of edges.values()) if (ed.opp.length === 1) { boundaryNbr[ed.a].push(ed.b); boundaryNbr[ed.b].push(ed.a); }
  for (let v = 0; v < nV; v++) {
    const bn = boundaryNbr[v];
    if (bn.length >= 2) {
      for (let c = 0; c < 3; c++) NP[v * 3 + c] = 0.75 * P[v * 3 + c] + 0.125 * (P[bn[0] * 3 + c] + P[bn[1] * 3 + c]);
      continue;
    }
    const n = nbr[v].size;
    if (n < 3) continue;
    const beta = n === 3 ? 3 / 16 : 3 / (8 * n);
    for (let c = 0; c < 3; c++) {
      let s = 0;
      for (const u of nbr[v]) s += P[u * 3 + c];
      NP[v * 3 + c] = (1 - n * beta) * P[v * 3 + c] + beta * s;
    }
  }
  // un vertice nuovo per spigolo
  for (const ed of edges.values()) {
    const id = NP.length / 3;
    ed.id = id;
    for (let c = 0; c < 3; c++) {
      const a = P[ed.a * 3 + c], b = P[ed.b * 3 + c];
      NP.push(ed.opp.length === 2 ? 0.375 * (a + b) + 0.125 * (P[ed.opp[0] * 3 + c] + P[ed.opp[1] * 3 + c]) : (a + b) / 2);
    }
    const { j, w } = mixSkin(J, W, ed.a, ed.b);
    NJ.push(...j); NW.push(...w);
  }
  const out = [];
  for (let f = 0; f < idx.length; f += 3) {
    const a = idx[f], b = idx[f + 1], c = idx[f + 2];
    const ab = edges.get(ek(a, b)).id, bc = edges.get(ek(b, c)).id, ca = edges.get(ek(c, a)).id;
    out.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(NP, 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(NJ, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(NW, 4));
  g.setIndex(out);
  g.computeVertexNormals();
  return g;
}
