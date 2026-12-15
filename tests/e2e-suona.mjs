/* Test end-to-end della prova "Suona" (suona.html) con Playwright e un server temporaneo su 127.0.0.1.
 * Uso: node tests/e2e-suona.mjs
 *   SHOTS=/tmp/x      salva le schermate
 *   AUDIO_DIR=/tmp/y  esporta i render offline dell'anteprima: 60.wav/60.json, 80.*, 100.*, 160.* (+ digitazione.*)
 *                     e ogni brano del catalogo al suo tempo: brano-<id>.wav/json
 *                     WAV mono PCM 16 bit; JSON { bpm, notes:[{midi,time}], peak } con time in secondi dal primo frame
 * Richiede i campioni in samples/ (./samples/fetch.sh). Variabili PW_MODULE / PW_CHROME come in tests/e2e.mjs.
 */
import { createRequire } from 'node:module';
import { chromium, launchOptions } from './pw.mjs';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import http from 'node:http';
import fs from 'node:fs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shots = process.env.SHOTS || '';
const audioDir = process.env.AUDIO_DIR || '';
const D = createRequire(import.meta.url)('../js/suona/core.js');

for (const n of ['Fs3', 'C4', 'Ds4', 'Fs4']) assert.ok(fs.existsSync(path.join(ROOT, 'samples', n + '.mp3')), `manca samples/${n}.mp3: esegui ./samples/fetch.sh`);

// ---------- server temporaneo (solo loopback) ----------
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.mp3': 'audio/mpeg', '.woff2': 'font/woff2', '.json': 'application/json', '.md': 'text/plain' };
let blockSamples = null;   // null | 'all' | ['C4', ...]
const served = [];
const server = http.createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const file = path.join(ROOT, p);
  if (!file.startsWith(ROOT) || (blockSamples && p.startsWith('/samples/') && (blockSamples === 'all' || blockSamples.some((n) => p === `/samples/${n}.mp3`))) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404); res.end(); served.push([p, 404]); return;
  }
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
  served.push([p, 200]);
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const ORIGIN = `http://127.0.0.1:${server.address().port}`;
const PAGE = ORIGIN + '/suona.html';

const browser = await chromium.launch(launchOptions(['--autoplay-policy=no-user-gesture-required']));

async function open(viewport, opts = {}, { allow404 = false } = {}) {
  const page = await browser.newPage({ viewport, ...opts });
  const errors = [], remote = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !(allow404 && /404/.test(m.text()))) errors.push('console: ' + m.text()); });
  page.on('request', (r) => { if (!r.url().startsWith(ORIGIN) && !r.url().startsWith('data:')) remote.push(r.url()); });
  await page.goto(PAGE);
  await page.waitForFunction(() => DDSuonaApp.piano && DDSuonaApp.piano.status !== 'loading' && DDSuonaApp.piano.status !== 'idle', null, { timeout: 8000 });
  return { page, errors, remote };
}
const st = (page) => page.evaluate(() => { const r = DDSuonaApp.state.run; return { phrase: r.phraseIndex, pos: r.pos, expected: r.expected, errors: r.errors, done: r.done, paused: r.paused }; });
const notesLogged = (page) => page.evaluate(() => DDSuonaApp.piano.log.filter((e) => e.type === 'note').length);
const shot = (page, n) => (shots ? page.screenshot({ path: `${shots}/${n}.png`, fullPage: true }) : null);
const status = (page) => page.textContent('#status');

function writeWav(file, b64, sampleRate) {
  const pcm = Buffer.from(b64, 'base64');
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8);
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(sampleRate, 24); h.writeUInt32LE(sampleRate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  fs.writeFileSync(file, Buffer.concat([h, pcm]));
}

