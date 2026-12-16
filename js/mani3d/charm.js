/* Portafortuna: un anellino d'oro sul mignolo destro con un cornetto rosso di corallo lucido, stilizzato e piccolo
 * (decisione Raul 2026-12-16: anello sul dito, perché nelle inquadrature di Suona il polso resta fuori campo).
 * Compare con i brani di musica popolare italiana (palco «popolare»). Il gruppo si aggancia all'osso della falange
 * prossimale del mignolo, quindi segue il dito in ogni movimento; trasparenza dallo stile delle mani.
 */
import * as THREE from 'three';

export const CHARMS = ['cornetto'];

/** Corno: anelli lungo un arco, raggio che si assottiglia fino alla punta, un filo di torsione. */
function hornGeometry({ length = 0.015, r0 = 0.0026, bend = 0.9, rings = 22, seg = 14 } = {}) {
  const pos = [], index = [];
  const R = length / bend;                                   // raggio dell'arco
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    const a = t * bend;
    const cx = R * (1 - Math.cos(a)), cy = -R * Math.sin(a);  // l'arco scende (y) e piega verso x
    const tx = Math.sin(a), ty = -Math.cos(a);                // tangente
    const nx = -ty, ny = tx;                                  // normale nel piano dell'arco
    const r = Math.max(0.00005, r0 * Math.pow(1 - t, 0.85));
    for (let k = 0; k < seg; k++) {
      const th = (k / seg) * Math.PI * 2 + t * 1.2;          // torsione leggera
      const c = Math.cos(th) * r, s = Math.sin(th) * r;
      pos.push(cx + nx * c, cy + ny * c, s);
    }
  }
  for (let i = 0; i < rings; i++) {
    for (let k = 0; k < seg; k++) {
      const a = i * seg + k, b = i * seg + (k + 1) % seg, c = (i + 1) * seg + k, d = (i + 1) * seg + (k + 1) % seg;
      index.push(a, c, b, b, c, d);
    }
  }
  // tappo in alto
  const top = pos.length / 3;
  pos.push(0, 0, 0);
  for (let k = 0; k < seg; k++) index.push(top, (k + 1) % seg, k);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/**
 * Crea il portafortuna. ring = { c0, A, B, ra, rb, back, dorsal, ulnar }: centro e assi dell'anello, raggi, back =
 * asse dell'anello (il cornetto punta dalla parte opposta), dorso della mano, lato del mignolo. Restituisce
 * { group, setOpacity(o), dispose() }. size: { tube, horn: { length, r0 }, shift } in metri.
 */
export function createCornetto(ring, side = 'r', { tube = 0.0007, horn: hornSize = { length: 0.013, r0: 0.0022 }, shift = 0, grow = 1.03 } = {}) {
  const group = new THREE.Group();
  const coral = new THREE.MeshPhysicalMaterial({ color: '#c8161d', roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.08,
    sheen: 0.3, sheenColor: new THREE.Color('#ff8a7a'), transparent: true });
  const gold = new THREE.MeshStandardMaterial({ color: '#d9a441', roughness: 0.3, metalness: 0.9, transparent: true });
  const mats = [coral, gold];
  // anellino intorno al dito, appena più largo della pelle
  const center = ring.c0.clone().addScaledVector(ring.back, shift);
  const basis = new THREE.Matrix4().makeBasis(ring.A.clone().normalize(), ring.B.clone().normalize(), ring.back.clone().normalize());
  const band = new THREE.Mesh(new THREE.TorusGeometry(1, tube, 8, 48), gold);
  band.applyMatrix4(new THREE.Matrix4().makeScale(ring.ra * grow, ring.rb * grow, 1));
  band.applyMatrix4(basis);
  band.position.copy(center);
  group.add(band);
  // punto dell'anello da cui pende: sul dorso, verso l'esterno della mano
  let best = 0, bestDot = -Infinity;
  const outward = ring.dorsal.clone().normalize().addScaledVector(ring.ulnar, 0.3).normalize();
  for (let k = 0; k < 64; k++) {
    const t = (k / 64) * Math.PI * 2;
    const dir = ring.A.clone().multiplyScalar(Math.cos(t) * ring.ra).addScaledVector(ring.B, Math.sin(t) * ring.rb).normalize();
    const d = dir.dot(outward);
    if (d > bestDot) { bestDot = d; best = t; }
  }
  const radial = ring.A.clone().multiplyScalar(Math.cos(best) * ring.ra * 1.16).addScaledVector(ring.B, Math.sin(best) * ring.rb * grow);
  const hang = center.clone().add(radial);
  const out = radial.clone().normalize();
  // anellino d'oro e cornetto: coricato sul dito, la punta verso la nocca e piegata verso l'esterno
  const loop = new THREE.Mesh(new THREE.TorusGeometry(0.0011, 0.00035, 6, 18), gold);
  loop.position.copy(hang).addScaledVector(out, 0.001);
  loop.lookAt(loop.position.clone().add(ring.back));
  group.add(loop);
  const horn = new THREE.Mesh(hornGeometry(hornSize), coral);
  // spazio del corno: y = verso la punta (giù lungo l'arco), x = verso cui piega, z = spessore
  const yAxis = ring.back.clone().negate().normalize();      // la punta va dalla parte opposta all'asse
  const xAxis = out.clone().addScaledVector(yAxis, -out.dot(yAxis)).normalize();
  const yLocal = yAxis.clone().negate();                       // +y del corno = verso l'attacco
  const zAxis = new THREE.Vector3().crossVectors(xAxis, yLocal).normalize();
  horn.applyMatrix4(new THREE.Matrix4().makeBasis(xAxis, yLocal, zAxis));
  horn.position.copy(hang).addScaledVector(out, 0.0026).addScaledVector(yAxis, 0.001);
  horn.castShadow = true;
  group.add(horn);
  group.traverse((o) => { if (o.isMesh) { o.renderOrder = 4; o.frustumCulled = false; } });
  group.name = 'cornetto';
  group.userData.side = side;
  return {
    group,
    /** Trasparenza dallo stile: la Sagoma lo vela, ma resta leggibile. */
    setOpacity(o) {
      const a = Math.min(1, Math.pow(Math.max(0, o), 0.55));
      for (const m of mats) { m.opacity = a; m.depthWrite = a > 0.98; }
    },
    dispose() { group.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); for (const m of mats) m.dispose(); },
  };
}
