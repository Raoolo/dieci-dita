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
import DITA from '../js/dita.js';   // colori delle dita: unica tabella

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shots = process.env.SHOTS || '';
const audioDir = process.env.AUDIO_DIR || '';
const D = createRequire(import.meta.url)('../js/suona/core.js');
// ONLY=palchi,mobile esegue solo quei blocchi (etichette dei blocchi sotto); senza, tutti
const ONLY = (process.env.ONLY || '').split(',').filter(Boolean);
const skipBlock = (name) => ONLY.length > 0 && !ONLY.includes(name);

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
  // nota lunga con respiro (4 battiti di cui 1 di respiro): in modalità pianista la tenuta si ferma a 3
  S.push({ id: 'prova-respiro', title: 'Prova respiro', composer: 'Test', style: 'pop', bpm: 120, level: 1, focus: 'respiro',
    beatsPerBar: 4, pickup: 0, phrases: [{ text: 'fj', notes: [{ midi: 60, beats: 4, rest: 1 }, { midi: 62, beats: 1 }] }] });
  // traguardo pianista: quattro note lunghe (2 battiti a 120 = 1 s), tutte su tasti fisici
  S.push({ id: 'prova-tenute', title: 'Prova tenute', composer: 'Test', style: 'pop', bpm: 120, level: 1, focus: 'note lunghe',
    beatsPerBar: 4, pickup: 0, phrases: [{ text: 'fjfj', notes: [60, 62, 64, 65].map((midi) => ({ midi, beats: 2 })) }] });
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
// qui la tastiera piatta (2D) come prima: le mani 3D dentro Suona hanno il loro e2e (tests/e2e-suona3d.mjs)
// i blocchi storici provano il «Tempo fisso» (percentuale scelta); quelli di «Segue te» mettono tempoForce = null
let tempoForce = 'fisso';
// e l'ascolto «al mio tempo» (il tempo scelto); i blocchi nuovi provano l'ascolto al tempo del brano
let listenForce = 'mio';
// e il pannello Impostazioni aperto (i blocchi storici usano i suoi comandi); il blocco «schermo» prova il predefinito chiuso
let settingsForce = 'open';
// DD_DETECT_OFF: Playwright scrive come una tastiera US (« ; » arriva dal tasto a destra della L), quindi la proposta
// della disposizione comparirebbe a ogni punto e virgola; la prova tests/e2e-formati.mjs
const force2d = (target) => target.addInitScript(([t, l, st]) => { window.DD_HANDS_FORCE = '2d'; window.DD_DETECT_OFF = true; if (t) window.DD_TEMPO_FORCE = t; if (l) window.DD_LISTEN_FORCE = l; if (st) window.DD_SETTINGS_FORCE = st; }, [tempoForce, listenForce, settingsForce]);
const rawNewPage = browser.newPage.bind(browser), rawNewContext = browser.newContext.bind(browser);
browser.newPage = async (o) => { const p = await rawNewPage(o); await force2d(p); return p; };
browser.newContext = async (o) => { const c = await rawNewContext(o); await force2d(c); return c; };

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
/** Tempo in percentuale del brano, dal campo numerico. */
async function setPct(page, v) { await page.fill('#pct', String(v)); await page.press('#pct', 'Enter'); }
/** Tempo in battiti al minuto: la percentuale del brano aperto che li dà (il campo accetta i decimali). */
async function setBpm(page, v) {
  const songBpm = await page.evaluate(() => DDSuonaApp.state.song.bpm);
  await setPct(page, (v / songBpm) * 100);
  assert.equal(await page.evaluate(() => DDSuonaApp.state.bpm), Math.max(v, await page.evaluate(() => DDSuona.minBpm(DDSuonaApp.state.song))), `tempo ${v}`);
}
/** Apre un brano dal catalogo (vista «Tutti i brani») e, se dato, ne fissa il tempo in percentuale. */
async function useSong(page, id, pct = null) {
  await page.click('#btn-songs');
  await page.waitForSelector('#catalog:not(.hidden)');
  if (await page.$eval('#cat-filters [data-genre=""]', (b) => b.getAttribute('aria-checked') !== 'true')) await page.click('#cat-filters [data-genre=""]');
  await page.click(`#cat-groups [data-song="${id}"]`);
  await page.waitForSelector('#play:not(.hidden)');
  assert.equal(await page.evaluate(() => DDSuonaApp.state.song.id), id);
  if (pct !== null) await setPct(page, pct);
}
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
desktop: {
  if (skipBlock('desktop')) break desktop;
  const { page, errors, remote } = await open({ width: 1366, height: 768 });
  // campioni veri: quattro file locali serviti e decodificati
  const samples = await page.evaluate(() => Object.fromEntries(Object.entries(DDSuonaApp.piano.buffers).map(([k, b]) => [k, +b.duration.toFixed(2)])));
  assert.deepEqual(Object.keys(samples).sort(), ['C4', 'Ds4', 'Fs3', 'Fs4']);
  for (const [k, d] of Object.entries(samples)) assert.ok(d > 1, `${k} dura ${d}s`);
  for (const n of ['Fs3', 'C4', 'Ds4', 'Fs4']) assert.ok(served.some(([p, s]) => p === `/samples/${n}.mp3` && s === 200), `servito ${n}`);
  assert.match(await page.textContent('#piano-state'), /Pianoforte pronto/);
  // prima visita: Passi di casa (il più facile) al tempo consigliato, scritto in chiaro con le parole al minuto
  const passi = D.songById('passi');
  const rec = D.recommendedPct(passi);
  assert.equal(await page.textContent('#piece-title'), 'Passi di casa');
  assert.deepEqual(await page.evaluate(() => [DDSuonaApp.state.pct, DDSuonaApp.state.bpm, document.body.dataset.stage]), [rec, D.bpmForPct(passi, rec), 'classica']);
  assert.equal(await page.inputValue('#pct'), String(rec));
  // Passi di casa (solo semiminime) si parte dal tempo del brano: niente «Consigliato», un solo segno del 100%
  assert.equal(rec, 100);
  assert.equal(await page.$eval('#preset-rec', (e) => e.classList.contains('hidden')), true);
  assert.equal(await page.textContent('#preset-goal'), 'Brano originale 100%');
  assert.equal(await page.getAttribute('#preset-goal', 'aria-pressed'), 'true');
  // barra: una frase sola; battiti e parole al minuto solo nel dettaglio del pannello
  assert.equal(await page.textContent('#tempo-label'), 'Tempo fisso:');
  assert.equal((await page.innerText('.tempo-now')).replace(/\s+/g, ' ').trim(), 'Tempo fisso: % del brano', 'barra: una frase sola, niente battiti');
  assert.equal(await page.inputValue('#pct-range'), '100');
  assert.equal(await page.textContent('#tempo-read'), `${Math.round(D.wpmAt(passi, D.bpmForPct(passi, rec)))} parole al minuto · ${D.bpmForPct(passi, rec)} battiti al minuto.`);
  // due misure accanto al titolo: tasti (livello) e velocità (parole al minuto al tempo del brano)
  assert.match(await page.textContent('#piece-meta'), /Classica.*Tasti\s+1 di 7.*Velocità\s+10 parole\/min/);
  // il sito pubblico è solo Suona: intestazione «Dieci dita · Suona», nessun link alle pagine vecchie (crediti compresi)
  assert.deepEqual(await page.$$eval('.site-nav a', (as) => as.map((a) => [a.textContent, a.getAttribute('href'), a.getAttribute('aria-current')])),
    [['Suona', 'suona.html', 'page'], ['Scorciatoie', 'scorciatoie.html', null]]);
  assert.equal(await page.getAttribute('.site-brand', 'href'), 'suona.html');
  assert.deepEqual(await page.$$eval('a[href]', (as) => as.map((a) => a.getAttribute('href')).filter((h) => /index\.html|lab\.html|prova=1/.test(h))), [], 'nessun link a index.html, lab.html o ?prova=1');
  await shot(page, 'suona-00-prima-visita');
  // il resto del blocco usa l'Inno alla gioia al tempo di Beethoven (100%)
  await useSong(page, 'ode', 100);
  assert.equal(await page.textContent('#piece-title'), 'Inno alla gioia');
  assert.equal((await page.$$('#phrases li')).length, 4);
  assert.equal((await page.$$('#melody .col')).length, 62, 'brano intero: una sola striscia con tutte le note');
  assert.equal(await page.$eval('#melody .col.current .ch', (e) => e.textContent), 'f');
  // tempo: 100% scelto a mano = 160 per l'Inno alla gioia (il consigliato è più lento)
  assert.deepEqual(await page.evaluate(() => [DDSuonaApp.state.bpm, DDSuonaApp.state.pct, document.getElementById('preset-goal').getAttribute('aria-pressed'), document.getElementById('preset-rec').getAttribute('aria-pressed')]), [160, 100, 'true', 'false']);
  // ogni lettera ha il colore (scuro, leggibile) del dito che la suona, anche quelle che devono ancora venire
  const inks = await page.evaluate(() => [...document.querySelectorAll('#melody .col')].slice(0, 6).map((c) => [c.querySelector('.ch').textContent, c.dataset.finger, getComputedStyle(c.querySelector('.ch')).color]));
  assert.deepEqual(inks.map((x) => x[1]), ['li', 'ri', 'th', 'rr', 'lp', 'th']);
  const rgb = (h) => `rgb(${[1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)).join(', ')})`;
  assert.equal(inks[0][2], rgb(DITA.TEXT.li), 'F: indice sinistro, arancio della mano sinistra (più scuro)');
  assert.equal(inks[1][2], rgb(DITA.TEXT.ri), 'J: indice destro, stesso arancio nella tonalità della destra');
  assert.equal(inks[3][2], rgb(DITA.TEXT.rr), 'L: anulare destro in blu');
  assert.equal(inks[4][2], rgb(DITA.TEXT.lp), 'A: mignolo sinistro in viola');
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
    const letters = R(document.querySelector('#melody .col .ch')), pb = R(document.getElementById('picto')), ctl = R(document.getElementById('keyboard'));
    const cue = document.querySelector('#melody .col.current .cue'), cur = R(document.querySelector('#melody .col.current .ch'));
    return { below: pb.top >= letters.bottom - 1, beforeControls: pb.bottom <= ctl.top, width: pb.width,
      cueFinger: cue && cue.dataset.finger, cueUnder: cue ? R(cue).top - cur.bottom : null, cueBg: cue && getComputedStyle(cue).backgroundColor,
      active: document.querySelector('.picto .hand.active') && document.querySelector('.picto .hand.active').classList.contains('left'),
      label: document.getElementById('finger').dataset.finger };
  });
  assert.ok(near.below && near.beforeControls, 'mani tra il testo e la tastiera, nello stesso riquadro ' + JSON.stringify(near));
  assert.ok(near.width >= 150, `mani grandi abbastanza (${near.width}px)`);
  assert.deepEqual([near.cueFinger, near.label, near.active, near.cueBg], ['li', 'li', true, rgb(DITA.FILL.li)], 'segno, etichetta e mano attiva: indice sinistro');
  assert.ok(near.cueUnder >= 0 && near.cueUnder < 16, 'segno subito sotto la lettera ' + near.cueUnder);
  // crediti completi, generati dal catalogo: ogni brano compare
  const credits = await page.textContent('#credits-songs');
  // gli studi del percorso (melodie originali) sono detti in una voce sola
  assert.match(credits, /e gli studi del percorso \(11\)/);
  for (const g of D.catalog().filter((x) => !/^studio-/.test(x.id))) assert.ok(credits.includes(`«${g.title.replace(/\s*\((completo|completa|prima parte|canone|finale)\)$/i, '')}»`), `crediti: ${g.title}`);
  assert.ok(geo.melodyTop >= 0 && geo.spaceBottom <= geo.vh, `1366x768: testo, mani e tastiera in vista (spazio a ${geo.spaceBottom}px)`);
  assert.equal(geo.dot, 0, 'a riposo nessun indicatore sui tasti');
  assert.equal(geo.colored, 1, 'un solo dito colorato: quello della prossima lettera');
  assert.equal(await page.textContent('#finger'), '«f»: indice sinistro');
  await shot(page, 'suona-01-inizio');
  await assertAligned(page, '1366 a riposo');
  // gioco normale: lettere a passo regolare (leggibili), la durata sta nella barretta sotto la lettera
  const spacing = () => page.evaluate(() => {
    const cols = [...document.querySelectorAll('#melody .col[data-phrase="2"]')];
    const L = cols.map((c) => parseFloat(c.style.left)), W = cols.map((c) => c.querySelector('.dur').getBoundingClientRect().width);
    return { gaps: L.slice(1).map((x, k) => x - L[k]), W };
  });
  const even = await spacing();
  assert.ok(even.gaps.every((g) => Math.abs(g - even.gaps[0]) < 0.5), 'passo regolare: stessa distanza tra tutte le lettere ' + JSON.stringify(even.gaps));
  assert.ok(even.W[16] > even.W[0] && even.W[0] > even.W[5], 'barrette: minima più lunga della semiminima, croma più corta ' + JSON.stringify(even.W));
  // modalità pianista (più difficile, fedele allo spartito): distanze proporzionali alle durate scritte
  await page.click('#btn-pianist');
  const sp = await spacing();
  const beats3 = [1, 1, 1, 1, 1, 0.5, 0.5, 1, 1, 1, 0.5, 0.5, 1, 1, 1, 1, 2];
  const unit = sp.gaps[0];
  sp.gaps.forEach((g, k) => assert.ok(Math.abs(g - beats3[k] * unit) < 1, `frase 3, nota ${k + 1}: distanza ${g} per ${beats3[k]} battiti (unità ${unit})`));
  assert.ok(sp.gaps[5] >= 30, `anche le crome restano leggibili (${sp.gaps[5]}px)`);
  assert.ok(Math.abs(sp.W[16] - sp.W[0] - unit) < 1.5 && sp.W[5] < sp.W[0], 'barrette lunghe quanto la nota: minima più lunga, croma più corta ' + JSON.stringify(sp.W));
  await page.click('#btn-pianist');
  await assertAligned(page, 'di nuovo a passo regolare');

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
    nextBg: getComputedStyle(document.querySelector('.key.is-next')).getPropertyValue('--fc').trim(),
    nextRing: getComputedStyle(document.querySelector('.key.is-next .cap')).boxShadow.includes('rgb(255, 255, 255)'),
    label: document.getElementById('finger').textContent,
  }));
  assert.deepEqual(sug, { up: ['lm'], colored: 1, next: ['e'], nextBg: DITA.FILL.lm, nextRing: true, label: '«e»: medio sinistro' }, 'dito, tasto e nome coerenti a riposo');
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
  assert.equal(await page.textContent('#btn-advice'), 'Giro mirato sulla «r»', 'il pulsante grande propone il ripasso della lettera più sbagliata');
  assert.notEqual(await page.inputValue('#review-letter'), 'r', 'il menu del ripasso parte da un\'altra lettera');
  assert.match(await page.textContent('#res-verdict'), /^Intonazione \d+,\d%: con \d stonatur[ae] in meno saresti al 95%\.$/, 'verdetto: quanto manca al 95%');
  assert.equal(await page.evaluate(() => DDSuonaApp.state.played.length), 62, 'primo giro: 62 note, una per carattere giusto');
  await shot(page, 'suona-05-completato');

  // ---- giro mirato: stessa melodia, parole piene di «r», confronto chiaro ----
  await page.click('#btn-advice');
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

  assert.deepEqual(await page.evaluate(() => Object.keys(localStorage).filter((k) => k !== 'dieciDita.suona.v2')), [], 'solo la chiave dei progressi di Suona');
  assert.deepEqual(remote, [], 'nessuna richiesta fuori dal server locale');
  assert.deepEqual(errors, []);
  await page.close();
  console.log('desktop: ok');
}

