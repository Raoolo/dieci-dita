// Colori delle dita: una sola tabella (js/dita.js) uguale ai gettoni di css/dita.css, contrasti e due tonalità.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const D = require('../js/dita.js');
const css = readFileSync(new URL('../css/dita.css', import.meta.url), 'utf8');
const suonaCss = readFileSync(new URL('../css/suona.css', import.meta.url), 'utf8');

const lum = (hex) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
// tinta OKLCH (gradi), per controllare che le due mani abbiano lo stesso colore
const hue = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const A = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s, B = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;
  return { h: (Math.atan2(B, A) * 180 / Math.PI + 360) % 360, c: Math.hypot(A, B) };
};
const tok = (name, text = css) => { const m = text.match(new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`, 'i')); return m && m[1].toLowerCase(); };
const CODES = ['lp', 'lr', 'lm', 'li', 'lt', 'rt', 'ri', 'rm', 'rr', 'rp'];

test('css/dita.css ha gli stessi colori di js/dita.js', () => {
  for (const f of CODES) {
    assert.equal(tok(`f-${f}`), D.FILL[f], `pieno ${f}`);
    assert.equal(tok(`fi-${f}`), D.TEXT[f], `lettera ${f}`);
  }
  assert.equal(tok('f-ink'), D.INK);
});

test('nessuna pagina ridefinisce i colori delle dita fuori da css/dita.css', () => {
  for (const file of ['suona.css', 'scorciatoie.css', 'intro.css']) {
    const t = readFileSync(new URL(`../css/${file}`, import.meta.url), 'utf8');
    assert.ok(!/--fi?-(l|r)[prmit]\s*:/.test(t) && !/--fi?-th\s*:/.test(t), `${file} definisce un colore dito`);
  }
});

test('stesso dito, stesso colore; sinistra più scura, destra più chiara', () => {
  for (const k of ['p', 'r', 'm', 'i']) {
    for (const set of [D.FILL, D.TEXT]) {
      const L = set['l' + k], R = set['r' + k];
      assert.ok(lum(L) < lum(R), `${k}: la sinistra ${L} è più scura della destra ${R}`);
      assert.ok(ratio(L, R) >= 1.6, `${k}: le due tonalità si distinguono (${ratio(L, R).toFixed(2)}:1)`);
      let dh = Math.abs(hue(L).h - hue(R).h); dh = Math.min(dh, 360 - dh);
      assert.ok(dh <= 20, `${k}: stessa tinta sulle due mani (scarto ${dh.toFixed(0)}°)`);
    }
  }
  assert.ok(lum(D.FILL.lt) < lum(D.FILL.rt) && ratio(D.FILL.lt, D.FILL.rt) >= 1.6, 'pollici: grigio scuro e grigio chiaro');
  assert.ok(hue(D.FILL.lt).c < 0.04 && hue(D.FILL.rt).c < 0.04, 'pollici grigi');
  // famiglie: mignolo viola, anulare blu, medio verde, indice arancio
  const fam = { p: [280, 320], r: [225, 265], m: [135, 165], i: [35, 75] };
  for (const [k, [a, b]] of Object.entries(fam)) for (const s of 'lr') {
    const h = hue(D.FILL[s + k]).h;
    assert.ok(h >= a && h <= b, `${s}${k}: tinta ${h.toFixed(0)}° fuori da ${a}-${b}`);
  }
  assert.equal(D.fill('th'), D.FILL.rt);
  assert.equal(D.fill('th-l'), D.FILL.lt);
  assert.deepEqual(Object.keys(D.handColors('l')), ['thumb', 'index', 'middle', 'ring', 'pinky']);
});

test('contrasti: inchiostro sui colori pieni, lettere su ogni carta', () => {
  for (const f of CODES) {
    assert.ok(ratio(D.INK, D.FILL[f]) >= 4.5, `inchiostro su ${f}: ${ratio(D.INK, D.FILL[f]).toFixed(2)}`);
    assert.ok(ratio('#1b141f', D.FILL[f]) >= 4.5, `scritta dei tasti piatti su ${f}`);
  }
  // carte chiare dei palchi (classica = :root, pop, popolare) e carta scura dell'elettronica
  const block = (sel) => suonaCss.slice(suonaCss.indexOf(sel), suonaCss.indexOf('}', suonaCss.indexOf(sel)));
  const light = { classica: tok('paper', suonaCss), pop: tok('paper', block('body[data-stage="pop"] {')), popolare: tok('paper', block('body[data-stage="popolare"] {')) };
  const dark = tok('paper', block('body[data-stage="elettronica"] {'));
  assert.ok(Object.values(light).every(Boolean) && dark, 'carte lette da suona.css');
  for (const [st, paper] of Object.entries(light)) for (const f of CODES) {
    assert.ok(ratio(D.TEXT[f], paper) >= 4.5, `${st}: lettera ${f} ${ratio(D.TEXT[f], paper).toFixed(2)}:1`);
  }
  for (const f of CODES) assert.ok(ratio(D.FILL[f], dark) >= 4.5, `elettronica: lettera ${f} ${ratio(D.FILL[f], dark).toFixed(2)}:1`);
});

test('«Guarda come si fa»: le lettere ancora da suonare si leggono (≥ 4,5:1 composte sulla carta di ogni palco)', () => {
  const intro = readFileSync(new URL('../css/intro.css', import.meta.url), 'utf8');
  const m = intro.match(/\.iv-line \.todo\s*\{\s*opacity:\s*([\d.]+)/);
  assert.ok(m, 'opacità di .iv-line .todo letta da intro.css');
  const a = Number(m[1]);
  const mix = (fg, bg) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(fg.slice(i, i + 2), 16) * a + parseInt(bg.slice(i, i + 2), 16) * (1 - a)).toString(16).padStart(2, '0')).join('');
  const block = (sel) => suonaCss.slice(suonaCss.indexOf(sel), suonaCss.indexOf('}', suonaCss.indexOf(sel)));
  const stages = { classica: suonaCss, pop: block('body[data-stage="pop"] {'), elettronica: block('body[data-stage="elettronica"] {'), popolare: block('body[data-stage="popolare"] {') };
  for (const [st, text] of Object.entries(stages)) {
    const ink = tok('ink', text), paper = tok('paper', text);
    assert.ok(ink && paper, st);
    assert.ok(ratio(mix(ink, paper), paper) >= 4.5, `${st}: ${ratio(mix(ink, paper), paper).toFixed(2)}:1 con opacità ${a}`);
  }
});
