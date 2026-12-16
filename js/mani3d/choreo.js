/* Coreografia: dalle note di una frase (testo + spartito di js/suona) ai movimenti delle dita.
 * Ogni nota = un carattere: il dito giusto (js/layouts.js) tocca il fondo del tasto esattamente all'istante
 * della nota; la maiuscola aggiunge il Maiusc col mignolo della mano opposta, premuto un attimo prima e
 * lasciato un attimo dopo; lo Spazio lo preme il pollice della mano opposta all'ultima lettera.
 * Le traiettorie sono punti di passaggio nel tempo (sopra il tasto, giù, su, di nuovo a casa) con curve morbide.
 */
import * as THREE from 'three';

export const HOME_KEYS = { lp: 'a', lr: 's', lm: 'd', li: 'f', ri: 'j', rm: 'k', rr: 'l', rp: 'ò' };
export const FINGERS = ['lp', 'lr', 'lm', 'li', 'lt', 'rt', 'ri', 'rm', 'rr', 'rp'];

export const HOVER = 0.011;   // quanto la punta sale sopra il tasto prima di scendere (m)

/**
 * Note della frase con istanti e passi. song: brano di DDSuona; bpm: tempo scelto; layout: DD.LAYOUTS.it.
 * Restituisce { notes:[{i, ch, t, dur, midi, vel}], presses:[{finger, key, tc, tr, note, shift}], end }.
 */
export function buildPresses(song, phraseIndex, bpm, layout, DD, DDSuona) {
  const ph = song.phrases[phraseIndex];
  const meter = { beatsPerBar: song.beatsPerBar || 4, pickup: song.pickup || 0, start: 0 };
  const sched = DDSuona.schedule({ text: ph.text, notes: ph.notes }, bpm, meter);
  const notes = [];
  const presses = [];
  let lastHand = 'r';
  let prevT = -1;
  Array.from(ph.text).forEach((ch, i) => {
    const e = sched[i];
    const note = { i, ch, t: e.t, dur: e.dur, midi: e.midi, vel: e.vel };
    notes.push(note);
    const steps = DD.keystrokesFor(layout, ch);
    if (!steps) return;
    const step = steps[steps.length - 1];
    const hold = Math.min(0.13, e.dur * 0.45);
    let finger = step.finger;
    if (finger === 'th') finger = lastHand === 'l' ? 'rt' : 'lt';
    else lastHand = finger[0];
    presses.push({ finger, key: step.key, tc: e.t, tr: e.t + hold, note: i, ch });
    if (step.shift) {
      const sf = DD.shiftFingerFor(step.finger);
      const row = layout.rows[3];
      const key = sf === 'lp' ? row[0] : row[row.length - 1];
      const lead = Math.min(0.14, Math.max(0.06, (e.t - prevT) * 0.4));
      presses.push({ finger: sf, key, tc: e.t - lead, tr: e.t + hold + 0.04, note: i, ch, shift: true });
    }
    prevT = e.t;
  });
  presses.sort((a, b) => a.tc - b.tc);
  // se lo stesso dito suona di nuovo presto, lascia il tasto prima: resta tempo per risalire e spostarsi
  for (let i = 0; i < presses.length; i++) {
    const p = presses[i];
    const next = presses.slice(i + 1).find((q) => q.finger === p.finger);
    if (next) p.tr = Math.min(p.tr, p.tc + Math.max(0.03, (next.tc - p.tc) * 0.3));
  }
  const last = notes[notes.length - 1];
  return { notes, presses, end: last.t + last.dur };
}

const smooth = (u) => u * u * (3 - 2 * u);
const easeIn = (u) => u * u;
const easeOut = (u) => 1 - (1 - u) * (1 - u);

/**
 * Traiettoria di un dito: punti di passaggio { t, p, kind, key } con kind del tratto che parte da lì
 * ('hold' fermo, 'move' spostamento ad arco, 'down' discesa sul tasto, 'up' risalita); key = tasto a cui il punto
 * appartiene (sopra il tasto o sul tasto), serve per la corsa del tasto e per la sua luce.
 * Motion si può riprogrammare mentre va (cut + seg): serve quando i tempi li decide chi scrive.
 */
export class Motion {
  constructor(home, travel) {
    this.home = home.clone();
    this.travel = travel;
    this.wps = [{ t: -1e9, p: this.home.clone(), kind: 'hold', key: null }];
    this.pos = new THREE.Vector3();
    this.contactKey = null;
    this.depth = 0;
    this.aimKey = null;
    this.aim = 0;
  }

  /** Tempo dell'ultimo punto di passaggio (dopo quello il dito resta fermo lì). */
  get end() { return this.wps[this.wps.length - 1].t; }
  /** Posizione dell'ultimo punto (dove il dito finisce). */
  get last() { return this.wps[this.wps.length - 1]; }

  /** Taglia a t: la posizione a quell'istante diventa un punto fermo e il seguito si cancella. */
  cut(t) {
    const p = this.at(t).clone();
    const key = this.contactKey;
    while (this.wps.length > 1 && this.wps[this.wps.length - 1].t >= t) this.wps.pop();
    this.wps.push({ t, p, kind: 'hold', key });
    return this;
  }

  /** Aggiunge un tratto di tipo kind lungo dur secondi che finisce in p (key = tasto del punto d'arrivo). */
  seg(kind, dur, p, key = null) {
    const lastWp = this.last;
    lastWp.kind = kind;
    this.wps.push({ t: lastWp.t + Math.max(0.001, dur), p: p.clone(), kind: 'hold', key });
    return this;
  }