// ====================== Frasi, tempo libero e guida del ritmo ======================
frasi: {
  if (skipBlock('frasi')) break frasi;
  const { page, errors } = await open({ width: 1366, height: 768 });
  const R = (sel) => page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return [r.top + scrollY, r.height, r.left, r.width].map((x) => Math.round(x)); }, sel);
  await useSong(page, 'ode', 100);
  const layout = async () => ({ melody: await R('#score'), guide: await R('.guide'), picto: await R('#picto'), controls: await R('.controls'), kb: await R('#keyboard') });
  const base = await layout();
  const sameLayout = async (when) => assert.deepEqual(await layout(), base, `nessun salto del layout: ${when}`);
  await page.keyboard.type('fj l');
  await sameLayout('mentre si scrive');

  // ---- dopo un clic su un comando si torna a scrivere: Spazio e lettere suonano, non ripremono il pulsante ----
  await page.click('#pct-up');
  assert.deepEqual(await page.evaluate(() => [DDSuonaApp.state.bpm, document.getElementById('pct').value]), [168, '105']);
  let p0 = (await st(page)).pos;
  await page.keyboard.type('a');
  await page.keyboard.type(' ');
  assert.equal((await st(page)).pos, p0 + 2, 'dopo + la lettera e lo Spazio suonano');
  assert.equal(await page.evaluate(() => DDSuonaApp.state.bpm), 168, 'lo Spazio non ripreme +');
  for (const sel of ['#preset-rec', '#btn-scroll', '#btn-scroll', '#pct-down']) {
    await page.click(sel);
    p0 = (await st(page)).pos;
    await page.keyboard.type((await st(page)).expected);
    assert.equal((await st(page)).pos, p0 + 1, `dopo il clic su ${sel} si scrive subito`);
  }
  assert.deepEqual(await page.evaluate(() => [DDSuonaApp.state.pct, DDSuonaApp.state.bpm]), [50, 80], 'consigliato 55%, poi un passo del 5% più lento');
  // con la tastiera il fuoco resta sul comando
  await page.focus('#pct-up');
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => [DDSuonaApp.state.bpm, document.activeElement.id].join()), '88,pct-up');
  await page.keyboard.press('Space');
  assert.equal(await page.evaluate(() => DDSuonaApp.state.bpm), 96, 'Spazio su un comando a fuoco lo preme');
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

  // ---- tempo: consigliato e traguardo a un clic, percentuali intermedie, limiti ----
  await page.click('#preset-rec');
  assert.deepEqual([await page.inputValue('#pct'), await page.textContent('#tempo-read')], ['55', '17 parole al minuto · 88 battiti al minuto.']);
  assert.match(await status(page), /Tempo fisso: 55% del brano, la velocità consigliata per iniziare\. Il brano originale è il 100%\./);
  await page.click('#preset-goal');
  assert.equal(await page.evaluate(() => DDSuonaApp.state.bpm), 160);
  assert.match(await status(page), /Tempo fisso: 100%, la velocità del brano originale\./);
  // cursore del pannello: stessi limiti del campo, passo 1%, frecce del 5%, segni sotto il punto giusto; al rilascio cambia il tempo
  const rg = await page.evaluate(() => { const r = document.getElementById('pct-range'), at = (id) => document.getElementById(id).style.getPropertyValue('--at');
    return { min: r.min, max: r.max, step: r.step, value: r.value, rec: at('preset-rec'), goal: at('preset-goal') }; });
  assert.deepEqual(rg, { min: '31', max: '125', step: '1', value: '100',
    rec: `${((55 - Number(rg.min)) / (125 - Number(rg.min)) * 100).toFixed(1)}%`, goal: `${((100 - Number(rg.min)) / (125 - Number(rg.min)) * 100).toFixed(1)}%` });
  await page.focus('#pct-range');
  await page.keyboard.press('ArrowLeft');
  assert.deepEqual(await page.evaluate(() => [DDSuonaApp.state.pct, document.getElementById('pct-range').getAttribute('aria-valuetext'), document.getElementById('pct').value]), [95, '95% del brano', '95']);
  await page.click('#preset-goal');
  await setPct(page, 45);
  assert.equal(await page.evaluate(() => DDSuonaApp.state.bpm), 72);
  assert.deepEqual(await page.$$eval('.presets button', (bs) => bs.map((b) => b.getAttribute('aria-pressed'))), ['false', 'false'], 'tempo intermedio: né consigliato né brano originale');
  await page.click('#pct-up');
  assert.deepEqual(await page.evaluate(() => [DDSuonaApp.state.pct, DDSuonaApp.state.bpm]), [50, 80]);
  await setPct(page, 500);
  assert.equal(await page.evaluate(() => DDSuonaApp.state.bpm), D.BPM_MAX);
  assert.equal(await page.inputValue('#pct'), String(Math.round(D.BPM_MAX / 160 * 100)));
  await page.fill('#pct', ''); await page.press('#pct', 'Enter');
  assert.equal(await page.evaluate(() => DDSuonaApp.state.bpm), D.BPM_MAX, 'campo vuoto: resta il tempo di prima');
  // minimo del brano in note al secondo: l'Inno non scende sotto 50 battiti (0,8 note al secondo)
  await setPct(page, 10);
  assert.equal(await page.evaluate(() => DDSuonaApp.state.bpm), D.minBpm(D.songById('ode')));
  assert.match(await page.textContent('#tempo-read'), /^Chiesto 10%, si suona al \d+%: /);
  assert.equal(await page.textContent('#tl-fix-note'), ' (chiesto 10%)', 'anche nella barra');
  assert.equal(await page.isDisabled('#pct-down'), true, 'al minimo il meno è spento');
  // campo e cursore mostrano lo stesso valore effettivo, dentro i loro limiti
  const lim = () => page.evaluate(() => { const r = document.getElementById('pct-range'), f = document.getElementById('pct');
    return [r.value, r.getAttribute('aria-valuetext'), f.value, f.min, f.max, r.min, r.max]; });
  assert.deepEqual(await lim(), ['31', '31% del brano', '31', '31', '125', '31', '125'], 'minimo: campo e cursore coerenti');
  await page.focus('#pct-range');
  await page.keyboard.press('ArrowRight');
  assert.deepEqual((await lim()).slice(0, 3), ['35', '35% del brano', '35'], 'freccia dal minimo: 35%');
  await setPct(page, 97);
  assert.deepEqual((await lim()).slice(0, 3), ['97', '97% del brano', '97'], 'il cursore non arrotonda ai multipli di 5');
  await page.focus('#pct-range');
  await page.keyboard.press('ArrowLeft');
  assert.deepEqual((await lim()).slice(0, 3), ['95', '95% del brano', '95'], 'freccia dopo un valore scritto: passo del 5% da lì');
  await setPct(page, 500);
  assert.deepEqual((await lim()).slice(0, 3), ['125', '125% del brano', '125'], 'massimo: 200 battiti');
  await page.focus('#pct-range');
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.evaluate(() => DDSuonaApp.state.bpm), D.BPM_MAX);
  await setPct(page, 45);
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
  assert.deepEqual(await page.evaluate(() => Object.keys(localStorage).filter((k) => k !== 'dieciDita.suona.v2')), [], 'solo la chiave dei progressi di Suona');
  assert.deepEqual(errors, []);
  await page.close();
  console.log('frasi, tempo e scorrimento: ok');
}

// ====================== Catalogo: tutti i brani, scelta, ascolto, digitazione, ripasso, render ======================
catalogo: {
  if (skipBlock('catalogo')) break catalogo;
  const { page, errors, remote } = await open({ width: 1366, height: 768 });
  const songs = D.catalog();
  assert.ok(songs.length >= 6, 'catalogo caricato nella pagina');
  assert.deepEqual(await page.evaluate(() => DDSuona.catalog().map((g) => g.id)), songs.map((g) => g.id));
  // nessuna schermata obbligatoria: si scrive subito su Passi di casa
  assert.equal(await page.isVisible('#catalog'), false);
  await page.keyboard.type('f');
  assert.equal((await st(page)).pos, 1);
  // catalogo: vista a tutta altezza al posto del leggio, percorso in tre gruppi, filtri per genere; niente pannello che scorre dentro
  await page.click('#btn-songs');
  assert.equal(await page.getAttribute('#btn-songs', 'aria-expanded'), 'true');
  assert.deepEqual(await page.evaluate(() => [document.body.dataset.view, document.getElementById('play').classList.contains('hidden'), document.activeElement.id]), ['catalog', true, 'cat-title']);
  assert.equal((await st(page)).paused, true, 'aprire il catalogo mette in pausa il giro iniziato');
  const cat = await page.evaluate(() => [...document.querySelectorAll('.cat-group')].map((sec) => ({ group: sec.dataset.group, title: sec.querySelector('h2').textContent,
    cards: [...sec.querySelectorAll('[data-song]')].map((b) => ({ id: b.dataset.song, stage: b.dataset.stage, text: b.textContent.replace(/\s+/g, ' '), label: b.getAttribute('aria-label'), cur: b.getAttribute('aria-current') })) })));
  assert.deepEqual(cat.map((g) => [g.group, g.title]), [['percorso', 'Percorso'], ['inizio', 'Per cominciare'], ['note', 'Melodie note'], ['sfide', 'Sfide']]);
  for (const g of cat) assert.deepEqual(g.cards.map((c) => c.id), D.catalogGroup(g.group).map((x) => x.id), `gruppo ${g.group} nell'ordine del percorso`);
  assert.equal(cat[0].cards[0].id, 'passi', 'il percorso comincia da Passi di casa');
  // percorso in cima: 18 tappe nell'ordine, lettere nuove o ripasso, stato dai progressi (prima visita: consigliata la prima)
  const tappe = await page.$$eval('#cat-groups [data-group="percorso"] [data-song]', (bs) => bs.map((b) => ({ id: b.dataset.song, n: b.dataset.stageN,
    stage: b.querySelector('.s-stage').textContent.replace(/\s+/g, ' '), status: b.querySelector('.s-status').dataset.status, label: b.getAttribute('aria-label') })));
  assert.deepEqual(tappe.map((x) => x.id), D.pathStages().map((x) => x.id));
  assert.deepEqual(tappe.map((x) => x.status), ['consigliato', ...Array(tappe.length - 1).fill('da fare')]);
  assert.match(tappe[0].stage, /^Tappa 1 ?nuove: ?fjdk$/);
  assert.match(tappe.find((x) => x.id === 'studio-ro').stage, /Tappa 7 ?nuove: ?ro/);
  assert.match(tappe.find((x) => x.id === 'brilla').stage, /canzone di ripasso/);
  assert.match(tappe[1].label, /^Tappa 2 del percorso, lettere nuove a l, da fare\. Studio: A e L/);
  assert.equal(await page.$$eval('#cat-groups [data-group="inizio"] [data-song]', (bs) => bs.map((b) => b.dataset.song).join()), 'ode', 'le tappe non si ripetono negli altri gruppi');
  for (const c of cat.flatMap((g) => g.cards)) {
    const g = D.songById(c.id);
    const w = Math.round(D.wpmAt(g, g.bpm)), rec = D.recommendedPct(g);
    assert.equal(c.stage, D.genreOf(g).stage, c.id + ': segno del genere');
    assert.ok(c.text.includes(g.title) && c.text.includes(`Tasti ${g.level} di ${D.maxLevel()}`) && c.text.includes(`Velocità ${w} parole/min`), c.text);
    assert.ok(c.text.includes(rec < 100 ? `Si parte dal ${rec}%` : 'Si parte dal tempo del brano'), c.text);
    assert.match(c.label, new RegExp(`livello ${g.level} di ${D.maxLevel()}.*Velocità: ${w} parole al minuto.*si parte dal ${rec}%`));
  }
  assert.equal(cat[0].cards.find((c) => c.id === 'passi').cur, 'true', 'segnato il brano aperto');
  // il catalogo intero si scorre con la pagina, nessun riquadro che taglia i brani
  const clip = await page.evaluate(() => { const el = document.getElementById('cat-groups'); const cs = getComputedStyle(el); return [cs.overflowY, el.scrollHeight - el.clientHeight]; });
  assert.deepEqual(clip, ['visible', 0], 'nessuno scorrimento interno nascosto');
  await shot(page, 'suona-12-catalogo');
  // filtro Elettronica: solo i brani elettronici, tutti in vista; frecce per cambiare filtro
  await page.click('#cat-filters [data-genre="elettronica"]');
  const el = await page.$$eval('#cat-groups [data-song]', (bs) => bs.map((b) => [b.dataset.song, b.dataset.stage]));
  assert.deepEqual(el.map((x) => x[0]).sort(), D.catalog().filter((g) => g.style === 'elettronica').map((g) => g.id).sort());
  assert.ok(el.length >= 5 && el.every((x) => x[1] === 'elettronica'), 'solo elettronica, Impulso e Conto alla rovescia compresi');
  assert.equal(await page.getAttribute('#cat-filters [data-genre="elettronica"]', 'aria-checked'), 'true');
  const inView = await page.$$eval('#cat-groups [data-song]', (bs) => bs.every((b) => b.getBoundingClientRect().bottom <= innerHeight + 2000));
  assert.ok(inView);
  await shot(page, 'suona-12b-catalogo-elettronica');
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.evaluate(() => document.activeElement.dataset.genre), 'popolare italiana', 'freccia: filtro successivo');
  assert.ok((await page.$$eval('#cat-groups [data-song]', (bs) => bs.map((b) => b.dataset.stage))).every((x) => x === 'popolare'));
  await page.click('#cat-filters [data-genre=""]');
  // Esc chiude il catalogo e torna al leggio, in pausa (il giro era iniziato)
  await page.keyboard.press('Escape');
  assert.deepEqual(await page.evaluate(() => [document.body.dataset.view, document.getElementById('catalog').classList.contains('hidden')]), ['play', true]);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'btn-resume');
  await page.click('#btn-resume');
  // il messaggio d'avvio del brano sparisce al primo tasto giusto
  await useSong(page, 'passi');
  assert.match(await status(page), /«Passi di casa»\. Tempo fisso: 100%, la velocità del brano originale\./);
  await page.keyboard.type('f');
  assert.equal(await status(page), '', 'niente messaggio d\'avvio dopo il primo tasto');
  // tappa del percorso: il ripasso della K resta sulle lettere già introdotte (f j d k)
  assert.ok(D.targetedTexts('k', D.songById('passi')).join('').split('').every((c) => 'fjdk '.includes(c)));
  // due ripassi di fila (brano fuori percorso): le lettere arrivate col primo si possono ripassare, mai una lettera vuota
  await useSong(page, 'santa-lucia');
  await page.click('#phrases li:nth-child(1) button');
  for (let k = 0; k < 20; k++) { const x = await st(page); if (x.done) break; await page.keyboard.type(x.expected); }
  await page.waitForSelector('#results:not(.hidden)');
  await page.selectOption('#review-letter', 'e');
  await page.click('#btn-target');
  const kTexts = await page.evaluate(() => DDSuonaApp.state.run.texts);
  assert.deepEqual(kTexts, D.targetedTexts('e', D.songById('santa-lucia')));
  const foreign = [...new Set(kTexts[0].replace(/ /g, ''))].find((c) => !D.lettersOf(D.songById('santa-lucia')).includes(c));
  assert.ok(foreign, 'il ripasso della E ha lettere fuori dal brano: ' + kTexts[0]);
  let wrongDone = false;
  for (let k = 0; k < 30; k++) {
    const x = await st(page);
    if (x.done) break;
    if (x.expected === foreign && !wrongDone) { await page.keyboard.type(foreign === 'z' ? 'x' : 'z'); wrongDone = true; }
    await page.keyboard.type(x.expected);
  }
  await page.waitForSelector('#results:not(.hidden)');
  const rv = await page.evaluate(() => ({ adv: DDSuonaApp.state.advice, btn: document.getElementById('btn-advice').textContent, opts: [...document.querySelectorAll('#review-letter option')].map((o) => o.value), sel: document.getElementById('review-letter').value }));
  if (rv.adv.kind === 'review') {
    assert.equal(rv.adv.letter, foreign, 'proposta la lettera sbagliata, anche se non è del brano');
    assert.equal(rv.btn, `Giro mirato sulla «${foreign}»`, 'il pulsante grande è il ripasso');
    assert.notEqual(rv.sel, foreign, 'nel menu del ripasso si parte da un\'altra lettera: niente doppione');
  }
  assert.ok(rv.opts.includes(foreign));
  // il menu delle lettere si usa da tastiera: la lettera premuta sceglie l'opzione, non va al gioco
  await page.focus('#review-letter');
  await page.keyboard.press('d');
  assert.equal(await page.inputValue('#review-letter'), 'd', 'scelta da tastiera nel menu');
  await page.click('#btn-target');
  assert.equal(await page.evaluate(() => DDSuonaApp.state.run.target), 'd', 'secondo ripasso sulla lettera scelta');
  await useSong(page, 'ode');

  const played = () => page.evaluate(() => DDSuonaApp.state.played.length);
  for (const g of songs) {
    const piece = D.buildPiece(undefined, g);
    const melody = piece.phrases.flatMap((p) => p.notes.map((n) => n.midi));
    // ---- scelta: palco del genere, due misure, tempo consigliato o quello ricordato ----
    await useSong(page, g.id);
    assert.equal(await page.isVisible('#catalog'), false);
    assert.equal(await page.textContent('#piece-title'), g.title);
    const meta = (await page.textContent('#piece-meta')).replace(/\s+/g, ' ');
    assert.ok(meta.includes(`Tasti ${g.level} di ${D.maxLevel()}`) && meta.includes(`Velocità ${Math.round(D.wpmAt(g, g.bpm))} parole/min`) && meta.includes(g.composer) && meta.includes(D.genreOf(g).label), meta);
    assert.equal(await page.getAttribute('#piece-meta', 'title'), `Allena: ${g.focus}`);
    assert.equal(await page.evaluate(() => document.body.dataset.stage), D.genreOf(g).stage, `${g.id}: palco del genere`);
    assert.equal(await page.evaluate(() => DDSuonaApp.state.pct), D.recommendedPct(g), `${g.id}: si parte dal tempo consigliato`);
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
    await setBpm(page, 200);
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
  await useSong(page, 'impulso');
  await setBpm(page, 60);
  await page.click('#btn-listen');
  await page.waitForFunction(() => DDSuonaApp.state.preview, null, { timeout: 3000 });
  assert.ok(await page.evaluate(() => window.__peakOver(500)) > 0.02, 'l\'ascolto si sente');
  await page.click('#btn-songs');
  assert.equal(await page.evaluate(() => DDSuonaApp.state.preview), null, 'aprire i brani ferma l\'ascolto');
  await page.click('#cat-groups [data-song="per-elisa"]');
  await page.waitForTimeout(250);
  assert.equal(await page.evaluate(() => DDSuonaApp.piano.pendingSources()), 0);
  assert.ok(await page.evaluate(() => window.__peakOver(2500)) < 1e-3, 'nessun suono dopo il cambio di brano');
  assert.deepEqual(await page.evaluate(() => [DDSuonaApp.state.run.song.id, DDSuonaApp.state.run.errors, DDSuonaApp.state.run.pos]), ['per-elisa', 0, 0]);
  // anche con lo scorrimento in attesa: si ferma al cambio
  await page.keyboard.type((await st(page)).expected);
  assert.equal(await page.evaluate(() => DDSuonaApp.cue.dataset.beat), 'wait');
  await useSong(page, 'brilla');
  assert.equal(await page.evaluate(() => DDSuonaApp.state.follow.anchor), null, 'cambio brano: scorrimento fermo');
  // il tempo si ricorda per brano: Brilla brilla riparte da quello scelto per lei (80 battiti, nel giro del catalogo)
  const g88 = D.songById('brilla');
  assert.deepEqual(await page.evaluate(() => [DDSuonaApp.state.bpm, DDSuonaApp.state.store.tempo('brilla')]), [80, D.pctOf(g88, 80)]);
  await page.click('#preset-goal');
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
  await useSong(page, 'passi');
  await setBpm(page, 120);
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
  // ritmo con le stesse parole del tempo: percentuale del brano, niente battiti
  assert.match(await page.textContent('#res-metrics'), new RegExp(`Tempo \\(fisso\\)200% del branoRitmocirca il ${Math.round(last.rhythm.bpm / 60 * 100)}% del brano, regolare al ${last.rhythm.steady}%`));
  // percorso: Passi di casa pulito e regolare -> la tappa dopo, con le lettere nuove (mai un blocco)
  assert.equal(await page.textContent('#btn-advice'), 'Prossima tappa: «Studio: A e L»');
  assert.match(await page.textContent('#res-next'), /Prossima tappa: «Studio: A e L» \(nuove: a l\)/);
  const nextId = await page.evaluate(() => DDSuonaApp.state.advice.song);
  assert.equal(nextId, 'studio-al');
  // la tappa fatta si salva a parte dai record del brano
  assert.ok(await page.evaluate(() => !!JSON.parse(localStorage.getItem('dieciDita.suona.v2')).stages.passi), 'Passi di casa salvata come tappa fatta');
  await shot(page, 'suona-15a-prossima-tappa');
  await page.click('#btn-advice');
  assert.equal(await page.evaluate(() => DDSuonaApp.state.run.song.id), nextId, 'si passa al brano proposto');
  // lettere nuove: anello sulla striscia (etichetta «nuova» la prima volta), tappa nella testata, guida e maestro
  const nw = await page.evaluate(() => ({
    cols: [...document.querySelectorAll('#melody .col.new-letter .ch')].map((c) => c.textContent).join(''),
    marks: [...document.querySelectorAll('#melody .new-mark')].map((m) => m.closest('.col').querySelector('.ch').textContent),
    tag: document.getElementById('stage-tag').textContent,
    finger: document.getElementById('finger').textContent,
    tip: document.getElementById('maestro').dataset.tip, tipText: document.getElementById('maestro-text').textContent }));
  const alText = D.songById('studio-al').phrases.map((p) => p.text).join('').replace(/[^al]/g, '');
  assert.equal(nw.cols, alText, 'ogni a e l della striscia evidenziata');
  assert.deepEqual(nw.marks, ['a', 'l'], 'etichetta «nuova» sulla prima a e sulla prima l');
  assert.equal(nw.tag, 'Tappa 2 · nuove: a l');
  assert.equal(nw.finger, '«a»: mignolo sinistro · lettera nuova');
  assert.equal(nw.tip, 'new-studio-al', 'il maestro presenta le lettere nuove');
  assert.match(nw.tipText, /«a» con il mignolo sinistro: è il suo tasto di casa/);
  await shot(page, 'suona-15-brano-proposto');
  // giro mirato sulla J di «A e L»: niente lettere nuove, quindi la tappa non è fatta e il passo dopo è la tappa intera
  await setBpm(page, 120);
  await page.click('#phrases li:nth-child(1) button');
  await follow();
  await page.selectOption('#review-letter', 'j');
  await page.click('#btn-target');
  await follow();
  assert.equal(await page.textContent('#btn-advice'), 'Suona il brano intero');
  await page.click('#btn-advice');
  assert.deepEqual(await page.evaluate(() => [DDSuonaApp.state.run.target, DDSuonaApp.state.run.only]), ['j', null]);
  await follow();
  assert.equal(await page.textContent('#btn-advice'), 'Suona la tappa «Studio: A e L»');
  assert.ok(await page.evaluate(() => !JSON.parse(localStorage.getItem('dieciDita.suona.v2')).stages['studio-al']), 'il giro mirato non fa la tappa');
  await page.click('#btn-advice');
  assert.deepEqual(await page.evaluate(() => [DDSuonaApp.state.run.target, DDSuonaApp.state.run.only, DDSuonaApp.state.song.id]), [null, null, 'studio-al']);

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
  assert.deepEqual(await page.evaluate(() => Object.keys(localStorage).filter((k) => k !== 'dieciDita.suona.v2')), [], 'solo la chiave dei progressi di Suona');
  assert.deepEqual(remote, []);
  assert.deepEqual(errors, []);
  await page.close();
  console.log('catalogo: ok');
}

