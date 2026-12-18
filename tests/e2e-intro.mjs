// e2e dell'animazione «Guarda come si fa» (js/mani3d/intro*.js) dentro Suona.
// Server statico interno su loopback, Chromium con WebGL software (SwiftShader: pochi fotogrammi al secondo, quindi i
// momenti della storia si controllano con il tempo fermo, DDIntro.renderAt).
//   node tests/e2e-intro.mjs
//   SHOTS=/tmp/intro node tests/e2e-intro.mjs     # anche le schermate dei momenti principali
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, launchOptions } from './pw.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = process.env.SHOTS || '';
const KEY = 'dieciDita.intro.v1';
const SUONA = 'dieciDita.suona.v2';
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
const PAGE = ORIGIN + '/suona.html';

let failures = 0;
function check(cond, msg) { if (cond) console.log('  ok  ' + msg); else { failures++; console.log('  NO  ' + msg); } }
const browser = await chromium.launch(launchOptions(['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required']));
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const samples = fs.existsSync(path.join(ROOT, 'samples/C4.mp3'));

/** Suona con le mani piatte (la scena dell'animazione è a parte). force: DD_INTRO_FORCE; guide: guida già vista. */
async function open({ force = 'auto', guide = false, reduced = false, noWebgl = false, url = PAGE, viewport = { width: 1366, height: 768 }, hands = '2d', route = null } = {}) {
  const ctx = await browser.newContext({ viewport, reducedMotion: reduced ? 'reduce' : 'no-preference' });
  if (route) await route(ctx);
  await ctx.addInitScript(([f, g, nw, k, hd]) => {
    window.DD_HANDS_FORCE = hd;
    // contesti WebGL creati dalla pagina: a finestra chiusa devono essere tutti persi (distrutti)
    window.__gl = [];
    const gc = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...a) { const c = gc.call(this, type, ...a); if (c && /webgl/.test(type) && !window.__gl.includes(c)) window.__gl.push(c); return c; };
    if (f) window.DD_INTRO_FORCE = f;
    if (g && !localStorage.getItem(k)) localStorage.setItem(k, JSON.stringify({ v: 2, guide: true }));
    if (nw) {
      const orig = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, ...a) { return /webgl/.test(type) ? null : orig.call(this, type, ...a); };
    }
  }, [force, guide, noWebgl, SUONA, hands]);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(url);
  await page.waitForFunction(() => window.DDIntro && window.DDSuonaApp);
  return { ctx, page, errors };
}
const st = (page) => page.evaluate(() => window.DDIntro.state);
const canvases = (page) => page.evaluate(() => document.querySelectorAll('#iv canvas').length);
const waitPhase = (page, p, timeout = 90000) => page.waitForFunction((p) => window.DDIntro.state.phase === p || window.DDIntro.state.errors.length > 0, p, { timeout });

