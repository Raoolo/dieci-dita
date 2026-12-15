/* Test end-to-end della versione di prova (?prova=1) di index.html e lab.html, con server temporaneo su 127.0.0.1.
 * Uso: node tests/e2e-prova.mjs        (SHOTS=/tmp/cartella per le schermate)
 * Variabili PW_MODULE / PW_CHROME come in tests/e2e.mjs.
 * Copre: tutto aperto in qualsiasi ordine (ultima lezione bloccata, ultimo studio, ultimo passo del laboratorio),
 * nessun salvataggio (localStorage identico a quello fittizio di partenza, o assente), niente minicorso,
 * pagine normali invariate con link discreto alla prova, link tra le prove, responsive.
 */
import { chromium, launchOptions } from './pw.mjs';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import http from 'node:http';
import fs from 'node:fs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shots = process.env.SHOTS || '';

// ---------- server temporaneo (solo loopback) ----------
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const file = path.join(ROOT, p === '/' ? '/index.html' : p);
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const ORIGIN = `http://127.0.0.1:${server.address().port}`;

// Dati fittizi già presenti (non reali): una lezione superata, un po' di diario, minicorso mai visto.
const FIXTURE = JSON.stringify({
  lang: 'it', layout: 'it', sound: false, onboarded: false,
  stages: { it: { fj: { stars: 2, bestWpm: 11, bestAcc: 97 } } },
  keyErrors: { f: 3 }, history: [{ t: 1700000000000, lang: 'it', stage: 'fj', wpm: 11, acc: 97, ms: 30000 }],
});
const KEY = 'dieciDita.v1';

const browser = await chromium.launch(launchOptions(['--autoplay-policy=no-user-gesture-required']));

async function open(url, { viewport = { width: 1200, height: 900 }, seed = FIXTURE } = {}) {
  const ctx = await browser.newContext({ viewport });
  if (seed !== null) await ctx.addInitScript(([k, v]) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, v); sessionStorage.setItem('seeded', '1'); } }, [KEY, seed]);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|404/.test(m.text())) errors.push('console: ' + m.text()); });
  await page.goto(ORIGIN + url);
  return { page, ctx, errors };
}
const stored = (page) => page.evaluate((k) => localStorage.getItem(k), KEY);
const shot = (page, n) => (shots ? page.screenshot({ path: `${shots}/${n}.png`, fullPage: true }) : null);
const textOf = (page) => page.$eval('#text-box', (el) => Array.from(el.querySelectorAll('.ch')).map((c) => c.textContent).join(''));
const noHScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

// ====================== v1 normale: invariata, con link discreto ======================
{
  const { page, ctx, errors } = await open('/index.html');
  await page.waitForSelector('#onboarding:not(.hidden)');   // minicorso mai visto: nella versione normale compare
  await page.click('#course-skip');
  assert.ok(await page.$eval('#prova-banner', (e) => e.classList.contains('hidden')), 'niente banner senza parametro');
  assert.equal((await page.$$('.stage-card')).length, 22);
  assert.equal((await page.$$('.stage-card.locked')).length, 17, 'progressione normale: fj superata, dk aperta');
  assert.equal((await page.$$('.stage-card.prova')).length, 0);
  assert.equal(await page.getAttribute('#prova-entry a', 'href'), 'index.html?prova=1');
  assert.ok(await page.isVisible('#prova-entry a'));
  assert.ok(await page.isVisible('#btn-reset') === false);   // vista mappa: il pulsante sta nelle statistiche
  const s = JSON.parse(await stored(page));
  assert.equal(s.onboarded, true, 'la versione normale salva come prima');
  assert.equal(s.stages.it.fj.stars, 2);
  await page.click('#prova-entry a');
  await page.waitForURL(/prova=1/);
  assert.ok(await page.isVisible('#prova-banner'));
  await ctx.close();
  assert.deepEqual(errors, []);
}

