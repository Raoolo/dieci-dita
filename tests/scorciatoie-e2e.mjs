// e2e della pagina Scorciatoie (scorciatoie.html) con Playwright e un server temporaneo su 127.0.0.1.
//   node tests/scorciatoie-e2e.mjs
//   SHOTS=/tmp/scorciatoie-schermate node tests/scorciatoie-e2e.mjs   # anche le schermate (1366x768 e 1920x1080)
// Mani 3D con WebGL software (SwiftShader). Le combinazioni pericolose si mandano davvero (Ctrl+W, Ctrl+T, Alt+F4…):
// Playwright non le fa arrivare al browser come comandi, quindi il test controlla solo che la pagina non le fermi
// (defaultPrevented falso) e che non contino; che il browser non le possa fermare resta una prova a mano.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, launchOptions } from './pw.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = process.env.SHOTS || '';
const KEY = 'dieciDita.scorciatoie.v1';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.glb': 'model/gltf-binary',
  '.mp3': 'audio/mpeg', '.woff2': 'font/woff2', '.css': 'text/css', '.json': 'application/json', '.md': 'text/plain' };
const server = http.createServer((req, res) => {
  const file = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]));
  if (!file.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const ORIGIN = `http://127.0.0.1:${server.address().port}`;
const PAGE = ORIGIN + '/scorciatoie.html';

let failures = 0;
function check(cond, msg) { if (cond) console.log('  ok  ' + msg); else { failures++; console.log('  NO  ' + msg); } }
const browser = await chromium.launch(launchOptions(['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required']));
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png'), timeout: 120000 }); };

/** Apre la pagina. hands: '2d' | '3d'; platform: 'pc' | 'mac'; fast: passi senza attesa. */
async function open({ viewport = { width: 1366, height: 768 }, hands = '2d', platform = 'pc', detected = null, fast = true, url = PAGE, seed = null, perms = true, log = true, ready = () => window.DDScApp } = {}) {
  const ctx = await browser.newContext({ viewport });
  if (perms) await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: ORIGIN });
  await ctx.addInitScript(([h, p, f, k, s, d, l]) => {
    if (l) window.DD_SC_LOG = true;   // registro dei messaggi di stato (S.said): solo nei test
    window.DD_HANDS_FORCE = h; window.DD_HANDS_NO_GUARD = true; if (p) window.DD_SC_PLATFORM = p; if (d) window.DD_SC_DETECTED = d; if (f) window.DD_SC_FAST = true;
    if (s && !sessionStorage.getItem('seeded')) { localStorage.setItem(k, JSON.stringify(s)); sessionStorage.setItem('seeded', '1'); }
    // registro: ogni keydown arriva qui dopo gli ascoltatori della pagina (bolla su window), con defaultPrevented
    window.__keys = [];
    window.addEventListener('keydown', (e) => window.__keys.push({ key: e.key, ctrl: e.ctrlKey, alt: e.altKey, shift: e.shiftKey, meta: e.metaKey, prevented: e.defaultPrevented }));
  }, [hands, platform, fast, KEY, seed, detected, log]);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto(url);
  await page.waitForFunction(ready);
  return { page, ctx, errors };
}
const H = (page, fn, arg) => page.evaluate(fn, arg);
const step = (page) => H(page, () => { const s = DDScApp.S.session && DDScApp.S.session.step; return s ? { id: s.id, pass: s.pass, errors: s.errors, practice: s.practice } : null; });
const idx = (page) => H(page, () => DDScApp.S.session.idx);
async function waitIdx(page, n) { await page.waitForFunction((n) => DDScApp.S.session.idx >= n && !DDScApp.S.busy, n); }
const field = (page) => H(page, () => { const f = document.getElementById('field'); return { v: f.value, a: f.selectionStart, b: f.selectionEnd, focus: document.activeElement === f }; });

/** Suona tutto un giro simulato sulla tastiera disegnata (prima i modificatori, poi il tasto); una stonatura al primo passo se `miss`. */
async function playSim(page, platform, miss = false) {
  for (let guard = 0; guard < 40; guard++) {
    const st = await step(page);
    if (!st) break;
    const n = await idx(page);
    const fs = await H(page, ([id, p]) => { const D = window.DDSc; return D.fingersFor(D.comboFor(D.byId(id), p), p, 'it'); }, [st.id, platform]);
    for (const f of fs.filter((x) => x.role === 'mod')) await page.click(`#fake-kb [data-code="${f.code}"]`);
    if (n === 0 && miss) {
      await page.click('#fake-kb [data-code="KeyY"]');
      for (const f of fs.filter((x) => x.role === 'mod')) await page.click(`#fake-kb [data-code="${f.code}"]`);
    }
    await page.click(`#fake-kb [data-code="${fs.find((x) => x.role === 'key').code}"]`);
    await page.waitForFunction((n) => DDScApp.S.view === 'summary' || (DDScApp.S.session.idx > n && !DDScApp.S.busy), n);
    if (await H(page, () => DDScApp.S.view === 'summary' || DDScApp.S.session.finished)) break;
  }
  await page.waitForSelector('#summary:not(.hidden)');
}

// ====================== Elenco dei livelli ======================
console.log('Elenco dei livelli, intestazione, link reciproco');
{
  const { page, ctx, errors } = await open();
  const nav = await page.$$eval('.site-nav a', (as) => as.map((a) => [a.textContent, a.getAttribute('href'), a.getAttribute('aria-current')]));
  check(JSON.stringify(nav) === JSON.stringify([['Suona', 'suona.html', null], ['Scorciatoie', 'scorciatoie.html', 'page']]), 'intestazione: Suona e Scorciatoie (corrente)');
  const lv = await page.$$eval('#level-list > li', (ls) => ls.map((l) => l.dataset.level));
  check(lv.join(',') === 'testo,muoversi,browser,schede,sistema,attenzione', 'sei livelli in ordine: ' + lv.join(','));
  check(await page.isVisible('.lv-warn'), 'livello Attenzione segnato');
  check(!(await page.isVisible('.phone-note')), 'niente avviso del telefono sul computer');
  const links = await page.$$eval('a[href]', (as) => as.map((a) => a.getAttribute('href')).filter((h) => /index\.html|lab\.html|prova=1/.test(h)));
  check(links.length === 0, 'nessun link alle pagine vecchie');
  await shot(page, '01-livelli-1366');
  check(errors.length === 0, 'nessun errore: ' + errors.join(' | '));
  await ctx.close();
}

