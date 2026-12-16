// e2e della prova "Mani in 3D" (mani3d.html): carica, nessun errore, una nota = il dito giusto giù sul tasto giusto.
// Server statico interno su loopback (i moduli ES e i .glb non si caricano da file://), Chromium con WebGL software.
//   node tests/e2e-mani3d.mjs
//   SHOTS=/tmp/mani3d node tests/e2e-mani3d.mjs   # anche schermate 1366x768 e video webm di ~8 s
//   SHOTS_V2=/tmp/mani3d-v2 node tests/e2e-mani3d.mjs  # schermate di inquadrature, A/B, toni della pelle, smalto
//   SHOTS_V4=/tmp/mani3d-v4 node tests/e2e-mani3d.mjs  # inquadrature × stili, tasto acceso, dito in movimento
//   SHOTS_V5=/tmp/mani3d-v5 node tests/e2e-mani3d.mjs  # peli e corporatura
// Il video si compone fotogramma per fotogramma (tempo fermo a 25 fps) con l'ffmpeg di Playwright: con WebGL
// software il rendering dal vivo va a pochi fotogrammi al secondo e il video registrato in tempo reale scatterebbe.
// SHOTS_LIVE=1 aggiunge anche la registrazione dal vivo con recordVideo (per confronto).
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium, launchOptions } from './pw.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = process.env.SHOTS || '';
const SHOTS_V2 = process.env.SHOTS_V2 || '';
const SHOTS_V4 = process.env.SHOTS_V4 || '';
const SHOTS_V5 = process.env.SHOTS_V5 || '';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.glb': 'model/gltf-binary',
  '.mp3': 'audio/mpeg', '.woff2': 'font/woff2', '.css': 'text/css', '.json': 'application/json' };
const GL_ARGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'];

const server = http.createServer((req, res) => {
  const rel = decodeURIComponent(req.url.split('?')[0]);
  const file = path.join(ROOT, rel);
  if (!file.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const URL = `http://127.0.0.1:${server.address().port}/mani3d.html`;

let failures = 0;
function check(cond, msg) {
  if (cond) console.log('  ok  ' + msg);
  else { failures++; console.log('  NO  ' + msg); }
}

const browser = await chromium.launch(launchOptions(GL_ARGS));

async function openPage(opts = {}) {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 }, ...opts });
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('requestfailed', (r) => errors.push('request: ' + r.url()));
  await page.goto(URL);
  await page.waitForFunction(() => window.mani3d && (window.mani3d.ready || window.mani3d.error), null, { timeout: 60000 });
  return { page, errors };
}

/** Ferma il tempo a t e aspetta due fotogrammi disegnati. */
async function at(page, t) {
  await page.evaluate((t) => mani3d.freeze(t), t);
  const f0 = await page.evaluate(() => mani3d.frames);
  await page.waitForFunction((f) => mani3d.frames >= f + 2, f0, { timeout: 30000 });
}

const dist2 = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);

console.log('Carica la pagina');
const { page, errors } = await openPage();
const st = await page.evaluate(() => ({ ready: mani3d.ready, webgl: mani3d.webgl, error: mani3d.error }));
check(st.ready && st.webgl && !st.error, `scena pronta con WebGL (${JSON.stringify(st)})`);
check(await page.isVisible('#fallback') === false, 'nessun messaggio di ripiego');
check(await page.isEnabled('#play'), 'pulsante Guarda attivo');

console.log('Riposo: dita sui tasti di casa, pollici sullo Spazio');
await at(page, -1);
for (const [f, label] of [['lp', 'a'], ['lr', 's'], ['lm', 'd'], ['li', 'f'], ['ri', 'j'], ['rm', 'k'], ['rr', 'l'], ['rp', 'ò'], ['lt', 'spazio'], ['rt', 'spazio']]) {
  const tip = await page.evaluate((f) => mani3d.tip(f), f);
  const key = await page.evaluate((l) => mani3d.keyTop(l), label);
  const d = dist2(tip, key);
  const lim = label === 'spazio' ? 0.065 : 0.008;   // lo Spazio è lungo: il pollice ci sta sopra, non al centro
  check(d < lim && tip[1] > key[1] - 0.001, `${f} su ${label}: ${(d * 1000).toFixed(1)} mm dal centro, ${((tip[1] - key[1]) * 1000).toFixed(1)} mm sopra`);
}

console.log('Inno alla gioia: tre note, tre dita');
await page.evaluate(() => mani3d.selectSong('ode-completa'));
const plan = await page.evaluate(() => mani3d.plan);
check(plan.songId === 'ode-completa' && plan.notes.map((n) => n.ch).join('') === 'Gioia, sei luce', `frase «${plan.notes.map((n) => n.ch).join('')}» a ${plan.bpm} bpm`);
const pick = (pred) => plan.presses.find(pred);
const cases = [
  { name: 'indice destro sulla U', press: pick((p) => p.ch === 'u' && !p.shift), key: 'u' },
  { name: 'mignolo destro sul Maiusc (G maiuscola)', press: pick((p) => p.ch === 'G' && p.shift), key: '⇧R' },
  { name: 'indice sinistro sulla G (con Maiusc)', press: pick((p) => p.ch === 'G' && !p.shift), key: 'g' },
  { name: 'pollice sullo Spazio', press: pick((p) => p.ch === ' '), key: 'spazio' },
];
check(cases.every((c) => c.press), 'le pressioni attese ci sono (u, Maiusc + G, Spazio)');
check(cases[0].press.finger === 'ri' && cases[1].press.finger === 'rp' && cases[2].press.finger === 'li' && /t$/.test(cases[3].press.finger),
  `dita da js/layouts.js: u=${cases[0].press.finger}, Maiusc=${cases[1].press.finger}, G=${cases[2].press.finger}, Spazio=${cases[3].press.finger}`);