// ====================== v1 prova con dati fittizi ======================
{
  const { page, ctx, errors } = await open('/index.html?prova=1');
  await page.waitForSelector('.stage-card');
  assert.ok(await page.isVisible('#prova-banner'), 'banner della prova');
  assert.match(await page.title(), /^Prova/);
  assert.ok(await page.$eval('#onboarding', (e) => e.classList.contains('hidden')), 'nessun minicorso obbligatorio');
  assert.equal((await page.$$('.stage-card')).length, 22);
  assert.equal((await page.$$('.stage-card.locked')).length, 0, 'tutto aperto');
  assert.ok(!(await page.isVisible('#prova-entry')));
  const links = await page.$$eval('#prova-banner a', (as) => as.map((a) => a.getAttribute('href')));
  assert.deepEqual(links, ['index.html', 'lab.html?prova=1', 'suona.html']);
  assert.ok(await noHScroll(page));
  await shot(page, 'p01-mappa');

  // Ultima lezione bloccata nella versione normale (Numeri, 19), ultimo studio, direttamente
  await page.click('button[aria-label^="Lezione 19, studio 3"]');
  await page.waitForSelector('#view-lesson:not(.hidden)');
  assert.match(await page.textContent('#lesson-title'), /Lezione 19: Numeri/);
  assert.match(await page.textContent('#ex-name'), /Studio 3 di 3/);
  assert.ok(await page.isVisible('#prova-nav'));
  assert.equal(await page.$eval('#prova-stage', (e) => e.value), '18');
  assert.equal(await page.getAttribute('#prova-studies button:nth-child(3)', 'aria-pressed'), 'true');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'catcher', 'focus sullo spartito');
  assert.equal((await page.$$('#lesson-progress span.done')).length, 0, 'saltare non segna studi come fatti');
  await shot(page, 'p02-lezione');
  // errore + testo giusto: l'input funziona come sempre
  await page.keyboard.type('#');
  assert.equal(await page.textContent('#st-err'), '1');
  await page.keyboard.type(await textOf(page), { delay: 5 });
  await page.waitForSelector('#result:not(.hidden)');
  assert.match(await page.textContent('#res-title'), /Studio 3 di 3 eseguito \(prova\)/);
  assert.match(await page.textContent('#res-msg'), /non viene salvato/);
  assert.equal(await page.textContent('#res-stars'), '');
  assert.match(await page.textContent('#btn-next'), /Lezione successiva/);
  await page.click('#btn-next');
  await page.waitForTimeout(100);
  assert.match(await page.textContent('#lesson-title'), /Lezione 20/);
  // un avanzamento vero segna uno studio fatto
  await page.keyboard.type(await textOf(page), { delay: 2 });
  await page.waitForSelector('#result:not(.hidden)');
  await page.click('#btn-next');
  await page.waitForSelector('#result.hidden', { state: 'attached' });
  assert.match(await page.textContent('#ex-name'), /Studio 2 di 3/);
  assert.equal((await page.$$('#lesson-progress span.done')).length, 1);

  // Da tastiera: Maiusc+Tab dall'area di battitura arriva ai selettori, Invio sceglie, si torna a scrivere
  let reached = false;
  for (let k = 0; k < 8 && !reached; k++) {
    await page.keyboard.press('Shift+Tab');
    reached = await page.evaluate(() => !!document.activeElement.closest('#prova-nav'));
  }
  assert.ok(reached, 'i selettori della prova si raggiungono con la tastiera');
  while (!(await page.evaluate(() => document.activeElement.matches('#prova-studies button:first-child')))) await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Enter');
  assert.match(await page.textContent('#ex-name'), /Studio 1 di 3/);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'catcher', 'dopo la scelta si torna a scrivere');
  await page.keyboard.press('Tab');
  assert.notEqual(await page.evaluate(() => document.activeElement.id), 'catcher', 'Tab non resta intrappolato');
  await page.click('#text-box');

  // Base ritmica attiva (groove sintetico, nessuna rete): resta durante i salti, si ferma uscendo
  await page.selectOption('#sel-sound', 'groove');
  assert.equal(await page.evaluate(() => DD.music.groove.running), true, 'base accesa');

  // Cambio lezione e studio a metà, senza completare niente
  await page.keyboard.type('x');
  await page.selectOption('#prova-stage', '4');
  assert.match(await page.textContent('#lesson-title'), /Lezione 5/);
  assert.match(await page.textContent('#ex-name'), /Studio 1 di 3/);
  await page.click('#prova-studies button:nth-child(2)');
  assert.match(await page.textContent('#ex-name'), /Studio 2 di 3/);
  assert.equal(await page.textContent('#st-err'), '0');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'catcher');
  // Tasto morto (layout US): la sequenza a due passi resta gestita
  await page.selectOption('#sel-layout', 'us');
  await page.selectOption('#prova-stage', '16');
  const acc = await textOf(page);
  const i = [...acc].findIndex((c) => 'àèìòùé'.includes(c));
  await page.keyboard.type(acc.slice(0, i));
  await page.evaluate(() => document.getElementById('catcher').dispatchEvent(new KeyboardEvent('keydown', { key: 'Dead', code: 'Backquote', bubbles: true })));
  assert.match(await page.textContent('#next-hint'), /ora la lettera/);
  await page.keyboard.insertText(acc[i]);
  assert.equal(await page.$eval('#text-box', (el) => el.querySelectorAll('.ch.done').length), i + 1);
  // Esc: torna al repertorio e la base si ferma
  assert.equal(await page.evaluate(() => DD.music.groove.running), true, 'la base continua cambiando lezione');
  await page.keyboard.press('Escape');
  assert.ok(await page.isVisible('#view-map'));
  assert.equal(await page.evaluate(() => DD.music.groove.running), false, 'base ferma uscendo dalla lezione');
  // Statistiche: niente pulsante di azzeramento, nota della prova
  await page.click('#btn-stats');
  assert.ok(!(await page.isVisible('#btn-reset')));
  assert.ok(await page.isVisible('#prova-stats-note'));
  assert.equal(await page.textContent('#tot-sessions'), '1', 'diario della versione normale, senza gli studi di prova');

  // Mobile: barra di prova e scelta studio stanno nello schermo
  await page.setViewportSize({ width: 390, height: 800 });
  await page.click('#btn-map');
  await page.click('.stage-card.prova .prova-open');
  assert.ok(await page.isVisible('#prova-nav'));
  assert.ok(await noHScroll(page), 'niente scorrimento orizzontale su mobile');
  await shot(page, 'p03-mobile');

  assert.equal(await stored(page), FIXTURE, 'localStorage identico a prima, byte per byte');
  // Uscita dalla prova verso la versione normale: dati intatti, progressione di prima
  await page.setViewportSize({ width: 1200, height: 900 });
  await page.keyboard.press('Escape');
  await page.click('#prova-banner a[href="index.html"]');
  await page.waitForSelector('#onboarding:not(.hidden)');
  await page.click('#course-skip');
  assert.equal((await page.$$('.stage-card.locked')).length, 17);
  const after = JSON.parse(await stored(page));
  assert.deepEqual(after.stages, JSON.parse(FIXTURE).stages);
  assert.deepEqual(after.history, JSON.parse(FIXTURE).history);
  assert.deepEqual(after.keyErrors, JSON.parse(FIXTURE).keyErrors);
  await ctx.close();
  assert.deepEqual(errors, []);
}