// ---------- 1. Primissima visita: prima la guida (aperta da Suona), sopra l'animazione ----------
console.log('Primo accesso');
{
  const { ctx, page, errors } = await open();
  await page.waitForFunction(() => window.DDIntro.state.open);
  let s = await st(page);
  check(s.open && s.mode === 'film', `si apre da sola alla prima visita, con la scena 3D (${s.mode})`);
  check(await page.evaluate(() => !document.getElementById('intro').classList.contains('hidden')), 'la guida iniziale è aperta sotto');
  await waitPhase(page, 'poster');
  s = await st(page);
  check(s.phase === 'poster', `senza un clic aspetta il pulsante Guarda (audio permesso solo dopo un gesto): ${s.phase}`);
  check(await page.evaluate(() => getComputedStyle(document.getElementById('iv')).zIndex > getComputedStyle(document.getElementById('intro')).zIndex), 'la finestra sta sopra la guida');
  check(await page.evaluate(() => document.activeElement && document.activeElement.id === 'iv-play'), 'il fuoco è sul pulsante Guarda');
  await page.click('#iv-play');
  await waitPhase(page, 'playing');
  // il tempo segue l'orologio audio: con il disegno software sotto carico l'avvio può tardare, quindi si aspetta
  // fino a 6 s che avanzi di mezzo secondo invece di misurare una finestra fissa
  const t1 = (await st(page)).time;
  await page.waitForFunction((t) => window.DDIntro.state.time > t + 0.5, t1, { timeout: 6000 }).catch(() => {});
  const t2 = (await st(page)).time;
  check(t2 > t1 + 0.5, `il tempo scorre (${t1} → ${t2})`);
  if (samples) {
    const n = await page.evaluate(() => ({ log: window.DDIntro.piano.log.filter((e) => e.type === 'note').length, want: window.DDIntro.script().notes.length, status: window.DDIntro.piano.status }));
    check(n.status === 'ready' && n.log === n.want, `il pianoforte ha in calendario tutte le note del copione (${n.log}/${n.want})`);
  } else console.log('  --  campioni del pianoforte assenti: ./samples/fetch.sh per controllare le note');
  // i tasti non arrivano a Suona mentre la finestra è aperta
  await page.keyboard.press('f');
  check(await page.evaluate(() => !(window.DDSuonaApp.state.run && window.DDSuonaApp.state.run.begun)), 'un tasto premuto non fa partire il brano sotto');
  check(await page.evaluate(() => window.DDSuonaApp.state.intro.open), 'Esc o i tasti non chiudono la guida sotto (solo la finestra in cima)');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !window.DDIntro.state.open);
  check(await canvases(page) === 0, 'chiusa: nessuna tela rimasta');
  check(await page.evaluate(() => window.DDSuonaApp.state.intro.open), 'Esc ha chiuso solo l\'animazione, la guida resta');
  check(await page.evaluate(() => document.activeElement && document.activeElement.id === 'intro-title'), 'il fuoco torna alla guida');
  check(await page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '{}').seen === true, KEY), `ricordata in ${KEY}`);
  check(await page.evaluate(() => window.DDIntro.piano === null), 'audio dell\'animazione chiuso');
  // seconda visita: non si riapre
  await page.reload();
  await page.waitForFunction(() => window.DDIntro && window.DDSuonaApp);
  await page.waitForTimeout(500);
  check(!(await st(page)).open, 'alla visita dopo non si apre da sola');
  check(errors.length === 0, `nessun errore nella pagina (${errors.join(' | ')})`);
  await ctx.close();
}