// ====================== Desktop ======================
{
  const { page, errors, remote } = await open({ width: 1366, height: 768 });
  // campioni veri: quattro file locali serviti e decodificati
  const samples = await page.evaluate(() => Object.fromEntries(Object.entries(DDSuonaApp.piano.buffers).map(([k, b]) => [k, +b.duration.toFixed(2)])));
  assert.deepEqual(Object.keys(samples).sort(), ['C4', 'Ds4', 'Fs3', 'Fs4']);
  for (const [k, d] of Object.entries(samples)) assert.ok(d > 1, `${k} dura ${d}s`);
  for (const n of ['Fs3', 'C4', 'Ds4', 'Fs4']) assert.ok(served.some(([p, s]) => p === `/samples/${n}.mp3` && s === 200), `servito ${n}`);
  assert.match(await page.textContent('#piano-state'), /Pianoforte pronto/);
  assert.equal(await page.textContent('#piece-title'), 'Inno alla gioia');
  assert.equal((await page.$$('#phrases li')).length, 4);
  assert.equal((await page.$$('#melody .col')).length, 15);
  assert.equal(await page.$eval('#melody .col.current .ch', (e) => e.textContent), 'f');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'catcher');
  // mani: due sagome fuori dalla tastiera; sui tasti nessun indicatore finché non si suona
  const geo = await page.evaluate(() => {
    const pb = document.getElementById('picto').getBoundingClientRect(), kb = document.getElementById('keyboard').getBoundingClientRect();
    const sp = DDSuonaApp.keyEls[' '].getBoundingClientRect();
    return { handsAbove: pb.bottom <= kb.top + 1, spaceBottom: sp.bottom, melodyTop: document.getElementById('melody').getBoundingClientRect().top, vh: innerHeight,
      dot: document.querySelectorAll('.kbdot.on').length, colored: document.querySelectorAll('.picto .fill .digit.up').length,
      palms: [...document.querySelectorAll('.picto .fill .palm')].map((p) => JSON.stringify(p.getBoundingClientRect())) };
  });
  assert.ok(geo.handsAbove, 'le mani stanno sopra la tastiera, non sui tasti');
  // mani sotto la riga del testo e prima dei comandi, segno sotto la lettera con il colore del dito
  const near = await page.evaluate(() => {
    const R = (el) => el.getBoundingClientRect();
    const letters = R(document.querySelector('#melody .col .ch')), pb = R(document.getElementById('picto')), ctl = R(document.querySelector('.controls'));
    const cue = document.querySelector('#melody .col.current .cue'), cur = R(document.querySelector('#melody .col.current .ch'));
    return { below: pb.top >= letters.bottom - 1, beforeControls: pb.bottom <= ctl.top, width: pb.width,
      cueFinger: cue && cue.dataset.finger, cueUnder: cue ? R(cue).top - cur.bottom : null, cueBg: cue && getComputedStyle(cue).backgroundColor,
      active: document.querySelector('.picto .hand.active') && document.querySelector('.picto .hand.active').classList.contains('left'),
      label: document.getElementById('finger').dataset.finger };
  });
  assert.ok(near.below && near.beforeControls, 'mani tra il testo e i comandi ' + JSON.stringify(near));
  assert.ok(near.width >= 180, `mani grandi abbastanza (${near.width}px)`);
  assert.deepEqual([near.cueFinger, near.label, near.active, near.cueBg], ['li', 'li', true, 'rgb(226, 180, 92)'], 'segno, etichetta e mano attiva: indice sinistro');
  assert.ok(near.cueUnder >= 0 && near.cueUnder < 16, 'segno subito sotto la lettera ' + near.cueUnder);
  // link discreti alle altre prove
  assert.deepEqual(await page.$$eval('.credits a[href*="prova=1"]', (as) => as.map((a) => a.getAttribute('href'))), ['index.html?prova=1', 'lab.html?prova=1']);
  assert.ok(geo.melodyTop >= 0 && geo.spaceBottom <= geo.vh, `1366x768: testo, mani e tastiera in vista (spazio a ${geo.spaceBottom}px)`);
  assert.equal(geo.dot, 0, 'a riposo nessun indicatore sui tasti');
  assert.equal(geo.colored, 1, 'un solo dito colorato: quello della prossima lettera');
  assert.equal(await page.textContent('#finger'), '«f»: indice sinistro');
  await shot(page, 'suona-01-inizio');

  // ---- una nota immediata per carattere giusto, Spazio compreso; niente su errore e maiuscola ----
  let n0 = await notesLogged(page);
  await page.keyboard.type('k');
  assert.equal(await notesLogged(page), n0, 'errore: nessuna nota');
  assert.equal((await st(page)).pos, 0, 'errore: nessun avanzamento');
  assert.match(await status(page), /Qui va «f», con l'indice sinistro/);
  await page.keyboard.type('F');
  assert.match(await status(page), /blocco maiuscole/);
  assert.equal(await notesLogged(page), n0);
  for (const ch of 'fj ') {
    await page.keyboard.type(ch);
    const last = await page.evaluate(() => { const p = DDSuonaApp.piano; const e = p.log.filter((x) => x.type === 'note').at(-1); return { e, now: p.ctx.currentTime }; });
    assert.ok(last.e.when - last.now < 0.03, 'nota immediata');
  }
  assert.equal(await notesLogged(page), n0 + 3, 'tre caratteri giusti, tre note (lo Spazio suona)');
  assert.deepEqual(await page.evaluate(() => DDSuonaApp.piano.log.filter((e) => e.type === 'note').slice(-3).map((e) => [e.midi, e.sample])), [[64, 'Ds4'], [64, 'Ds4'], [65, 'Fs4']]);
  assert.deepEqual(await page.evaluate(() => DDSuonaApp.state.fx.filter((e) => e.kind === 'tap').map((e) => e.finger)), ['li', 'ri', 'th'], 'pollice per lo Spazio');

  // ---- dita: F resta sul posto, la E (fila sopra) si allunga; suggerimento con partenza e arrivo ----
  await page.keyboard.type('la s');
  assert.equal((await st(page)).expected, 'e');
  await page.waitForTimeout(300);
  const sug = await page.evaluate(() => ({
    up: [...document.querySelectorAll('.picto .fill .digit.up')].map((g) => g.dataset.finger),
    colored: document.querySelectorAll('.picto .fill .digit.up, .picto .fill .digit.demo').length,
    next: [...document.querySelectorAll('.key.is-next')].map((k) => k.dataset.ch),
    nextBg: getComputedStyle(document.querySelector('.key.is-next .cap')).backgroundColor,
    label: document.getElementById('finger').textContent,
  }));
  assert.deepEqual(sug, { up: ['lm'], colored: 1, next: ['e'], nextBg: 'rgb(111, 194, 147)', label: '«e»: medio sinistro' }, 'dito, tasto e nome coerenti a riposo');
  await shot(page, 'suona-02-suggerimento-e');
  await page.keyboard.type('e');
  const quick = await page.evaluate(() => ({
    colored: [...document.querySelectorAll('.picto .fill .digit.up, .picto .fill .digit.demo')].map((g) => g.dataset.finger),
    tap: [...document.querySelectorAll('.picto .outline .digit.tap')].map((g) => g.dataset.finger),
    label: document.getElementById('finger').textContent, next: [...document.querySelectorAll('.key.is-next')].map((k) => k.dataset.ch),
  }));
  assert.deepEqual(quick, { colored: ['li'], tap: ['lm'], label: '«r»: indice sinistro', next: ['r'] }, 'subito dopo il tasto: tocco sul medio, colore solo sull\'indice suggerito');
  await page.keyboard.type('r');
  const moves = await page.evaluate(() => DDSuonaApp.state.fx.filter((e) => e.kind === 'tap').map((e) => ({ ch: e.ch, f: e.finger, dx: e.to.x - e.home.x, dy: e.to.y - e.home.y })));
  const by = Object.fromEntries(moves.map((m) => [m.ch, m]));
  assert.ok(Math.hypot(by.f.dx, by.f.dy) < 1, 'F: il dito non si sposta');
  assert.ok(by.r.f === 'li' && by.r.dy < -20, 'R: l\'indice sinistro sale di una fila');
  assert.ok(by.e.f === 'lm' && by.e.dy < -20, 'E: il medio sale');
  const clear = await page.evaluate(() => DDSuonaApp.state.fx.filter((e) => e.kind === 'tap' && e.ch !== ' ').map((e) => {
    const cap = DDSuonaApp.keyEls[e.ch].querySelector('.cap'); const rg = document.createRange(); rg.selectNodeContents(cap);
    const t = rg.getBoundingClientRect(), w = document.getElementById('kb-wrap').getBoundingClientRect();
    const r = +document.querySelector('.kbdot-dot').getAttribute('r');
    return [e.ch, e.to.y - r - (t.bottom - w.top)];
  }));
  for (const [ch, gap] of clear) assert.ok(gap >= 0, `l'indicatore sta sotto la lettera «${ch}» (${gap.toFixed(1)} px)`);
  // durante il tocco l'indicatore va davvero sul tasto, poi torna al tasto base e sparisce
  await page.keyboard.type('a');
  await page.waitForTimeout(60);
  await page.keyboard.type(' ');
  await page.waitForTimeout(500);
  const back = await page.evaluate(() => { const h = DDSuonaApp.hands, d = h.dotPos(), e = DDSuonaApp.state.fx.at(-1); return { dist: Math.hypot(d.x - e.home.x, d.y - e.home.y), on: document.querySelectorAll('.kbdot.on').length }; });
  assert.deepEqual(back, { dist: 0, on: 0 }, 'indicatore tornato al tasto base e spento');

  // ---- anteprima: ritmo scritto a 60, dito in sincrono con la nota (primo compreso), interrompibile scrivendo ----
  const pos0 = (await st(page)).pos;
  const mark = await page.evaluate(() => DDSuonaApp.piano.log.length);
  await page.click('#btn-listen');
  await page.waitForFunction(() => DDSuonaApp.state.fx.filter((e) => e.kind === 'demo').length >= 9, null, { timeout: 12000 });
  const pv = await page.evaluate((m) => {
    const notes = DDSuonaApp.piano.log.slice(m).filter((e) => e.type === 'note');
    const demos = DDSuonaApp.state.fx.filter((e) => e.kind === 'demo');
    return { midi: notes.map((e) => e.midi), times: notes.map((e) => e.when - notes[0].when), vel: notes.map((e) => e.vel), sync: demos.map((d, i) => Math.round((d.at - notes[i].when) * 1000)) };
  }, mark);
  const ph1 = D.buildPiece().phrases[0];
  assert.deepEqual(pv.midi, D.buildPiece().phrases.flatMap((p) => p.notes.map((x) => x.midi)), 'anteprima del brano intero: tutte le note, in calendario');
  D.schedule(ph1, 60).forEach((e, i) => assert.ok(Math.abs(pv.times[i] - e.t) < 0.002, `ritmo scritto, nota ${i}`));
  assert.ok(pv.times[13] - pv.times[12] > 1.45, 'Mi puntato');
  assert.ok(pv.sync.every((d) => Math.abs(d) <= 60), 'gesti in sincrono con le note (ms) ' + pv.sync);
  assert.ok(new Set(pv.vel).size > 3, 'dinamica che cambia lungo la frase');
  assert.equal(await page.locator('.key.is-next, .picto .digit.up').count(), 0, 'in ascolto nessun suggerimento fermo');
  // la «r» dell'anteprima: l'indice va sul tasto R e torna
  await page.waitForFunction(() => DDSuonaApp.state.fx.some((e) => e.kind === 'demo' && e.ch === 'r'), null, { timeout: 4000 });
  await page.waitForTimeout(130);
  const reach = await page.evaluate(() => { const d = DDSuonaApp.state.fx.findLast((e) => e.kind === 'demo' && e.ch === 'r'); const t = DDSuonaApp.hands.dotPos(); const lit = [...document.querySelectorAll('.picto .fill .digit.demo')].map((g) => g.dataset.finger); return { d: Math.hypot(t.x - d.to.x, t.y - d.to.y), lit }; });
  assert.ok(reach.d < 3, 'durante la nota l\'indicatore è sul tasto R (' + reach.d.toFixed(1) + ' px)');
  assert.deepEqual(reach.lit, ['li'], 'nella sagoma preme l\'indice sinistro');
  await shot(page, 'suona-03-anteprima');
  const exp = (await st(page)).expected;
  await page.keyboard.type(exp);                    // scrivere interrompe l'ascolto
  assert.equal(await page.evaluate(() => DDSuonaApp.state.preview), null);
  assert.equal((await st(page)).pos, pos0 + 1, 'la lettera conta');
  const after = await page.evaluate(() => DDSuonaApp.piano.activeVoices());
  assert.ok(after <= 2, 'le note dell\'anteprima si spengono: voci attive ' + after);
  assert.equal(await page.locator('.picto .digit.demo, .key.is-demo').count(), 0, 'niente residui dell\'anteprima');
  assert.equal(await page.locator('.key.is-next').count(), 1, 'torna il suggerimento');

  // ---- stesso spartito a 100: tempi scalati, poi stop col pulsante ----
  await page.click('.tempo [data-bpm="100"]');
  const m100 = await page.evaluate(() => DDSuonaApp.piano.log.length);
  await page.click('#btn-listen');
  await page.waitForFunction(() => DDSuonaApp.state.fx.filter((e) => e.kind === 'demo').length >= 1 && DDSuonaApp.state.preview, null, { timeout: 4000 });
  const t100 = await page.evaluate((m) => { const n = DDSuonaApp.piano.log.slice(m).filter((e) => e.type === 'note'); return n.map((e) => e.when - n[0].when); }, m100);
  D.schedule(ph1, 100).forEach((e, i) => assert.ok(Math.abs(t100[i] - e.t) < 0.002, `ritmo a 100, nota ${i}`));
  await page.click('#btn-listen');
  assert.equal(await page.evaluate(() => DDSuonaApp.state.preview), null);
  assert.equal(await page.textContent('#btn-listen span'), 'Ascolta il brano');

  // ---- pausa: niente note, niente avanzamento, niente anteprima ----
  await page.keyboard.press('Escape');
  assert.ok((await st(page)).paused);
  assert.ok(await page.isVisible('#veil'));
  n0 = await notesLogged(page);
  const p0 = (await st(page)).pos;
  await page.keyboard.type((await st(page)).expected);
  await page.click('#btn-listen').catch(() => {});
  await page.waitForTimeout(300);
  assert.equal(await notesLogged(page), n0, 'in pausa nessuna nota');
  assert.equal((await st(page)).pos, p0);
  await shot(page, 'suona-04-pausa');
  await page.click('#btn-resume');
  assert.ok(!(await st(page)).paused);

  // ---- muto: la nota c'è ma l'uscita è a zero ----
  await page.click('#btn-mute');
  assert.equal(await page.textContent('#mute-label'), 'Muto');
  await page.keyboard.type((await st(page)).expected);
  await page.waitForTimeout(80);
  assert.deepEqual(await page.evaluate(() => [DDSuonaApp.piano.log.filter((e) => e.type === 'note').at(-1).muted, DDSuonaApp.piano.out.gain.value]), [true, 0]);
  await page.click('#btn-mute');
  assert.equal(await page.evaluate(() => DDSuonaApp.piano.muted), false);

  // ---- pressione irregolare: raffiche e esitazioni, niente code accumulate né suoni durante l'attesa ----
  const gaps = [15, 20, 600, 25, 15, 1800, 40, 30, 2600];
  for (const g of gaps) {
    await page.keyboard.type((await st(page)).expected);
    const v = await page.evaluate(() => [DDSuonaApp.piano.fullVoices(), DDSuonaApp.piano.activeVoices()]);
    assert.ok(v[0] <= 1 && v[1] <= 4, `in raffica una sola voce piena, le altre in smorzamento: ${v}`);
    if (g >= 1800) {
      const before = await notesLogged(page);
      await page.waitForTimeout(g);
      assert.equal(await notesLogged(page), before, 'nessun suono nuovo durante l\'esitazione');
      if (g >= 2600) assert.equal(await page.evaluate(() => DDSuonaApp.piano.activeVoices()), 0, 'dopo una lunga esitazione la nota si è spenta');
    } else await page.waitForTimeout(g);
  }

  // ---- fino in fondo con stonature sulla «r» (lettera più sbagliata) ----
  let rErr = 0;
  for (let g = 0; g < 200; g++) {
    const s = await st(page);
    if (s.done) break;
    if (s.expected === 'r' && rErr < 3) { await page.keyboard.type('t'); rErr++; }
    await page.keyboard.type(s.expected);
  }
  await page.waitForSelector('#results:not(.hidden)');
  assert.equal(await page.textContent('#res-title'), '«Inno alla gioia» completato');
  assert.match(await page.textContent('#res-metrics'), /Ritmo/);
  assert.match(await page.textContent('#res-metrics'), /«r» \(3\)/);
  assert.match(await page.textContent('#btn-target'), /Giro mirato sulla «r»/);
  assert.equal(await page.evaluate(() => DDSuonaApp.state.played.length), 62, 'primo giro: 62 note, una per carattere giusto');
  await shot(page, 'suona-05-completato');

  // ---- giro mirato: stessa melodia, parole piene di «r», confronto chiaro ----
  await page.click('#btn-target');
  const texts = await page.evaluate(() => DDSuonaApp.state.run.texts);
  assert.deepEqual(texts, D.targetedTexts('r'));
  assert.ok(texts[0].startsWith('fj '));
  assert.match(await status(page), /Giro mirato sulla «r»/);
  const playedBefore = await page.evaluate(() => DDSuonaApp.state.played.length);
  let one = false;
  for (let g = 0; g < 200; g++) {
    const s = await st(page);
    if (s.done) break;
    if (s.expected === 'r' && !one) { await page.keyboard.type('t'); one = true; }
    await page.keyboard.type(s.expected);
  }
  await page.waitForSelector('#results:not(.hidden)');
  const round2 = await page.evaluate((b) => DDSuonaApp.state.played.slice(b).map((p) => p.midi), playedBefore);
  assert.deepEqual(round2, D.score().phrases.flat().map((x) => x.midi), 'stessa melodia, 62 note, una per carattere giusto');
  assert.match(await page.textContent('#res-title'), /Giro mirato sulla «r» completato/);
  assert.match(await page.textContent('#res-compare'), /Sulla «r»: 3 stonature prima, 1 stonatura adesso\./);
  await shot(page, 'suona-06-confronto');

  // ---- render offline dell'anteprima a 60/80/100: stesso codice, stessi campioni ----
  for (const bpm of D.BPM_CHOICES) {
    const r = await page.evaluate(async (bpm) => {
      const piece = DDSuona.buildPiece();
      const beat = 60 / bpm; const events = [];
      piece.phrases.forEach((ph, k) => DDSuona.schedule(ph, bpm).forEach((e) => events.push({ ...e, t: e.t + k * 16 * beat })));
      const out = await DDSuona.renderEvents(events, { start: 0.1 });
      const d = out.data; const sr = out.sampleRate;
      const rms = (a, b) => { let s = 0; const i0 = Math.max(0, Math.floor(a * sr)), i1 = Math.min(d.length, Math.floor(b * sr)); for (let i = i0; i < i1; i++) s += d[i] * d[i]; return Math.sqrt(s / Math.max(1, i1 - i0)); };
      const onsets = out.notes.map((n) => rms(n.time, n.time + 0.05) / Math.max(1e-6, rms(n.time - 0.05, n.time)));
      const pcm = new Int16Array(d.length);
      for (let i = 0; i < d.length; i++) pcm[i] = Math.max(-32768, Math.min(32767, Math.round(d[i] * 32767)));
      let bin = ''; const u8 = new Uint8Array(pcm.buffer);
      for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
      return { notes: out.notes, peak: out.peak, status: out.status, sr, first: Math.abs(d[0]), lead: rms(0, 0.09), onsets,
        samples: [...new Set(out.log.filter((e) => e.type === 'note').map((e) => e.sample))].sort(), b64: btoa(bin) };
    }, bpm);
    assert.equal(r.status, 'ready');
    assert.deepEqual(r.samples, ['C4', 'Ds4', 'Fs3', 'Fs4'], 'usa i quattro campioni veri');
    assert.equal(r.notes.length, 62);
    assert.deepEqual(r.notes.map((x) => x.midi), D.score().phrases.flat().map((x) => x.midi));
    assert.ok(Math.abs(r.notes[0].time - 0.1) < 1e-6);
    assert.ok(r.peak < 1 && r.peak > 0.05, `picco ${r.peak}`);
    assert.ok(r.first < 1e-4 && r.lead < 1e-4, 'silenzio prima della prima nota');
    const weak = r.onsets.filter((x) => x < 1.15).length;
    assert.ok(weak <= 6, `attacchi udibili sulle note (deboli: ${weak})`);
    console.log(`  render ${bpm} BPM: picco ${r.peak.toFixed(3)}, 62 note`);
    if (audioDir) {
      fs.mkdirSync(audioDir, { recursive: true });
      writeWav(path.join(audioDir, `${bpm}.wav`), r.b64, r.sr);
      fs.writeFileSync(path.join(audioDir, `${bpm}.json`), JSON.stringify({ bpm, sampleRate: r.sr, notes: r.notes, peak: r.peak }, null, 1));
    }
  }
  // render della digitazione irregolare: raffica, esitazione lunga, nota ripetuta
  const typing = await page.evaluate(async () => {
    const notes = DDSuona.buildPiece().phrases[0].notes;
    const gaps = [0, 0.05, 0.05, 0.6, 0.04, 0.03, 3.2, 0.2, 0.25, 0.9, 0.05, 0.05, 0.05, 0.05, 0.4];
    let t = 0; const events = notes.map((n, i) => { t += gaps[i]; return { midi: n.midi, t, vel: DDSuona.expression(notes, i), dur: n.beats }; });
    const out = await DDSuona.renderEvents(events, { start: 0.1 });
    const d = out.data, sr = out.sampleRate;
    const rms = (a, b) => { let s = 0; for (let i = Math.floor(a * sr); i < Math.floor(b * sr); i++) s += d[i] * d[i]; return Math.sqrt(s / ((b - a) * sr)); };
    const quiet = rms(0.1 + events[5].t + 2.0, 0.1 + events[6].t - 0.05);
    const pcm = new Int16Array(d.length);
    for (let i = 0; i < d.length; i++) pcm[i] = Math.max(-32768, Math.min(32767, Math.round(d[i] * 32767)));
    let bin = ''; const u8 = new Uint8Array(pcm.buffer);
    for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return { peak: out.peak, quiet, notes: out.notes, sr, b64: btoa(bin) };
  });
  assert.ok(typing.peak < 1, `raffica senza saturazione (picco ${typing.peak.toFixed(3)})`);
  assert.ok(typing.quiet < 2e-3, `silenzio durante l'esitazione (RMS ${typing.quiet.toExponential(2)})`);
  if (audioDir) {
    writeWav(path.join(audioDir, 'digitazione.wav'), typing.b64, typing.sr);
    fs.writeFileSync(path.join(audioDir, 'digitazione.json'), JSON.stringify({ bpm: null, sampleRate: typing.sr, notes: typing.notes, peak: typing.peak }, null, 1));
    console.log('  render esportati in ' + audioDir);
  }

  assert.deepEqual(await page.evaluate(() => Object.keys(localStorage).filter((k) => k !== 'dieciDita.suona.v1')), [], 'solo la chiave dei progressi di Suona');
  assert.deepEqual(remote, [], 'nessuna richiesta fuori dal server locale');
  assert.deepEqual(errors, []);
  await page.close();
  console.log('desktop: ok');
}

