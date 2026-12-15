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
let fixture = false;       // true: al catalogo si aggiungono i brani di prova (lungo, solo italiana, impossibile)
const served = [];
// Brani di prova, solo nei test: uno lungo (400 note) con maiuscole, cifre, segni e accenti; uno solo per la tastiera
// italiana; uno con un carattere che nessuna tastiera scrive (si scarta il brano? no: resta spento con il perché).
const FIX_TEXTS = ['Il sole è alto, 3 gatti.', "L'acqua: 12 rane e più!", 'Perché? Già; ciò va bene', 'Ora 7 note - poi ancora'];
const FIXTURE_JS = `
(function () {
  const mk = (text, k) => ({ text, notes: Array.from(text).map((c, i) => ({ midi: [60, 62, 64, 65, 67, 69, 71, 72][(i + k) % 8], beats: k % 2 ? 0.5 : 1 })) });
  const T = ${JSON.stringify(FIX_TEXTS)};
  const long = { id: 'prova-lunga', title: 'Prova lunga', composer: 'Test', style: 'pop', bpm: 120, level: 4, focus: 'maiuscole, cifre e segni',
    beatsPerBar: 4, pickup: 0, variant: 'completa', phrases: Array.from({ length: 17 }, (_, k) => mk(T[k % 4], k)) };
  const itOnly = { id: 'prova-it', title: 'Prova italiana', composer: 'Test', style: 'pop', bpm: 90, level: 1, focus: 'solo tastiera italiana',
    beatsPerBar: 4, pickup: 0, layout: 'it', phrases: [mk('però già', 0)] };
  const odd = { id: 'prova-at', title: 'Prova chiocciola', composer: 'Test', style: 'pop', bpm: 90, level: 1, focus: 'carattere impossibile',
    beatsPerBar: 4, pickup: 0, phrases: [mk('mail@casa', 0)] };
  window.DDSuona.SONGS = [...window.DDSuona.SONGS, long, itOnly, odd];
})();`;
// Pianista e testo: un brano con note lunghe su minuscola, maiuscola, accento e Spazio; testo di Fra Martino
// (pubblico dominio, stesso allineamento del catalogo) solo se il catalogo non lo ha ancora.
let fixtureModes = false;
const MODES_JS = `
(function () {
  const S = window.DDSuona.SONGS;
  S.push({ id: 'prova-lunghe', title: 'Prova note lunghe', composer: 'Test', style: 'pop', bpm: 100, level: 1, focus: 'note lunghe',
    beatsPerBar: 4, pickup: 0, phrases: [{ text: 'fA k è j', notes: [[60, 1], [62, 2], [64, 1], [65, 2], [67, 1], [65, 2], [64, 1], [62, 2]].map(([midi, beats]) => ({ midi, beats })) }] });
  const fm = S.find((g) => g.id === 'fra-martino');
  const sung = (s) => ({ syllables: s.split(/[ |]/), text: s.split('|').join('') });
  if (fm && !fm.lyrics) fm.lyrics = { lang: 'it', source: 'Testo tradizionale anonimo (prova)', note: '', phrases: [
    sung("Fra' Mar|ti|no cam|pa|na|ro"), sung('dor|mi tu? dor|mi tu? Suo|na le cam|pa|ne,'), sung('suo|na le cam|pa|ne: Din! don! dan! din! don! dan!')] };
})();`;
const server = http.createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if ((fixture || fixtureModes) && p === '/js/suona/songs.js') {
    res.writeHead(200, { 'content-type': 'text/javascript' });
    res.end(fs.readFileSync(path.join(ROOT, p), 'utf8') + (fixture ? FIXTURE_JS : '') + (fixtureModes ? MODES_JS : ''));
    served.push([p, 200]);
    return;
  }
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

async function open(viewport, opts = {}, { allow404 = false, intro = 'skip', url = PAGE } = {}) {
  const page = await browser.newPage({ viewport, ...opts });
  const errors = [], remote = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !(allow404 && /404/.test(m.text()))) errors.push('console: ' + m.text()); });
  page.on('request', (r) => { if (!r.url().startsWith(ORIGIN) && !r.url().startsWith('data:')) remote.push(r.url()); });
  await page.goto(url);
  await page.waitForFunction(() => DDSuonaApp.piano && DDSuonaApp.piano.status !== 'loading' && DDSuonaApp.piano.status !== 'idle', null, { timeout: 8000 });
  if (intro === 'skip' && await page.isVisible('#intro')) await page.click('#intro-skip');
  return { page, errors, remote };
}
/** Tempo in battiti al minuto, dal campo numerico (la percentuale si aggiorna da sola). */
async function setBpm(page, v) { await page.fill('#bpm', String(v)); await page.press('#bpm', 'Enter'); }
/** Trasformazione della striscia dello spartito (px). */
/** Il resto del giro da scrivere, così com'è (maiuscole, accenti e segni compresi). */
const rest = (page) => page.evaluate(() => {
  const r = DDSuonaApp.state.run; if (r.done) return '';
  let t = '';
  for (let k = r.phraseIndex; k <= r.last; k++) { const n = r.piece.phrases[k].notes; for (let i = k === r.phraseIndex ? r.pos : 0; i < n.length; i++) t += n[i].ch; }
  return t;
});
async function playRest(page) { await page.keyboard.type(await rest(page)); await page.waitForSelector('#results:not(.hidden)'); }
/** Frase k da sola: pulsante (fino a 8 frasi) o menu compatto (oltre). */
async function pickPhrase(page, k) {
  if (await page.isVisible('#phrase-pick')) await page.selectOption('#ph-select', String(k));
  else await page.click(`#phrases li:nth-child(${k + 1}) button`);
}
const phraseCount = (page) => page.evaluate(() => (document.getElementById('phrase-pick').classList.contains('hidden')
  ? document.querySelectorAll('#phrases li').length : document.querySelectorAll('#ph-select option:not([value=""])').length));