// ---------- 2. Dal pulsante: storia, sottotitoli, Rivedi, fine, Salta ----------
console.log('Dal pulsante');
{
  const { ctx, page, errors } = await open({ guide: true });
  await page.waitForTimeout(300);
  check(!(await st(page)).open, 'guida già vista: non si apre da sola');
  check(await page.isVisible('#btn-howto'), 'pulsante «Guarda come si fa» nell\'intestazione');
  await page.click('#btn-howto');
  await waitPhase(page, 'playing');
  const s = await st(page);
  check(s.mode === 'film' && s.phase === 'playing', 'dal pulsante parte subito');
  check(await canvases(page) === 1, 'una sola tela');
  // momenti della storia a tempo fermo
  const at = async (t) => page.evaluate((t) => { window.DDIntro.renderAt(t); return { sub: window.DDIntro.state.sub, act: window.DDIntro.actAt(t), probe: window.DDIntro.scene.probe(), line: window.DDIntro.lineAt(t) }; }, t);
  const script = await page.evaluate(() => window.DDIntro.script());
  const dur = await page.evaluate(() => window.DDIntro.DURATION);
  check(dur >= 10 && dur <= 15, `breve: ${dur} secondi`);
  const hunt = script.presses.filter((p) => p.kind === 'hunt');
  const fluent = script.presses.filter((p) => p.kind === 'fluent');
  check(hunt.length === 9 && hunt.filter((p) => p.wrong).length === 2, `atto 1: nove tasti cercati, due sbagliati (${hunt.length})`);
  check(new Set(hunt.map((p) => p.finger)).size === 1, 'atto 1: un dito solo');
  check(new Set(fluent.map((p) => p.finger)).size >= 8, `atto 3: dieci dita (${new Set(fluent.map((p) => p.finger)).size} dita diverse)`);
  const wrong = script.notes.filter((n) => n.wrong);
  check(wrong.length === 2, 'atto 1: due note stonate');
  check(script.lines[1].startsWith(script.lines[0]), `le dieci dita suonano la stessa frase («${script.lines[0]}» → «${script.lines[1]}»)`);
  const gaps = (ps) => { const g = []; for (let i = 1; i < ps.length; i++) g.push(ps[i].t - ps[i - 1].t); return g; };
  const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  check(avg(gaps(fluent)) < avg(gaps(hunt)) / 1.5, `atto 3 più veloce e a tempo (${avg(gaps(fluent)).toFixed(2)} s contro ${avg(gaps(hunt)).toFixed(2)} s)`);
  let p = await at(hunt[0].t);
  check(p.probe.pressed.includes(hunt[0].id), `a ${hunt[0].t} s il tasto «${hunt[0].id}» è giù`);
  check(!p.probe.leftInView, 'atto 1: l\'altra mano è fuori dalla tastiera');
  const w = hunt.find((h) => h.wrong);
  p = await at(w.t + 0.05);
  check(p.probe.pressed.includes(w.id) && p.probe.red.includes(w.id), `il tasto sbagliato «${w.id}» si preme e diventa rosso`);
  check(p.line.wrong && p.line.done === 3, `riga di testo: la lettera da scrivere diventa rossa (${JSON.stringify(p.line)})`);
  p = await at(w.t + 1.2);
  check(!p.probe.red.length, 'poi il rosso sparisce');
  p = await at(fluent[5].t);
  check(p.probe.pressed.includes(fluent[5].id), `atto 3: tasto «${fluent[5].id}» giù a tempo`);
  check(p.act === 3 && p.probe.leftInView, 'atto 3: tutte e due le mani sulla tastiera');
  p = await at(2);
  check(p.sub === 'Con un dito solo cerchi ogni tasto.', `sottotitolo all'inizio: «${p.sub}»`);
  p = await at(7.5);
  check(/dieci dita/.test(p.sub), `sottotitolo delle dieci dita: «${p.sub}»`);
  p = await at(dur - 0.2);
  check(/a tempo/.test(p.sub), `sottotitolo finale: «${p.sub}»`);
  check(p.line.done === script.lines[1].length, `alla fine la frase è tutta suonata (${p.line.done}/${script.lines[1].length})`);
  check(await page.evaluate(() => !document.querySelector('#iv .iv-pic-head, #iv [class*="monitor"]')), 'niente sagoma, scrivania o monitor');
  if (SHOTS) {
    for (const t of [2, 3.1, 7.6, 12]) {
      await at(t);
      await page.waitForTimeout(350);
      await page.screenshot({ path: path.join(SHOTS, `intro-${String(t).replace('.', '_')}.png`) });
    }
  }
  // Rivedi: riparte da capo
  await page.click('#iv-replay');
  await waitPhase(page, 'playing');
  await page.waitForTimeout(400);
  const tr = (await st(page)).time;
  check(tr !== null && tr < 3, `Rivedi riparte dall'inizio (${tr})`);
  // fine: schermata con Inizia a suonare e Rivedi
  await page.evaluate(() => window.DDIntro.seek(window.DDIntro.DURATION - 0.3));
  await waitPhase(page, 'end', 30000);
  check((await st(page)).phase === 'end', 'alla fine compare la schermata finale');
  check(await page.isVisible('#iv-go') && await page.isVisible('#iv-again'), 'Inizia a suonare e Rivedi visibili');
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'intro-fine.png') });
  await page.click('#iv-again');
  await waitPhase(page, 'playing');
  check((await st(page)).phase === 'playing', 'Rivedi dalla schermata finale');
  await page.click('#iv-skip');
  await page.waitForFunction(() => !window.DDIntro.state.open);
  check(await canvases(page) === 0, 'Salta: nessuna tela rimasta');
  check(await page.evaluate(() => document.activeElement && document.activeElement.id === 'btn-howto'), 'il fuoco torna al pulsante');
  // riaperture ripetute: sempre una tela sola, nessun residuo
  for (let i = 0; i < 2; i++) {
    await page.click('#btn-howto');
    await waitPhase(page, 'playing');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !window.DDIntro.state.open);
  }
  check(await page.evaluate(() => document.querySelectorAll('canvas').length) === 0, 'dopo tre aperture nessuna tela nella pagina');
  // chiusura durante il caricamento: niente scena orfana
  await page.click('#btn-howto');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(2500);
  check(await page.evaluate(() => document.querySelectorAll('canvas').length) === 0 && !(await st(page)).open, 'chiusa mentre carica: nessuna tela orfana');
  check(errors.length === 0, `nessun errore nella pagina (${errors.join(' | ')})`);
  await ctx.close();
}