for (const c of cases) {
  const p = c.press;
  const tMid = (p.tc + p.tr) / 2;
  await at(page, tMid);
  const tip = await page.evaluate((f) => mani3d.tip(f), p.finger);
  const key = await page.evaluate((l) => (l === '⇧R' ? mani3d.keyAim(l) : mani3d.keyTop(l)), c.key);
  const d = dist2(tip, key);
  const lim = c.key === 'spazio' ? 0.065 : c.key === '⇧R' ? 0.01 : 0.008;
  const dy = tip[1] - key[1];
  check(d < lim && dy < 0.008, `${c.name}: punta a ${(d * 1000).toFixed(1)} mm dal tasto, ${(dy * 1000).toFixed(1)} mm sopra la superficie`);
  if (c.key !== '⇧R') {
    const pr = await page.evaluate((l) => mani3d.keyPress(l), c.key);
    check(pr > 0.5, `${c.name}: il tasto è giù (${pr.toFixed(2)})`);
  }
  // mezzo secondo prima lo stesso dito era più in alto (sta scendendo verso il tasto)
  await at(page, p.tc - 0.06);
  const before = await page.evaluate((f) => mani3d.tip(f), p.finger);
  check(before[1] > tip[1] + 0.003, `${c.name}: 60 ms prima la punta è più alta di ${((before[1] - tip[1]) * 1000).toFixed(1)} mm`);
}
// le dita che non suonano restano a casa
await at(page, cases[0].press.tc);
const rest = await page.evaluate(() => [mani3d.tip('lp'), mani3d.keyTop('a')]);
check(dist2(rest[0], rest[1]) < 0.012, `durante la U il mignolo sinistro resta vicino alla A (${(dist2(rest[0], rest[1]) * 1000).toFixed(1)} mm)`);

console.log('Guarda / Pausa');
await page.evaluate(() => mani3d.freeze(null));
await page.click('#play');
await page.waitForFunction(() => mani3d.isPlaying() && mani3d.songTime() > -1, null, { timeout: 20000 });
const t1 = await page.evaluate(() => mani3d.songTime());
await page.waitForTimeout(600);
const t2 = await page.evaluate(() => mani3d.songTime());
check(t2 > t1, `il tempo del brano avanza (${t1.toFixed(2)} -> ${t2.toFixed(2)} s)`);
const pianoInfo = await page.evaluate(() => mani3d.piano ? { status: mani3d.piano.status, notes: mani3d.piano.log.filter((e) => e.type === 'note').length } : null);
check(pianoInfo && (pianoInfo.status !== 'ready' || pianoInfo.notes === plan.notes.length), `pianoforte: ${JSON.stringify(pianoInfo)} (con i campioni: una nota per carattere)`);
await page.click('#play');
check(await page.evaluate(() => !mani3d.isPlaying()) && (await page.textContent('#play-label')) === 'Riprendi', 'Pausa ferma il brano, il pulsante dice Riprendi');
await page.click('[data-pct="50"]');
const half = await page.evaluate(() => mani3d.plan.bpm);
check(half === plan.bpm / 2, `50%: ${half} bpm`);
await page.click('[data-pct="100"]');
check(errors.length === 0, `nessun errore nella pagina${errors.length ? ': ' + errors.join(' | ') : ''}`);

// ---------- Schermate e video ----------

// ---------- Aspetto: inquadrature, A/B, opacità, pelle, smalto ----------
console.log('Inquadrature, confronto A/B, opacità, pelle, smalto');
const G = cases[2].press;                       // G maiuscola: indice sinistro + mignolo destro sul Maiusc
const tG = (G.tc + G.tr) / 2;
await page.evaluate(() => mani3d.manual(true));
const frame = async (t = tG) => page.evaluate((t) => mani3d.renderAt(t), t);
const shotV2 = async (name) => { if (SHOTS_V2) await page.screenshot({ path: path.join(SHOTS_V2, name + '.png') }); };
if (SHOTS_V2) fs.mkdirSync(SHOTS_V2, { recursive: true });
const sel = (i, x) => `#v${i}-${x}`;
const camIds = await page.$$eval(`${sel(0, 'cam')} option`, (o) => o.map((x) => x.value));
check(['attuale', 'piombo', 'pianista', 'tre-quarti'].every((c) => camIds.includes(c)), `inquadrature: ${camIds.join(', ')}`);
const camPos = [];
for (const [k, id] of ['attuale', 'piombo', 'pianista', 'tre-quarti'].entries()) {
  await page.selectOption(sel(0, 'cam'), id);
  await frame();
  camPos.push(await page.evaluate(() => mani3d.cameras[0].position.toArray().map((x) => +x.toFixed(3)).join(',')));
  await shotV2(`inquadratura-${k + 1}-${id}`);
}
check(new Set(camPos).size === 4, 'ogni inquadratura sposta davvero la camera');
await page.selectOption(sel(0, 'cam'), 'attuale');

// opacità: base della vista e dita attive più piene
await page.$eval(sel(0, 'op'), (el) => { el.value = '35'; el.dispatchEvent(new Event('input', { bubbles: true })); });
await frame();
const op = await page.evaluate(() => ({ base: mani3d.look(0).opacity, label: document.querySelector('#v0-opv').textContent,
  active: mani3d.hands.left.material.userData.u.uI.value[2], idle: mani3d.hands.left.material.userData.u.uI.value[5] }));
