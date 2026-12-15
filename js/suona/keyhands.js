/* Mani della prova "Suona": due sagome a pittogramma sotto lo spartito (fuori dalla tastiera) e, sulla tastiera,
 * un indicatore per ogni tasto da premere insieme (lettera, e Maiusc se serve) con una scia dal tasto di riposo del
 * dito al tasto da premere e ritorno. Niente dita disegnate sopra i tasti.
 * Chi chiama decide i tasti: una "pressione" è { id, finger } (id = carattere base del tasto o 'shiftL'/'shiftR').
 *  - suggest(presses, text): le dita da usare prendono il loro colore (fermo); il tasto lo accende chi chiama;
 *  - demo(ch, presses, o):   anteprima, dita colorate che premono, indicatori che vanno sul tasto e tornano;
 *  - tap(ch, presses):       nota suonata giusta, pressione breve, indicatore rapido e anello sul tasto.
 * Movimento ridotto: gli indicatori saltano senza scorrere, pressione e anello restano come segnale fermo.
 * Script classico: espone window.DDSuona.KeyHands.
 */
(function (root) {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  const MIRROR = { lp: 'rp', lr: 'rr', lm: 'rm', li: 'ri', 'th-l': 'th' };
  // mano sinistra vista dall'alto, dita in su: [dito, x base, y base, lunghezza, larghezza, inclinazione°]
  const FINGERS = [
    ['lp', 36, 74, 40, 14, -12], ['lr', 54, 65, 53, 15, -5], ['lm', 72, 62, 59, 15.5, 0], ['li', 90, 66, 53, 15, 6],
    ['th-l', 101, 110, 40, 17, 44],
  ];
  const PALM = 'M 28 82 C 27 65, 46 58, 66 58 C 86 58, 104 61, 106 79 C 108 101, 102 126, 96 148 L 42 148 C 34 126, 28 103, 28 82 Z';
  const VIEW_W = 300, VIEW_H = 152;
  const TRACERS = 2;                  // al massimo due tasti insieme: lettera + Maiusc
  const sideOf = (f) => (!f ? null : f === 'th' || f[0] === 'r' ? 'r' : 'l');
  const reduced = () => !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const fingerD = (len, w) => {
    const r = w * 0.44;
    return `M ${-w / 2} 6 L ${-r} ${-len + r} A ${r} ${r} 0 0 1 ${r} ${-len + r} L ${w / 2} 6 Z`;
  };

  class KeyHands {
    /**
     * @param {HTMLElement} handsBox contenitore delle sagome
     * @param {object} o
     * @param {HTMLElement} o.wrap contenitore posizionato della tastiera (qui sopra vanno gli indicatori)
     * @param {(id:string)=>HTMLElement|undefined} o.keyFor tasto a schermo per id
     * @param {(finger:string)=>string} o.homeFor id del tasto di riposo del dito
     * @param {HTMLElement} [o.label]
     * @param {Array} [o.log]
     * @param {()=>number|null} [o.clock] orologio audio, per i test di sincronia
     */
    constructor(handsBox, o) {
      this.box = handsBox;
      this.wrap = o.wrap;
      this.keyFor = o.keyFor;
      this.homeId = o.homeFor;
      this.label = o.label || null;
      this.log = o.log || [];
      this.clock = o.clock || (() => null);
      this._timers = [];
      this._raf = 0;
      this._suggested = { presses: null, text: '' };
      this._buildHands();
      this.tracers = [];
      for (let i = 0; i < TRACERS; i++) this.tracers.push(this._buildTracer());
      this.dotSvg = this.tracers[0].svg;
      if (root.ResizeObserver) new ResizeObserver(() => this.tracers.forEach((t) => this._place(t, t.pos))).observe(this.wrap);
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
      this.parts = {};
      this.handEls = {};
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
          el('path', { class: 'palm', d: PALM }, lg);
        }
      };
      hand('l'); hand('r');
      this.box.innerHTML = '';
      this.box.appendChild(svg);
      this.svg = svg;
    }
    _setFingers(cls, fingers) {
      for (const [id, ps] of Object.entries(this.parts)) for (const p of ps) p.classList.toggle(cls, fingers.includes(id));
    }
    /** La mano del dito principale si ingrandisce, l'altra resta indietro; nessun dito = mani alla pari. */
    _setHand(f) {
      const side = sideOf(f);
      for (const [k, g] of Object.entries(this.handEls)) {
        g.classList.toggle('active', k === side);
        g.classList.toggle('quiet', !!side && k !== side);
      }
      this.svg.dataset.active = side || '';
    }
    _setLabel(text, f, kind) {
      if (!this.label) return;
      this.label.textContent = f ? text : '';
      this.label.dataset.kind = f ? kind : '';
      if (f) this.label.dataset.finger = f; else delete this.label.dataset.finger;
    }

    // ---------- indicatori sulla tastiera ----------
    _buildTracer() {
      const svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('class', 'kbdot');
      svg.setAttribute('aria-hidden', 'true');
      const mk = (tag, cls) => { const e = document.createElementNS(NS, tag); e.setAttribute('class', cls); svg.appendChild(e); return e; };
      const trail = mk('line', 'kbdot-trail');
      const ring = mk('circle', 'kbdot-ring');
      const dot = mk('circle', 'kbdot-dot');
      this.wrap.appendChild(svg);
      return { svg, trail, ring, el: dot, pos: null, home: null, segs: [], gesture: null };
    }

    /** Punto dell'indicatore su un tasto: in basso, sotto la lettera. */
    pointFor(id, finger) {
      const el = this.keyFor(id);
      if (!el) return null;
      const w = this.wrap.getBoundingClientRect(), r = el.getBoundingClientRect();
      const fx = id === ' ' ? (finger === 'th-l' ? 0.3 : 0.7) : 0.5;
      return { x: r.left - w.left + r.width * fx, y: r.bottom - w.top - Math.max(6, r.height * 0.14) };
    }
    homeFor(f) { return this.pointFor(this.homeId(f), f); }

    _place(t, p) {
      t.pos = p;
      if (!p) return;
      const W = this.wrap.clientWidth, H = this.wrap.clientHeight;
      t.svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
      const r = Math.max(3.5, Math.min(5, W / 200));
      for (const c of [t.el, t.ring]) { c.setAttribute('cx', p.x); c.setAttribute('cy', p.y); }
      t.el.setAttribute('r', r);
      t.ring.setAttribute('r', r * 2.2);
      const h = t.home || p;
      t.trail.setAttribute('x1', h.x); t.trail.setAttribute('y1', h.y);
      t.trail.setAttribute('x2', p.x); t.trail.setAttribute('y2', p.y);
      t.trail.setAttribute('stroke-width', r * 1.5);
    }

    get _segs() { return this.tracers.flatMap((t) => t.segs); }

    _move(t, f, to, segs, kind) {
      t.gesture = kind;
      t.home = this.homeFor(f);
      t.svg.dataset.finger = f;
      this._place(t, t.home);
      let at = performance.now();
      t.segs = segs.map((s) => { const seg = { ...s, to: s.to === 'home' ? t.home : to, t0: at, from: null }; at += s.ms; return seg; });
      this._pulse(t.svg, 'on', segs.reduce((a, s) => a + s.ms, 0) + 60);
      if (!this._raf) this._raf = requestAnimationFrame(() => this._tick());
      this._tick(true);
    }

    _tick(sync) {
      if (!sync) this._raf = 0;
      const now = performance.now();
      const red = reduced();
      let busy = false;
      for (const t of this.tracers) {
        while (t.segs.length) {
          const s = t.segs[0];
          if (!s.from) s.from = { ...t.pos };
          const k = s.ms ? Math.min(1, (now - s.t0) / s.ms) : 1;
          const e = red ? 1 : 1 - Math.pow(1 - k, 3);
          this._place(t, { x: s.from.x + (s.to.x - s.from.x) * e, y: s.from.y + (s.to.y - s.from.y) * e });
          if (k < 1) break;
          this._place(t, { ...s.to });
          t.segs.shift();
          if (t.segs[0]) t.segs[0].from = { ...t.pos };
        }
        if (t.segs.length) busy = true;
      }
      if (busy && !this._raf) this._raf = requestAnimationFrame(() => this._tick());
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

    /** Pressioni in ordine: prima la lettera (indicatore principale), poi il modificatore. */
    _order(presses) {
      const main = presses.filter((p) => !/^shift/.test(p.id));
      const mods = presses.filter((p) => /^shift/.test(p.id));
      return [...main, ...mods].slice(0, TRACERS);
    }

    // ---------- segnali ----------
    suggest(presses, text = '') {
      this._suggested = { presses, text };
      const ps = presses ? this._order(presses) : [];
      this._setFingers('up', ps.map((p) => p.finger));
      this._setHand(ps[0] ? ps[0].finger : null);
      this._setLabel(text, ps[0] ? ps[0].finger : null, 'next');
    }

    /** Anteprima: le dita premono, gli indicatori vanno dal tasto di riposo al tasto e tornano; holdMs = tenuta. */
    demo(ch, presses, { holdMs = 240, text = '' } = {}) {
      const ps = this._order(presses || []);
      if (!ps.length) return;
      this._dropDemoMarks();               // il gesto nuovo sostituisce il precedente, mai due note insieme
      const logged = [];
      ps.forEach((p, i) => {
        const to = this.pointFor(p.id, p.finger);
        if (!to) return;
        const t = this.tracers[i];
        this._move(t, p.finger, to, [{ to, ms: 90 }, { to, ms: holdMs }, { to: 'home', ms: 150 }], 'demo');
        this._pulse(this.keyFor(p.id), 'is-demo', 90 + holdMs);
        logged.push({ to, home: t.home, finger: p.finger, id: p.id });
      });
      for (const p of this._parts(ps)) this._pulse(p, 'demo', 90 + holdMs + 60);
      this._setHand(ps[0].finger);
      this._setLabel(text, ps[0].finger, 'demo');
      if (logged.length) this.log.push({ kind: 'demo', ch, finger: logged[0].finger, fingers: logged.map((x) => x.finger), keys: logged.map((x) => x.id), t: performance.now(), at: this.clock(), to: logged[0].to, home: logged[0].home });
    }

    /** Nota suonata giusta: pressione breve, indicatori rapidi, anello sul tasto (anche per lo Spazio). */
    tap(ch, presses) {
      const ps = this._order(presses || []);
      if (!ps.length) return;
      const logged = [];
      ps.forEach((p, i) => {
        const to = this.pointFor(p.id, p.finger);
        if (!to) return;
        const t = this.tracers[i];
        this._move(t, p.finger, to, [{ to, ms: 45 }, { to, ms: 70 }, { to: 'home', ms: 120 }], 'tap');
        logged.push({ to, home: t.home, finger: p.finger });
      });
      for (const p of this._parts(ps)) this._pulse(p, 'tap', 240);
      this._pulse(this.tracers[0].ring, 'hit', 460);
      if (logged.length) this.log.push({ kind: 'tap', ch, finger: logged[0].finger, fingers: logged.map((x) => x.finger), t: performance.now(), at: this.clock(), to: logged[0].to, home: logged[0].home });
    }
    _parts(ps) { return ps.flatMap((p) => this.parts[p.finger] || []); }

    /** Posizione attuale dell'indicatore principale (coordinate del contenitore della tastiera). */
    dotPos() { const p = this.tracers[0].pos; return p ? { ...p } : null; }

    _dropDemoMarks() {
      this._timers = this._timers.filter(({ node, cls, t }) => {
        if (cls !== 'demo' && cls !== 'is-demo') return true;
        clearTimeout(t); node.classList.remove(cls);
        return false;
      });
    }
    _stopTracer(t) {
      t.segs = [];
      this._timers = this._timers.filter(({ node, cls, t: id }) => {
        if (node !== t.svg || cls !== 'on') return true;
        clearTimeout(id); node.classList.remove(cls);
        return false;
      });
      t.svg.classList.remove('on');
      t.gesture = null;
    }

    clearDemo() {
      this._dropDemoMarks();
      for (const t of this.tracers) if (t.gesture === 'demo') this._stopTracer(t);
      if (this.label && this.label.dataset.kind === 'demo') this._setLabel('', null, '');
      this.suggest(this._suggested.presses, this._suggested.text);
    }

    clearFx() {
      for (const { node, cls, t } of this._timers) { clearTimeout(t); node.classList.remove(cls); }
      this._timers = [];
      for (const t of this.tracers) { t.segs = []; t.svg.classList.remove('on'); t.gesture = null; }
      if (this.label && this.label.dataset.kind === 'demo') this._setLabel('', null, '');
      this.suggest(this._suggested.presses, this._suggested.text);
    }
  }

  root.DDSuona = Object.assign(root.DDSuona || {}, { KeyHands });
})(typeof globalThis !== 'undefined' ? globalThis : this);