// ====================== Livello 1: dal vivo nel campo ======================
console.log('Livello 1 dal vivo: seleziona tutto, copia, incolla, taglia, annulla, ripeti funzionano e contano');
{
  const { page, ctx, errors } = await open();
  await page.click('[data-start="testo"]');
  check((await step(page)).id === 'seleziona-tutto', 'primo passo: Seleziona tutto');
  check((await field(page)).focus, 'il campo ha il fuoco');
  await page.click('#fake-kb [data-code="KeyA"]', { force: true });
  check((await field(page)).focus && (await step(page)).errors === 0, 'un clic sulla tastiera disegnata non toglie il fuoco e non conta');
  // la scrittura normale non conta mai come errore
  await page.keyboard.type('ciao');
  check((await step(page)).errors === 0, 'scrivere lettere non è una stonatura');
  await H(page, () => { const f = document.getElementById('field'); f.value = 'Il mare è calmo stasera.'; f.setSelectionRange(0, 0); });
  await page.keyboard.press('Control+a');
  let f = await field(page);
  check(f.a === 0 && f.b === f.v.length, 'Ctrl+A ha selezionato tutto il testo davvero');
  await waitIdx(page, 1);
  check((await step(page)).id === 'copia', 'passo 2: Copia');
  f = await field(page);
  check(f.v.slice(f.a, f.b) === 'mare', 'selezione preparata: «mare»');
  // un errore: Ctrl+B non è Copia
  await page.keyboard.press('Control+b');
  check((await step(page)).errors === 1, 'Ctrl+B conta come stonatura');
  check(/non è «Copia»/.test(await page.textContent('#sc-status')), 'messaggio di errore chiaro');
  await page.keyboard.press('Control+c');
  await waitIdx(page, 2);
  check(await H(page, () => DDScApp.S.said.some((t) => /appunti ora c’è «mare»/.test(t))), 'Copia dice cosa c’è negli appunti: «mare»');
  // Incolla: frase con il buco selezionato, la parola copiata lo riempie
  check((await step(page)).id === 'incolla', 'passo 3: Incolla');
  f = await field(page);
  check(f.v === 'Il ___ è calmo stasera.' && f.v.slice(f.a, f.b) === '___', 'Incolla parte da una frase col buco selezionato');
  check(/Incollaci «mare», che hai appena copiato/.test(await page.textContent('#sc-task')), 'la consegna ricorda la parola copiata: ' + await page.textContent('#sc-task'));
  await page.keyboard.press('Control+v');
  f = await field(page);
  check(f.v === 'Il mare è calmo stasera.', 'Ctrl+V completa la frase: ' + JSON.stringify(f.v));
  await waitIdx(page, 3);
  check(await H(page, () => DDScApp.S.said.some((t) => /frase è completa/.test(t))), 'la pagina dice che la frase è completa');
  // Taglia: la parola fuori posto sparisce, poi si rimette al posto giusto con Incolla
  check((await step(page)).id === 'taglia', 'passo 4: Taglia');
  f = await field(page);
  check(f.v === 'Il mare è stasera calmo.' && f.v.slice(f.a, f.b) === ' calmo', 'Taglia parte da «calmo» fuori posto e selezionata');
  await page.keyboard.press('Control+x');
  await page.waitForFunction(() => !!DDScApp.S.after);
  f = await field(page);
  check(f.v === 'Il mare è stasera.' && f.a === 9 && f.b === 9, 'Ctrl+X: «calmo» sparita, cursore dopo «è»: ' + JSON.stringify(f));
  check(await page.isVisible('#btn-skip') && /Incollala dopo «è»/.test(await page.textContent('#sc-status')), 'la pagina invita a rimetterla con Incolla');
  const fitCut = await H(page, () => ({ kb: document.getElementById('fake-kb').getBoundingClientRect().bottom, vh: innerHeight }));
  check(fitCut.kb <= fitCut.vh + 1, `1366: col messaggio e «Vai avanti» la tastiera resta in vista (${Math.round(fitCut.kb)} ≤ ${fitCut.vh})`);
  check((await idx(page)) === 4 && (await step(page)).id === 'annulla', 'il passo Taglia conta già');
  await page.keyboard.press('Control+v');
  f = await field(page);
  check(f.v === 'Il mare è calmo stasera.', 'Ctrl+V la rimette al posto giusto: ' + JSON.stringify(f.v));
  await page.waitForFunction(() => !DDScApp.S.busy && DDScApp.S.session.idx === 4);
  check(await H(page, () => DDScApp.S.said.some((t) => /tornata al posto giusto/.test(t))), 'la pagina dice che la parola è tornata');
  // Annulla: una modifica evidenziata appena fatta, Ctrl+Z la toglie
  f = await field(page);
  check(f.v === 'Il mare è calmo stasera. Domani piove.' && f.v.slice(f.a, f.b) === ' Domani piove.', 'Annulla parte da una modifica appena fatta ed evidenziata');
  await page.keyboard.press('Control+z');
  check((await field(page)).v === 'Il mare è calmo stasera.', 'Ctrl+Z toglie proprio quella modifica');
  await waitIdx(page, 5);
  check(await H(page, () => DDScApp.S.said.some((t) => /Tolto «Domani piove\.».*com’era/.test(t))), 'la pagina dice cosa ha tolto');
  // Ripeti: segue l'annullamento appena fatto nello stesso campo
  check((await step(page)).id === 'ripeti', 'passo 6: Ripeti');
  check((await field(page)).v === 'Il mare è calmo stasera.' && /Hai appena annullato/.test(await page.textContent('#sc-task')), 'Ripeti continua dal campo di Annulla');
  await page.keyboard.press('Control+y');
  check((await field(page)).v === 'Il mare è calmo stasera. Domani piove.', 'Ctrl+Y rimette la modifica annullata');
  await waitIdx(page, 6);
  check(await H(page, () => DDScApp.S.said.some((t) => /Rimesso «Domani piove\.»/.test(t))), 'la pagina dice cosa è tornato');
  check((await step(page)).id === 'cancella-parola', 'passo 7: Cancella una parola');
  f = await field(page);
  check(f.v === 'Il mare è calmo stasera.' && f.a === f.v.length - 1, 'Cancella una parola parte col cursore dopo «stasera»');
  await page.keyboard.press('Control+Backspace');
  check((await field(page)).v === 'Il mare è calmo .', 'Ctrl+Backspace toglie «stasera»: ' + (await field(page)).v);
  await waitIdx(page, 7);
  check(await H(page, () => DDScApp.S.said.some((t) => /Tolto «stasera»/.test(t))), 'la pagina dice cosa ha cancellato');
  check((await step(page)).pass === 2, 'poi il giro a memoria');
  // le scorciatoie del campo non si fermano mai; quelle del browser nel campo sì (Ctrl+S per sbaglio)
  const kk = await H(page, () => window.__keys.filter((k) => k.ctrl && /^[acvxz]$/i.test(k.key)).map((k) => k.prevented));
  check(kk.length >= 6 && kk.every((p) => !p), 'copia, incolla, taglia, annulla, seleziona tutto: mai fermate dalla pagina');
  await page.keyboard.press('Control+s');
  check(await H(page, () => window.__keys.at(-1).prevented), 'Ctrl+S per sbaglio nel campo: fermata (niente finestra di salvataggio)');
  // Bloc Maiusc e accordi: il registro audio ha basso e accordi
  const log = await H(page, () => DDScApp.audio.log.map((e) => e.type));
  check(log.includes('bass') && log.filter((t) => t === 'chord').length === 7, 'Ctrl tenuto suona il basso, ogni scorciatoia giusta un accordo: ' + log.join(','));
  // AltGr (Ctrl+Alt su Windows) per scrivere @ non conta mai
  const e0 = (await step(page)).errors;
  await page.keyboard.press('Control+Alt+KeyQ');
  check((await step(page)).errors === e0, 'Ctrl+Alt (AltGr) ignorato');
  check(errors.length === 0, 'nessun errore: ' + errors.join(' | '));
  await ctx.close();
}

// ====================== Campo di prova: l'effetto si vede ======================
/** Suona la combinazione del passo dal vivo e aspetta il passo dopo. */
async function playField(page, keys) { const n = await idx(page); await page.keyboard.press(keys); await waitIdx(page, n + 1); }
const said = (page, re) => H(page, ([src, fl]) => DDScApp.S.said.some((t) => new RegExp(src, fl).test(t)), [re.source, re.flags]);

console.log('Campo di prova: la scheda separa «Cosa fa» e «Quando serve»; il giro a memoria resta coerente');
{
  const { page, ctx, errors } = await open();
  await page.click('[data-start="testo"]');
  const lines = await page.$$eval('#sc-does .does-line', (ls) => ls.map((l) => [l.textContent, Math.round(l.getBoundingClientRect().top)]));
  check(lines.length === 2 && /^Cosa fa:/.test(lines[0][0]) && /^Quando serve:/.test(lines[1][0]) && lines[1][1] > lines[0][1], '«Cosa fa:» e, a capo, «Quando serve:»: ' + JSON.stringify(lines));
  // giro guidato veloce
  await playField(page, 'Control+a');
  await playField(page, 'Control+c');
  await playField(page, 'Control+v');
  await page.keyboard.press('Control+x');
  await page.waitForFunction(() => !!DDScApp.S.after);
  await page.click('#btn-skip');
  await waitIdx(page, 4);
  check((await step(page)).id === 'annulla' && !(await page.isVisible('#btn-skip')), '«Vai avanti senza incollare» porta ad Annulla');
  await playField(page, 'Control+z');
  await playField(page, 'Control+y');
  await playField(page, 'Control+Backspace');
  // a memoria: stessa storia, stessi effetti
  check((await step(page)).pass === 2, 'giro a memoria');
  await playField(page, 'Control+a');
  await playField(page, 'Control+c');
  check((await field(page)).v === 'Il ___ è calmo stasera.', 'a memoria Incolla ha di nuovo il buco');
  await playField(page, 'Control+v');
  check(await said(page, /frase è completa: al posto di «___» ora c’è «mare»/), 'a memoria la frase si completa');
  await page.keyboard.press('Control+x');
  await page.waitForFunction(() => !!DDScApp.S.after);
  await page.keyboard.press('Control+v');
  await page.waitForFunction(() => !DDScApp.S.busy && DDScApp.S.session.idx === 11);
  check((await field(page)).v.startsWith('Il mare è calmo stasera.'), 'a memoria Taglia e poi Incolla: ' + (await field(page)).v);
  await playField(page, 'Control+z');
  check((await step(page)).id === 'ripeti' && /Hai appena annullato/.test(await page.textContent('#sc-task')), 'a memoria Ripeti segue l’annullamento appena fatto');
  await page.keyboard.press('Control+Shift+z');
  check((await field(page)).v === 'Il mare è calmo stasera. Domani piove.', 'Ctrl+Maiusc+Z rimette la modifica');
  await waitIdx(page, 13);
  await page.keyboard.press('Control+Backspace');
  await page.waitForSelector('#summary:not(.hidden)');
  check(/A memoria al primo colpo\s*7 su 7/.test(await page.textContent('#su-numbers')), 'riepilogo: 7 su 7 a memoria');
  check(errors.length === 0, 'nessun errore: ' + errors.join(' | '));
  await ctx.close();
}

