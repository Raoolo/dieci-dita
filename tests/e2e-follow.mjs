// Verifica manuale: la base segue il tempo delle dita (stampa i bpm dopo digitazione veloce e lenta). Uso: node tests/e2e-follow.mjs
import { chromium, launchOptions } from './pw.mjs';
const b = await chromium.launch(launchOptions());
const p = await b.newPage({ viewport: { width: 1200, height: 900 } });
const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.goto('http://localhost:8800/');
await p.click('#course-skip');
await (await p.$$('.stage-card'))[0].click();
await p.waitForSelector('#view-lesson:not(.hidden)');
const text = await p.$eval('#text-box', (el) => Array.from(el.querySelectorAll('.ch')).map((c) => c.textContent).join(''));
console.log('start bpm', await p.textContent('#bpm-value'), '| ctx time advancing?', await p.evaluate(() => new Promise((r) => { const c = new AudioContext(); const t0 = c.currentTime; setTimeout(() => r([c.state, c.currentTime - t0]), 300); })));
await p.keyboard.type(text.slice(0, 14), { delay: 250 }); // 4 caratteri/s → 120 bpm
await p.waitForTimeout(300);
console.log('after fast typing bpm', await p.textContent('#bpm-value'), 'groove', await p.evaluate(() => ({ bpm: DD.music.groove.bpm, ikis: DD.music.groove.ikis.map((x) => +x.toFixed(2)), running: DD.music.groove.running })));
await p.keyboard.type(text.slice(14, 26), { delay: 700 }); // ~1.4 caratteri/s → ~43 bpm
await p.waitForTimeout(300);
console.log('after slow typing bpm', await p.textContent('#bpm-value'), await p.evaluate(() => DD.music.groove.bpm));
console.log('errors', errs);
await b.close();
