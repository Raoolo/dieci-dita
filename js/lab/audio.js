/* Laboratorio "Duetto": suono generato con WebAudio, senza file né rete.
 * Voce morbida a martelletto (inviluppo con attacco breve e decadimento esponenziale),
 * riverbero generato in memoria, stonatura come "tocco" sordo, accompagnamento del Concerto
 * con scheduler a lookahead, bordone per l'Improvvisazione.
 * Ogni evento finisce in `log` (tipo, nota, istante, inviluppo): i test lo usano per la verifica strutturale.
 * Accetta un contesto esterno (anche OfflineAudioContext) per il rendering di prova.
 */
(function (root) {
  'use strict';
  const core = root.DDLab || (typeof require === 'function' ? require('./core.js') : {});
  const hz = (midi) => 440 * Math.pow(2, (midi - 69) / 12);
  const MASTER = 0.85;

  class LabAudio {
    constructor({ context = null } = {}) {
      this.ctx = context;
      this.muted = false;
      this.log = [];
      this.master = null;
      this._phrase = null;
      this._backing = null;
      this._drone = null;
    }

    get available() { return !!(this.ctx || root.AudioContext || root.webkitAudioContext); }

    /** Crea il contesto al primo gesto dell'utente. Ritorna false se il browser non ha WebAudio. */
    ensure() {
      if (!this.ctx) {
        const AC = root.AudioContext || root.webkitAudioContext;
        if (!AC) return false;
        try { this.ctx = new AC({ latencyHint: 'interactive' }); } catch (e) { return false; }
      }
      if (!this.master) this._build();
      const offline = typeof this.ctx.startRendering === 'function';
      if (!offline && this.ctx.state === 'suspended' && !this._suspended) this.ctx.resume();
      return true;
    }

    _build() {
      const c = this.ctx;
      this.master = c.createGain();
      this.master.gain.value = this.muted ? 0 : MASTER;
      const comp = c.createDynamicsCompressor();
      comp.threshold.value = -16; comp.knee.value = 12; comp.ratio.value = 4;
      comp.attack.value = 0.004; comp.release.value = 0.2;
      this.master.connect(comp).connect(c.destination);
      this._verbBuf = this._impulse(2.2);
      this._buildBus();
      this._noise = this._noiseBuffer(1);
    }

    /** Bus delle voci (secco + riverbero). Sostituirlo zittisce subito tutte le voci ancora in coda. */
    _buildBus() {
      const c = this.ctx;
      this.bus = c.createGain();
      this.bus.connect(this.master);
      const verb = c.createConvolver();
      verb.buffer = this._verbBuf;
      const wet = c.createGain();
      wet.gain.value = 0.24;
      this.bus.connect(verb).connect(wet).connect(this.master);
      this._busParts = [this.bus, verb, wet];
    }

    _impulse(seconds) {
      const c = this.ctx; const len = Math.floor(c.sampleRate * seconds);
      const buf = c.createBuffer(2, len, c.sampleRate);
      let seed = 7;
      const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 * 2 - 1; };
      for (let ch = 0; ch < 2; ch++) {
        const d = buf.getChannelData(ch);
        for (let i = 0; i < len; i++) d[i] = rnd() * Math.pow(1 - i / len, 3.2);
      }
      return buf;
    }

    _noiseBuffer(seconds) {
      const c = this.ctx; const len = Math.floor(c.sampleRate * seconds);
      const buf = c.createBuffer(1, len, c.sampleRate);
      const d = buf.getChannelData(0);
      let seed = 3;
      for (let i = 0; i < len; i++) { seed = (seed * 16807) % 2147483647; d[i] = seed / 2147483647 * 2 - 1; }
      return buf;
    }

    get now() { return this.ctx ? this.ctx.currentTime : 0; }

    /** Voce a martelletto. row 0 = fila sopra (più brillante), 2 = fila sotto (più calda). */
    voice(midi, when, { vel = 0.6, dur = 1.3, row = 1, out = null, tag = 'note' } = {}) {
      if (!this.master) return null;
      const c = this.ctx; const f = hz(midi);
      const peak = vel * 0.3;
      const attack = 0.008;
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, when);
      g.gain.linearRampToValueAtTime(peak, when + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass'; lp.Q.value = 0.6;
      lp.frequency.setValueAtTime(Math.min(f * 9, 9000), when);
      lp.frequency.exponentialRampToValueAtTime(Math.max(f * 2.5, 300), when + 0.45);
      g.connect(lp).connect(out || this.bus);
      const bright = [0.28, 0.18, 0.1][row ?? 1] ?? 0.18;
      const parts = [['sine', 1, 1], ['triangle', 1.003, 0.35], ['sine', 2, bright], ['sine', 3.01, bright * 0.3]];
      const oscs = parts.map(([type, mul, gain]) => {
        const o = c.createOscillator(); o.type = type; o.frequency.value = f * mul;
        const og = c.createGain(); og.gain.value = gain;
        o.connect(og).connect(g); o.start(when); o.stop(when + dur + 0.05);
        return o;
      });
      this.log.push({ type: tag, midi, when, vel, peak, attack, dur, row });
      return { gain: g, oscs };
    }

    /** Nota immediata di un tasto giusto. */
    note(midi, opts = {}) {
      if (!this.ensure()) return null;
      return this.voice(midi, this.now + 0.004, opts);
    }

    /** Stonatura: tocco sordo e basso, mai stridente. */
    error() {
      if (!this.ensure()) return;
      const c = this.ctx; const t = this.now + 0.004;
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.2, t + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
      const o = c.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(80, t + 0.18);
      o.connect(g).connect(this.master); o.start(t); o.stop(t + 0.22);
      this._noiseHit(t, { type: 'bandpass', freq: 700, gain: 0.05, len: 0.05, out: this.master });
      this.log.push({ type: 'error', when: t, peak: 0.2, attack: 0.005, dur: 0.2 });
    }

    /** Spazio: una spazzolata leggera. */
    brush() {
      if (!this.ensure()) return;
      const t = this.now + 0.004;
      this._noiseHit(t, { type: 'highpass', freq: 3500, gain: 0.05, len: 0.09 });
      this.log.push({ type: 'brush', when: t, peak: 0.05, attack: 0.004, dur: 0.09 });
    }

    _noiseHit(t, { type, freq, gain, len, out = null }) {
      const c = this.ctx;
      const src = c.createBufferSource(); src.buffer = this._noise;
      const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = freq;
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(gain, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + len);
      src.connect(fl).connect(g).connect(out || this.bus);
      src.start(t, Math.random() * 0.5); src.stop(t + len + 0.02);
    }

    // ---------- Duetto: frase da ascoltare ----------
    /** Suona la frase; onNote(i) arriva in sincronia con ogni nota, onEnd alla fine. */
    playPhrase(phrase, { onNote = () => {}, onEnd = () => {} } = {}) {
      this.cancelPhrase();
      const ok = this.ensure();
      const out = ok ? this.ctx.createGain() : null;
      if (out) out.connect(this.bus);
      const t0 = ok ? this.now + 0.08 : 0;
      const timers = [];
      phrase.notes.forEach((n, i) => {
        if (out) this.voice(n.midi, t0 + n.t, { vel: 0.55, dur: n.dur + 0.9, row: core.rowOf ? core.rowOf(n.ch) : 1, out, tag: 'call' });
        timers.push(setTimeout(() => onNote(i), 80 + n.t * 1000));
      });
      const p = { out, timers, ended: false };
      timers.push(setTimeout(() => { p.ended = true; if (this._phrase === p) this._phrase = null; onEnd(); }, 80 + phrase.duration * 1000));
      this._phrase = p;
      return p;
    }

    cancelPhrase() {
      const p = this._phrase; if (!p) return;
      this._phrase = null;
      p.timers.forEach(clearTimeout);
      if (p.out && this.ctx) {
        const t = this.now;
        p.out.gain.setValueAtTime(p.out.gain.value, t);
        p.out.gain.linearRampToValueAtTime(0, t + 0.06);
        setTimeout(() => { try { p.out.disconnect(); } catch (e) { /* già staccato */ } }, 200);
      }
    }

    get phrasePlaying() { return !!this._phrase; }

    // ---------- Concerto: accompagnamento ----------
    startBacking(bpm = core.CONCERT_BPM) {
      this.stopBacking();
      if (!this.ensure()) return;
      const c = this.ctx;
      const out = c.createGain();
      out.gain.value = 0;
      out.gain.setTargetAtTime(1, this.now, 0.3);
      out.connect(this.bus);
      const beat = 60 / bpm;
      this._backing = { out, beat, t0: this.now + 0.12, next: 0, timer: null };
      const tick = () => this.scheduleBackingUntil(this.now + 0.25);
      tick();
      this._backing.timer = setInterval(tick, 50);
    }

    /** Programma gli ottavi della base fino all'istante `until` (usato dallo scheduler e dai test offline). */
    scheduleBackingUntil(until) {
      const b = this._backing; if (!b) return;
      const eighth = b.beat / 2;
      while (b.t0 + b.next * eighth < until) {
        const i = b.next++;
        const t = b.t0 + i * eighth;
        const bar = Math.floor(i / 8);
        const chord = core.chordAt(bar);
        if (i % 8 === 0) {
          for (const pc of chord.pcs) {
            const midi = 60 + ((pc - 0 + 12) % 12) - (pc > 7 ? 12 : 0);
            this._pad(midi, t, b.beat * 4, b.out);
          }
          this.voice(36 + chord.root, t, { vel: 0.5, dur: b.beat * 1.8, row: 2, out: b.out, tag: 'bass' });
        } else if (i % 8 === 4) {
          this.voice(43 + chord.root - (chord.root > 4 ? 12 : 0), t, { vel: 0.32, dur: b.beat * 1.5, row: 2, out: b.out, tag: 'bass' });
        }
        const accent = i % 2 === 0 ? 0.035 : 0.02;
        this._noiseHit(t, { type: 'highpass', freq: 6000, gain: accent, len: 0.05, out: b.out });
        this.log.push({ type: 'tick', when: t, bar });
      }
    }

    _pad(midi, when, dur, out) {
      const c = this.ctx;
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, when);
      g.gain.linearRampToValueAtTime(0.035, when + 0.25);
      g.gain.setValueAtTime(0.035, when + dur - 0.3);
      g.gain.linearRampToValueAtTime(0.0001, when + dur + 0.1);
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1200;
      g.connect(lp).connect(out);
      for (const det of [-4, 4]) {
        const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = hz(midi); o.detune.value = det;
        o.connect(g); o.start(when); o.stop(when + dur + 0.15);
      }
      this.log.push({ type: 'pad', midi, when, dur, peak: 0.035, attack: 0.25 });
    }

    /** Battuta in corso della base (0 se la base è spenta). */
    currentBar() {
      const b = this._backing; if (!b) return 0;
      return Math.max(0, Math.floor((this.now - b.t0) / (b.beat * 4)));
    }

    stopBacking() {
      const b = this._backing; if (!b) return;
      this._backing = null;
      clearInterval(b.timer);
      if (this.ctx) {
        b.out.gain.cancelScheduledValues(this.now);
        b.out.gain.setTargetAtTime(0, this.now, 0.08);
        setTimeout(() => { try { b.out.disconnect(); } catch (e) { /* già staccato */ } }, 800);
      }
    }

    get backingOn() { return !!this._backing; }

    // ---------- Improvvisazione: bordone ----------
    startDrone() {
      this.stopDrone();
      if (!this.ensure()) return;
      const c = this.ctx; const t = this.now;
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.06, t + 1.2);
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420;
      g.connect(lp).connect(this.bus);
      const oscs = [[36, 'triangle', 1], [43, 'sine', 0.6], [48, 'sine', 0.25]].map(([m, type, v]) => {
        const o = c.createOscillator(); o.type = type; o.frequency.value = hz(m);
        const og = c.createGain(); og.gain.value = v; o.connect(og).connect(g); o.start(t);
        return o;
      });
      this._drone = { g, oscs };
      this.log.push({ type: 'drone', when: t, midi: 36 });
    }

    stopDrone() {
      const d = this._drone; if (!d) return;
      this._drone = null;
      const t = this.now;
      d.g.gain.cancelScheduledValues(t);
      d.g.gain.setValueAtTime(d.g.gain.value, t);
      d.g.gain.linearRampToValueAtTime(0.0001, t + 0.4);
      d.oscs.forEach((o) => o.stop(t + 0.45));
    }

    get droneOn() { return !!this._drone; }

    // ---------- Controlli ----------
    setMuted(m) {
      this.muted = !!m;
      if (this.master) this.master.gain.setTargetAtTime(this.muted ? 0 : MASTER, this.now, 0.03);
    }

    suspend() { this._suspended = true; if (this.ctx && this.ctx.suspend && this.ctx.state === 'running') return this.ctx.suspend(); }
    resume() { this._suspended = false; if (this.ctx && this.ctx.resume && this.ctx.state === 'suspended') return this.ctx.resume(); }

    stopAll() { this.cancelPhrase(); this.stopBacking(); this.stopDrone(); }

    /** Arresto netto (Ferma, cambio modalità, nuovo studio): stacca tutte le voci residue, anche
     *  quelle programmate mentre il contesto era sospeso, così la ripresa del contesto resta muta. */
    hardStop() {
      this.stopAll();
      if (!this.master) return;
      for (const n of this._busParts) { try { n.disconnect(); } catch (e) { /* già staccato */ } }
      this._buildBus();
      this.log.push({ type: 'hardstop', when: this.now });
    }
  }

  const api = { LabAudio, hz };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.DDLab = Object.assign(root.DDLab || {}, api);
})(typeof globalThis !== 'undefined' ? globalThis : this);
