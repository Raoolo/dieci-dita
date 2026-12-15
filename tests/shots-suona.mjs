/* Schermate di controllo per Suona (non è un test): node tests/shots-suona.mjs /tmp/cartella
 * Server loopback interno; salva riposo, scorrimento su passaggio veloce e lento, ascolto a 1366x768 e 1920x1080. */
import { chromium, launchOptions } from './pw.mjs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import http from 'node:http';
import fs from 'node:fs';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = process.argv[2] || '/tmp/dd-shots';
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
const only = process.argv[3] || '';
for (const [w, h] of [[1366, 768], [1920, 1080]]) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  const go = async (song, extra = {}) => {
    await page.goto(base);
    await page.evaluate(([song, extra]) => { localStorage.setItem('dieciDita.suona.v1', JSON.stringify({ v: 1, lastSong: song, guide: true, ...extra })); }, [song, extra]);
    await page.goto(base);
    await page.waitForFunction(() => window.DDSuonaApp && document.querySelector('#melody .col.current'));
    await page.focus('#catcher');
  };
  const type = async (n, ms = 0) => { for (let k = 0; k < n; k++) { const ch = await page.evaluate(() => DDSuonaApp.state.run.expected); await page.keyboard.type(ch); if (ms) await page.waitForTimeout(ms); } };
  const tag = `${w}`;
  if (!only || only === 'riposo') { await go('ode-completa'); await page.screenshot({ path: `${out}/${tag}-riposo.png` }); }
  if (!only || only === 'veloce') { await go('per-elisa'); await type(5, 120); await page.waitForTimeout(60); await page.screenshot({ path: `${out}/${tag}-veloce.png` }); }
  if (!only || only === 'lento') { await go('minuetto'); await type(16, 150); await page.waitForTimeout(80); await page.screenshot({ path: `${out}/${tag}-lento.png` }); }
  if (!only || only === 'ascolto') { await go('fra-martino'); await page.click('#btn-listen'); await page.waitForTimeout(2600); await page.screenshot({ path: `${out}/${tag}-ascolto.png` }); await page.click('#btn-listen'); }
  if (!only || only === 'pianista') {
    await go('brilla', { pianist: true });
    await type(6, 300);
    const code = await page.evaluate(() => DDSuonaApp.state.run.expected);
    await page.keyboard.down(code); await page.waitForTimeout(450);
    await page.screenshot({ path: `${out}/${tag}-pianista.png` });
    await page.keyboard.up(code);
  }
  if (!only || only === 'testo') {
    await go('fra-martino', { lyrics: true });
    await page.screenshot({ path: `${out}/${tag}-testo-riposo.png` });
    await type(7, 200);
    await page.waitForTimeout(100);
    await page.screenshot({ path: `${out}/${tag}-testo.png` });
    await go('fra-martino', { lyrics: true });
    await page.click('#btn-listen'); await page.waitForTimeout(2300);
    await page.screenshot({ path: `${out}/${tag}-testo-ascolto.png` });
    await page.click('#btn-listen');
  }
  await page.close();
}
await browser.close(); server.close();
console.log('schermate in', out);