// ====================== Progressi salvati nel browser ======================
progressi: {
  if (skipBlock('progressi')) break progressi;
  const KEY = 'dieciDita.suona.v2';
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
  assert.deepEqual(await saved(), { v: 2, tempos: {}, lastSong: null, layout: null, guide: true, scroll: true, pianist: false, lyrics: false, hands: { v: 2, on: true, mode: 'avanti', look: null }, songs: {}, tempoMode: 'segui', maestro: true, listenAt: 'brano', pianistSongs: {}, settings: false, stages: {} }, 'saltata la guida: si ricorda solo questo');
  await page.click('#btn-songs');
  assert.match(await page.textContent('#store-note'), /restano solo in questo browser/);
  assert.equal(await page.textContent('.song[data-song="passi"] .s-progress'), 'Non ancora suonato per intero');
  await page.click('.song[data-song="passi"]');
  await setBpm(page, 120);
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
  assert.deepEqual(Object.keys(d).sort(), ['guide', 'hands', 'lastSong', 'layout', 'listenAt', 'lyrics', 'maestro', 'pianist', 'pianistSongs', 'scroll', 'settings', 'songs', 'stages', 'tempoMode', 'tempos', 'v'], 'solo dati aggregati e preferenze');
  assert.deepEqual([d.tempos, d.lastSong, d.songs.passi.runs], [{ passi: 200 }, 'passi', 1], '120 su 60 = 200% del brano, ricordato per questo brano');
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
  assert.equal(await page.inputValue('#pct'), '200');
  assert.equal(await page.evaluate(() => DDSuonaApp.state.bpm), 120);
  await page.click('#btn-songs');
  const card = await page.textContent('.song[data-song="passi"] .s-progress');
  assert.match(card, /^migliore 100% · \d+ al minuto · 2 giri · ultima prova \d\d\/\d\d\/\d{4}$/);
  assert.equal(await page.textContent('.song[data-song="ode"] .s-progress'), 'Non ancora suonato per intero');
  await shot(page, 'suona-17-progressi-schede');
  // azzerare: chiede conferma; annullando non cambia nulla
  page.once('dialog', (dlg) => { assert.match(dlg.message(), /azzerare i progressi.*Non si può annullare/); dlg.dismiss(); });
  await page.click('#btn-reset');
  assert.equal((await saved()).songs.passi.runs, 2, 'annullato: progressi intatti');
  page.once('dialog', (dlg) => dlg.accept());
  await page.click('#btn-reset');
  assert.deepEqual(await saved(), { v: 2, tempos: {}, lastSong: null, layout: null, guide: true, scroll: true, pianist: false, lyrics: false, hands: { v: 2, on: true, mode: 'avanti', look: null }, songs: {}, tempoMode: 'segui', maestro: true, listenAt: 'brano', pianistSongs: {}, settings: false, stages: {} }, 'azzerati: restano solo le preferenze');
  assert.equal(await page.textContent('.song[data-song="passi"] .s-progress'), 'Non ancora suonato per intero');
  assert.equal(await status(page), 'Progressi azzerati.');
  await page.keyboard.press('Escape');
  // dopo l'azzeramento un giro nuovo salva di nuovo brano e tempo attivi: alla riapertura si riprende da lì
  await page.click('#btn-scroll');
  for (let k = 0; k < 60; k++) { const s = await st(page); if (s.done) break; await page.keyboard.type(s.expected); }
  await page.waitForSelector('#results:not(.hidden)');
  d = await saved();
  assert.deepEqual([d.lastSong, d.tempos.passi, d.songs.passi.runs, d.scroll], ['passi', 200, 1, false]);
  await page.reload(); await ready();
  assert.deepEqual([await page.textContent('#piece-title'), await page.evaluate(() => DDSuonaApp.state.bpm), await page.getAttribute('#btn-scroll', 'aria-pressed')], ['Passi di casa', 120, 'false'], 'brano, tempo e scorrimento spento ricordati');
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
  assert.deepEqual([d.songs.passi && d.songs.passi.runs, d.tempos.passi], [1, 166.7], 'il giro di A resta dopo il cambio di tempo in B');
  await pageB.click('#btn-songs');
  assert.match(await pageB.textContent('.song[data-song="passi"] .s-progress'), /1 giro/, 'B vede il giro di A (evento storage)');
  await pageB.keyboard.press('Escape');
  await page.click('#btn-songs');
  page.once('dialog', (dlg) => dlg.accept());
  await page.click('#btn-reset');
  await page.keyboard.press('Escape');
  await setBpm(pageB, 80);
  d = await saved();
  assert.deepEqual([d.songs, d.tempos], [{}, { passi: 133.3 }], 'i dati azzerati in A non tornano dal cambio di tempo in B');
  await pageB.close();

  // versione di prova: nessuna scrittura, nemmeno dopo scelte e giri; una chiave già presente resta identica
  const before = JSON.stringify({ v: 1, bpm: 77, lastSong: 'brilla', songs: { brilla: { bestAccuracy: 90, bestTempo: null, runs: 2, last: '2026-12-01' } } });
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, before]);
  await page.goto(PAGE + '?prova=1');
  await page.waitForFunction(() => window.DDSuonaApp && DDSuonaApp.piano.status === 'ready', null, { timeout: 8000 });
  assert.ok(await page.isVisible('#intro'), 'in prova la guida si mostra (non si salva che è stata vista)');
  await page.click('#intro-skip');
  assert.equal(await page.textContent('#piece-title'), 'Passi di casa', 'in prova non si riprende il brano salvato');
  await page.evaluate((k) => localStorage.setItem('altro', 'x'), KEY);
  await page.click('#btn-songs');
  assert.match(await page.textContent('#store-note'), /Versione di prova: i progressi non vengono salvati/);
  assert.equal(await page.isVisible('#btn-reset'), false);
  await page.click('.song[data-song="fra-martino"]');
  assert.equal(await page.evaluate(() => DDSuonaApp.state.pct), D.recommendedPct(D.songById('fra-martino')), 'in prova si parte dal consigliato');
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
  assert.equal(await p2.textContent('#piece-title'), 'Passi di casa');
  assert.equal(await p2.inputValue('#pct'), String(D.recommendedPct(D.songById('passi'))));
  await setBpm(p2, 80);
  assert.deepEqual(await p2.evaluate((k) => JSON.parse(localStorage.getItem(k)).tempos, KEY), { passi: 133.3 });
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
  assert.equal(await p4.textContent('.song[data-song="passi"] .s-progress'), '1 giro');
  assert.equal(await p4.textContent('.song[data-song="brilla"] .s-progress'), 'Non ancora suonato per intero');
  await p4.click('.song[data-song="passi"]');
  p4.on('pageerror', (e) => { throw e; });
  await p4.keyboard.type('fjx');
  for (let k = 0; k < 60; k++) { const s = await st(p4); if (s.done) break; await p4.keyboard.type(s.expected); }
  await p4.waitForSelector('#results:not(.hidden)');
  await p4.click('#btn-songs');
  assert.match(await p4.textContent('.song[data-song="passi"] .s-progress'), /^migliore 97,1% · 2 giri · ultima prova \d\d\/\d\d\/\d{4}$/);
  await c4.close();

  // dati della versione precedente (tempo in battiti): diventa la percentuale, i record restano
  const c6 = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const oldRec = { bestAccuracy: 98, bestTempo: 74, runs: 2, last: '2026-12-14' };
  // versione precedente: chiave v1, importata nella v2 alla prima scrittura (la v1 resta com'era)
  await c6.addInitScript(([k, r]) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, JSON.stringify({ v: 1, bpm: 80, lastSong: 'ode', songs: { passi: r } })); sessionStorage.setItem('seeded', '1'); } }, ['dieciDita.suona.v1', oldRec]);
  const p6 = await c6.newPage();
  await p6.goto(PAGE);
  await p6.waitForFunction(() => window.DDSuonaApp && DDSuonaApp.piano.status !== 'loading', null, { timeout: 8000 });
  await skip(p6);
  assert.deepEqual([await p6.textContent('#piece-title'), await p6.inputValue('#pct'), await p6.evaluate(() => DDSuonaApp.state.bpm)], ['Inno alla gioia', '50', 80], 'Inno a 80 = 50%, ripreso dal brano salvato');
  d = await p6.evaluate((k) => JSON.parse(localStorage.getItem(k)), KEY);
  assert.deepEqual([d.tempos, d.bpm, d.pct, d.songs.passi], [{ ode: 50 }, undefined, undefined, oldRec], 'migrato nel tempo del brano, record intatti');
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
  await p5.click('.song[data-song="passi"]');
  await playP5();
  assert.match(await p5.textContent('#res-record'), /Primo giro completo di «Passi di casa»\. Non è stato possibile salvarlo in questo browser/);
  assert.equal(await p5.textContent('#res-fine'), 'I risultati restano finché non chiudi la pagina.', 'nessuna promessa di salvataggio');
  // cambio di tempo e secondo giro: il primo giro non sparisce, la pagina lo tiene finché resta aperta
  // battuto a raffica il ritmo non si misura: il consiglio è rifare la tappa (pulsante grande), «Suona di nuovo» sparisce
  await p5.click(await p5.isVisible('#btn-again') ? '#btn-again' : '#btn-advice');
  await setBpm(p5, 100);
  await playP5();
  assert.match(await p5.textContent('#res-record'), /Giri completi di questo brano: 2\. Non è stato possibile salvarlo/);
  await p5.click('#btn-songs');
  assert.match(await p5.textContent('#store-note'), /Non riesco a salvare/);
  assert.match(await p5.textContent('.song[data-song="passi"] .s-progress'), /2 giri/, 'giri non salvati ancora visibili');
  assert.equal(await p5.evaluate((k) => localStorage.getItem(k), KEY), JSON.stringify({ v: 2, tempos: { passi: 133.3 }, lastSong: null, layout: null, guide: true, scroll: true, pianist: false, lyrics: false, hands: { v: 2, on: true, mode: 'avanti', look: null }, songs: {}, tempoMode: 'segui', maestro: true, listenAt: 'brano', pianistSongs: {}, settings: false, stages: {} }), 'nello storage solo ciò che è riuscito');
  await p5.keyboard.press('Escape');
  // lo spazio torna: il giro successivo salva anche i due rimasti in memoria
  await p5.evaluate(() => { window.__full = false; window.__noRemove = true; });
  await p5.click(await p5.isVisible('#btn-again') ? '#btn-again' : '#btn-advice');
  await playP5();
  assert.equal(await p5.textContent('#res-fine'), 'Migliori risultati e giri completi restano in questo browser.');
  assert.deepEqual(await p5.evaluate((k) => { const d = JSON.parse(localStorage.getItem(k)); return [d.songs.passi.runs, d.tempos.passi, d.lastSong]; }, KEY), [3, 166.7, 'passi']);
  // azzeramento che fallisce (né cancellare né riscrivere le preferenze): non si annuncia, i dati restano
  await p5.evaluate(() => { window.__full = true; });
  await p5.click('#btn-songs');
  p5.once('dialog', (dlg) => dlg.accept());
  await p5.click('#btn-reset');
  assert.match(await status(p5), /Azzeramento non riuscito/);
  assert.match(await p5.textContent('.song[data-song="passi"] .s-progress'), /3 giri/, 'i dati ancora salvati restano visibili');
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
  await p3.click('.song[data-song="passi"]');
  for (let k = 0; k < 60; k++) { const s = await st(p3); if (s.done) break; await p3.keyboard.type(s.expected); }
  await p3.waitForSelector('#results:not(.hidden)');
  assert.equal(await p3.textContent('#res-record'), 'Primo giro completo di «Passi di casa».');
  assert.deepEqual(e3, []);
  await c3.close();
  console.log('progressi salvati: ok');
}