// ====================== Frasi, tempo libero e guida del ritmo ======================
{
  const { page, errors } = await open({ width: 1366, height: 768 });
  const R = (sel) => page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return [r.top + scrollY, r.height, r.left, r.width].map((x) => Math.round(x)); }, sel);
  const layout = async () => ({ melody: await R('#melody'), guide: await R('.guide'), picto: await R('#picto'), controls: await R('.controls'), kb: await R('#keyboard') });
  const base = await layout();
  const sameLayout = async (when) => assert.deepEqual(await layout(), base, `nessun salto del layout: ${when}`);
  await page.keyboard.type('fj l');
  await sameLayout('mentre si scrive');

  // ---- dopo un clic su un comando si torna a scrivere: Spazio e lettere suonano, non ripremono il pulsante ----
  await page.click('#bpm-up');
  assert.equal(await page.evaluate(() => DDSuonaApp.state.bpm), 65);
  let p0 = (await st(page)).pos;
  await page.keyboard.type('a');
  await page.keyboard.type(' ');
  assert.equal((await st(page)).pos, p0 + 2, 'dopo + la lettera e lo Spazio suonano');
  assert.equal(await page.evaluate(() => DDSuonaApp.state.bpm), 65, 'lo Spazio non ripreme +');
  for (const sel of ['.presets [data-bpm="80"]', '#btn-rhythm', '#btn-rhythm', '#bpm-down']) {
    await page.click(sel);
    p0 = (await st(page)).pos;
    await page.keyboard.type((await st(page)).expected);
    assert.equal((await st(page)).pos, p0 + 1, `dopo il clic su ${sel} si scrive subito`);
  }
  assert.equal(await page.evaluate(() => DDSuonaApp.state.bpm), 75);
  // con la tastiera il fuoco resta sul comando
  await page.focus('#bpm-up');
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => [DDSuonaApp.state.bpm, document.activeElement.id].join()), '80,bpm-up');
  await page.keyboard.press('Space');
  assert.equal(await page.evaluate(() => DDSuonaApp.state.bpm), 85, 'Spazio su un comando a fuoco lo preme');
  await page.click('.presets [data-bpm="60"]');

  // ---- scrivere durante l'ascolto: audio fermo, messaggio d'ascolto tolto, tempo d'ascolto non contato ----
  await page.click('#btn-listen');
  await page.waitForFunction(() => DDSuonaApp.state.preview && DDSuonaApp.state.preview.timers.length, null, { timeout: 4000 });
  assert.equal(await page.evaluate(() => DDSuonaApp.state.run.held), true, 'in ascolto il tempo suonato si ferma');
  const act0 = await page.evaluate(() => DDSuonaApp.state.run.activeMs());
  await page.waitForTimeout(600);
  assert.ok(await page.evaluate((a) => DDSuonaApp.state.run.activeMs() - a, act0) < 5, 'tempo fermo durante l\'ascolto');
  await page.keyboard.type((await st(page)).expected);
  assert.equal(await status(page), '', 'niente messaggio d\'ascolto rimasto');
  assert.equal(await page.evaluate(() => DDSuonaApp.state.run.held), false);

  // ---- anteprima a 160: un solo dito colorato e un solo tasto acceso anche sulle crome (l → e) ----
  await page.click('#phrases li:nth-child(1) button');
  await page.click('.presets [data-bpm="160"]');
  await page.evaluate(() => {
    window.__maxLit = { digits: 0, keys: 0 };
    const tick = () => {
      const m = window.__maxLit;
      m.digits = Math.max(m.digits, document.querySelectorAll('.picto .fill .digit.demo, .picto .fill .digit.up').length);
      m.keys = Math.max(m.keys, document.querySelectorAll('.key.is-demo').length);
      if (DDSuonaApp.state.preview) requestAnimationFrame(tick);
    };
    window.__startLit = () => requestAnimationFrame(tick);
  });
  await page.click('#btn-listen');
  await page.evaluate(() => window.__startLit());
  await page.waitForFunction(() => !DDSuonaApp.state.preview, null, { timeout: 10000 });
  assert.deepEqual(await page.evaluate(() => window.__maxLit), { digits: 1, keys: 1 }, 'mai due dita o due tasti accesi insieme');
  // stop a metà del ritorno dell'indicatore (60 BPM, 550 ms dopo l'attacco): si ferma subito
  await page.click('.presets [data-bpm="60"]');
  const fxs = await page.evaluate(() => DDSuonaApp.state.fx.length);
  await page.click('#btn-listen');
  await page.waitForFunction((k) => DDSuonaApp.state.fx.slice(k).some((e) => e.kind === 'demo'), fxs, { timeout: 4000 });
  await page.waitForTimeout(550);
  await page.click('#btn-listen');
  assert.deepEqual(await page.evaluate(() => ({ on: document.querySelectorAll('.kbdot.on').length, segs: DDSuonaApp.hands._segs.length, demo: document.querySelectorAll('.digit.demo, .key.is-demo').length })), { on: 0, segs: 0, demo: 0 }, 'stop: indicatore e dita fermi subito');

  // ---- guida del ritmo al passaggio di frase: puntata, croma, minima, poi la frase 2 ----
  await page.click('#scope-all');
  await page.click('#btn-rhythm');
  for (let g = 0; g < 15; g++) await page.keyboard.type((await st(page)).expected);
  await page.keyboard.type((await st(page)).expected);
  assert.equal((await st(page)).phrase, 1);
  assert.deepEqual(await page.evaluate(() => DDSuonaApp.state.rhythm.log.slice(-4).map((c) => [c.beats, c.phrase, c.ms])), [[1.5, 0, 1500], [0.5, 0, 500], [2, 1, 2000], [1, 1, 1000]], 'tra le frasi la minima finale dà l\'attesa giusta');
  await page.click('#btn-rhythm');
  await page.click('#btn-restart');

  // ---- frase 4 subito, senza fare le altre ----
  await page.click('#phrases li:nth-child(4) button');
  let s = await st(page);
  assert.deepEqual([s.phrase, s.pos, s.errors, s.expected], [3, 0, 0, 'f'], 'frase 4 da sola, statistiche azzerate');
  assert.equal(await page.getAttribute('#phrases li:nth-child(4) button', 'aria-pressed'), 'true');
  assert.equal(await page.getAttribute('#scope-all', 'aria-pressed'), 'false');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'catcher', 'si scrive subito');
  assert.equal(await page.textContent('#next-phrase'), 'Frase 4 da sola');
  // anteprima della frase 4: le sue note, il segno segue la lettera che suona con il colore del dito
  const m4 = await page.evaluate(() => DDSuonaApp.piano.log.length);
  const fx4 = await page.evaluate(() => DDSuonaApp.state.fx.length);
  await page.click('#btn-listen');
  await page.waitForFunction((k) => DDSuonaApp.state.fx.slice(k).filter((e) => e.kind === 'demo').length >= 3 && DDSuonaApp.state.preview, fx4, { timeout: 5000 });
  const pv4 = await page.evaluate((m) => {
    const c = DDSuonaApp.cue; const col = c.parentNode;
    return { midi: DDSuonaApp.piano.log.slice(m).filter((e) => e.type === 'note').map((e) => e.midi), kind: c.dataset.kind, finger: c.dataset.finger,
      i: col ? [...col.parentNode.children].indexOf(col) : -1, hand: !!document.querySelector('.picto .hand.active'), demoCh: DDSuonaApp.state.fx.at(-1).ch };
  }, m4);
  assert.deepEqual(pv4.midi, D.buildPiece().phrases[3].notes.map((n) => n.midi), 'anteprima della frase 4');
  assert.equal(pv4.kind, 'demo');
  assert.ok(pv4.hand, 'in anteprima la mano che suona è ingrandita');
  await sameLayout('in anteprima');
  await shot(page, 'suona-08-anteprima-frase4');
  // cambio frase durante l'ascolto: anteprima ferma, nessuna nota in calendario
  await page.click('#phrases li:nth-child(2) button');
  assert.equal(await page.evaluate(() => DDSuonaApp.state.preview), null, 'cambio frase: ascolto fermato');
  await page.waitForTimeout(150);
  assert.equal(await page.evaluate(() => DDSuonaApp.piano.pendingSources()), 0, 'cambio frase: niente note rimaste');
  assert.equal((await st(page)).phrase, 1);
  await page.click('#phrases li:nth-child(4) button');
  let errs = 0;
  for (let g = 0; g < 40; g++) {
    s = await st(page);
    if (s.done) break;
    if (s.expected === 'e' && errs < 2) { await page.keyboard.type('w'); errs++; }
    await page.keyboard.type(s.expected);
  }
  await page.waitForSelector('#results:not(.hidden)');
  assert.equal(await page.textContent('#res-title'), 'Frase 4 completata');
  assert.equal(await page.evaluate(() => DDSuonaApp.state.run.playedNotes), 15);
  assert.equal(await page.textContent('#res-compare'), '', 'primo giro di questa frase: niente confronto');
  assert.equal(await page.textContent('#btn-again'), 'Rifai la frase 4');
  assert.ok(await page.isVisible('#btn-whole'));
  assert.ok(await page.isVisible('#phrases li:nth-child(1) button'), 'le frasi restano a portata anche nei risultati');
  await shot(page, 'suona-09-frase4-fatta');
  await page.click('#btn-again');
  for (let g = 0; g < 40; g++) { s = await st(page); if (s.done) break; await page.keyboard.type(s.expected); }
  await page.waitForSelector('#results:not(.hidden)');
  assert.match(await page.textContent('#res-compare'), /Intonazione dal .*% al 100%/, 'confronto con la stessa frase');
  // giro mirato direttamente dalla frase, senza aver fatto il brano
  await page.click('#btn-again');
  await page.keyboard.type('fx');
  for (let g = 0; g < 40; g++) { s = await st(page); if (s.done) break; await page.keyboard.type(s.expected); }
  await page.waitForSelector('#results:not(.hidden)');
  await page.click('#btn-target');
  const tr = await page.evaluate(() => ({ only: DDSuonaApp.state.run.only, target: DDSuonaApp.state.run.target, text: DDSuonaApp.state.run.phrase.text }));
  assert.equal(tr.only, 3);
  assert.equal(tr.text, D.targetedTexts(tr.target)[3], 'giro mirato sulla stessa frase');
  // ritorno al brano intero: il primo giro completo non si confronta con le frasi
  await page.click('#scope-all');
  s = await st(page);
  assert.deepEqual([s.phrase, s.pos, s.errors], [0, 0, 0]);
  assert.equal(await page.evaluate(() => DDSuonaApp.state.run.only), null);
  assert.equal(await page.evaluate(() => document.querySelectorAll('#melody .col').length), 15);

  // ---- tempo: preset, Beethoven, valori intermedi ----
  await page.click('.presets [data-bpm="160"]');
  assert.equal(await page.inputValue('#bpm'), '160');
  assert.match(await status(page), /160 battiti al minuto, quello scritto da Beethoven/);
  await page.fill('#bpm', '72');
  await page.press('#bpm', 'Enter');
  assert.equal(await page.evaluate(() => DDSuonaApp.state.bpm), 72);
  assert.equal(await page.locator('.presets [aria-checked="true"]').count(), 0, 'tempo intermedio: nessun preset scelto');
  await page.click('#bpm-up');
  assert.equal(await page.evaluate(() => DDSuonaApp.state.bpm), 77);
  await page.fill('#bpm', '500'); await page.press('#bpm', 'Enter');
  assert.equal(await page.inputValue('#bpm'), String(D.BPM_MAX));
  await page.fill('#bpm', ''); await page.press('#bpm', 'Enter');
  assert.equal(await page.inputValue('#bpm'), String(D.BPM_MAX), 'campo vuoto: resta il tempo di prima');
  await page.fill('#bpm', '72'); await page.press('#bpm', 'Enter');
  const m72 = await page.evaluate(() => DDSuonaApp.piano.log.length);
  const fx72 = await page.evaluate(() => DDSuonaApp.state.fx.length);
  await page.click('#btn-listen');
  await page.waitForFunction((k) => DDSuonaApp.state.fx.slice(k).some((e) => e.kind === 'demo') && DDSuonaApp.state.preview, fx72, { timeout: 4000 });
  const t72 = await page.evaluate((m) => { const n = DDSuonaApp.piano.log.slice(m).filter((e) => e.type === 'note'); return n.map((e) => e.when - n[0].when); }, m72);
  D.schedule(D.buildPiece().phrases[0], 72).forEach((e, i) => assert.ok(Math.abs(t72[i] - e.t) < 0.002, `ritmo a 72, nota ${i}`));
  // cambio di tempo durante l'ascolto: riparte pulito al tempo nuovo
  await page.click('.presets [data-bpm="160"]');
  await page.waitForTimeout(100);
  assert.equal(await page.evaluate(() => DDSuonaApp.state.preview && DDSuonaApp.state.preview.bpm), 160);
  await page.click('#btn-listen');
  await page.waitForTimeout(150);
  assert.equal(await page.evaluate(() => DDSuonaApp.piano.pendingSources()), 0, 'stop: niente note in calendario');

  // ---- guida del ritmo a 160, frase 3 con le crome ----
  await page.click('#phrases li:nth-child(3) button');
  await page.click('#btn-rhythm');
  assert.equal(await page.getAttribute('#btn-rhythm', 'aria-pressed'), 'true');
  assert.match(await status(page), /Guida del ritmo attiva a 160/);
  assert.equal(await page.evaluate(() => DDSuonaApp.cue.dataset.beat), undefined, 'prima del primo tasto la guida aspetta');
  const n0 = await notesLogged(page);
  await page.waitForTimeout(700);
  assert.equal(await notesLogged(page), n0, 'nessuna nota automatica');
  const text3 = await page.evaluate(() => { const p = DDSuonaApp.state.run.phrase; return { text: p.text, notes: p.notes.map((n) => ({ beats: n.beats })) }; });
  assert.deepEqual(text3.notes.map((n) => n.beats), D.score().phrases[2].map((n) => n.beats), 'frase 3: stesse durate anche con il testo mirato');
  // le prime sei note (cinque semiminime e una croma) suonate seguendo la guida: si preme quando il segno è pieno
  for (let i = 0; i < 7; i++) {
    if (i > 0) await page.waitForFunction(() => DDSuonaApp.cue.dataset.beat === 'now', null, { timeout: 2000 });
    await page.keyboard.type(text3.text[i]);
  }
  const rl = await page.evaluate(() => ({ log: DDSuonaApp.state.rhythm.log.slice(-7), played: DDSuonaApp.state.played.slice(-7).map((p) => p.t) }));
  assert.equal(rl.log.length, 7);
  rl.log.forEach((c, i) => {
    assert.equal(c.bpm, 160);
    assert.equal(c.beats, text3.notes[i].beats, `durata scritta della nota ${i}`);
    assert.ok(Math.abs(c.ms - text3.notes[i].beats * 375) < 1e-6, `attesa ${c.ms} ms dopo la nota ${i}`);
    assert.equal(c.from, rl.played[i], 'parte dall\'istante vero del tasto');
    if (c.shownAt !== undefined) assert.ok(Math.abs(c.shownAt - c.due) < 40, `segno pieno in orario (${(c.shownAt - c.due).toFixed(1)} ms)`);
  });
  assert.deepEqual(rl.log.slice(4, 7).map((c) => c.ms), [375, 187.5, 187.5], 'semiminima, poi le due crome');
  assert.ok(rl.log.slice(0, 6).every((c) => c.shownAt !== undefined), 'il segno si è riempito a ogni nota');
  // chi esita: nessun suono in attesa, la guida si riallinea dal tasto vero
  await page.waitForTimeout(900);
  const waitNotes = await notesLogged(page);
  await page.waitForTimeout(300);
  assert.equal(await notesLogged(page), waitNotes, 'durante l\'attesa nessuna nota');
  assert.equal(await page.evaluate(() => DDSuonaApp.cue.dataset.beat), 'now', 'il segno resta pieno finché non premi');
  await page.keyboard.type((await st(page)).expected);
  const re = await page.evaluate(() => ({ c: DDSuonaApp.state.rhythm.log.at(-1), t: DDSuonaApp.state.played.at(-1).t }));
  assert.equal(re.c.from, re.t, 'riallineata sul tasto dopo l\'esitazione');
  await page.waitForTimeout(120);
  await shot(page, 'suona-10-ritmo-160');
  await sameLayout('con la guida del ritmo');
  // si ferma pulita: pausa, cambio tempo, ascolto, cambio frase
  const idle = () => page.evaluate(() => ({ beat: DDSuonaApp.cue.dataset.beat, timer: DDSuonaApp.state.rhythm.timer, cue: DDSuonaApp.state.rhythm.cue }));
  await page.keyboard.press('Escape');
  assert.deepEqual(await idle(), { beat: undefined, timer: 0, cue: null }, 'pausa: guida ferma');
  await page.click('#btn-resume');
  await page.keyboard.type((await st(page)).expected);
  assert.equal((await idle()).beat, 'wait');
  await page.click('.presets [data-bpm="100"]');
  assert.deepEqual(await idle(), { beat: undefined, timer: 0, cue: null }, 'cambio tempo: guida ferma');
  await page.keyboard.type((await st(page)).expected);
  assert.equal((await page.evaluate(() => DDSuonaApp.state.rhythm.log.at(-1).bpm)), 100, 'riparte al tempo nuovo');
  await page.click('#btn-listen');
  assert.deepEqual(await idle(), { beat: undefined, timer: 0, cue: null }, 'ascolto: guida ferma');
  await page.click('#btn-listen');
  await page.keyboard.type((await st(page)).expected);
  await page.click('#phrases li:nth-child(1) button');
  assert.deepEqual(await idle(), { beat: undefined, timer: 0, cue: null }, 'cambio frase: guida ferma');
  // fine: la guida non resta accesa sui risultati
  for (let g = 0; g < 40; g++) { s = await st(page); if (s.done) break; await page.keyboard.type(s.expected); }
  await page.waitForSelector('#results:not(.hidden)');
  assert.deepEqual(await idle(), { beat: undefined, timer: 0, cue: null }, 'fine: guida ferma');
  assert.equal(await page.evaluate(() => DDSuonaApp.cue.isConnected), false);
  // spenta: nessun segno che si riempie
  await page.click('#scope-all');
  await page.click('#btn-rhythm');
  await page.keyboard.type('fj');
  assert.equal(await page.evaluate(() => DDSuonaApp.cue.dataset.beat), undefined);
  assert.deepEqual(await page.evaluate(() => Object.keys(localStorage).filter((k) => k !== 'dieciDita.suona.v1')), [], 'solo la chiave dei progressi di Suona');
  assert.deepEqual(errors, []);
  await page.close();
  console.log('frasi, tempo e guida del ritmo: ok');
}