console.log('Campo di prova: se negli appunti c’è altro, il gioco lo dice e la frase lo mostra');
{
  const { page, ctx, errors } = await open();
  await page.click('[data-start="testo"]');
  await playField(page, 'Control+a');
  // al passo Copia si copia «calmo» invece di «mare»
  await H(page, () => document.getElementById('field').setSelectionRange(10, 15));
  await playField(page, 'Control+c');
  check(await said(page, /appunti ora c’è «calmo»/), 'Copia dice cosa è stato copiato davvero');
  check(/ultima cosa copiata qui è «calmo»: incollerai quella/.test(await page.textContent('#sc-task')), 'la consegna di Incolla avvisa: ' + await page.textContent('#sc-task'));
  await page.keyboard.press('Control+v');
  check((await field(page)).v === 'Il calmo è calmo stasera.', 'incollato «calmo» nel buco');
  await waitIdx(page, 3);
  check(await said(page, /Negli appunti c’era «calmo», non «mare»/), 'il gioco dice che negli appunti c’era altro');
  check((await step(page)).errors === 0 && (await step(page)).id === 'taglia', 'non è una stonatura: Incolla ha funzionato');
  await ctx.close();
  // appunti cambiati fuori dal gioco
  const o = await open();
  await o.page.click('[data-start="testo"]');
  await playField(o.page, 'Control+a');
  await playField(o.page, 'Control+c');
  await H(o.page, () => navigator.clipboard.writeText('gatto'));
  await o.page.keyboard.press('Control+v');
  check((await field(o.page)).v === 'Il gatto è calmo stasera.', 'appunti con «gatto»: si vede nella frase');
  await waitIdx(o.page, 3);
  check(await said(o.page, /Negli appunti c’era «gatto», non «mare»/), 'e il gioco lo dice');
  check(errors.length === 0 && o.errors.length === 0, 'nessun errore: ' + [...errors, ...o.errors].join(' | '));
  await o.ctx.close();
}

console.log('Campo di prova: Ripeti senza l’annullamento appena fatto: il gioco scrive e annulla, e lo dice');
{
  const { page, ctx, errors } = await open({ fast: false });
  await page.click('[data-start="testo"]');
  await H(page, () => { const S = DDScApp.S; S.session.idx = 4; DDScApp.renderStep(); });
  check((await step(page)).id === 'annulla', 'passo Annulla');
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(150);
  await page.keyboard.type('x');                 // durante l'attesa: la cronologia di Ripeti si perde
  await page.waitForFunction(() => DDScApp.S.session.idx === 5 && !DDScApp.S.busy);
  check(/ha scritto «\s?Domani piove\.» e l’ha subito annullato/.test(await page.textContent('#sc-task')), 'consegna da capo: ' + await page.textContent('#sc-task'));
  check((await field(page)).v === 'Il mare è calmo stasera.', 'campo pronto da rifare');
  await page.keyboard.press('Control+y');
  check((await field(page)).v === 'Il mare è calmo stasera. Domani piove.', 'Ctrl+Y rimette quello che il gioco ha annullato');
  // niente da annullare: la combinazione conta, il gioco dice che il campo non è cambiato
  await page.waitForFunction(() => !DDScApp.S.busy);
  await H(page, () => { const S = DDScApp.S; S.session.idx = 4; DDScApp.renderStep();
    const f = document.getElementById('field'); const c = f.cloneNode(false); f.replaceWith(c); c.value = 'Il mare è calmo stasera.'; c.focus(); });
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(100);
  check(/non c’era niente da annullare/.test(await page.textContent('#sc-status')), 'Annulla a vuoto: ' + await page.textContent('#sc-status'));
  check(errors.length === 0, 'nessun errore: ' + errors.join(' | '));
  await ctx.close();
}

console.log('Review campo: cambio tastiera dopo Taglia, Incolla fuori posto, Ripeti con un’altra cronologia, appunti e registro');
{
  // 1. cambio tastiera mentre si aspetta Incolla dopo Taglia: l'attesa resta, poi Incolla e il primo Annulla contano
  const { page, ctx, errors } = await open();
  await page.click('[data-start="testo"]');
  await playField(page, 'Control+a');
  await playField(page, 'Control+c');
  await playField(page, 'Control+v');
  await page.keyboard.press('Control+x');
  await page.waitForFunction(() => !!DDScApp.S.after);
  await page.click('[data-layout="us"]');
  await page.waitForTimeout(100);
  check(await H(page, () => !!DDScApp.S.after && DDScApp.S.busy) && await page.isVisible('#btn-skip'), 'dopo il cambio di tastiera si aspetta ancora Incolla, con «Vai avanti»');
  check((await field(page)).v === 'Il mare è stasera.', 'il campo di Taglia resta quello: ' + (await field(page)).v);
  await H(page, () => { const f = document.getElementById('field'); f.focus(); f.setSelectionRange(9, 9); });
  await page.keyboard.press('Control+v');
  await page.waitForFunction(() => !DDScApp.S.busy && DDScApp.S.session.idx === 4);
  check(await said(page, /tornata al posto giusto/), 'Incolla dopo il cambio di tastiera rimette la parola');
  check((await field(page)).v === 'Il mare è calmo stasera. Domani piove.', 'Annulla parte dal suo campo preparato: ' + (await field(page)).v);
  await playField(page, 'Control+z');
  check(await said(page, /Tolto «Domani piove\.».*com’era/), 'il primo Annulla dopo il cambio conta e dice cosa ha tolto');
  check(errors.length === 0, 'nessun errore: ' + errors.join(' | '));
  await ctx.close();
}
{
  // 2. Incolla: la frase giusta conta, non solo la parola incollata
  const { page, ctx, errors } = await open();
  await page.click('[data-start="testo"]');
  await playField(page, 'Control+a');
  await playField(page, 'Control+c');
  await page.keyboard.press('End');
  await page.keyboard.press('Control+v');
  check((await field(page)).v === 'Il ___ è calmo stasera.mare', 'Fine e poi Incolla: «mare» in fondo');
  await waitIdx(page, 3);
  check(!(await said(page, /frase è completa/)), 'non si dice «frase completa» se il buco è ancora lì');
  check(await said(page, /buco «___» è ancora lì/), 'si dice che il buco è rimasto: ' + await H(page, () => DDScApp.S.said.at(-1)));
  check(await H(page, () => DDScApp.S.pasted === null), 'finito Incolla, il contenuto incollato non resta in memoria');
  // Taglia, una lettera scritta per sbaglio: si aspetta ancora Incolla
  await page.keyboard.press('Control+x');
  await page.waitForFunction(() => !!DDScApp.S.after);
  await page.keyboard.type('k');
  await page.waitForTimeout(80);
  check(await H(page, () => !!DDScApp.S.after) && await page.isVisible('#btn-skip'), 'una lettera scritta non chiude l’attesa di Incolla');
  await page.keyboard.press('Backspace');
  // Home e Incolla: «calmo» all'inizio non è il posto giusto
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('Control+v');
  await page.waitForFunction(() => !DDScApp.S.after);
  check((await field(page)).v === ' calmoIl mare è stasera.', 'incollata all’inizio: ' + (await field(page)).v);
  check(!(await said(page, /tornata al posto giusto/)), 'non si dice «al posto giusto» se la frase è un’altra');
  check(await said(page, /non è il posto giusto|Tagliare e incollare sposta il testo/i), 'si dice cosa è successo: ' + await H(page, () => DDScApp.S.said.at(-1)));
  await page.waitForFunction(() => !DDScApp.S.busy && DDScApp.S.session.idx === 4);
  check(await H(page, () => DDScApp.S.pasted === null), 'finita l’attesa, niente appunti in memoria');
  // 3. Annulla da menu, poi X, poi Ctrl+Z: la cronologia rifarebbe X, quindi Ripeti si prepara da capo
  await H(page, () => { const f = document.getElementById('field'); f.focus(); document.execCommand('undo'); });
  check((await field(page)).v === 'Il mare è calmo stasera.', 'annullato col menu (fuori dalla combinazione)');
  await page.keyboard.press('End');
  await page.keyboard.type('X');
  await page.keyboard.press('Control+z');
  await waitIdx(page, 5);
  check((await step(page)).id === 'ripeti', 'passo Ripeti');
  check(/ha scritto «\s?Domani piove\.» e l’ha subito annullato/.test(await page.textContent('#sc-task')), 'Ripeti si prepara da capo: ' + await page.textContent('#sc-task'));
  await page.keyboard.press('Control+y');
  check((await field(page)).v === 'Il mare è calmo stasera. Domani piove.', 'Ctrl+Y rifà proprio «Domani piove.»: ' + (await field(page)).v);
  check(errors.length === 0, 'nessun errore: ' + errors.join(' | '));
  await ctx.close();
}
{
  // 4. senza il segnale dei test, la pagina non tiene il registro dei messaggi; gli appunti incollati non restano fuori dal passo
  const { page, ctx, errors } = await open({ log: false });
  await page.click('[data-start="testo"]');
  await playField(page, 'Control+a');
  await playField(page, 'Control+c');
  await page.keyboard.press('Control+v');
  await page.waitForTimeout(50);
  check(await H(page, () => DDScApp.S.said.length === 0), 'registro dei messaggi vuoto fuori dai test');
  await waitIdx(page, 3);
  await page.click('#btn-back').catch(() => {});
  await H(page, () => { const f = document.getElementById('field'); f.focus(); });
  check(await H(page, () => DDScApp.S.pasted === null), 'niente contenuto incollato in memoria');
  check(errors.length === 0, 'nessun errore: ' + errors.join(' | '));
  await ctx.close();
}