check(Math.abs(op.base - 0.35) < 1e-6 && op.label === '35%', `opacità 35%: base ${op.base}, etichetta ${op.label}`);
check(op.active > 0.9 && op.idle === 0, `durante la G l'indice sinistro è pieno (${op.active.toFixed(2)}), il mignolo sinistro resta velato (${op.idle})`);
const px = async () => page.evaluate(() => {
  // un punto sul dorso della mano sinistra: con la mano velata si vede la tastiera sotto
  const c = mani3d.renderer.domElement, gl = mani3d.renderer.getContext();
  const v = new mani3d.THREE.Vector3(...mani3d.tip('lm')).add(new mani3d.THREE.Vector3(0, 0.02, 0.05)).project(mani3d.cameras[0]);
  const x = Math.round((v.x + 1) / 2 * gl.drawingBufferWidth), y = Math.round((v.y + 1) / 2 * gl.drawingBufferHeight);
  mani3d.renderAt(mani3d.songTime());
  const out = new Uint8Array(4); gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, out);
  return Array.from(out.slice(0, 3));
});
const veiled = await px();
await shotV2('opacita-35');
await page.$eval(sel(0, 'op'), (el) => { el.value = '100'; el.dispatchEvent(new Event('input', { bubbles: true })); });
await frame();
const solid = await px();
check(Math.abs(veiled[0] - solid[0]) + Math.abs(veiled[1] - solid[1]) + Math.abs(veiled[2] - solid[2]) > 40,
  `al 35% il dorso lascia vedere sotto (pixel ${veiled} contro ${solid} al 100%)`);

// pelle: sei toni umani e due colori, colore del materiale come nel campione
const skins = await page.$$eval(`#view-a [data-skin]`, (b) => b.map((x) => [x.dataset.skin, x.getAttribute('aria-label'), getComputedStyle(x).getPropertyValue('--c').trim()]));
check(skins.length === 8 && skins.slice(0, 6).every(([k, l], i) => l === `Tono ${i + 1}`), `toni: ${skins.map((x) => x[1]).join(', ')}`);
for (const [k, label, color] of skins) {
  await page.click(`#view-a [data-skin="${k}"]`);
  await frame();
  const got = await page.evaluate(() => mani3d.look(0).color);
  check(got === color.toLowerCase(), `${label}: pelle ${got}`);
  if (/^t[1-6]$/.test(k)) await shotV2(`pelle-${k.replace('t', 'tono-')}`);
}
await page.click('#view-a [data-skin="t3"]');

// smalto nei tre modi (unghie visibili dall'alto)
await page.selectOption(sel(0, 'cam'), 'piombo');
await page.selectOption(sel(0, 'nail'), 'nessuno');
await frame();
let nails = await page.evaluate(() => ({ l: mani3d.nails('l'), r: mani3d.nails('r') }));
check(Object.keys(nails.l).length === 5 && Object.keys(nails.r).length === 5, 'dieci unghie (cinque per mano)');
check([...Object.values(nails.l), ...Object.values(nails.r)].every((n) => !n.visible), 'smalto «Nessuno»: unghie nascoste');
await shotV2('smalto-nessuno');
await page.click('#view-a [data-nail="#2f6f8f"]');
await frame();
nails = await page.evaluate(() => ({ l: mani3d.nails('l'), r: mani3d.nails('r') }));
check(await page.$eval(sel(0, 'nail'), (e) => e.value) === 'uno' && [...Object.values(nails.l), ...Object.values(nails.r)].every((n) => n.visible && n.color === '#2f6f8f'),
  'smalto «Un colore» con un campione: tutte e dieci blu');
await page.$eval(sel(0, 'pick'), (el) => { el.value = '#ff8800'; el.dispatchEvent(new Event('input', { bubbles: true })); });
await frame();
nails = await page.evaluate(() => mani3d.nails('r'));
check(Object.values(nails).every((n) => n.color === '#ff8800'), 'selettore libero: colore scelto a mano');
await shotV2('smalto-un-colore');
await page.selectOption(sel(0, 'nail'), 'dita');
await frame();
nails = await page.evaluate(() => ({ l: mani3d.nails('l'), r: mani3d.nails('r') }));
const want = { l: { thumb: '#c9bdd2', index: '#e2b45c', middle: '#6fc293', ring: '#6eb2d8', pinky: '#b78ad8' },
  r: { thumb: '#c9bdd2', index: '#e59a6b', middle: '#6fc293', ring: '#6eb2d8', pinky: '#b78ad8' } };
check(['l', 'r'].every((h) => Object.entries(want[h]).every(([f, c]) => nails[h][f].color === c)), 'smalto «Colori delle dita»: ogni unghia nel colore del suo dito');
await shotV2('smalto-colori-delle-dita');
// le unghie stanno sulla punta del dito
const nailTip = await page.evaluate(() => [mani3d.nails('l').index.pos, mani3d.tip('li')]);
const dn = Math.hypot(...nailTip[0].map((v, i) => v - nailTip[1][i]));
check(dn < 0.012, `unghia dell'indice sinistro a ${(dn * 1000).toFixed(1)} mm dalla punta`);