const stripX = (page) => page.evaluate(() => { const m = /translate3d\(([-\d.]+)px/.exec(document.getElementById('melody').style.transform); return m ? +m[1] : null; });
const st = (page) => page.evaluate(() => { const r = DDSuonaApp.state.run; return { phrase: r.phraseIndex, pos: r.pos, expected: r.expected, errors: r.errors, done: r.done, paused: r.paused }; });
const notesLogged = (page) => page.evaluate(() => DDSuonaApp.piano.log.filter((e) => e.type === 'note').length);
const shot = (page, n) => (shots ? page.screenshot({ path: `${shots}/${n}.png`, fullPage: true }) : null);
const status = (page) => page.textContent('#status');
/** Centri orizzontali: linea di battuta, foglio, mani e lettera da suonare (devono stare in colonna). */
const align = (page) => page.evaluate(() => {
  const cx = (el) => { const r = el.getBoundingClientRect(); return Math.round((r.left + r.width / 2) * 10) / 10; };
  const cur = document.querySelector('#melody .col.current .ch');
  return { hit: cx(document.querySelector('.hitline')), score: cx(document.getElementById('score')), picto: cx(document.getElementById('picto')), cur: cur ? cx(cur) : null };
});
async function assertAligned(page, what, { letter = true, tol = 3 } = {}) {
  const a = await align(page);
  const ok = Math.abs(a.hit - a.score) <= tol && Math.abs(a.hit - a.picto) <= tol && (!letter || (a.cur !== null && Math.abs(a.cur - a.hit) <= tol));
  assert.ok(ok, `${what}: linea di battuta al centro, mani e lettera in colonna ${JSON.stringify(a)}`);
}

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
  assert.equal((await page.$$('#melody .col')).length, 62, 'brano intero: una sola striscia con tutte le note');
  assert.equal(await page.$eval('#melody .col.current .ch', (e) => e.textContent), 'f');
  // tempo: di partenza quello del brano (100%), cioè 160 per l'Inno alla gioia
  assert.deepEqual(await page.evaluate(() => [DDSuonaApp.state.bpm, DDSuonaApp.state.pct, document.querySelector('.presets [aria-checked="true"]').dataset.pct, document.getElementById('tempo-pct').textContent]), [160, 100, '100', '100% del brano']);
  // ogni lettera ha il colore (scuro, leggibile) del dito che la suona, anche quelle che devono ancora venire
  const inks = await page.evaluate(() => [...document.querySelectorAll('#melody .col')].slice(0, 6).map((c) => [c.querySelector('.ch').textContent, c.dataset.finger, getComputedStyle(c.querySelector('.ch')).color]));
  assert.deepEqual(inks.map((x) => x[1]), ['li', 'ri', 'th', 'rr', 'lp', 'th']);
  assert.equal(inks[1][2], 'rgb(152, 63, 18)', 'J: indice destro in arancio scuro');
  assert.equal(inks[3][2], 'rgb(29, 92, 130)', 'L: anulare in blu scuro');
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
  await assertAligned(page, '1366 a riposo');
  // distanze proporzionali alle durate scritte: nella frase 3 le crome stanno fitte, le semiminime larghe
  const sp = await page.evaluate(() => {
    const cols = [...document.querySelectorAll('#melody .col[data-phrase="2"]')];
    const L = cols.map((c) => parseFloat(c.style.left)), W = cols.map((c) => c.querySelector('.dur').getBoundingClientRect().width);
    return { gaps: L.slice(1).map((x, k) => x - L[k]), W };
  });
  const beats3 = [1, 1, 1, 1, 1, 0.5, 0.5, 1, 1, 1, 0.5, 0.5, 1, 1, 1, 1, 2];
  const unit = sp.gaps[0];
  sp.gaps.forEach((g, k) => assert.ok(Math.abs(g - beats3[k] * unit) < 1, `frase 3, nota ${k + 1}: distanza ${g} per ${beats3[k]} battiti (unità ${unit})`));
  assert.ok(sp.gaps[5] >= 30, `anche le crome restano leggibili (${sp.gaps[5]}px)`);
  assert.ok(Math.abs(sp.W[16] - sp.W[0] - unit) < 1.5 && sp.W[5] < sp.W[0], 'barrette lunghe quanto la nota: minima più lunga, croma più corta ' + JSON.stringify(sp.W));

  // ---- una nota immediata per carattere giusto, Spazio compreso; niente su errore e maiuscola ----
  let n0 = await notesLogged(page);
  await page.keyboard.type('k');
  assert.equal(await notesLogged(page), n0, 'errore: nessuna nota');
  assert.equal((await st(page)).pos, 0, 'errore: nessun avanzamento');
  assert.match(await status(page), /Qui va «f», con l'indice sinistro/);
  await page.keyboard.type('F');
  assert.match(await status(page), /Bloc Maiusc: qui va «f» minuscola/);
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
  await setBpm(page, 60);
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
  await setBpm(page, 100);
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
  const layout = async () => ({ melody: await R('#score'), guide: await R('.guide'), picto: await R('#picto'), controls: await R('.controls'), kb: await R('#keyboard') });
  const base = await layout();
  const sameLayout = async (when) => assert.deepEqual(await layout(), base, `nessun salto del layout: ${when}`);
  await page.keyboard.type('fj l');
  await sameLayout('mentre si scrive');

  // ---- dopo un clic su un comando si torna a scrivere: Spazio e lettere suonano, non ripremono il pulsante ----
  await page.click('#bpm-up');
  assert.deepEqual(await page.evaluate(() => [DDSuonaApp.state.bpm, document.getElementById('tempo-pct').textContent]), [165, '103% del brano']);
  let p0 = (await st(page)).pos;
  await page.keyboard.type('a');
  await page.keyboard.type(' ');
  assert.equal((await st(page)).pos, p0 + 2, 'dopo + la lettera e lo Spazio suonano');
  assert.equal(await page.evaluate(() => DDSuonaApp.state.bpm), 165, 'lo Spazio non ripreme +');
  for (const sel of ['.presets [data-pct="50"]', '#btn-scroll', '#btn-scroll', '#bpm-down']) {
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
  await setBpm(page, 60);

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
  await setBpm(page, 160);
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
  await setBpm(page, 60);
  const fxs = await page.evaluate(() => DDSuonaApp.state.fx.length);
  await page.click('#btn-listen');
  await page.waitForFunction((k) => DDSuonaApp.state.fx.slice(k).some((e) => e.kind === 'demo'), fxs, { timeout: 4000 });
  await page.waitForTimeout(550);
  await page.click('#btn-listen');
  assert.deepEqual(await page.evaluate(() => ({ on: document.querySelectorAll('.kbdot.on').length, segs: DDSuonaApp.hands._segs.length, demo: document.querySelectorAll('.digit.demo, .key.is-demo').length })), { on: 0, segs: 0, demo: 0 }, 'stop: indicatore e dita fermi subito');

  // ---- scorrimento al passaggio di frase: puntata, croma, minima, poi la frase 2 (una sola striscia) ----
  await page.click('#scope-all');
  assert.equal(await page.getAttribute('#btn-scroll', 'aria-pressed'), 'true', 'scorrimento acceso di partenza');
  for (let g = 0; g < 15; g++) await page.keyboard.type((await st(page)).expected);
  await page.keyboard.type((await st(page)).expected);
  assert.equal((await st(page)).phrase, 1);
  assert.deepEqual(await page.evaluate(() => DDSuonaApp.state.follow.log.slice(-4).map((c) => [c.beats, c.phrase, c.ms])), [[1.5, 0, 1500], [0.5, 0, 500], [2, 0, 2000], [1, 1, 1000]], 'tra le frasi la minima finale dà l\'attesa giusta');
  await page.click('#btn-restart');

  // ---- frase 4 subito, senza fare le altre ----
  await page.click('#phrases li:nth-child(4) button');
  let s = await st(page);
  assert.deepEqual([s.phrase, s.pos, s.errors, s.expected], [3, 0, 0, 'f'], 'frase 4 da sola, statistiche azzerate');
  assert.equal(await page.getAttribute('#phrases li:nth-child(4) button', 'aria-pressed'), 'true');
  assert.equal(await page.getAttribute('#scope-all', 'aria-pressed'), 'false');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'catcher', 'si scrive subito');
  assert.equal(await page.textContent('#next-phrase'), 'Frase 4 da sola');
  await assertAligned(page, 'frase 4 da sola');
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
  // in ascolto la linea resta al centro sopra le mani e la nota che suona le passa sotto
  await assertAligned(page, 'in ascolto', { letter: false });
  const sing = await page.evaluate(() => {
    const col = DDSuonaApp.cue.parentNode, hit = document.querySelector('.hitline').getBoundingClientRect();
    const r = col.querySelector('.ch').getBoundingClientRect(), next = col.nextElementSibling;
    const gap = next ? parseFloat(next.style.left) - parseFloat(col.style.left) : 200;
    return { d: r.left + r.width / 2 - (hit.left + hit.width / 2), gap };
  });
  assert.ok(sing.d <= 3 && sing.d >= -sing.gap - 3, 'in ascolto la nota che suona è sulla linea (o appena passata) ' + JSON.stringify(sing));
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
  assert.equal(await page.evaluate(() => document.querySelectorAll('#melody .col').length), 62);

  // ---- tempo: percentuali del brano (100% = Beethoven per l'Inno), valori intermedi ----
  await page.click('.presets [data-pct="75"]');
  assert.deepEqual([await page.inputValue('#bpm'), await page.textContent('#tempo-pct')], ['120', '75% del brano']);
  await page.click('.presets [data-pct="100"]');
  assert.equal(await page.inputValue('#bpm'), '160');
  assert.match(await status(page), /160 battiti al minuto, 100% del brano \(quello scritto da Beethoven\)/);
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
  await setBpm(page, 160);
  await page.waitForTimeout(100);
  assert.equal(await page.evaluate(() => DDSuonaApp.state.preview && DDSuonaApp.state.preview.bpm), 160);
  await page.click('#btn-listen');
  await page.waitForTimeout(150);
  assert.equal(await page.evaluate(() => DDSuonaApp.piano.pendingSources()), 0, 'stop: niente note in calendario');

  // ---- guida del ritmo a 160, frase 3 con le crome ----
  await page.click('#phrases li:nth-child(3) button');
  assert.equal(await page.getAttribute('#btn-scroll', 'aria-pressed'), 'true');
  assert.equal(await page.evaluate(() => DDSuonaApp.cue.dataset.beat), undefined, 'prima del primo tasto la guida aspetta');
  assert.equal(await page.evaluate(() => DDSuonaApp.ring.dataset.state), 'ready', 'cerchio fermo prima del primo tasto');
  const x0 = await stripX(page);
  await page.waitForTimeout(400);
  assert.equal(await stripX(page), x0, 'prima del primo tasto la striscia è ferma');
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
  const rl = await page.evaluate(() => ({ log: DDSuonaApp.state.follow.log.slice(-7), played: DDSuonaApp.state.played.slice(-7).map((p) => p.t) }));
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
  assert.equal(await page.evaluate(() => DDSuonaApp.state.run.waits), 0, 'tasti premuti quando il segno è pieno: nessuna attesa lunga');
  // chi esita: la striscia si ferma sulla nota e aspetta, nessun suono; poi riparte dal tasto vero
  await page.waitForTimeout(900);
  const waitNotes = await notesLogged(page);
  const xWait = await stripX(page);
  await page.waitForTimeout(300);
  assert.equal(await notesLogged(page), waitNotes, 'durante l\'attesa nessuna nota');
  assert.equal(await stripX(page), xWait, 'in ritardo: la striscia resta ferma sulla nota');
  assert.equal(await page.evaluate(() => DDSuonaApp.cue.dataset.beat), 'now', 'il segno resta pieno finché non premi');
  assert.equal(await page.evaluate(() => DDSuonaApp.ring.dataset.state), 'now', 'cerchio chiuso: adesso');
  await shot(page, 'suona-10b-attesa');
  await page.keyboard.type((await st(page)).expected);
  const re = await page.evaluate(() => ({ c: DDSuonaApp.state.follow.log.at(-1), t: DDSuonaApp.state.played.at(-1).t }));
  assert.equal(re.c.from, re.t, 'riallineata sul tasto dopo l\'esitazione');
  assert.equal(await page.evaluate(() => DDSuonaApp.state.run.waits), 1, 'attesa oltre la durata + 1 battito: esclusa dal ritmo e contata');
  // sotto la soglia (scadenza + meno di un battito) non è un'attesa lunga, anche se un fotogramma tarda
  await page.waitForFunction(() => DDSuonaApp.cue.dataset.beat === 'now', null, { timeout: 2000 });
  await page.evaluate(() => { const a = DDSuonaApp.state.follow.anchor; window.__due = a.at + ((a.toBeat - a.fromBeat) * 60000) / a.bpm; });
  await page.waitForFunction(() => performance.now() - window.__due > 150, null, { timeout: 2000 });
  await page.keyboard.type((await st(page)).expected);
  assert.equal(await page.evaluate(() => DDSuonaApp.state.run.waits), 1, 'mezzo battito oltre: conta nel ritmo');
  await page.waitForTimeout(120);
  assert.ok(await stripX(page) < xWait, 'dopo il tasto la striscia riparte verso sinistra');
  // in anticipo: la nota suona subito e la striscia si riallinea (niente attese, niente penalità)
  const early = await page.evaluate(() => DDSuonaApp.state.played.length);
  await page.keyboard.type((await st(page)).expected);
  assert.equal(await page.evaluate(() => DDSuonaApp.state.played.length), early + 1, 'nota in anticipo suonata subito');
  assert.equal((await st(page)).errors, 0);
  await page.waitForTimeout(120);
  await shot(page, 'suona-10-ritmo-160');
  await sameLayout('con lo scorrimento');
  // si ferma pulita: pausa, ascolto, cambio frase; il cambio di tempo vale subito per l'attesa in corso
  const idle = () => page.evaluate(() => ({ beat: DDSuonaApp.cue.dataset.beat, anchor: DDSuonaApp.state.follow.anchor }));
  await page.keyboard.press('Escape');
  assert.deepEqual(await idle(), { beat: undefined, anchor: null }, 'pausa: scorrimento fermo');
  await page.click('#btn-resume');
  await page.keyboard.type((await st(page)).expected);
  assert.equal((await idle()).beat, 'wait');
  await setBpm(page, 100);
  assert.equal((await idle()).anchor.bpm, 100, 'cambio tempo: l\'attesa in corso continua al tempo nuovo');
  await page.keyboard.type((await st(page)).expected);
  assert.equal((await page.evaluate(() => DDSuonaApp.state.follow.log.at(-1).bpm)), 100, 'riparte al tempo nuovo');
  await page.click('#btn-listen');
  assert.deepEqual(await idle(), { beat: undefined, anchor: null }, 'ascolto: scorrimento a tempo fermo');
  await page.click('#btn-listen');
  await page.keyboard.type((await st(page)).expected);
  await page.click('#phrases li:nth-child(1) button');
  assert.deepEqual(await idle(), { beat: undefined, anchor: null }, 'cambio frase: scorrimento fermo');
  // fine: lo scorrimento non resta acceso sui risultati
  for (let g = 0; g < 40; g++) { s = await st(page); if (s.done) break; await page.keyboard.type(s.expected); }
  await page.waitForSelector('#results:not(.hidden)');
  assert.deepEqual(await idle(), { beat: undefined, anchor: null }, 'fine: scorrimento fermo');
  assert.equal(await page.evaluate(() => DDSuonaApp.cue.isConnected), false);
  // spento: nessun segno che si riempie, la striscia avanza solo con i tasti
  await page.click('#scope-all');
  await page.click('#btn-scroll');
  assert.equal(await page.getAttribute('#btn-scroll', 'aria-pressed'), 'false');
  await page.keyboard.type('fj');
  assert.equal(await page.evaluate(() => DDSuonaApp.cue.dataset.beat), undefined);
  await page.waitForTimeout(700);
  const xs1 = await stripX(page);
  await page.waitForTimeout(500);
  assert.equal(await stripX(page), xs1, 'scorrimento spento: ferma tra un tasto e l\'altro');
  await assertAligned(page, 'scorrimento spento');
  assert.equal(await page.evaluate(() => DDSuonaApp.ring.isConnected), false, 'scorrimento spento: niente cerchio');
  await page.click('#btn-scroll');
  assert.deepEqual(await page.evaluate(() => Object.keys(localStorage).filter((k) => k !== 'dieciDita.suona.v1')), [], 'solo la chiave dei progressi di Suona');
  assert.deepEqual(errors, []);
  await page.close();
  console.log('frasi, tempo e scorrimento: ok');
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
    assert.match(c.label, new RegExp(`livello ${g.level} di ${D.maxLevel()}`));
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
    assert.ok(meta.includes(`livello ${g.level} di ${D.maxLevel()}`) && meta.includes(`tempo del brano ${g.bpm}`) && meta.includes(g.composer), meta);
    assert.equal(await page.textContent('#piece-focus'), `Allena: ${g.focus}`);
    assert.equal(await phraseCount(page), g.phrases.length);
    assert.equal(await page.isVisible('#phrase-pick'), g.phrases.length > 8, `${g.id}: menu compatto solo oltre 8 frasi`);
    const scopeOut = await page.evaluate(() => { const s = document.querySelector('.scope').getBoundingClientRect(); return s.right - document.querySelector('main').getBoundingClientRect().right; });
    assert.ok(scopeOut <= 1, `${g.id}: la scelta della frase sta nella riga (${scopeOut}px fuori)`);
    assert.equal(await page.locator('#melody .col').count(), melody.length, `${g.id}: tutto il brano in una striscia`);
    let s = await st(page);
    assert.deepEqual([s.phrase, s.pos, s.errors, s.expected], [0, 0, 0, g.phrases[0].text[0]], `${g.id}: giro nuovo`);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'catcher', `${g.id}: si scrive subito`);
    // il pentagramma si adatta al registro: tutte le teste dentro il leggio
    const heads = await page.evaluate(() => { const m = document.getElementById('score').getBoundingClientRect(); return [...document.querySelectorAll('#melody .col .head')].map((h) => { const r = h.getBoundingClientRect(); return r.top >= m.top && r.bottom <= m.bottom; }); });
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
    await page.waitForFunction(() => DDSuonaApp.state.shown === 0, null, { timeout: 2000 });
    // ---- ascolto e digitazione di una frase sola (l'ultima) ----
    const last = g.phrases.length - 1;
    await pickPhrase(page, last);
    const mk2 = await page.evaluate(() => DDSuonaApp.piano.log.length);
    await page.click('#btn-listen');
    await page.waitForFunction(() => DDSuonaApp.state.preview && DDSuonaApp.state.preview.timers.length, null, { timeout: 4000 });
    assert.deepEqual(await page.evaluate((m) => DDSuonaApp.piano.log.slice(m).filter((e) => e.type === 'note').map((e) => e.midi), mk2), g.phrases[last].notes.map((n) => n.midi), `${g.id}: anteprima dell'ultima frase`);
    let before = await played();
    await playRest(page);
    assert.deepEqual(await page.evaluate((b) => DDSuonaApp.state.played.slice(b).map((x) => x.midi), before), g.phrases[last].notes.map((n) => n.midi), `${g.id}: note ricevute nell'ultima frase`);
    assert.equal(await page.textContent('#res-title'), `Frase ${last + 1} completata`);
    // ---- brano intero suonato con una stonatura ----
    await page.click('#scope-all');
    await setBpm(page, 80);
    before = await played();
    const wrongAt = g.phrases[0].text[2] === ' ' ? 3 : 2;
    for (let n = 0; n < wrongAt; n++) await page.keyboard.type((await st(page)).expected);
    s = await st(page);
    await page.keyboard.type(s.expected === 'x' ? 'y' : 'x');
    await playRest(page);
    assert.deepEqual(await page.evaluate((b) => DDSuonaApp.state.played.slice(b).map((x) => x.midi), before), melody, `${g.id}: una nota per carattere giusto, tutto il brano`);
    assert.equal(await page.textContent('#res-title'), `«${g.title}» completato`);
    const res = await page.evaluate(() => ({ metrics: document.getElementById('res-metrics').textContent, next: document.getElementById('res-next').textContent, path: document.getElementById('res-path').textContent,
      letters: [...document.querySelectorAll('#review-letter option')].map((o) => o.value), sel: document.getElementById('review-letter').value, last: DDSuonaApp.state.history.at(-1) }));
    assert.equal(res.last.song, g.id);
    assert.equal(res.last.errors, 1);
    assert.match(res.metrics, /Ritmo/);
    assert.ok(!/circa \d{4,} al minuto/.test(res.metrics), 'niente tempi assurdi: ' + res.metrics);
    if (!res.last.rhythm || res.last.rhythm.bpm > D.RHYTHM_MAX) {
      assert.ok(!/regolar/.test(res.metrics + res.next) && !/a tempo|Tempo scelto|Rifallo a \d/.test(res.next), `${g.id}: ritmo non misurabile, niente consigli sul tempo: ${res.next}`);
    }
    assert.match(res.path, D.rhythmMeasurable(res.last.rhythm) ? /1\. Precisione: .*2\. Tempo raggiunto: \d+% del brano/ : /1\. Precisione: .*2\. Tempo scelto: \d+% del brano/, res.path);
    assert.deepEqual(res.letters, D.lettersOf(g), `${g.id}: ripasso per tutte le lettere del brano`);
    const want = D.reviewLetterOf(res.last.keyErrors);
    assert.equal(res.sel, want ? want.ch : res.letters[0], 'proposta la lettera più sbagliata (a-z)');
    // ---- ripasso mirato su un'altra lettera, scelta a mano: stessa melodia ----
    const pick = res.letters.find((c) => c !== res.sel) || res.sel;
    await page.selectOption('#review-letter', pick);
    assert.equal(await page.textContent('#btn-target'), `Giro mirato sulla «${pick}»`);
    await page.click('#btn-target');
    const tr = await page.evaluate(() => ({ texts: DDSuonaApp.state.run.texts, target: DDSuonaApp.state.run.target, song: DDSuonaApp.state.run.song.id }));
    assert.deepEqual(tr, { texts: D.targetedTexts(pick, g), target: pick, song: g.id });
    before = await played();
    await playRest(page);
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
  await setBpm(page, 60);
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
  // anche con lo scorrimento in attesa: si ferma al cambio
  await page.keyboard.type((await st(page)).expected);
  assert.equal(await page.evaluate(() => DDSuonaApp.cue.dataset.beat), 'wait');
  const pctBefore = await page.evaluate(() => DDSuonaApp.state.pct);
  await page.click('#btn-songs');
  await page.click('#song-list [data-song="brilla"]');
  assert.equal(await page.evaluate(() => DDSuonaApp.state.follow.anchor), null, 'cambio brano: scorrimento fermo');
  // il tempo scelto è una percentuale del brano: cambiando brano resta la stessa percentuale
  const g88 = D.songById('brilla');
  assert.deepEqual(await page.evaluate(() => [DDSuonaApp.state.pct, DDSuonaApp.state.bpm]), [pctBefore, D.bpmForPct(g88, pctBefore)]);
  await page.click('#preset-song');
  assert.equal(await page.evaluate(() => DDSuonaApp.state.bpm), g88.bpm);

  // ---- proposta a fine giro, seguendo la guida del ritmo a 120: frase pulita → brano intero → brano successivo ----
  const follow = async () => {
    for (let k = 0; k < 80; k++) {
      const s = await st(page);
      if (s.done) break;
      if (k > 0) await page.waitForFunction(() => DDSuonaApp.cue.dataset.beat === 'now' || !DDSuonaApp.state.follow.anchor, null, { timeout: 3000 });
      await page.keyboard.type(s.expected);
    }
    await page.waitForSelector('#results:not(.hidden)');
  };
  await page.click('#btn-songs');
  await page.click('#song-list [data-song="passi"]');
  await page.fill('#bpm', '120'); await page.press('#bpm', 'Enter');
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
  const skip = async (pg) => { if (await pg.isVisible('#intro')) await pg.click('#intro-skip'); };
  const ready = async (pg = page) => { await pg.waitForFunction(() => window.DDSuonaApp && DDSuonaApp.piano && DDSuonaApp.piano.status === 'ready', null, { timeout: 8000 }); await skip(pg); };
  await page.goto(PAGE);
  await page.waitForFunction(() => window.DDSuonaApp && DDSuonaApp.piano && DDSuonaApp.piano.status === 'ready', null, { timeout: 8000 });
  const saved = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), KEY);
  assert.equal(await saved(), null, 'niente scritto finché non si chiude la guida, si sceglie o si suona');
  assert.ok(await page.isVisible('#intro'), 'primo accesso: la guida');
  await page.click('#intro-skip');
  assert.deepEqual(await saved(), { v: 1, pct: null, lastSong: null, layout: null, guide: true, scroll: true, pianist: false, lyrics: false, songs: {} }, 'saltata la guida: si ricorda solo questo');
  await page.click('#btn-songs');
  assert.match(await page.textContent('#store-note'), /restano solo in questo browser/);
  assert.equal(await page.textContent('[data-song="passi"] .s-progress'), 'Non ancora suonato per intero');
  await page.click('[data-song="passi"]');
  await page.fill('#bpm', '120'); await page.press('#bpm', 'Enter');
  // giro completo seguendo la guida del ritmo, con una stonatura
  let errOnce = false;
  for (let k = 0; k < 80; k++) {
    const s = await st(page);
    if (s.done) break;
    if (k > 0) await page.waitForFunction(() => DDSuonaApp.cue.dataset.beat === 'now' || !DDSuonaApp.state.follow.anchor, null, { timeout: 3000 });
    if (k === 3 && !errOnce) { await page.keyboard.type('x'); errOnce = true; }
    await page.keyboard.type(s.expected);
  }
  await page.waitForSelector('#results:not(.hidden)');
  assert.equal(await page.textContent('#res-record'), 'Primo giro completo di «Passi di casa».');
  let d = await saved();
  assert.deepEqual(Object.keys(d).sort(), ['guide', 'lastSong', 'layout', 'lyrics', 'pct', 'pianist', 'scroll', 'songs', 'v'], 'solo dati aggregati e preferenze');
  assert.deepEqual([d.pct, d.lastSong, d.songs.passi.runs], [166.7, 'passi', 1], '120 su 72 = 166,7% del brano');
  const first = d.songs.passi;
  assert.ok(first.bestAccuracy < 100 && first.bestTempo >= 100 && first.bestTempo <= 140, JSON.stringify(first));
  assert.ok(!JSON.stringify(d).includes('fjf'), 'nessun testo digitato salvato');
  // secondo giro pulito: nuovo record di intonazione
  await page.click('#btn-again');
  for (let k = 0; k < 80; k++) {
    const s = await st(page);
    if (s.done) break;
    if (k > 0) await page.waitForFunction(() => DDSuonaApp.cue.dataset.beat === 'now' || !DDSuonaApp.state.follow.anchor, null, { timeout: 3000 });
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
  assert.deepEqual(await saved(), { v: 1, pct: null, lastSong: null, layout: null, guide: true, scroll: true, pianist: false, lyrics: false, songs: {} }, 'azzerati: restano solo le preferenze');
  assert.equal(await page.textContent('[data-song="passi"] .s-progress'), 'Non ancora suonato per intero');
  assert.equal(await status(page), 'Progressi azzerati.');
  await page.keyboard.press('Escape');
  // dopo l'azzeramento un giro nuovo salva di nuovo brano e tempo attivi: alla riapertura si riprende da lì
  await page.click('#btn-scroll');
  for (let k = 0; k < 60; k++) { const s = await st(page); if (s.done) break; await page.keyboard.type(s.expected); }
  await page.waitForSelector('#results:not(.hidden)');
  d = await saved();
  assert.deepEqual([d.lastSong, d.pct, d.songs.passi.runs, d.scroll], ['passi', 166.7, 1, false]);
  await page.reload(); await ready();
  assert.deepEqual([await page.textContent('#piece-title'), await page.inputValue('#bpm'), await page.getAttribute('#btn-scroll', 'aria-pressed')], ['Passi di casa', '120', 'false'], 'brano, tempo e scorrimento spento ricordati');
  await page.click('#btn-scroll');

  // due schede aperte: B, aperta prima, non cancella il giro di A né fa tornare dati azzerati
  await page.evaluate((k) => localStorage.removeItem(k), KEY);
  const pageB = await ctx.newPage();
  await pageB.goto(PAGE);
  await ready(pageB);
  await page.reload(); await ready();
  for (let k = 0; k < 80; k++) { const s = await st(page); if (s.done) break; await page.keyboard.type(s.expected); }
  await page.waitForSelector('#results:not(.hidden)');
  await setBpm(pageB, 100);
  d = await saved();
  assert.deepEqual([d.songs.ode && d.songs.ode.runs, d.pct], [1, 62.5], 'il giro di A resta dopo il cambio di tempo in B');
  await pageB.click('#btn-songs');
  assert.match(await pageB.textContent('[data-song="ode"] .s-progress'), /1 giro/, 'B vede il giro di A (evento storage)');
  await pageB.keyboard.press('Escape');
  await page.click('#btn-songs');
  page.once('dialog', (dlg) => dlg.accept());
  await page.click('#btn-reset');
  await page.keyboard.press('Escape');
  await setBpm(pageB, 80);
  d = await saved();
  assert.deepEqual([d.songs, d.pct], [{}, 50], 'i dati azzerati in A non tornano dal cambio di tempo in B');
  await pageB.close();

  // versione di prova: nessuna scrittura, nemmeno dopo scelte e giri; una chiave già presente resta identica
  const before = JSON.stringify({ v: 1, bpm: 77, lastSong: 'brilla', songs: { brilla: { bestAccuracy: 90, bestTempo: null, runs: 2, last: '2026-12-01' } } });
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, before]);
  await page.goto(PAGE + '?prova=1');
  await page.waitForFunction(() => window.DDSuonaApp && DDSuonaApp.piano.status === 'ready', null, { timeout: 8000 });
  assert.ok(await page.isVisible('#intro'), 'in prova la guida si mostra (non si salva che è stata vista)');
  await page.click('#intro-skip');
  assert.equal(await page.textContent('#piece-title'), 'Inno alla gioia', 'in prova non si riprende il brano salvato');
  await page.evaluate((k) => localStorage.setItem('altro', 'x'), KEY);
  await page.click('#btn-songs');
  assert.match(await page.textContent('#store-note'), /Versione di prova: i progressi non vengono salvati/);
  assert.equal(await page.isVisible('#btn-reset'), false);
  await page.click('[data-song="fra-martino"]');
  await setBpm(page, 100);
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
  await skip(p2);
  assert.equal(await p2.textContent('#piece-title'), 'Inno alla gioia');
  assert.equal(await p2.inputValue('#bpm'), '160');
  await setBpm(p2, 80);
  assert.equal(await p2.evaluate((k) => JSON.parse(localStorage.getItem(k)).pct, KEY), 50);
  assert.deepEqual(e2, []);
  await c2.close();

  // dati in parte incoerenti: la scheda non mostra «null%» né date impossibili; dopo un giro valido è giusta
  const c4 = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  await c4.addInitScript((k) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, JSON.stringify({ v: 1, songs: { passi: { runs: 1, bestAccuracy: 'x', last: '2026-99-99' }, brilla: { runs: 0, bestAccuracy: 100 } } })); sessionStorage.setItem('seeded', '1'); } }, KEY);
  const p4 = await c4.newPage();
  await p4.goto(PAGE);
  await p4.waitForFunction(() => window.DDSuonaApp && DDSuonaApp.piano.status !== 'loading', null, { timeout: 8000 });
  await skip(p4);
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

  // dati della versione precedente (tempo in battiti): diventa la percentuale, i record restano
  const c6 = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const oldRec = { bestAccuracy: 98, bestTempo: 74, runs: 2, last: '2026-12-14' };
  await c6.addInitScript(([k, r]) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, JSON.stringify({ v: 1, bpm: 80, lastSong: 'ode', songs: { passi: r } })); sessionStorage.setItem('seeded', '1'); } }, [KEY, oldRec]);
  const p6 = await c6.newPage();
  await p6.goto(PAGE);
  await p6.waitForFunction(() => window.DDSuonaApp && DDSuonaApp.piano.status !== 'loading', null, { timeout: 8000 });
  await skip(p6);
  assert.deepEqual([await p6.inputValue('#bpm'), await p6.textContent('#tempo-pct')], ['80', '50% del brano'], 'Inno a 80 = 50%');
  d = await p6.evaluate((k) => JSON.parse(localStorage.getItem(k)), KEY);
  assert.deepEqual([d.pct, d.bpm, d.songs.passi], [50, undefined, oldRec], 'migrato, record intatti');
  await c6.close();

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
  await skip(p5);
  await setBpm(p5, 80);
  await p5.evaluate(() => { window.__full = true; });
  const playP5 = async () => { for (let k = 0; k < 60; k++) { const s = await st(p5); if (s.done) break; await p5.keyboard.type(s.expected); } await p5.waitForSelector('#results:not(.hidden)'); };
  await p5.click('#btn-songs');
  await p5.click('[data-song="passi"]');
  await playP5();
  assert.match(await p5.textContent('#res-record'), /Primo giro completo di «Passi di casa»\. Non è stato possibile salvarlo in questo browser/);
  assert.equal(await p5.textContent('#res-fine'), 'I risultati restano finché non chiudi la pagina.', 'nessuna promessa di salvataggio');
  // cambio di tempo e secondo giro: il primo giro non sparisce, la pagina lo tiene finché resta aperta
  await p5.click('#btn-again');
  await setBpm(p5, 100);
  await playP5();
  assert.match(await p5.textContent('#res-record'), /Giri completi di questo brano: 2\. Non è stato possibile salvarlo/);
  await p5.click('#btn-songs');
  assert.match(await p5.textContent('#store-note'), /Non riesco a salvare/);
  assert.match(await p5.textContent('[data-song="passi"] .s-progress'), /2 giri/, 'giri non salvati ancora visibili');
  assert.equal(await p5.evaluate((k) => localStorage.getItem(k), KEY), JSON.stringify({ v: 1, pct: 50, lastSong: null, layout: null, guide: true, scroll: true, pianist: false, lyrics: false, songs: {} }), 'nello storage solo ciò che è riuscito');
  await p5.keyboard.press('Escape');
  // lo spazio torna: il giro successivo salva anche i due rimasti in memoria
  await p5.evaluate(() => { window.__full = false; window.__noRemove = true; });
  await p5.click('#btn-again');
  await playP5();
  assert.equal(await p5.textContent('#res-fine'), 'Migliori risultati e giri completi restano in questo browser.');
  assert.deepEqual(await p5.evaluate((k) => { const d = JSON.parse(localStorage.getItem(k)); return [d.songs.passi.runs, d.pct, d.lastSong]; }, KEY), [3, 138.9, 'passi']);
  // azzeramento che fallisce (né cancellare né riscrivere le preferenze): non si annuncia, i dati restano
  await p5.evaluate(() => { window.__full = true; });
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
  await skip(p3);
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
    ['cambio BPM', async () => { await setBpm(page, 80); await page.waitForTimeout(400); await page.click('#btn-listen'); }],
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
  // movimento ridotto: niente scorrimento né cerchio; il segno passa da vuoto a pieno al momento giusto, senza riempirsi
  const xr = await stripX(page);
  await page.keyboard.type('r');
  const red = await page.evaluate(() => ({ beat: DDSuonaApp.cue.dataset.beat, fills: DDSuonaApp.cue.getAnimations({ subtree: true }).length, ring: DDSuonaApp.ring.isConnected, fill: DDSuonaApp.cue.firstChild.style.transform }));
  assert.deepEqual(red, { beat: 'wait', fills: 0, ring: false, fill: '' });
  const xr1 = await stripX(page);
  assert.ok(xr1 < xr, 'la striscia salta alla nota successiva');
  await page.waitForTimeout(300);
  assert.equal(await stripX(page), xr1, 'e non scorre');
  await assertAligned(page, 'movimento ridotto');
  await page.waitForFunction(() => DDSuonaApp.cue.dataset.beat === 'now', null, { timeout: 2000 });
  assert.equal(await page.evaluate(() => DDSuonaApp.cue.getAnimations({ subtree: true }).length), 0);
  await shot(page, 'suona-11-ritmo-ridotto');
  // in ascolto con movimento ridotto la striscia salta di nota in nota, non scorre tra un attacco e l'altro
  await setBpm(page, 60);
  const fxr = await page.evaluate(() => DDSuonaApp.state.fx.length);
  await page.click('#btn-listen');
  const samples = new Set();
  for (let i = 0; i < 30; i++) { samples.add(await stripX(page)); await page.waitForTimeout(50); }
  const demosR = await page.evaluate((k) => DDSuonaApp.state.fx.slice(k).filter((e) => e.kind === 'demo').length, fxr);
  await page.click('#btn-listen');
  assert.ok(samples.size >= 2 && samples.size <= demosR + 1, `posizioni ${samples.size} per ${demosR} note`);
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
  const right = await page.$eval('#score', (e) => e.getBoundingClientRect().right);
  assert.ok(right <= 390, 'la striscia sta nello schermo (le note oltre il bordo restano nascoste)');
  const cur = await page.$eval('#melody .col.current', (e) => { const r = e.getBoundingClientRect(); return [r.left, r.right]; });
  assert.ok(cur[0] >= 0 && cur[1] <= 390, 'la lettera da suonare è in vista ' + cur);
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
  await page.tap('#btn-scroll');
  const jBefore = await page.$eval('.key[data-ch="j"]', (e) => e.getBoundingClientRect().top);
  await page.tap('.key[data-ch="f"]');
  const jAfter = await page.$eval('.key[data-ch="j"]', (e) => e.getBoundingClientRect().top);
  assert.equal(jAfter, jBefore, 'tasto J fermo dopo la F');
  await page.tap('.key[data-ch="j"]');
  assert.equal((await st(page)).pos, 2, 'il secondo tocco va sul tasto giusto');
  assert.notEqual(await page.evaluate(() => document.activeElement && document.activeElement.id), 'btn-scroll', 'il pulsante non trattiene il fuoco su touch');
  const key = await page.$eval('.key[data-ch="f"]', (e) => e.getBoundingClientRect().height);
  assert.ok(key >= 36, `tasto alto ${key}`);
  await shot(page, 'suona-07-mobile');
  assert.deepEqual(remote, []);
  assert.deepEqual(errors, []);
  await page.close();
  console.log('mobile: ok');
}