console.log('Campo di prova: movimento e selezione partono da uno stato in cui l’effetto si vede, e lo dicono');
{
  const { page, ctx, errors } = await open();
  await page.click('[data-start="muoversi"]');
  const want = [
    ['Control+ArrowRight', /cursore ora è qui: «Scrivere ?▏ ?con/],          // Windows: inizio della parola dopo; Linux: fine della parola
    ['Control+ArrowLeft', /cursore ora è qui: «.*il ▏pianoforte/],
    ['End', /cursore ora è in fondo alla riga/],
    ['Home', /cursore ora è all’inizio della riga/],
    ['Shift+ArrowRight', /Selezionato: «S»/],
    ['Control+Shift+ArrowRight', /Selezionato: «Scrivere/],
    ['Shift+End', /Selezionato: «con dieci dita è come suonare il pianoforte\.»/],
    ['Control+Home', /cursore ora è all’inizio del testo/],
    ['Control+End', /cursore ora è in fondo al testo/],
  ];
  for (const [keys, re] of want) {
    const st = await step(page);
    const before = await field(page);
    await playField(page, keys);
    check(await said(page, re), `${st.id}: ${keys} da ${before.a}-${before.b}: ` + await H(page, () => DDScApp.S.said.at(-1)));
  }
  check(errors.length === 0, 'nessun errore: ' + errors.join(' | '));
  await ctx.close();
}

if (SHOTS) {
  console.log('Campo di prova: schermate prima e dopo (Incolla, Taglia, Annulla, Ripeti, Cancella una parola)');
  const { page, ctx, errors } = await open({ fast: false });
  await page.click('[data-start="testo"]');
  const until = (n) => page.waitForFunction((n) => DDScApp.S.session.idx === n && !DDScApp.S.busy, n);
  await page.keyboard.press('Control+a'); await until(1);
  await page.keyboard.press('Control+c'); await until(2);
  await shot(page, 'campo-1-incolla-prima');
  await page.keyboard.press('Control+v'); await page.waitForTimeout(250);
  await shot(page, 'campo-2-incolla-dopo');
  await until(3);
  await shot(page, 'campo-3-taglia-prima');
  await page.keyboard.press('Control+x'); await page.waitForFunction(() => !!DDScApp.S.after); await page.waitForTimeout(150);
  await shot(page, 'campo-4-taglia-dopo');
  await page.keyboard.press('Control+v'); await page.waitForTimeout(250);
  await shot(page, 'campo-5-taglia-rimessa');
  await until(4);
  await shot(page, 'campo-6-annulla-prima');
  await page.keyboard.press('Control+z'); await page.waitForTimeout(250);
  await shot(page, 'campo-7-annulla-dopo');
  await until(5);
  await shot(page, 'campo-8-ripeti-prima');
  await page.keyboard.press('Control+y'); await page.waitForTimeout(250);
  await shot(page, 'campo-9-ripeti-dopo');
  await until(6);
  await shot(page, 'campo-10-cancella-parola-prima');
  await page.keyboard.press('Control+Backspace'); await page.waitForTimeout(250);
  await shot(page, 'campo-11-cancella-parola-dopo');
  check(errors.length === 0, 'nessun errore: ' + errors.join(' | '));
  await ctx.close();
}

// ====================== Livello 2: selezione e movimento ======================
console.log('Livello 2: movimento e selezione dal vivo');
{
  const { page, ctx, errors } = await open();
  await page.click('[data-start="muoversi"]');
  const T2 = 'Scrivere con dieci dita è come suonare il pianoforte.';
  check((await step(page)).id === 'parola-dopo', 'primo passo: Parola successiva');
  await page.keyboard.press('Control+ArrowRight');
  const f1 = await field(page);
  check(f1.a > 0 && f1.a <= 9 && f1.a === f1.b, 'Ctrl+→ ha spostato il cursore di una parola: ' + f1.a);
  await waitIdx(page, 1);
  await page.keyboard.press('Control+ArrowLeft');
  check((await field(page)).a < T2.length, 'Ctrl+← indietro di una parola');
  await waitIdx(page, 2);
  check((await step(page)).id === 'fine-riga', 'Fine della riga');
  await page.keyboard.press('ArrowLeft');
  check((await step(page)).errors === 1, 'una freccia al posto di Fine è una stonatura');
  await page.keyboard.press('End');
  check((await field(page)).a === T2.length, 'Fine porta in fondo alla riga');
  await waitIdx(page, 3);
  await page.keyboard.press('Home');
  check((await field(page)).a === 0, 'Home all’inizio');
  await waitIdx(page, 4);
  await page.keyboard.press('Shift+ArrowRight');
  let f = await field(page);
  check(f.b - f.a === 1, 'Maiusc+→ seleziona una lettera');
  await waitIdx(page, 5);
  await page.keyboard.press('Control+Shift+ArrowRight');
  f = await field(page);
  check(f.v.slice(f.a, f.b).trim() === 'Scrivere', 'Ctrl+Maiusc+→ seleziona la parola: ' + JSON.stringify(f.v.slice(f.a, f.b)));
  await waitIdx(page, 6);
  await page.keyboard.press('Shift+End');
  f = await field(page);
  check(f.a === 9 && f.b === T2.length, 'Maiusc+Fine seleziona fino a fine riga');
  check(errors.length === 0, 'nessun errore: ' + errors.join(' | '));
  await ctx.close();
}

// ====================== Livello 3: dal vivo, la pagina ferma ======================
console.log('Livello 3: le scorciatoie del browser si fermano e contano');
{
  const { page, ctx, errors } = await open();
  await page.click('[data-start="browser"]');
  check((await step(page)).id === 'cerca', 'primo passo: Cerca');
  await page.keyboard.press('Control+f');
  check(await H(page, () => window.__keys.at(-1).prevented), 'Ctrl+F fermata');
  check(await H(page, () => DDScApp.S.said.some((t) => /casella di ricerca.*fermata/.test(t))), 'la pagina dice cosa avrebbe fatto');
  await waitIdx(page, 1);
  await page.keyboard.press('Control+s');
  check(await H(page, () => window.__keys.at(-1).prevented), 'Ctrl+S fermata');
  await waitIdx(page, 2);
  // le pericolose dal vivo non si fermano mai e non contano come scorciatoia del livello
  const before = await idx(page);
  for (const k of ['Control+r', 'F5']) await page.keyboard.press(k);
  const last = await H(page, () => window.__keys.slice(-2).map((k) => k.prevented));
  check(last.every((p) => !p), 'Ctrl+R e F5 non fermate dalla pagina');
  check(await idx(page) === before, 'e non fanno avanzare');
  check(errors.length === 0, 'nessun errore: ' + errors.join(' | '));
  await ctx.close();
}