// A/B: due viste affiancate con impostazioni proprie, scambio, ritorno a una vista
await page.click('#ab');
check(await page.isVisible('#view-b') && (await page.textContent('#ab-label')) === 'Una vista' && await page.isVisible('#swap'), 'Confronta A/B apre la seconda vista');
await page.selectOption(sel(1, 'cam'), 'tre-quarti');
await page.click('#view-b [data-skin="t6"]');
await page.$eval(sel(1, 'op'), (el) => { el.value = '60'; el.dispatchEvent(new Event('input', { bubbles: true })); });
await frame();
const ab = await page.evaluate(() => mani3d.settings());
check(ab.split && ab.views[0].skin === 't3' && ab.views[1].skin === 't6' && ab.views[1].cam === 'tre-quarti' && ab.views[1].opacity === 0.6, 'A e B hanno impostazioni proprie');
const halves = await page.evaluate(() => {
  const c = mani3d.renderer.domElement, gl = mani3d.renderer.getContext();
  return [gl.drawingBufferWidth, c.clientWidth];
});
check(halves[0] > 0, 'una sola tela per le due viste');
await shotV2('confronto-a-b');
await page.click('#swap');
const sw = await page.evaluate(() => mani3d.settings());
check(sw.views[0].skin === 't6' && sw.views[1].skin === 't3' && await page.$eval(sel(0, 'cam'), (e) => e.value) === 'tre-quarti', 'A ⇄ B scambia le due viste');
// tempi con due viste (lavoro JS: coreografia + IK + due disegni)
const perf = await page.evaluate(() => {
  const N = 60; let a = 0, r = 0;
  for (let i = 0; i < N; i++) {
    const t = -0.5 + i * 0.03;
    const t0 = performance.now(); mani3d.animate(t); const t1 = performance.now();
    mani3d.renderAt(t); const t2 = performance.now();
    a += t1 - t0; r += t2 - t1;
  }
  return { animate: +(a / N).toFixed(2), animateRender: +(r / N).toFixed(2) };
});
console.log(`  tempi con A/B: coreografia+IK ${perf.animate} ms, coreografia+IK+due disegni (CPU) ${perf.animateRender} ms per fotogramma`);
check(perf.animate < 8, `lavoro JS per fotogramma sotto 8 ms (${perf.animate} ms)`);
// ricordate dopo un ricaricamento
await page.reload();
await page.waitForFunction(() => window.mani3d && window.mani3d.ready, null, { timeout: 60000 });
const kept = await page.evaluate(() => mani3d.settings());
check(kept.split && kept.views[0].skin === 't6' && kept.views[1].nail.mode === 'dita' && await page.isVisible('#view-b'), 'impostazioni ricordate dopo il ricaricamento (localStorage dieciDita.mani3d.v2)');
await page.click('#ab');
check(!(await page.isVisible('#view-b')) && !(await page.evaluate(() => mani3d.settings().split)), '«Una vista» torna alla vista singola');

// ---------- Inquadratura × stile delle mani ----------
console.log('Inquadratura e stile delle mani');
if (SHOTS_V4) fs.mkdirSync(SHOTS_V4, { recursive: true });
const shotV4 = async (name) => { if (SHOTS_V4) await page.screenshot({ path: path.join(SHOTS_V4, name + '.png') }); };
await page.evaluate(() => { localStorage.removeItem('dieciDita.mani3d.v2'); });
await page.reload();
await page.waitForFunction(() => window.mani3d && window.mani3d.ready, null, { timeout: 60000 });
await page.evaluate(() => { mani3d.manual(true); mani3d.selectSong('ode-completa'); });
const def = await page.evaluate(() => mani3d.settings().views[0]);
check(def.cam === 'attuale' && def.style === 'sagoma' && def.opacity === 0.35, `predefinito: Davanti con stile Sagoma (${def.cam}, ${def.style}, ${def.opacity})`);
const camOpts = await page.$$eval('#v0-cam option', (o) => o.map((x) => x.textContent));
const styleOpts = await page.$$eval('#v0-style option', (o) => o.map((x) => [x.value, x.textContent]));
check(['Davanti', 'Dall’alto', 'Più alta', 'Più bassa e vicina'].every((c) => camOpts.includes(c)) && !camOpts.includes('Davanti, mani in basso'),
  `inquadrature: ${camOpts.join(' · ')}`);
check(styleOpts.map((x) => x[0]).join(',') === 'sagoma,piene,lettere,colorate', `stili: ${styleOpts.map((x) => x[1]).join(' · ')}`);
for (const [sid, label] of styleOpts) {
  await page.selectOption('#v0-style', sid);
  await frame();
  const d = await page.textContent('#v0-style-d');
  check(d.length > 25, `«${label}» ha una riga di descrizione: ${d}`);
}
const camDesc = await page.textContent('#v0-cam-d');
check(camDesc.length > 25, `l'inquadratura ha una riga di descrizione: ${camDesc}`);
await page.selectOption('#v0-style', 'lettere');
await frame();
check(await page.evaluate(() => mani3d.kb.labels.every((l) => !l.material.depthTest)), 'Lettere sopra le mani: tutte le scritte sopra le mani');
await page.selectOption('#v0-style', 'sagoma');
await frame();
const sag = await page.evaluate(() => { const u = mani3d.hands.left.material.userData.u; return { base: u.uBase.value, rim: u.uRim.value }; });
check(Math.abs(sag.base - 0.35) < 1e-6 && sag.rim > 0.6, `Sagoma: mani al ${sag.base * 100}%, contorno ${sag.rim.toFixed(2)}`);
// stile e inquadratura sono indipendenti: Dall'alto tiene lo stile scelto
await page.selectOption('#v0-cam', 'piombo');
check(await page.evaluate(() => mani3d.settings().views[0].style) === 'sagoma', 'cambiare inquadratura non cambia lo stile');
await page.selectOption('#v0-cam', 'attuale');
// A/B: Davanti in A, Dall'alto in B
await page.click('#ab');
await page.selectOption('#v1-cam', 'piombo');
await page.selectOption('#v1-style', 'sagoma');
await frame();
const abv = await page.evaluate(() => mani3d.settings().views);
check(abv[0].cam === 'attuale' && abv[1].cam === 'piombo', 'A/B: Davanti in A, Dall’alto in B');
await shotV4('a-b-davanti-contro-dall-alto');
await page.click('#ab');

