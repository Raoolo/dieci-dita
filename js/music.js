/* Suono e musica: ogni tasto è una nota, la tastiera è uno strumento.
 * - note(keyInfo): nota pentatonica in base alla posizione del tasto (grave a sinistra, acuta a destra)
 * - stonatura(): suono di errore
 * - arpeggio()/cadenza(): fine studio / fine lezione
 * - Sottofondo: prova audio/playlist.json (brani veri, es. Suno); se assente usa un pad generato in WebAudio.
 */
(function (root) {
  'use strict';

  const PENTA = [0, 2, 4, 7, 9]; // semitoni della pentatonica maggiore
  const BASE = 130.81;           // Do3

  let ctx = null;
  let master = null;
  function ac() {
    if (!ctx) {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      master = ctx.createGain();
      master.gain.value = 0.9;
      master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  function degreeToFreq(degree) {
    const oct = Math.floor(degree / PENTA.length);
    const semi = PENTA[((degree % PENTA.length) + PENTA.length) % PENTA.length] + oct * 12;
    return BASE * Math.pow(2, semi / 12);
  }

  /** Grado della scala per un tasto: colonna (sinistra→destra) + riga (basso→alto). */
  function degreeFor(keyInfo) {
    if (!keyInfo) return 7;
    if (keyInfo.key.k === ' ') return 2;
    const rowShift = { 0: 2, 1: 1, 2: 0, 3: -1 }[keyInfo.row] ?? 0;
    return 2 + keyInfo.colIndex + rowShift;
  }

  /** Suono "pizzicato" morbido (piano giocattolo). */
  function pluck(freq, dur = 0.45, vol = 0.18, when = 0) {
    const c = ac();
    const t = c.currentTime + when;
    const g = c.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    const o1 = c.createOscillator(); o1.type = 'triangle'; o1.frequency.value = freq;
    const o2 = c.createOscillator(); o2.type = 'sine'; o2.frequency.value = freq * 2;
    const g2 = c.createGain(); g2.gain.value = 0.25;
    o1.connect(g); o2.connect(g2).connect(g); g.connect(master);
    o1.start(t); o2.start(t); o1.stop(t + dur); o2.stop(t + dur);
  }

  function note(keyInfo) {
    const d = degreeFor(keyInfo);
    pluck(degreeToFreq(d));
    return d;
  }
  function noteDegree(d, soft) { pluck(degreeToFreq(d), soft ? 0.3 : 0.45, soft ? 0.07 : 0.18); }

  // ---------- melodia per parola ----------
  function hash(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function mulberry(seed) {
    return () => {
      seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const TONIC = 7;                 // Do centrale nella nostra scala di gradi
  const LO = 3, HI = 13;           // estensione della melodia
  const CHORD = (d) => [0, 2, 3].includes(((d % 5) + 5) % 5); // Do, Mi, Sol
  const isTonic = (d) => ((d % 5) + 5) % 5 === 0;

  /**
   * Melodia di una parola: passeggiata per gradi vicini sulla pentatonica, deterministica
   * (la stessa parola suona sempre uguale). Ritorna un grado per carattere.
   * `endOnTonic` chiude la frase; altrimenti chiude su una nota dell'accordo.
   */
  function wordMelody(word, endOnTonic) {
    const key = word.toLowerCase();
    const rng = mulberry(hash(key));
    const n = word.length;
    const out = [];
    let d = TONIC + [0, 0, 1, 2, -1][Math.floor(rng() * 5)];
    let lastStep = 0, sameDir = 0;
    for (let i = 0; i < n; i++) {
      if (i > 0) {
        const r = rng();
        let step = r < 0.12 ? 0 : r < 0.62 ? 1 : r < 0.87 ? 2 : 3;
        let dir = rng() < 0.5 ? -1 : 1;
        if (sameDir >= 3 && Math.sign(lastStep) === dir) dir = -dir;      // non salire/scendere all'infinito
        if (d + dir * step > HI) dir = -1;
        if (d + dir * step < LO) dir = 1;
        const s = dir * step;
        sameDir = Math.sign(s) === Math.sign(lastStep) && s !== 0 ? sameDir + 1 : 1;
        lastStep = s;
        d += s;
      }
      out.push(d);
    }
    // chiusura: ultima nota su un grado "stabile", vicino a dove siamo
    const want = endOnTonic ? isTonic : CHORD;
    if (n > 1 && !want(out[n - 1])) {
      let best = out[n - 1];
      for (let k = 1; k <= 3; k++) {
        if (want(out[n - 1] - k)) { best = out[n - 1] - k; break; }
        if (want(out[n - 1] + k)) { best = out[n - 1] + k; break; }
      }
      out[n - 1] = Math.max(LO, Math.min(HI, best));
    }
    return out;
  }

  /** Melodia per un intero testo: un grado per carattere, null sugli spazi. */
  function melodyForText(text) {
    const chars = Array.from(text);
    const result = new Array(chars.length).fill(null);
    let i = 0;
    while (i < chars.length) {
      if (chars[i] === ' ') { i++; continue; }
      let j = i;
      while (j < chars.length && chars[j] !== ' ') j++;
      const word = chars.slice(i, j).join('');
      const endsSentence = /[.!?]$/.test(word) || j >= chars.length;
      const mel = wordMelody(word, endsSentence);
      for (let k = 0; k < mel.length; k++) result[i + k] = mel[k];
      i = j;
    }
    return result;
  }

  function stonatura() {
    const c = ac();
    const t = c.currentTime;
    const g = c.createGain();
    g.gain.setValueAtTime(0.12, t);
    g.gain.exponentialRampToValueAtTime(0.0005, t + 0.25);
    const o1 = c.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = 110;
    const o2 = c.createOscillator(); o2.type = 'sawtooth'; o2.frequency.value = 116.5; // seconda minore: stona
    o1.connect(g); o2.connect(g); g.connect(master);
    o1.start(t); o2.start(t); o1.stop(t + 0.25); o2.stop(t + 0.25);
  }

  function arpeggio() { [10, 12, 14, 15].forEach((d, i) => pluck(degreeToFreq(d), 0.5, 0.16, i * 0.09)); }
  function cadenza() {
    [[5, 7, 9], [6, 8, 10], [7, 9, 11], [10, 12, 14, 15]].forEach((chord, i) =>
      chord.forEach((d) => pluck(degreeToFreq(d), 0.6, 0.1, i * 0.22)));
  }

  // ---------- sottofondo ----------
  const bg = { mode: 'off', playlist: null, audioEl: null, trackIdx: 0, padNodes: null, padTimer: null, volume: 0.35 };

  async function loadPlaylist() {
    if (bg.playlist !== null) return bg.playlist;
    try {
      if (location.protocol === 'file:') throw new Error('file://');
      const r = await fetch('audio/playlist.json', { cache: 'no-store' });
      const j = r.ok ? await r.json() : { tracks: [] };
      bg.playlist = Array.isArray(j.tracks) ? j.tracks.filter((t) => t && t.file) : [];
    } catch { bg.playlist = []; }
    return bg.playlist;
  }

  function playTrackList() {
    if (!bg.audioEl) {
      bg.audioEl = new Audio();
      bg.audioEl.volume = bg.volume;
      bg.audioEl.addEventListener('ended', () => { bg.trackIdx = (bg.trackIdx + 1) % bg.playlist.length; playTrackList(); });
    }
    const t = bg.playlist[bg.trackIdx % bg.playlist.length];
    bg.audioEl.src = 'audio/' + t.file;
    bg.audioEl.play().catch(() => {});
    return t.title || t.file;
  }

  /** Pad generato: Lam7 → Fa maj7 → Do maj7 → Sol add9, loop morbido. Segnaposto in attesa dei brani veri.
   * Semitoni rispetto a La3 (220 Hz): Am7 = E3 G3 A3 C4; Fmaj7 = F3 A3 C4 E4; Cmaj7 = C3 E3 G3 B3; Gadd9 = G2 B2 D3 A3. */
  const PAD_CHORDS = [[-5, -2, 0, 3], [-4, 0, 3, 7], [-9, -5, -2, 2], [-14, -10, -7, 0]].map((ch) => ch.map((s) => 220 * Math.pow(2, s / 12)));
  function startPad() {
    const c = ac();
    const filt = c.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = 650; filt.Q.value = 0.3;
    const g = c.createGain(); g.gain.value = 0;
    filt.connect(g).connect(master);
    g.gain.linearRampToValueAtTime(bg.volume * 0.18, c.currentTime + 3);
    const oscs = PAD_CHORDS[0].map((f) => {
      const o = c.createOscillator(); o.type = 'sine'; o.frequency.value = f;
      const o2 = c.createOscillator(); o2.type = 'triangle'; o2.frequency.value = f; o2.detune.value = 3;
      const g2 = c.createGain(); g2.gain.value = 0.35;
      o.connect(filt); o2.connect(g2).connect(filt); o.start(); o2.start();
      return [o, o2];
    });
    let i = 0;
    bg.padTimer = setInterval(() => {
      i = (i + 1) % PAD_CHORDS.length;
      PAD_CHORDS[i].forEach((f, k) => {
        const t = c.currentTime;
        oscs[k][0].frequency.setTargetAtTime(f, t, 0.6);
        oscs[k][1].frequency.setTargetAtTime(f, t, 0.6);
      });
    }, 3600);
    bg.padNodes = { oscs, g };
  }
  function stopPad() {
    if (!bg.padNodes) return;
    const c = ac();
    bg.padNodes.g.gain.linearRampToValueAtTime(0, c.currentTime + 0.8);
    const nodes = bg.padNodes;
    setTimeout(() => nodes.oscs.flat().forEach((o) => { try { o.stop(); } catch { /* già fermo */ } }), 900);
    clearInterval(bg.padTimer);
    bg.padNodes = null;
  }

  /** Accende/spegne il sottofondo. Ritorna una descrizione di cosa sta suonando. */
  async function toggleBackground() {
    if (bg.mode !== 'off') {
      if (bg.mode === 'tracks' && bg.audioEl) bg.audioEl.pause();
      if (bg.mode === 'pad') stopPad();
      bg.mode = 'off';
      return null;
    }
    const list = await loadPlaylist();
    if (list.length) { bg.mode = 'tracks'; return 'Brano: ' + playTrackList(); }
    bg.mode = 'pad';
    startPad();
    return 'Sottofondo generato (segnaposto): aggiungi i tuoi brani in audio/';
  }
  function backgroundOn() { return bg.mode !== 'off'; }

  // ---------- melodie famose (pubblico dominio), in semitoni da Do4; null = pausa ----------
  const N = { C: 0, Cs: 1, D: 2, Ds: 3, E: 4, F: 5, Fs: 6, G: 7, Gs: 8, A: 9, As: 10, B: 11 };
  function seq(str) {
    // "E4 E4 F4 G4 | G3" → semitoni; le barre sono solo leggibilità
    return str.trim().split(/\s+/).filter((t) => t !== '|').map((t) => {
      const m = /^([A-G])(s?)(\d)$/.exec(t);
      if (!m) throw new Error('nota non valida: ' + t);
      return N[m[1] + m[2]] + (parseInt(m[3], 10) - 4) * 12;
    });
  }
  const TUNES = [
    { id: 'ode', title: 'Inno alla gioia (Beethoven)', notes: seq('E4 E4 F4 G4 G4 F4 E4 D4 C4 C4 D4 E4 E4 D4 D4 | E4 E4 F4 G4 G4 F4 E4 D4 C4 C4 D4 E4 D4 C4 C4 | D4 D4 E4 C4 D4 E4 F4 E4 C4 D4 E4 F4 E4 D4 C4 D4 G3 | E4 E4 F4 G4 G4 F4 E4 D4 C4 C4 D4 E4 D4 C4 C4') },
    { id: 'fra', title: 'Fra Martino', notes: seq('C4 D4 E4 C4 C4 D4 E4 C4 | E4 F4 G4 E4 F4 G4 | G4 A4 G4 F4 E4 C4 G4 A4 G4 F4 E4 C4 | C4 G3 C4 C4 G3 C4') },
    { id: 'twinkle', title: 'Brilla brilla (Twinkle)', notes: seq('C4 C4 G4 G4 A4 A4 G4 F4 F4 E4 E4 D4 D4 C4 | G4 G4 F4 F4 E4 E4 D4 G4 G4 F4 F4 E4 E4 D4 | C4 C4 G4 G4 A4 A4 G4 F4 F4 E4 E4 D4 D4 C4') },
    { id: 'minuet', title: 'Minuetto in Sol (Bach)', notes: seq('G4 C4 D4 E4 F4 G4 C4 C4 | A4 F4 G4 A4 B4 C5 C4 C4 | F4 G4 F4 E4 D4 E4 F4 E4 D4 C4 | B3 C4 D4 E4 C4 E4 D4 | G4 C4 D4 E4 F4 G4 C4 C4 | A4 F4 G4 A4 B4 C5 C4 C4 | F4 G4 F4 E4 D4 E4 F4 E4 D4 C4 | D4 E4 D4 C4 B3 C4') },
    { id: 'jingle', title: 'Jingle Bells', notes: seq('E4 E4 E4 E4 E4 E4 E4 G4 C4 D4 E4 | F4 F4 F4 F4 F4 E4 E4 E4 E4 D4 D4 E4 D4 G4 | E4 E4 E4 E4 E4 E4 E4 G4 C4 D4 E4 | F4 F4 F4 F4 F4 E4 E4 E4 G4 G4 F4 D4 C4') },
    { id: 'bday', title: 'Tanti auguri', notes: seq('G3 G3 A3 G3 C4 B3 | G3 G3 A3 G3 D4 C4 | G3 G3 G4 E4 C4 B3 A3 | F4 F4 E4 C4 D4 C4') },
    { id: 'lune', title: 'Au clair de la lune', notes: seq('C4 C4 C4 D4 E4 D4 C4 E4 D4 D4 C4 | C4 C4 C4 D4 E4 D4 C4 E4 D4 D4 C4 | D4 D4 D4 D4 A3 A3 D4 C4 B3 A3 G3 | C4 C4 C4 D4 E4 D4 C4 E4 D4 D4 C4') },
    { id: 'canon', title: 'Canone (Pachelbel)', notes: seq('E4 D4 C4 B3 A3 G3 A3 B3 | C4 B3 A3 G3 F3 E3 F3 G3 | E4 D4 C4 B3 A3 G3 A3 B3 | C4 B3 A3 G3 F3 E3 F3 G3 | C4 E4 G4 E4 F4 A4 F4 D4 | E4 G4 E4 C4 D4 F4 D4 B3 | C4 E4 G4 E4 A4 F4 D4 F4 | E4 C4 D4 B3 C4 E4 C4 B3') },
    { id: 'elise', title: 'Per Elisa (Beethoven)', notes: seq('E5 Ds5 E5 Ds5 E5 B4 D5 C5 A4 | C4 E4 A4 B4 | E4 Gs4 B4 C5 | E4 E5 Ds5 E5 Ds5 E5 B4 D5 C5 A4 | C4 E4 A4 B4 | E4 C5 B4 A4') },
    { id: 'brahms', title: 'Ninna nanna (Brahms)', notes: seq('E4 E4 G4 E4 E4 G4 | E4 G4 C5 B4 A4 A4 G4 | D4 E4 F4 D4 D4 E4 F4 | D4 F4 B4 A4 G4 B4 C5 | C4 C4 C5 A4 F4 G4 E4 | C4 F4 G4 A4 G4 | F4 F4 C5 A4 F4 G4 E4 | C4 G4 E4 D4 C4') },
  ];
  function semiToFreq(semi) { return 261.63 * Math.pow(2, semi / 12); }
  /** Melodia famosa per un testo: scelta deterministica dal testo, un indice per carattere (null = spazio). */
  function tuneForText(text, pick) {
    const chars = Array.from(text);
    const tune = TUNES[(pick !== undefined ? pick : hash(text)) % TUNES.length];
    let k = 0;
    const semis = chars.map((ch) => (ch === ' ' ? null : tune.notes[k++ % tune.notes.length]));
    return { title: tune.title, id: tune.id, semis };
  }
  function noteSemi(semi) { pluck(semiToFreq(semi), 0.5, 0.18); }
  /** Anteprima: suona una lista di frequenze (null = pausa) a tempo fisso. Ritorna la durata in secondi. */
  function playSequence(freqs, gap = 0.22) {
    ac();
    freqs.forEach((f, i) => { if (f !== null && f !== undefined) pluck(f, 0.45, 0.16, i * gap); });
    return freqs.length * gap;
  }

  // ---------- GROOVE: il sottofondo detta tempo e accordo, i tasti si agganciano alla griglia ----------
  // Giro: Do | Sol | La min | Fa (una battuta ciascuno, 4/4). Semitoni da Do4.
  const PROG = [
    { name: 'C', root: 0, tones: [0, 4, 7] },
    { name: 'G', root: 7, tones: [7, 11, 14] },
    { name: 'Am', root: 9, tones: [9, 12, 16] },
    { name: 'F', root: 5, tones: [5, 9, 12] },
  ];
  const STEPS_PER_BAR = 16;

  /** BPM base per lezione: 60 alla prima, ~110 ai brani; offset = regolazione manuale dell'utente. */
  function bpmFor(stageIndex, offset = 0) {
    const i = Math.max(0, stageIndex);
    return Math.max(40, Math.min(160, Math.round(60 + i * 2.4 + offset)));
  }
  /** Note suonabili sull'accordo `c`: arpeggio su tre ottave da Do3 (indice 0 = basso, 8 = acuto). */
  function chordArpeggio(c) {
    const out = [];
    for (let oct = -1; oct <= 1; oct++) for (const t of PROG[c].tones) out.push(t + oct * 12);
    return out;
  }
  /** Indice nell'arpeggio in base alla colonna del tasto (0..12) e alla riga: sinistra basso, destra acuto. */
  function arpIndexFor(colIndex, row) {
    const rowShift = { 0: 1, 1: 1, 2: 0, 3: -1 }[row] ?? 0;
    const idx = Math.round((Math.max(0, Math.min(12, colIndex)) / 12) * 7) + 1 + rowShift;
    return Math.max(0, Math.min(8, idx));
  }
  /** Tempo implicito dalle distanze tra tasti (un carattere = un ottavo): mediana, limitato a 40–160 bpm. */
  function tempoFromIkis(ikis) {
    const sorted = [...ikis].sort((a, b) => a - b);
    const med = sorted[Math.floor(sorted.length / 2)];
    return Math.max(40, Math.min(160, 60 / (2 * med)));
  }
  /** Quantizza un istante sulla griglia dei sedicesimi: ritorna { time, step } (step assoluto dall'inizio). */
  function quantize(now, origin, bpm) {
    const s = 60 / bpm / 4;
    const k = Math.round((now - origin) / s);
    return { time: origin + k * s, step: k };
  }

  function noiseBurst(c, t, dur, vol, hp) {
    const len = Math.ceil(c.sampleRate * dur);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2);
    const src = c.createBufferSource(); src.buffer = buf;
    const f = c.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = hp;
    const g = c.createGain(); g.gain.value = vol;
    src.connect(f).connect(g).connect(master);
    src.start(t);
  }
  function kick(c, t, vol) {
    const o = c.createOscillator(); const g = c.createGain();
    o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
    o.connect(g).connect(master); o.start(t); o.stop(t + 0.3);
  }
  function bassNote(c, t, semi, dur, vol) {
    const o = c.createOscillator(); o.type = 'triangle'; o.frequency.value = semiToFreq(semi - 24);
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 400;
    const g = c.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.02); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(f).connect(g).connect(master); o.start(t); o.stop(t + dur + 0.05);
  }
  function padChord(c, t, chord, dur, vol) {
    chord.tones.forEach((semi) => {
      const o = c.createOscillator(); o.type = 'sine'; o.frequency.value = semiToFreq(semi - 12);
      const o2 = c.createOscillator(); o2.type = 'triangle'; o2.frequency.value = semiToFreq(semi - 12); o2.detune.value = 5;
      const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 700;
      const g = c.createGain(); const g2 = c.createGain(); g2.gain.value = 0.3;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.4);
      g.gain.setValueAtTime(vol, t + dur - 0.3); g.gain.linearRampToValueAtTime(0, t + dur);
      o.connect(f); o2.connect(g2).connect(f); f.connect(g).connect(master);
      o.start(t); o2.start(t); o.stop(t + dur); o2.stop(t + dur);
    });
  }
  /** Nota del tasto nel groove: piano elettrico morbido. */
  /** Eco sincronizzata al tempo (ottavo puntato), condivisa dalle note dei tasti: fitto diventa un arpeggio. */
  let echo = null;
  function echoBus(c, bpm) {
    if (!echo) {
      const d = c.createDelay(2.0);
      const fb = c.createGain(); fb.gain.value = 0.38;
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2500;
      const wet = c.createGain(); wet.gain.value = 0.35;
      d.connect(lp).connect(fb).connect(d);
      d.connect(wet).connect(master);
      echo = { d, wet };
    }
    echo.d.delayTime.setTargetAtTime((60 / bpm) * 0.75, c.currentTime, 0.05);
    return echo.d;
  }
  /** Nota del tasto: pluck corto e brillante (sega + sinusoide, filtro che si chiude) con eco a tempo. */
  function keyTone(c, t, semi, vol = 0.22, bpm = 100) {
    const f = semiToFreq(semi);
    const g = c.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.004); g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    const filt = c.createBiquadFilter(); filt.type = 'lowpass'; filt.Q.value = 2;
    filt.frequency.setValueAtTime(Math.min(12000, f * 8), t); filt.frequency.exponentialRampToValueAtTime(Math.max(300, f * 1.5), t + 0.18);
    const o1 = c.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = f; const g1 = c.createGain(); g1.gain.value = 0.45;
    const o2 = c.createOscillator(); o2.type = 'sine'; o2.frequency.value = f; const g2 = c.createGain(); g2.gain.value = 0.6;
    o1.connect(g1).connect(filt); o2.connect(g2).connect(filt); filt.connect(g);
    g.connect(master); g.connect(echoBus(c, bpm));
    [o1, o2].forEach((o) => { o.start(t); o.stop(t + 0.3); });
  }

  // ---------- COMPOSIZIONE: il testo è la partitura ----------
  const CHARS_PER_BAR = 8;                       // 8 caratteri = una battuta (2 per battito)
  const MAJOR = [0, 2, 4, 5, 7, 9, 11];
  const NOTE_NAMES_IT = ['Do', 'Do#', 'Re', 'Re#', 'Mi', 'Fa', 'Fa#', 'Sol', 'Sol#', 'La', 'La#', 'Si'];
  const noteName = (semi) => NOTE_NAMES_IT[((semi % 12) + 12) % 12];
  const inScale = (s) => MAJOR.includes(((s % 12) + 12) % 12);
  const inChord = (s, c) => PROG[c].tones.map((t) => ((t % 12) + 12) % 12).includes(((s % 12) + 12) % 12);
  const chordForChar = (i) => Math.floor(i / CHARS_PER_BAR) % PROG.length;

  /**
   * Compone la melodia di un testo sul giro di accordi: un semitono per carattere (null = spazio),
   * nota dell'accordo sui tempi forti, note di passaggio della scala sui deboli, movimento per gradi vicini.
   * Deterministica (stesso testo = stessa melodia).
   */
  function composeFor(text) {
    const chars = Array.from(text);
    const rng = mulberry(hash(text));
    const LOW = -5, HIGH = 16; // Sol3 .. Mi5
    const chords = chars.map((_, i) => chordForChar(i));
    const semis = new Array(chars.length).fill(null);
    let prev = 4; // Mi4
    let lastIdx = -1;
    for (let i = 0; i < chars.length; i++) {
      if (chars[i] === ' ') continue;
      const c = chords[i];
      const posInBar = i % CHARS_PER_BAR;
      const strong = posInBar % 2 === 0;
      const cands = [];
      for (let s = Math.max(LOW, prev - 5); s <= Math.min(HIGH, prev + 5); s++) {
        if (!inScale(s)) continue;
        const chordTone = inChord(s, c);
        if (strong && !chordTone) continue;
        const dist = Math.abs(s - prev);
        let w = dist === 0 ? 0.6 : dist <= 2 ? 3 : dist <= 4 ? 1.5 : 0.6;
        if (!strong && chordTone) w *= 1.3;
        cands.push({ s, w });
      }
      let pickS = prev;
      if (cands.length) {
        const total = cands.reduce((a, x) => a + x.w, 0);
        let r = rng() * total;
        for (const x of cands) { r -= x.w; if (r <= 0) { pickS = x.s; break; } }
      }
      semis[i] = pickS; prev = pickS; lastIdx = i;
    }
    // chiusura: ultima nota su una nota dell'accordo finale, la più vicina
    if (lastIdx >= 0 && !inChord(semis[lastIdx], chords[lastIdx])) {
      const c = chords[lastIdx];
      for (let k = 1; k <= 4; k++) {
        if (inChord(semis[lastIdx] - k, c)) { semis[lastIdx] -= k; break; }
        if (inChord(semis[lastIdx] + k, c)) { semis[lastIdx] += k; break; }
      }
    }
    return { chords, semis, names: semis.map((s) => (s === null ? '' : noteName(s))) };
  }

  /** Anteprima di una composizione a un tempo dato: melodia + accordi + basso. Ritorna la durata in secondi. */
  function previewComposition(comp, bpm) {
    const c = ac();
    const s = 60 / bpm / 2; // un carattere = un ottavo
    const t0 = c.currentTime + 0.1;
    const K = groove.K();
    comp.semis.forEach((semi, i) => {
      const t = t0 + i * s;
      if (i % CHARS_PER_BAR === 0) {
        const chord = PROG[comp.chords[i]];
        if (K) { K.pad(t, chord, s * CHARS_PER_BAR, 0.06); K.bass(t, chord.root, s * 3, 0.16); K.bass(t + s * 4, chord.root, s * 3, 0.14); }
        else { padChord(c, t, chord, s * CHARS_PER_BAR, 0.06); bassNote(c, t, chord.root, s * 3, 0.16); bassNote(c, t + s * 4, chord.root, s * 3, 0.14); }
      }
      if (semi !== null) { if (K) K.key(t, semi, 0.22); else keyTone(c, t, semi, 0.22, bpm); }
    });
    return comp.semis.length * s;
  }

  const groove = {
    running: false, bpm: 60, origin: 0, nextStep: 0, nextTime: 0, timer: null, backing: 1, chord: 0, chordDirty: false,
    kit: null, kitOn: false,          // strumenti veri (band.js); se assenti si usano gli oscillatori
    K() { return this.kitOn && this.kit ? this.kit : null; },
    start(bpm) {
      const c = ac();
      this.stop();
      this.bpm = bpm; this.running = true;
      this.origin = c.currentTime + 0.1; this.nextStep = 0; this.nextTime = this.origin;
      this.timer = setInterval(() => this.schedule(), 25);
    },
    stop() { if (this.timer) clearInterval(this.timer); this.timer = null; this.running = false; },
    setBpm(bpm) {
      if (!this.running) { this.bpm = bpm; return; }
      // cambia tempo conservando la fase: la posizione frazionaria nel passo resta la stessa
      const c = ac();
      const now = c.currentTime;
      const sOld = 60 / this.bpm / 4;
      const p = (now - this.origin) / sOld;
      this.bpm = bpm;
      const s = 60 / bpm / 4;
      this.origin = now - p * s;
      this.nextTime = this.origin + this.nextStep * s;
    },
    // ----- "orecchie": la base segue il tempo delle dita -----
    auto: true, lastHit: null, ikis: [],
    resetFollow() { this.lastHit = null; this.ikis = []; },
    /** Da chiamare a ogni tasto giusto: stima il tempo dalle ultime battute e aggancia la fase della griglia. */
    followKeystroke() {
      const c = ac();
      const now = c.currentTime;
      if (this.lastHit !== null) {
        const iki = now - this.lastHit;
        if (iki > 0.06 && iki < 1.5) {        // ignora pause lunghe e doppi tocchi
          this.ikis.push(iki);
          if (this.ikis.length > 8) this.ikis.shift();
          if (this.auto && this.ikis.length >= 3) {
            const target = tempoFromIkis(this.ikis);
            const next = this.bpm + (target - this.bpm) * 0.25;   // inseguimento morbido
            if (Math.abs(next - this.bpm) >= 1) this.setBpm(Math.round(next));
          }
          if (this.running) {
            // aggancio di fase: la griglia scivola verso il momento in cui hai premuto
            const s = 60 / this.bpm / 4;
            const q = quantize(now, this.origin, this.bpm);
            this.origin += (now - q.time) * 0.35;
            this.nextTime = this.origin + this.nextStep * s;
          }
        }
      }
      this.lastHit = now;
    },
    style() { return this.bpm < 75 ? 'slow' : this.bpm < 95 ? 'mid' : 'fast'; },
    chordAtStep(step) { return Math.floor(((step % (STEPS_PER_BAR * PROG.length)) + STEPS_PER_BAR * PROG.length) % (STEPS_PER_BAR * PROG.length) / STEPS_PER_BAR); },
    schedule() {
      const c = ac();
      const s = 60 / this.bpm / 4;
      if (this.nextTime < c.currentTime - 0.05) {
        // siamo rimasti indietro (cambio tempo o scheda in pausa): salta avanti senza raffica di note
        this.nextStep = Math.ceil((c.currentTime - this.origin) / s);
        this.nextTime = this.origin + this.nextStep * s;
      }
      while (this.nextTime < c.currentTime + 0.12) {
        const step = this.nextStep, t = this.nextTime, inBar = step % STEPS_PER_BAR;
        // l'intensità richiesta entra in vigore solo a inizio battuta (come negli strati dei giochi)
        if (inBar === 0) this.level = this.targetLevel;
        const chord = PROG[this.chord];
        const v = this.backing;
        const L = this.level;
        if (v > 0) {
          const K = this.K();
          const doPad = (dur, vol) => (K ? K.pad(t, chord, dur, vol) : padChord(c, t, chord, dur, vol));
          const doBass = (semi, dur, vol) => (K ? K.bass(t, semi, dur, vol) : bassNote(c, t, semi, dur, vol));
          const doKick = (vol) => (K ? K.kick(t, vol) : kick(c, t, vol));
          const doSnare = (vol) => (K ? K.snare(t, vol) : noiseBurst(c, t, 0.12, vol, 1500));
          const doHat = (vol, open) => (K ? K.hat(t, vol, open) : noiseBurst(c, t, open ? 0.08 : 0.03, vol, 6000));
          // strato 0: accordi (sempre)
          if (inBar === 0 || (this.chordDirty && inBar % 4 === 0)) { doPad(s * (STEPS_PER_BAR - inBar), 0.06 * v); this.chordDirty = false; }
          // strato 1: basso
          if (L >= 1 && (inBar === 0 || inBar === 8)) doBass(chord.root, s * 6, 0.16 * v);
          if (L >= 2 && (inBar === 6 || inBar === 14)) doBass(chord.root + (inBar === 14 ? 7 : 0), s * 2, 0.12 * v);
          // strato 2: batteria leggera (hi-hat sugli ottavi, cassa sul 1)
          if (L >= 2 && inBar % 2 === 0) doHat((inBar % 4 === 0 ? 0.05 : 0.03) * v, false);
          if (L >= 2 && inBar === 0) doKick(0.25 * v);
          // strato 3: batteria piena (cassa 1 e 3, rullante 2 e 4, hat sui sedicesimi, apertura a fine battuta)
          if (L >= 3 && inBar === 8) doKick(0.3 * v);
          if (L >= 3 && (inBar === 4 || inBar === 12)) doSnare(0.12 * v);
          if (L >= 3 && inBar % 2 === 1) doHat(0.02 * v, inBar === 15);
        }
        // callback visiva sul battito (ogni 4 sedicesimi), anticipata al momento giusto
        if (inBar % 4 === 0 && this.onBeat) {
          const beat = inBar / 4;
          setTimeout(() => this.onBeat(beat, this.level), Math.max(0, (t - c.currentTime) * 1000));
        }
        this.nextStep++; this.nextTime += s;
      }
    },
    // ----- intensità (strati) -----
    level: 0, targetLevel: 0, onBeat: null,
    /** Livello richiesto 0..3 dalla velocità di digitazione rispetto al tempo (1 carattere = 1 ottavo = ritmo pieno). */
    setIntensityFromRate(charsPerSec, accuracyRecent = 100) {
      const expected = this.bpm / 30;
      const ratio = charsPerSec / expected;
      let L = ratio < 0.25 ? 0 : ratio < 0.55 ? 1 : ratio < 0.9 ? 2 : 3;
      if (accuracyRecent < 85) L = Math.min(L, 1);
      this.targetLevel = L;
      return L;
    },
    /** L'utente è entrato in una nuova battuta del testo: la base cambia accordo al prossimo battito. */
    setChord(idx) { if (idx !== this.chord) { this.chord = idx; this.chordDirty = true; } },
    /** Tasto giusto con nota già composta: aggancia alla griglia e suona quel semitono. */
    play(semi) {
      const c = ac();
      if (!this.running) this.start(this.bpm);
      const q = quantize(c.currentTime, this.origin, this.bpm);
      const t = Math.max(c.currentTime, q.time);
      const K = this.K();
      if (K) K.key(t, semi, 0.22); else keyTone(c, t, semi, 0.22, this.bpm);
    },
    /** Tasto giusto senza partitura: nota dell'accordo scelta dalla posizione del tasto. */
    trigger(colIndex, row) {
      const c = ac();
      if (!this.running) this.start(this.bpm);
      const q = quantize(c.currentTime, this.origin, this.bpm);
      const t = Math.max(c.currentTime, q.time);
      const idx = arpIndexFor(colIndex, row);
      const semi = chordArpeggio(this.chord)[idx];
      keyTone(c, t, semi);
      return idx;
    },
    breath() { const c = ac(); noiseBurst(c, c.currentTime, 0.05, 0.02, 3000); },
  };

  const api = { ctx: ac, groove, tempoFromIkis, composeFor, previewComposition, noteName, CHARS_PER_BAR, bpmFor, chordArpeggio, arpIndexFor, quantize, PROG, TUNES, tuneForText, noteSemi, semiToFreq, playSequence, note, noteDegree, stonatura, arpeggio, cadenza, toggleBackground, backgroundOn, degreeFor, degreeToFreq, PENTA, PAD_CHORDS, wordMelody, melodyForText, TONIC };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.DD = root.DD || {};
  root.DD.music = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