// ====================== Attenzione: solo tastiera disegnata ======================
console.log('Attenzione: simulate sulla tastiera disegnata, mai preventDefault sui tasti veri');
{
  const { page, ctx, errors } = await open();
  await page.click('[data-start="attenzione"]');
  check((await step(page)).id === 'chiudi-scheda', 'primo passo: Chiude la scheda');
  check(await page.isVisible('#sc-warn'), 'spiegazione del pericolo in vista');
  check(!(await page.isVisible('#field')), 'nessun campo di prova: si suona sulla tastiera disegnata');
  check(await page.getAttribute('#fake-kb', 'data-mode') === 'sim', 'tastiera disegnata cliccabile');
  const on = await page.$$eval('#fake-kb .k.on', (bs) => bs.map((b) => b.dataset.code));
  check(on.join(',') === 'KeyW,ControlLeft' || on.sort().join(',') === 'ControlLeft,KeyW', 'tasti della presa accesi: ' + on.join(','));
  // tasti veri pericolosi: nessuno fermato, nessuno conta
  for (const k of ['Control+w', 'Control+Shift+w', 'Control+t', 'Control+n', 'Control+Shift+t', 'Control+Tab', 'Alt+F4']) await page.keyboard.press(k);
  const ks = await H(page, () => window.__keys.filter((k) => !['Control', 'Shift', 'Alt', 'Meta'].includes(k.key)).map((k) => k.prevented));
  check(ks.length === 7 && ks.every((p) => !p), 'Ctrl+W, Ctrl+Maiusc+W, Ctrl+T, Ctrl+N, Ctrl+Maiusc+T, Ctrl+Tab, Alt+F4: mai preventDefault');
  check((await step(page)).errors === 0 && (await idx(page)) === 0, 'i tasti veri non contano nei passi simulati');
  check(/tastiera disegnata/.test(await page.textContent('#sc-status')), 'la pagina ricorda di usare la tastiera disegnata');
  // errore sulla tastiera finta: W senza Ctrl
  await page.click('#fake-kb [data-code="KeyW"]');
  check((await step(page)).errors === 1, 'W senza Ctrl: stonatura');
  await page.click('#fake-kb [data-code="ControlLeft"]');
  check(await page.getAttribute('#fake-kb [data-code="ControlLeft"]', 'aria-pressed') === 'true', 'Ctrl agganciato');
  await page.click('#fake-kb [data-code="KeyW"]');
  await waitIdx(page, 1);
  const lastChord = await H(page, () => DDScApp.audio.log.filter((e) => e.type === 'chord').at(-1));
  check(lastChord && lastChord.tense, 'accordo teso (settima diminuita)');
  check((await step(page)).id === 'riapri-scheda', 'poi il rimedio: Riapri la scheda chiusa');
  for (const c of ['ControlLeft', 'ShiftLeft', 'KeyT']) await page.click(`#fake-kb [data-code="${c}"]`);
  await waitIdx(page, 2);
  const res = await H(page, () => DDScApp.audio.log.filter((e) => e.type === 'chord').at(-1));
  check(res && !res.tense && res.notes[0] === 48, 'il rimedio risolve su Do');
  check(errors.length === 0, 'nessun errore: ' + errors.join(' | '));
  await ctx.close();
}

// ====================== Riepilogo e progressi ======================
console.log('Riepilogo del livello e progressi (mai in ?prova=1)');
{
  const { page, ctx, errors } = await open();
  await page.click('[data-start="schede"]');
  await playSim(page, 'pc', true);
  await page.waitForSelector('#summary:not(.hidden)');
  check(await page.isVisible('#summary'), 'riepilogo in vista');
  check(/stonatura/.test(await page.textContent('#su-verdict')), 'verdetto: ' + await page.textContent('#su-verdict'));
  check((await page.$$('#su-list li')).length === 7, 'una riga per scorciatoia');
  const st = await H(page, (k) => JSON.parse(localStorage.getItem(k)), KEY);
  check(st && st.levels.schede && st.levels.schede.runs === 1 && st.levels.schede.best > 90, 'progressi salvati: ' + JSON.stringify(st && st.levels));
  await shot(page, '05-riepilogo-1366');
  await page.click('#btn-list');
  const prog = await page.textContent('#level-list [data-level="schede"] .lv-prog');
  check(/Migliore \d+% · 1 giro/.test(prog), 'la scheda del livello mostra il migliore: ' + prog + ' ' + await H(page, () => JSON.stringify([DDScApp.S.view, DDScApp.store.data.levels])));
  check(errors.length === 0, 'nessun errore: ' + errors.join(' | '));
  await ctx.close();
}
{
  const { page, ctx } = await open({ url: PAGE + '?prova=1' });
  await page.click('[data-start="browser"]');
  for (const k of ['Control+f', 'Control+s', 'Control+p', 'Control+d', 'Control+l', 'Control+Equal', 'Control+Minus', 'Control+0']) {
    const n = await idx(page);
    await page.keyboard.press(k);
    await page.waitForFunction((n) => DDScApp.S.view === 'summary' || (DDScApp.S.session.idx > n && !DDScApp.S.busy), n);
  }
  for (let i = 0; i < 8 && await H(page, () => DDScApp.S.view !== 'summary'); i++) {
    const st = await step(page);
    const combo = await H(page, (id) => { const D = window.DDSc; return D.comboFor(D.byId(id), 'pc'); }, st.id);
    const n = await idx(page);
    const key = { '+': 'Equal', '-': 'Minus' }[combo.key] || combo.key;
    await page.keyboard.press([...combo.mods, key].join('+'));
    await page.waitForFunction((n) => DDScApp.S.view === 'summary' || (DDScApp.S.session.idx > n && !DDScApp.S.busy), n);
  }
  await page.waitForSelector('#summary:not(.hidden)');
  check(await page.isVisible('#summary'), 'giro finito in prova');
  check(await H(page, (k) => localStorage.getItem(k), KEY) === null, '?prova=1: nessuna scrittura');
  await ctx.close();
}

// ====================== Mac ======================
console.log('Mac: cmd al posto di Ctrl');
{
  const { page, ctx, errors } = await open({ platform: 'mac', detected: 'mac' });
  check(await page.getAttribute('[data-platform="mac"]', 'aria-checked') === 'true', 'sistema Mac scelto');
  await page.click('[data-start="testo"]');
  check(/cmd/.test(await page.textContent('#sc-combo')), 'combinazione con cmd');
  check(await page.$('#fake-kb [data-code="MetaLeft"]') !== null && /cmd/.test(await page.textContent('#fake-kb')), 'tastiera disegnata con cmd e option');
  await page.keyboard.press('Control+a');
  check((await step(page)).errors === 1, 'control+A sul Mac non è Seleziona tutto');
  await page.keyboard.press('Meta+a');
  await waitIdx(page, 1);
  check((await step(page)).id === 'copia', 'cmd+A conta');
  check(errors.length === 0, 'nessun errore: ' + errors.join(' | '));
  await ctx.close();
}


// ====================== Rilievi della review 2026-12-16 ======================
/** Tasto sintetico mandato al campo (o all'elemento col fuoco): niente arriva al sistema. Restituisce defaultPrevented. */
const fire = (page, o) => H(page, (o) => {
  const t = document.activeElement || document.body;
  const e = new KeyboardEvent('keydown', { bubbles: true, cancelable: o.cancelable !== false, key: o.key, code: o.code || '', ctrlKey: !!o.ctrl,
    altKey: !!o.alt, shiftKey: !!o.shift, metaKey: !!o.meta, repeat: !!o.repeat });
  t.dispatchEvent(e);
  return e.defaultPrevented;
}, o);
/** Suona sulla tastiera disegnata la combinazione del passo (i modificatori, poi il tasto). */
async function clickCombo(page, platform, wrong = null) {
  const st = await step(page);
  const fs = await H(page, ([id, p]) => { const D = window.DDSc; return D.fingersFor(D.comboFor(D.byId(id), p), p, 'it'); }, [st.id, platform]);
  for (const f of fs.filter((x) => x.role === 'mod')) await page.click(`#fake-kb [data-code="${f.code}"]`);
  await page.click(`#fake-kb [data-code="${wrong || fs.find((x) => x.role === 'key').code}"]`);
}

