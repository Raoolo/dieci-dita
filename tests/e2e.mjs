/* Test end-to-end con Playwright: simula una digitazione reale nel browser.
 * Uso: node tests/e2e.mjs <porta>   (con il server avviato da ./serve.sh)
 * Richiede Playwright (vedi tests/pw.mjs): PW_MODULE = cartella node_modules che lo contiene,
 * PW_CHROME = eseguibile chromium/headless-shell (se diverso da quello di default di Playwright).
 */
import { chromium, launchOptions } from './pw.mjs';
import assert from 'node:assert/strict';

const PORT = process.argv[2] || '8800';
const URL = `http://localhost:${PORT}/`;
const shots = process.env.SHOTS || '';

const browser = await chromium.launch(launchOptions());
const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
const shot = (n) => shots ? page.screenshot({ path: `${shots}/${n}.png` }) : Promise.resolve();
const textOf = () => page.$eval('#text-box', (el) => Array.from(el.querySelectorAll('.ch')).map((c) => c.textContent).join(''));
const waitResult = () => page.waitForSelector('#result:not(.hidden)');
const waitLesson = () => page.waitForSelector('#result.hidden', { state: 'attached' });

await page.goto(URL);
// Prima visita: minicorso di 5 passi che porta dritto alla Lezione 1
await page.waitForSelector('#onboarding:not(.hidden)');
await shot('00-course');
assert.match(await page.textContent('#onboarding .step.active h2'), /Posizione delle mani/);
for (let i = 0; i < 4; i++) await page.click('#course-next');
assert.match(await page.textContent('#course-next'), /Inizia la Lezione 1/);
await page.click('#course-next');
await page.waitForSelector('#view-lesson:not(.hidden)');
assert.match(await page.textContent('#lesson-title'), /Lezione 1/);
// Groove di default: tempo 60 bpm alla prima lezione, regolabile
assert.equal(await page.$eval('#sel-sound', (e) => e.value), 'band');
assert.equal(await page.textContent('#bpm-value'), '60');
assert.equal(await page.textContent('#bpm-mode'), 'fisso');
// Partitura: di default nascosta (distrae); col pulsante ♫ compaiono note sopra le lettere e pentagramma
assert.ok(!(await page.$eval('#text-box .ch', (e) => !!e.dataset.note)), 'niente note di default');
await page.click('#btn-notation');
assert.ok(await page.$eval('#text-box .ch', (e) => /^(Do|Re|Mi|Fa|Sol|La|Si)$/.test(e.dataset.note)), 'nota sopra la lettera');
const planned = (await page.$$('#stave .n.plan')).length;
assert.equal(planned, (await page.$$('#text-box .ch')).length, 'una nota (o pausa) per carattere sul pentagramma');
await page.click('#bpm-plus');
assert.equal(await page.textContent('#bpm-value'), '64');
await page.click('#bpm-minus');
assert.equal(await page.textContent('#bpm-value'), '60');
assert.ok((await page.evaluate(() => JSON.parse(localStorage.getItem('dieciDita.v1')).onboarded)));
// Pulsante Nascondi: lo Strumento si chiude e resta chiuso
await page.click('#btn-hide-kb');
assert.ok(await page.$eval('.zone-instrument', (e) => e.classList.contains('collapsed')));
await page.click('#btn-hide-kb');
await page.click('#btn-map');
await shot('01-map');
assert.equal((await page.$$('.stage-card')).length, 22);
assert.equal((await page.$$('.stage-card.locked')).length, 18);

// Tappa 1: errore volontario, poi testo corretto
await (await page.$$('.stage-card'))[0].click();
await page.waitForSelector('#view-lesson:not(.hidden)');
await shot('02-lesson');
assert.match(await page.textContent('#next-hint'), /indice/);
assert.equal((await page.$$('#next-hint .lookahead .la')).length, 6, 'anteprima delle prossime 6 lettere');
const text = await textOf();
await page.keyboard.type('x');
assert.equal(await page.textContent('#st-err'), '1');
assert.ok(await page.$eval('#text-box .ch.cur', (e) => e.classList.contains('wrong')));
assert.equal((await page.$$('#stave .n.miss')).length, 1, 'la stonatura appare sul pentagramma');
await page.keyboard.type(text, { delay: 15 });
await waitResult();
assert.ok((await page.$$('#intensity i.on')).length >= 1, 'digitando l\'intensita sale');
await shot('03-result');
assert.match(await page.textContent('#res-title'), /Studio 1 di 3/);
assert.ok((await page.$$('#stave .n.hit')).length >= 10, 'le note suonate si accendono');

for (let i = 0; i < 2; i++) {
  await page.click('#btn-next');
  await waitLesson();
  await page.keyboard.type(await textOf(), { delay: 10 });
  await waitResult();
}
assert.match(await page.textContent('#res-title'), /Lezione completata/);
assert.match(await page.textContent('#btn-next'), /Prossima lezione/);
await page.click('#btn-next');
await page.waitForTimeout(200);
assert.match(await page.textContent('#lesson-title'), /Lezione 2/);
assert.match(await page.textContent('#ex-name'), /Studio 1 di 3: Scale/);