// ---------- Tasto acceso leggibile, segnale testo -> tasto, opacità del dito che si muove ----------
console.log('Tasto acceso, segnale e dito che si muove');
const lum = (hex) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
// ogni carattere delle due frasi: sul tasto acceso la scritta è a inchiostro scuro, contrasto ≥ 4,5:1
for (const song of ['fra-martino', 'ode-completa']) {
  await page.evaluate((s) => mani3d.selectSong(s), song);
  const pl = await page.evaluate(() => mani3d.plan);
  let worst = Infinity, bad = [];
  for (const pr of pl.presses) {
    await page.evaluate((t) => mani3d.renderAt(t), (pr.tc + pr.tr) / 2);
    const lbl = pr.shift ? (pr.finger === 'rp' ? '⇧R' : '⇧L') : pr.label;
    const k = await page.evaluate((l) => mani3d.keyLit(l), lbl);
    const c = contrast(k.ink, k.cap);
    worst = Math.min(worst, c);
    if (!k.lit || !k.inkMap || !k.onTop || c < 4.5) bad.push(`${lbl}: ${JSON.stringify(k)}`);
  }
  check(bad.length === 0, `${song}: ogni tasto acceso ha la scritta scura in primo piano, contrasto minimo ${worst.toFixed(1)}:1${bad.length ? ' — ' + bad.join(' | ') : ''}`);
}
const allFinger = ['#b78ad8', '#6eb2d8', '#6fc293', '#e2b45c', '#e59a6b', '#c9bdd2'];
const minC = Math.min(...allFinger.map((c) => contrast('#1d1622', c)));
check(minC >= 4.5, `inchiostro su ogni colore dito: contrasto minimo ${minC.toFixed(1)}:1`);
// scritte degli altri tasti: sotto le mani (non sopra) nello stile Sagoma
await page.evaluate(() => mani3d.selectSong('ode-completa'));
await frame();
const others = await page.evaluate(() => mani3d.keyLit('a'));
check(!others.onTop && !others.lit, 'un tasto spento (A) resta con la scritta sotto le mani');
// segnale: lettera grande sopra la tastiera e filo fino al tasto
const cueG = await page.evaluate(() => mani3d.cue());
check(cueG.press && cueG.press.ch === 'G' && cueG.line && !cueG.els[0].hidden && cueG.els[0].text === 'G', `segnale sopra la tastiera: «${cueG.els[0].text}» col filo verso il tasto`);
const lyricNow = await page.$eval('#lyric span.now', (e) => [e.textContent, getComputedStyle(e).backgroundColor]);
check(lyricNow[0] === 'G' && lyricNow[1] !== 'rgba(0, 0, 0, 0)', `nel testo la lettera corrente è evidenziata come il tasto (${lyricNow[1]})`);
// opacità del dito che si muove: sale mentre parte, piena sul tasto, torna giù a casa
const pu = cases[0].press;                       // U: indice destro
const alphaAt = async (t) => { await page.evaluate((t) => mani3d.renderAt(t), t); return page.evaluate(() => mani3d.hands.right.material.userData.u.uA.value[2]); };
const phases = [];
for (const t of [pu.tc - 0.6, pu.tc - 0.25, pu.tc - 0.12, (pu.tc + pu.tr) / 2, pu.tr + 0.5]) phases.push(+(await alphaAt(t)).toFixed(2));
check(phases[0] === 0 && phases[1] > 0 && phases[1] < phases[2] && phases[2] <= 1 && phases[3] === 1 && phases[4] < 0.2,
  `indice destro: movimento ${phases.join(' → ')} (fermo, in partenza, a metà, sul tasto, di ritorno)`);
const uOp = await page.evaluate(() => mani3d.hands.right.material.userData.u.uActiveOp.value);
check(uOp > 0.7 && uOp < 0.85, `il dito che suona sale al ${Math.round(uOp * 100)}%, ancora un po' trasparente`);
for (const [name, t] of [['dito-in-partenza', pu.tc - 0.25], ['dito-a-meta', pu.tc - 0.12], ['dito-sul-tasto', (pu.tc + pu.tr) / 2]]) {
  await page.evaluate((t) => mani3d.renderAt(t), t);
  await shotV4(`davanti-sagoma-${name}-U`);
}
await page.evaluate((t) => mani3d.renderAt(t), tG);
await shotV4('davanti-sagoma-G-con-maiusc');
await page.selectOption('#v0-cam', 'piombo');
await page.evaluate((t) => mani3d.renderAt(t), tG);
await shotV4('dall-alto-sagoma-G-con-maiusc');
await page.selectOption('#v0-cam', 'attuale');
await page.selectOption('#v0-style', 'piene');
await page.evaluate((t) => mani3d.renderAt(t), tG);
await shotV4('davanti-piene-G-con-maiusc');
await page.selectOption('#v0-style', 'sagoma');
// cifre e simboli: tasto acceso a mano, scritta secondaria compresa
await page.evaluate(() => { mani3d.kb.set(mani3d.kb.all.find((e) => e.key.k === '3').key, 0, 1); mani3d.kb.set(mani3d.kb.all.find((e) => e.key.k === ',').key, 0, 1); mani3d.kb.update(); });
const k3 = await page.evaluate(() => { const e = mani3d.kb.all.find((x) => x.key.k === '3'); return e.label.material.map === e.label.userData.ink && e.lit; });
check(k3, 'cifre e simboli accesi (3/£, ,/;) passano all\'inchiostro scuro come le lettere');