console.log('Rilievo 1: dopo un errore in un passo simulato si riprova solo sulla tastiera disegnata (PC e Mac, guidato e a memoria)');
for (const platform of ['pc', 'mac']) {
  const { page, ctx, errors } = await open({ platform, detected: platform });
  await page.click('[data-start="attenzione"]');
  check(/^Solo sulla tastiera disegnata/.test(await page.textContent('#sc-pass')), `${platform}: il titolo del passo dice subito dove: ` + await page.textContent('#sc-pass'));
  await clickCombo(page, platform, 'KeyY');
  let msg = await page.textContent('#sc-status');
  check(/^Solo sulla tastiera disegnata: fai clic su /.test(msg), `${platform}: errore guidato: ` + msg);
  // fino al primo passo a memoria
  while ((await step(page)).pass === 1) { const n = await idx(page); await clickCombo(page, platform); await waitIdx(page, n + 1); }
  check(/^Solo sulla tastiera disegnata/.test(await page.textContent('#sc-pass')), `${platform}: anche a memoria il titolo dice dove`);
  await clickCombo(page, platform, 'KeyY');
  msg = await page.textContent('#sc-status');
  check(/^Solo sulla tastiera disegnata: fai clic su /.test(msg), `${platform}: errore a memoria: ` + msg);
  check(errors.length === 0, 'nessun errore: ' + errors.join(' | '));
  await ctx.close();
}

console.log('Rilievo 2: Mac scelto su un PC: le combinazioni con cmd solo simulate, con un avviso');
{
  const { page, ctx, errors } = await open({ platform: null, detected: 'pc' });
  await page.click('[data-platform="mac"]');
  check(/cmd/.test(await page.textContent('#platform-note')) && /Windows/.test(await page.textContent('#platform-note')), 'nota sotto il titolo: ' + await page.textContent('#platform-note'));
  check(/tastiera disegnata/i.test(await page.textContent('#level-list [data-level="browser"] .lv-mode')), 'livello Browser segnato come simulato');
  await page.click('[data-start="browser"]');
  const st = await step(page);
  check(st.practice === 'sim', 'cmd + F diventa simulata');
  check(!(await page.isVisible('#field')), 'nessun campo di prova');
  check(await page.isVisible('#sc-mismatch') && /Windows/.test(await page.textContent('#sc-mismatch')), 'avviso del perché: ' + await page.textContent('#sc-mismatch'));
  const fit = await H(page, () => ({ kb: document.getElementById('fake-kb').getBoundingClientRect().bottom, vh: innerHeight }));
  check(fit.kb <= fit.vh + 1, `con l’avviso la tastiera resta in vista (${Math.round(fit.kb)} ≤ ${fit.vh})`);
  const prevented = await fire(page, { key: 'f', code: 'KeyF', meta: true });
  check(!prevented && (await idx(page)) === 0 && (await step(page)).errors === 0, 'il tasto vero non si ferma e non conta');
  await clickCombo(page, 'mac');
  await waitIdx(page, 1);
  check((await step(page)).id === 'salva', 'sulla tastiera disegnata il passo va avanti');
  // indirizzi: cmd + L non è più chiesta sulla tastiera vera
  await H(page, () => DDScApp.startLevel('browser'));
  const steps = await H(page, () => DDScApp.S.session.steps.map((s) => s.practice));
  check(steps.every((p) => p === 'sim'), 'tutti i passi del livello simulati');
  await page.click('#btn-back');
  await page.click('[data-start="testo"]');
  check((await step(page)).practice === 'sim', 'anche cmd + A nel livello del testo');
  check(errors.length === 0, 'nessun errore: ' + errors.join(' | '));
  await ctx.close();
}

console.log('Verifica 2: sistema incrociato, anche Opzione/Alt, Control e Home/Fine solo simulati (nei due versi)');
{
  const { page, ctx, errors } = await open({ platform: 'mac', detected: 'pc' });
  const pr = await H(page, () => Object.fromEntries(DDSc.giro('muoversi', 'mac', 'it', 'pc').map((s) => [s.id, s.practice])));
  check(pr['parola-prima'] === 'sim' && pr['parola-dopo'] === 'sim', 'Mac su PC: Opzione + frecce (Alt + ← = Indietro) simulate');
  check(pr['seleziona-lettera'] === 'field', 'Maiusc + → resta dal vivo');
  await page.click('[data-start="muoversi"]');
  while ((await step(page)).id !== 'parola-prima') { const n = await idx(page); await clickCombo(page, 'mac'); await waitIdx(page, n + 1); }
  check(await page.isVisible('#sc-mismatch') && /Opzione/.test(await page.textContent('#sc-mismatch')), 'avviso che nomina Opzione: ' + await page.textContent('#sc-mismatch'));
  const prevented = await fire(page, { key: 'ArrowLeft', code: 'ArrowLeft', alt: true });
  check(!prevented && (await step(page)).errors === 0, 'Alt + ← vero non fermato e non conta');
  check(errors.length === 0, 'nessun errore: ' + errors.join(' | '));
  await ctx.close();
}
{
  const { page, ctx, errors } = await open({ platform: 'pc', detected: 'mac' });
  const pr = await H(page, () => Object.fromEntries(DDSc.giro('muoversi', 'pc', 'it', 'mac').map((s) => [s.id, s.practice])));
  check(['parola-dopo', 'parola-prima', 'seleziona-parola', 'inizio-riga', 'fine-riga', 'inizio-testo', 'fine-testo'].every((id) => pr[id] === 'sim'), 'PC su Mac: Ctrl + frecce e Home/Fine simulati');
  check(/tastiera disegnata/i.test(await page.textContent('#level-list [data-level="muoversi"] .lv-mode')), 'livello segnato come simulato');
  await page.click('[data-start="testo"]');
  check((await step(page)).practice === 'sim' && /Ctrl/.test(await page.textContent('#sc-mismatch')), 'anche Ctrl + A, con avviso: ' + await page.textContent('#sc-mismatch'));
  check(errors.length === 0, 'nessun errore: ' + errors.join(' | '));
  await ctx.close();
}

console.log('Verifica 3: a memoria l’avvertenza non rivela il tasto finché la combinazione è nascosta');
for (const platform of ['pc', 'mac']) {
  const { page, ctx, errors } = await open({ platform, detected: platform });
  await page.click('[data-start="attenzione"]');
  // fino al primo passo a memoria
  while ((await step(page)).pass === 1) { const n = await idx(page); await clickCombo(page, platform); await waitIdx(page, n + 1); }
  for (let guard = 0; guard < 10; guard++) {
    const st = await step(page);
    if (!st) break;
    const w = await page.textContent('#sc-warn-text');
    const real = await H(page, ([id, p]) => DDSc.textFor(DDSc.byId(id), 'warn', p), [st.id, platform]);
    if (real) {
      check(await page.isVisible('#sc-warn') && w !== real && !/\b(W|Q|F4|cmd|Ctrl)\b/.test(w), `${platform} ${st.id}: avvertenza generica a memoria: ` + w);
      await page.click('#btn-show');
      check(await page.textContent('#sc-warn-text') === real, `${platform} ${st.id}: mostrata la combinazione, avvertenza intera`);
    }
    const n = await idx(page);
    if (await H(page, () => DDScApp.S.session.idx === DDScApp.S.session.steps.length - 1)) break;
    await clickCombo(page, platform);
    await waitIdx(page, n + 1);
  }
  check(errors.length === 0, 'nessun errore: ' + errors.join(' | '));
  await ctx.close();
}

console.log('Rilievo 3: ripetizioni dei tasti dal vivo fermate fino al rilascio; nessuna promessa se il tasto non si ferma');
{
  const { page, ctx, errors } = await open({ url: PAGE + '?prova=1' });
  await page.click('[data-start="browser"]');
  check(!(await fire(page, { key: 'f', code: 'KeyF', ctrl: true, cancelable: false })) && (await idx(page)) === 1, 'Ctrl+F non cancellabile conta');
  check(!/fermata/.test(await page.textContent('#sc-status')), 'ma non si dice che la pagina l’ha fermata: ' + await page.textContent('#sc-status'));
  await waitIdx(page, 1);
  await page.keyboard.down('Control');
  await page.keyboard.down('s');
  check(await fire(page, { key: 's', code: 'KeyS', ctrl: true, repeat: true }), 'ripetizione di Ctrl+S fermata');
  await page.keyboard.up('s');
  await page.keyboard.up('Control');
  await waitIdx(page, 2);
  // fino all'ultimo passo
  for (let guard = 0; guard < 30; guard++) {
    const s = await step(page);
    if (!s || await H(page, () => DDScApp.S.session.idx === DDScApp.S.session.steps.length - 1)) break;
    const n = await idx(page);
    const combo = await H(page, (id) => DDSc.comboFor(DDSc.byId(id), 'pc'), s.id);
    await page.keyboard.press([...combo.mods, { '+': 'Equal', '-': 'Minus' }[combo.key] || combo.key].join('+'));
    await waitIdx(page, n + 1);
  }
  const last = await H(page, () => DDSc.comboFor(DDSc.byId(DDScApp.S.session.step.id), 'pc'));
  await page.keyboard.down('Control');
  await page.keyboard.down(last.key === '0' ? 'Digit0' : last.key);
  check(await fire(page, { key: last.key, code: 'Digit0', ctrl: true, repeat: true }), 'ultimo passo: la ripetizione resta fermata durante l’attesa');
  await page.waitForSelector('#summary:not(.hidden)');
  check(await fire(page, { key: last.key, code: 'Digit0', ctrl: true, repeat: true }), 'e anche a riepilogo aperto, finché il tasto è giù');
  await page.keyboard.up(last.key === '0' ? 'Digit0' : last.key);
  await page.keyboard.up('Control');
  check(!(await fire(page, { key: last.key, code: 'Digit0', ctrl: true, repeat: true })), 'dopo il rilascio niente più fermate fuori dal giro');
  check(errors.length === 0, 'nessun errore: ' + errors.join(' | '));
  await ctx.close();
}

