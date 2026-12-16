/* Copione dell'animazione «Guarda come si fa» (js/mani3d/intro.js): tempi, tasti, note, sottotitoli e camera.
 * Logica pura, senza three.js: la scena (intro-scene.js) la disegna, il controllo (intro.js) la suona e la sottotitola.
 *
 * Storia, sul brano «Brilla brilla» (DDSuona, frasi «la luna», «il sole», «il mare», «la neve»):
 *  1. (0-10 s) chi scrive guarda la tastiera e cerca i tasti con un dito per mano: va piano, sbaglia (nota
 *     stonata), si ferma, cancella;
 *  2. (10-12,8 s) alza lo sguardo allo schermo, la camera sale con la sua testa;
 *  3. (12,8-25,6 s) scrive a dieci dita, a tempo: la stessa melodia, fluida;
 *  4. (20,8-28 s) sul monitor compaiono le mani 3D del gioco, uguali alle sue.
 * Tempi in secondi dall'inizio. Le note hanno { t, midi, vel, dur }; le pressioni { t, id, finger, kind } con id =
 * carattere base del tasto, '⌫' per Cancella; finger come in js/layouts.js (pollici 'lt' / 'rt').
 */

export const SONG_ID = 'brilla';
export const BPM = 150;
export const T = {
  look: 10.0,        // alza lo sguardo
  home: 10.9,        // mani di nuovo sulla fila di casa, dieci dita
  act3: 12.8,        // prima nota fluida
  screen: 20.8,      // sul monitor compaiono le mani del gioco
  end: 28.0,         // fine (schermata finale)
};
export const DURATION = T.end;

export const SUBTITLES = [
  { from: 0.3, to: 4.6, text: 'Guardi la tastiera e cerchi i tasti.' },
  { from: 4.8, to: 9.9, text: 'Vai piano, sbagli, cancelli.' },
  { from: 10.1, to: 12.8, text: 'Alza lo sguardo: guarda lo schermo.' },
  { from: 13.0, to: 16.8, text: 'Le dita trovano i tasti da sole.' },
  { from: 17.0, to: 20.6, text: 'Ognuna al suo posto, senza guardare.' },
  { from: 21.0, to: 24.3, text: 'Le tue mani sono sulla tastiera…' },
  { from: 24.4, to: 28.0, text: '…ma le vedi qui, sullo schermo.' },
];

/**
 * Camera: punti chiave { t, pos, look, fov } (metri: tastiera al centro, fila di casa a z = 0, chi scrive verso +z,
 * monitor verso -z). Tra due punti la camera si muove con partenza e arrivo morbidi; due punti uguali = ferma.
 */
export const CAMERA_KEYS = [
  { t: 0.0, pos: [0.64, 0.07, -0.22], look: [0.0, 0.19, 0.16], fov: 40 },      // dal basso, di lato: mani e testa china
  { t: 3.6, pos: [0.6, 0.08, -0.17], look: [0.0, 0.19, 0.17], fov: 40 },
  { t: 5.4, pos: [0.46, 0.4, 0.56], look: [-0.02, 0.12, -0.14], fov: 44 },    // alle sue spalle: tastiera e schermo
  { t: 9.8, pos: [0.42, 0.42, 0.5], look: [-0.02, 0.13, -0.14], fov: 43 },
  { t: 12.4, pos: [0.56, 0.72, 0.82], look: [0.0, 0.15, -0.3], fov: 40 },      // sale con la testa: sopra la spalla
  { t: 16.4, pos: [0.5, 0.7, 0.76], look: [0.0, 0.15, -0.3], fov: 39 },
  { t: 18.4, pos: [0.29, 0.25, 0.27], look: [-0.035, 0.0, 0.025], fov: 31 },  // giù sulle dita, di tre quarti
  { t: 20.4, pos: [0.24, 0.21, 0.25], look: [-0.025, 0.0, 0.02], fov: 31 },
  { t: 22.6, pos: [0.46, 0.54, 0.56], look: [-0.04, 0.1, -0.12], fov: 52 },  // di lato: monitor e mani insieme
  { t: 28.0, pos: [0.4, 0.5, 0.48], look: [-0.04, 0.11, -0.14], fov: 50 },
];

const smooth = (u) => { u = Math.min(1, Math.max(0, u)); return u * u * (3 - 2 * u); };

/** Camera all'istante t: { pos, look, fov } (array). */
export function cameraAt(t, keys = CAMERA_KEYS) {
  if (t <= keys[0].t) return { pos: keys[0].pos.slice(), look: keys[0].look.slice(), fov: keys[0].fov };
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i], b = keys[i + 1];
    if (t <= b.t) {
      const u = smooth((t - a.t) / (b.t - a.t));
      const mix = (x, y) => x.map((v, k) => v + (y[k] - v) * u);
      return { pos: mix(a.pos, b.pos), look: mix(a.look, b.look), fov: a.fov + (b.fov - a.fov) * u };
    }
  }
  const z = keys[keys.length - 1];
  return { pos: z.pos.slice(), look: z.look.slice(), fov: z.fov };
}

/** Sottotitolo all'istante t ('' se nessuno). */
export function subtitleAt(t) {
  const s = SUBTITLES.find((x) => t >= x.from && t < x.to);
  return s ? s.text : '';
}

/** Momento della storia all'istante t (per i test e per l'etichetta del controllo). */
export function actAt(t) {
  if (t < T.look) return 1;
  if (t < T.act3) return 2;
  if (t < T.screen) return 3;
  return 4;
}

/**
 * Atto 1: un dito per mano, tasti cercati. search = tasto su cui il dito esita prima di quello giusto.
 * wrong = tasto sbagliato (nota stonata), del = Cancella.
 */
