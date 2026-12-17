/* Scorciatoie: logica pura (nessun DOM), richiedibile da Node. Espone window.DDSc.
 *  - piattaforma: detectPlatform(navigator) → 'pc' | 'mac'
 *  - combinazioni: comboFor, combosFor, label, eventCombo, matches, isAltGr, isShortcutLike, shouldPrevent
 *  - dita e tasti: keyCode, modCode, fingersFor (chi preme cosa: mignolo su Ctrl, pollice su Alt e Cmd)
 *  - formato (js/formati.js): parts, label, fingersFor, fingerText e simMatch accettano la geometria del formato scelto;
 *    un tasto che quel formato non ha (F4 o le frecce sul 60%, Home sul 65%) diventa Fn + un altro tasto (fnSub).
 *    I passi dal vivo non cambiano: Fn lo gestisce la tastiera, al browser arriva il tasto vero.
 *  - musica: chordFor (ogni scorciatoia del giro è un accordo; il livello Attenzione suona una dissonanza che si risolve)
 *  - giro e riepilogo: giro, Session, summaryText
 *  - progressi: emptyStore, cleanStore, recordRun (chiave dieciDita.scorciatoie.v1, scritta dalla UI)
 */
(function (root) {
  'use strict';
  const DATA = (root.DDSc && root.DDSc.SHORTCUTS) ? root.DDSc : require('./data.js');
  const KB = (root.DD && root.DD.LAYOUTS) ? root.DD : require('../layouts.js');
  const FMT = (root.DD && root.DD.Formati) ? root.DD.Formati : require('../formati.js');
  const { SHORTCUTS, LEVELS } = DATA;
  const BY_ID = Object.fromEntries(SHORTCUTS.map((s) => [s.id, s]));
  const LEVEL_BY_ID = Object.fromEntries(LEVELS.map((l) => [l.id, l]));
  const MODS = ['Control', 'Alt', 'Shift', 'Meta'];
  const MOD_KEYS = new Set(['Control', 'Alt', 'Shift', 'Meta', 'AltGraph', 'OS', 'CapsLock', 'Fn', 'Hyper', 'Super']);
  const NAV = new Set(['Home', 'End', 'PageUp', 'PageDown', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']);

  // ---------- piattaforma ----------
  /** 'mac' su macOS, iPadOS e iOS; 'pc' altrimenti (Windows, Linux, ChromeOS). */
  function detectPlatform(nav) {
    if (!nav) return 'pc';
    const p = (nav.userAgentData && nav.userAgentData.platform) || nav.platform || '';
    if (/mac|iphone|ipad|ipod/i.test(p)) return 'mac';
    if (!p && /Macintosh|Mac OS X/.test(nav.userAgent || '')) return 'mac';
    return 'pc';
  }

  // ---------- combinazioni ----------
  const byIdOf = (id) => BY_ID[id] || null;
  function comboFor(sc, platform) { return (sc && sc.combo && sc.combo[platform]) || null; }
  /** Combinazione principale e varianti accettate per quel sistema. */
  function combosFor(sc, platform) {
    const main = comboFor(sc, platform);
    if (!main) return [];
    return [main, ...((sc.alt && sc.alt[platform]) || [])];
  }
  const sortMods = (mods) => MODS.filter((m) => mods.includes(m));

  /** Nome del tasto dell'evento: lettere minuscole, 'Space' per la barra, nomi per gli altri tasti. */
  function normKey(e) {
    let k = e.key;
    if (k === ' ' || k === 'Spacebar') return 'Space';
    if (k === 'Esc') return 'Escape';
    if (k === 'Left' || k === 'Right' || k === 'Up' || k === 'Down') return 'Arrow' + k;
    if (typeof k === 'string' && k.length === 1) {
      // Opzione (Mac) cambia la lettera in un simbolo: si ripiega sul tasto fisico
      if (e.altKey && e.code && /^Key[A-Z]$/.test(e.code) && !/[a-z]/i.test(k)) return e.code.slice(3).toLowerCase();
      if (e.altKey && e.code && /^Digit\d$/.test(e.code) && !/\d/.test(k)) return e.code.slice(5);
      return k.toLowerCase();
    }
    if ((k === 'Unidentified' || k === 'Dead') && e.code && /^Key[A-Z]$/.test(e.code)) return e.code.slice(3).toLowerCase();
    return k;
  }
  /** AltGr: su Linux arriva come AltGraph, su Windows come Ctrl+Alt. Nessuna scorciatoia usa Ctrl+Alt (né Ctrl+Opzione
   * sul Mac): si ignora su tutti e due i sistemi. */
  function isAltGr(e) {
    const ag = typeof e.getModifierState === 'function' && e.getModifierState('AltGraph');
    return !!ag || !!(e.ctrlKey && e.altKey);
  }
  /** Mac: Opzione (con o senza Maiusc) su un tasto che scrive un simbolo o un accento è scrittura, non una scorciatoia.
   * Restano combinazioni Opzione + frecce, Backspace e gli altri tasti con nome, e tutto ciò che ha anche cmd o control. */
  function isOptionTyping(e, platform) {
    if (platform !== 'mac' || !e.altKey || e.metaKey || e.ctrlKey) return false;
    return e.key === 'Dead' || (typeof e.key === 'string' && e.key.length === 1);
  }
  /** Combinazione premuta { mods, key }, o null se è solo un modificatore, AltGr o scrittura con Opzione. */
  function eventCombo(e, platform = 'pc') {
    if (!e || MOD_KEYS.has(e.key) || e.key === 'Dead' && !e.code) return null;
    if (isAltGr(e, platform) || isOptionTyping(e, platform)) return null;
    const mods = [];
    if (e.ctrlKey) mods.push('Control');
    if (e.altKey) mods.push('Alt');
    if (e.shiftKey) mods.push('Shift');
    if (e.metaKey) mods.push('Meta');
    return { mods, key: normKey(e) };
  }
  function sameCombo(a, b) {
    if (!a || !b || a.key !== b.key) return false;
    const x = sortMods(a.mods), y = sortMods(b.mods);
    return x.length === y.length && x.every((m, i) => m === y[i]);
  }
  /** L'evento suona proprio questa scorciatoia (insieme esatto dei modificatori, o una variante accettata)? */
  function matches(e, sc, platform) {
    const got = eventCombo(e, platform);
    return !!got && combosFor(sc, platform).some((c) => sameCombo(c, got));
  }
  /** Un tasto che conta come tentativo di scorciatoia (le lettere scritte normalmente non contano mai). */
  function isShortcutLike(e, platform = 'pc') {
    const got = eventCombo(e, platform);
    if (!got) return false;
    if (got.mods.some((m) => m !== 'Shift')) return true;
    return NAV.has(got.key) || /^F\d{1,2}$/.test(got.key);
  }
  /** Scorciatoia del catalogo che corrisponde all'evento (se c'è). */
  function findShortcut(e, platform) { return SHORTCUTS.find((s) => matches(e, s, platform)) || null; }
  /**
   * Come si esercita davvero una scorciatoia: il suo `practice`, salvo quando il sistema scelto non è quello del
   * computer (`detected`). Allora diventa solo simulata ogni combinazione con un modificatore diverso da Maiusc o
   * con un tasto che l'altra tastiera può non avere: Mac scelto su un PC vuol dire che cmd + L è Win + L (blocca il
   * computer) e Opzione + ← è Alt + ← (Indietro, si lascia la pagina); PC scelto su un Mac vuol dire che Ctrl + frecce
   * cambiano spazio e Home/Fine spesso mancano. Dal vivo resta solo ciò che è uguale su entrambi (Maiusc + →).
   */
  const CROSS_UNSAFE_KEY = /^(Home|End|PageUp|PageDown|Insert|Delete|F\d+)$/;
  function practiceFor(sc, platform, detected) {
    if (!sc) return null;
    if (sc.practice === 'sim') return 'sim';
    if (detected && detected !== platform && combosFor(sc, platform)
      .some((c) => c.mods.some((m) => m !== 'Shift') || CROSS_UNSAFE_KEY.test(c.key))) return 'sim';
    return sc.practice;
  }
  /** Il sistema scelto non è quello del computer (cambia qualcosa negli esercizi dal vivo). */
  function mismatch(platform, detected) { return !!detected && detected !== platform; }
  /**
   * La pagina ferma il tasto? Solo le scorciatoie del browser che si esercitano dal vivo ('live': cerca, salva,
   * stampa…), e solo mentre si sta esercitando un passo dal vivo. Mai la scrittura normale, mai le scorciatoie del
   * campo (copia, incolla, annulla, frecce: le deve fare il browser), mai quelle solo simulate.
   */
  function shouldPrevent(e, step, platform, detected) {
    if (!step || step.practice === 'sim') return false;
    const sc = findShortcut(e, platform);
    return !!sc && practiceFor(sc, platform, detected) === 'live';
  }
  /** Testo che può cambiare col sistema: stringa, o { pc, mac }. */
  function textFor(obj, field, platform) {
    const v = obj && obj[field];
    if (v && typeof v === 'object') return v[platform] || v.pc || '';
    return v || '';
  }

  // ---------- etichette ----------
  const KEY_LABEL = { ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Home: 'Home', End: 'Fine', Backspace: 'Backspace',
    Tab: 'Tab', Escape: 'Esc', Space: 'Spazio', PageUp: 'Pag ↑', PageDown: 'Pag ↓', Delete: 'Canc', Enter: 'Invio' };
  const MOD_ORDER = { pc: ['Control', 'Meta', 'Alt', 'Shift'], mac: ['Meta', 'Control', 'Alt', 'Shift'] };
  const MOD_NAME = { pc: { Control: 'Ctrl', Meta: 'Win', Alt: 'Alt', Shift: 'Maiusc' },
    mac: { Control: 'control', Meta: 'cmd', Alt: 'option', Shift: 'maiusc' } };
  const MOD_SYMBOL = { Control: '⌃', Meta: '⌘', Alt: '⌥', Shift: '⇧' };
  function keyLabel(key) { return KEY_LABEL[key] || (key.length === 1 ? key.toUpperCase() : key); }
  /**
   * Parti della combinazione da mostrare: [{ kind: 'mod'|'key', text, symbol? }]. Con la geometria del formato (`geo`),
   * un tasto assente diventa Fn + il tasto che lo sostituisce: { kind: 'key', text: 'J', stands: '←' }.
   */
  function parts(combo, platform, geo = null, layoutId = null) {
    if (!combo) return [];
    const mods = MOD_ORDER[platform].filter((m) => combo.mods.includes(m));
    const out = mods.map((m) => ({ kind: 'mod', mod: m, text: MOD_NAME[platform][m], symbol: platform === 'mac' ? MOD_SYMBOL[m] : '' }));
    const sub = fnSub(combo, geo, layoutId);
    if (sub) {
      out.push({ kind: 'mod', mod: 'Fn', text: platform === 'mac' ? 'fn' : 'Fn', symbol: '', fn: true });
      out.push({ kind: 'key', key: combo.key, text: FMT.keyName(geo, sub.via), stands: keyLabel(combo.key) });
      return out;
    }
    return [...out, { kind: 'key', key: combo.key, text: keyLabel(combo.key) }];
  }
  /** «Ctrl + Maiusc + T», «cmd + Q», «Ctrl + Fn + J». */
  function label(combo, platform, geo = null, layoutId = null) { return parts(combo, platform, geo, layoutId).map((p) => p.text).join(' + '); }
  /** Il tasto finale manca sul formato: { code (quello che manca), via (codice del tasto da premere con Fn) }, o null. */
  function fnSub(combo, geo, layoutId = null) {
    if (!combo || !geo) return null;
    const info = keyInfo(combo.key, layoutId || geo.layoutId);
    if (!info) return null;
    const r = FMT.fnFor(geo, info.code);
    return r ? { code: info.code, via: r.via } : null;
  }
  /** Riga di spiegazione per il tasto assente (vuota se il formato ha tutti i tasti della combinazione). */
  function fnNote(combo, geo, layoutId = null) {
    const sub = fnSub(combo, geo, layoutId);
    return sub ? FMT.fnText(geo, sub.code) : '';
  }

  // ---------- tasti e dita ----------
  const MOD_CODE = { Control: 'ControlLeft', Alt: 'AltLeft', Shift: 'ShiftLeft', Meta: 'MetaLeft' };
  const NAMED = { Backspace: ['Backspace', 'rp'], Tab: ['Tab', 'lp'], Enter: ['Enter', 'rp'], Space: ['Space', 'th'] };
  function layoutOf(id) { return KB.LAYOUTS[id] || KB.LAYOUTS.it; }
  function extraKey(code) {
    const X = KB.EXTRA_KEYS;
    const all = [...X.fn, ...X.nav.flat(), ...X.arrows.flat().filter(Boolean)];
    return all.find((k) => k.code === code) || null;
  }
  /** Tasto fisico e dito per il tasto finale della combinazione, sul layout scelto. */
  function keyInfo(key, layoutId) {
    if (NAMED[key]) return { code: NAMED[key][0], finger: NAMED[key][1] };
    const ex = extraKey(key);
    if (ex) return { code: ex.code, finger: ex.f };
    const lay = layoutOf(layoutId);
    for (let r = 0; r < lay.rows.length; r++) {
      for (let c = 0; c < lay.rows[r].length; c++) {
        const k = lay.rows[r][c];
        if (!k.mod && (k.k === key || (k.s === key && !/[a-z]/.test(key)))) return { code: KB.codeAt(lay, r, c), finger: k.f, shifted: k.k !== key };
      }
    }
    return null;
  }
  function keyCode(key, layoutId) { const i = keyInfo(key, layoutId); return i ? i.code : null; }
  function modCode(mod) { return MOD_CODE[mod]; }
  /** Il tasto si può suonare su quel layout? (lo zoom + su US è = con Maiusc: si accetta la variante) */
  function playable(sc, platform, layoutId) { const c = comboFor(sc, platform); return !!c && !!keyInfo(c.key, layoutId); }

  const INWARD = { l: ['lp', 'lr', 'lm', 'li'], r: ['rp', 'rr', 'rm', 'ri'] };
  /**
   * Chi preme cosa. Modificatori con la mano sinistra (la destra spesso tiene il mouse): Ctrl e control col mignolo,
   * Alt, Win e cmd col pollice, option con l'anulare, Maiusc col mignolo o, se è già su Ctrl, con l'anulare.
   * Il tasto finale usa il suo dito; se quel dito è già su un modificatore passa al dito vicino verso il centro.
   * Ogni voce: { code, finger (come js/layouts.js, pollice = 'th'), f3 (dito delle mani 3D: lp…rp, lt, rt), role }.
   */
  function fingersFor(combo, platform, layoutId, geo = null) {
    if (!combo) return [];
    const used = new Set();
    const out = [];
    const take = (f3) => { used.add(f3); return f3; };
    const free = (side, from) => {
      const row = INWARD[side];
      for (let i = Math.max(0, row.indexOf(from)); i < row.length; i++) if (!used.has(row[i])) return row[i];
      return row[row.length - 1];
    };
    for (const m of MOD_ORDER[platform].filter((x) => combo.mods.includes(x)).sort((a, b) => (a === 'Shift') - (b === 'Shift'))) {
      let f3;
      if (m === 'Control') f3 = take(used.has('lp') ? free('l', 'lp') : 'lp');
      else if (m === 'Meta') f3 = take('lt');
      else if (m === 'Alt') f3 = take(platform === 'mac' ? free('l', 'lr') : (used.has('lt') ? free('l', 'lr') : 'lt'));
      else f3 = take(free('l', 'lp'));
      out.push({ code: MOD_CODE[m], mod: m, finger: f3[1] === 't' ? 'th' : f3, f3, role: 'mod' });
    }
    let info = keyInfo(combo.key, layoutId);
    const sub = fnSub(combo, geo, layoutId);
    if (sub) {
      // Fn: col pollice o il mignolo del suo lato (Fn a sinistra sulle tastiere Mac complete); il tasto con il suo dito
      const fn = geo.at('Fn');
      const side = fn.x + fn.w / 2 < 7.5 ? 'l' : 'r';
      let f3 = fn.f === 'th' ? side + 't' : fn.f;
      if (used.has(f3)) f3 = free(side, f3[1] === 't' ? side + 'p' : f3);
      take(f3);
      out.push({ code: 'Fn', mod: 'Fn', finger: f3[1] === 't' ? 'th' : f3, f3, role: 'mod' });
      const v = geo.at(sub.via);
      info = { code: sub.via, finger: v.f };
    } else if (info && geo && geo.at(info.code)) {
      // il dito del formato: sul 75% Home e Fine stanno nella colonna a destra (mignolo), sul TKL sopra le frecce (medio)
      info = { ...info, finger: geo.at(info.code).f };
    }
    if (info) {
      let f3 = info.finger;
      if (f3 === 'th') f3 = used.has('lt') ? 'rt' : 'rt';
      else if (used.has(f3)) f3 = free(f3[0], f3);
      take(f3);
      out.push({ code: info.code, key: combo.key, finger: f3[1] === 't' ? 'th' : f3, f3, role: 'key' });
    }
    return out;
  }
  /**
   * Il consiglio scritto (`tip`, pensato per la tastiera completa) vale su questo formato? No se il tasto finale passa da
   * Fn o se il formato lo fa premere a un altro dito (Fine sul 75% è nella colonna a destra, non sopra le frecce).
   */
  function tipFits(combo, platform, layoutId, geo = null) {
    if (!combo || !geo) return true;
    if (fnSub(combo, geo, layoutId)) return false;
    const info = keyInfo(combo.key, layoutId);
    const e = info && geo.at(info.code);
    return !e || e.f === info.finger;
  }
  const FINGER_LONG = { lp: 'mignolo sinistro', lr: 'anulare sinistro', lm: 'medio sinistro', li: 'indice sinistro', lt: 'pollice sinistro',
    rt: 'pollice destro', ri: 'indice destro', rm: 'medio destro', rr: 'anulare destro', rp: 'mignolo destro' };
  /** «Mignolo sinistro su Ctrl, medio sinistro su C». */
  function fingerText(combo, platform, layoutId, geo = null) {
    const ps = parts(combo, platform, geo, layoutId);
    const fs = fingersFor(combo, platform, layoutId, geo);
    const txt = fs.map((f, i) => `${FINGER_LONG[f.f3]} su ${f.role === 'mod' ? ps.find((p) => p.mod === f.mod).text : ps[ps.length - 1].text}`).join(', ');
    return txt ? txt[0].toUpperCase() + txt.slice(1) : '';
  }

  /**
   * Clic sulla tastiera disegnata: i modificatori agganciati (`mods`, anche 'Fn') e il tasto cliccato (`code`) suonano
   * questa scorciatoia? Sul formato senza il tasto finale servono Fn agganciato e il tasto che lo sostituisce.
   */
  function simMatch(sc, platform, layoutId, geo, mods, code) {
    return combosFor(sc, platform).some((c) => {
      const sub = fnSub(c, geo, layoutId);
      const want = sub ? [...c.mods, 'Fn'] : c.mods;
      const key = sub ? sub.via : keyCode(c.key, layoutId);
      return key === code && want.length === mods.length && want.every((m) => mods.includes(m));
    });
  }

  // ---------- musica ----------
  /** Accordi: basso (nota tenuta dai modificatori) + triade. Il giro di ogni livello gira su Do, La-, Fa, Sol… */
  const CHORDS = {
    C: [48, 60, 64, 67], Am: [45, 60, 64, 69], F: [53, 60, 65, 69], G: [55, 62, 67, 71], Dm: [50, 62, 65, 69],
    Em: [52, 64, 67, 71], G7: [55, 62, 65, 71], dim7: [47, 62, 65, 68],
  };
  const PROGRESSION = ['C', 'Am', 'F', 'G', 'Dm', 'Em', 'G7', 'C'];
  /** Accordo del passo i del giro; i passi pericolosi (rischio alto) suonano una settima diminuita, che il rimedio risolve. */
  function chordFor(step, i) {
    const sc = byIdOf(step.id);
    if (sc && sc.risk === 'high') return { name: 'dim7', notes: CHORDS.dim7, tense: true };
    if (step.remedyOf) return { name: 'C', notes: CHORDS.C, resolve: true };
    const name = PROGRESSION[i % PROGRESSION.length];
    return { name, notes: CHORDS[name] };
  }

  // ---------- giro ----------
  function levelOf(id) { return LEVEL_BY_ID[id] || null; }
  /** Scorciatoie del livello per quel sistema (le altre non si mostrano). */
  function shortcutsFor(levelId, platform, layoutId = 'it') {
    return SHORTCUTS.filter((s) => s.level === levelId && comboFor(s, platform) && playable(s, platform, layoutId));
  }
  /**
   * Passi del giro: prima tutte con la combinazione in vista («guidato»), poi di nuovo a memoria. Nel livello
   * Attenzione, la prima volta, dopo ogni scorciatoia che chiude arriva il suo rimedio (Riapri la scheda chiusa).
   */
  function giro(levelId, platform, layoutId = 'it', detected = null) {
    const list = shortcutsFor(levelId, platform, layoutId);
    const steps = [];
    const of = (s, pass) => {
      const practice = practiceFor(s, platform, detected);
      return practice === s.practice ? { id: s.id, pass, practice } : { id: s.id, pass, practice, demoted: true };
    };
    for (const s of list) {
      steps.push(of(s, 1));
      if (s.remedy && BY_ID[s.remedy]) steps.push({ id: s.remedy, pass: 1, practice: 'sim', remedyOf: s.id });
    }
    for (const s of list) steps.push(of(s, 2));
    return steps;
  }

  class Session {
    constructor(levelId, platform, layoutId = 'it', detected = null) {
      this.level = levelId;
      this.platform = platform;
      this.steps = giro(levelId, platform, layoutId, detected).map((s, i) => ({ ...s, i, errors: 0, helped: false, done: false, chord: chordFor(s, i) }));
      this.idx = 0;
      this.log = [];
    }
    get step() { return this.steps[this.idx] || null; }
    get finished() { return this.idx >= this.steps.length; }
    /** Combinazione giusta: il passo è fatto, si va avanti. */
    ok(how = 'keys') {
      const st = this.step;
      if (!st) return null;
      st.done = true;
      this.log.push({ t: 'ok', id: st.id, i: st.i, how });
      this.idx++;
      return st;
    }
    /** Aiuto chiesto a memoria (Mostra, Guarda la presa): il passo non vale più «al primo colpo». */
    help() {
      const st = this.step;
      if (!st || st.pass !== 2 || st.done) return null;
      st.helped = true;
      return st;
    }
    /** Stonatura: combinazione sbagliata (niente accordo, il passo resta). */
    err(what = '') {
      const st = this.step;
      if (!st) return null;
      st.errors++;
      this.log.push({ t: 'err', id: st.id, i: st.i, what });
      return st;
    }
    summary() {
      const per = new Map();
      for (const st of this.steps) {
        const p = per.get(st.id) || { id: st.id, ok: 0, errors: 0, clean: 0, steps: 0, helped: 0 };
        p.steps++;
        if (st.done) p.ok++;
        p.errors += st.errors;
        if (st.helped) p.helped++;
        if (st.done && !st.errors && !st.helped) p.clean++;
        per.set(st.id, p);
      }
      const done = this.steps.filter((s) => s.done).length;
      const errors = this.steps.reduce((a, s) => a + s.errors, 0);
      const precision = done + errors ? Math.round((100 * done) / (done + errors)) : 0;
      const memory = this.steps.filter((s) => s.pass === 2);
      const memoryClean = memory.filter((s) => s.done && !s.errors && !s.helped).length;
      const memoryHelped = memory.filter((s) => s.helped).length;
      return { level: this.level, platform: this.platform, steps: this.steps.length, done, errors, precision,
        complete: done === this.steps.length, memory: memory.length, memoryClean, memoryHelped, per: [...per.values()] };
    }
  }

  /** Frase verdetto del riepilogo. */
  function summaryText(sum) {
    if (!sum.complete) return 'Giro interrotto: i numeri valgono per i passi fatti.';
    if (sum.errors === 0 && sum.memoryClean === sum.memory) return 'Tutti gli accordi giusti al primo colpo, anche a memoria.';
    if (sum.memoryClean === sum.memory) return `A memoria tutte giuste; ${sum.errors === 1 ? '1 stonatura' : sum.errors + ' stonature'} nel giro guidato.`;
    const miss = sum.memory - sum.memoryClean;
    return `${miss === 1 ? '1 scorciatoia' : miss + ' scorciatoie'} da ripassare a memoria: rifai il livello e vedrai che entrano.`;
  }

  // ---------- effetto nel campo di prova ----------
  /** Testo tra virgolette per i messaggi: spazi ai bordi tolti, a capo come ↵, tagliato se lungo. */
  function quote(s, max = 40) {
    let t = String(s).replace(/\n/g, ' ↵ ').trim();
    if (!t) return s ? '«spazio»' : '«»';
    if (t.length > max) t = t.slice(0, max - 1) + '…';
    return `«${t}»`;
  }
  /**
   * Cosa è cambiato nel campo tra `before` e `after` ({ v: testo, a: inizio selezione, b: fine }):
   * { kind: 'none' } | { kind: 'text', removed, inserted } | { kind: 'select', text } | { kind: 'caret', left, right }.
   */
  function describeChange(before, after) {
    if (before.v !== after.v) {
      const x = before.v, y = after.v;
      let p = 0;
      while (p < x.length && p < y.length && x[p] === y[p]) p++;
      let s = 0;
      while (s < x.length - p && s < y.length - p && x[x.length - 1 - s] === y[y.length - 1 - s]) s++;
      return { kind: 'text', removed: x.slice(p, x.length - s), inserted: y.slice(p, y.length - s) };
    }
    if (after.a !== after.b) {
      if (before.a === after.a && before.b === after.b) return { kind: 'none' };
      return { kind: 'select', text: after.v.slice(after.a, after.b) };
    }
    if (before.a === after.a && before.b === after.b) return { kind: 'none' };
    return { kind: 'caret', left: after.v.slice(Math.max(0, after.a - 18), after.a), right: after.v.slice(after.a, after.a + 18), at: after.a, len: after.v.length, lines: after.v.split('\n').length };
  }
  /** La stessa cosa in una frase («Tolto «stasera».», «Il cursore ora è qui: «Scrivere ▏con»»), o '' se niente è cambiato. */
  function changeText(ch) {
    if (!ch || ch.kind === 'none') return '';
    if (ch.kind === 'text') {
      if (ch.removed && ch.inserted) return `Al posto di ${quote(ch.removed)} ora c’è ${quote(ch.inserted)}.`;
      return ch.inserted ? `Aggiunto ${quote(ch.inserted)}.` : `Tolto ${quote(ch.removed)}.`;
    }
    if (ch.kind === 'select') return `Selezionato: ${quote(ch.text, 60)}.`;
    const where = ch.lines > 1 ? 'del testo' : 'della riga';
    if (ch.at === 0) return `Il cursore ora è all’inizio ${where}.`;
    if (ch.at === ch.len) return `Il cursore ora è in fondo ${where === 'del testo' ? 'al testo' : 'alla riga'}.`;
    // contesto tagliato a parole intere: «…con dieci▏dita è…»
    let l = ch.left.split('\n').pop(), r = ch.right.split('\n')[0];
    if (l.length < ch.at && l.includes(' ')) l = l.slice(l.indexOf(' ') + 1);
    if (ch.at + r.length < ch.len && r.includes(' ')) r = r.slice(0, r.lastIndexOf(' '));
    return `Il cursore ora è qui: «${l}▏${r}».`;
  }

  // ---------- progressi ----------
  const STORE_KEY = 'dieciDita.scorciatoie.v1';
  function emptyStore() { return { v: 1, platform: null, layout: null, hands: true, levels: {}, shortcuts: {} }; }
  /** Dati letti dallo storage: tutto ciò che non torna si scarta, mai un errore. */
  function cleanStore(raw) {
    const s = emptyStore();
    if (!raw || typeof raw !== 'object') return s;
    if (raw.platform === 'pc' || raw.platform === 'mac') s.platform = raw.platform;
    if (raw.layout === 'it' || raw.layout === 'us') s.layout = raw.layout;
    if (typeof raw.hands === 'boolean') s.hands = raw.hands;
    for (const [k, v] of Object.entries(raw.levels || {})) {
      if (!LEVEL_BY_ID[k] || !v || typeof v !== 'object') continue;
      const n = (x) => (Number.isFinite(x) && x >= 0 ? Math.round(x) : 0);
      s.levels[k] = { runs: n(v.runs), best: Math.min(100, n(v.best)), last: Math.min(100, n(v.last)), done: !!v.done, at: typeof v.at === 'string' ? v.at : null };
    }
    for (const [k, v] of Object.entries(raw.shortcuts || {})) {
      if (!BY_ID[k] || !v || typeof v !== 'object') continue;
      s.shortcuts[k] = { ok: Number.isFinite(v.ok) ? v.ok : 0, err: Number.isFinite(v.err) ? v.err : 0 };
    }
    return s;
  }
  /** Registra un giro finito: migliore precisione, giri, livello superato (giro completo, precisione ≥ 90%). */
  function recordRun(store, sum, at = null) {
    const s = cleanStore(store);
    const prev = s.levels[sum.level] || { runs: 0, best: 0, last: 0, done: false, at: null };
    s.levels[sum.level] = { runs: prev.runs + 1, best: Math.max(prev.best, sum.complete ? sum.precision : 0), last: sum.precision,
      done: prev.done || (sum.complete && sum.precision >= 90), at };
    for (const p of sum.per) {
      const q = s.shortcuts[p.id] || { ok: 0, err: 0 };
      s.shortcuts[p.id] = { ok: q.ok + p.ok, err: q.err + p.errors };
    }
    return s;
  }

  const api = {
    detectPlatform, comboFor, combosFor, normKey, isAltGr, isOptionTyping, eventCombo, sameCombo, matches, isShortcutLike, findShortcut,
    shouldPrevent, practiceFor, mismatch, textFor,
    parts, label, keyLabel, keyCode, modCode, keyInfo, fingersFor, fingerText, tipFits, playable, fnSub, fnNote, simMatch, CHORDS, chordFor, levelOf, shortcutsFor, giro,
    Session, summaryText, quote, describeChange, changeText, STORE_KEY, emptyStore, cleanStore, recordRun, byId: byIdOf, FINGER_LONG,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = { ...DATA, ...api };
  root.DDSc = Object.assign(root.DDSc || {}, api);
})(typeof globalThis !== 'undefined' ? globalThis : this);