console.log('Rilievo 4: fuori dal campo di prova i tasti non contano');
{
  const { page, ctx, errors } = await open();
  await page.click('[data-start="testo"]');
  await page.focus('#btn-hands');
  await page.keyboard.press('Control+a');
  await page.keyboard.press('ArrowLeft');
  check((await idx(page)) === 0 && (await step(page)).errors === 0, 'Ctrl+A e frecce sui pulsanti: né giusto né stonatura');
  check(/campo di prova/.test(await page.textContent('#sc-status')), 'la pagina invita a tornare nel campo: ' + await page.textContent('#sc-status'));
  await page.focus('#field');
  await page.keyboard.press('Control+a');
  await waitIdx(page, 1);
  check((await step(page)).id === 'copia', 'di nuovo nel campo: conta');
  check(errors.length === 0, 'nessun errore: ' + errors.join(' | '));
  await ctx.close();
}

console.log('Rilievo 5 e 6: Mac, Opzione per scrivere non è una stonatura; consigli con cmd');
{
  const { page, ctx, errors } = await open({ platform: 'mac', detected: 'mac' });
  await page.click('[data-start="testo"]');
  const tip = await page.textContent('#sc-tip');
  check(!/Ctrl/.test(tip) && /pollice/i.test(tip), 'consiglio per Mac: ' + tip);
  await page.keyboard.press('Alt+KeyE');
  await page.keyboard.press('Control+Alt+KeyQ');
  check((await step(page)).errors === 0, 'Opzione+E e Ctrl+Opzione: nessuna stonatura');
  await page.click('#btn-back');
  await page.click('[data-start="attenzione"]');
  await clickCombo(page, 'mac');
  await waitIdx(page, 1);
  check(/cmd \+ maiusc \+ T/.test(await page.textContent('#sc-tip')) || /cmd/.test(await page.textContent('#card')), 'rimedio con cmd');
  check(!/Ctrl/.test(await page.innerText('#card')), 'nessun Ctrl nella scheda del Mac: ' + (await page.innerText('#card')).replace(/\s+/g, ' '));
  check(errors.length === 0, 'nessun errore: ' + errors.join(' | '));
  await ctx.close();
}

console.log('Rilievo 7: a memoria la risposta non è nella pagina; un aiuto non vale «al primo colpo»');
{
  const { page, ctx, errors } = await open();
  await page.click('[data-start="browser"]');
  while ((await step(page)).pass === 1) {
    const n = await idx(page);
    const combo = await H(page, (id) => DDSc.comboFor(DDSc.byId(id), 'pc'), (await step(page)).id);
    await page.keyboard.press([...combo.mods, { '+': 'Equal', '-': 'Minus' }[combo.key] || combo.key].join('+'));
    await waitIdx(page, n + 1);
  }
  const txt = await H(page, () => { const c = document.getElementById('card'); return [c.textContent, ...[...c.querySelectorAll('[aria-label]')].map((x) => x.getAttribute('aria-label'))].join(' '); });
  check(!/Ctrl/.test(txt), 'a memoria: niente «Ctrl» nel testo né nelle etichette: ' + txt.replace(/\s+/g, ' ').slice(0, 300));
  await page.click('#btn-show');
  check(/Ctrl/.test(await page.textContent('#sc-combo')), 'dopo «Mostra» la combinazione c’è');
  await page.keyboard.press('Control+f');
  await page.waitForFunction(() => !DDScApp.S.busy);
  for (let guard = 0; guard < 10 && await H(page, () => DDScApp.S.view === 'play'); guard++) {
    const s = await step(page); if (!s) break;
    const n = await idx(page);
    const combo = await H(page, (id) => DDSc.comboFor(DDSc.byId(id), 'pc'), s.id);
    await page.keyboard.press([...combo.mods, { '+': 'Equal', '-': 'Minus' }[combo.key] || combo.key].join('+'));
    await page.waitForFunction((n) => DDScApp.S.view === 'summary' || (DDScApp.S.session.idx > n && !DDScApp.S.busy), n);
  }
  await page.waitForSelector('#summary:not(.hidden)');
  const nums = await page.textContent('#su-numbers');
  check(/A memoria al primo colpo\s*7 su 8/.test(nums), 'riepilogo: 7 su 8 a memoria: ' + nums);
  check(!/al primo colpo, anche a memoria/.test(await page.textContent('#su-verdict')), 'verdetto onesto: ' + await page.textContent('#su-verdict'));
  check(/aiuto/.test(await page.textContent('#su-list')), 'la riga dice che è servito un aiuto');
  check(errors.length === 0, 'nessun errore: ' + errors.join(' | '));
  await ctx.close();
}

console.log('Rilievo 8: l’attesa dopo l’ultimo passo non riapre il riepilogo né tocca il giro nuovo (senza modalità veloce)');
{
  const { page, ctx, errors } = await open({ fast: false });
  await page.click('[data-start="schede"]');
  await H(page, () => { const S = DDScApp.S; S.session.idx = S.session.steps.length - 1; DDScApp.renderStep(); });
  await clickCombo(page, 'pc');
  await H(page, () => document.getElementById('btn-show').click());           // «Mostra» durante l'attesa
  await page.click('#btn-back');
  await page.waitForTimeout(1400);
  check(await H(page, () => DDScApp.S.view) === 'levels', 'tornato ai livelli: il riepilogo non si riapre');
  await page.click('[data-start="schede"]');
  await H(page, () => { const S = DDScApp.S; S.session.idx = S.session.steps.length - 1; DDScApp.renderStep(); });
  await clickCombo(page, 'pc');
  await page.click('#btn-back');
  await page.click('[data-start="testo"]');
  await page.keyboard.type('xyz');
  await page.waitForTimeout(1400);
  check((await field(page)).v.includes('xyz') && (await idx(page)) === 0, 'giro nuovo intatto: ' + (await field(page)).v);
  check(errors.length === 0, 'nessun errore: ' + errors.join(' | '));
  await ctx.close();
}