// ====================== Catalogo: tutti i brani, scelta, ascolto, digitazione, ripasso, render ======================
{
  const { page, errors, remote } = await open({ width: 1366, height: 768 });
  const songs = D.catalog();
  assert.ok(songs.length >= 6, 'catalogo caricato nella pagina');
  assert.deepEqual(await page.evaluate(() => DDSuona.catalog().map((g) => g.id)), songs.map((g) => g.id));
  // nessuna schermata obbligatoria: si scrive subito sull'Inno alla gioia
  assert.equal(await page.isVisible('#songs'), false);
  await page.keyboard.type('f');
  assert.equal((await st(page)).pos, 1);
  // pannello: tutti i brani subito, con livello, genere, tempo del brano e cosa allena; Esc lo chiude
  await page.click('#btn-songs');
  assert.equal(await page.getAttribute('#btn-songs', 'aria-expanded'), 'true');
  const cards = await page.$$eval('#song-list [data-song]', (bs) => bs.map((b) => ({ id: b.dataset.song, text: b.textContent, label: b.getAttribute('aria-label'), cur: b.getAttribute('aria-current') })));
  const byLevel = [...songs].sort((a, b) => a.level - b.level || songs.indexOf(a) - songs.indexOf(b));
  assert.deepEqual(cards.map((c) => c.id), byLevel.map((g) => g.id), 'pannello ordinato per livello');
  assert.equal(cards[0].id, 'passi', 'il più facile per primo');
  cards.forEach((c, i) => {
    const g = byLevel[i];
    assert.ok(c.text.includes(g.title) && c.text.includes(`tempo ${g.bpm}`) && c.text.includes(g.focus) && c.text.includes(g.style), c.text);
    assert.match(c.label, new RegExp(`livello ${g.level} di 5`));
  });
  assert.equal(cards.find((c) => c.id === 'ode').cur, 'true', 'l\'Inno alla gioia resta il brano di partenza');
  assert.equal(await page.evaluate(() => document.activeElement.dataset.song), 'ode', 'il fuoco va sul brano corrente');
  await shot(page, 'suona-12-brani');
  await page.keyboard.press('Escape');
  assert.equal(await page.isVisible('#songs'), false);
  assert.equal((await st(page)).paused, false, 'Esc chiude il pannello, non mette in pausa');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'btn-songs');
  // Tab oltre l'ultimo brano chiude il pannello (niente fuoco nascosto sotto); Maiusc+Tab torna a «Cambia brano» e poi chiude
  await page.click('#btn-songs');
  await page.focus(`#song-list [data-song="${byLevel.at(-1).id}"]`);
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'btn-reset', 'dopo l\'ultimo brano: «Azzera i progressi», ancora nel pannello');
  assert.equal(await page.isVisible('#songs'), true);
  await page.keyboard.press('Tab');
  assert.equal(await page.isVisible('#songs'), false, 'Tab fuori dal pannello lo chiude');
  await page.click('#btn-songs');
  await page.focus(`#song-list [data-song="${byLevel[0].id}"]`);
  await page.keyboard.press('Shift+Tab');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'btn-songs');
  assert.equal(await page.isVisible('#songs'), true, 'su «Cambia brano» il pannello resta aperto');
  await page.keyboard.press('Shift+Tab');
  assert.equal(await page.isVisible('#songs'), false, 'Maiusc+Tab fuori dal gruppo lo chiude');
  // il messaggio d'avvio del brano sparisce al primo tasto giusto
  await page.click('#btn-songs');
  await page.click('#song-list [data-song="passi"]');
  assert.match(await status(page), /Prima nota: «f»/);
  await page.keyboard.type('f');
  assert.equal(await status(page), '', 'niente «Prima nota» dopo il primo tasto');
  // due ripassi di fila: le lettere arrivate col primo (parole della K) si possono ripassare, mai una lettera vuota
  await page.click('#phrases li:nth-child(1) button');
  for (let k = 0; k < 20; k++) { const x = await st(page); if (x.done) break; await page.keyboard.type(x.expected); }
  await page.waitForSelector('#results:not(.hidden)');
  await page.selectOption('#review-letter', 'k');
  await page.click('#btn-target');
  const kTexts = await page.evaluate(() => DDSuonaApp.state.run.texts);
  assert.deepEqual(kTexts, D.targetedTexts('k', D.songById('passi')));
  const foreign = [...new Set(kTexts[0].replace(/ /g, ''))].find((c) => !D.lettersOf(D.songById('passi')).includes(c));
  assert.ok(foreign, 'il ripasso della K ha lettere fuori dal brano: ' + kTexts[0]);
  let wrongDone = false;
  for (let k = 0; k < 30; k++) {
    const x = await st(page);
    if (x.done) break;
    if (x.expected === foreign && !wrongDone) { await page.keyboard.type(foreign === 'z' ? 'x' : 'z'); wrongDone = true; }
    await page.keyboard.type(x.expected);
  }
  await page.waitForSelector('#results:not(.hidden)');
  const rv = await page.evaluate(() => ({ sel: document.getElementById('review-letter').value, opts: [...document.querySelectorAll('#review-letter option')].map((o) => o.value), btn: document.getElementById('btn-target').textContent }));
  assert.equal(rv.sel, foreign, 'proposta la lettera sbagliata, anche se non è del brano');
  assert.ok(rv.opts.includes(foreign));
  assert.equal(rv.btn, `Giro mirato sulla «${foreign}»`);
  // il menu delle lettere si usa da tastiera: la lettera premuta sceglie l'opzione, non va al gioco
  await page.focus('#review-letter');
  await page.keyboard.press('d');
  assert.equal(await page.inputValue('#review-letter'), 'd', 'scelta da tastiera nel menu');
  await page.click('#btn-target');
  assert.equal(await page.evaluate(() => DDSuonaApp.state.run.target), 'd', 'secondo ripasso sulla lettera scelta');
  await page.click('#btn-songs');
  await page.click('#song-list [data-song="ode"]');

  const played = () => page.evaluate(() => DDSuonaApp.state.played.length);
  for (const g of songs) {
    const piece = D.buildPiece(undefined, g);
    const melody = piece.phrases.flatMap((p) => p.notes.map((n) => n.midi));
    // ---- scelta ----
    await page.click('#btn-songs');
    await page.click(`#song-list [data-song="${g.id}"]`);
    assert.equal(await page.isVisible('#songs'), false);
    assert.equal(await page.textContent('#piece-title'), g.title);
    const meta = await page.textContent('#piece-meta');
    assert.ok(meta.includes(`livello ${g.level} di 5`) && meta.includes(`tempo del brano ${g.bpm}`) && meta.includes(g.composer), meta);
    assert.equal(await page.textContent('#piece-focus'), `Allena: ${g.focus}`);
    assert.equal(await page.getAttribute('#preset-song', 'data-bpm'), String(g.bpm));
    assert.equal(await page.locator('#phrases li').count(), g.phrases.length);
    assert.equal(await page.locator('#melody .col').count(), g.phrases[0].notes.length);
    let s = await st(page);
    assert.deepEqual([s.phrase, s.pos, s.errors, s.expected], [0, 0, 0, g.phrases[0].text[0]], `${g.id}: giro nuovo`);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'catcher', `${g.id}: si scrive subito`);
    // il pentagramma si adatta al registro: tutte le teste dentro il leggio
    const heads = await page.evaluate(() => { const m = document.getElementById('melody').getBoundingClientRect(), st = document.getElementById('stand').getBoundingClientRect(); return [...document.querySelectorAll('#melody .col .head')].map((h) => { const r = h.getBoundingClientRect(); return r.top >= st.top && r.bottom <= m.bottom && r.right <= st.right; }); });
    assert.ok(heads.every(Boolean), `${g.id}: note dentro il leggio`);
    // ---- ascolto del brano intero a 200: tutte le note in calendario, nell'ordine e coi tempi scritti, pagine che girano ----
    await page.fill('#bpm', '200'); await page.press('#bpm', 'Enter');
    const mk = await page.evaluate(() => DDSuonaApp.piano.log.length);
    await page.click('#btn-listen');
    await page.waitForFunction(() => DDSuonaApp.state.preview && DDSuonaApp.state.preview.timers.length, null, { timeout: 4000 });
    const pv = await page.evaluate((m) => DDSuonaApp.piano.log.slice(m).filter((e) => e.type === 'note').map((e) => [e.midi, e.when]), mk);
    assert.deepEqual(pv.map((x) => x[0]), melody, `${g.id}: anteprima del brano intero`);
    D.schedulePiece(piece, 200).forEach((e, i) => assert.ok(Math.abs(pv[i][1] - pv[0][1] - e.t) < 0.002, `${g.id}: tempo della nota ${i}`));
    if (g.phrases.length > 1) {
      await page.waitForFunction(() => DDSuonaApp.state.shown === 1, null, { timeout: 8000 });
      assert.equal(await page.textContent('#next-phrase'), 'In ascolto: frase 2');
    }
    await page.click('#btn-listen');
    await page.waitForTimeout(120);
    assert.equal(await page.evaluate(() => DDSuonaApp.piano.pendingSources()), 0, `${g.id}: stop, niente note in calendario`);
    assert.equal(await page.evaluate(() => DDSuonaApp.state.shown), 0, `${g.id}: il leggio torna alla frase da suonare`);
    // ---- ascolto e digitazione di una frase sola (l'ultima) ----
    const last = g.phrases.length - 1;
    await page.click(`#phrases li:nth-child(${last + 1}) button`);
    const mk2 = await page.evaluate(() => DDSuonaApp.piano.log.length);
    await page.click('#btn-listen');
    await page.waitForFunction(() => DDSuonaApp.state.preview && DDSuonaApp.state.preview.timers.length, null, { timeout: 4000 });
    assert.deepEqual(await page.evaluate((m) => DDSuonaApp.piano.log.slice(m).filter((e) => e.type === 'note').map((e) => e.midi), mk2), g.phrases[last].notes.map((n) => n.midi), `${g.id}: anteprima dell'ultima frase`);
    let before = await played();
    for (let k = 0; k < 40; k++) { s = await st(page); if (s.done) break; await page.keyboard.type(s.expected); }
    await page.waitForSelector('#results:not(.hidden)');
    assert.deepEqual(await page.evaluate((b) => DDSuonaApp.state.played.slice(b).map((x) => x.midi), before), g.phrases[last].notes.map((n) => n.midi), `${g.id}: note ricevute nell'ultima frase`);
    assert.equal(await page.textContent('#res-title'), `Frase ${last + 1} completata`);
    // ---- brano intero suonato con una stonatura ----
    await page.click('#scope-all');
    await page.click('.presets [data-bpm="80"]');
    before = await played();
    const wrongAt = g.phrases[0].text[2] === ' ' ? 3 : 2;
    let n = 0;
    for (let k = 0; k < 400; k++) {
      s = await st(page);
      if (s.done) break;
      if (n++ === wrongAt) await page.keyboard.type(s.expected === 'x' ? 'y' : 'x');
      await page.keyboard.type(s.expected);
    }
    await page.waitForSelector('#results:not(.hidden)');
    assert.deepEqual(await page.evaluate((b) => DDSuonaApp.state.played.slice(b).map((x) => x.midi), before), melody, `${g.id}: una nota per carattere giusto, tutto il brano`);
    assert.equal(await page.textContent('#res-title'), `«${g.title}» completato`);
    const res = await page.evaluate(() => ({ metrics: document.getElementById('res-metrics').textContent, next: document.getElementById('res-next').textContent,
      letters: [...document.querySelectorAll('#review-letter option')].map((o) => o.value), sel: document.getElementById('review-letter').value, last: DDSuonaApp.state.history.at(-1) }));
    assert.equal(res.last.song, g.id);
    assert.equal(res.last.errors, 1);
    assert.match(res.metrics, /Ritmo/);
    assert.ok(!/circa \d{4,} al minuto/.test(res.metrics), 'niente tempi assurdi: ' + res.metrics);
    if (!res.last.rhythm || res.last.rhythm.bpm > D.RHYTHM_MAX) {
      assert.ok(!/regolar/.test(res.metrics + res.next) && !/a tempo|Tempo scelto|Rifallo a \d/.test(res.next), `${g.id}: ritmo non misurabile, niente consigli sul tempo: ${res.next}`);
    }
    assert.ok(res.next.includes('Tempo scelto 80') || !D.rhythmMeasurable(res.last.rhythm), res.next);
    assert.deepEqual(res.letters, D.lettersOf(g), `${g.id}: ripasso per tutte le lettere del brano`);
    assert.equal(res.sel, res.last.worst.ch, 'proposta la lettera più sbagliata');
    // ---- ripasso mirato su un'altra lettera, scelta a mano: stessa melodia ----
    const pick = res.letters.find((c) => c !== res.sel) || res.sel;
    await page.selectOption('#review-letter', pick);
    assert.equal(await page.textContent('#btn-target'), `Giro mirato sulla «${pick}»`);
    await page.click('#btn-target');
    const tr = await page.evaluate(() => ({ texts: DDSuonaApp.state.run.texts, target: DDSuonaApp.state.run.target, song: DDSuonaApp.state.run.song.id }));
    assert.deepEqual(tr, { texts: D.targetedTexts(pick, g), target: pick, song: g.id });
    before = await played();
    for (let k = 0; k < 400; k++) { s = await st(page); if (s.done) break; await page.keyboard.type(s.expected); }
    await page.waitForSelector('#results:not(.hidden)');
    assert.deepEqual(await page.evaluate((b) => DDSuonaApp.state.played.slice(b).map((x) => x.midi), before), melody, `${g.id}: ripasso, stessa melodia`);
    assert.match(await page.textContent('#res-title'), new RegExp(`Giro mirato sulla «${pick}» completato`));
    console.log(`  ${g.id}: ok (${melody.length} note, ${g.phrases.length} frasi, ripasso «${pick}»)`);
  }
  await shot(page, 'suona-13-risultati-catalogo');

  // ---- cambio brano durante l'ascolto: tutto fermo, nessun suono dopo ----
  await page.evaluate(() => {
    const a = DDSuonaApp.ctx.createAnalyser(); a.fftSize = 2048; DDSuonaApp.piano.limiter.connect(a);
    const buf = new Float32Array(a.fftSize);
    window.__peakOver = (ms) => new Promise((ok) => { let max = 0; const t0 = performance.now(); const id = setInterval(() => { a.getFloatTimeDomainData(buf); for (const v of buf) max = Math.max(max, Math.abs(v)); if (performance.now() - t0 >= ms) { clearInterval(id); ok(max); } }, 15); });
  });
  await page.click('#btn-songs');
  await page.click('#song-list [data-song="impulso"]');
  await page.click('.presets [data-bpm="60"]');
  await page.click('#btn-listen');
  await page.waitForFunction(() => DDSuonaApp.state.preview, null, { timeout: 3000 });
  assert.ok(await page.evaluate(() => window.__peakOver(500)) > 0.02, 'l\'ascolto si sente');
  await page.click('#btn-songs');
  assert.equal(await page.evaluate(() => DDSuonaApp.state.preview), null, 'aprire i brani ferma l\'ascolto');
  await page.click('#song-list [data-song="per-elisa"]');
  await page.waitForTimeout(250);
  assert.equal(await page.evaluate(() => DDSuonaApp.piano.pendingSources()), 0);
  assert.ok(await page.evaluate(() => window.__peakOver(2500)) < 1e-3, 'nessun suono dopo il cambio di brano');
  assert.deepEqual(await page.evaluate(() => [DDSuonaApp.state.run.song.id, DDSuonaApp.state.run.errors, DDSuonaApp.state.run.pos]), ['per-elisa', 0, 0]);
  // anche con la guida del ritmo accesa: si ferma al cambio
  await page.click('#btn-rhythm');
  await page.keyboard.type((await st(page)).expected);
  assert.equal(await page.evaluate(() => DDSuonaApp.cue.dataset.beat), 'wait');
  await page.click('#btn-songs');
  await page.click('#song-list [data-song="brilla"]');
  assert.equal(await page.evaluate(() => DDSuonaApp.state.rhythm.cue), null, 'cambio brano: guida ferma');
  // il tempo di riferimento è distinto da quello scelto: scegliere un brano non cambia il tempo
  assert.equal(await page.inputValue('#bpm'), '60');
  await page.click('#preset-song');
  assert.equal(await page.evaluate(() => DDSuonaApp.state.bpm), 88);

  // ---- proposta a fine giro, seguendo la guida del ritmo a 120: frase pulita → brano intero → brano successivo ----
  const follow = async () => {
    for (let k = 0; k < 80; k++) {
      const s = await st(page);
      if (s.done) break;
      if (k > 0) await page.waitForFunction(() => DDSuonaApp.cue.dataset.beat === 'now' || !DDSuonaApp.state.rhythm.cue, null, { timeout: 3000 });
      await page.keyboard.type(s.expected);
    }
    await page.waitForSelector('#results:not(.hidden)');
  };
  await page.click('#btn-songs');
  await page.click('#song-list [data-song="passi"]');
  await page.fill('#bpm', '120'); await page.press('#bpm', 'Enter');
  if ((await page.getAttribute('#btn-rhythm', 'aria-pressed')) !== 'true') await page.click('#btn-rhythm');
  await page.click('#phrases li:nth-child(1) button');
  await follow();
  let last = await page.evaluate(() => DDSuonaApp.state.history.at(-1));
  assert.ok(last.rhythm && Math.abs(last.rhythm.bpm - 120) <= 12 && last.rhythm.steady >= 80, 'ritmo misurato vicino a 120 ' + JSON.stringify(last.rhythm));
  assert.match(await page.textContent('#res-next'), /Ora prova il brano intero/);
  assert.equal(await page.textContent('#btn-advice'), 'Suona il brano intero');
  await page.click('#btn-advice');
  assert.equal(await page.evaluate(() => DDSuonaApp.state.run.only), null);
  await follow();
  last = await page.evaluate(() => DDSuonaApp.state.history.at(-1));
  assert.ok(last.rhythm.steady >= 80, 'regolare ' + last.rhythm.steady);
  assert.match(await page.textContent('#res-metrics'), new RegExp(`circa ${last.rhythm.bpm} al minuto, regolare al ${last.rhythm.steady}%`));
  assert.match(await page.textContent('#btn-advice'), /^Prova «/);
  const nextId = await page.evaluate(() => DDSuonaApp.state.advice.song);
  await page.click('#btn-advice');
  assert.equal(await page.evaluate(() => DDSuonaApp.state.run.song.id), nextId, 'si passa al brano proposto');
  assert.ok(D.songById(nextId).level > D.songById('passi').level);
  await shot(page, 'suona-15-brano-proposto');
  await page.click('#btn-rhythm');

  // ---- render offline di ogni brano al suo tempo: stesso pianoforte, stessi campioni ----
  for (const g of songs) {
    const r = await page.evaluate(async (id) => {
      const g = DDSuona.songById(id); const piece = DDSuona.buildPiece(undefined, g);
      const events = DDSuona.schedulePiece(piece, g.bpm);
      const out = await DDSuona.renderEvents(events, { start: 0.1 });
      const d = out.data;
      const pcm = new Int16Array(d.length);
      for (let i = 0; i < d.length; i++) pcm[i] = Math.max(-32768, Math.min(32767, Math.round(d[i] * 32767)));
      let bin = ''; const u8 = new Uint8Array(pcm.buffer);
      for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
      return { notes: out.notes, peak: out.peak, status: out.status, sr: out.sampleRate, b64: btoa(bin), t: events.map((e) => e.t) };
    }, g.id);
    assert.equal(r.status, 'ready');
    assert.deepEqual(r.notes.map((x) => x.midi), D.buildPiece(undefined, g).phrases.flatMap((p) => p.notes.map((n) => n.midi)));
    r.notes.forEach((x, i) => assert.ok(Math.abs(x.time - 0.1 - r.t[i]) < 1e-4, `${g.id} render: nota ${i}`));
    assert.ok(r.peak > 0.05 && r.peak < 1, `${g.id}: picco ${r.peak}`);
    console.log(`  render ${g.id} a ${g.bpm}: picco ${r.peak.toFixed(3)}, ${r.notes.length} note`);
    if (audioDir) {
      fs.mkdirSync(audioDir, { recursive: true });
      writeWav(path.join(audioDir, `brano-${g.id}.wav`), r.b64, r.sr);
      fs.writeFileSync(path.join(audioDir, `brano-${g.id}.json`), JSON.stringify({ id: g.id, bpm: g.bpm, sampleRate: r.sr, notes: r.notes, peak: r.peak }, null, 1));
    }
  }
  assert.deepEqual(await page.evaluate(() => Object.keys(localStorage).filter((k) => k !== 'dieciDita.suona.v1')), [], 'solo la chiave dei progressi di Suona');
  assert.deepEqual(remote, []);
  assert.deepEqual(errors, []);
  await page.close();
  console.log('catalogo: ok');
}