// ====================== Guida iniziale, tastiera completa IT/US, maiuscole, tasti morti, brano lungo ======================
{
  fixture = true;
  const ctxN = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctxN.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  const ready = () => page.waitForFunction(() => window.DDSuonaApp && DDSuonaApp.piano && DDSuonaApp.piano.status === 'ready', null, { timeout: 8000 });
  await page.goto(PAGE); await ready();
  const KEY = 'dieciDita.suona.v1';

  // ---- guida: tre schede al primo accesso, i tasti non suonano finché è aperta ----
  assert.ok(await page.isVisible('#intro'));
  assert.equal(await page.evaluate(() => document.activeElement.id), 'intro-title');
  const cards = [];
  for (let i = 0; i < 3; i++) {
    cards.push(await page.evaluate(() => ({ title: document.getElementById('intro-title').textContent, body: document.getElementById('intro-body').textContent, count: document.getElementById('intro-count').textContent, keys: document.querySelectorAll('#intro-kb .key[data-ch]').length, card: document.getElementById('intro').dataset.card })));
    await shot(page, `suona-20-guida-${i + 1}`);
    await page.keyboard.type('f');
    assert.equal((await st(page)).pos, 0, 'guida aperta: niente note');
    if (i < 2) await page.click('#intro-next');
  }
  assert.deepEqual(cards.map((c) => c.count), ['1 di 3', '2 di 3', '3 di 3']);
  assert.deepEqual(cards.map((c) => c.card), ['colors', 'home', 'look']);
  assert.ok(cards.every((c) => c.keys >= 47), 'in ogni scheda la tastiera completa');
  assert.match(cards[0].body, /ogni dito ha la sua zona/);
  assert.match(cards[1].body, /A S D F.*J K L Ò.*rilievo.*Spazio/);
  assert.match(cards[1].body, /Maiusc con il mignolo dell'altra mano/);
  assert.match(cards[2].body, /All'inizio vai piano e preciso: sembrerà lento e vorrai correre\. La velocità arriva da sola quando le dita sanno dove andare\./);
  assert.match(cards[2].body, /cerchio si chiude.*ti aspetta/);
  // il fuoco resta nella guida
  for (let i = 0; i < 5; i++) await page.keyboard.press('Tab');
  assert.ok(await page.evaluate(() => !!document.activeElement.closest('#intro')), 'Tab non esce dalla guida');
  await page.click('#intro-back');
  assert.equal(await page.textContent('#intro-count'), '2 di 3');
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.textContent('#intro-next'), 'Inizia a suonare');
  await page.click('#intro-next');
  assert.equal(await page.isVisible('#intro'), false);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'catcher', 'dopo la guida si scrive subito');
  assert.equal(await page.evaluate((k) => JSON.parse(localStorage.getItem(k)).guide, KEY), true);
  await page.reload(); await ready();
  assert.equal(await page.isVisible('#intro'), false, 'guida vista: non torna da sola');
  await page.click('#btn-guide');
  assert.ok(await page.isVisible('#intro'), 'si riapre con «Guida»');
  await page.keyboard.press('Escape');
  assert.equal(await page.isVisible('#intro'), false, 'Esc la chiude');

  // ---- tastiera completa italiana: numeri, segni, Maiusc, Bloc Maiusc, Invio, Tab, colori dito ----
  const kbIt = await page.evaluate(() => ({
    chars: [...document.querySelectorAll('#keyboard .key[data-ch]')].map((k) => k.dataset.ch).join(''),
    mods: [...document.querySelectorAll('#keyboard .key.mod')].map((k) => k.dataset.mod),
    shiftColor: getComputedStyle(DDSuonaApp.modEls.shiftL.querySelector('.cap')).backgroundImage !== 'none',
  }));
  for (const c of "1234567890qwertyuiopèasdfghjklòàù,.-' ") assert.ok(kbIt.chars.includes(c), `tasto «${c}»`);
  for (const m of ['tab', 'caps', 'shiftL', 'shiftR', 'enter', 'back']) assert.ok(kbIt.mods.includes(m), m);
  // Bloc Maiusc acceso: segnalato, nessuna penalità
  await page.evaluate(() => document.getElementById('catcher').dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true, modifierCapsLock: true })));
  assert.ok(await page.evaluate(() => DDSuonaApp.modEls.caps.classList.contains('is-warn')));
  assert.match(await status(page), /Bloc Maiusc è attivo/);
  await page.keyboard.type('F');
  assert.deepEqual([(await st(page)).pos, (await st(page)).errors], [0, 0], 'maiuscola per Bloc Maiusc: niente nota, niente stonatura');
  await page.evaluate(() => document.getElementById('catcher').dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true, modifierCapsLock: false })));
  assert.ok(await page.evaluate(() => !DDSuonaApp.modEls.caps.classList.contains('is-warn')));

  // ---- una sola animazione della striscia, anche con una raffica di tasti in anticipo; nessuna dopo lo stop ----
  await page.evaluate(() => {
    window.__frames = 0; window.__count = true;
    const f = () => { window.__frames++; if (window.__count) requestAnimationFrame(f); };
    requestAnimationFrame(f);
  });
  const tk0 = await page.evaluate(() => DDSuonaApp.state.follow.ticks || 0);
  const fr0 = await page.evaluate(() => window.__frames);
  await page.keyboard.type((await rest(page)).slice(0, 14));           // 14 note in anticipo, a raffica
  await page.waitForTimeout(500);
  const burst = await page.evaluate(([t, f]) => ({ ticks: DDSuonaApp.state.follow.ticks - t, frames: window.__frames - f }), [tk0, fr0]);
  assert.ok(burst.ticks <= burst.frames + 2, `un solo ciclo di animazione per fotogramma: ${JSON.stringify(burst)}`);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
  const idle1 = await page.evaluate(() => [DDSuonaApp.state.follow.ticks, DDSuonaApp.state.follow.raf]);
  await page.waitForTimeout(400);
  assert.deepEqual(await page.evaluate(() => [DDSuonaApp.state.follow.ticks, DDSuonaApp.state.follow.raf]), [idle1[0], 0], 'in pausa nessuna animazione');
  await page.evaluate(() => { window.__count = false; });
  await page.click('#btn-resume');
  await page.click('#btn-restart');

  // ---- tempo ai limiti: si ricorda la percentuale chiesta, si mostra quella effettiva (anche nel riepilogo) ----
  await page.click('#btn-songs');
  await page.click('#song-list [data-song="per-elisa"]');
  await page.click('.presets [data-pct="50"]');
  assert.deepEqual(await page.evaluate(() => [DDSuonaApp.state.bpm, DDSuonaApp.state.pct, document.getElementById('tempo-pct').textContent, document.querySelector('.presets [aria-checked="true"]').dataset.pct]), [40, 50, '67% del brano (chiesto 50%)', '50']);
  assert.match(await page.getAttribute('#tempo-pct', 'title'), /sarebbe 30 battiti: si suona a 40, il minimo/);
  await pickPhrase(page, 0);
  await playRest(page);
  assert.match(await page.textContent('#res-path'), /Tempo scelto: 67% del brano.*si suona a 40, il minimo/);
  await page.click('#btn-songs');
  await page.click('#song-list [data-song="passi"]');
  await setBpm(page, 120);
  await page.click('#btn-songs');
  await page.click('#song-list [data-song="ode"]');
  assert.deepEqual(await page.evaluate(() => [DDSuonaApp.state.bpm, DDSuonaApp.state.pct, document.getElementById('tempo-pct').textContent]), [200, 166.7, '125% del brano (chiesto 167%)'], 'Inno: massimo 200');
  assert.match(await page.getAttribute('#tempo-pct', 'title'), /sarebbe 267 battiti: si suona a 200, il massimo/);
  assert.equal(await page.evaluate((k) => JSON.parse(localStorage.getItem(k)).pct, KEY), 166.7, 'si ricorda la percentuale chiesta');
  // solo arrotondamento, nessun limite: Inno a 121 (75,6%) → Per Elisa a 45, niente «massimo» né «chiesto»
  await setBpm(page, 121);
  await page.click('#btn-songs');
  await page.click('#song-list [data-song="per-elisa"]');
  assert.deepEqual(await page.evaluate(() => [DDSuonaApp.state.bpm, document.getElementById('tempo-pct').textContent, document.getElementById('tempo-pct').title]), [45, '75% del brano', ''], 'nessun falso limite');
  await pickPhrase(page, 0);
  await playRest(page);
  assert.ok(!/minimo|massimo|chiesto/.test(await page.textContent('#res-path')), 'riepilogo senza falsi limiti');
  await page.click('#btn-songs');
  await page.click('#song-list [data-song="ode"]');
  await page.click('.presets [data-pct="100"]');

  // ---- brano lungo: una striscia sola, maiuscole con Maiusc della mano opposta, cifre e segni ----
  await page.click('#btn-songs');
  await page.click('#song-list [data-song="prova-lunga"]');
  const total = await page.evaluate(() => DDSuonaApp.state.tl.length);
  assert.ok(total >= 390, `brano lungo: ${total} note`);
  assert.equal(await page.locator('#melody .col').count(), total);
  assert.ok(await page.isVisible('#phrase-pick') && !(await page.isVisible('#phrases')), 'molte frasi: menu compatto');
  assert.equal(await page.evaluate(() => document.getElementById('ph-select').selectedOptions[0].textContent), 'Frase 1 di 17 · brano intero');
  assert.ok(await page.evaluate(() => { const s = document.querySelector('.scope').getBoundingClientRect(); return s.right <= document.querySelector('main').getBoundingClientRect().right + 1; }), 'il menu sta nella riga');
  // frecce e menu da tastiera: frase successiva, poi la 5 dal menu, poi di nuovo il brano intero
  await page.focus('#ph-next');
  await page.keyboard.press('Enter');
  assert.deepEqual(await page.evaluate(() => [DDSuonaApp.state.run.only, document.activeElement.id, document.getElementById('ph-select').value]), [1, 'ph-next', '1'], 'freccia: frase 2 da sola, il fuoco resta sulla freccia');
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => DDSuonaApp.state.run.only), 2);
  await page.click('#ph-prev');
  assert.equal(await page.evaluate(() => DDSuonaApp.state.run.only), 1);
  await page.locator('#ph-select').dispatchEvent('pointerdown');
  await page.selectOption('#ph-select', '4');
  assert.equal(await page.evaluate(() => DDSuonaApp.state.run.only), 4);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'catcher', 'scelta col puntatore: si torna a scrivere');
  await page.keyboard.type((await st(page)).expected);
  assert.deepEqual([(await st(page)).pos, (await st(page)).errors], [1, 0], 'la prima nota dopo la scelta suona');
  // da tastiera il fuoco resta sul menu
  await page.focus('#ph-select');
  await page.keyboard.press('ArrowDown');
  assert.deepEqual(await page.evaluate(() => [DDSuonaApp.state.run.only, document.activeElement.id]), [5, 'ph-select']);
  assert.equal(await page.getAttribute('#scope-all', 'aria-pressed'), 'false');
  await page.click('#scope-all');
  assert.deepEqual(await page.evaluate(() => [DDSuonaApp.state.run.only, document.getElementById('ph-select').value]), [null, '']);
  await page.focus('#catcher');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'niente scorrimento orizzontale della pagina');
  let g = await page.evaluate(() => ({
    next: [...document.querySelectorAll('.key.is-next')].map((k) => k.dataset.ch || k.dataset.mod).sort(),
    up: [...document.querySelectorAll('.picto .fill .digit.up')].map((d) => d.dataset.finger).sort(),
    label: document.getElementById('finger').textContent, shift: document.querySelector('#melody .col.current').dataset.shift,
  }));
  assert.deepEqual(g, { next: ['i', 'shiftL'], up: ['lp', 'rm'], label: '«I»: medio destro + Maiusc sinistro con il mignolo sinistro', shift: 'lp' }, 'maiuscola: due tasti e due dita');
  await shot(page, 'suona-21-lungo-maiuscola');
  let n0 = await notesLogged(page);
  await page.keyboard.type('i');
  assert.equal(await notesLogged(page), n0, 'senza Maiusc niente nota');
  assert.match(await status(page), /Qui va «I» maiuscola: tieni Maiusc sinistro con il mignolo sinistro e premi I con il medio destro/);
  await page.keyboard.type('I');
  assert.equal(await notesLogged(page), n0 + 1, 'una nota sola per la maiuscola');
  assert.deepEqual(await page.evaluate(() => DDSuonaApp.state.fx.at(-1).fingers), ['rm', 'lp'], 'tocco: lettera e Maiusc');
  // virgola, cifra e punto: un tasto, il suo dito
  const plan = await page.evaluate(() => [',', '3', '.', '!', '?', ':', 'è'].map((c) => DDSuonaApp.planFor(c)));
  assert.deepEqual(plan.map((p) => p.map((st) => st.map((x) => x.id))), [[[',']], [['3']], [['.']], [['1', 'shiftR']], [["'", 'shiftL']], [['.', 'shiftL']], [['è']]]);
  // ascolto del brano lungo a 200: la striscia scorre sull'orologio audio, tasti e scia nel colore del dito, Maiusc compreso
  await setBpm(page, 200);
  await page.evaluate(() => {
    window.__lit = { max: 0, trail: 0, pair: false };
    const tick = () => {
      const keys = document.querySelectorAll('.key.is-demo');
      window.__lit.max = Math.max(window.__lit.max, keys.length);
      if ([...keys].some((k) => /shift/.test(k.dataset.mod || ''))) window.__lit.pair = true;
      for (const t of document.querySelectorAll('.kbdot.on .kbdot-trail')) window.__lit.trail = Math.max(window.__lit.trail, Math.hypot(t.x2.baseVal.value - t.x1.baseVal.value, t.y2.baseVal.value - t.y1.baseVal.value));
      if (DDSuonaApp.state.preview) requestAnimationFrame(tick);
    };
    window.__go = () => requestAnimationFrame(tick);
  });
  const mk = await page.evaluate(() => DDSuonaApp.piano.log.length);
  const fk = await page.evaluate(() => DDSuonaApp.state.fx.length);
  const x0 = await stripX(page);
  await page.click('#btn-listen');
  await page.evaluate(() => window.__go());
  await page.waitForFunction((k) => DDSuonaApp.state.fx.slice(k).filter((e) => e.kind === 'demo').length >= 40, fk, { timeout: 20000 });
  await shot(page, 'suona-22-lungo-ascolto');
  const lv = await page.evaluate(([m, k]) => {
    const notes = DDSuonaApp.piano.log.slice(m).filter((e) => e.type === 'note');
    const demos = DDSuonaApp.state.fx.slice(k).filter((e) => e.kind === 'demo');
    return { sync: demos.map((d, i) => Math.round((d.at - notes[i].when) * 1000)), shown: DDSuonaApp.state.shown, n: notes.length, upper: demos.filter((d) => d.ch !== d.ch.toLowerCase()).map((d) => d.keys) };
  }, [mk, fk]);
  assert.ok(lv.sync.every((d) => Math.abs(d) <= 50), 'tasti accesi in sincrono con le note ' + lv.sync);
  assert.ok(lv.shown >= 1, 'la striscia è passata alle frasi successive');
  assert.ok(await stripX(page) < x0 - 400, 'la striscia scorre');
  assert.ok(lv.upper.length >= 1 && lv.upper.every((k) => k.length === 2 && /^shift/.test(k[1])), 'maiuscole in ascolto: lettera e Maiusc ' + JSON.stringify(lv.upper));
  await page.click('#btn-listen');
  const lit = await page.evaluate(() => window.__lit);
  assert.ok(lit.pair && lit.max === 2, 'Maiusc acceso insieme alla lettera, mai più di due tasti ' + JSON.stringify(lit));
  assert.ok(lit.trail > 20, 'scia dal tasto di riposo al tasto da premere ' + lit.trail);
  await page.waitForTimeout(150);
  assert.equal(await page.evaluate(() => DDSuonaApp.piano.pendingSources()), 0);
  // tutto il brano lungo scritto di seguito: nessun blocco lungo del browser
  await page.evaluate(() => { window.__long = []; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__long.push(e.duration); }).observe({ entryTypes: ['longtask'] }); });
  const t0 = Date.now();
  await playRest(page);
  const typed = Date.now() - t0;
  const longs = await page.evaluate(() => window.__long);
  assert.ok(longs.filter((d) => d > 120).length === 0, 'nessun blocco oltre 120 ms durante la digitazione ' + longs);
  assert.equal(await page.evaluate(() => DDSuonaApp.state.run.playedNotes), total);
  console.log(`  brano lungo: ${total} note scritte in ${typed} ms, blocchi lunghi ${longs.length}`);
  // ritmo non misurato (digitazione a raffica): la barra dice «Tempo scelto», non «raggiunto»
  const pathTxt = await page.textContent('#res-path');
  const measured = await page.evaluate(() => DDSuona.rhythmMeasurable(DDSuonaApp.state.history.at(-1).rhythm));
  assert.match(pathTxt, measured ? /2\. Tempo raggiunto: \d+% del brano/ : /2\. Tempo scelto: \d+% del brano/);
  assert.ok(measured || !/raggiunto/.test(pathTxt), pathTxt);
  await shot(page, 'suona-23-lungo-riepilogo');

  // ---- brani non disponibili e tastiera US International ----
  await page.click('#btn-songs');
  const off = await page.evaluate(() => [...document.querySelectorAll('#song-list .song.off')].map((b) => [b.dataset.song, b.querySelector('.s-avail').textContent]));
  assert.deepEqual(off.map((x) => x[0]), ['prova-at'], 'italiana: solo il brano con la chiocciola è spento');
  assert.match(off[0][1], /non si possono scrivere «@»/);
  await page.click('#song-list [data-song="prova-at"]', { force: true });
  assert.equal(await page.evaluate(() => DDSuonaApp.state.song.id), 'prova-lunga', 'brano spento: non si carica');
  assert.match(await status(page), /«Prova chiocciola» non è disponibile/);
  await page.click('#song-list [data-song="prova-it"]');
  assert.equal(await page.evaluate(() => DDSuonaApp.state.song.id), 'prova-it');
  await page.click('.kb-layout [data-layout="us"]');
  assert.equal(await page.evaluate(() => DDSuonaApp.state.song.id), 'ode', 'su US il brano solo italiano lascia il posto all\'Inno');
  assert.match(await status(page), /Pensato per la tastiera italiana.*Inno alla gioia/);
  const kbUs = await page.evaluate(() => [...document.querySelectorAll('#keyboard .key[data-ch]')].map((k) => k.dataset.ch).join(''));
  assert.ok(kbUs.includes(';') && kbUs.includes('`') && kbUs.includes('/') && !kbUs.includes('ò'), 'disposizione US');
  assert.equal(await page.evaluate((k) => JSON.parse(localStorage.getItem(k)).layout, KEY), 'us');
  await page.click('#btn-songs');
  assert.ok(await page.evaluate(() => document.querySelector('[data-song="prova-it"]').classList.contains('off')));
  assert.match(await page.textContent('[data-song="prova-it"] .s-avail'), /Pensato per la tastiera italiana/);
  await page.click('#song-list [data-song="prova-lunga"]');
  // US: «è» con il tasto morto, poi la E; una nota sola a carattere finito
  const toE = (await rest(page)).indexOf('è');
  await page.keyboard.type((await rest(page)).slice(0, toE));
  assert.equal((await st(page)).expected, 'è');
  g = await page.evaluate(() => ({ next: [...document.querySelectorAll('.key.is-next')].map((k) => k.dataset.ch), label: document.getElementById('finger').textContent }));
  assert.deepEqual(g, { next: ['`'], label: '«è»: prima ` con il mignolo sinistro (tasto morto), poi E con il medio sinistro' });
  await shot(page, 'suona-24-us-tasto-morto');
  n0 = await notesLogged(page);
  await page.evaluate(() => {
    const c = document.getElementById('catcher');
    c.dispatchEvent(new KeyboardEvent('keydown', { key: 'Dead', code: 'Backquote', bubbles: true }));
  });
  g = await page.evaluate(() => ({ next: [...document.querySelectorAll('.key.is-next')].map((k) => k.dataset.ch), label: document.getElementById('finger').textContent }));
  assert.deepEqual(g, { next: ['e'], label: '«è»: ora E con il medio sinistro' }, 'dopo il tasto morto la guida passa alla lettera');
  await page.evaluate(() => {
    const c = document.getElementById('catcher');
    c.dispatchEvent(new CompositionEvent('compositionstart', { data: '' }));
    c.value = '`';
    c.dispatchEvent(new InputEvent('input', { data: '`', isComposing: true, inputType: 'insertCompositionText' }));
    // il campo ha ancora il segno provvisorio: vale e.data; poi un input normale con lo stesso testo (doppione)
    c.dispatchEvent(new CompositionEvent('compositionend', { data: 'è' }));
    c.value = 'è';
    c.dispatchEvent(new InputEvent('input', { data: 'è', inputType: 'insertText' }));
  });
  assert.equal(await notesLogged(page), n0 + 1, 'tasto morto + lettera: una nota sola, niente doppione');
  assert.deepEqual([(await st(page)).errors, (await st(page)).expected], [0, ' ']);
  // composizione annullata: niente nota, niente stonatura
  await page.evaluate(() => {
    const c = document.getElementById('catcher');
    c.dispatchEvent(new KeyboardEvent('keydown', { key: 'Dead', code: 'Backquote', bubbles: true }));
    c.dispatchEvent(new CompositionEvent('compositionstart', { data: '' }));
    c.value = '`';
    c.dispatchEvent(new InputEvent('input', { data: '`', isComposing: true, inputType: 'insertCompositionText' }));
    c.value = '';
    c.dispatchEvent(new CompositionEvent('compositionend', { data: '' }));
  });
  assert.deepEqual([await notesLogged(page), (await st(page)).errors, (await st(page)).expected], [n0 + 1, 0, ' '], 'annullata: nulla');
  assert.equal(await page.evaluate(() => DDSuonaApp.keyEls[' '].classList.contains('is-next')), true, 'la guida torna allo Spazio');
  // due lettere uguali volute (la «tt» di «gatti»): composizione e poi tasto normale valgono entrambe
  const toTT = (await rest(page)).indexOf('tt');
  await page.keyboard.type((await rest(page)).slice(0, toTT));
  const n1 = await notesLogged(page);
  await page.evaluate(() => {
    const c = document.getElementById('catcher');
    c.dispatchEvent(new CompositionEvent('compositionstart', { data: '' }));
    c.dispatchEvent(new CompositionEvent('compositionend', { data: 't' }));
    c.dispatchEvent(new KeyboardEvent('keydown', { key: 't', code: 'KeyT', bubbles: true }));
    c.value = 't';
    c.dispatchEvent(new InputEvent('input', { data: 't', inputType: 'insertText' }));
  });
  assert.deepEqual([await notesLogged(page) - n1, (await st(page)).errors], [2, 0], 'due «t» volute, due note');
  // tasto morto + lettera senza composizione (due caratteri insieme): valgono in fila
  // apostrofo su US: tasto morto + Spazio
  assert.deepEqual(await page.evaluate(() => DDSuonaApp.planFor("'").map((s) => s.map((x) => x.id))), [["'"], [' ']]);
  // ascolto su US: il tasto morto si accende poco prima, la lettera cade sulla nota
  await page.click('#btn-restart');
  await setBpm(page, 120);
  const mu = await page.evaluate(() => DDSuonaApp.piano.log.length), fu = await page.evaluate(() => DDSuonaApp.state.fx.length);
  await page.click('#btn-listen');
  await page.waitForFunction((k) => DDSuonaApp.state.fx.slice(k).some((e) => e.kind === 'demo' && e.ch === 'è' && e.keys[0] === 'e'), fu, { timeout: 8000 });
  const dk = await page.evaluate(([m, k]) => {
    const notes = DDSuonaApp.piano.log.slice(m).filter((e) => e.type === 'note');
    const demos = DDSuonaApp.state.fx.slice(k).filter((e) => e.kind === 'demo');
    const i = demos.findIndex((d) => d.ch === 'è');
    const letters = demos.filter((d, j) => !(d.ch === 'è' && d.keys[0] === '`'));
    return { dead: demos[i], letter: demos[i + 1], note: notes[letters.indexOf(demos[i + 1])] };
  }, [mu, fu]);
  assert.deepEqual([dk.dead.keys, dk.letter.keys], [['`'], ['e']]);
  assert.ok(dk.letter.at - dk.dead.at > 0.08, 'il tasto morto viene prima');
  assert.ok(Math.abs(dk.letter.at - dk.note.when) < 0.05, 'la lettera cade sulla nota');
  await page.click('#btn-listen');
  // tastiera a schermo su US: ` poi e = è
  await page.keyboard.type((await rest(page)).slice(0, (await rest(page)).indexOf('è')));
  await page.locator('#keyboard .key[data-ch="`"]').dispatchEvent('pointerdown');
  await page.locator('#keyboard .key[data-ch="e"]').dispatchEvent('pointerdown');
  assert.deepEqual([(await st(page)).errors, (await st(page)).expected], [0, ' '], 'tastiera a schermo: tasto morto e lettera');
  // tasto morto toccato e poi Ricomincia: non resta appeso al giro nuovo
  await page.click('#btn-restart');
  await page.locator('#keyboard .key[data-ch="`"]').dispatchEvent('pointerdown');
  await page.click('#btn-restart');
  await page.locator('#keyboard .key[data-mod="shiftL"]').dispatchEvent('pointerdown');
  await page.locator('#keyboard .key[data-ch="i"]').dispatchEvent('pointerdown');
  assert.deepEqual([(await st(page)).pos, (await st(page)).errors], [1, 0], 'dopo Ricomincia niente tasto morto rimasto');
  // Maiusc toccato e poi cambio di tastiera: si azzera (i tasti sono nuovi)
  await page.locator('#keyboard .key[data-mod="shiftL"]').dispatchEvent('pointerdown');
  await page.click('.kb-layout [data-layout="it"]');
  assert.deepEqual(await page.evaluate(() => [DDSuonaApp.state.vShift, DDSuonaApp.state.vDead, document.querySelectorAll('#keyboard .is-on').length]), [false, null, 0]);
  await page.click('.kb-layout [data-layout="us"]');
  // tastiera a schermo: Maiusc poi lettera
  await page.click('#btn-restart');
  await page.locator('#keyboard .key[data-mod="shiftL"]').dispatchEvent('pointerdown');
  await page.locator('#keyboard .key[data-ch="i"]').dispatchEvent('pointerdown');
  assert.deepEqual([(await st(page)).pos, (await st(page)).errors], [1, 0], 'tastiera a schermo: Maiusc e I');
  assert.deepEqual(errors, []);
  await ctxN.close();

  // ---- telefono: guida, striscia e tastiera in vista; schermate di riposo, scrittura, attesa e ascolto ----
  const m = await open({ width: 390, height: 844 }, { hasTouch: true, isMobile: true, deviceScaleFactor: 2 }, { intro: 'keep' });
  assert.ok(await m.page.isVisible('#intro'));
  assert.ok(await m.page.evaluate(() => { const b = document.querySelector('.intro-box').getBoundingClientRect(); return b.left >= 0 && b.right <= innerWidth; }), 'guida dentro lo schermo');
  await shot(m.page, 'suona-30-mobile-guida');
  await m.page.tap('#intro-skip');
  // schermo touch con tastiera fisica: due frecce di fila nel menu delle frasi cambiano due volte frase
  await m.page.tap('#btn-songs');
  await m.page.tap('#song-list [data-song="prova-lunga"]');
  await m.page.focus('#ph-select');
  await m.page.keyboard.press('ArrowDown');
  await m.page.keyboard.press('ArrowDown');
  assert.deepEqual(await m.page.evaluate(() => [DDSuonaApp.state.run.only, document.activeElement.id]), [1, 'ph-select'], 'il fuoco resta sul menu anche su touch');
  await m.page.tap('#btn-songs');
  await m.page.tap('#song-list [data-song="ode"]');
  await m.page.evaluate(() => scrollTo(0, 0));          // il menu a fuoco aveva fatto scorrere la pagina
  await shot(m.page, 'suona-31-mobile-riposo');
  for (const c of 'fj l') await m.page.tap(`.key[data-ch="${c}"]`);
  await m.page.waitForTimeout(150);
  await shot(m.page, 'suona-32-mobile-scorrimento');
  await m.page.waitForTimeout(1500);
  assert.equal(await m.page.evaluate(() => DDSuonaApp.cue.dataset.beat), 'now');
  await shot(m.page, 'suona-33-mobile-attesa');
  await m.page.tap('#btn-listen');
  await m.page.waitForTimeout(1300);
  await shot(m.page, 'suona-34-mobile-ascolto');
  await m.page.tap('#btn-listen');
  const vis = await m.page.evaluate(() => { const b = (s) => document.querySelector(s).getBoundingClientRect(); return { score: b('#score').top, kb: b('#keyboard').bottom, vh: innerHeight, w: document.documentElement.scrollWidth }; });
  assert.ok(vis.score >= 0 && vis.kb <= vis.vh && vis.w <= 390, 'mobile: striscia e tastiera in vista ' + JSON.stringify(vis));
  assert.deepEqual(m.errors, []);
  await m.page.close();

  // ---- desktop: riposo, scrittura con scorrimento, attesa, ascolto (schermate per la revisione) ----
  const dsk = await open({ width: 1366, height: 768 });
  await shot(dsk.page, 'suona-40-riposo');
  await dsk.page.keyboard.type('fj la s');
  await dsk.page.waitForTimeout(120);
  await shot(dsk.page, 'suona-41-scorrimento');
  await dsk.page.waitForTimeout(1200);
  await shot(dsk.page, 'suona-42-attesa');
  await assertAligned(dsk.page, 'attesa dopo lo scorrimento');
  await setBpm(dsk.page, 100);
  await dsk.page.click('#btn-listen');
  await dsk.page.waitForTimeout(1900);
  await shot(dsk.page, 'suona-43-ascolto');
  await dsk.page.click('#btn-listen');
  assert.deepEqual(dsk.errors, []);
  await dsk.page.close();
  fixture = false;
  console.log('guida, tastiera IT/US, maiuscole, tasti morti, brano lungo: ok');
}