  /** Resta fermo dove si trova per dur secondi. */
  wait(dur) { return this.seg('hold', dur, this.last.p, this.last.key); }

  /** Dimentica i punti più vecchi di t (la traiettoria non cresce all'infinito). */
  prune(t) {
    let i = 0;
    while (i + 2 < this.wps.length && this.wps[i + 1].t < t) i++;
    if (i > 0) { this.wps.splice(0, i); this.wps[0].t = Math.min(this.wps[0].t, t); }
  }

  /** Posizione voluta della punta all'istante t (scrive pos, contactKey, depth, aimKey, aim). */
  at(t) {
    const w = this.wps;
    let lo = 0, hi = w.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (w[mid].t <= t) lo = mid; else hi = mid - 1; }
    const a = w[lo], b = w[lo + 1];
    this.contactKey = null; this.depth = 0; this.aimKey = null; this.aim = 0;
    if (!b) {
      this.pos.copy(a.p);
      if (a.key) { this.aimKey = a.key; this.aim = 1; }
      return this.pos;
    }
    const u = Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t)));
    if (a.kind === 'hold') {
      this.pos.copy(a.p);
    } else if (a.kind === 'down') {
      this.pos.lerpVectors(a.p, b.p, easeIn(u));
    } else if (a.kind === 'up') {
      this.pos.lerpVectors(a.p, b.p, easeOut(u));
    } else {
      const s = smooth(u);
      this.pos.lerpVectors(a.p, b.p, s);
      const dist = Math.hypot(b.p.x - a.p.x, b.p.z - a.p.z);
      this.pos.y += Math.sin(Math.PI * s) * Math.min(0.012, dist * 0.35);
    }
    // corsa del tasto: quanto la punta è scesa sotto la superficie del tasto che sta toccando
    const key = a.key;
    if (key) {
      const contactY = (a.kind === 'down' ? b.p.y : a.p.y);
      const topY = contactY + this.travel * 0.92;
      const dep = (topY - this.pos.y) / this.travel;
      if (dep > 0) { this.contactKey = key; this.depth = Math.min(1, dep); }
    }
    // tasto mirato: quello su cui il dito sta (luce piena) o verso cui va (la luce sale lungo il tragitto)
    if (a.key && a.kind !== 'move') { this.aimKey = a.key; this.aim = 1; }
    else if (b.key) { this.aimKey = b.key; this.aim = a.kind === 'move' ? smooth(u) : 1; }
    return this.pos;
  }
}

/**
 * Traiettoria a tempi noti (ascolto, pagina di prova): dalle pressioni { key, tc, tr } di un dito.
 * home: posizione di riposo della punta; topOf(key) -> punto sopra il tasto (dove la punta lo tocca).
 */
export class Track extends Motion {
  constructor(home, presses, topOf, travel, { down = 0.075, up = 0.08, move = 0.2, back = 0.26 } = {}) {
    super(home, travel);
    const wps = this.wps;
    let lastT = -1e9;
    let lastP = this.home.clone();
    let lastKey = null;
    // ogni punto dice com'è il tratto che parte da lì fino al punto successivo
    const push = (t, p, kind, key = null) => { wps.push({ t, p: p.clone(), kind, key }); lastT = t; lastP = p.clone(); };
    presses.forEach((pr, idx) => {
      const top = topOf(pr.key);
      const hover = top.clone().add(new THREE.Vector3(0, HOVER, 0));
      const contact = top.clone().add(new THREE.Vector3(0, -travel * 0.92, 0));
      // si torna a casa prima di ripartire? Allora lo spostamento è intero anche se il tasto è lo stesso
      const goesHome = lastKey && pr.tc - down - move - lastT > back + 0.12;
      let d = down, m = lastKey === pr.key && !goesHome ? 0.04 : move;
      const avail = pr.tc - lastT;
      if (avail < d + m + 0.01) {
        // poco tempo: la discesa si accorcia per prima (fino a 20 ms), il resto va allo spostamento
        const room = Math.max(0, avail - 0.01);
        d = Math.max(0.02, Math.min(d, room * 0.25));
        m = Math.max(0, room - d);
      }
      const tDown = pr.tc - d, tMove = tDown - m;
      if (!lastKey) push(Math.max(tMove, -1e8), lastP, 'move');
      else if (goesHome) {
        // c'è tempo: il dito torna a casa e riparte da lì
        push(lastT + back, this.home, 'hold');
        push(tMove, this.home, 'move');
      }
      if (tDown > lastT + 1e-4) push(tDown, hover, 'down', pr.key);
      else { wps[wps.length - 1].kind = 'down'; wps[wps.length - 1].key = pr.key; }
      push(pr.tc, contact, 'hold', pr.key);
      // risalita: se la nota successiva dello stesso dito è vicina, risalita, spostamento e discesa si dividono il
      // tempo in proporzione (niente spostamento compresso in pochi fotogrammi)
      let u = Math.min(up, Math.max(0.03, (pr.tr - pr.tc) * 0.6));
      const next = presses[idx + 1];
      if (next) {
        const need = u + down + (next.key === pr.key ? 0.04 : move) + 0.01;
        const gap = next.tc - pr.tr;
        if (gap < need) u = Math.max(0.02, Math.min(u, gap * 0.2));
      }
      push(pr.tr, contact, 'up', pr.key);
      push(pr.tr + u, hover, 'move');
      lastKey = pr.key;
    });
    if (lastKey) push(lastT + back, this.home, 'hold');
  }
}