// ====================== Progressi salvati nel browser ======================
{
  const KEY = 'dieciDita.suona.v1';
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  const errors = [], remote = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('request', (r) => { if (!r.url().startsWith(ORIGIN) && !r.url().startsWith('data:')) remote.push(r.url()); });
  const ready = () => page.waitForFunction(() => window.DDSuonaApp && DDSuonaApp.piano && DDSuonaApp.piano.status === 'ready', null, { timeout: 8000 });
  await page.goto(PAGE); await ready();
  const saved = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), KEY);
  assert.equal(await saved(), null, 'niente scritto finché non si sceglie o si suona');
  await page.click('#btn-songs');
  assert.match(await page.textContent('#store-note'), /restano solo in questo browser/);
  assert.equal(await page.textContent('[data-song="passi"] .s-progress'), 'Non ancora suonato per intero');
  await page.click('[data-song="passi"]');
  await page.fill('#bpm', '120'); await page.press('#bpm', 'Enter');
  // giro completo seguendo la guida del ritmo, con una stonatura
  await page.click('#btn-rhythm');
  let errOnce = false;
  for (let k = 0; k < 80; k++) {
    const s = await st(page);
    if (s.done) break;
    if (k > 0) await page.waitForFunction(() => DDSuonaApp.cue.dataset.beat === 'now' || !DDSuonaApp.state.rhythm.cue, null, { timeout: 3000 });
    if (k === 3 && !errOnce) { await page.keyboard.type('x'); errOnce = true; }
    await page.keyboard.type(s.expected);
  }
  await page.waitForSelector('#results:not(.hidden)');
  assert.equal(await page.textContent('#res-record'), 'Primo giro completo di «Passi di casa».');
  let d = await saved();
  assert.deepEqual(Object.keys(d).sort(), ['bpm', 'lastSong', 'songs', 'v'], 'solo dati aggregati');
  assert.deepEqual([d.bpm, d.lastSong, d.songs.passi.runs], [120, 'passi', 1]);
  const first = d.songs.passi;
  assert.ok(first.bestAccuracy < 100 && first.bestTempo >= 100 && first.bestTempo <= 140, JSON.stringify(first));
  assert.ok(!JSON.stringify(d).includes('fjf'), 'nessun testo digitato salvato');
  // secondo giro pulito: nuovo record di intonazione
  await page.click('#btn-again');
  for (let k = 0; k < 80; k++) {
    const s = await st(page);
    if (s.done) break;
    if (k > 0) await page.waitForFunction(() => DDSuonaApp.cue.dataset.beat === 'now' || !DDSuonaApp.state.rhythm.cue, null, { timeout: 3000 });
    await page.keyboard.type(s.expected);
  }
  await page.waitForSelector('#results:not(.hidden)');
  assert.match(await page.textContent('#res-record'), /^Nuovo record: intonazione 100% \(prima .*%\).*Giri completi di questo brano: 2\./);
  await shot(page, 'suona-16-record');
  // ricarica: tempo e ultimo brano ricordati, progressi nelle schede
  await page.reload(); await ready();
  assert.equal(await page.textContent('#piece-title'), 'Passi di casa');
  assert.equal(await page.inputValue('#bpm'), '120');
  assert.equal(await page.evaluate(() => DDSuonaApp.state.bpm), 120);
  await page.click('#btn-songs');
  const card = await page.textContent('[data-song="passi"] .s-progress');
  assert.match(card, /^migliore 100% · \d+ al minuto · 2 giri · ultima prova \d\d\/\d\d\/\d{4}$/);
  assert.equal(await page.textContent('[data-song="ode"] .s-progress'), 'Non ancora suonato per intero');
  await shot(page, 'suona-17-progressi-schede');
  // azzerare: chiede conferma; annullando non cambia nulla
  page.once('dialog', (dlg) => { assert.match(dlg.message(), /azzerare i progressi.*Non si può annullare/); dlg.dismiss(); });
  await page.click('#btn-reset');
  assert.equal((await saved()).songs.passi.runs, 2, 'annullato: progressi intatti');
  page.once('dialog', (dlg) => dlg.accept());
  await page.click('#btn-reset');
  assert.equal(await saved(), null, 'azzerati');
  assert.equal(await page.textContent('[data-song="passi"] .s-progress'), 'Non ancora suonato per intero');
  assert.equal(await status(page), 'Progressi azzerati.');
  await page.keyboard.press('Escape');
  // dopo l'azzeramento un giro nuovo salva di nuovo brano e tempo attivi: alla riapertura si riprende da lì
  await page.click('#btn-rhythm');
  for (let k = 0; k < 60; k++) { const s = await st(page); if (s.done) break; await page.keyboard.type(s.expected); }
  await page.waitForSelector('#results:not(.hidden)');
  d = await saved();
  assert.deepEqual([d.lastSong, d.bpm, d.songs.passi.runs], ['passi', 120, 1]);
  await page.reload(); await ready();
  assert.deepEqual([await page.textContent('#piece-title'), await page.inputValue('#bpm')], ['Passi di casa', '120']);

  // due schede aperte: B, aperta prima, non cancella il giro di A né fa tornare dati azzerati
  await page.evaluate((k) => localStorage.removeItem(k), KEY);
  const pageB = await ctx.newPage();
  await pageB.goto(PAGE);
  await pageB.waitForFunction(() => window.DDSuonaApp && DDSuonaApp.piano.status === 'ready', null, { timeout: 8000 });
  await page.reload(); await ready();
  for (let k = 0; k < 80; k++) { const s = await st(page); if (s.done) break; await page.keyboard.type(s.expected); }
  await page.waitForSelector('#results:not(.hidden)');
  await pageB.click('.presets [data-bpm="100"]');
  d = await saved();
  assert.deepEqual([d.songs.ode && d.songs.ode.runs, d.bpm], [1, 100], 'il giro di A resta dopo il cambio di tempo in B');
  await pageB.click('#btn-songs');
  assert.match(await pageB.textContent('[data-song="ode"] .s-progress'), /1 giro/, 'B vede il giro di A (evento storage)');
  await pageB.keyboard.press('Escape');
  await page.click('#btn-songs');
  page.once('dialog', (dlg) => dlg.accept());
  await page.click('#btn-reset');
  await page.keyboard.press('Escape');
  await pageB.click('.presets [data-bpm="80"]');
  d = await saved();
  assert.deepEqual([d.songs, d.bpm], [{}, 80], 'i dati azzerati in A non tornano dal cambio di tempo in B');
  await pageB.close();

  // versione di prova: nessuna scrittura, nemmeno dopo scelte e giri; una chiave già presente resta identica
  const before = JSON.stringify({ v: 1, bpm: 77, lastSong: 'brilla', songs: { brilla: { bestAccuracy: 90, bestTempo: null, runs: 2, last: '2026-12-01' } } });
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, before]);
  await page.goto(PAGE + '?prova=1'); await ready();
  assert.equal(await page.textContent('#piece-title'), 'Inno alla gioia', 'in prova non si riprende il brano salvato');
  await page.evaluate((k) => localStorage.setItem('altro', 'x'), KEY);
  await page.click('#btn-songs');
  assert.match(await page.textContent('#store-note'), /Versione di prova: i progressi non vengono salvati/);
  assert.equal(await page.isVisible('#btn-reset'), false);
  await page.click('[data-song="fra-martino"]');
  await page.click('.presets [data-bpm="100"]');
  await page.click('#phrases li:nth-child(1) button');
  for (let k = 0; k < 20; k++) { const s = await st(page); if (s.done) break; await page.keyboard.type(s.expected); }
  await page.click('#scope-all');
  for (let k = 0; k < 60; k++) { const s = await st(page); if (s.done) break; await page.keyboard.type(s.expected); }
  await page.waitForSelector('#results:not(.hidden)');
  assert.equal(await page.textContent('#res-record'), 'Primo giro completo di «Fra Martino».', 'in prova i record valgono solo per la sessione');
  assert.equal(await page.evaluate((k) => localStorage.getItem(k), KEY), before, '?prova=1: la chiave esistente resta identica');
  assert.deepEqual(await page.evaluate(() => Object.keys(localStorage).sort()), ['altro', KEY].sort(), 'nessuna chiave nuova');
  assert.deepEqual(remote, []);
  assert.deepEqual(errors, []);
  await ctx.close();

  // storage corrotto: la pagina parte pulita e lo riscrive al primo dato
  const c2 = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  await c2.addInitScript((k) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, '{rotto'); sessionStorage.setItem('seeded', '1'); } }, KEY);
  const p2 = await c2.newPage();
  const e2 = [];
  p2.on('pageerror', (e) => e2.push(e.message));
  await p2.goto(PAGE);
  await p2.waitForFunction(() => window.DDSuonaApp && DDSuonaApp.piano.status !== 'loading', null, { timeout: 8000 });
  assert.equal(await p2.textContent('#piece-title'), 'Inno alla gioia');
  assert.equal(await p2.inputValue('#bpm'), '60');
  await p2.click('.presets [data-bpm="80"]');
  assert.equal(await p2.evaluate((k) => JSON.parse(localStorage.getItem(k)).bpm, KEY), 80);
  assert.deepEqual(e2, []);
  await c2.close();

  // dati in parte incoerenti: la scheda non mostra «null%» né date impossibili; dopo un giro valido è giusta
  const c4 = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  await c4.addInitScript((k) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, JSON.stringify({ v: 1, songs: { passi: { runs: 1, bestAccuracy: 'x', last: '2026-99-99' }, brilla: { runs: 0, bestAccuracy: 100 } } })); sessionStorage.setItem('seeded', '1'); } }, KEY);
  const p4 = await c4.newPage();
  await p4.goto(PAGE);
  await p4.waitForFunction(() => window.DDSuonaApp && DDSuonaApp.piano.status !== 'loading', null, { timeout: 8000 });
  await p4.click('#btn-songs');
  assert.equal(await p4.textContent('[data-song="passi"] .s-progress'), '1 giro');
  assert.equal(await p4.textContent('[data-song="brilla"] .s-progress'), 'Non ancora suonato per intero');
  await p4.click('[data-song="passi"]');
  p4.on('pageerror', (e) => { throw e; });
  await p4.keyboard.type('fjx');
  for (let k = 0; k < 60; k++) { const s = await st(p4); if (s.done) break; await p4.keyboard.type(s.expected); }
  await p4.waitForSelector('#results:not(.hidden)');
  await p4.click('#btn-songs');
  assert.match(await p4.textContent('[data-song="passi"] .s-progress'), /^migliore 97,1% · 2 giri · ultima prova \d\d\/\d\d\/\d{4}$/);
  await c4.close();

  // scrittura che fallisce (spazio pieno) con lettura funzionante: lo si dice, non si promette il salvataggio
  const c5 = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  await c5.addInitScript((k) => {
    const set = Storage.prototype.setItem, rem = Storage.prototype.removeItem;
    Storage.prototype.setItem = function (key, v) { if (key === k && window.__full) throw new DOMException('pieno', 'QuotaExceededError'); return set.call(this, key, v); };
    Storage.prototype.removeItem = function (key) { if (key === k && window.__noRemove) throw new DOMException('no', 'SecurityError'); return rem.call(this, key); };
  }, KEY);
  const p5 = await c5.newPage();
  const e5 = [];
  p5.on('pageerror', (e) => e5.push(e.message));
  await p5.goto(PAGE);
  await p5.waitForFunction(() => window.DDSuonaApp && DDSuonaApp.piano.status !== 'loading', null, { timeout: 8000 });
  await p5.click('.presets [data-bpm="80"]');
  await p5.evaluate(() => { window.__full = true; });
  const playP5 = async () => { for (let k = 0; k < 60; k++) { const s = await st(p5); if (s.done) break; await p5.keyboard.type(s.expected); } await p5.waitForSelector('#results:not(.hidden)'); };
  await p5.click('#btn-songs');
  await p5.click('[data-song="passi"]');
  await playP5();
  assert.match(await p5.textContent('#res-record'), /Primo giro completo di «Passi di casa»\. Non è stato possibile salvarlo in questo browser/);
  assert.equal(await p5.textContent('#res-fine'), 'I risultati restano finché non chiudi la pagina.', 'nessuna promessa di salvataggio');
  // cambio di tempo e secondo giro: il primo giro non sparisce, la pagina lo tiene finché resta aperta
  await p5.click('#btn-again');
  await p5.click('.presets [data-bpm="100"]');
  await playP5();
  assert.match(await p5.textContent('#res-record'), /Giri completi di questo brano: 2\. Non è stato possibile salvarlo/);
  await p5.click('#btn-songs');
  assert.match(await p5.textContent('#store-note'), /Non riesco a salvare/);
  assert.match(await p5.textContent('[data-song="passi"] .s-progress'), /2 giri/, 'giri non salvati ancora visibili');
  assert.equal(await p5.evaluate((k) => localStorage.getItem(k), KEY), JSON.stringify({ v: 1, bpm: 80, lastSong: null, songs: {} }), 'nello storage solo ciò che è riuscito');
  await p5.keyboard.press('Escape');
  // lo spazio torna: il giro successivo salva anche i due rimasti in memoria
  await p5.evaluate(() => { window.__full = false; window.__noRemove = true; });
  await p5.click('#btn-again');
  await playP5();
  assert.equal(await p5.textContent('#res-fine'), 'Migliori risultati e giri completi restano in questo browser.');
  assert.deepEqual(await p5.evaluate((k) => { const d = JSON.parse(localStorage.getItem(k)); return [d.songs.passi.runs, d.bpm, d.lastSong]; }, KEY), [3, 100, 'passi']);
  // azzeramento che fallisce: non si annuncia, i dati restano e le schede li mostrano
  await p5.click('#btn-songs');
  p5.once('dialog', (dlg) => dlg.accept());
  await p5.click('#btn-reset');
  assert.match(await status(p5), /Azzeramento non riuscito/);
  assert.match(await p5.textContent('[data-song="passi"] .s-progress'), /3 giri/, 'i dati ancora salvati restano visibili');
  assert.ok(await p5.evaluate((k) => localStorage.getItem(k) !== null, KEY));
  assert.deepEqual(e5, []);
  await c5.close();

  // storage vietato (getItem/setItem lanciano): si suona lo stesso, progressi solo per la sessione
  const c3 = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  await c3.addInitScript(() => {
    const boom = () => { throw new DOMException('vietato', 'SecurityError'); };
    Object.defineProperty(window, 'localStorage', { get: boom, configurable: true });
  });
  const p3 = await c3.newPage();
  const e3 = [];
  p3.on('pageerror', (e) => e3.push(e.message));
  await p3.goto(PAGE);
  await p3.waitForFunction(() => window.DDSuonaApp && DDSuonaApp.piano.status !== 'loading', null, { timeout: 8000 });
  await p3.click('#btn-songs');
  assert.match(await p3.textContent('#store-note'), /non permette di salvare/);
  await p3.click('[data-song="passi"]');
  for (let k = 0; k < 60; k++) { const s = await st(p3); if (s.done) break; await p3.keyboard.type(s.expected); }
  await p3.waitForSelector('#results:not(.hidden)');
  assert.equal(await p3.textContent('#res-record'), 'Primo giro completo di «Passi di casa».');
  assert.deepEqual(e3, []);
  await c3.close();
  console.log('progressi salvati: ok');
}