// ====================== Ripetizioni automatiche, modalità pianista, testo della canzone ======================
{
  fixtureModes = true;
  const { page, errors } = await open({ width: 1366, height: 768 });
  const notes = () => page.evaluate(() => DDSuonaApp.piano.log.filter((e) => e.type === 'note').length);
  const pick = async (id) => { await page.click('#btn-songs'); await page.click(`.song[data-song="${id}"]`); };
  const typeTo = async (n) => { for (let k = 0; k < n; k++) await page.keyboard.type((await st(page)).expected); };
  // ---- ripetizione automatica (pianista spento): tenere premuto non suona né sbaglia altro ----
  assert.equal(await page.getAttribute('#btn-pianist', 'aria-pressed'), 'false', 'pianista spento di default');
  let n0 = await notes();
  await page.keyboard.down('f');
  for (let k = 0; k < 4; k++) await page.keyboard.down('f');        // keydown con repeat = true
  assert.deepEqual([await notes() - n0, (await st(page)).pos, (await st(page)).errors], [1, 1, 0], 'e.repeat ignorato');
  // carattere ripetuto che arriva come input senza keydown nuovo mentre il tasto è giù: ignorato
  await page.evaluate(() => { const c = document.getElementById('catcher'); c.value = 'f'; c.dispatchEvent(new InputEvent('input', { data: 'f', inputType: 'insertText' })); });
  assert.deepEqual([await notes() - n0, (await st(page)).errors], [1, 0], 'input ripetuto ignorato');
  await page.keyboard.up('f');
  await page.keyboard.type('j');
  assert.deepEqual([await notes() - n0, (await st(page)).pos], [2, 2], 'dopo il rilascio si suona normalmente');

  // ---- modalità pianista: interruttore, spiegazione, preferenza ----
  await pick('prova-lunghe');
  await setBpm(page, 120);                         // minima = 1000 ms, tetto 1500 ms, tenuta valida da 750 ms
  await page.click('#btn-pianist');
  assert.equal(await page.getAttribute('#btn-pianist', 'aria-pressed'), 'true');
  assert.equal(await page.textContent('#mode-note'), 'Per le note lunghe tieni premuto come al pianoforte. Quando scrivi davvero, premi e rilascia.');
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('dieciDita.suona.v1')).pianist), true, 'preferenza ricordata');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'catcher', 'dopo l\'interruttore si scrive subito');
  await page.keyboard.type('f');                   // nota corta: colpo e rilascio come sempre
  assert.equal(await page.evaluate(() => DDSuonaApp.piano.log.filter((e) => e.type === 'note').at(-1).sustain), undefined);
  // Maiusc + lettera, tenuta giusta (900 ms su 1000): suono tenuto, barretta piena oltre il 75%, rilascio morbido al keyup
  await page.keyboard.down('Shift'); await page.keyboard.down('KeyA');
  const lastNote = () => page.evaluate(() => { const e = DDSuonaApp.piano.log.filter((x) => x.type === 'note').at(-1); return { midi: e.midi, sustain: !!e.sustain, dur: +e.dur.toFixed(3) }; });
  assert.deepEqual(await lastNote(), { midi: 62, sustain: true, dur: 1.5 }, 'Maiusc+A: nota tenuta, tetto = durata + 1 battito');
  await page.waitForTimeout(900);
  const fill = await page.evaluate(() => { const c = document.querySelector('#melody .col.holding'); return c && { cls: c.classList.contains('held-ok'), k: parseFloat(/scaleX\(([\d.]+)/.exec(c.querySelector('.dur-fill').style.transform)[1]) }; });
  assert.ok(fill && fill.cls && fill.k >= 0.75, 'la barretta si riempie mentre tieni ' + JSON.stringify(fill));
  await page.keyboard.up('KeyA'); await page.keyboard.up('Shift');
  let holds = await page.evaluate(() => DDSuonaApp.state.holds.map((h) => h.kept));
  assert.deepEqual(holds, [true]);
  assert.equal(await page.evaluate(() => DDSuonaApp.piano.log.at(-1).type), 'release', 'keyup: rilascio della nota tenuta');
  // keyup tardivo: K tenuta oltre il tetto (1500 ms): la nota si spegne da sola, la tenuta conta una volta
  await page.keyboard.type(' ');
  await page.keyboard.down('k');
  await page.waitForTimeout(2000);               // tetto 1500 ms + coda di rilascio
  assert.equal(await page.evaluate(() => DDSuonaApp.piano.pendingSources()), 0, 'al tetto la nota si spegne da sola');
  await page.keyboard.up('k');
  // «è» scritta senza tasto fisico tenuto e ultima «j» premuta e rilasciata subito: due note lunghe non tenute
  await page.keyboard.type(' ');
  await page.keyboard.type('è');
  await page.keyboard.type(' j');
  await page.waitForSelector('#results:not(.hidden)');
  holds = await page.evaluate(() => DDSuonaApp.state.holds.map((h) => h.kept));
  assert.deepEqual(holds, [true, true, false, false]);
  const res = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#res-metrics div')].map((d) => [d.firstChild.textContent, d.lastChild.textContent])));
  assert.equal(res['Note lunghe tenute'], '2 su 4');
  assert.equal(res['Intonazione'], '100%', 'le tenute non toccano la precisione');
  // cambio tasto durante la tenuta (corta), poi pausa durante la tenuta
  await page.click('#btn-again');
  await page.keyboard.type('f');
  await page.keyboard.down('Shift'); await page.keyboard.down('KeyA');
  await page.waitForTimeout(150);
  await page.keyboard.up('Shift');
  await page.keyboard.type(' ');                  // nuovo tasto giusto mentre A è giù: la tenuta finisce qui
  assert.deepEqual(await page.evaluate(() => [DDSuonaApp.state.hold, DDSuonaApp.state.holds.map((h) => h.kept)]), [null, [false]], 'cambio tasto: tenuta corta chiusa');
  await page.keyboard.up('KeyA');
  assert.equal(await page.evaluate(() => DDSuonaApp.state.holds.length), 1, 'il keyup dopo il cambio non conta di nuovo');
  await page.keyboard.down('k');
  await page.waitForTimeout(120);
  await page.keyboard.press('Escape');            // pausa con il tasto ancora giù: la nota si spegne
  await page.waitForTimeout(200);
  assert.deepEqual(await page.evaluate(() => [DDSuonaApp.state.hold, DDSuonaApp.piano.pendingSources(), DDSuonaApp.state.run.paused]), [null, 0, true], 'pausa: tenuta chiusa, audio spento');
  await page.keyboard.up('k');
  await page.click('#btn-resume');
  // cambio brano tenendo l'ultima nota lunga: il giro vecchio si abbandona (niente risultati, ultimo brano = il nuovo)
  await page.keyboard.type(' è ');
  await page.keyboard.down('j');
  assert.ok(await page.isHidden('#results'), 'ultima nota tenuta: i risultati aspettano il rilascio');
  await pick('passi');
  await page.keyboard.up('j');
  await page.waitForTimeout(150);
  const lastSong = () => page.evaluate(() => JSON.parse(localStorage.getItem('dieciDita.suona.v1')).lastSong);
  assert.deepEqual([await page.isHidden('#results'), await lastSong(), await page.textContent('#piece-title')], [true, 'passi', 'Passi di casa'], 'cambio brano sull\'ultima tenuta');
  // Ricomincia sull'ultima tenuta: si riparte da capo, senza risultati
  await pick('prova-lunghe');
  await setBpm(page, 120);
  await page.keyboard.type('fA k è ');
  await page.keyboard.down('j');
  await page.click('#btn-restart');
  await page.keyboard.up('j');
  await page.waitForTimeout(150);
  assert.deepEqual([await page.isHidden('#results'), (await st(page)).pos, await lastSong(), await page.evaluate(() => DDSuonaApp.state.holds.length)], [true, 0, 'prova-lunghe', 0], 'Ricomincia sull\'ultima tenuta');
  // US International: «è» con tasto morto (Backquote) e poi E; si tiene il tasto della lettera
  await page.click('.kb-layout [data-layout="us"]');
  await page.click('#btn-restart');
  await page.keyboard.type('f');
  await page.keyboard.down('Shift'); await page.keyboard.press('KeyA'); await page.keyboard.up('Shift');
  await page.keyboard.type(' k ');
  const before = await page.evaluate(() => DDSuonaApp.state.holds.length);
  await page.evaluate(() => {
    const c = document.getElementById('catcher');
    c.dispatchEvent(new KeyboardEvent('keydown', { key: 'Dead', code: 'Backquote', bubbles: true }));
    c.dispatchEvent(new KeyboardEvent('keyup', { key: 'Dead', code: 'Backquote', bubbles: true }));
    c.dispatchEvent(new KeyboardEvent('keydown', { key: 'è', code: 'KeyE', bubbles: true }));
    c.dispatchEvent(new CompositionEvent('compositionstart', { data: '' }));
    c.dispatchEvent(new CompositionEvent('compositionend', { data: 'è' }));
  });
  assert.deepEqual(await page.evaluate(() => [DDSuonaApp.state.hold && DDSuonaApp.state.hold.code, DDSuonaApp.piano.log.filter((e) => e.type === 'note').at(-1).sustain]), ['KeyE', true], 'tasto morto: tiene la E');
  // doppioni dopo la composizione con la E ancora giù: il primo è il doppione noto, il secondo arriva senza keydown nuovo
  const n2 = await notes();
  await page.evaluate(() => {
    const c = document.getElementById('catcher');
    for (let k = 0; k < 2; k++) { c.value = 'è'; c.dispatchEvent(new InputEvent('input', { data: 'è', inputType: 'insertText' })); }
  });
  assert.deepEqual([await notes() - n2, (await st(page)).errors, (await st(page)).expected], [0, 0, ' '], 'dopo la composizione nessun doppione passa');
  await page.waitForTimeout(800);
  await page.evaluate(() => document.getElementById('catcher').dispatchEvent(new KeyboardEvent('keyup', { key: 'è', code: 'KeyE', bubbles: true })));
  assert.deepEqual(await page.evaluate((k) => DDSuonaApp.state.holds.slice(k).map((h) => h.kept), before), [true]);
  await page.keyboard.type(' j');
  await page.waitForSelector('#results:not(.hidden)');
  await page.waitForTimeout(700);
  assert.equal(await page.evaluate(() => DDSuonaApp.piano.pendingSources()), 0, 'nessun residuo audio a fine giro');
  assert.equal(await page.evaluate(() => DDSuonaApp.piano.log.filter((e) => Object.getOwnPropertyDescriptor(e, 'voice')).length), 0, 'il registro non trattiene nodi audio');
  await shot(page, 'suona-50-pianista');
  await page.click('.kb-layout [data-layout="it"]');
  await page.click('#btn-again');
  await page.click('#btn-pianist');
  assert.equal(await page.getAttribute('#btn-pianist', 'aria-pressed'), 'false');

  // ---- testo della canzone ----
  await pick('passi');
  assert.equal(await page.getAttribute('#btn-lyrics', 'aria-disabled'), 'true', 'brano senza testo: interruttore spento');
  await page.click('#btn-lyrics', { force: true });   // aria-disabled: si può toccare e dice il perché
  assert.match(await page.textContent('#mode-note'), /non disponibile, brano strumentale/);
  assert.equal(await page.getAttribute('#btn-lyrics', 'aria-pressed'), 'false');
  await pick('fra-martino');
  assert.equal(await page.getAttribute('#btn-lyrics', 'aria-disabled'), null);
  await page.click('#btn-lyrics');
  assert.equal(await page.getAttribute('#btn-lyrics', 'aria-pressed'), 'true');
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('dieciDita.suona.v1')).lyrics), true);
  // preferenza accesa su un brano senza testo: il pulsante non disponibile non cambia né preferenza né giro
  await pick('passi');
  await page.keyboard.type('fj');
  await page.click('#btn-lyrics', { force: true });
  await page.focus('#btn-lyrics'); await page.keyboard.press('Enter');
  assert.deepEqual([(await st(page)).pos, await page.evaluate(() => JSON.parse(localStorage.getItem('dieciDita.suona.v1')).lyrics), await page.getAttribute('#btn-lyrics', 'aria-pressed')], [2, true, 'false'], 'pulsante non disponibile: nulla cambia');
  assert.match(await page.textContent('#mode-note'), /non disponibile/);
  await pick('fra-martino');
  assert.equal(await page.evaluate(() => DDSuonaApp.state.run.lyrics), true, 'si torna al testo sul brano che lo ha');
  const lyr = await page.evaluate(() => ({ first: DDSuonaApp.state.run.piece.phrases[0].text, cols: document.querySelectorAll('#melody .col').length, lyr: document.querySelectorAll('#melody .col.lyr').length,
    credit: document.getElementById('lyrics-credit').textContent, colors: [...document.querySelectorAll('#melody .col.lyr .l')].slice(0, 4).map((l) => [l.textContent, l.dataset.finger]) }));
  assert.equal(lyr.first, "Fra' Martino campanaro");
  assert.ok(lyr.cols === lyr.lyr && lyr.cols === 32, 'una colonna per nota, la sillaba dentro ' + lyr.cols);
  assert.match(lyr.credit, /^Testo di «/, 'fonte del testo nei crediti');
  assert.deepEqual(lyr.colors.map((x) => x[1]), ['li', 'li', 'lp', 'rp'], 'ogni lettera col colore del suo dito (F con Maiusc: indice sinistro)');
  await assertAligned(page, 'testo a riposo', { letter: false });
  n0 = await notes();
  const sounded = [];
  for (const ch of "Fra' Ma") {
    const before2 = await notes();
    await page.keyboard.type(ch);
    if (await notes() > before2) sounded.push(ch);
  }
  assert.deepEqual(sounded, ['F', 'M'], 'suona solo la prima lettera di ogni sillaba');
  const logs = await page.evaluate(() => DDSuonaApp.state.follow.log.length);
  await page.keyboard.type('x');                  // errore sulla «r» muta di «Mar»: non avanza, nessuna nota, nessuna scadenza nuova
  assert.deepEqual([(await st(page)).errors, (await st(page)).expected, await notes() - n0, await page.evaluate(() => DDSuonaApp.state.follow.log.length)], [1, 'r', 2, logs]);
  await page.keyboard.type('r');
  assert.deepEqual([(await st(page)).expected, await notes() - n0], ['t', 2], 'la «r» giusta: in silenzio');
  const cur = await page.evaluate(() => [...document.querySelectorAll('#melody .col.current .l')].map((l) => l.className.replace(/\s+/g, ' ')));
  assert.deepEqual(cur, ['l attack now', 'l']);
  await page.keyboard.type('t');
  const curL = await page.evaluate(() => document.querySelector('#melody .col.current .l.now').textContent);
  assert.equal(curL, 'i');
  await shot(page, 'suona-51-testo');
  // scorrimento spento: finita la sillaba muta la striscia passa alla prossima (la M sulla linea prima di premerla)
  await page.click('#btn-scroll');
  await page.click('#btn-restart');
  await page.keyboard.type("Fra' ");
  await page.waitForTimeout(600);
  const mAt = await page.evaluate(() => {
    const l = document.querySelector('#melody .col.current .l.attack').getBoundingClientRect(), h = document.querySelector('.hitline').getBoundingClientRect();
    return Math.round(l.left + l.width / 2 - (h.left + h.width / 2));
  });
  assert.equal((await st(page)).expected, 'M');
  assert.ok(Math.abs(mAt) <= 4, `scorrimento spento: la M è sulla linea prima di premerla (${mAt} px)`);
  await page.click('#btn-scroll');
  // ascolto: suona la melodia (una nota per sillaba), il segno passa di sillaba in sillaba
  await page.click('#btn-restart');
  const m0 = await page.evaluate(() => DDSuonaApp.piano.log.length);
  await setBpm(page, 200);
  await page.click('#btn-listen');
  await page.waitForFunction(() => !DDSuonaApp.state.preview, null, { timeout: 30000 });
  const heard = await page.evaluate((m) => DDSuonaApp.piano.log.slice(m).filter((e) => e.type === 'note').length, m0);
  assert.equal(heard, 32, 'ascolto: le 32 note della melodia');
  // giro intero, poi riepilogo coerente e ripasso che torna alle parole generate
  await page.click('#btn-restart');
  await page.keyboard.type(await page.evaluate(() => DDSuonaApp.state.run.piece.phrases.map((p) => p.text).join('')));
  await page.waitForSelector('#results:not(.hidden)');
  assert.match(await page.textContent('#res-title'), /testo della canzone/);
  assert.ok(await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('dieciDita.suona.v1')).songs).includes('fra-martino~testo')), 'record del testo a parte');
  const card = await page.textContent('.song[data-song="fra-martino"] .s-progress');
  assert.match(card, /^Note: non ancora suonato per intero · Testo: migliore 100% · .*1 giro/, 'scheda: il testo ha la sua riga, senza sommare ' + card);
  await page.click('#btn-target');
  assert.deepEqual(await page.evaluate(() => [DDSuonaApp.state.run.lyrics, document.querySelectorAll('#melody .col.lyr').length]), [false, 0], 'ripasso mirato: parole generate');
  await page.click('#btn-lyrics');               // spento
  await page.click('#btn-lyrics');               // riacceso: si torna al testo
  assert.equal(await page.evaluate(() => DDSuonaApp.state.run.lyrics), true);
  await page.click('#btn-lyrics');
  assert.deepEqual(errors, []);
  await page.close();
  fixtureModes = false;
  console.log('ripetizioni, pianista, testo della canzone: ok');
}

