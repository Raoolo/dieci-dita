// Verifica manuale: l'intensita' a strati sale digitando a ritmo e scende in pausa. Uso: node tests/e2e-layers.mjs
import { chromium, launchOptions } from './pw.mjs';
const b = await chromium.launch(launchOptions());
const p = await b.newPage({ viewport: { width: 1200, height: 900 } });
const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.goto('http://localhost:8800/');
await p.click('#course-skip');
await (await p.$$('.stage-card'))[0].click();
await p.waitForSelector('#view-lesson:not(.hidden)');
const text = await p.$eval('#text-box', (el) => Array.from(el.querySelectorAll('.ch')).map((c) => c.textContent).join(''));
await p.keyboard.type(text.slice(0, 12), { delay: 330 }); // ~3 car/s a 60 bpm = ritmo pieno
await p.waitForTimeout(200);
console.log('fast: level', await p.evaluate(() => ({ target: DD.music.groove.targetLevel, level: DD.music.groove.level, bpm: DD.music.groove.bpm })), 'bars on', (await p.$$('#intensity i.on')).length, 'beat pulse seen', await p.$eval('#beat-dot', (e) => e.classList.contains('pulse')));
await p.waitForTimeout(3500);
console.log('after pause: level', await p.evaluate(() => DD.music.groove.targetLevel), 'bars on', (await p.$$('#intensity i.on')).length);
console.log('errors', errs);
await b.close();