const HUNT = [
  { t: 1.0, ch: 'l' },
  { t: 1.9, ch: 'a' },
  { t: 2.6, ch: ' ' },
  { t: 3.6, ch: 'l', search: 'k' },
  { t: 4.6, ch: 'y', wrong: true, search: 'h' },
  { t: 5.9, del: true },
  { t: 6.7, ch: 'u' },
  { t: 7.6, ch: 'm', wrong: true },
  { t: 8.4, del: true },
  { t: 9.1, ch: 'n' },
  { t: 9.7, ch: 'a' },
];
export const BACKSPACE = '⌫';

/**
 * Copione completo per il layout scelto. DD = window.DD (layouts.js), DDS = window.DDSuona (songs.js + core.js).
 * Restituisce { notes, presses, typing, lines, gaze } con:
 *  - notes: note del pianoforte (prima esitanti e stonate, poi a tempo);
 *  - presses: pressioni per dito { t, id, finger, kind: 'hunt' | 'fluent', search?, tr? };
 *  - typing: cosa compare sul monitor { t, line, op: 'add' | 'del', ch, ok, finger };
 *  - lines: testo da scrivere per riga (riga 0 = atto 1, riga 1 = atto 3).
 */
export function buildScript(DD, DDS, layout) {
  const song = DDS.songById(SONG_ID);
  const first = song.phrases[0];
  const notes = [], presses = [], typing = [];
  const fingerOf = (ch) => { const st = DD.keystrokesFor(layout, ch); return st ? st[st.length - 1].finger : null; };

  // ---- atto 1: a caccia dei tasti ----
  let pos = 0;              // lettera della frase a cui si è arrivati
  HUNT.forEach((h, i) => {
    const next = HUNT[i + 1];
    const ring = Math.min(0.9, next ? next.t - h.t : 0.9);
    if (h.del) {
      presses.push({ t: h.t, id: BACKSPACE, finger: 'ri', kind: 'hunt' });
      typing.push({ t: h.t, line: 0, op: 'del' });
      return;
    }
    const real = fingerOf(h.ch);
    // chi cerca i tasti usa gli indici (e il pollice destro per lo Spazio)
    const finger = h.ch === ' ' ? 'rt' : real[0] === 'l' ? 'li' : 'ri';
    presses.push({ t: h.t, id: h.ch, finger, kind: 'hunt', search: h.search || null });
    const want = first.notes[pos].midi;
    // stonatura: un semitono sopra o sotto la nota giusta, più debole
    const midi = h.wrong ? want + (pos % 2 ? -1 : 1) : want;
    notes.push({ t: h.t, midi, vel: h.wrong ? 0.4 : 0.46, dur: ring, wrong: !!h.wrong });
    typing.push({ t: h.t, line: 0, op: 'add', ch: h.ch, ok: !h.wrong, finger: real === 'th' ? 'th' : real });
    if (!h.wrong) pos++;
  });

  // ---- atto 3: dieci dita, a tempo ----
  const beat = 60 / BPM;
  const phrases = song.phrases.slice(0, 4);
  const bar = (song.beatsPerBar || 4) * 2 * beat;      // ogni frase dura due battute
  let lastHand = 'r';
  const fluent = [];
  phrases.forEach((ph, k) => {
    const t0 = T.act3 + k * bar;
    const sched = DDS.schedule({ text: ph.text, notes: ph.notes }, BPM, { beatsPerBar: song.beatsPerBar || 4, pickup: 0, start: 0 });
    Array.from(ph.text).forEach((ch, i) => {
      const e = sched[i];
      const t = t0 + e.t;
      notes.push({ t, midi: e.midi, vel: e.vel, dur: e.dur });
      fluent.push({ t, ch, dur: e.dur });
    });
    // lo Spazio tra una frase e l'altra: sul tempo debole dell'ultima nota, senza suono
    if (k < phrases.length - 1) {
      const last = sched[sched.length - 1];
      fluent.push({ t: t0 + last.t + beat, ch: ' ', dur: beat, silent: true });
    }
  });
  for (const f of fluent) {
    let finger = fingerOf(f.ch);
    if (finger === 'th') finger = lastHand === 'l' ? 'rt' : 'lt';
    else lastHand = finger[0];
    presses.push({ t: f.t, id: f.ch, finger, kind: 'fluent', tr: f.t + Math.min(0.13, f.dur * 0.45) });
    typing.push({ t: f.t, line: 1, op: 'add', ch: f.ch, ok: true, finger: fingerOf(f.ch) });
  }
  // lo stesso dito che risuona presto lascia il tasto prima (come in Suona)
  const fl = presses.filter((p) => p.kind === 'fluent');
  fl.forEach((p, i) => {
    const next = fl.slice(i + 1).find((q) => q.finger === p.finger);
    if (next) p.tr = Math.min(p.tr, p.t + Math.max(0.03, (next.t - p.t) * 0.3));
  });
  return {
    notes: notes.sort((a, b) => a.t - b.t),
    presses,
    typing: typing.sort((a, b) => a.t - b.t),
    lines: [first.text, phrases.map((p) => p.text).join(' ')],
  };
}

/** Testo sul monitor all'istante t: per riga, i caratteri scritti { ch, ok, finger }. */
export function typedAt(typing, t) {
  const lines = [[], []];
  for (const e of typing) {
    if (e.t > t) break;
    if (e.op === 'del') lines[e.line].pop();
    else lines[e.line].push({ ch: e.ch, ok: e.ok, finger: e.finger });
  }
  return lines;
}