console.log('Rilievo 10: senza mouse (sistema con le frecce, una sola fermata nella tastiera disegnata)');
{
  const { page, ctx, errors } = await open({ platform: null, detected: 'pc' });
  await page.focus('[data-platform="pc"]');
  await page.keyboard.press('ArrowRight');
  check(await page.getAttribute('[data-platform="mac"]', 'aria-checked') === 'true' && await H(page, () => document.activeElement.dataset.platform) === 'mac', 'freccia: Mac scelto e col fuoco');
  await page.keyboard.press('ArrowLeft');
  check(await page.getAttribute('[data-platform="pc"]', 'aria-checked') === 'true', 'freccia indietro: PC');
  check(await H(page, () => [...document.querySelectorAll('[data-platform]')].map((b) => b.tabIndex).join()) === '0,-1', 'una sola fermata per gruppo');
  await page.focus('[data-start="attenzione"]');
  await page.keyboard.press('Enter');
  check(await H(page, () => document.activeElement && document.activeElement.id) === 'sc-name', 'fuoco iniziale sul nome della scorciatoia');
  check(await H(page, () => document.querySelectorAll('#fake-kb button.k[tabindex="0"]').length) === 1, 'una sola fermata Tab nella tastiera disegnata');
  let tabs = 0;
  while (tabs < 8 && !(await H(page, () => !!document.activeElement.closest('#fake-kb')))) { await page.keyboard.press('Tab'); tabs++; }
  check(tabs <= 6, `tastiera raggiunta con ${tabs} Tab`);
  /** Porta il fuoco sul tasto con le frecce, scegliendo la direzione dalla posizione. */
  async function goTo(code) {
    for (let i = 0; i < 30; i++) {
      const d = await H(page, (code) => {
        const a = document.activeElement.getBoundingClientRect(), b = document.querySelector(`#fake-kb [data-code="${code}"]`).getBoundingClientRect();
        if (document.activeElement.dataset.code === code) return null;
        const dy = (b.top + b.bottom) / 2 - (a.top + a.bottom) / 2, dx = (b.left + b.right) / 2 - (a.left + a.right) / 2;
        return Math.abs(dy) > a.height / 2 ? (dy > 0 ? 'ArrowDown' : 'ArrowUp') : dx > 0 ? 'ArrowRight' : 'ArrowLeft';
      }, code);
      if (!d) return true;
      await page.keyboard.press(d);
    }
    return false;
  }
  check(await goTo('ControlLeft'), 'frecce fino a Ctrl');
  await page.keyboard.press('Enter');
  check(await page.getAttribute('#fake-kb [data-code="ControlLeft"]', 'aria-pressed') === 'true', 'Invio aggancia Ctrl');
  check(await goTo('KeyW'), 'frecce fino a W');
  await page.keyboard.press('Space');
  await waitIdx(page, 1);
  check((await step(page)).id === 'riapri-scheda' && (await step(page)).errors === 0, 'passo fatto senza mouse');
  check(await H(page, () => window.__keys.filter((k) => /^Arrow/.test(k.key)).every((k) => k.prevented)), 'le frecce dentro la tastiera disegnata non fanno scorrere la pagina');
  check(errors.length === 0, 'nessun errore: ' + errors.join(' | '));
  await ctx.close();
}

// ====================== Suona non cambia ======================
console.log('Suona: solo il link nuovo, nessun effetto sul suo campo');
{
  const { page, ctx, errors } = await open({ url: ORIGIN + '/suona.html', ready: () => window.DDSuonaApp });
  const nav = await page.$$eval('.site-nav a', (as) => as.map((a) => a.getAttribute('href')));
  check(nav.join(',') === 'suona.html,scorciatoie.html', 'Suona ha il link a Scorciatoie');
  check(await H(page, () => !window.DDScApp && !window.DDSc), 'Suona non carica il codice delle scorciatoie');
  await ctx.close();
}

// ====================== Mani 3D e schermate ======================
console.log('Mani 3D: la presa sulla tastiera finta, schermate');
for (const viewport of [{ width: 1366, height: 768 }, { width: 1920, height: 1080 }]) {
  const tag = viewport.width;
  const { page, ctx, errors } = await open({ viewport, hands: '3d', fast: false });
  if (tag === 1920) await shot(page, '01-livelli-1920');
  await page.click('[data-start="testo"]');
  await page.waitForFunction(() => document.body.dataset.hands === '3d', null, { timeout: 60000 });
  await page.keyboard.press('Control+a');
  await page.waitForFunction(() => DDScApp.S.session.idx === 1 && !DDScApp.S.busy);
  await page.waitForTimeout(600);
  await shot(page, `02-dal-vivo-${tag}`);
  // tutto in vista senza scorrere
  const fit = await H(page, () => ({ kb: document.getElementById('fake-kb').getBoundingClientRect().bottom, vh: innerHeight, sw: document.documentElement.scrollWidth, vw: innerWidth }));
  check(fit.kb <= fit.vh + 1 && fit.sw <= fit.vw, `${tag}: scheda, mani e tastiera in vista (${Math.round(fit.kb)} ≤ ${fit.vh})`);
  await page.click('#btn-back');
  await page.click('[data-start="attenzione"]');
  await page.waitForTimeout(1200);       // le mani mostrano la presa da sole
  const contacts = await H(page, () => ({ lp: DDScApp.hands.contacts('lp').map((c) => c.id), lm: DDScApp.hands.contacts('lm').map((c) => c.id), lr: DDScApp.hands.contacts('lr').map((c) => c.id) }));
  check(contacts.lp.includes('ControlLeft'), 'mignolo sinistro su Ctrl: ' + JSON.stringify(contacts));
  check([...contacts.lr, ...contacts.lm].includes('w'), 'dito sinistro su W');
  await H(page, () => { DDScApp.hands.chord([{ id: 'ControlLeft', f3: 'lp', finger: 'lp', role: 'mod' }, { id: 'w', f3: 'lr', finger: 'lr', role: 'key' }]); });
  await page.waitForTimeout(350);
  await H(page, () => DDScApp.hands.renderAt(performance.now() / 1000));
  await shot(page, `03-attenzione-mani3d-${tag}`);
  await H(page, () => DDScApp.hands.release());
  const fit2 = await H(page, () => ({ kb: document.getElementById('fake-kb').getBoundingClientRect().bottom, vh: innerHeight }));
  check(fit2.kb <= fit2.vh + 1, `${tag}: Attenzione tutto in vista (${Math.round(fit2.kb)} ≤ ${fit2.vh})`);
  check(errors.length === 0, 'nessun errore: ' + errors.join(' | '));
  await ctx.close();
}
{
  const { page, ctx } = await open({ viewport: { width: 1920, height: 1080 } });
  await page.click('[data-start="attenzione"]');
  await playSim(page, 'pc', true);
  await shot(page, '05-riepilogo-1920');
  await ctx.close();
}
{
  // Mac: livello del sistema con cmd, mani 3D
  const { page, ctx, errors } = await open({ platform: 'mac', detected: 'mac', hands: '3d', fast: false });
  await page.click('[data-start="sistema"]');
  await page.waitForFunction(() => document.body.dataset.hands === '3d', null, { timeout: 60000 });
  check((await step(page)).id === 'cmd-tab', 'Mac: primo passo del sistema è cmd + Tab');
  await page.waitForTimeout(900);
  await shot(page, '04-mac-sistema-1366');
  // cmd col pollice sinistro: il tasto 3D si accende nel colore del dito che preme (lt, scuro), non in quello del tasto (rt)
  await H(page, () => { DDScApp.hands.chord([{ id: 'MetaLeft', f3: 'lt', finger: 'th', role: 'mod' }, { id: 'Tab', f3: 'lp', finger: 'lp', role: 'key' }]); });
  await page.waitForFunction(() => { const h = DDScApp.hands; h.renderAt(performance.now() / 1000); return h.kb.entry(h.kb.byId('MetaLeft')).glow > 0.9; }, null, { timeout: 5000 });
  const cmd = await H(page, () => {
    const h = DDScApp.hands;
    const e = h.kb.entry(h.kb.byId('MetaLeft'));
    const hex = (c) => c.getHexString ? c.getHexString() : c;
    const dist = (a, b) => { const x = parseInt(a, 16), y = parseInt(b, 16); return Math.hypot((x >> 16) - (y >> 16), ((x >> 8) & 255) - ((y >> 8) & 255), (x & 255) - (y & 255)); };
    const c = hex(e.mat.color);
    return { glow: e.glow, lt: dist(c, DD.Dita.fill('lt').slice(1)), rt: dist(c, DD.Dita.fill('rt').slice(1)) };
  });
  check(cmd.glow > 0.3 && cmd.lt < cmd.rt, 'Mac: cmd acceso nel colore del pollice sinistro ' + JSON.stringify(cmd));
  await H(page, () => DDScApp.hands.release());
  check(errors.length === 0, 'nessun errore: ' + errors.join(' | '));
  await ctx.close();
}
{
  // telefono: niente rotto, avviso della tastiera fisica
  const { page, ctx, errors } = await open({ viewport: { width: 390, height: 844 } });
  check(await page.isVisible('.phone-note'), 'telefono: avviso tastiera fisica');
  const sw = await H(page, () => document.documentElement.scrollWidth <= innerWidth + 1);
  check(sw, 'telefono: niente scorrimento orizzontale');
  await page.click('[data-start="attenzione"]');
  const sw2 = await H(page, () => document.documentElement.scrollWidth <= innerWidth + 1);
  check(sw2, 'telefono: livello senza scorrimento orizzontale');
  await shot(page, '06-telefono');
  check(errors.length === 0, 'nessun errore: ' + errors.join(' | '));
  await ctx.close();
}

await browser.close();
server.close();
console.log(failures ? `\n${failures} controlli falliti` : '\nTutto ok');
process.exit(failures ? 1 : 0);
