/* Pianoforte campionato per la prova "Suona": Salamander Grand Piano (Yamaha C5, Alexander Holm, CC BY 3.0).
 * Quattro campioni locali in samples/ (Fa#3, Do4, Re#4, Fa#4); ogni nota usa il campione più vicino
 * con playbackRate. Funziona con AudioContext e OfflineAudioContext: lo stesso codice suona nella pagina
 * e produce il render dei test. Nessuna rete esterna: i file si leggono dalla stessa origine.
 *
 * Fraseggio e code:
 *  - l'intensità arriva da fuori (DDSuona.expression), uguale in anteprima e mentre si scrive;
 *  - ogni nota nuova smorza in fretta quelle precedenti (niente pedale): niente cumulo di code,
 *    e due note uguali di seguito (Mi Mi) non si sommano;
 *  - una nota dura quanto la sua durata scritta, poi si spegne: se si esita non resta e non arriva altro suono;
 *  - massimo VOICES voci, catena con compressore morbido: niente saturazione nelle raffiche.
 * Espone window.DDSuona.Piano.
 */
(function (root) {
  'use strict';
  const SAMPLES = [
    { name: 'Fs3', midi: 54 }, { name: 'C4', midi: 60 }, { name: 'Ds4', midi: 63 }, { name: 'Fs4', midi: 66 },
  ];
  const VOICES = 6;
  const DAMP = 0.09;      // secondi: smorzamento della nota precedente quando ne arriva una nuova
  const RELEASE = 0.32;   // secondi: coda alla fine della durata scritta
  const ATTACK = 0.004;
  const LEVEL = 2.4;      // guadagno d'uscita: picco del brano intorno a 0,5 (misurato con il render dei test)

  function nearestSample(midi) {
    let best = SAMPLES[0];
    for (const s of SAMPLES) if (Math.abs(s.midi - midi) < Math.abs(best.midi - midi)) best = s;
    return best;
  }

  class Piano {
    /** @param {BaseAudioContext} ctx */
    constructor(ctx, { base = 'samples/' } = {}) {
      this.ctx = ctx;
      this.base = base;
      this.buffers = {};
      this.status = 'idle';      // idle | loading | ready | missing
      this.missing = [];
      this.voices = [];
      this.log = [];
      this.muted = false;
      this.out = ctx.createGain();
      this.out.gain.value = LEVEL;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -8; comp.knee.value = 10; comp.ratio.value = 3; comp.attack.value = 0.004; comp.release.value = 0.2;
      this.limiter = comp;
      this.out.connect(comp).connect(ctx.destination);
    }

    get now() { return this.ctx.currentTime; }

    /** Scarica e decodifica i campioni; risolve con lo stato finale ('ready' o 'missing'). */
    async load(fetchImpl = (u) => fetch(u)) {
      this.status = 'loading';
      await Promise.all(SAMPLES.map(async (s) => {
        try {
          const res = await fetchImpl(this.base + s.name + '.mp3');
          if (!res.ok) throw new Error(String(res.status));
          const data = await res.arrayBuffer();
          this.buffers[s.name] = await this.ctx.decodeAudioData(data);
        } catch (e) {
          this.missing.push(s.name);
        }
      }));
      this.status = this.missing.length ? 'missing' : 'ready';
      return this.status;
    }

    setMuted(m) {
      this.muted = m;
      const t = this.now;
      this.out.gain.cancelScheduledValues(t);
      this.out.gain.setValueAtTime(this.out.gain.value, t);
      this.out.gain.linearRampToValueAtTime(m ? 0 : LEVEL, t + 0.03);
    }

    /** Smorza una voce dal tempo t. Se la voce deve ancora partire, non partirà mai. */
    _damp(v, t, len = DAMP) {
      if (v.end <= t) return;
      if (v.start >= t) {                       // nota futura (anteprima in calendario): annullata
        try { v.src.stop(); } catch (e) { /* già fermata */ }
        v.end = v.start; v.damped = true; v.cancelled = true;
        return;
      }
      v.gain.gain.cancelScheduledValues(t);
      v.gain.gain.setTargetAtTime(0.0001, t, len / 4);
      try { v.src.stop(t + len + 0.05); } catch (e) { /* già fermata */ }
      v.end = t + len;
      v.damped = true;
    }

    /** Voci che suonano (anche solo in parte) all'istante t. */
    _sounding(t) { return this.voices.filter((v) => !v.cancelled && v.start <= t + 1e-6 && v.end > t); }

    /**
     * Suona una nota. when: istante sul clock del contesto (default: subito). dur: durata scritta in secondi.
     * Restituisce l'evento registrato. Il campione mancante non toglie la nota dal registro (status dice cosa manca).
     */
    play(midi, { when = null, vel = 0.55, dur = 0.8, sustain = false } = {}) {
      const s = nearestSample(midi);
      // pianoforte incompleto = muto ovunque (anteprima e digitazione), mai una nota sì e una no
      const buf = this.status === 'ready' ? this.buffers[s.name] : null;
      const t = when === null ? this.now : Math.max(when, this.now);
      // la nota nuova toglie spazio a quelle che suonano in quel momento: legato morbido, niente code sommate
      const sounding = this._sounding(t);
      for (const v of sounding) this._damp(v, t);
      const live = sounding.filter((v) => v.end > t);
      while (live.length >= VOICES) this._damp(live.shift(), t, 0.03);
      const rate = Math.pow(2, (midi - s.midi) / 12);
      const ev = { type: 'note', midi, when: t, vel, dur, sample: s.name, rate, muted: this.muted, silent: !buf };
      if (sustain) ev.sustain = true;
      this.log.push(ev);
      if (!buf) return ev;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = rate;
      const g = this.ctx.createGain();
      const peak = 0.12 + 0.75 * vel * vel;          // curva morbida: gli accenti si sentono senza strappi
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(peak, t + ATTACK);
      g.gain.setTargetAtTime(peak * 0.55, t + ATTACK, 0.6);   // il suono del piano cala da solo
      // modalità pianista: il suono resta finché il tasto è giù (release), `dur` è solo il tetto
      const hold = sustain ? Math.max(0.12, dur) : Math.max(0.12, dur * 0.92);
      g.gain.setTargetAtTime(0.0001, t + hold, RELEASE / 4);
      src.connect(g).connect(this.out);
      src.start(t);
      const end = t + hold + RELEASE;
      src.stop(end + 0.05);
      // ogni sorgente resta nel registro finché non è davvero finita: così stop e pausa raggiungono anche le future
      const v = { src, gain: g, midi, start: t, end };
      this.voices.push(v);
      src.onended = () => { if (sustain) delete ev.voice; const i = this.voices.indexOf(v); if (i >= 0) this.voices.splice(i, 1); try { g.disconnect(); } catch (e) { /* già staccato */ } };
      ev.peak = peak;
      // solo le note tenute (modalità pianista) sanno la loro voce, e solo finché suona: il registro non trattiene nodi audio
      if (sustain) Object.defineProperty(ev, 'voice', { value: v, configurable: true });
      return ev;
    }

    /** Tasto rilasciato (modalità pianista): la nota tenuta si spegne con un rilascio morbido. */
    release(ev, len = RELEASE) {
      const v = ev && ev.voice;
      if (!v || v.damped || v.cancelled) return false;
      const t = this.now;
      if (v.end <= t) return false;
      this._damp(v, t, len);
      this.log.push({ type: 'release', midi: v.midi, when: t });
      return true;
    }

    /** Spegne tutto in fretta (stop, pausa, interruzione dell'anteprima), comprese le note in calendario. */
    silence(len = 0.05) {
      const t = this.now;
      for (const v of this.voices) this._damp(v, t, len);
      this.log.push({ type: 'silence', when: t });
    }

    /** Sorgenti ancora registrate (non finite), comprese quelle future. */
    pendingSources() { return this.voices.filter((v) => !v.cancelled && v.end > this.now).length; }
    activeVoices(at = this.now) { return this._sounding(at).length; }
    /** Voci che suonano piene (non in smorzamento): con il legato senza pedale è al massimo una. */
    fullVoices(at = this.now) { return this._sounding(at).filter((v) => !v.damped).length; }

    /**
     * Mette in calendario le note di un'anteprima (eventi di DDSuona.schedule) a partire da t0.
     * Usato sia dall'anteprima nella pagina sia dal render offline dei test.
     */
    scheduleEvents(events, t0) {
      return events.map((e) => this.play(e.midi, { when: t0 + e.t, vel: e.vel, dur: e.dur }));
    }
  }

  /**
   * Render offline con lo stesso Piano, gli stessi campioni e lo stesso calendario della pagina.
   * events: [{ midi, t, vel, dur }] (t in secondi dal primo evento); start: secondi di silenzio iniziale.
   * Restituisce { sampleRate, data (Float32Array mono), notes:[{midi,time}], peak, log, status }.
   */
  async function renderEvents(events, { sampleRate = 44100, start = 0.1, tail = 2, base = 'samples/', fetchImpl, stopAt = null } = {}) {
    const last = events.reduce((m, e) => Math.max(m, e.t + e.dur), 0);
    const len = Math.ceil((start + last + tail) * sampleRate);
    const off = new OfflineAudioContext(1, len, sampleRate);
    const p = new Piano(off, { base });
    const status = await p.load(fetchImpl);
    p.scheduleEvents(events, start);
    // stopAt: a quell'istante si chiama silence(), come il pulsante Ferma (verifica delle note già in calendario)
    if (stopAt !== null) off.suspend(stopAt).then(() => { p.silence(); off.resume(); });
    const buf = await off.startRendering();
    const data = buf.getChannelData(0);
    let peak = 0;
    for (let i = 0; i < data.length; i++) { const v = Math.abs(data[i]); if (v > peak) peak = v; }
    const notes = p.log.filter((e) => e.type === 'note').map((e) => ({ midi: e.midi, time: Math.round(e.when * 1e6) / 1e6 }));
    return { sampleRate, data, notes, peak, log: p.log, status };
  }

  const api = { Piano, SAMPLES, nearestSample, VOICES, renderEvents };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.DDSuona = Object.assign(root.DDSuona || {}, api);
})(typeof globalThis !== 'undefined' ? globalThis : this);