// ====================== 1920x1080: colonna allineata, tutto in vista, passaggio veloce ======================
{
  const { page, errors } = await open({ width: 1920, height: 1080 });
  await assertAligned(page, '1920 a riposo');
  const vis = await page.evaluate(() => ({ kb: document.getElementById('keyboard').getBoundingClientRect().bottom, vh: innerHeight }));
  assert.ok(vis.kb <= vis.vh, '1920: tastiera in vista ' + JSON.stringify(vis));
  await page.click('#btn-songs');
  await page.click('.song[data-song="per-elisa"]');
  // semicrome fitte ma leggibili, crome puntate tre volte più larghe; scorrimento che aspetta sulla nota
  const g = await page.evaluate(() => { const L = [...document.querySelectorAll('#melody .col')].map((c) => parseFloat(c.style.left)); return L.slice(1, 10).map((x, k) => Math.round((x - L[k]) * 10) / 10); });
  assert.ok(Math.abs(g[8] - 3 * g[0]) < 1 && g[0] >= 36, 'Per Elisa: semicroma leggibile, croma puntata = tre semicrome ' + JSON.stringify(g));
  for (let k = 0; k < 4; k++) await page.keyboard.type((await st(page)).expected);
  await page.waitForFunction(() => DDSuonaApp.state.follow.due, null, { timeout: 3000 });
  await page.waitForTimeout(200);
  await assertAligned(page, '1920 dopo lo scorrimento');
  assert.deepEqual(errors, []);
  await page.close();
  console.log('1920: colonna allineata e passaggi veloci: ok');
}

await browser.close();
server.close();
console.log('e2e suona: tutto ok');