// ====================== v1 prova senza dati: non crea niente ======================
{
  const { page, ctx, errors } = await open('/index.html?prova=1', { seed: null });
  await page.waitForSelector('.stage-card');
  assert.ok(await page.$eval('#onboarding', (e) => e.classList.contains('hidden')));
  await page.click('button[aria-label^="Lezione 1, studio 1"]');
  await page.keyboard.type(await textOf(page), { delay: 5 });
  await page.waitForSelector('#result:not(.hidden)');
  await page.click('#btn-next');
  await page.selectOption('#sel-sound', 'off');
  assert.equal(await stored(page), null, 'nessun dato scritto');
  await ctx.close();
  assert.deepEqual(errors, []);
}

// ====================== laboratorio normale: invariato ======================
{
  const { page, ctx, errors } = await open('/lab.html');
  assert.ok(await page.$eval('#prova-banner', (e) => e.classList.contains('hidden')));
  assert.equal((await page.$$('#steps .step-jump')).length, 0, 'passi non cliccabili senza parametro');
  assert.equal(await page.getAttribute('#prova-entry', 'href'), 'lab.html?prova=1');
  assert.ok(await page.isVisible('#prova-entry'));
  // il cambio modalità a studio iniziato chiede ancora conferma
  await page.click('#btn-start');
  await page.keyboard.press('Escape');   // pausa
  await page.click('#tab-concerto');
  assert.ok(await page.isVisible('#switch-confirm'));
  await page.click('#switch-no');
  assert.equal(await stored(page), FIXTURE);
  await ctx.close();
  assert.deepEqual(errors, []);
}