// ====================== Audio fantasma: il SEGNALE dopo stop, pausa, cambio BPM, digitazione, riavvio ======================
{
  const { page, errors } = await open({ width: 1366, height: 768 });
  // analizzatore sull'uscita vera del pianoforte: misura il segnale, non le liste interne
  await page.evaluate(() => {
    const a = DDSuonaApp.ctx.createAnalyser(); a.fftSize = 2048; DDSuonaApp.piano.limiter.connect(a);
    const buf = new Float32Array(a.fftSize);
    window.__peakOver = (ms) => new Promise((ok) => {
      let max = 0; const t0 = performance.now();
      const id = setInterval(() => {
        a.getFloatTimeDomainData(buf);
        for (const v of buf) max = Math.max(max, Math.abs(v));
        if (performance.now() - t0 >= ms) { clearInterval(id); ok(max); }
      }, 15);
    });
  });
  await page.keyboard.type('f');              // gesto: audio attivo
  await page.waitForTimeout(1600);
  const startPreview = async () => {
    await page.click('#btn-listen');
    await page.waitForFunction(() => DDSuonaApp.state.preview, null, { timeout: 3000 });
  };
  const cases = [
    ['Ferma l\'ascolto', async () => page.click('#btn-listen')],
    ['pausa', async () => page.keyboard.press('Escape')],
    ['cambio BPM', async () => { await page.click('.tempo [data-bpm="80"]'); await page.waitForTimeout(400); await page.click('#btn-listen'); }],
    ['Ricomincia', async () => page.click('#btn-restart')],
  ];
  for (const [name, stop] of cases) {
    await startPreview();
    const during = await page.evaluate(() => window.__peakOver(450));
    assert.ok(during > 0.02, `${name}: l'anteprima si sente (${during.toFixed(3)})`);
    await stop();
    await page.waitForTimeout(250);
    const pending = await page.evaluate(() => DDSuonaApp.piano.pendingSources());
    const after = await page.evaluate(() => window.__peakOver(3200));
    assert.ok(after < 1e-3, `${name}: nessun suono dopo lo stop (picco ${after.toExponential(2)})`);
    assert.equal(pending, 0, `${name}: nessuna nota rimasta in calendario`);
    if (name === 'pausa') { await page.click('#btn-resume'); await page.waitForTimeout(200); }
  }
  // digitazione durante l'anteprima: resta solo la nota digitata, che si spegne con la sua durata
  await startPreview();
  await page.waitForTimeout(500);
  await page.keyboard.type((await st(page)).expected);
  await page.waitForTimeout(2300);
  const tail = await page.evaluate(() => window.__peakOver(2500));
  assert.ok(tail < 1e-3, `digitazione: niente note dell'anteprima dopo (picco ${tail.toExponential(2)})`);
  // render offline con stop a 0,6 s: segnale nullo dopo lo smorzamento
  const off = await page.evaluate(async () => {
    const ev = DDSuona.schedule(DDSuona.buildPiece().phrases[0], 60);
    const out = await DDSuona.renderEvents(ev, { start: 0.1, stopAt: 0.6 });
    const d = out.data, sr = out.sampleRate;
    let before = 0, after = 0;
    for (let i = Math.floor(0.12 * sr); i < Math.floor(0.6 * sr); i++) before = Math.max(before, Math.abs(d[i]));
    for (let i = Math.floor(0.8 * sr); i < d.length; i++) after = Math.max(after, Math.abs(d[i]));
    return { before, after, seconds: d.length / sr };
  });
  assert.ok(off.before > 0.02 && off.after < 1e-4, `render con stop a 0,6 s: prima ${off.before.toFixed(3)}, dopo ${off.after.toExponential(2)} su ${off.seconds.toFixed(1)} s`);
  assert.deepEqual(errors, []);
  await page.close();
  console.log('audio fantasma: ok');
}