// ====================== Audio fantasma: il SEGNALE dopo stop, pausa, cambio BPM, digitazione, riavvio ======================
fantasma: {
  if (skipBlock('fantasma')) break fantasma;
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
touch: {
  if (skipBlock('touch')) break touch;
  const { page, errors } = await open({ width: 820, height: 1180 }, { hasTouch: true, isMobile: true });
  await useSong(page, 'ode');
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
ridotto: {
  if (skipBlock('ridotto')) break ridotto;
  const { page, errors } = await open({ width: 1024, height: 768 }, { reducedMotion: 'reduce' });
  await useSong(page, 'ode', 100);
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
campioni: {
  if (skipBlock('campioni')) break campioni;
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
  await part.page.keyboard.type('fjf ');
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
mobile: {
  if (skipBlock('mobile')) break mobile;
  const { page, errors, remote } = await open({ width: 390, height: 844 }, { hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'niente scorrimento orizzontale');
  await page.tap('.key[data-ch="j"]');
  assert.equal((await st(page)).pos, 0);
  for (const c of 'fjf') await page.tap(`.key[data-ch="${c}"]`);
  assert.equal((await st(page)).pos, 3, 'si suona toccando i tasti (Passi di casa: fjf)');
  const right = await page.$eval('#score', (e) => e.getBoundingClientRect().right);
  assert.ok(right <= 390, 'la striscia sta nello schermo (le note oltre il bordo restano nascoste)');
  const cur = await page.$eval('#melody .col.current', (e) => { const r = e.getBoundingClientRect(); return [r.left, r.right]; });
  assert.ok(cur[0] >= 0 && cur[1] <= 390, 'la lettera da suonare è in vista ' + cur);
  // scelta del brano da telefono: elenco in una colonna, si tocca e si suona
  await page.tap('#btn-songs');
  assert.ok(await page.evaluate(() => { const l = document.querySelectorAll('#cat-groups li'); return l.length > 1 && l[0].getBoundingClientRect().left === l[1].getBoundingClientRect().left; }), 'una colonna');
  assert.ok(await page.evaluate(() => document.getElementById('play').classList.contains('hidden') && document.documentElement.scrollWidth <= innerWidth), 'catalogo al posto del leggio, senza scorrimento orizzontale');
  assert.ok(await page.isVisible('.phone-note'), 'al telefono si dice che serve una tastiera fisica');
  await shot(page, 'suona-14-mobile-brani');
  await page.tap('#cat-groups [data-song="fra-martino"]');
  assert.equal(await page.textContent('#piece-title'), 'Fra Martino');
  for (const c of 'le') await page.tap(`.key[data-ch="${c}"]`);
  assert.equal((await st(page)).pos, 2, 'si suona toccando i tasti');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'niente scorrimento orizzontale con il nuovo brano');
  await page.tap('#btn-songs');
  await page.tap('#cat-groups [data-song="ode"]');
  const view = await page.evaluate(() => {
    const b = (s) => document.querySelector(s).getBoundingClientRect();
    return { melody: b('#melody').top, picto: [b('#picto').top, b('#picto').bottom], kb: b('#keyboard').bottom, vh: innerHeight, cue: !!document.querySelector('#melody .cue') };
  });
  assert.ok(view.melody >= 0 && view.picto[1] <= view.kb && view.kb <= view.vh, 'mobile: testo, mani e tasti insieme in vista ' + JSON.stringify(view));
  assert.ok(view.cue, 'segno sotto la lettera anche su mobile');
  // la tastiera non si sposta al primo tasto, anche con il messaggio lungo della guida del ritmo
  await page.tap('#btn-restart');
  await page.tap('#btn-scroll');
  await page.evaluate(() => scrollTo(0, 0));          // i comandi stanno sotto la tastiera: toccarli fa scorrere la pagina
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
guida: {
  if (skipBlock('guida')) break guida;
  fixture = true;
  const ctxN = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctxN.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  const ready = () => page.waitForFunction(() => window.DDSuonaApp && DDSuonaApp.piano && DDSuonaApp.piano.status === 'ready', null, { timeout: 8000 });
  await page.goto(PAGE); await ready();
  const KEY = 'dieciDita.suona.v2';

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

  // ---- tempo ai limiti: minimo del brano in note al secondo, massimo 200; si ricorda la percentuale chiesta ----
  await useSong(page, 'per-elisa');
  await setPct(page, 50);
  assert.deepEqual(await page.evaluate(() => [DDSuonaApp.state.bpm, DDSuonaApp.state.pct, document.getElementById('tempo-read').textContent]), [30, 50, '18 parole al minuto · 30 battiti al minuto.'], 'Per Elisa al 50% esiste davvero (prima il minimo di 40 battiti la portava al 67%)');
  await setPct(page, 25);
  const minE = D.minBpm(D.songById('per-elisa'));
  assert.deepEqual(await page.evaluate(() => [DDSuonaApp.state.bpm, DDSuonaApp.state.pct]), [minE, 25]);
  assert.match(await page.textContent('#tempo-read'), /^Chiesto 25%, si suona al \d+%: /);
  assert.match(await page.getAttribute('#tempo-read', 'title'), new RegExp(`sarebbe 15 battiti: si suona a ${minE}, il minimo per questo brano \\(0,8 note al secondo\\)`));
  // fuori dal dettaglio la spiegazione è in percentuale, senza battiti
  assert.match(await status(page), /Il 25% di «Per Elisa» è sotto il minimo di questo brano: si suona al \d+%\./);
  assert.doesNotMatch(await status(page), /battit/);
  assert.doesNotMatch(await page.getAttribute('#tl-fix-note', 'title'), /battit/);
  await pickPhrase(page, 0);
  await playRest(page);
  assert.match(await page.textContent('#res-path'), new RegExp(`Tempo scelto: ${Math.round(minE / 60 * 100)}% del brano.*il minimo di questo brano`));
  assert.doesNotMatch(await page.textContent('#res-path'), /battit/);
  await useSong(page, 'ode');
  await setPct(page, 167);
  assert.deepEqual(await page.evaluate(() => [DDSuonaApp.state.bpm, DDSuonaApp.state.pct]), [200, 167], 'Inno: massimo 200');
  assert.match(await page.textContent('#tempo-read'), /^Chiesto 167%, si suona al 125%: /);
  assert.match(await page.getAttribute('#tempo-read', 'title'), /sarebbe 267 battiti: si suona a 200, il massimo/);
  assert.equal(await page.evaluate((k) => JSON.parse(localStorage.getItem(k)).tempos.ode, KEY), 167, 'si ricorda la percentuale chiesta');
  // ogni brano ricorda la sua: Per Elisa riparte dal 25% chiesto, l'Inno dal 167%
  await useSong(page, 'per-elisa');
  assert.equal(await page.evaluate(() => DDSuonaApp.state.pct), 25);
  // solo arrotondamento, nessun limite: niente «minimo» né «chiesto»
  await setPct(page, 75);
  assert.deepEqual(await page.evaluate(() => [DDSuonaApp.state.bpm, document.getElementById('tempo-read').textContent, document.getElementById('tempo-read').title]), [45, '26 parole al minuto · 45 battiti al minuto.', ''], 'nessun falso limite');
  await pickPhrase(page, 0);
  await playRest(page);
  assert.ok(!/minimo|massimo|chiesto/.test(await page.textContent('#res-path')), 'riepilogo senza falsi limiti');
  await useSong(page, 'ode');
  await page.click('#preset-goal');

  // ---- brano lungo: una striscia sola, maiuscole con Maiusc della mano opposta, cifre e segni ----
  await useSong(page, 'prova-lunga');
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
  assert.deepEqual(g, { next: ['i', 'shiftL'], up: ['lp', 'rm'], label: '«I»: medio destro + Maiusc sinistro', shift: 'lp' }, 'maiuscola: due tasti e due dita');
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
  const off = await page.evaluate(() => [...document.querySelectorAll('#cat-groups .song.off')].map((b) => [b.dataset.song, b.querySelector('.s-avail').textContent]));
  assert.deepEqual(off.map((x) => x[0]), ['prova-at'], 'italiana: solo il brano con la chiocciola è spento');
  assert.match(off[0][1], /non si possono scrivere «@»/);
  await page.click('#cat-groups [data-song="prova-at"]', { force: true });
  assert.equal(await page.evaluate(() => DDSuonaApp.state.song.id), 'prova-lunga', 'brano spento: non si carica');
  assert.match(await status(page), /«Prova chiocciola» non è disponibile/);
  await page.click('#cat-groups [data-song="prova-it"]');
  assert.equal(await page.evaluate(() => DDSuonaApp.state.song.id), 'prova-it');
  // cambio di tastiera con un brano che sulla nuova non si suona: prima si chiede, niente brano sostituito in silenzio
  await page.keyboard.type('pe');
  await page.click('.kb-layout [data-layout="us"]');
  assert.ok(await page.isVisible('#kb-ask'), 'domanda prima di cambiare');
  assert.deepEqual(await page.evaluate(() => [DDSuonaApp.state.layout, DDSuonaApp.state.song.id, DDSuonaApp.state.run.paused, document.activeElement.id]), ['it', 'prova-it', true, 'kb-ask-no'], 'niente cambiato, giro in pausa');
  assert.match(await page.textContent('#kb-ask-text'), /Pensato per la tastiera italiana.*passare a «Passi di casa»/);
  await shot(page, 'suona-25-cambio-tastiera');
  await page.click('#kb-ask-no');
  assert.deepEqual(await page.evaluate(() => [DDSuonaApp.state.layout, DDSuonaApp.state.song.id, document.getElementById('kb-ask').classList.contains('hidden')]), ['it', 'prova-it', true], 'resta tutto com\'era');
  await page.click('#btn-resume');
  await page.click('.kb-layout [data-layout="us"]');
  await page.click('#kb-ask-yes');
  assert.equal(await page.evaluate(() => DDSuonaApp.state.song.id), 'passi', 'confermato: si passa al primo brano del percorso suonabile su US');
  assert.match(await status(page), /Pensato per la tastiera italiana.*Si passa a «Passi di casa»/);
  const kbUs = await page.evaluate(() => [...document.querySelectorAll('#keyboard .key[data-ch]')].map((k) => k.dataset.ch).join(''));
  assert.ok(kbUs.includes(';') && kbUs.includes('`') && kbUs.includes('/') && !kbUs.includes('ò'), 'disposizione US');
  assert.equal(await page.evaluate((k) => JSON.parse(localStorage.getItem(k)).layout, KEY), 'us');
  await page.click('#btn-songs');
  assert.ok(await page.evaluate(() => document.querySelector('.song[data-song="prova-it"]').classList.contains('off')));
  assert.match(await page.textContent('.song[data-song="prova-it"] .s-avail'), /Pensato per la tastiera italiana/);
  await page.click('#cat-groups [data-song="prova-lunga"]');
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
  await m.page.tap('#cat-groups [data-song="prova-lunga"]');
  await m.page.focus('#ph-select');
  await m.page.keyboard.press('ArrowDown');
  await m.page.keyboard.press('ArrowDown');
  assert.deepEqual(await m.page.evaluate(() => [DDSuonaApp.state.run.only, document.activeElement.id]), [1, 'ph-select'], 'il fuoco resta sul menu anche su touch');
  await m.page.tap('#btn-songs');
  await m.page.tap('#cat-groups [data-song="ode"]');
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
  await m.page.evaluate(() => scrollTo(0, 0));          // il pulsante sta sotto la tastiera: toccarlo fa scorrere
  const vis = await m.page.evaluate(() => { const b = (s) => document.querySelector(s).getBoundingClientRect(); return { score: b('#score').top, kb: b('#keyboard').bottom, vh: innerHeight, w: document.documentElement.scrollWidth }; });
  assert.ok(vis.score >= 0 && vis.kb <= vis.vh && vis.w <= 390, 'mobile: striscia e tastiera in vista ' + JSON.stringify(vis));
  assert.deepEqual(m.errors, []);
  await m.page.close();

  // ---- desktop: riposo, scrittura con scorrimento, attesa, ascolto (schermate per la revisione) ----
  const dsk = await open({ width: 1366, height: 768 });
  await useSong(dsk.page, 'ode', 100);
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
modi: {
  if (skipBlock('modi')) break modi;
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
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('dieciDita.suona.v2')).pianist), true, 'preferenza ricordata');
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
  // traguardo a parte: riga sua nel riepilogo, non tra i numeri del giro
  assert.equal(res['Note lunghe tenute'], undefined);
  assert.equal(await page.textContent('#res-pianist'), 'Pianista: note lunghe tenute 2 su 4 (50%), migliore 50%. Traguardo: 90% delle note lunghe tenute.');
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
  const lastSong = () => page.evaluate(() => JSON.parse(localStorage.getItem('dieciDita.suona.v2')).lastSong);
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
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('dieciDita.suona.v2')).lyrics), true);
  // preferenza accesa su un brano senza testo: il pulsante non disponibile non cambia né preferenza né giro
  await pick('passi');
  await page.keyboard.type('fj');
  await page.click('#btn-lyrics', { force: true });
  await page.focus('#btn-lyrics'); await page.keyboard.press('Enter');
  assert.deepEqual([(await st(page)).pos, await page.evaluate(() => JSON.parse(localStorage.getItem('dieciDita.suona.v2')).lyrics), await page.getAttribute('#btn-lyrics', 'aria-pressed')], [2, true, 'false'], 'pulsante non disponibile: nulla cambia');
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
  assert.deepEqual(await page.evaluate(() => [DDSuonaApp.ring.parentNode && DDSuonaApp.ring.parentNode.className, DDSuonaApp.cue.parentNode && DDSuonaApp.cue.parentNode.className]), ['l attack now', 'l attack now'], 'anello e segno sullo stesso carattere da scrivere');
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
  assert.ok(await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('dieciDita.suona.v2')).songs).includes('fra-martino~testo')), 'record del testo a parte');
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