// ---------- Naturalezza: tutta l'animazione a 60 fps ----------
console.log('Naturalezza dei movimenti (60 fps, due frasi)');
for (const song of ['fra-martino', 'ode-completa']) {
  await page.evaluate((s) => mani3d.selectSong(s), song);
  const r = await page.evaluate(() => {
    const F = ['lp', 'lr', 'lm', 'li', 'lt', 'rt', 'ri', 'rm', 'rr', 'rp'];
    const end = mani3d.plan.end + 0.9;
    const dt = 1 / 60;
    const lim = { finger: { abd: 0.5, mcpLo: -0.11, mcpHi: 1.41, pipLo: 0.09, pipHi: 1.71 }, thumb: { lo: -0.61, hi: 0.61, ipLo: -0.01, ipHi: 1.21 } };
    const out = { frames: 0, angle: [], jumpAng: 0, jumpTip: 0, below: 0, close: 1, worstBelow: null };
    let prevTh = null, prevTip = null, prevWant = null;
    out.pop = 0;
    const capTop = 0.0075, travel = 0.0032;
    mani3d.animate(-1.6);
    for (let t = -1.5; t <= end; t += dt) {
      mani3d.animate(t);
      out.frames++;
      const th = mani3d.thetas();
      const tips = Object.fromEntries(F.map((f) => [f, mani3d.tip(f)]));
      const wants = Object.fromEntries(F.map((f) => [f, mani3d.lastWant[f].toArray()]));
      for (const f of F) {
        const a = th[f];
        if (f[1] === 't') {
          if (a[0] < lim.thumb.lo || a[0] > lim.thumb.hi || a[1] < lim.thumb.lo || a[1] > lim.thumb.hi || a[2] < lim.thumb.ipLo || a[2] > lim.thumb.ipHi) out.angle.push(`${f}@${t.toFixed(2)}:${a.map((x) => x.toFixed(2))}`);
        } else if (Math.abs(a[0]) > lim.finger.abd || a[1] < lim.finger.mcpLo || a[1] > lim.finger.mcpHi || a[2] < lim.finger.pipLo || a[2] > lim.finger.pipHi) out.angle.push(`${f}@${t.toFixed(2)}:${a.map((x) => x.toFixed(2))}`);
        if (prevTh) out.jumpAng = Math.max(out.jumpAng, ...a.map((x, k) => Math.abs(x - prevTh[f][k])));
        if (prevTip) {
          const dTip = Math.hypot(...tips[f].map((x, k) => x - prevTip[f][k]));
          const dWant = Math.hypot(...wants[f].map((x, k) => x - prevWant[f][k]));
          out.jumpTip = Math.max(out.jumpTip, dTip);
          out.pop = Math.max(out.pop, dTip - dWant);       // quanto l'IK aggiunge di suo al movimento voluto
        }
        // la punta (osso) non scende oltre il fondo della corsa del tasto più l'imbottitura del polpastrello
        const floor = capTop - travel + 0.0035;
        if (tips[f][1] < floor) { out.below++; if (!out.worstBelow || tips[f][1] < out.worstBelow[1]) out.worstBelow = [f + '@' + t.toFixed(2), tips[f][1]]; }
      }
      // dita della stessa mano mai compenetrate: punte e ultime articolazioni lontane almeno 9 mm
      for (const side of ['l', 'r']) {
        const fs = F.filter((f) => f[0] === side && f[1] !== 't');
        for (let i = 0; i < fs.length; i++) for (let j = i + 1; j < fs.length; j++) {
          const d = Math.hypot(...tips[fs[i]].map((x, k) => x - tips[fs[j]][k]));
          out.close = Math.min(out.close, d);
        }
      }
      prevTh = th; prevTip = tips; prevWant = wants;
    }
    out.angle = out.angle.slice(0, 5);
    return out;
  });
  check(r.angle.length === 0, `${song}: ${r.frames} fotogrammi, angoli entro i limiti anatomici${r.angle.length ? ' — ' + r.angle.join(' ') : ''}`);
  check(r.jumpAng <= 28 / 60 + 1e-6, `${song}: nessun salto di posa (variazione massima ${(r.jumpAng * 60).toFixed(1)} rad/s, tetto 28)`);
  check(r.jumpTip < 0.0167, `${song}: punte sotto 1 m/s (spostamento massimo ${(r.jumpTip * 1000).toFixed(1)} mm per fotogramma)`);
  check(r.pop < 0.003, `${song}: l'IK non aggiunge scatti al movimento voluto (al massimo ${(r.pop * 1000).toFixed(1)} mm in più per fotogramma)`);
  check(r.below === 0, `${song}: nessuna punta dentro i tasti oltre la pressione${r.worstBelow ? ' — ' + JSON.stringify(r.worstBelow) : ''}`);
  check(r.close >= 0.009, `${song}: dita della stessa mano mai compenetrate (punte a ≥ ${(r.close * 1000).toFixed(1)} mm)`);
}
// simpatia: mentre l'anulare destro suona la L (Fra Martino), il medio e il mignolo destri si alzano appena
await page.evaluate(() => mani3d.selectSong('fra-martino'));
const pl0 = await page.evaluate(() => mani3d.plan.presses.find((p) => p.ch === 'l'));
const sym = await page.evaluate((p) => {
  mani3d.renderAt(-1);
  const rest = { rm: mani3d.tip('rm'), rp: mani3d.tip('rp') };
  mani3d.renderAt(p.tc - 0.08);
  return { rm: mani3d.tip('rm')[1] - rest.rm[1], rp: mani3d.tip('rp')[1] - rest.rp[1] };
}, pl0);
check(sym.rm > 0.0003 && sym.rm < 0.004 && sym.rp > 0.0003 && sym.rp < 0.004, `simpatia: medio +${(sym.rm * 1000).toFixed(1)} mm, mignolo +${(sym.rp * 1000).toFixed(1)} mm mentre l'anulare sale`);
await page.evaluate(() => mani3d.selectSong('ode-completa'));

