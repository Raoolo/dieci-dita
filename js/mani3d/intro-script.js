/* Copione dell'animazione «Guarda come si fa» (js/mani3d/intro.js): tempi, tasti, note e sottotitoli.
 * Logica pura, senza three.js: la scena (intro-scene.js) la disegna con la tastiera e le mani 3D del gioco, il
 * controllo (intro.js) la suona, la sottotitola e scrive la riga di testo sopra la tastiera.
 *
 * Storia, sulla prima frase di «Brilla brilla» («la luna»), circa 15 secondi:
 *  1. (0-7 s) un dito solo (l'indice destro) cerca i tasti uno per uno, lento; due volte sbaglia tasto: il tasto
 *     diventa rosso e la nota stona, poi trova quello giusto. L'altra mano è fuori dalla tastiera;
 *  2. (7-8 s) arriva l'altra mano: dieci dita sulla fila di casa;
 *  3. (8-14 s) le dieci dita suonano «la luna il sole» a tempo, con il pianoforte.
 * Tempi in secondi dall'inizio. Le note hanno { t, midi, vel, dur, wrong? }; le pressioni { t, id, finger, kind, wrong? }
 * con id = carattere base del tasto e finger come in js/layouts.js (pollici 'lt' / 'rt').
 */

export const SONG_ID = 'brilla';
export const BPM = 160;
export const T = {
  ten: 6.9,          // arriva l'altra mano: si passa a dieci dita
  home: 7.8,         // dieci dita sulla fila di casa
  fluent: 8.2,       // prima nota a tempo
  end: 14.8,         // fine (schermata finale)
};
export const DURATION = T.end;

export const SUBTITLES = [
  { from: 0.3, to: 3.4, text: 'Con un dito solo cerchi ogni tasto.' },
  { from: 3.5, to: 6.9, text: 'Così vai piano e sbagli spesso.' },
  { from: 7.0, to: 10.9, text: 'Con dieci dita ogni dito ha i suoi tasti.' },
  { from: 11.0, to: 14.8, text: 'Così suoni a tempo, senza cercare.' },
];

/** Sottotitolo all'istante t ('' se nessuno). */
export function subtitleAt(t) {
  const s = SUBTITLES.find((x) => t >= x.from && t < x.to);
  return s ? s.text : '';
}

/** Momento della storia all'istante t: 1 un dito solo, 2 arrivano le dieci dita, 3 a tempo. */
export function actAt(t) {
  if (t < T.ten) return 1;
  if (t < T.fluent) return 2;
  return 3;
}

/**
 * Atto 1: un dito solo (indice destro) sulla frase «la luna». wrong = tasto sbagliato vicino a quello giusto
 * (tasto rosso, nota stonata); search = tasto su cui il dito esita prima di scendere.
 */
const HUNT = [
  { t: 0.9, ch: 'l' },
  { t: 1.65, ch: 'a' },
  { t: 2.35, ch: ' ' },
  { t: 3.05, ch: 'k', wrong: true },
  { t: 3.7, ch: 'l' },
  { t: 4.4, ch: 'u', search: 'y' },
  { t: 5.05, ch: 'm', wrong: true },
  { t: 5.7, ch: 'n' },
  { t: 6.4, ch: 'a' },
];
export const HUNT_FINGER = 'ri';

/**
 * Copione completo per il layout scelto. DD = window.DD (layouts.js), DDS = window.DDSuona (songs.js + core.js).
 * Restituisce { notes, presses, typing, lines } con:
 *  - notes: note del pianoforte (prima lente e due stonate, poi a tempo);
 *  - presses: pressioni { t, id, finger, kind: 'hunt' | 'fluent', search?, wrong?, tr? };
 *  - typing: cosa compare nella riga di testo { t, line, ch, ok, finger };
 *  - lines: testo della riga per atto (riga 0 = un dito solo, riga 1 = dieci dita).
 */
export function buildScript(DD, DDS, layout) {
  const song = DDS.songById(SONG_ID);
  const first = song.phrases[0];
  const notes = [], presses = [], typing = [];
  const fingerOf = (ch) => { const st = DD.keystrokesFor(layout, ch); return st ? st[st.length - 1].finger : null; };

  // ---- atto 1: un dito solo, a caccia dei tasti ----
  let pos = 0;              // lettera della frase a cui si è arrivati
  HUNT.forEach((h, i) => {
    const next = HUNT[i + 1];
    const ring = Math.min(0.75, next ? next.t - h.t : 0.75);
    presses.push({ t: h.t, id: h.ch, finger: HUNT_FINGER, kind: 'hunt', search: h.search || null, wrong: !!h.wrong });
    const want = first.notes[pos].midi;
    // stonatura: un semitono sopra o sotto la nota giusta, più debole
    const midi = h.wrong ? want + (pos % 2 ? -1 : 1) : want;
    notes.push({ t: h.t, midi, vel: h.wrong ? 0.4 : 0.46, dur: ring, wrong: !!h.wrong });
    typing.push({ t: h.t, line: 0, ch: h.wrong ? first.text[pos] : h.ch, ok: !h.wrong, finger: fingerOf(first.text[pos]) });
    if (!h.wrong) pos++;
  });

  // ---- atto 3: dieci dita, a tempo ----
  const beat = 60 / BPM;
  const phrases = song.phrases.slice(0, 2);
  const bar = (song.beatsPerBar || 4) * 2 * beat;      // ogni frase dura due battute
  let lastHand = 'r';
  const fluent = [];
  phrases.forEach((ph, k) => {
    const t0 = T.fluent + k * (bar + beat);
    const sched = DDS.schedule({ text: ph.text, notes: ph.notes }, BPM, { beatsPerBar: song.beatsPerBar || 4, pickup: 0, start: 0 });
    Array.from(ph.text).forEach((ch, i) => {
      const e = sched[i];
      const t = t0 + e.t;
      notes.push({ t, midi: e.midi, vel: e.vel, dur: e.dur });
      fluent.push({ t, ch, dur: e.dur });
    });
    // lo Spazio tra una frase e l'altra: un battito dopo l'ultima nota, senza suono
    if (k < phrases.length - 1) fluent.push({ t: t0 + bar, ch: ' ', dur: beat, silent: true });
  });
  for (const f of fluent) {
    let finger = fingerOf(f.ch);
    if (finger === 'th') finger = lastHand === 'l' ? 'rt' : 'lt';
    else lastHand = finger[0];
    presses.push({ t: f.t, id: f.ch, finger, kind: 'fluent', tr: f.t + Math.min(0.13, f.dur * 0.45) });
    typing.push({ t: f.t, line: 1, ch: f.ch, ok: true, finger: fingerOf(f.ch) });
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

/**
 * Riga di testo all'istante t: { line, text, done, wrong } con done = lettere già suonate e wrong = true se l'ultima
 * pressione (da meno di 0,5 s) era una stonatura sulla lettera da scrivere.
 */
export function lineAt(script, t) {
  const line = t < T.ten ? 0 : 1;
  let done = 0, wrong = false;
  for (const e of script.typing) {
    if (e.t > t) break;
    if (e.line !== line) continue;
    if (e.ok) { done++; wrong = false; } else wrong = t - e.t < 0.5;
  }
  return { line, text: script.lines[line], done, wrong };
}