// ====================== Palchi per genere, striscia trascinabile, respiri, riepilogo ======================
palchi: {
  if (skipBlock('palchi')) break palchi;
  const { page, errors } = await open({ width: 1366, height: 768 });
  // contrasto WCAG calcolato sui colori veri della pagina (con la trasparenza composta sullo sfondo)
  await page.evaluate(() => {
    const parse = (c) => { const m = c.match(/[\d.]+/g).map(Number); return { r: m[0], g: m[1], b: m[2], a: m.length > 3 ? m[3] : 1 }; };
    const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    const L = (c) => 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
    const over = (f, b) => ({ r: f.r * f.a + b.r * (1 - f.a), g: f.g * f.a + b.g * (1 - f.a), b: f.b * f.a + b.b * (1 - f.a), a: 1 });
    window.__cr = (fg, bg) => { const b = parse(bg), f = over(parse(fg), b); const [x, y] = [L(f), L(b)].sort((p, q) => q - p); return Math.round(((x + 0.05) / (y + 0.05)) * 100) / 100; };
    window.__css = (v) => { const d = document.createElement('i'); d.style.color = `var(${v})`; document.body.appendChild(d); const c = getComputedStyle(d).color; d.remove(); return c; };
  });
  const STAGES = { classica: 'ode', pop: 'piazza-viva', elettronica: 'quattro-quarti', popolare: 'santa-lucia' };
  for (const [stage, id] of Object.entries(STAGES)) {
    await useSong(page, id);
    assert.equal(await page.evaluate(() => document.body.dataset.stage), stage);
    const c = await page.evaluate(() => {
      const sheet = __css('--paper'), night = __css('--night'), night2 = __css('--night-2');
      const col = (sel) => getComputedStyle(document.querySelector(sel)).color;
      const fingers = [...new Set([...document.querySelectorAll('#melody .col:not(.done):not(.sp) .ch')].map((e) => getComputedStyle(e).color))];
      const out = {
        letters: Math.min(...fingers.map((f) => __cr(f, sheet))), fingerCount: fingers.length,
        // scritte dei tasti accesi nel colore pieno del dito (tastiera piatta)
        keys: Math.min(...[...document.querySelectorAll('#keyboard .key[data-ch][data-finger]:not(.mod) .cap')].map((c) => { const d = document.createElement('i'); d.style.color = 'var(--fc)'; c.appendChild(d); const bg = getComputedStyle(d).color; d.remove(); return __cr(getComputedStyle(c).color, bg); })),
        // ogni dito, sinistra e destra: lettera sulla carta (anche i dita assenti dal brano)
        allFingers: Math.min(...['lp', 'lr', 'lm', 'li', 'lt', 'rt', 'ri', 'rm', 'rr', 'rp'].map((f) => { const d = document.createElement('i'); d.dataset.finger = f; d.style.color = 'var(--fi)'; document.getElementById('melody').appendChild(d); const c = getComputedStyle(d).color; d.remove(); return __cr(c, sheet); })),
        // le due tonalità dello stesso dito si distinguono (luminosità)
        sides: Math.min(...['p', 'r', 'm', 'i', 't'].map((k) => { const c = (f) => { const d = document.createElement('i'); d.dataset.finger = f; d.style.color = 'var(--fi)'; document.getElementById('melody').appendChild(d); const v = getComputedStyle(d).color; d.remove(); return v; }; return __cr(c('l' + k), c('r' + k)); })),
        label: __cr(col('#finger'), sheet), soft: __cr(col('.next-phrase'), sheet), hint: __cr(col('.drag-hint'), sheet),
        space: __cr(__css('--sp-ink'), sheet), title: __cr(col('#piece-title'), night), meta: __cr(col('#piece-meta span:not(.genre)'), night),
        genre: __cr(col('#piece-meta .genre'), night), status: __cr(col('#status'), night), tempo: __cr(col('#tempo-read'), night2), tempoNow: __cr(col('.tl-of-fix'), night2),
        tempoLabel: __cr(col('.tempo-label'), night2), primary: __cr(getComputedStyle(document.getElementById('btn-listen')).color, getComputedStyle(document.getElementById('btn-listen')).backgroundColor),
        preset: (() => { const b = document.getElementById('preset-goal'), cs = getComputedStyle(b); return __cr(cs.color, /rgba\(0, 0, 0, 0\)|transparent/.test(cs.backgroundColor) ? night2 : cs.backgroundColor); })(), toggle: __cr(col('#btn-scroll'), night), mode: __cr(col('.mode-note'), night),
      };
      return out;
    });
    assert.ok(c.fingerCount >= 3, `${stage}: lettere colorate per dito`);
    for (const [k, v] of Object.entries(c)) if (k !== 'fingerCount' && k !== 'sides') assert.ok(v >= 4.5, `${stage}: contrasto ${k} ${v} sotto 4,5:1`);
    assert.ok(c.sides >= 1.6, `${stage}: mano sinistra e destra dello stesso dito si distinguono (${c.sides}:1)`);
    console.log(`  ${stage}: lettere ≥ ${c.allFingers}:1, tasti accesi ≥ ${c.keys}:1, sinistra/destra ≥ ${c.sides}:1`);
    await shot(page, `suona-60-palco-${stage}`);
  }
  // riepilogo su ogni palco: verdetto, testo e numeri leggibili
  // (si suona la prima frase di Santa Lucia, palco popolare, con un errore)
  await pickPhrase(page, 0);
  await page.keyboard.type('x');
  await playRest(page);
  const rc = await page.evaluate(() => { const sheet = __css('--paper'); const col = (s) => getComputedStyle(document.querySelector(s)).color;
    return { verdict: __cr(col('#res-verdict'), sheet), next: __cr(col('#res-next'), sheet), dt: __cr(col('.metrics dt'), sheet), title: __cr(col('#res-title'), sheet), note: __cr(col('.path-note'), sheet), scale: __cr(col('.path-scale'), sheet) }; });
  for (const [k, v] of Object.entries(rc)) assert.ok(v >= 4.5, `riepilogo: contrasto ${k} ${v}`);

  // ---- respiri: la nota col respiro suona meno della distanza dalla successiva; segno di fiato sulla striscia ----
  await useSong(page, 'santa-lucia', 100);
  const breath = await page.evaluate(() => ({ marks: document.querySelectorAll('#melody .col.breath .breath-mark').length,
    first: (() => { const c = document.querySelector('#melody .col.breath'); return c ? { bar: c.querySelector('.dur').getBoundingClientRect().width, gap: parseFloat(c.nextElementSibling.style.left) - parseFloat(c.style.left) } : null; })() }));
  const restCount = D.songById('santa-lucia').phrases.flatMap((p) => p.notes).filter((n) => n.rest).length;
  assert.equal(breath.marks, restCount, 'un segno di fiato per ogni respiro');
  assert.ok(breath.first.bar < breath.first.gap * 0.75, 'la barretta finisce prima: dopo c\'è il respiro ' + JSON.stringify(breath.first));
  // ascolto: l'ultima nota della frase 1 dura 1 battito su 2, la frase 2 attacca dopo i 2 battiti interi
  const m0 = await page.evaluate(() => DDSuonaApp.piano.log.length);
  await page.click('#btn-listen');
  await page.waitForFunction(() => DDSuonaApp.state.preview && DDSuonaApp.state.preview.timers.length, null, { timeout: 4000 });
  const ev = await page.evaluate((m) => DDSuonaApp.piano.log.slice(m).filter((e) => e.type === 'note').map((e) => [e.when, e.dur]), m0);
  const sched = D.schedulePiece(D.buildPiece(undefined, D.songById('santa-lucia')), 90);
  ev.forEach((e, i) => { assert.ok(Math.abs(e[0] - ev[0][0] - sched[i].t) < 0.002, `attacco ${i}`); assert.ok(Math.abs(e[1] - sched[i].dur) < 1e-6, `durata ${i}`); });
  const k1 = D.songById('santa-lucia').phrases[0].notes.length - 1;
  assert.ok(Math.abs(ev[k1][1] - 60 / 90) < 1e-6 && Math.abs(ev[k1 + 1][0] - ev[k1][0] - 2 * 60 / 90) < 0.002, 'nota di 2 battiti con respiro di 1: suona 1 battito, la successiva dopo 2');
  await page.click('#btn-listen');
  // mentre si scrive: la nota col respiro suona per la parte senza respiro
  const t1 = D.songById('santa-lucia').phrases[0].text;
  await page.keyboard.type(t1);
  const typed = await page.evaluate(() => DDSuonaApp.piano.log.filter((e) => e.type === 'note').at(-1).dur);
  assert.ok(Math.abs(typed - 60 / 90) < 1e-6, 'scrivendo: la nota col respiro dura beats - rest ' + typed);
  // render di un brano senza respiri: eventi identici al calcolo di sempre (dur = battiti interi)
  const plain = await page.evaluate(() => DDSuona.schedulePiece(DDSuona.buildPiece(), 160).every((e) => !('rest' in e)));
  assert.ok(plain, 'Inno alla gioia: nessun respiro negli eventi');

  // ---- striscia trascinabile: mentre scrivi si riparte dalla nota scelta; il giro non vale come record ----
  await useSong(page, 'passi', 100);
  await page.keyboard.type('fjf jf');
  await page.waitForFunction(() => DDSuonaApp.state.follow.due, null, { timeout: 3000 });   // striscia ferma sulla nota
  await page.waitForTimeout(200);
  const box = await page.locator('#score').boundingBox();
  const y = box.y + box.height * 0.45, x = box.x + box.width / 2;
  const strip0 = await stripX(page);
  await page.mouse.move(x, y); await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(x + i * 25, y);
  assert.equal(await page.evaluate(() => document.body.dataset.drag), 'on');
  assert.ok(await stripX(page) > strip0 + 150, 'la striscia segue il puntatore come una pellicola');
  await page.mouse.up();
  const sk = await page.evaluate(() => { const r = DDSuonaApp.state.run; return { played: r.playedNotes, jumps: r.jumps, now: document.getElementById('score').getAttribute('aria-valuenow') }; });
  assert.ok(sk.played < 6 && sk.jumps.back === 1, 'tornata indietro di qualche nota ' + JSON.stringify(sk));
  assert.equal(sk.now, String(sk.played + 1), 'il cursore accessibile dice la nota');
  assert.match(await status(page), /Si riparte da .*non vale come record/);
  await assertAligned(page, 'dopo il trascinamento');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'catcher', 'dopo il trascinamento si scrive subito');
  // un clic senza trascinare non sposta nulla
  await page.mouse.click(x, y);
  assert.equal(await page.evaluate(() => DDSuonaApp.state.run.jumps.back), 1);
  // da tastiera: il foglio è un cursore; frecce, Inizio e Fine
  await page.focus('#score');
  await page.keyboard.press('Home');
  assert.deepEqual(await page.evaluate(() => [DDSuonaApp.state.run.playedNotes, document.getElementById('score').getAttribute('aria-valuetext')]), [0, 'Nota 1 di 34: «f», frase 1, nota 1']);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('PageDown');
  assert.equal(await page.evaluate(() => DDSuonaApp.state.run.phraseIndex), 1, 'Pagina giù: frase successiva');
  await page.keyboard.press('Home');
  await playRest(page);
  assert.match(await page.textContent('#res-jump'), /Hai spostato la striscia indietro \d+ volte e avanti di \d+ note: questo giro non vale come record\./);
  assert.equal(await page.evaluate(() => (JSON.parse(localStorage.getItem('dieciDita.suona.v2')).songs.passi || { runs: 0 }).runs), 0, 'nessun giro registrato');
  await shot(page, 'suona-61-riepilogo-salti');
  assert.equal(await page.textContent('#btn-advice'), 'Rifallo', 'note saltate: il passo proposto è rifarlo');
  // in ascolto: trascinare riparte l'ascolto da lì
  await page.click('#btn-advice');
  await page.click('#btn-listen');
  await page.waitForFunction(() => DDSuonaApp.state.preview && DDSuonaApp.state.preview.k >= 2, null, { timeout: 5000 });
  await page.mouse.move(x, y); await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(x - i * 40, y);
  await page.mouse.up();
  await page.waitForFunction(() => DDSuonaApp.state.preview && DDSuonaApp.state.preview.base > 2, null, { timeout: 3000 });
  const pv = await page.evaluate(() => { const p = DDSuonaApp.state.preview; return { base: p.base, first: [p.events[0].phrase, p.events[0].i], jumps: DDSuonaApp.state.run.jumps }; });
  assert.ok(pv.base > 2, 'ascolto ripartito più avanti ' + JSON.stringify(pv));
  assert.deepEqual(pv.jumps, { back: 0, skipped: 0 }, 'in ascolto il trascinamento non tocca il giro');
  assert.match(await status(page), /^Ascolta da «/);
  await page.click('#btn-listen');
  await page.waitForTimeout(150);
  assert.equal(await page.evaluate(() => DDSuonaApp.piano.pendingSources()), 0, 'stop dopo il salto: niente note in calendario');

  // ---- riepilogo: verdetto in una frase, un pulsante grande col passo successivo, numeri sotto ----
  await page.click('#btn-restart');
  await page.keyboard.type('fjfx');
  await playRest(page);
  const rs = await page.evaluate(() => {
    const R = (s) => document.querySelector(s).getBoundingClientRect();
    return { verdict: document.getElementById('res-verdict').textContent, big: document.getElementById('btn-advice').textContent, adv: DDSuonaApp.state.advice.kind,
      order: R('#res-verdict').top < R('#btn-advice').top && R('#btn-advice').top < R('#res-path').top, bigFont: parseFloat(getComputedStyle(document.getElementById('btn-advice')).fontSize),
      overlap: [...document.querySelectorAll('.path-row')].some((row) => { const l = row.querySelector('.path-scale').getBoundingClientRect(), n = row.querySelector('.path-note').getBoundingClientRect(); return l.bottom > n.top + 1; }),
      vh: innerHeight, btnBottom: R('#btn-advice').bottom };
  });
  assert.equal(rs.verdict, 'Pulito: 1 stonatura su 34 note.');
  assert.ok(rs.order, 'prima il verdetto, poi il pulsante, poi i numeri');
  assert.ok(rs.bigFont >= 19, 'pulsante grande');
  assert.equal(rs.overlap, false, 'etichette della barra mai sopra il testo');
  assert.ok(rs.btnBottom <= rs.vh, 'il passo successivo è in vista a 1366x768');
  // pausa: l'icona diventa «riprendi»
  await page.click(await page.isVisible('#btn-again') ? '#btn-again' : '#btn-advice');
  await page.keyboard.type('f');
  await page.click('#btn-pause');
  assert.deepEqual(await page.evaluate(() => [document.getElementById('btn-pause').getAttribute('aria-pressed'), getComputedStyle(document.querySelector('#btn-pause .ic-resume')).display !== 'none', getComputedStyle(document.querySelector('#btn-pause .ic-pause')).display]), ['true', true, 'none'], 'in pausa: icona «riprendi»');
  await page.click('#btn-resume');
  // errore ben visibile: la lettera e il tasto sbagliato si scuotono
  await page.keyboard.type('q');
  assert.deepEqual(await page.evaluate(() => [document.querySelector('#melody .col.wrong .ch') && getComputedStyle(document.querySelector('#melody .col.wrong .ch')).animationName, document.querySelector('#keyboard .key.is-wrong .cap') && getComputedStyle(document.querySelector('#keyboard .key.is-wrong .cap')).animationName]), ['nudge', 'keyshake']);
  assert.deepEqual(errors, []);
  await page.close();
  console.log('palchi, trascinamento, respiri, riepilogo: ok');
}