// ====================== Tastiera fisica su schermo touch, stonature solo sullo Spazio ======================
{
  const { page, errors } = await open({ width: 820, height: 1180 }, { hasTouch: true, isMobile: true });
  assert.notEqual(await page.evaluate(() => document.activeElement.id), 'catcher', 'su touch il campo non prende il fuoco da solo');
  await page.keyboard.type('f');
  assert.deepEqual([(await st(page)).pos, (await st(page)).errors], [1, 0], 'la tastiera fisica funziona anche senza fuoco sul campo');
  await page.evaluate(() => document.activeElement.blur());
  await page.click('#melody');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'catcher', 'il clic sul foglio mette a fuoco');
  await page.keyboard.type('j');
  assert.equal((await st(page)).pos, 2, 'un tasto, una nota (niente doppioni)');
  // giro intero con stonature solo sullo Spazio
  for (let g = 0; g < 200; g++) {
    const s = await st(page);
    if (s.done) break;
    if (s.expected === ' ' && s.errors < 2) await page.keyboard.type('x');
    await page.keyboard.type(s.expected);
  }
  await page.waitForSelector('#results:not(.hidden)');
  assert.match(await page.textContent('#res-next'), /stonature sono solo sullo Spazio/);
  assert.ok(await page.isVisible('#btn-target'), 'il ripasso mirato resta disponibile per tutte le lettere');
  assert.equal(await page.evaluate(() => DDSuonaApp.state.run.playedNotes), 62);
  assert.deepEqual(errors, []);
  await page.close();
  console.log('tastiera fisica su touch, stonature sullo Spazio: ok');
}