// ---------- 3. Movimento ridotto: schede ferme ----------
console.log('Movimento ridotto');
{
  const { ctx, page, errors } = await open({ reduced: true });
  await page.waitForFunction(() => window.DDIntro.state.open);
  let s = await st(page);
  check(s.mode === 'cards', `alla prima visita: schede ferme (${s.mode})`);
  check(await canvases(page) === 0, 'nessuna tela 3D');
  check(await page.textContent('#iv-card-n') === '1 di 3', 'tre schede');
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'intro-schede.png') });
  await page.keyboard.press('ArrowRight');
  check(await page.textContent('#iv-card-n') === '2 di 3', 'freccia destra: scheda dopo');
  check(!(await page.evaluate(() => window.DDSuonaApp.state.intro.card)), 'la freccia non sfoglia la guida sotto');
  await page.click('#iv-next');
  check(await page.textContent('#iv-next') === 'Inizia a suonare', 'ultima scheda: Inizia a suonare');
  await page.click('#iv-next');
  s = await st(page);
  check(!s.open, 'chiusa dall\'ultima scheda');
  check(await page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '{}').seen === true, KEY), 'ricordata');
  check(errors.length === 0, `nessun errore (${errors.join(' | ')})`);
  await ctx.close();
}

// ---------- 4. Senza WebGL: alla prima visita si salta; il pulsante mostra le schede ----------
console.log('Senza WebGL');
{
  const { ctx, page, errors } = await open({ noWebgl: true });
  await page.waitForTimeout(500);
  check(!(await st(page)).open, 'prima visita senza WebGL: l\'animazione si salta');
  check(await page.evaluate(() => window.DDSuonaApp.state.intro.open), 'la guida iniziale resta');
  await page.keyboard.press('Escape');      // chiude la guida
  await page.click('#btn-howto');
  const s = await st(page);
  check(s.open && s.mode === 'cards', 'dal pulsante: le schede');
  check(errors.length === 0, `nessun errore (${errors.join(' | ')})`);
  await ctx.close();
}

// ---------- 5. Versione di prova e browser automatici ----------
console.log('Prova e test automatici');
{
  const { ctx, page } = await open({ url: PAGE + '?prova=1', reduced: true });
  await page.waitForFunction(() => window.DDIntro.state.open);
  await page.keyboard.press('Escape');
  check(await page.evaluate((k) => localStorage.getItem(k) === null, KEY), '?prova=1: non scrive niente');
  await ctx.close();
}
{
  const { ctx, page } = await open({ force: null });
  await page.waitForTimeout(500);
  check(!(await st(page)).open, 'in un browser automatico senza DD_INTRO_FORCE non si apre da sola (gli altri e2e restano uguali)');
  await ctx.close();
}