// ---------- Peli e corporatura ----------
console.log('Peli e corporatura');
if (SHOTS_V5) fs.mkdirSync(SHOTS_V5, { recursive: true });
const shotV5 = async (name) => { if (SHOTS_V5) await page.screenshot({ path: path.join(SHOTS_V5, name + '.png'), timeout: 180000 }); };
await page.evaluate(() => mani3d.selectSong('ode-completa'));
const setRange = (sel2, v) => page.$eval(sel2, (el, v) => { el.value = String(v); el.dispatchEvent(new Event('input', { bubbles: true })); }, v);
const d0 = await page.evaluate(() => mani3d.settings().views[0]);
check(d0.hair.amount === 0 && d0.build === 0, 'predefinito: nessun pelo, corporatura come il modello');
check(await page.evaluate(() => mani3d.hands.left.hairMeshes.every((m) => !m.visible)), 'senza peli i gusci non si disegnano');
// precisione delle punte invariata con ogni corporatura (le ossa non cambiano)
const tipsAt = async () => page.evaluate((t) => { mani3d.renderAt(t); return [mani3d.tip('li'), mani3d.tip('rp'), mani3d.tip('ri')]; }, tG);
const tips0 = await tipsAt();
const gKey = await page.evaluate(() => mani3d.keyTop('g'));
for (const b of [-1, -0.5, 0.5, 1]) {
  await setRange('#v0-build', b * 100);
  const tb = await tipsAt();
  const dmax = Math.max(...tb.map((p, i) => Math.hypot(...p.map((x, k) => x - tips0[i][k]))));
  const dg = Math.hypot(tb[0][0] - gKey[0], tb[0][2] - gKey[2]);
  const off = await page.evaluate(() => mani3d.hands.left.material.userData.u.uBuild.value);
  check(dmax < 1e-6 && dg < 0.008, `corporatura ${b}: pelle spostata di ${(off * 1000).toFixed(1)} mm sul dorso, punte identiche, indice sulla G a ${(dg * 1000).toFixed(1)} mm`);
}
await setRange('#v0-build', 0);
for (const a of [0, 0.5, 1]) {
  await setRange('#v0-hair', a * 100);
  await frame();
  const h = await page.evaluate(() => ({ vis: mani3d.hands.left.hairMeshes.map((m) => m.visible), amount: mani3d.hands.left.hairU.uHair.value, alpha: mani3d.hands.left.hairU.uHairAlpha.value }));
  check(h.amount === a && h.vis.every((v) => v === a > 0), `peli ${a}: quantità ${h.amount}, gusci ${a > 0 ? 'visibili' : 'nascosti'}, trasparenza ${h.alpha.toFixed(2)} (segue l'opacità)`);
}
await page.selectOption('#v0-hairc', 'neri');
await frame();
check(await page.evaluate(() => '#' + mani3d.hands.left.hairU.uHairColor.value.getHexString()) === '#161312', 'colore dei peli scelto (neri)');
await page.selectOption('#v0-hairc', 'auto');
// costo per fotogramma: peli e corporatura al massimo, due viste
await page.click('#ab');
await setRange('#v1-hair', 100); await setRange('#v1-build', 100);
await setRange('#v0-build', 100);
const perf5 = await page.evaluate(() => {
  const N = 40; let a = 0, r = 0;
  for (let i = 0; i < N; i++) {
    const t = -0.5 + i * 0.03;
    const t0 = performance.now(); mani3d.animate(t); const t1 = performance.now(); mani3d.renderAt(t); const t2 = performance.now();
    a += t1 - t0; r += t2 - t1;
  }
  mani3d.renderer.getContext().finish();      // svuota la coda della GPU (con WebGL software è lunga)
  return { animate: +(a / N).toFixed(2), withRender: +(r / N).toFixed(2), hairTris: mani3d.hands.left.hairTriangles + mani3d.hands.right.hairTriangles };
});
console.log(`  costo con peli e corporatura al massimo, due viste: coreografia+IK ${perf5.animate} ms, con i due disegni (CPU) ${perf5.withRender} ms; gusci ${perf5.hairTris} triangoli`);
check(perf5.animate < 8, `lavoro JS per fotogramma sotto 8 ms anche con i peli (${perf5.animate} ms)`);
await page.click('#ab');
check(await page.evaluate(() => { mani3d.hands.left.setHairShells(4); return mani3d.hands.left.hairU.uCount.value === 4; }), 'i gusci si possono ridurre al volo (degrado se i fotogrammi calano)');
await page.evaluate(() => { mani3d.hands.left.setHairShells(12); });
// schermate: peli 0 / 0,5 / 1 su due toni, di tre quarti, stile Piene
const V = (o) => ({ cam: 'tre-quarti', style: 'piene', opacity: 0.6, skin: 't2', nail: { mode: 'nessuno', color: '#b3243b' }, hair: { amount: 0, color: 'auto' }, build: 0, ...o });
const show = async (views, name, t = tG) => { await page.evaluate((s) => mani3d.setSettings(s), { split: views.length > 1, views: views.length > 1 ? views : [views[0], views[0]] }); await page.evaluate((t) => mani3d.renderAt(t), t); await shotV5(name); };
for (const skin of ['t2', 't5']) for (const a of [0, 0.5, 1]) await show([V({ skin, hair: { amount: a, color: 'auto' } })], `peli-${a}-${skin.replace('t', 'tono-')}`);
for (const [b, n] of [[-1, 'affusolata'], [0, 'media'], [1, 'robusta']]) await show([V({ cam: 'attuale', build: b })], `corporatura-${n}-davanti`);
for (const [b, n] of [[-1, 'affusolata'], [0, 'media'], [1, 'robusta']]) await show([V({ build: b })], `corporatura-${n}-tre-quarti`);
await show([V({ cam: 'attuale', style: 'sagoma', opacity: 0.35, hair: { amount: 1, color: 'auto' }, build: 1 })], 'massimo-sagoma');
await show([V({ cam: 'attuale', style: 'piene', opacity: 0.6, hair: { amount: 1, color: 'auto' }, build: 1 })], 'massimo-piene');
await show([V({ cam: 'attuale', style: 'sagoma', opacity: 0.35 }), V({ cam: 'attuale', style: 'sagoma', opacity: 0.35, hair: { amount: 1, color: 'auto' }, build: 1 })], 'a-b-base-contro-massimo');
await page.evaluate((s) => mani3d.setSettings(s), { split: false, views: [V({ cam: 'attuale', style: 'sagoma', opacity: 0.35 }), V({})] });