// ====================== Ricomincia, cambio finestra, movimento ridotto ======================
{
  const { page, errors } = await open({ width: 1024, height: 768 }, { reducedMotion: 'reduce' });
  await page.keyboard.type('fj');
  // movimento ridotto: la punta salta subito sul tasto (nessuno scorrimento) e l'anello resta fermo
  await page.keyboard.type(' ');
  const ring = await page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => {
    const r = document.querySelector('.kbdot[data-finger="th"] .kbdot-ring.hit');
    ok({ on: !!r, opacity: r && getComputedStyle(r).opacity, anim: r ? r.getAnimations().length : -1 });
  }))));
  assert.deepEqual(ring, { on: true, opacity: '0.9', anim: 0 });
  await page.keyboard.type('la s');
  await page.keyboard.type('e');
  const jump = await page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => {
    const d = DDSuonaApp.state.fx.at(-1); const t = DDSuonaApp.hands.dotPos(); ok(Math.hypot(t.x - d.to.x, t.y - d.to.y));
  })));
  assert.ok(jump < 0.5, 'punta sul tasto al primo fotogramma ' + jump);
  // guida del ritmo senza animazione: il segno passa da vuoto a pieno al momento giusto, senza riempirsi
  await page.click('#btn-rhythm');
  await page.keyboard.type('r');
  const red = await page.evaluate(() => ({ anim: DDSuonaApp.state.rhythm.anim, beat: DDSuonaApp.cue.dataset.beat, fills: DDSuonaApp.cue.getAnimations({ subtree: true }).length }));
  assert.deepEqual(red, { anim: null, beat: 'wait', fills: 0 });
  await page.waitForFunction(() => DDSuonaApp.cue.dataset.beat === 'now', null, { timeout: 2000 });
  assert.equal(await page.evaluate(() => DDSuonaApp.cue.getAnimations({ subtree: true }).length), 0);
  await shot(page, 'suona-11-ritmo-ridotto');
  await page.click('#btn-restart');
  assert.deepEqual(await st(page), { phrase: 0, pos: 0, expected: 'f', errors: 0, done: false, paused: false });
  assert.match(await status(page), /ricomincia/);
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
  assert.ok((await st(page)).paused);
  assert.match(await status(page), /Pausa automatica/);
  assert.deepEqual(errors, []);
  await page.close();
  console.log('ricomincia, pausa automatica, movimento ridotto: ok');
}

// ====================== Campioni mancanti ======================
{
  blockSamples = 'all';
  const { page, errors } = await open({ width: 1024, height: 768 }, {}, { allow404: true });
  assert.equal(await page.evaluate(() => DDSuonaApp.piano.status), 'missing');
  assert.match(await page.textContent('#piano-state'), /Pianoforte non trovato.*in silenzio/);
  await page.keyboard.type('fj');
  assert.equal((await st(page)).pos, 2, 'si suona lo stesso, in silenzio');
  await page.click('#btn-listen');
  assert.match(await status(page), /senza suono/);
  assert.deepEqual(errors, []);
  await page.close();
  // manca solo il Do4: muto ovunque (anteprima e digitazione), mai a buchi
  blockSamples = ['C4'];
  const part = await open({ width: 1024, height: 768 }, {}, { allow404: true });
  assert.match(await part.page.textContent('#piano-state'), /Pianoforte incompleto \(manca C4/);
  await part.page.keyboard.type('fj l');
  assert.deepEqual(await part.page.evaluate(() => DDSuonaApp.piano.log.filter((e) => e.type === 'note').map((e) => e.silent)), [true, true, true, true]);
  assert.equal(await part.page.evaluate(() => DDSuonaApp.piano.voices.length), 0, 'nessuna sorgente creata');
  await part.page.click('#btn-listen');
  assert.match(await status(part.page), /senza suono/);
  assert.deepEqual(part.errors, []);
  await part.page.close();
  blockSamples = null;
  console.log('campioni mancanti: ok');
}

// ====================== Mobile ======================
{
  const { page, errors, remote } = await open({ width: 390, height: 844 }, { hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'niente scorrimento orizzontale');
  await page.tap('.key[data-ch="j"]');
  assert.equal((await st(page)).pos, 0);
  for (const c of 'fj ') await page.tap(`.key[data-ch="${c}"]`);
  assert.equal((await st(page)).pos, 3, 'si suona toccando i tasti');
  const right = await page.$eval('#melody', (e) => Math.max(...[...e.children].map((c) => c.getBoundingClientRect().right)));
  assert.ok(right <= 390, 'la frase sta nello schermo');
  // scelta del brano da telefono: elenco in una colonna, si tocca e si suona
  await page.tap('#btn-songs');
  assert.ok(await page.evaluate(() => { const l = document.querySelectorAll('#song-list li'); return l.length > 1 && l[0].getBoundingClientRect().left === l[1].getBoundingClientRect().left; }), 'una colonna');
  assert.ok(await page.evaluate(() => document.getElementById('songs').getBoundingClientRect().top >= document.getElementById('piece-title').getBoundingClientRect().bottom), 'il pannello non copre il titolo');
  await shot(page, 'suona-14-mobile-brani');
  await page.tap('#song-list [data-song="fra-martino"]');
  assert.equal(await page.textContent('#piece-title'), 'Fra Martino');
  for (const c of 'le') await page.tap(`.key[data-ch="${c}"]`);
  assert.equal((await st(page)).pos, 2, 'si suona toccando i tasti');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'niente scorrimento orizzontale con il nuovo brano');
  await page.tap('#btn-songs');
  await page.tap('#song-list [data-song="ode"]');
  const view = await page.evaluate(() => {
    const b = (s) => document.querySelector(s).getBoundingClientRect();
    return { melody: b('#melody').top, picto: [b('#picto').top, b('#picto').bottom], kb: b('#keyboard').bottom, vh: innerHeight, cue: !!document.querySelector('#melody .cue') };
  });
  assert.ok(view.melody >= 0 && view.picto[1] <= view.kb && view.kb <= view.vh, 'mobile: testo, mani e tasti insieme in vista ' + JSON.stringify(view));
  assert.ok(view.cue, 'segno sotto la lettera anche su mobile');
  // la tastiera non si sposta al primo tasto, anche con il messaggio lungo della guida del ritmo
  await page.tap('#btn-restart');
  await page.tap('#btn-rhythm');
  const jBefore = await page.$eval('.key[data-ch="j"]', (e) => e.getBoundingClientRect().top);
  await page.tap('.key[data-ch="f"]');
  const jAfter = await page.$eval('.key[data-ch="j"]', (e) => e.getBoundingClientRect().top);
  assert.equal(jAfter, jBefore, 'tasto J fermo dopo la F');
  await page.tap('.key[data-ch="j"]');
  assert.equal((await st(page)).pos, 2, 'il secondo tocco va sul tasto giusto');
  assert.notEqual(await page.evaluate(() => document.activeElement && document.activeElement.id), 'btn-rhythm', 'il pulsante non trattiene il fuoco su touch');
  const key = await page.$eval('.key[data-ch="f"]', (e) => e.getBoundingClientRect().height);
  assert.ok(key >= 36, `tasto alto ${key}`);
  await shot(page, 'suona-07-mobile');
  assert.deepEqual(remote, []);
  assert.deepEqual(errors, []);
  await page.close();
  console.log('mobile: ok');
}

await browser.close();
server.close();
console.log('e2e suona: tutto ok');
