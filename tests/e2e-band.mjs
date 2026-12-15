// Verifica manuale: gli strumenti veri (smplr) si caricano dalla rete e il motore li usa. Uso: node tests/e2e-band.mjs
import { chromium, launchOptions } from './pw.mjs';
const b = await chromium.launch(launchOptions());
const p = await b.newPage({ viewport: { width: 1200, height: 900 } });
const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
await p.goto(`http://localhost:${process.argv[2] || 8800}/`);
await p.click('#course-skip');
const t0 = Date.now();
await p.waitForFunction(() => window.DD.band && (window.DD.band.ready || window.DD.band.error), null, { timeout: 60000 });
console.log('band:', await p.evaluate(() => DD.band), 'in', Math.round((Date.now() - t0) / 100) / 10, 's');
await (await p.$$('.stage-card'))[0].click();
await p.waitForSelector('#view-lesson:not(.hidden)');
console.log('kitOn', await p.evaluate(() => ({ kitOn: DD.music.groove.kitOn, hasKit: !!DD.music.groove.kit, running: DD.music.groove.running })));
const text = await p.$eval('#text-box', (el) => Array.from(el.querySelectorAll('.ch')).map((c) => c.textContent).join(''));
await p.keyboard.type(text.slice(0, 16), { delay: 300 });
await p.waitForTimeout(1500);
console.log('level', await p.evaluate(() => DD.music.groove.level), 'errors', errs);
await b.close();