// ====================== Review: catalogo isolato, respiri a video, giri parziali, trascinamento, cursore, tempo, filtri ======================
review: {
  if (skipBlock('review')) break review;
  fixtureModes = true;
  const { page, errors } = await open({ width: 1366, height: 768 });
  const notesN = () => page.evaluate(() => DDSuonaApp.piano.log.filter((e) => e.type === 'note').length);
  const visible = () => page.evaluate(() => ['play', 'catalog', 'results'].filter((id) => !document.getElementById(id).classList.contains('hidden')));
  // ---- catalogo: i tasti non suonano dietro il catalogo, prima e dopo l'inizio del giro ----
  await page.click('#btn-songs');
  await page.focus('#cat-title');
  await page.keyboard.type('fjf');
  assert.deepEqual([(await st(page)).pos, (await st(page)).errors, await notesN()], [0, 0, 0], 'nel catalogo nessuna nota, nessuna stonatura');
  await page.click('#cat-close');
  await page.keyboard.type('fj');
  await page.click('#btn-songs');
  assert.equal((await st(page)).paused, true);
  // cambio tastiera dal catalogo: si torna al brano, mai due viste insieme
  await page.click('.kb-layout [data-layout="us"]');
  assert.deepEqual(await visible(), ['play'], 'dal catalogo al leggio: una vista sola');
  assert.equal(await page.evaluate(() => DDSuonaApp.state.layout), 'us');
  await page.click('.kb-layout [data-layout="it"]');
  // brano solo italiano: la domanda si vede anche partendo dal catalogo
  await useSong(page, 'conto-alla-rovescia');
  await page.click('#btn-songs');
  await page.click('.kb-layout [data-layout="us"]');
  assert.deepEqual(await visible(), ['play']);
  assert.ok(await page.isVisible('#kb-ask'), 'domanda in vista');
  await page.click('#kb-ask-no');
  // dal riepilogo: il cambio tastiera nel catalogo torna al riepilogo, senza leggio sopra
  await useSong(page, 'passi', 100);
  await page.click('#phrases li:nth-child(1) button');
  await playRest(page);
  await page.click('#btn-songs');
  await page.click('.kb-layout [data-layout="us"]');
  assert.equal((await visible()).includes('catalog'), false, 'catalogo chiuso');
  assert.equal((await visible()).length, 1, 'una vista sola: ' + (await visible()));
  await page.click('.kb-layout [data-layout="it"]');

  // ---- respiri a video: a metà del respiro la striscia è a metà strada, non già sulla nota dopo ----
  await useSong(page, 'santa-lucia', 100);
  const k1 = D.songById('santa-lucia').phrases[0].notes.length - 1;
  await page.click('#btn-listen');
  const mid = await page.evaluate((k) => new Promise((ok) => {
    const tick = () => {
      const p = DDSuonaApp.state.preview;
      if (!p) return ok(null);
      const e = p.events[k], t = DDSuonaApp.ctx.currentTime - p.t0;
      if (t >= e.t + (e.dur + e.rest) / 2) return ok({ pos: DDSuonaApp.state.follow.pos, beat: DDSuonaApp.state.tl[p.base + k].beat, beats: DDSuonaApp.state.tl[p.base + k].beats });
      requestAnimationFrame(tick);
    };
    tick();
  }), k1);
  assert.ok(mid && Math.abs(mid.pos - (mid.beat + mid.beats / 2)) < 0.25, 'a metà del respiro la striscia è a metà ' + JSON.stringify(mid));
  await page.click('#btn-listen');

  // ---- cursore accessibile in ascolto: segue la nota che suona; frecce rapide non perdono passi ----
  await useSong(page, 'passi', 100);
  await page.click('#btn-listen');
  await page.waitForFunction(() => DDSuonaApp.state.preview && DDSuonaApp.state.preview.k >= 2, null, { timeout: 5000 });
  assert.equal(await page.getAttribute('#score', 'aria-valuenow'), String(await page.evaluate(() => DDSuonaApp.state.preview.base + DDSuonaApp.state.preview.k)), 'in ascolto il cursore dice la nota che suona');
  await page.focus('#score');
  await page.keyboard.press('End');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await page.waitForFunction(() => DDSuonaApp.state.preview && DDSuonaApp.state.pendingFrom === null, null, { timeout: 3000 });
  assert.equal(await page.evaluate(() => DDSuonaApp.state.preview.base), 31, 'Fine, poi due volte a sinistra: tre note dalla fine');
  assert.equal(await page.getAttribute('#score', 'aria-valuenow'), '32');
  await page.click('#btn-listen');

  // ---- giro con note saltate: verdetto parziale, niente brano successivo, nessun confronto falsato ----
  await page.click('#btn-restart');
  await page.focus('#score');
  await page.keyboard.press('End');
  await page.keyboard.type((await st(page)).expected);
  await page.waitForSelector('#results:not(.hidden)');
  assert.equal(await page.textContent('#res-verdict'), 'Giro parziale: 1 nota suonata su 34, 0 stonature.');
  assert.equal(await page.textContent('#btn-advice'), 'Rifallo');
  assert.equal(await page.textContent('#res-title'), 'Giro parziale di «Passi di casa»', 'non «completato»');
  assert.ok(!/Tempo|accelerare/.test(await page.textContent('#res-path')), 'nessuna barra del tempo né invito ad accelerare');
  await page.click('#btn-advice');
  await playRest(page);
  assert.equal(await page.textContent('#res-compare'), '', 'il giro dopo non si confronta con quello parziale');
  // salti ripetuti (Fine, Inizio, Fine) e una nota: una nota suonata, non zero
  await useSong(page, 'passi');
  await page.focus('#score');
  for (const k of ['End', 'Home', 'End']) await page.keyboard.press(k);
  await page.keyboard.type((await st(page)).expected);
  await page.waitForSelector('#results:not(.hidden)');
  assert.equal(await page.textContent('#res-verdict'), 'Giro parziale: 1 nota suonata su 34, 0 stonature.');

  // ---- trascinamento: rilascio fuori dal foglio e movimento senza tasto non trascinano; Esc annulla ----
  await page.click('#btn-advice');                 // «Rifallo» (dopo un giro parziale)
  await page.keyboard.type('fjf');
  const box = await page.locator('#score').boundingBox();
  const y = box.y + box.height * 0.45, x = box.x + box.width / 2;
  await page.mouse.move(x, y); await page.mouse.down();
  await page.mouse.move(x + 2, box.y + box.height + 120);       // esce in verticale
  await page.mouse.up();
  await page.mouse.move(x + 3, y);
  for (let i = 1; i <= 6; i++) await page.mouse.move(x + i * 30, y);   // nessun tasto premuto
  assert.deepEqual(await page.evaluate(() => [document.body.dataset.drag, DDSuonaApp.state.run.jumps.back, DDSuonaApp.state.run.playedNotes]), [undefined, 0, 3], 'senza tasto premuto niente trascinamento');
  await page.mouse.move(x, y); await page.mouse.down();
  for (let i = 1; i <= 6; i++) await page.mouse.move(x + i * 30, y);
  assert.equal(await page.evaluate(() => document.body.dataset.drag), 'on');
  await page.keyboard.press('Escape');
  await page.mouse.up();
  assert.deepEqual(await page.evaluate(() => [document.body.dataset.drag, DDSuonaApp.state.run.jumps.back, DDSuonaApp.state.run.playedNotes, DDSuonaApp.state.run.paused]), [undefined, 0, 3, false], 'Esc annulla il trascinamento, niente salto né pausa');
  assert.match(await status(page), /Trascinamento annullato/);

  // ---- tempo oltre il 100%: annunciato come tale; massimo del campo al massimo del brano ----
  await setPct(page, 100);
  await page.click('#pct-up');
  assert.equal(await page.evaluate(() => DDSuonaApp.state.bpm), 63);
  assert.match(await status(page), /^Tempo fisso: 105% del brano, più veloce dell'originale\./);
  // al limite dei 200 battiti: valore mostrato e massimo arrotondati allo stesso modo, campo valido
  await setPct(page, 330);
  await page.click('#pct-up');
  assert.deepEqual(await page.evaluate(() => [DDSuonaApp.state.bpm, document.getElementById('pct').value, document.getElementById('pct').max, document.getElementById('pct').validity.valid]), [200, '333', '333', true]);
  await setPct(page, 100);

  // ---- pianista con il respiro: la tenuta finisce dove finisce il suono ----
  await useSong(page, 'prova-respiro');
  await setBpm(page, 120);
  await page.click('#btn-pianist');
  await page.keyboard.down('f');
  assert.deepEqual(await page.evaluate(() => { const e = DDSuonaApp.piano.log.filter((x) => x.type === 'note').at(-1); return [e.sustain, e.dur]; }), [true, 1.5], '4 battiti con 1 di respiro a 120: tetto 1,5 s, non 2,5');
  await page.waitForTimeout(1800);
  assert.equal(await page.evaluate(() => DDSuonaApp.state.hold), null, 'al tetto la tenuta si chiude');
  await page.keyboard.up('f');
  await page.click('#btn-pianist');

  // ---- catalogo aperto durante la tenuta dell'ultima nota (pianista): una vista sola, poi il riepilogo ----
  await useSong(page, 'prova-lunghe');
  await setBpm(page, 120);
  await page.click('#btn-pianist');
  await page.keyboard.type('fA k è ');
  await page.keyboard.down('j');
  assert.ok(await page.isHidden('#results'), 'il riepilogo aspetta il rilascio');
  await page.click('#btn-songs');
  assert.deepEqual(await visible(), ['catalog'], 'catalogo aperto: una vista sola');
  await page.keyboard.up('j');
  await page.waitForTimeout(300);
  assert.deepEqual(await visible(), ['catalog'], 'il rilascio non mostra il riepilogo sopra il catalogo');
  await page.click('#cat-close');
  assert.deepEqual(await visible(), ['results'], 'chiuso il catalogo: il riepilogo del giro finito');
  await useSong(page, 'passi');
  await page.click('#btn-pianist');

  // ---- filtri del catalogo: un solo filtro nel Tab, frecce su e giù ----
  await page.click('#btn-songs');
  assert.deepEqual(await page.$$eval('#cat-filters [data-genre]', (bs) => bs.map((b) => b.tabIndex)), [0, -1, -1, -1, -1]);
  await page.focus('#cat-filters [data-genre=""]');
  await page.keyboard.press('ArrowDown');
  assert.equal(await page.evaluate(() => [document.activeElement.dataset.genre, document.activeElement.tabIndex].join()), 'classica,0');
  await page.keyboard.press('ArrowUp');
  assert.equal(await page.evaluate(() => document.activeElement.dataset.genre), '');
  assert.deepEqual(errors, []);
  await page.close();
  fixtureModes = false;
  console.log('review: catalogo, respiri, giri parziali, trascinamento, cursore, tempo, filtri: ok');
}

// ====================== Segue te, tempo fisso, ascolto, pianista, maestro, leggio unico ======================
maestro: {
  if (skipBlock('maestro')) break maestro;
  tempoForce = null; listenForce = null; settingsForce = null; fixtureModes = true;
  const KEY = 'dieciDita.suona.v2';
  const { page, errors } = await open({ width: 1366, height: 768 }, {}, { intro: 'keep' });
  const saved = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), KEY);
  // primo accesso: guida, poi la postura del maestro sul leggio (prima del primo brano)
  await page.click('#intro-skip');
  assert.equal(await page.isVisible('#maestro'), true, 'prima del primo brano: un consiglio di postura');
  assert.equal(await page.getAttribute('#maestro', 'data-tip'), 'posture-polsi');
  assert.match(await page.textContent('#maestro-text'), /polsi morbidi/);
  // predefiniti: Segue te, ascolto al tempo del brano, maestro acceso
  assert.equal(await page.getAttribute('[data-tempo="segui"]', 'aria-checked'), 'true');
  assert.equal(await page.getAttribute('[data-listen="brano"]', 'aria-checked'), 'true');
  assert.equal(await page.getAttribute('#btn-maestro', 'aria-pressed'), 'true');
  assert.equal(await page.isVisible('#tempo-live'), true, 'indicatore del tempo in vista');
  assert.equal(await page.isVisible('#pct'), false, 'la percentuale fissa resta nella modalità Tempo fisso');
  assert.equal(await page.isVisible('#pct-range'), false, 'il cursore solo col tempo fisso');
  assert.equal(await page.textContent('#tempo-label'), 'Il tempo ti segue:');
  assert.match((await page.textContent('#tempo-live')).replace(/\s+/g, ' ').trim(), /^ora \d+% del brano$/, 'barra: una frase sola, senza battiti');
  const song = await page.evaluate(() => ({ bpm: DDSuonaApp.state.song.bpm, rec: DDSuona.recommendedPct(DDSuonaApp.state.song), now: DDSuonaApp.state.bpm }));
  assert.equal(song.now, DDSuona.bpmForPct ? song.now : song.now);
  assert.equal(await page.textContent('#tl-pct'), `${song.rec}%`, 'si parte dal tempo consigliato');
  // leggio unico: spartito sopra, tastiera sotto nello stesso riquadro; una riga di comandi sopra; tutto in vista a 1366x768
  const geo = await page.evaluate(() => {
    const R = (s) => document.querySelector(s).getBoundingClientRect();
    return { tb: R('.toolbar'), desk: R('#desk'), stand: R('#stand'), kb: R('#keyboard'), vh: innerHeight };
  });
  assert.ok(geo.tb.bottom <= geo.desk.top, 'prima i comandi, poi il leggio');
  assert.ok(geo.stand.top >= geo.desk.top && geo.kb.bottom <= geo.desk.bottom && geo.kb.top >= geo.stand.bottom, 'spartito e tastiera nello stesso riquadro, la tastiera sotto');
  assert.ok(geo.desk.bottom <= geo.vh, '1366x768: riquadro e barre in vista ' + JSON.stringify(geo));
  // segno che unisce la linea di battuta al tasto da premere
  await page.waitForFunction(() => document.getElementById('link').classList.contains('on'));
  const link = await page.evaluate(() => {
    const d = document.getElementById('desk').getBoundingClientRect(), k = document.querySelector('.key[data-ch="f"]').getBoundingClientRect();
    const c = document.getElementById('link-dot');
    return { dx: +c.getAttribute('cx') + d.left - (k.left + k.width / 2), dy: +c.getAttribute('cy') + d.top - k.top, finger: document.getElementById('link').dataset.finger };
  });
  assert.ok(Math.abs(link.dx) < 2 && Math.abs(link.dy) < 6 && link.finger === 'li', 'il segno arriva sul tasto F, colore dell\'indice sinistro ' + JSON.stringify(link));
  // il resto del blocco usa i comandi del pannello Impostazioni
  await page.click('#btn-settings');
  // spiegazioni: al passaggio del mouse e al fuoco da tastiera
  await page.hover('#btn-scroll');
  await page.waitForSelector('.tip:not(.hidden)');
  assert.match(await page.textContent('.tip'), /Le note corrono verso la linea/);
  await shot(page, 'maestro-tooltip');
  // dal comando al testo della spiegazione: resta aperta (chi ingrandisce lo schermo deve poterla leggere)
  const tb = await page.evaluate(() => { const r = document.querySelector('.tip').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await page.mouse.move(tb.x, tb.y, { steps: 4 });
  await page.waitForTimeout(600);
  assert.equal(await page.isVisible('.tip'), true, 'passando sopra la spiegazione resta aperta');
  await page.keyboard.press('Escape');
  assert.equal(await page.isVisible('.tip'), false, 'Esc la chiude anche col puntatore sopra');
  await page.hover('#btn-scroll');
  await page.waitForSelector('.tip:not(.hidden)');
  await page.mouse.move(5, 5);
  await page.waitForSelector('.tip.hidden', { state: 'attached' });
  await page.focus('#btn-pianist');
  await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Tab');
  await page.waitForSelector('.tip:not(.hidden)');
  assert.match(await page.textContent('.tip'), /fedele allo spartito/);
  assert.match(await page.getAttribute('#btn-pianist', 'aria-describedby'), /tip-btn-pianist/);
  await page.keyboard.press('Escape');
  assert.equal(await page.isVisible('.tip'), false, 'Esc chiude la spiegazione');
  // nessuna spiegazione ruba il clic a un comando: o non lo copre o il puntatore la attraversa
  for (const id of ['btn-listen', 'btn-scroll', 'btn-pianist', 'btn-lyrics', 'btn-maestro', 'btn-hands', 'btn-pause', 'btn-restart', 'btn-settings', 'btn-full']) {
    if (!(await page.isVisible('#' + id))) continue;
    await page.mouse.move(5, 5);
    await page.waitForSelector('.tip.hidden', { state: 'attached' });
    await page.hover('#' + id);
    await page.waitForSelector('.tip:not(.hidden)');
    const cov = await page.evaluate(() => {
      const tip = document.querySelector('.tip'), b = tip.getBoundingClientRect();
      const passive = getComputedStyle(tip).pointerEvents === 'none';
      const hit = [];
      for (const c of document.querySelectorAll('button, select, a[href], [role="slider"]')) {
        const q = c.getBoundingClientRect();
        if (!q.width || !q.height || c.closest('.hidden, [hidden]')) continue;
        const x = Math.max(q.left, b.left) + 1, y = Math.max(q.top, b.top) + 1;
        if (x < Math.min(q.right, b.right) && y < Math.min(q.bottom, b.bottom) && document.elementFromPoint(x, y) === tip) hit.push(c.id || c.textContent.trim().slice(0, 20));
      }
      return { passive, hit };
    });
    assert.deepEqual(cov.hit, [], `la spiegazione di ${id} intercetta il clic su ${cov.hit.join(', ')}`);
  }
  await page.mouse.move(5, 5);
  await page.waitForSelector('.tip.hidden', { state: 'attached' });
  await page.click('#stand');

  // ---- Segue te: tasti rapidi e giusti → il tempo sale piano, l'indicatore si muove ----
  const passi = 'fjf jfj';
  for (const ch of passi) { await page.keyboard.type(ch); await page.waitForTimeout(330); }
  const up = await page.evaluate(() => ({ bpm: DDSuonaApp.state.bpm, trace: DDSuonaApp.state.run.follow.trace, trend: document.getElementById('tempo-live').dataset.trend, pct: document.getElementById('tl-pct').textContent }));
  assert.ok(up.bpm > song.now, `Segue te accelera con tasti rapidi: ${song.now} → ${up.bpm}`);
  assert.equal(up.trend, 'up');
  // il dettaglio del pannello (parole e battiti) segue il tempo, non resta a quello di partenza
  assert.equal(await page.textContent('#tempo-read'), `Ora: ${Math.round(D.wpmAt(D.songById('passi'), up.bpm))} parole al minuto · ${up.bpm} battiti al minuto.`);
  assert.equal(await page.textContent('#tl-note'), 'accelera', 'la freccia ha la sua parola');
  assert.notEqual(up.pct, `${song.rec}%`, 'l\'indicatore si muove');
  assert.ok(up.trace.every((p, k, a) => k === 0 || Math.abs(p - a[k - 1]) <= 3.05), 'niente scatti: al massimo 3 punti per nota');
  await shot(page, 'maestro-segue-te');
  // ---- tasti rapidi ma con stonature: il tempo non sale ----
  await page.click('#btn-restart');
  for (const ch of 'dkd kdk') { await page.keyboard.type('x'); await page.keyboard.type(ch); await page.waitForTimeout(330); }
  const flat = await page.evaluate(() => DDSuonaApp.state.run.follow.trace);
  assert.ok(flat.every((p) => p <= song.rec + 0.05), 'con le stonature il tempo non accelera mai ' + JSON.stringify(flat));
  // ---- giro intero con tasti rapidi: tempo raggiunto, record, riepilogo, campana e curiosità ----
  await page.click('#btn-restart');
  const all = await rest(page);
  // rapidi e regolari: ogni nota dura quanto è scritta (il record con Segue te chiede anche regolarità)
  for (const ch of all) { const b = await page.evaluate(() => DDSuonaApp.state.run.note.beats); await page.keyboard.type(ch); await page.waitForTimeout(260 * b); }
  await page.waitForSelector('#results:not(.hidden)');
  const s1 = await page.evaluate(() => DDSuonaApp.state.history.at(-1));
  assert.ok(s1.follow.measured && s1.follow.reachedPct > s1.follow.startPct);
  assert.match(await page.textContent('#res-path'), new RegExp(`2\\. Tempo raggiunto: ${s1.follow.reachedPct}% del brano`));
  assert.match(await page.textContent('#res-path'), /Il tempo ti ha seguito: sei partito dal \d+% e sei arrivato al \d+% del brano/);
  assert.match(await page.textContent('#res-metrics'), /Tempo \(ti segue\)dal \d+% al \d+% del brano/);
  assert.equal((await saved()).songs.passi.bestTempo, s1.follow.reachedBpm, 'record di tempo = tempo raggiunto');
  const bell = await page.textContent('#bell-text');
  assert.match(bell, /^In questo giro hai scritto in media a \d+ parole al minuto \(\d+ caratteri giusti in \d+ secondi, pause e ascolti esclusi\)\. Nello studio di Dhakal e altri, CHI 2018/);
  assert.match(await page.getAttribute('#bell-svg', 'aria-label'), /sotto 26/);
  assert.equal(await page.getAttribute('#bell-svg', 'aria-hidden'), null, 'la curva ha un nome accessibile');
  assert.doesNotMatch(bell, /battit|più veloce del \d/);
  assert.match(await page.textContent('#res-fact'), /^Lo sapevi\? .+ Fonte: .+doi:10\./);
  await shot(page, 'maestro-riepilogo');
  // ---- Tempo fisso: la percentuale scelta resta, i tasti rapidi non la cambiano ----
  await page.click('#btn-again');
  await page.click('[data-tempo="fisso"]');
  assert.equal(await page.isVisible('#pct'), true);
  assert.equal(await page.isVisible('#tempo-live'), false);
  assert.equal(await page.isVisible('#pct-range'), true, 'col tempo fisso compare il cursore');
  assert.equal(await page.textContent('#tempo-label'), 'Tempo fisso:');
  const fixed = await page.evaluate(() => DDSuonaApp.state.bpm);
  for (const ch of 'fjf jfj') { await page.keyboard.type(ch); await page.waitForTimeout(250); }
  assert.equal(await page.evaluate(() => DDSuonaApp.state.bpm), fixed, 'tempo fisso: invariato');
  assert.equal(await page.evaluate(() => DDSuonaApp.state.run.follow), null);
  assert.equal((await saved()).tempoMode, 'fisso');
  await page.click('[data-tempo="segui"]');
  assert.equal((await saved()).tempoMode, 'segui');
  // ---- da tastiera: una sola fermata Tab per gruppo, frecce per scegliere, il fuoco resta sulla scelta ----
  const tabStops = () => page.evaluate(() => ['.tempo-mode', '.listen-at'].map((g) => [...document.querySelectorAll(`${g} [role="radio"]`)].map((b) => b.tabIndex)));
  assert.deepEqual(await tabStops(), [[0, -1], [0, -1]], 'solo la scelta attiva è nel percorso Tab');
  await page.focus('[data-tempo="segui"]');
  await page.keyboard.press('ArrowDown');
  const kbFix = await page.evaluate(() => ({ mode: DDSuonaApp.state.tempoMode, focus: document.activeElement.dataset.tempo || document.activeElement.id }));
  assert.deepEqual(kbFix, { mode: 'fisso', focus: 'fisso' }, 'freccia: sceglie Fisso e il fuoco resta lì');
  assert.deepEqual(await tabStops(), [[-1, 0], [0, -1]]);
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'pct-range', 'da Fisso con Tab si arriva al cursore');
  await page.focus('[data-tempo="fisso"]');
  await page.keyboard.press('ArrowUp');
  await page.focus('[data-tempo="fisso"]');
  await page.keyboard.press('Space');
  assert.deepEqual(await page.evaluate(() => [DDSuonaApp.state.tempoMode, document.activeElement.dataset.tempo]), ['fisso', 'fisso'], 'Spazio: sceglie e il fuoco resta');
  // nome breve, spiegazione come descrizione (non letta due volte)
  assert.deepEqual(await page.evaluate(() => { const b = document.querySelector('[data-tempo="segui"]'); const ids = b.getAttribute('aria-labelledby');
    return [ids && document.getElementById(ids).textContent, b.getAttribute('aria-describedby')]; }), ['Ti segue', 'tm-segui-d']);
  await page.click('[data-tempo="segui"]');
  assert.equal((await saved()).tempoMode, 'segui');

  // ---- ascolto: al tempo del brano per default, «al mio tempo» a scelta (ricordata) ----
  await page.click('#btn-listen');
  await page.waitForFunction(() => DDSuonaApp.state.preview);
  assert.equal(await page.evaluate(() => DDSuonaApp.state.preview.bpm), song.bpm, 'ascolto al 100% del brano');
  assert.match(await status(page), /alla velocità del brano/);
  // (Passi di casa parte dal 100%: i due tempi possono coincidere, si aspetta l'ascolto nuovo)
  const p0 = await page.evaluate(() => DDSuonaApp.state.preview.startedAt);
  await page.click('[data-listen="mio"]');
  await page.waitForFunction((t) => DDSuonaApp.state.preview && DDSuonaApp.state.preview.startedAt !== t, p0);
  assert.equal(await page.evaluate(() => DDSuonaApp.state.preview.bpm === DDSuonaApp.state.bpm), true, '«al mio tempo»: il tempo di gioco');
  assert.equal((await saved()).listenAt, 'mio');
  await page.click('#btn-listen');
  await page.click('[data-listen="brano"]');
  assert.equal(await page.evaluate(() => DDSuonaApp.state.bpm), await page.evaluate(() => DDSuona.bpmForPct(DDSuonaApp.state.song, DDSuona.recommendedPct(DDSuonaApp.state.song))), 'l\'ascolto non cambia il tempo di gioco');

  // ---- maestro: due consigli diversi dai dati veri, mai lo stesso due volte di fila; chiudibile e spegnibile ----
  await useSong(page, 'ode');
  const ode = await rest(page);
  const errAt = new Set();
  for (const [i, ch] of [...ode].entries()) if ('ero'.includes(ch) && errAt.size < 6) errAt.add(i);
  const playWithSlips = async (slip) => {
    const t = await rest(page);
    for (const [i, ch] of [...t].entries()) { if (errAt.has(i)) await page.keyboard.type(slip(ch)); await page.keyboard.type(ch); await page.waitForTimeout(60); }
    await page.waitForSelector('#results:not(.hidden)');
  };
  await playWithSlips((ch) => ({ e: 'r', r: 't', o: 'p' })[ch]);     // stesso dito, tasti vicini? e/r no; r/t sì; o/p no
  const tip1 = await page.evaluate(() => DDSuonaApp.state.lastTip);
  assert.ok(['home', 'reach'].includes(tip1), 'consiglio dai dati: ' + tip1);
  assert.equal(await page.isVisible('#res-maestro'), true);
  assert.match(await page.textContent('#res-maestro'), /^Il maestro: /);
  await shot(page, 'maestro-consiglio-1');
  await page.click('#btn-again');
  assert.equal(await page.getAttribute('#maestro', 'data-tip'), tip1, 'il consiglio resta sul leggio nel giro dopo');
  await shot(page, 'maestro-consiglio-1-leggio');
  await playWithSlips((ch) => ({ e: 'r', r: 't', o: 'p' })[ch]);
  const tip2 = await page.evaluate(() => DDSuonaApp.state.lastTip);
  const shown = await page.evaluate(() => DDSuonaApp.state.fx.filter((e) => e.type === 'maestro').map((e) => e.id));
  const k1 = shown.lastIndexOf(tip1, shown.length - 2);
  assert.ok(shown.at(-1) === tip2 && shown.length - 1 > k1 && k1 >= 0, 'nel giro dopo il consiglio vecchio si sostituisce, mai con lo stesso ' + JSON.stringify(shown));
  assert.ok(shown.every((id, k) => k === 0 || id !== shown[k - 1]), 'nessun consiglio ripetuto di fila ' + JSON.stringify(shown));
  await page.click('#btn-again');
  await shot(page, 'maestro-consiglio-2');
  await page.click('#maestro-close');
  assert.equal(await page.isVisible('#maestro'), false, 'il consiglio si chiude');
  await page.click('#btn-maestro');
  assert.equal((await saved()).maestro, false, 'interruttore ricordato');
  await playWithSlips((ch) => ({ e: 'r', r: 't', o: 'p' })[ch]);
  assert.equal(await page.isVisible('#res-maestro'), false, 'maestro spento: nessun consiglio');
  assert.equal(await page.isVisible('#maestro'), false);
  await page.click('#btn-again');
  await page.click('#btn-maestro');
  // respiro a fine frase (Santa Lucia: ogni frase finisce con un respiro di un battito): senza altri consigli arriva la
  // postura (o una curiosità, a turno); cambiando brano il consiglio vecchio sparisce
  await useSong(page, 'santa-lucia');
  assert.equal(await page.isVisible('#maestro'), false);
  // a tempo e senza stonature: i dati del giro non danno consigli, resta il respiro
  const ph0 = await page.evaluate(() => DDSuonaApp.state.run.piece.phrases[0].notes.map((n) => ({ ch: n.ch, ms: n.beats * 60000 / DDSuonaApp.state.bpm })));
  for (const n of ph0) { await page.keyboard.type(n.ch); await page.waitForTimeout(n.ms * 0.6); }
  await page.waitForSelector('#maestro:not(.hidden)');
  assert.match(await page.getAttribute('#maestro', 'data-tip'), /^(posture|fact)/, 'il respiro di fine frase arriva al maestro');
  await useSong(page, 'funiculi');
  assert.equal(await page.isVisible('#maestro'), false, 'cambiando brano il consiglio vecchio sparisce');

  // ---- pianista: traguardo a parte, segno sulla scheda del catalogo ----
  await useSong(page, 'prova-tenute');
  await page.click('#btn-pianist');
  await page.click('#stand');
  for (const k of ['f', 'j', 'f', 'j']) { await page.keyboard.down(k); await page.waitForTimeout(900); await page.keyboard.up(k); }
  await page.waitForSelector('#results:not(.hidden)');
  assert.match(await page.textContent('#res-pianist'), /^Pianista: note lunghe tenute 4 su 4 \(100%\), migliore 100%\. Traguardo raggiunto: «Prova tenute» completato da pianista\./);
  const sp = await saved();
  assert.deepEqual([sp.pianistSongs['prova-tenute'].kept, sp.pianistSongs['prova-tenute'].total], [4, 4]);
  assert.equal(sp.songs['prova-tenute'].runs, 1, 'il giro normale conta come sempre');
  await page.click('#btn-songs');
  assert.match(await page.textContent('[data-song="prova-tenute"] .s-pianist'), /Completato da pianista · 4 su 4 note lunghe tenute/);
  assert.match(await page.getAttribute('.song[data-song="prova-tenute"]', 'aria-label'), /Completato da pianista/);
  await page.evaluate(() => document.querySelector('.song[data-song="prova-tenute"]').scrollIntoView({ block: 'center' }));
  await shot(page, 'maestro-scheda-pianista');
  await page.click('#cat-close');
  await page.click('#btn-again');
  await page.click('#btn-pianist');
  // modalità accesa solo sull'ultima nota: il giro non vale per il traguardo
  await page.click('#stand');
  for (const k of ['f', 'j', 'f']) { await page.keyboard.type(k); await page.waitForTimeout(150); }
  await page.click('#btn-pianist');
  await page.click('#stand');
  await page.keyboard.down('j'); await page.waitForTimeout(900); await page.keyboard.up('j');
  await page.waitForSelector('#results:not(.hidden)');
  assert.match(await page.textContent('#res-pianist'), /^Pianista: modalità cambiata a giro iniziato, questo giro non conta/);
  assert.equal((await saved()).pianistSongs['prova-tenute'].runs, 1, 'il giro con la modalità accesa a metà non entra nel traguardo');
  await page.click('#btn-again');
  await page.click('#btn-pianist');

  // ---- Spazio e respiri: grandi e leggibili in tutti i palchi (contrasto ≥ 4,5:1) ----
  await useSong(page, 'santa-lucia');
  const vis = await page.evaluate(() => {
    const lum = (c) => { const m = c.match(/[\d.]+/g).map(Number); const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(m[0]) + 0.7152 * f(m[1]) + 0.0722 * f(m[2]); };
    const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
    const probe = document.createElement('i'); document.body.appendChild(probe);
    const color = (v) => { probe.style.color = v; return getComputedStyle(probe).color; };
    const out = {};
    for (const st of ['classica', 'pop', 'elettronica', 'popolare']) {
      document.body.dataset.stage = st;
      const paper = color(getComputedStyle(document.body).getPropertyValue('--sheet-solid').trim() || getComputedStyle(document.body).getPropertyValue('--paper').trim());
      const step = parseFloat(getComputedStyle(document.getElementById('score')).getPropertyValue('--step'));
      const spk = document.querySelector('#melody .col.sp:not(.done) .spk'), sr = spk.getBoundingClientRect();
      const br = document.querySelector('#melody .col.breath .breath-mark'), brr = br.getBoundingClientRect();
      const glyph = getComputedStyle(br.querySelector('circle')).fill;
      out[st] = { w: sr.width / step, h: sr.height / step, spk: ratio(getComputedStyle(spk).backgroundColor, paper), bw: brr.width / step, br: ratio(glyph, paper) };
    }
    probe.remove();
    return out;
  });
  for (const [st, v] of Object.entries(vis)) {
    assert.ok(v.w >= 0.6 && v.h >= 0.35, `${st}: Spazio largo e alto come le lettere ${JSON.stringify(v)}`);
    assert.ok(v.spk >= 4.5 && v.br >= 4.5, `${st}: contrasto di Spazio e respiro ≥ 4,5:1 ${JSON.stringify(v)}`);
    assert.ok(v.bw >= 0.3, `${st}: respiro largo almeno un terzo di passo ${JSON.stringify(v)}`);
  }
  await page.evaluate(() => { document.body.dataset.stage = DDSuona.genreOf(DDSuonaApp.state.song).stage; });
  assert.deepEqual(errors, []);
  await page.close();
  tempoForce = 'fisso'; listenForce = 'mio'; fixtureModes = false;
  console.log('Segue te, tempo fisso, ascolto, pianista, maestro, leggio unico, spazi e respiri: ok');
}