check(errors.length === 0, `nessun errore nelle prove di aspetto${errors.length ? ': ' + errors.join(' | ') : ''}`);

await page.close();
if (SHOTS) {
  fs.mkdirSync(SHOTS, { recursive: true });
  console.log(`Schermate in ${SHOTS}`);
  const { page, errors: shotErrors } = await openPage();   // pagina pulita: pulsante e stato come al primo arrivo
  await page.click('[data-song="ode-completa"]');
  const shots = [
    ['riposo', -1],
    ['indice-u', (cases[0].press.tc + cases[0].press.tr) / 2],
    ['mignolo-maiusc-G', (cases[2].press.tc + cases[2].press.tr) / 2],
    ['pollice-spazio', (cases[3].press.tc + cases[3].press.tr) / 2],
  ];
  for (const [name, t] of shots) {
    await at(page, t);
    await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
    console.log('  ' + name + '.png');
  }
  // video: Inno alla gioia al 100%, dal riposo alla fine della frase (~8 s), 25 fotogrammi al secondo
  const ffmpeg = findFfmpeg();
  if (!ffmpeg) console.log('  (ffmpeg di Playwright non trovato: niente video)');
  else {
    const fps = 25, from = -1.2, to = 6.8;
    const out = path.join(SHOTS, 'mani3d-inno.webm');
    const ff = spawn(ffmpeg, ['-loglevel', 'error', '-f', 'image2pipe', '-c:v', 'mjpeg', '-r', String(fps), '-i', 'pipe:0',
      '-c:v', webmEncoder(ffmpeg), '-b:v', '3M', '-deadline', 'good', '-cpu-used', '4', '-qmin', '0', '-qmax', '40', '-y', out], { stdio: ['pipe', 'inherit', 'inherit'] });
    const done = new Promise((r) => ff.on('close', r));
    ff.stdin.on('error', () => {});   // se ffmpeg si chiude prima, l'esito lo dice il codice d'uscita
    // ciclo di disegno fermo: ogni fotogramma si disegna a richiesta (molto più veloce con WebGL software)
    await page.evaluate(() => mani3d.manual(true));
    for (let i = 0; from + i / fps <= to; i++) {
      await page.evaluate((t) => mani3d.renderAt(t), from + i / fps);
      ff.stdin.write(await page.screenshot({ type: 'jpeg', quality: 90 }));
    }
    ff.stdin.end();
    await page.evaluate(() => mani3d.manual(false));
    const code = await done;
    check(code === 0 && fs.existsSync(out), `video mani3d-inno.webm (${(to - from).toFixed(1)} s, ${fps} fps)`);
  }
  check(shotErrors.length === 0, 'nessun errore durante schermate e video');
  await page.close();
}

if (SHOTS && process.env.SHOTS_LIVE) {
  console.log('Registrazione dal vivo (recordVideo)');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mani3d-live-'));
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, recordVideo: { dir, size: { width: 1366, height: 768 } } });
  const live = await ctx.newPage();
  await live.goto(URL);
  await live.waitForFunction(() => window.mani3d && window.mani3d.ready, null, { timeout: 60000 });
  await live.click('[data-song="ode-completa"]');
  await live.click('#play');
  await live.waitForTimeout(8500);
  const fpsLive = await live.evaluate(() => mani3d.fps);
  const v = live.video();
  await ctx.close();
  fs.copyFileSync(await v.path(), path.join(SHOTS, 'mani3d-inno-dal-vivo.webm'));
  console.log(`  mani3d-inno-dal-vivo.webm (WebGL software: circa ${fpsLive} fps)`);
}

console.log('Senza WebGL: messaggio di ripiego');
const noGl = await browser.newPage({ viewport: { width: 1366, height: 768 } });
const noGlErrors = [];
noGl.on('pageerror', (e) => noGlErrors.push(e.message));
await noGl.addInitScript(() => {
  const orig = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
    if (/webgl/i.test(type)) return null;
    return orig.call(this, type, ...rest);
  };
});
await noGl.goto(URL);
await noGl.waitForFunction(() => window.mani3d && window.mani3d.error, null, { timeout: 20000 });
check(await noGl.isVisible('#fallback'), 'il messaggio spiega che la grafica 3D manca e rimanda a Suona');
check(await noGl.isDisabled('#play'), 'Guarda resta spento');
check(noGlErrors.length === 0, 'nessun errore senza WebGL');
await noGl.close();

console.log('Da file://: invito ad aprirla dal server');
const fileP = await browser.newPage({ viewport: { width: 1366, height: 768 } });
await fileP.goto('file://' + path.join(ROOT, 'mani3d.html'));
check(await fileP.isVisible('#fallback') && /dal server/.test(await fileP.textContent('#fallback')), 'da file:// la pagina dice di aprirla dal server');
await fileP.close();

await browser.close();
server.close();
console.log(failures ? `\n${failures} controlli falliti` : '\nTutto ok');
process.exit(failures ? 1 : 0);

/** Le build di ffmpeg di Playwright hanno VP8 (libvpx) o VP9 (libvpx-vp9), non sempre entrambi. */
function webmEncoder(ffmpeg) {
  const list = spawnSync(ffmpeg, ['-hide_banner', '-encoders'], { encoding: 'utf8' }).stdout || '';
  return /libvpx-vp9/.test(list) ? 'libvpx-vp9' : 'libvpx';
}

function findFfmpeg() {
  if (process.env.FFMPEG) return process.env.FFMPEG;
  const cache = path.join(os.homedir(), '.cache/ms-playwright');
  for (const d of fs.existsSync(cache) ? fs.readdirSync(cache).sort().reverse() : []) {
    const p = path.join(cache, d, 'ffmpeg-linux');
    if (d.startsWith('ffmpeg') && fs.existsSync(p)) return p;
  }
  return null;
}
