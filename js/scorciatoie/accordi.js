/* Accordi delle scorciatoie sul pianoforte di Suona (js/suona/piano.js, stessi campioni e stessa uscita).
 * Piano.play suona una nota alla volta (legato senza pedale): qui servono più note insieme, quindi le voci si creano
 * direttamente sui campioni già caricati da Piano, senza toccare piano.js.
 *  - bass(midi): il modificatore tenuto suona il basso finché non arriva l'accordo o lo si rilascia (releaseBass)
 *  - chord(notes): basso + triade, appena arpeggiata; tense = settima diminuita (livello Attenzione)
 * Tutto finisce nel registro `log` anche senza campioni o con il suono spento (per i test).
 * Espone window.DDSc.Accordi.
 */
(function (root) {
  'use strict';
  const LEVEL_DUR = 1.5;
  class Accordi {
    constructor() {
      this.ctx = null; this.piano = null; this.log = []; this.muted = false; this.held = null; this.status = 'idle';
    }
    /** Contesto audio al primo gesto (clic o tasto): i browser non suonano prima. */
    ensure() {
      const P = root.DDSuona && root.DDSuona.Piano;
      const AC = root.AudioContext || root.webkitAudioContext;
      if (!this.ctx && P && AC) {
        try {
          this.ctx = new AC();
          this.piano = new P(this.ctx);
          this.piano.setMuted(this.muted);
          this.status = 'loading';
          this.piano.load().then((s) => { this.status = s; });
        } catch (e) { this.ctx = null; this.status = 'missing'; }
      }
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    }
    setMuted(m) { this.muted = !!m; if (this.piano) this.piano.setMuted(this.muted); }
    _voice(midi, t, vel, dur) {
      const p = this.piano;
      if (!p || p.status !== 'ready') return null;
      const s = root.DDSuona.nearestSample(midi);
      const buf = p.buffers[s.name];
      if (!buf) return null;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = Math.pow(2, (midi - s.midi) / 12);
      const g = this.ctx.createGain();
      const peak = (0.1 + 0.6 * vel * vel) * 0.55;          // quattro voci insieme: ognuna più piano di una nota sola
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(peak, t + 0.005);
      g.gain.setTargetAtTime(peak * 0.5, t + 0.005, 0.7);
      g.gain.setTargetAtTime(0.0001, t + dur, 0.09);
      src.connect(g).connect(p.out);
      src.start(t);
      src.stop(t + dur + 0.5);
      src.onended = () => { try { g.disconnect(); } catch (e) { /* già staccato */ } };
      return { src, g };
    }
    _now() { return this.ctx ? this.ctx.currentTime : 0; }
    /** Basso tenuto: un modificatore giù. Un solo basso alla volta. */
    bass(midi) {
      this.ensure();
      if (this.held && this.held.midi === midi) return;
      this.releaseBass();
      const t = this._now();
      const v = this._voice(midi, t, 0.42, 4);
      this.held = { midi, v };
      this.log.push({ type: 'bass', midi, when: t, muted: this.muted });
    }
    releaseBass() {
      const h = this.held;
      this.held = null;
      if (!h) return;
      if (h.v) { const t = this._now(); h.v.g.gain.cancelScheduledValues(t); h.v.g.gain.setTargetAtTime(0.0001, t, 0.05); }
      this.log.push({ type: 'bass-off', midi: h.midi, when: this._now() });
    }
    /** Accordo pieno: il basso già tenuto continua, le altre note entrano appena arpeggiate. */
    chord(notes, { tense = false, vel = 0.6 } = {}) {
      this.ensure();
      const t = this._now();
      const keepBass = this.held && this.held.midi === notes[0];
      notes.forEach((m, i) => { if (!(i === 0 && keepBass)) this._voice(m, t + i * 0.014, i === 0 ? vel * 0.8 : vel, LEVEL_DUR); });
      if (this.held) {
        const h = this.held; this.held = null;
        if (h.v) h.v.g.gain.setTargetAtTime(0.0001, t + LEVEL_DUR, 0.09);
      }
      this.log.push({ type: 'chord', notes: notes.slice(), tense, when: t, muted: this.muted });
    }
    silence() { this.releaseBass(); if (this.piano) this.piano.silence(); }
  }
  root.DDSc = Object.assign(root.DDSc || {}, { Accordi });
})(typeof globalThis !== 'undefined' ? globalThis : this);