// ---------- 6. Schermo stretto ----------
console.log('Schermo stretto');
{
  const { ctx, page } = await open({ guide: true, viewport: { width: 390, height: 844 } });
  await page.click('#btn-howto');
  await waitPhase(page, 'playing');
  const box = await page.evaluate(() => { const r = document.querySelector('#iv-stage').getBoundingClientRect(); const b = document.querySelector('#iv-skip').getBoundingClientRect(); return { w: r.width, h: r.height, skip: b.bottom <= innerHeight && b.top >= 0 }; });
  check(box.w <= 390 && box.h > 150, `scena dentro lo schermo (${Math.round(box.w)}×${Math.round(box.h)})`);
  check(box.skip, 'Salta raggiungibile');
  if (SHOTS) { await page.evaluate(() => window.DDIntro.renderAt(12)); await page.waitForTimeout(350); await page.screenshot({ path: path.join(SHOTS, 'intro-telefono.png') }); }
  await ctx.close();
}

// ---------- 7. Prima visita con le mani 3D: il gioco sotto non disegna né misura i fotogrammi ----------
console.log('Mani 3D sotto la finestra');
{
  const { ctx, page, errors } = await open({ hands: '3d' });
  await page.waitForFunction(() => window.DDIntro.state.open);
  await page.waitForFunction(() => window.DDSuonaApp.hands3d, null, { timeout: 120000 });
  await waitPhase(page, 'poster');
  await page.click('#iv-play');
  await waitPhase(page, 'playing');
  const h0 = await page.evaluate(() => ({ f: window.DDSuonaApp.hands3d.frames, n: window.DDSuonaApp.hands3d._win.n }));
  await page.waitForTimeout(2500);
  const h1 = await page.evaluate(() => ({ f: window.DDSuonaApp.hands3d.frames, n: window.DDSuonaApp.hands3d._win.n }));
  check(h1.f === h0.f && h1.n === 0, `con la finestra aperta le mani del gioco non disegnano (${h0.f} → ${h1.f}) e non misurano (${h1.n})`);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !window.DDIntro.state.open);
  await page.keyboard.press('Escape');      // chiude anche la guida
  await page.waitForFunction((f) => window.DDSuonaApp.hands3d && window.DDSuonaApp.hands3d.frames > f, h1.f, { timeout: 30000 });
  check(await page.evaluate(() => document.body.dataset.hands === '3d'), 'chiusa la finestra: le mani 3D restano e ridisegnano');
  check(errors.length === 0, `nessun errore (${errors.join(' | ')})`);
  await ctx.close();
}

