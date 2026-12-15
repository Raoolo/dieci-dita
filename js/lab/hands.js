/* Mani disegnate (SVG) con tre segnali distinti, riusabili da più pagine:
 *  - suggest(ch): il dito della prossima lettera resta alzato e colorato (fermo);
 *  - demo(ch):    esempio da ascoltare, il dito colorato scende e preme (con il tasto) a ogni nota;
 *  - tap(ch):     riscontro della nota suonata giusta, tocco breve con un'onda sulla punta.
 * Lo Spazio si suona con un solo pollice (il destro). Con movimento ridotto il CSS mostra un segnale statico.
 * Ogni gesto mostrato finisce in `log` ({ kind, ch, finger, t }), per i test.
 * Script classico: espone window.DDLab.Hands (richiede core.js prima).
 */
(function (root) {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  // [dito, x, altezza] della mano sinistra; la destra è speculare
  const FINGERS_L = [['lp', 30, 46], ['lr', 60, 60], ['lm', 90, 68], ['li', 120, 62]];
  const MIRROR = { lp: 'rp', lr: 'rr', lm: 'rm', li: 'ri' };
  const DEMO_MS = 300;   // meno del passo tra due note della frase: le note ripetute si vedono ripremere
  const TAP_MS = 220;
  const RING_MS = 460;

  class Hands {
    /**
     * @param {SVGElement} svg       contenitore (viewBox 0 0 440 120)
     * @param {object} o
     * @param {(ch:string)=>string|null} o.fingerOf
     * @param {Record<string,string>} o.fingerNames
     * @param {HTMLElement} [o.label] riga con il nome del dito
     * @param {(ch:string)=>HTMLElement|undefined} [o.keyFor] tasto a schermo per il carattere
     * @param {Array} [o.log]
     */
    constructor(svg, o) {
      this.svg = svg;
      this.fingerOf = o.fingerOf;
      this.names = o.fingerNames;
      this.label = o.label || null;
      this.keyFor = o.keyFor || (() => undefined);
      this.log = o.log || [];
      this.clock = o.clock || (() => null);   // orologio audio, per verificare la sincronia con le note
      this.digits = {};
      this.rings = {};
      this._timers = [];   // { node, cls, t }: un timer per nodo e per segnale
      this._build();
    }

    _build() {
      const svg = this.svg;
      svg.innerHTML = '';
      const el = (tag, attrs, parent = svg) => {
        const e = document.createElementNS(NS, tag);
        for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
        parent.appendChild(e);
        return e;
      };
      const finger = (id, x, y, w, h, extra = '') => {
        const g = el('g', { class: 'digit' + extra });
        g.dataset.finger = id;
        el('rect', { class: 'shape', x, y, width: w, height: h, rx: w / 2 }, g);
        el('rect', { class: 'nail', x: x + w * 0.25, y: y + 5, width: w * 0.5, height: 8, rx: 3 }, g);
        const ring = el('circle', { class: 'ring', cx: x + w / 2, cy: y + w / 2, r: w * 0.62 });
        ring.dataset.finger = id;
        if (!extra.includes('idle')) { this.digits[id] = g; this.rings[id] = ring; }
      };
      for (const side of ['l', 'r']) {
        const mx = (x, w) => (side === 'l' ? x : 440 - x - w);
        el('rect', { class: 'palm', x: mx(26, 128), y: 76, width: 128, height: 40, rx: 18 });
        for (const [f, x, h] of FINGERS_L) finger(side === 'l' ? f : MIRROR[f], mx(x, 26), 80 - h, 26, h + 10);
        // un solo pollice suona lo Spazio: il destro; il sinistro resta a riposo
        finger(side === 'r' ? 'th' : 'th-l', mx(156, 24), 64, 24, 48, side === 'r' ? ' thumb' : ' thumb idle');
      }
    }

    _pulse(node, cls, ms) {
      if (!node) return;
      const prev = this._timers.find((e) => e.node === node && e.cls === cls);
      if (prev) { clearTimeout(prev.t); this._timers.splice(this._timers.indexOf(prev), 1); }
      node.classList.remove(cls);
      void node.getBoundingClientRect();   // riparte l'animazione anche sulla stessa nota
      node.classList.add(cls);
      const e = { node, cls };
      e.t = setTimeout(() => { node.classList.remove(cls); const i = this._timers.indexOf(e); if (i >= 0) this._timers.splice(i, 1); }, ms);
      this._timers.push(e);
    }

    _text(ch, f) { return `${ch === ' ' ? 'Spazio' : '«' + ch + '»'}: ${this.names[f]}`; }

    /** Dito alzato e fermo per la prossima lettera (null = nessuno). */
    suggest(ch) {
      const f = ch ? this.fingerOf(ch) : null;
      for (const [id, g] of Object.entries(this.digits)) g.classList.toggle('up', id === f);
      if (this.label) {
        this.label.textContent = f ? this._text(ch, f) : '';
        this.label.dataset.kind = f ? 'next' : '';
        this.label.dataset.finger = f || '';
      }
    }

    /** Esempio: il dito preme in sincrono con la nota; withKey accende anche il tasto. */
    demo(ch, { withKey = true } = {}) {
      const f = this.fingerOf(ch);
      if (!f) return;
      for (const g of Object.values(this.digits)) g.classList.remove('up');
      this._pulse(this.digits[f], 'demo', DEMO_MS);
      if (withKey) this._pulse(this.keyFor(ch), 'is-demo', DEMO_MS);
      if (this.label) {
        this.label.textContent = this._text(ch, f);
        this.label.dataset.kind = 'demo';
        this.label.dataset.finger = f;
      }
      this.log.push({ kind: 'demo', ch, finger: f, t: performance.now(), at: this.clock() });
    }

    /** Riscontro della nota suonata giusta. */
    tap(ch) {
      const f = this.fingerOf(ch);
      if (!f) return;
      this._pulse(this.digits[f], 'tap', TAP_MS);
      this._pulse(this.rings[f], 'on', RING_MS);
      this.log.push({ kind: 'tap', ch, finger: f, t: performance.now(), at: this.clock() });
    }

    /** Spegne solo l'esempio (dito che preme, tasto, nome): i riscontri delle note suonate restano visibili. */
    clearDemo() {
      this._timers = this._timers.filter(({ node, cls, t }) => {
        if (cls !== 'demo' && cls !== 'is-demo') return true;
        clearTimeout(t); node.classList.remove(cls);
        return false;
      });
      if (this.label && this.label.dataset.kind === 'demo') { this.label.textContent = ''; this.label.dataset.kind = ''; }
    }

    /** Spegne esempi e riscontri in corso (pausa, stop, interruzione, cambio modalità). */
    clearFx() {
      for (const { node, cls, t } of this._timers) { clearTimeout(t); node.classList.remove(cls); }
      this._timers = [];
      if (this.label && this.label.dataset.kind === 'demo') { this.label.textContent = ''; this.label.dataset.kind = ''; }
    }
  }

  const ns = root.DDLab || (root.DDLab = {});
  ns.Hands = Hands;
  if (typeof module !== 'undefined' && module.exports) module.exports = { Hands };
})(typeof window !== 'undefined' ? window : globalThis);