// ====================== 1920x1080: colonna allineata, tutto in vista, passaggio veloce ======================
w1920: {
  if (skipBlock('w1920')) break w1920;
  settingsForce = 'open';
  const { page, errors } = await open({ width: 1920, height: 1080 });
  await assertAligned(page, '1920 a riposo');
  const vis = await page.evaluate(() => ({ kb: document.getElementById('keyboard').getBoundingClientRect().bottom, vh: innerHeight }));
  assert.ok(vis.kb <= vis.vh, '1920: tastiera in vista ' + JSON.stringify(vis));
  await page.click('#btn-songs');
  await page.click('.song[data-song="per-elisa"]');
  // semicrome fitte ma leggibili, crome puntate tre volte più larghe; scorrimento che aspetta sulla nota
  const g = await page.evaluate(() => { const L = [...document.querySelectorAll('#melody .col')].map((c) => parseFloat(c.style.left)); return L.slice(1, 10).map((x, k) => Math.round((x - L[k]) * 10) / 10); });
  assert.ok(g.every((x) => Math.abs(x - g[0]) < 0.5) && g[0] >= 36, 'Per Elisa a passo regolare: tutte le lettere alla stessa distanza ' + JSON.stringify(g));
  // con la modalità pianista le distanze seguono le durate
  await page.click('#btn-pianist');
  const gp = await page.evaluate(() => { const L = [...document.querySelectorAll('#melody .col')].map((c) => parseFloat(c.style.left)); return L.slice(1, 10).map((x, k) => Math.round((x - L[k]) * 10) / 10); });
  assert.ok(Math.abs(gp[8] - 3 * gp[0]) < 1 && gp[0] >= 36, 'Per Elisa da pianista: semicroma leggibile, croma puntata = tre semicrome ' + JSON.stringify(gp));
  await page.click('#btn-pianist');
  for (let k = 0; k < 4; k++) await page.keyboard.type((await st(page)).expected);
  await page.waitForFunction(() => DDSuonaApp.state.follow.due, null, { timeout: 3000 });
  await page.waitForTimeout(200);
  await assertAligned(page, '1920 dopo lo scorrimento');
  assert.deepEqual(errors, []);
  await page.close();
  console.log('1920: colonna allineata e passaggi veloci: ok');
}

