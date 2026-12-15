/* Mani della prova "Suona": due sagome a pittogramma sotto la riga del testo (fuori dalla tastiera) e,
 * sulla tastiera, un solo indicatore piccolo che va dal tasto base del dito alla destinazione e torna.
 * Stessa interfaccia delle mani del laboratorio (js/lab/hands.js): suggest, demo, tap, clearDemo, clearFx.
 *  - suggest(ch): il dito della prossima lettera prende il suo colore (fermo); il tasto lo accende chi chiama;
 *  - demo(ch):    anteprima, il dito colorato preme leggermente e l'indicatore va sul tasto e torna;
 *  - tap(ch):     nota suonata giusta, pressione breve del dito, indicatore rapido e anello sul tasto.
 * Sagome: palmo e dita disegnati come forme curve unite da un unico contorno (prima tutti i contorni, poi tutti
 * i riempimenti), proporzioni di una mano vera, pollici inclinati. La mano che deve suonare si ingrandisce
 * (solo trasformazione, nessun salto del layout); le dita non si allungano mai.
 * Movimento ridotto: l'indicatore salta senza scorrere, pressione e anello restano come segnale fermo.
 * Script classico: espone window.DDSuona.KeyHands.
 */
(function (root) {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  const HOME = { lp: 'a', lr: 's', lm: 'd', li: 'f', ri: 'j', rm: 'k', rr: 'l', rp: 'ò', th: ' ', 'th-l': ' ' };
  const MIRROR = { lp: 'rp', lr: 'rr', lm: 'rm', li: 'ri', 'th-l': 'th' };
  // mano sinistra vista dall'alto, dita in su: [dito, x base, y base, lunghezza, larghezza, inclinazione°]
  // Proporzioni di una mano vera: il medio è lungo circa quanto il palmo è largo, il mignolo arriva all'ultima
  // falange dell'anulare, il pollice parte basso e di lato. Le dita non si allungano mai: premono e basta.
  const FINGERS = [
    ['lp', 36, 74, 40, 14, -12], ['lr', 54, 65, 53, 15, -5], ['lm', 72, 62, 59, 15.5, 0], ['li', 90, 66, 53, 15, 6],
    ['th-l', 101, 110, 40, 17, 44],
  ];
  const PALM = 'M 28 82 C 27 65, 46 58, 66 58 C 86 58, 104 61, 106 79 C 108 101, 102 126, 96 148 L 42 148 C 34 126, 28 103, 28 82 Z';
  const VIEW_W = 300, VIEW_H = 152;
  const sideOf = (f) => (!f ? null : f === 'th' || f[0] === 'r' ? 'r' : 'l');
  const reduced = () => !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const fingerD = (len, w) => {
    const r = w * 0.44;
    return `M ${-w / 2} 6 L ${-r} ${-len + r} A ${r} ${r} 0 0 1 ${r} ${-len + r} L ${w / 2} 6 Z`;
  };

  class KeyHands {
    /**
     * @param {HTMLElement} handsBox contenitore delle sagome (sotto il testo, fuori dalla tastiera)
     * @param {object} o
     * @param {HTMLElement} o.wrap contenitore posizionato della tastiera (qui sopra va l'indicatore)
     * @param {(ch:string)=>HTMLElement|undefined} o.keyFor tasto a schermo ('ò' = riposo del mignolo destro)
     * @param {(ch:string)=>string|null} o.fingerOf
     * @param {Record<string,string>} o.fingerNames
     * @param {HTMLElement} [o.label]
     * @param {Array} [o.log]
     * @param {()=>number|null} [o.clock] orologio audio, per i test di sincronia
     */
    constructor(handsBox, o) {
      this.box = handsBox;
      this.wrap = o.wrap;
      this.keyFor = o.keyFor;
      this.fingerOf = o.fingerOf;
      this.names = o.fingerNames;
      this.label = o.label || null;
      this.log = o.log || [];
      this.clock = o.clock || (() => null);
      this._timers = [];
      this._raf = 0;
      this._segs = [];
      this._suggested = null;
      this._buildHands();
      this._buildDot();
      if (root.ResizeObserver) new ResizeObserver(() => this._place(this.dot.pos)).observe(this.wrap);
    }

    // ---------- sagome ----------
    _buildHands() {
      const svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('class', 'picto');
      svg.setAttribute('viewBox', `0 0 ${VIEW_W} ${VIEW_H}`);
      svg.setAttribute('aria-hidden', 'true');
      const el = (tag, attrs, parent) => {
        const e = document.createElementNS(NS, tag);
        for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
        parent.appendChild(e);
        return e;
      };
      this.parts = {};      // dito -> elementi (contorno + riempimento) da accendere insieme
      this.handEls = {};    // 'l' | 'r' -> gruppo della mano (si ingrandisce quella che deve suonare)
      const hand = (side) => {
        const m = el('g', side === 'r' ? { transform: `translate(${VIEW_W} 0) scale(-1 1)` } : {}, svg);
        const g = el('g', { class: 'hand ' + (side === 'r' ? 'right' : 'left') }, m);
        this.handEls[side] = g;
        for (const layer of ['outline', 'fill']) {
          const lg = el('g', { class: layer }, g);
          for (const [f, x, y, len, w, ang] of FINGERS) {
            const id = side === 'l' ? f : MIRROR[f];
            const fg = el('g', { transform: `translate(${x} ${y}) rotate(${ang})` }, lg);
            const p = el('path', { class: 'digit', d: fingerD(len, w) }, fg);
            p.dataset.finger = id;
            (this.parts[id] = this.parts[id] || []).push(p);
          }
          // il palmo copre la base delle dita: si colora solo la parte libera del dito
          el('path', { class: 'palm', d: PALM }, lg);
        }
      };
      hand('l'); hand('r');
      this.box.innerHTML = '';
      this.box.appendChild(svg);
      this.svg = svg;
    }

    _setFinger(f, cls, on) { for (const p of this.parts[f] || []) p.classList.toggle(cls, on); }
    /** La mano del dito indicato si ingrandisce, l'altra resta indietro; nessun dito = mani alla pari. */
    _setHand(f) {
      const side = sideOf(f);
      for (const [k, g] of Object.entries(this.handEls)) {
        g.classList.toggle('active', k === side);
        g.classList.toggle('quiet', !!side && k !== side);
      }
      this.svg.dataset.active = side || '';
    }
    _setLabel(ch, f, kind) {
      if (!this.label) return;
      this.label.textContent = f ? this._text(ch, f) : '';
      this.label.dataset.kind = f ? kind : '';
      if (f) this.label.dataset.finger = f; else delete this.label.dataset.finger;
    }

    // ---------- indicatore sulla tastiera ----------
    _buildDot() {
      const svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('class', 'kbdot');
      svg.setAttribute('aria-hidden', 'true');
      const ring = document.createElementNS(NS, 'circle');
      ring.setAttribute('class', 'kbdot-ring');
      const dot = document.createElementNS(NS, 'circle');
      dot.setAttribute('class', 'kbdot-dot');
      svg.append(ring, dot);
      this.wrap.appendChild(svg);
      this.dotSvg = svg;
      this.dot = { el: dot, ring, pos: null };
    }

    /** Punto dell'indicatore su un tasto: in basso, sotto la lettera (le lettere stanno in alto nel tasto). */
    pointFor(ch, finger = this.fingerOf(ch)) {
      const el = this.keyFor(ch);
      if (!el) return null;
      const w = this.wrap.getBoundingClientRect(), r = el.getBoundingClientRect();
      const fx = ch === ' ' ? (finger === 'th-l' ? 0.3 : 0.7) : 0.5;
      return { x: r.left - w.left + r.width * fx, y: r.bottom - w.top - Math.max(6, r.height * 0.14) };
    }
    homeFor(f) { return this.pointFor(HOME[f], f); }

    _place(p) {
      this.dot.pos = p;
      if (!p) return;
      const W = this.wrap.clientWidth, H = this.wrap.clientHeight;
      this.dotSvg.setAttribute('viewBox', `0 0 ${W} ${H}`);
      const r = Math.max(3.5, Math.min(5, W / 200));
      for (const c of [this.dot.el, this.dot.ring]) { c.setAttribute('cx', p.x); c.setAttribute('cy', p.y); }
      this.dot.el.setAttribute('r', r);
      this.dot.ring.setAttribute('r', r * 2.2);
    }

    _move(f, segs, kind) {
      this._gesture = kind;
      const home = this.homeFor(f);
      this.dotSvg.dataset.finger = f;
      this._place(home);
      const now = performance.now();
      let t = now;
      this._segs = segs.map((s) => { const seg = { ...s, t0: t, from: null }; t += s.ms; return seg; });
      this._pulse(this.dotSvg, 'on', segs.reduce((a, s) => a + s.ms, 0) + 60);
      if (!this._raf) this._raf = requestAnimationFrame(() => this._tick());
      this._tick(true);
    }

    _tick(sync) {
      if (!sync) this._raf = 0;
      const now = performance.now();
      const red = reduced();
      while (this._segs.length) {
        const s = this._segs[0];
        if (!s.from) s.from = { ...this.dot.pos };
        const k = s.ms ? Math.min(1, (now - s.t0) / s.ms) : 1;
        const e = red ? 1 : 1 - Math.pow(1 - k, 3);
        this._place({ x: s.from.x + (s.to.x - s.from.x) * e, y: s.from.y + (s.to.y - s.from.y) * e });
        if (k < 1) break;
        this._place({ ...s.to });
        this._segs.shift();
        if (this._segs[0]) { this._segs[0].from = { ...this.dot.pos }; }
      }
      if (this._segs.length && !this._raf) this._raf = requestAnimationFrame(() => this._tick());
    }

    _pulse(node, cls, ms) {
      if (!node) return;
      const prev = this._timers.find((e) => e.node === node && e.cls === cls);
      if (prev) { clearTimeout(prev.t); this._timers.splice(this._timers.indexOf(prev), 1); }
      node.classList.remove(cls);
      void node.getBoundingClientRect();
      node.classList.add(cls);
      const e = { node, cls };
      e.t = setTimeout(() => { node.classList.remove(cls); const i = this._timers.indexOf(e); if (i >= 0) this._timers.splice(i, 1); }, ms);
      this._timers.push(e);
    }
    _pulseFinger(f, cls, ms) { for (const p of this.parts[f] || []) this._pulse(p, cls, ms); }

    _text(ch, f) { return `${ch === ' ' ? 'Spazio' : '«' + ch + '»'}: ${this.names[f]}`; }

    // ---------- segnali ----------
    suggest(ch) {
      this._suggested = ch;
      const f = ch ? this.fingerOf(ch) : null;
      for (const id of Object.keys(this.parts)) this._setFinger(id, 'up', id === f);
      this._setHand(f);
      this._setLabel(ch, f, 'next');
    }

    /** Anteprima: il dito preme, l'indicatore va dal tasto base al tasto della nota, resta holdMs, torna. */
    demo(ch, { holdMs = 240, withKey = true } = {}) {
      const f = this.fingerOf(ch);
      if (!f || !this.parts[f]) return;
      const to = this.pointFor(ch, f), home = this.homeFor(f);
      if (!to || !home) return;
      this._dropDemoMarks();                 // note veloci: il gesto nuovo sostituisce il precedente, mai due dita insieme
      this._move(f, [{ to, ms: 90 }, { to, ms: holdMs }, { to: home, ms: 150 }], 'demo');
      this._pulseFinger(f, 'demo', 90 + holdMs + 60);
      if (withKey) this._pulse(this.keyFor(ch), 'is-demo', 90 + holdMs);
      this._setHand(f);
      this._setLabel(ch, f, 'demo');
      this.log.push({ kind: 'demo', ch, finger: f, t: performance.now(), at: this.clock(), to, home });
    }

    /** Nota suonata giusta: pressione breve, indicatore rapido, anello sul tasto (anche per lo Spazio). */
    tap(ch) {
      const f = this.fingerOf(ch);
      if (!f || !this.parts[f]) return;
      const to = this.pointFor(ch, f), home = this.homeFor(f);
      if (!to || !home) return;
      this._move(f, [{ to, ms: 45 }, { to, ms: 70 }, { to: home, ms: 120 }], 'tap');
      this._pulseFinger(f, 'tap', 240);
      this._pulse(this.dot.ring, 'hit', 460);
      this.log.push({ kind: 'tap', ch, finger: f, t: performance.now(), at: this.clock(), to, home });
    }

    /** Posizione attuale dell'indicatore (coordinate del contenitore della tastiera). */
    dotPos() { return this.dot.pos ? { ...this.dot.pos } : null; }

    _dropDemoMarks() {
      this._timers = this._timers.filter(({ node, cls, t }) => {
        if (cls !== 'demo' && cls !== 'is-demo') return true;
        clearTimeout(t); node.classList.remove(cls);
        return false;
      });
    }

    clearDemo() {
      this._dropDemoMarks();
      // l'indicatore si ferma se il gesto in corso è dell'anteprima, anche mentre torna al tasto base
      if (this._gesture === 'demo') {
        this._segs = [];
        this._timers = this._timers.filter(({ node, cls, t }) => {
          if (node !== this.dotSvg || cls !== 'on') return true;
          clearTimeout(t); node.classList.remove(cls);
          return false;
        });
        this.dotSvg.classList.remove('on');
        this._gesture = null;
      }
      if (this.label && this.label.dataset.kind === 'demo') this._setLabel(null, null, '');
      this.suggest(this._suggested);
    }

    clearFx() {
      for (const { node, cls, t } of this._timers) { clearTimeout(t); node.classList.remove(cls); }
      this._timers = [];
      this._segs = [];
      this.dotSvg.classList.remove('on');
      if (this.label && this.label.dataset.kind === 'demo') this._setLabel(null, null, '');
      this.suggest(this._suggested);
    }
  }

  root.DDSuona = Object.assign(root.DDSuona || {}, { KeyHands, HOME_KEYS: HOME });
})(typeof globalThis !== 'undefined' ? globalThis : this);