// ---------- 8. Chiusa mentre arrivano i modelli; tastiera intrappolata nella finestra; resto della pagina inerte ----------
console.log('Chiusura durante il caricamento e tastiera');
{
  const hang = async (ctx) => ctx.route('**/assets/mani/*.glb', () => { /* mai risposta: modelli in arrivo per sempre */ });
  const { ctx, page, errors } = await open({ guide: true, route: hang });
  for (let k = 0; k < 2; k++) {
    await page.click('#btn-howto');
    await page.waitForFunction(() => window.DDIntro.state.pending && document.querySelector('#iv canvas'));
    // Tab e Maiusc+Tab restano nella finestra anche durante il caricamento
    const ring = [];
    for (let i = 0; i < 5; i++) { await page.keyboard.press(i % 2 ? 'Shift+Tab' : 'Tab'); ring.push(await page.evaluate(() => { const a = document.activeElement; return a && a.closest('#iv') ? a.id : 'FUORI:' + (a && (a.id || a.tagName)); })); }
    check(ring.every((id) => !id.startsWith('FUORI')), `durante il caricamento il fuoco resta nella finestra (${ring.join(', ')})`);
    check(await page.evaluate(() => [...document.body.children].filter((c) => c.id !== 'iv' && c.tagName !== 'SCRIPT').every((c) => c.inert)), 'il resto della pagina è inerte');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !window.DDIntro.state.open);
    const gl = await page.evaluate(() => ({ n: window.__gl.length, alive: window.__gl.filter((c) => !c.isContextLost()).length, canvases: document.querySelectorAll('canvas').length, pending: window.DDIntro.state.pending }));
    check(gl.alive === 0 && gl.canvases === 0 && !gl.pending, `chiusa mentre arrivano i modelli: nessun contesto WebGL vivo (${gl.alive} su ${gl.n}), nessuna tela`);
    check(await page.evaluate(() => [...document.body.children].every((c) => !c.inert)), 'chiusa: la pagina torna usabile');
  }
  check(errors.length === 0, `nessun errore (${errors.join(' | ')})`);
  await ctx.close();
}
{
  // sul poster (prima visita) Rivedi è invisibile: Tab gira tra Guarda e Salta, nei due versi
  const { ctx, page, errors } = await open();
  await page.waitForFunction(() => window.DDIntro.state.open);
  await waitPhase(page, 'poster');
  const seq = async (key) => { const out = []; for (let i = 0; i < 4; i++) { await page.keyboard.press(key); out.push(await page.evaluate(() => document.activeElement && document.activeElement.id)); } return out; };
  const fwd = await seq('Tab'), back = await seq('Shift+Tab');
  const ok = (a) => a.every((id) => id === 'iv-play' || id === 'iv-skip') && new Set(a).size === 2;
  check(ok(fwd) && ok(back), `poster: il fuoco gira solo tra Guarda e Salta (${fwd.join(',')} / ${back.join(',')})`);
  await page.keyboard.press('Escape');
  check(errors.length === 0, `nessun errore (${errors.join(' | ')})`);
  await ctx.close();
}

// ---------- 9. Doppio clic su Guarda con i campioni lenti: un copione solo ----------
if (samples) {
  console.log('Doppio clic su Guarda');
  const slow = async (ctx) => ctx.route('**/samples/*.mp3', (r) => setTimeout(() => r.continue(), 1500));
  const { ctx, page, errors } = await open({ route: slow });
  await page.waitForFunction(() => window.DDIntro.state.open);
  await waitPhase(page, 'poster');
  await page.dblclick('#iv-play');
  await waitPhase(page, 'playing');
  await page.waitForTimeout(300);
  const n = await page.evaluate(() => ({ log: window.DDIntro.piano.log.filter((e) => e.type === 'note').length, want: window.DDIntro.script().notes.length }));
  check(n.log === n.want, `doppio clic: le note del copione una volta sola (${n.log}/${n.want})`);
  await page.keyboard.press('Escape');
  check(errors.length === 0, `nessun errore (${errors.join(' | ')})`);
  await ctx.close();
}

// ---------- 10. Da file:// il pulsante non compare se il modulo non parte; nome accessibile anche stretto ----------
console.log('File locale e nome del pulsante');
{
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  await ctx.addInitScript(() => { window.DD_HANDS_FORCE = '2d'; window.DD_INTRO_FORCE = 'off'; });
  const page = await ctx.newPage();
  await page.goto('file://' + path.join(ROOT, 'suona.html'));
  await page.waitForFunction(() => window.DDSuonaApp);
  await page.waitForTimeout(500);
  const loaded = await page.evaluate(() => !!window.DDIntro);
  const vis = await page.isVisible('#btn-howto');
  check(vis === loaded, `da file:// il pulsante si vede solo se l'animazione si è caricata (modulo ${loaded ? 'caricato' : 'bloccato'}, pulsante ${vis ? 'visibile' : 'nascosto'})`);
  await ctx.close();
  const { ctx: c2, page: p2 } = await open({ guide: true, viewport: { width: 1000, height: 700 } });
  check(await p2.getByRole('button', { name: 'Guarda come si fa' }).isVisible(), 'sotto 1100 px il pulsante ha ancora il nome «Guarda come si fa»');
  await c2.close();
}

await browser.close();
server.close();
console.log(failures ? `\n${failures} controlli falliti` : '\nTutto ok');
process.exit(failures ? 1 : 0);
