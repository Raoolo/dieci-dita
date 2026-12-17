// Schermate dei formati di tastiera (js/formati.js) in Suona (piatta e 3D) e in Scorciatoie, a 1366x768.
//   node tests/shots-formati.mjs /tmp/formati-schermate
// Server statico interno su loopback, Chromium con WebGL software. Le schermate restano fuori dal repo.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, launchOptions } from './pw.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = process.argv[2] || '/tmp/formati-schermate';
fs.mkdirSync(OUT, { recursive: true });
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
const browser = await chromium.launch(launchOptions(['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required']));

async function open(page, { hands = '2d', fmt, layout = 'it', settings = false }) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  await ctx.addInitScript(([h, f, l, st, p]) => {
    window.DD_HANDS_FORCE = h; window.DD_HANDS_NO_GUARD = true;
    if (st) window.DD_SETTINGS_FORCE = 'open';
    localStorage.setItem('dieciDita.tastiera.v1', JSON.stringify({ v: 1, ...f }));
    if (p === 'suona') localStorage.setItem('dieciDita.suona.v2', JSON.stringify({ v: 2, guide: true, layout: l, settings: st, hands: { v: 2, on: h === '3d' } }));
    else localStorage.setItem('dieciDita.scorciatoie.v1', JSON.stringify({ v: 1, layout: l, platform: 'pc', hands: h === '3d' }));
  }, [hands, fmt, layout, settings, page]);
  const pg = await ctx.newPage();
  const errors = [];
  pg.on('pageerror', (e) => errors.push(e.message));
  pg.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  return { ctx, pg, errors };
}

const cases = [
  ['75', 'ansi'], ['60', 'ansi'], ['tkl', 'ansi'], ['100', 'iso'],
];
let bad = 0;
for (const hands of ['2d', '3d']) {
  for (const [size, std] of cases) {
    const { ctx, pg, errors } = await open('suona', { hands, fmt: { size, std } });
    await pg.goto(ORIGIN + '/suona.html');
    await pg.waitForFunction(() => window.DDSuonaApp && document.body.dataset.hands && document.body.dataset.hands !== 'loading', null, { timeout: 60000 });
    if (await pg.isVisible('#intro')) await pg.click('#intro-skip');
    await pg.waitForTimeout(hands === '3d' ? 2500 : 400);
    const r = await pg.evaluate(() => {
      const el = document.querySelector(document.body.dataset.hands === '3d' ? '#hands3d' : '#keyboard').getBoundingClientRect();
      return { right: el.right, bottom: el.bottom, w: innerWidth, h: innerHeight, fmt: document.getElementById('keyboard').dataset.format };
    });
    const ok = r.right <= r.w && r.bottom <= r.h && !errors.length;
    if (!ok) bad++;
    console.log(`${ok ? 'ok' : 'NO'} suona ${hands} ${size} ${std}`, JSON.stringify(r), errors.join(' | '));
    await pg.screenshot({ path: path.join(OUT, `suona-${hands}-${size}-${std}.png`) });
    await ctx.close();
  }
}
// pannello di scelta (Impostazioni aperte)
{
  const { ctx, pg } = await open('suona', { hands: '2d', fmt: { size: '75', std: 'ansi' }, settings: true });
  await pg.goto(ORIGIN + '/suona.html');
  await pg.waitForFunction(() => window.DDSuonaApp && document.body.dataset.hands === '2d');
  if (await pg.isVisible('#intro')) await pg.click('#intro-skip');
  await pg.waitForTimeout(300);
  await pg.screenshot({ path: path.join(OUT, 'suona-pannello-formato.png') });
  await ctx.close();
}
// Scorciatoie: 3D 75% con le frecce (Parola successiva), 60% con Fn (3D e tastiera disegnata con Ricarica = F5)
for (const [size, std, level, key, name, hands] of [['75', 'ansi', 'muoversi', 'ArrowRight', 'sc-3d-75-frecce', '3d'],
  ['60', 'ansi', 'muoversi', 'ArrowRight', 'sc-3d-60-fn', '3d'], ['60', 'iso', 'schede', 'F5', 'sc-2d-60-fn-tastiera-disegnata', '2d'],
  ['100', 'iso', 'muoversi', 'Home', 'sc-3d-100-iso', '3d']]) {
  const { ctx, pg, errors } = await open('sc', { hands, fmt: { size, std } });
  await pg.goto(ORIGIN + '/scorciatoie.html');
  await pg.waitForFunction(() => window.DDScApp);
  await pg.click(`[data-start="${level}"]`);
  await pg.evaluate((key) => {
    const S = DDScApp.S;
    const i = S.session.steps.findIndex((st) => { const sc = window.DDSc.byId(st.id); return sc.combo.pc && sc.combo.pc.key === key; });
    S.session.idx = i; DDScApp.renderStep();
  }, key);
  if (hands === '3d') await pg.waitForFunction(() => document.body.dataset.hands === '3d', null, { timeout: 60000 }).catch(() => {});
  await pg.waitForTimeout(hands === '3d' ? 3000 : 400);
  const info = await pg.evaluate(() => ({ combo: document.getElementById('sc-combo').textContent, note: document.getElementById('sc-fnnote').textContent,
    kb: document.getElementById('fake-kb').getBoundingClientRect().right, w: innerWidth,
    bottom: document.getElementById('fake-kb').getBoundingClientRect().bottom, h: innerHeight }));
  const ok = info.kb <= info.w && info.bottom <= info.h && !errors.length;
  if (!ok) bad++;
  console.log(`${ok ? 'ok' : 'NO'} sc ${name}`, JSON.stringify(info), errors.join(' | '));
  await pg.screenshot({ path: path.join(OUT, name + '.png') });
  await ctx.close();
}
await browser.close();
server.close();
console.log(bad ? `${bad} casi fuori schermo o con errori` : 'tutto in vista');
process.exit(bad ? 1 : 0);