// Nel groove il pulsante musica silenzia/riaccende la base ritmica (parte accesa)
assert.ok(await page.$eval('#btn-music', (e) => e.classList.contains('on')));
await page.click('#btn-music');
assert.ok(!(await page.$eval('#btn-music', (e) => e.classList.contains('on'))));
await page.click('#btn-music');
assert.ok(await page.$eval('#btn-music', (e) => e.classList.contains('on')));

await page.click('#btn-map');
assert.equal((await page.$$('.stage-card.locked')).length, 17);
const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('dieciDita.v1')));
assert.equal(stored.stages.it.fj.stars, 3);
assert.equal(stored.history.length, 3);

// Inglese su layout US: lo Shift è indicato con la mano opposta
await page.selectOption('#sel-lang', 'en');
await page.selectOption('#sel-layout', 'us');
const free = await page.$$('.stage-card:not(.locked)');
await free[free.length - 2].click();
await page.waitForSelector('#view-lesson:not(.hidden)');
assert.match(await page.textContent('#next-hint'), /Shift/);
await shot('05-en-us');

// Tasto morto: accenti italiani su layout US
await page.selectOption('#sel-lang', 'it');
await page.click('#btn-map');
await page.evaluate(() => {
  const s = JSON.parse(localStorage.getItem('dieciDita.v1'));
  s.stages.it = {};
  for (const id of ['fj', 'dk', 'sl', 'ap', 'gh', 'ei', 'ru', 'ty', 'wo', 'qp', 'vm', 'bn', 'cv', 'xp', 'z', 'caps']) s.stages.it[id] = { stars: 1, bestWpm: 1, bestAcc: 95 };
  localStorage.setItem('dieciDita.v1', JSON.stringify(s));
});
await page.reload();
await page.selectOption('#sel-layout', 'us');
await (await page.$$('.stage-card'))[16].click();
await page.waitForSelector('#view-lesson:not(.hidden)');
const accText = await textOf();
const firstAccent = [...accText].find((c) => 'àèìòùé'.includes(c));
const idx = [...accText].indexOf(firstAccent);
await page.keyboard.type(accText.slice(0, idx));
assert.match(await page.textContent('#next-hint'), /premi/);
await page.evaluate(() => document.getElementById('catcher').dispatchEvent(new KeyboardEvent('keydown', { key: 'Dead', code: 'Backquote', bubbles: true })));
assert.match(await page.textContent('#next-hint'), /ora la lettera/);
assert.equal(await page.textContent('#keyboard .key.next .base'), firstAccent.normalize('NFD')[0]);
await page.keyboard.insertText(firstAccent);
assert.equal(await page.$eval('#text-box', (el) => el.querySelectorAll('.ch.done').length), idx + 1);
await shot('06-dead-key');

// Rilevamento automatico del layout dal tasto accanto alla L
await page.evaluate(() => document.getElementById('catcher').dispatchEvent(new KeyboardEvent('keydown', { key: 'ò', code: 'Semicolon', bubbles: true })));
assert.equal(await page.$eval('#sel-layout', (e) => e.value), 'it');

// Ultrawide: lezione su due colonne
await page.setViewportSize({ width: 3440, height: 1440 });
await page.click('#btn-map');
await (await page.$$('.stage-card'))[0].click();
await page.waitForSelector('#view-lesson:not(.hidden)');
const kbBox = await page.$eval('#keyboard', (e) => e.getBoundingClientRect().left);
const txtBox = await page.$eval('#text-box', (e) => e.getBoundingClientRect().right);
assert.ok(kbBox > txtBox, 'su ultrawide la tastiera sta a destra del testo');
await shot('08-ultrawide');
await page.setViewportSize({ width: 1200, height: 900 });

// Scrittura libera: una frase propria diventa uno studio singolo; Ascolta non blocca
await page.click('#btn-map');
await page.fill('#free-text', 'ciao mondo');
await page.click('#free-listen');
await page.click('#free-play');
await page.waitForSelector('#view-lesson:not(.hidden)');
assert.match(await page.textContent('#lesson-title'), /Scrittura libera/);
assert.equal(await textOf(), 'ciao mondo');
await page.keyboard.type('ciao mondo', { delay: 10 });
await waitResult();
await page.click('#btn-listen');
await page.click('#btn-next');
await page.waitForSelector('#view-map:not(.hidden)');

await page.click('#btn-stats');
await shot('07-stats');
assert.equal(await page.textContent('#tot-sessions'), '4'); // 3 studi + 1 scrittura libera
assert.ok((await page.$$('#heat-keyboard .key[class*=" h"]')).length >= 1);

await browser.close();
if (errors.length) { console.error(errors); process.exit(1); }
console.log('e2e OK');