// ====================== laboratorio di prova ======================
{
  const { page, ctx, errors } = await open('/lab.html?prova=1');
  assert.ok(await page.isVisible('#prova-banner'));
  assert.ok(!(await page.isVisible('#prova-entry')));
  const links = await page.$$eval('#prova-banner a', (as) => as.map((a) => a.getAttribute('href')));
  assert.deepEqual(links, ['lab.html', 'index.html?prova=1', 'suona.html']);
  const jumps = await page.$$('#steps .step-jump');
  assert.equal(jumps.length, 6);
  await shot(page, 'p10-lab');
  // Ultimo passo (finale senza aiuto) direttamente, senza prerequisiti
  await page.click('#steps li:last-child .step-jump');
  let r = await page.evaluate(() => { const a = DDLabApp.active(); return { step: a.stepIndex, final: a.step.final, state: a.state }; });
  assert.equal(r.step, 5);
  assert.equal(r.final, true);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'catcher');
  assert.equal(await page.getAttribute('#steps li:last-child', 'aria-current'), 'step');
  assert.equal((await page.$$('#steps li.done')).length, 0, 'i passi saltati non risultano fatti');
  const text = await page.evaluate(() => DDLabApp.active().step.text);
  for (const ch of text) await page.keyboard.type(ch);
  await page.waitForSelector('#results:not(.hidden)');
  assert.ok(await page.isVisible('#prova-partial'));
  assert.match(await page.textContent('#prova-partial'), /passo 6/);
  assert.equal(await page.evaluate(() => Object.keys(DDLabApp.state.results).length), 0, 'uno studio iniziato a metà non entra nel confronto');
  await shot(page, 'p11-lab-finale');

  // Concerto dal passo 3, poi cambio modalità a metà: nessuna conferma, audio fermo
  await page.click('#btn-next');   // Prova un'altra modalità
  await page.click('#tab-concerto');
  await page.click('#steps li:nth-child(3) .step-jump');
  r = await page.evaluate(() => ({ step: DDLabApp.active().stepIndex, mode: DDLabApp.state.mode }));
  assert.deepEqual(r, { step: 2, mode: 'concerto' });
  assert.equal(await page.evaluate(() => DDLabApp.audio.backingOn), true, 'base del Concerto accesa');
  await page.keyboard.type(await page.evaluate(() => DDLabApp.active().expected));
  // Aiuto automatico acceso su "Parole vere", poi salto al finale: l'aiuto non si eredita
  await page.click('#steps li:nth-child(5) .step-jump');
  await page.waitForFunction(() => DDLabApp.state.hintShown === true, null, { timeout: 5000 });
  await page.click('#steps li:last-child .step-jump');
  assert.equal(await page.evaluate(() => DDLabApp.state.hintShown), false);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  assert.ok(await page.$eval('#hands', (e) => e.classList.contains('hidden')), 'nel finale niente mani senza errori');
  assert.equal((await page.$$('#keyboard .key.is-next')).length, 0, 'nel finale nessun tasto acceso');
  const mark = await page.evaluate(() => DDLabApp.audio.log.length);
  await page.click('#tab-improvvisazione');
  const after = await page.evaluate((m) => ({ hard: DDLabApp.audio.log.slice(m).some((e) => e.type === 'hardstop'), backing: DDLabApp.audio.backingOn }), mark);
  assert.deepEqual(after, { hard: true, backing: false }, 'cambio modalità: audio fermato davvero');
  assert.ok(!(await page.isVisible('#switch-confirm')), 'nessuna finestra di conferma nella prova');
  assert.equal(await page.evaluate(() => DDLabApp.state.mode), 'improvvisazione');
  assert.equal(await page.evaluate(() => DDLabApp.active()), null, 'studio precedente fermato');
  assert.ok(await page.isVisible('#intro'));
  // Durante uno studio si salta a un altro passo
  await page.click('#steps li:nth-child(2) .step-jump');
  await page.click('#steps li:nth-child(5) .step-jump');
  assert.equal(await page.evaluate(() => DDLabApp.active().stepIndex), 4);
  // un passo suonato davvero dopo un salto risulta fatto, quelli saltati no
  await page.click('#steps li:nth-child(2) .step-jump');
  for (const ch of await page.evaluate(() => DDLabApp.active().step.text)) await page.keyboard.type(ch);
  assert.equal(await page.evaluate(() => DDLabApp.active().stepIndex), 2);
  assert.deepEqual(await page.$$eval('#steps li', (ls) => ls.map((l) => l.classList.contains('done'))), [false, true, false, false, false, false]);
  // Studio completo dal primo passo: entra nel confronto come nella versione normale
  await page.click('#steps li:nth-child(1) .step-jump');
  assert.equal(await page.evaluate(() => DDLabApp.active().stepIndex), 0);
  // Mobile durante lo studio (la tabella dei risultati sborda a 390 px già nella versione normale)
  await page.setViewportSize({ width: 390, height: 800 });
  assert.ok(await noHScroll(page));
  await shot(page, 'p12-lab-mobile');
  await page.setViewportSize({ width: 1200, height: 900 });
  while (await page.evaluate(() => !DDLabApp.active().done)) {
    await page.keyboard.type(await page.evaluate(() => DDLabApp.active().expected));
    if (await page.isVisible('#results')) break;
  }
  await page.waitForSelector('#results:not(.hidden)');
  assert.ok(!(await page.isVisible('#prova-partial')));
  assert.deepEqual(await page.evaluate(() => Object.keys(DDLabApp.state.results)), ['improvvisazione']);
  assert.notEqual(await page.textContent('#res-table tbody tr.this td'), 'da provare');
  assert.match(await page.textContent('#res-compare'), /Hai provato Improvvisazione/);

  assert.equal(await stored(page), FIXTURE, 'il laboratorio non tocca i progressi');
  await ctx.close();
  assert.deepEqual(errors, []);
}

await browser.close();
server.close();
console.log('e2e prova: tutto ok');