// ====================== Leggio in uno schermo: impostazioni a scomparsa, schermo intero ======================
schermo: {
  if (skipBlock('schermo')) break schermo;
  tempoForce = null; listenForce = null; settingsForce = null; fixtureModes = false;
  for (const [w, h] of [[1366, 768], [1920, 1080]]) {
    const { page, errors } = await open({ width: w, height: h });
    // al caricamento: pannello chiuso, testata e comandi su una riga, spartito e tastiera interi nello schermo
    const geo = await page.evaluate(() => {
      const R = (s) => document.querySelector(s).getBoundingClientRect();
      const row = (sel) => [...document.querySelectorAll(sel)].filter((e) => e.getClientRects().length && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0)
        .map((e) => Math.round(e.getBoundingClientRect().top + e.getBoundingClientRect().height / 2));
      return { vh: innerHeight, scrollY, desk: R('#desk'), stand: R('#stand'), kb: R('#keyboard'), head: R('main > .head'), tb: R('.toolbar'),
        settings: getComputedStyle(document.getElementById('settings')).display, expanded: document.getElementById('btn-settings').getAttribute('aria-expanded'),
        headRow: row('main > .head h1, #piece-meta, #btn-songs, #scope-all'), tbRow: row('.toolbar > button, .toolbar > .run-actions, .toolbar > .tempo-now') };
    });
    assert.equal(geo.settings, 'none', `${w}: pannello Impostazioni chiuso al primo accesso`);
    assert.equal(geo.expanded, 'false');
    assert.ok(geo.scrollY === 0 && geo.desk.top >= 0 && geo.desk.bottom <= geo.vh && geo.kb.bottom <= geo.desk.bottom && geo.stand.top >= geo.desk.top,
      `${w}x${h}: spartito e tastiera interi nello schermo senza scorrere ` + JSON.stringify({ desk: [geo.desk.top, geo.desk.bottom], kb: geo.kb.bottom, vh: geo.vh }));
    assert.ok(Math.max(...geo.headRow) - Math.min(...geo.headRow) <= 6 && geo.head.height <= 52, `${w}: titolo, informazioni e frasi su una riga ` + JSON.stringify(geo.headRow));
    assert.ok(Math.max(...geo.tbRow) - Math.min(...geo.tbRow) <= 6 && geo.tb.height <= 52, `${w}: comandi principali su una riga ` + JSON.stringify(geo.tbRow));
    assert.ok(geo.desk.height >= geo.vh * 0.62, `${w}: il riquadro prende la maggior parte dello schermo (${Math.round(geo.desk.height)} px)`);
    await shot(page, `schermo-${w}-chiuso`);
    // pannello: si apre, i comandi ci sono, la scelta si ricorda
    await page.click('#btn-settings');
    assert.equal(await page.isVisible('#settings'), true);
    for (const sel of ['[data-listen="mio"]', '[data-tempo="fisso"]', '#btn-scroll', '#btn-pianist', '#btn-lyrics', '#btn-maestro']) assert.equal(await page.isVisible(sel), true, `nel pannello: ${sel}`);
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('dieciDita.suona.v2')).settings), true, 'pannello aperto ricordato');
    const open1 = await page.evaluate(() => ({ kb: document.getElementById('keyboard').getBoundingClientRect().bottom, desk: document.getElementById('desk').getBoundingClientRect(), vh: innerHeight }));
    assert.ok(open1.kb <= open1.desk.bottom + 1, `${w}: con il pannello aperto la tastiera resta nel riquadro`);
    await shot(page, `schermo-${w}-impostazioni`);
    await page.reload();
    await page.waitForFunction(() => window.DDSuonaApp);
    assert.equal(await page.isVisible('#settings'), true, 'dopo il ricaricamento il pannello è ancora aperto');
    await page.click('#btn-settings');
    assert.equal(await page.isVisible('#settings'), false);
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('dieciDita.suona.v2')).settings), false, 'pannello chiuso ricordato');
    assert.deepEqual(errors, []);
    await page.close();
  }
  // schermo intero: Fullscreen API (o ripiego CSS), solo striscia, tastiera e una piccola barra; Esc esce senza pausa
  for (const mode of ['api', 'css']) {
    const { page, errors } = await open({ width: 1366, height: 768 });
    if (mode === 'css') await page.evaluate(() => { window.DD_FS_FORCE = 'css'; });
    await page.focus('#catcher');
    await page.keyboard.type('f');
    await page.click('#btn-full');
    await page.waitForFunction(() => document.body.dataset.fs);
    // il puntatore va via dal pulsante: la sua spiegazione al passaggio prenderebbe il primo Esc (comportamento voluto)
    await page.mouse.move(5, 400);
    const fs1 = await page.evaluate(() => {
      const R = (s) => document.querySelector(s).getBoundingClientRect();
      const vis = (s) => { const e = document.querySelector(s); return !!e && e.getClientRects().length > 0 && getComputedStyle(e).display !== 'none' && getComputedStyle(e).visibility !== 'hidden'; };
      // nel ripiego CSS il leggio copre la pagina: al centro della testata c'è il leggio, non il titolo
      const h = document.querySelector('main > .head').getBoundingClientRect();
      const top = document.elementFromPoint(h.left + h.width / 2, Math.max(1, h.top + h.height / 2));
      return { fs: document.body.dataset.fs, api: document.fullscreenElement && document.fullscreenElement.id, play: R('#play'), desk: R('#desk'), kb: R('#keyboard'), vw: innerWidth, vh: innerHeight,
        listen: vis('#btn-listen'), settings: vis('#settings'), hands: vis('#btn-hands'), pause: vis('#btn-pause'), full: vis('#btn-full'), title: document.getElementById('fs-title').textContent,
        label: document.getElementById('btn-full').getAttribute('aria-label'), covered: !!(top && top.closest('#play')), focus: document.activeElement.id };
    });
    assert.equal(fs1.fs, mode === 'css' ? 'css' : (fs1.api === 'play' ? 'api' : 'css'), 'schermo intero attivo ' + JSON.stringify(fs1));
    if (mode === 'api') assert.equal(fs1.api, 'play', 'Fullscreen API sul leggio');
    assert.ok(fs1.covered && fs1.play.top <= 0 && fs1.play.height >= fs1.vh - 1, 'il leggio copre tutto lo schermo ' + JSON.stringify(fs1.play));
    assert.ok(!fs1.listen && !fs1.settings && !fs1.hands && fs1.pause && fs1.full, 'solo una piccola barra: titolo, tempo, pausa, uscita ' + JSON.stringify(fs1));
    assert.ok(fs1.title.length > 0 && fs1.label === 'Esci dallo schermo intero');
    assert.ok(fs1.desk.bottom <= fs1.vh && fs1.desk.height >= fs1.vh * 0.85 && fs1.kb.bottom <= fs1.desk.bottom, 'striscia e tastiera grandi, tutto in vista ' + JSON.stringify(fs1.desk));
    assert.equal(fs1.focus, 'catcher', 'si continua a scrivere');
    // fuori dal leggio niente è raggiungibile con Tab (nel ripiego CSS la pagina resta sotto)
    const outside = await page.evaluate(() => ['header.site', 'main > .head', 'footer'].map((s) => { const e = document.querySelector(s); return !e || e.inert; }));
    assert.deepEqual(outside, [true, true, true], 'in schermo intero testata e piede sono inerti');
    const p0 = (await st(page)).pos;
    await page.keyboard.type((await st(page)).expected);
    assert.equal((await st(page)).pos, p0 + 1, 'in schermo intero le note suonano');
    await shot(page, `schermo-intero-${mode}`);
    // Esc: esce dallo schermo intero, il giro non va in pausa
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.body.dataset.fs && !document.fullscreenElement);
    assert.equal((await st(page)).paused, false, 'Esc in schermo intero esce senza mettere in pausa');
    assert.equal(await page.getAttribute('#btn-full', 'aria-pressed'), 'false');
    // un Esc subito dopo (il browser che lo passa anche alla pagina) non mette in pausa; più tardi Esc torna la pausa
    await page.keyboard.press('Escape');
    assert.equal((await st(page)).paused, false, 'Esc arrivato insieme all\'uscita: nessuna pausa');
    await page.waitForTimeout(500);
    await page.keyboard.press('Escape');
    assert.equal((await st(page)).paused, true, 'fuori dallo schermo intero Esc mette in pausa');
    await page.keyboard.press('Escape');
    // a fine giro si esce dallo schermo intero: il riepilogo ha bisogno della pagina
    await page.click('#btn-full');
    await page.waitForFunction(() => document.body.dataset.fs);
    await page.focus('#catcher');
    await playRest(page);
    await page.waitForFunction(() => !document.body.dataset.fs && !document.fullscreenElement);
    assert.equal(await page.isVisible('#results'), true, 'fine giro: fuori dallo schermo intero, riepilogo in vista');
    await page.waitForTimeout(300);   // il fullscreenchange arriva dopo: il fuoco deve restare sul riepilogo
    assert.equal(await page.evaluate(() => document.activeElement.id), 'res-title', 'fine giro in schermo intero: fuoco sul riepilogo');
    assert.deepEqual(await page.evaluate(() => ['header.site', 'main > .head', 'footer'].map((s) => { const e = document.querySelector(s); return !!e && e.inert; })), [false, false, false], 'fuori dallo schermo intero la pagina torna attiva');
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log('leggio in uno schermo e schermo intero: ok');
}

// ====================== Passaggi fitti: Segue te non corre, preavviso, travature ======================
ritmo: {
  if (skipBlock('ritmo')) break ritmo;
  tempoForce = null; listenForce = null; settingsForce = null;
  const { page, errors } = await open({ width: 1366, height: 768 });
  // Passi di casa (il primo brano): nessun passaggio fitto, nessuna croma
  assert.equal(await page.evaluate(() => DDSuonaApp.state.song.id), 'passi');
  assert.deepEqual(await page.evaluate(() => [document.querySelectorAll('#melody .dense-mark').length, document.querySelectorAll('#melody .col.short').length]), [0, 0]);
  // Fra Martino: segno «più fitto» fermo sopra la prima croma dei due passaggi, travature sotto le crome
  await useSong(page, 'fra-martino');
  const marks = await page.evaluate(() => [...document.querySelectorAll('#melody .col.dense')].map((c) => {
    const m = c.querySelector('.dense-mark').getBoundingClientRect(), ch = c.querySelector('.ch').getBoundingClientRect();
    return { ph: +c.dataset.phrase, i: +c.dataset.i, text: c.querySelector('.dense-mark').textContent, above: m.bottom <= ch.top + 1, w: m.width };
  }));
  assert.deepEqual(marks.map((m) => [m.ph, m.i, m.text]), [[1, 6, 'più fitto'], [2, 0, 'più fitto']]);
  assert.ok(marks.every((m) => m.above && m.w > 20), 'il segno sta sopra la lettera ' + JSON.stringify(marks));
  const beams = await page.evaluate(() => [...document.querySelectorAll('#melody .col')].map((c) => {
    const b = c.querySelector('.beam'), d = c.querySelector('.dur').getBoundingClientRect(), r = b.getBoundingClientRect();
    return { beam: c.dataset.beam || null, short: c.classList.contains('short'), w: r.width, shown: getComputedStyle(b).display !== 'none', dw: d.width, sameRow: Math.abs(r.top - d.top) < 1.5 };
  }));
  assert.ok(beams.every((b) => (b.beam === '1') === b.short), 'travatura su tutte e sole le crome');
  assert.ok(beams.filter((b) => b.beam).every((b) => b.shown && b.w >= b.dw - 0.5 && b.sameRow), 'travatura visibile, all\'altezza della barretta');
  const q = beams.find((b) => !b.short && !b.beam), e8 = beams.find((b) => b.short);
  assert.ok(e8.dw <= q.dw * 0.55, `barretta della croma al massimo metà della semiminima: ${e8.dw} / ${q.dw}`);
  // ascolto della frase 2: la riga di stato avvisa al passaggio fitto
  await pickPhrase(page, 1);
  await page.click('#btn-listen');
  await page.waitForFunction(() => /Ora le note sono più vicine/.test(document.getElementById('status').textContent), null, { timeout: 9000 });
  await page.click('#btn-listen');
  // frase 3 da sola: comincia con le crome, segno e avviso dalla prima nota (passaggi calcolati sul brano intero)
  await pickPhrase(page, 2);
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#melody .col.dense')].map((c) => [+c.dataset.phrase, +c.dataset.i])), [[2, 0]], 'frase 3: segno sulla prima nota');
  assert.match(await status(page), /Ora le note sono più vicine/, 'giro della frase 3: avviso alla partenza');
  await page.click('#btn-listen');
  await page.waitForFunction(() => DDSuonaApp.state.preview && /Ascolta .*Ora le note sono più vicine/.test(document.getElementById('status').textContent), null, { timeout: 5000 });
  await page.click('#btn-listen');
  // brano intero: salto della striscia all'inizio della frase 3 = avviso, sia suonando sia in ascolto da lì
  await useSong(page, 'fra-martino');
  await page.focus('#score');
  await page.keyboard.press('PageDown');
  await page.keyboard.press('PageDown');
  assert.equal(await page.evaluate(() => DDSuonaApp.state.run.playedNotes), 20);
  assert.match(await status(page), /Si riparte da .*Ora le note sono più vicine/, 'salto sulle crome: avviso');
  await page.click('#btn-listen');
  assert.equal(await page.evaluate(() => DDSuonaApp.state.preview && DDSuonaApp.state.preview.base), 20);
  assert.match(await status(page), /Ascolta .*Ora le note sono più vicine/, 'ascolto dalla prima croma: avviso subito');
  await page.click('#btn-listen');
  // giro della frase 2 al proprio passo (una nota ogni 900 ms, senza aspettare lo scorrimento)
  await pickPhrase(page, 1);
  const seen = [];
  for (let k = 0; k < 12; k++) {
    const s = await st(page);
    if (s.done) break;
    await page.keyboard.type(s.expected);
    seen.push(await page.evaluate(() => { const S = DDSuonaApp.state, a = S.follow.anchor; return {
      pos: S.run.pos, status: document.getElementById('status').textContent, dense: document.getElementById('tempo-live').dataset.dense || null,
      pct: document.getElementById('tl-pct').textContent, wpm: document.getElementById('tl-note').textContent,
      nps: a ? a.bpm / 60 / (a.toBeat - a.fromBeat) : null, rate: S.run.follow.rate, bpm: S.bpm, scroll: a ? a.bpm : null, mb: a ? a.measureBpm : null }; }));
    if (k === 7) await shot(page, 'ritmo-tempo-che-cala');
    if (k < 11) await page.waitForTimeout(900);
  }
  const at6 = seen.find((x) => x.pos === 6);
  assert.match(at6.status, /Ora le note sono più vicine: vai al tuo passo/, 'avviso prima della prima croma');
  const crome = seen.filter((x) => x.pos >= 7 && x.pos <= 10);
  assert.ok(crome.length === 4 && crome.every((x) => x.dense === 'on' && x.wpm === 'note fitte'), 'indicatore: note fitte ' + JSON.stringify(crome));
  assert.ok(crome.every((x) => x.scroll < x.bpm), 'lo scorrimento rallenta sulle crome');
  assert.ok(seen.every((x) => x.nps === null || !x.rate || x.nps <= x.rate * 1.15 + 1e-6), 'mai più del 15% oltre le note al secondo dimostrate ' + JSON.stringify(seen));
  assert.ok(seen.every((x) => x.mb === null || x.mb === x.bpm), 'le attese si misurano al tempo seguito, non a quello dello scorrimento');
  assert.ok(parseInt(crome[0].pct, 10) < parseInt(at6.pct, 10), `percentuale che cala: ${at6.pct} → ${crome[0].pct}`);
  assert.ok(seen.filter((x) => x.pos > 10).every((x) => !x.dense), 'finite le crome l\'indicatore torna normale');
  const said = seen.filter((x) => /Ora le note sono più vicine/.test(x.status));
  assert.ok(said.length >= 1 && seen.at(-1) && !/Ora le note sono più vicine/.test(seen.find((x) => x.pos === 11).status), 'una volta, poi la riga si toglie');
  // Tempo fisso: fedele allo spartito, nessun tetto
  await page.waitForSelector('#results:not(.hidden)');
  // limite rigoroso: un tetto di pochi decimi sotto il tempo seguito vale per lo scorrimento, l'indicatore resta normale
  await useSong(page, 'fra-martino');
  await page.keyboard.type((await st(page)).expected);
  await page.evaluate(() => { const f = DDSuonaApp.state.run.follow; f.scrollBpm = () => f.bpm - 0.3; });
  await page.keyboard.type((await st(page)).expected);
  const tight = await page.evaluate(() => { const S = DDSuonaApp.state, a = S.follow.anchor; return { scroll: a.bpm, mb: a.measureBpm, bpm: S.bpm, dense: document.getElementById('tempo-live').dataset.dense || null }; });
  assert.ok(Math.abs(tight.scroll - (tight.bpm - 0.3)) < 1e-9 && tight.mb === tight.bpm && tight.dense === null, 'tetto applicato anche sotto mezzo battito ' + JSON.stringify(tight));
  await useSong(page, 'fra-martino');
  await page.click('#btn-settings');
  await page.click('[data-tempo="fisso"]');
  await pickPhrase(page, 1);
  for (let k = 0; k < 8; k++) { await page.keyboard.type((await st(page)).expected); await page.waitForTimeout(150); }
  const fx = await page.evaluate(() => { const S = DDSuonaApp.state; return [S.follow.anchor.bpm, S.bpm, S.scrollBpm || null]; });
  assert.deepEqual(fx, [fx[1], fx[1], null], 'tempo fisso: lo scorrimento resta al tempo scelto');
  await page.click('[data-tempo="segui"]');
  // movimento ridotto: lo stesso segno, fermo
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await useSong(page, 'fra-martino');
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#melody .dense-mark')].map((m) => [m.textContent, getComputedStyle(m).animationName, getComputedStyle(m).display !== 'none'])),
    [['più fitto', 'none', true], ['più fitto', 'none', true]]);
  await page.emulateMedia({ reducedMotion: null });
  assert.deepEqual(errors, []);
  await page.close();
  console.log('passaggi fitti, preavviso, travature: ok');
}

await browser.close();
server.close();
console.log('e2e suona: tutto ok');
