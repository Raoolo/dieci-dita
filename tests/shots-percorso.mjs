/* Schermate di controllo del percorso a tappe di Suona (non è un test): node tests/shots-percorso.mjs /tmp/cartella
 * Server loopback interno; a 1366x768 e 1920x1080: catalogo con il percorso (tre tappe fatte, la quarta consigliata),
 * uno studio con le lettere nuove evidenziate (striscia, guida, maestro), riepilogo con «Prossima tappa». */
import { chromium, launchOptions } from './pw.mjs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import http from 'node:http';
import fs from 'node:fs';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = process.argv[2] || '/tmp/percorso-schermate';
fs.mkdirSync(out, { recursive: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.mp3': 'audio/mpeg', '.woff2': 'font/woff2', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  const file = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${server.address().port}/suona.html`;
const browser = await chromium.launch(launchOptions ? launchOptions() : {});
const done = (t) => ({ runs: 2, bestAccuracy: 98.5, bestTempo: t, last: '2026-12-17' });
for (const [w, h] of [[1366, 768], [1920, 1080]]) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  const go = async (song, songs = {}) => {
    await page.goto(base);
    await page.evaluate(([song, songs]) => { localStorage.clear(); localStorage.setItem('dieciDita.suona.v2', JSON.stringify({ v: 2, lastSong: song, guide: true, songs })); }, [song, songs]);
    await page.goto(base);
    await page.waitForFunction(() => window.DDSuonaApp && document.querySelector('#melody .col.current'));
    await page.focus('#catcher');
  };
  const progress = { passi: done(60), 'studio-al': done(64), 'studio-sg': done(62), 'chiaro-di-luna': { runs: 1, bestAccuracy: 91, bestTempo: null, last: '2026-12-18' } };
  // 1. catalogo con il percorso in cima
  await go('chiaro-di-luna', progress);
  await page.click('#btn-songs');
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${out}/${w}-1-catalogo-percorso.png` });
  await page.screenshot({ path: `${out}/${w}-1b-catalogo-percorso-intero.png`, fullPage: true });
  // 2. studio con lettere nuove: striscia, guida, maestro
  await go('studio-ro', progress);
  for (let k = 0; k < 2; k++) { await page.keyboard.type(await page.evaluate(() => DDSuonaApp.state.run.expected)); await page.waitForTimeout(500); }
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}/${w}-2-studio-lettere-nuove.png` });
  // 3. riepilogo: studio pulito e a tempo -> «Prossima tappa»
  await go('studio-al', progress);
  for (let k = 0; k < 200; k++) {
    const s = await page.evaluate(() => ({ done: DDSuonaApp.state.run.done, ch: DDSuonaApp.state.run.expected }));
    if (s.done) break;
    if (k > 0) await page.waitForFunction(() => DDSuonaApp.cue.dataset.beat === 'now' || !DDSuonaApp.state.follow.anchor, null, { timeout: 5000 });
    await page.keyboard.type(s.ch);
  }
  await page.waitForSelector('#results:not(.hidden)');
  await page.waitForTimeout(300);
  console.log(w, await page.textContent('#res-next'), '|', await page.textContent('#btn-advice'));
  await page.screenshot({ path: `${out}/${w}-3-riepilogo-prossima-tappa.png` });
  await page.close();
}
await browser.close();
server.close();
