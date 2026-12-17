// e2e delle mani 3D dentro Suona (suona.html con js/mani3d/suona3d.js al posto della tastiera piatta).
// Server statico interno su loopback, Chromium con WebGL software (SwiftShader: pochi fotogrammi al secondo, quindi
// i movimenti si controllano sulle traiettorie e con il tempo fermo, non guardando i fotogrammi dal vivo).
//   node tests/e2e-suona3d.mjs
//   SHOTS=/tmp/suona3d node tests/e2e-suona3d.mjs   # anche le schermate di revisione (1366x768 e 1920x1080)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, launchOptions } from './pw.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = process.env.SHOTS || '';
const KEY = 'dieciDita.suona.v2';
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

/** Apre Suona con le mani 3D (o come chiede `force`), guida già vista; guard = controllo dei fotogrammi acceso.
 * I blocchi storici partono da «Specchio» e «Davanti» scelti a mano (i predefiniti di prima); il blocco «Predefiniti»
 * prova quelli nuovi (Avanti di una nota, Dall'alto) e la migrazione delle preferenze vecchie. */
const OLD = { v: 2, on: true, mode: 'specchio', look: { cam: 'attuale' } };
async function open({ viewport = { width: 1366, height: 768 }, force = '3d', guard = false, seed = { v: 2, guide: true, hands: OLD, settings: true }, url = PAGE, reduced = false, noWebgl = false, wait = true, route = null, allow404 = null } = {}) {
  const ctx = await browser.newContext({ viewport, reducedMotion: reduced ? 'reduce' : 'no-preference' });
  if (route) await route(ctx);
  await ctx.addInitScript(([f, g, k, s, nw]) => {
    if (f) window.DD_HANDS_FORCE = f;
    if (!g) window.DD_HANDS_NO_GUARD = true;
    if (nw) {
      const orig = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (t, ...r) { return /webgl/i.test(t) ? null : orig.call(this, t, ...r); };
    }
    try { if (s && !sessionStorage.getItem('seeded')) { localStorage.setItem(k, JSON.stringify(s)); sessionStorage.setItem('seeded', '1'); } } catch (e) { /* file:// */ }
  }, [force, guard, KEY, seed, noWebgl]);
  const page = await ctx.newPage();
  const errors = [], requests = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  // un 404 si tollera solo per la risorsa che il test fa mancare apposta (allow404 = regex sull'URL)
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const url = (m.location() && m.location().url) || '';
    if (allow404 && /404/.test(m.text()) && allow404.test(url)) return;
    errors.push('console: ' + m.text() + (url ? ' ' + url : ''));
  });
  page.on('request', (r) => requests.push(r.url()));
  await page.goto(url);
  if (wait) await page.waitForFunction(() => window.DDSuonaApp && document.body.dataset.hands && document.body.dataset.hands !== 'loading', null, { timeout: 60000 });
  if (wait && await page.isVisible('#intro')) await page.click('#intro-skip');
  return { page, ctx, errors, requests };
}
const H = (page, fn, arg) => page.evaluate(fn, arg);
const dist2 = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png'), timeout: 120000 }); };
/** Tempo fermo a t (secondi dell'orologio della pagina) e un fotogramma: resta fermo finché `live` non lo libera. */
const frameAt = (page, t) => H(page, (t) => { DDSuonaApp.hands3d.renderAt(t); }, t);
const live = (page) => H(page, () => { if (DDSuonaApp.hands3d) DDSuonaApp.hands3d.release(); });
const nowS = (page) => H(page, () => performance.now() / 1000);

// ====================== Arrivo, impaginazione, specchio ======================
console.log('Arrivo: la scena prende il posto della tastiera piatta');
{
  const { page, ctx, errors } = await open();
  const st = await H(page, () => ({ hands: document.body.dataset.hands, three: !!DDSuonaApp.hands3d, kb: getComputedStyle(document.getElementById('kb-wrap')).display,
    picto: getComputedStyle(document.getElementById('picto')).display, canvas: !!document.querySelector('#hands3d canvas'),
    box: document.getElementById('hands3d').getBoundingClientRect().toJSON(), score: document.getElementById('score').getBoundingClientRect().toJSON(),
    controls: document.querySelector('.controls').getBoundingClientRect().toJSON(), vh: innerHeight }));
  check(st.hands === '3d' && st.three && st.canvas, 'mani 3D attive, tela disegnata');
  check(st.kb === 'none' && st.picto === 'none', 'tastiera piatta e sagome nascoste');
  check(st.score.top >= 0 && st.controls.bottom <= st.box.top && st.box.bottom <= st.vh + 1 && st.box.height >= 220,
    `1366x768: striscia, comandi e scena in vista (scena ${Math.round(st.box.top)}-${Math.round(st.box.bottom)} px, alta ${Math.round(st.box.height)})`);
  // riposo: dita sui tasti di casa, il dito della prima nota («f», indice sinistro) già sopra la F
  const now = await nowS(page);
  await frameAt(page, now + 0.8);
  const rest = await H(page, () => {
    const h = DDSuonaApp.hands3d;
    return { lp: [h.tip('lp'), h.keyTop('a')], rp: [h.tip('rp'), h.keyTop('ò')], li: [h.tip('li'), h.keyTop('f')], label: document.getElementById('finger').textContent,
      lit: h.kb.entry(h.kb.byId('f')).glow };
  });
  check(dist2(...rest.lp) < 0.008 && dist2(...rest.rp) < 0.008, `riposo: mignoli su A e Ò (${(dist2(...rest.lp) * 1000).toFixed(1)} e ${(dist2(...rest.rp) * 1000).toFixed(1)} mm)`);
  check(dist2(...rest.li) < 0.008 && rest.li[0][1] - rest.li[1][1] > 0.01 && rest.lit > 0.9, `Specchio: l'indice sinistro aspetta sopra la F accesa (${((rest.li[0][1] - rest.li[1][1]) * 1000).toFixed(1)} mm sopra)`);
  check(/indice sinistro/.test(rest.label), `etichetta del dito sotto la striscia: «${rest.label}»`);
  await shot(page, '01-riposo-1366');
  // scrivi «f»: il dito preme con te
  await live(page);
  await page.keyboard.type('f');
  const tap = await H(page, () => { const e = DDSuonaApp.state.fx.at(-1); return { kind: e.kind, finger: e.finger, three: e.three, c: DDSuonaApp.hands3d.contacts('li') }; });
  check(tap.kind === 'tap' && tap.finger === 'li' && tap.three, 'il tocco giusto entra nel registro dei gesti come con le mani disegnate');
  const c = tap.c.filter((x) => x.id === 'f').at(-1);
  check(!!c, 'Specchio: la traiettoria dell\'indice sinistro scende sulla F dopo il tasto');
  await frameAt(page, c.t + 0.02);
  const down = await H(page, () => { const h = DDSuonaApp.hands3d; return { tip: h.tip('li'), key: h.keyTop('f'), press: h.kb.entry(h.kb.byId('f')).press }; });
  check(dist2(down.tip, down.key) < 0.008 && down.tip[1] - down.key[1] < 0.006 && down.press > 0.5,
    `Specchio: indice sinistro giù sulla F (${(dist2(down.tip, down.key) * 1000).toFixed(1)} mm, tasto giù ${down.press.toFixed(2)})`);
  const ink = await H(page, () => { const e = DDSuonaApp.hands3d.kb.entry(DDSuonaApp.hands3d.kb.byId('f')); return e.label.material.map === e.label.userData.ink && !e.label.material.depthTest; });
  check(ink, 'la F accesa ha la scritta scura sopra la mano');
  // poi il dito della nota dopo («j», indice destro) si prepara
  await frameAt(page, (await nowS(page)) + 0.7);
  const nextJ = await H(page, () => { const h = DDSuonaApp.hands3d; return [h.tip('ri'), h.keyTop('j')]; });
  check(dist2(...nextJ) < 0.008 && nextJ[0][1] - nextJ[1][1] > 0.01, 'poi l\'indice destro si prepara sopra la J');
  await live(page);
  await page.keyboard.type('j');
  await page.keyboard.type('f');
  await frameAt(page, (await nowS(page)) + 0.05);
  await shot(page, '02-specchio-mentre-scrivi');
  await live(page);
  // modalità pianista: l'ultima «j» della prima frase dura 2 battiti, il dito resta giù finché il tasto è giù
  await page.click('#btn-pianist');
  await page.keyboard.type(' jf');
  await page.keyboard.down('j');
  const held = await H(page, () => ({ hold: !!DDSuonaApp.state.hold, held: DDSuonaApp.hands3d.held.map((h) => h.f) }));
  check(held.hold && held.held.includes('ri'), `pianista: nota tenuta e indice destro tenuto giù (${held.held})`);
  await frameAt(page, (await nowS(page)) + 0.6);
  const stillDown = await H(page, () => { const h = DDSuonaApp.hands3d; return [h.tip('ri'), h.keyTop('j'), h.kb.entry(h.kb.byId('j')).press]; });
  check(stillDown[0][1] - stillDown[1][1] < 0.006 && stillDown[2] > 0.5, 'pianista: dopo 0,6 s il dito è ancora giù sulla J');
  await live(page);
  await page.keyboard.up('j');
  await frameAt(page, (await nowS(page)) + 0.4);
  const upAgain = await H(page, () => { const h = DDSuonaApp.hands3d; return { held: h.held.length, y: h.tip('ri')[1] - h.keyTop('j')[1] }; });
  check(upAgain.held === 0 && upAgain.y > 0.006, 'pianista: tasto lasciato, il dito risale');
  await live(page);
  await page.click('#btn-pianist');
  check(errors.length === 0, `nessun errore${errors.length ? ': ' + errors.join(' | ') : ''}`);
  await ctx.close();
}

// ====================== Avanti di una nota, ascolto, pausa, cambio brano ======================
console.log('Avanti di una nota, ascolto, pausa e cambio brano');
{
  const { page, ctx, errors } = await open();
  await page.click('#btn-hands');
  check(await page.isVisible('#hands-panel'), 'il pulsante Mani apre il pannello');
  const desc = await page.textContent('#hp-mode-d');
  check(/insieme a te/.test(desc), `modo Specchio predefinito: ${desc}`);
  await page.click('[data-hmode="avanti"]');
  const saved = await H(page, (k) => JSON.parse(localStorage.getItem(k)).hands, KEY);
  check(saved.mode === 'avanti', 'modo «Avanti di una nota» ricordato in dieciDita.suona.v2');
  await shot(page, '05-pannello-mani');
  await page.click('#hp-close');
  await page.click('#btn-restart');
  const demo = await H(page, () => ({ fx: DDSuonaApp.state.fx.filter((e) => e.kind === 'demo' && e.three).map((e) => e.finger), c: DDSuonaApp.hands3d.contacts('li') }));
  check(demo.fx.includes('li') && demo.c.some((x) => x.id === 'f'), 'Avanti: prima che tu scriva, l\'indice sinistro suona la F da solo (senza suono)');
  const cF = demo.c.filter((x) => x.id === 'f').at(-1);
  await frameAt(page, cF.t + 0.02);
  await shot(page, '03-avanti-di-una-nota');
  await live(page);
  const notes0 = await H(page, () => DDSuonaApp.piano.log.filter((e) => e.type === 'note').length);
  await page.waitForTimeout(400);
  check(await H(page, () => DDSuonaApp.piano.log.filter((e) => e.type === 'note').length) === notes0, 'Avanti: la dimostrazione non suona note (solo chi scrive le suona)');
  const before = await H(page, () => DDSuonaApp.hands3d.contacts('li').length);
  await page.keyboard.type('f');
  const after = await H(page, () => ({ c: DDSuonaApp.hands3d.contacts('li').length, nextDemo: DDSuonaApp.state.fx.filter((e) => e.kind === 'demo').at(-1).finger }));
  check(after.c === before && after.nextDemo === 'ri', 'Avanti: al tuo tasto le mani non ripremono e mostrano già la nota dopo (indice destro)');
  await page.click('#btn-hands');
  await page.click('[data-hmode="specchio"]');
  await page.click('#hp-close');
  // ascolto: le mani suonano da sole, a tempo col pianoforte (stesso orologio audio)
  await page.click('#btn-listen');
  await page.waitForFunction(() => DDSuonaApp.state.preview && DDSuonaApp.hands3d.timeline, null, { timeout: 10000 });
  const sync = await H(page, () => {
    const p = DDSuonaApp.state.preview, tl = DDSuonaApp.hands3d.timeline;
    const ev = p.events.map((e) => +e.t.toFixed(4));
    const mains = tl.presses.filter((x) => !x.shift).map((x) => +x.tc.toFixed(4));
    const clockOk = Math.abs(tl.clock() - (DDSuonaApp.ctx.currentTime - p.t0)) < 0.02;
    // a ogni nota il dito giusto è sul fondo del tasto, nella traiettoria dell'ascolto
    const h = DDSuonaApp.hands3d;
    let worst = 0;
    for (const x of tl.presses.filter((q) => !q.shift)) {
      const tr = tl.tracks[x.f];
      tr.at(x.tc);
      if (tr.contactKey !== x.key || tr.depth < 0.8) worst = Math.max(worst, 1);
    }
    return { same: JSON.stringify(ev) === JSON.stringify(mains), clockOk, worst, n: ev.length };
  });
  check(sync.same && sync.clockOk && sync.worst === 0, `ascolto: ${sync.n} note, ogni dito tocca il fondo del tasto all'istante della nota, orologio audio condiviso`);
  await page.waitForTimeout(900);
  await shot(page, '04-ascolto');
  // cambio di formato durante l'ascolto: le mani restano sullo stesso calendario e sullo stesso orologio audio
  const fmtSync = async (size) => {
    await page.evaluate((size) => { const s = document.getElementById('kb-size'); s.value = size; s.dispatchEvent(new Event('change', { bubbles: true })); }, size);
    return H(page, () => {
      const p = DDSuonaApp.state.preview, h = DDSuonaApp.hands3d, tl = h.timeline;
      if (!p || !tl) return { tl: !!tl, p: !!p };
      const ev = p.events.map((e) => +e.t.toFixed(4));
      const mains = tl.presses.filter((x) => !x.shift).map((x) => +x.tc.toFixed(4));
      let worst = 0;
      for (const x of tl.presses.filter((q) => !q.shift)) {
        const tr = tl.tracks[x.f];
        tr.at(x.tc);
        if (tr.contactKey !== x.key || tr.depth < 0.8 || !h.kb.all.some((e) => e.key === x.key)) worst = 1;
      }
      return { tl: true, p: true, fmt: h.kb.format.size, same: JSON.stringify(ev) === JSON.stringify(mains), worst,
        clockOk: Math.abs(tl.clock() - (DDSuonaApp.ctx.currentTime - p.t0)) < 0.02 };
    });
  };
  for (const size of ['100', '75']) {
    const fs2 = await fmtSync(size);
    check(fs2.tl && fs2.fmt === size && fs2.same && fs2.worst === 0 && fs2.clockOk, `ascolto e cambio a ${size}%: mani ancora sul calendario dell'ascolto, tasti della tastiera nuova ${JSON.stringify(fs2)}`);
  }
  await page.click('#btn-listen');
  check(await H(page, () => DDSuonaApp.hands3d.timeline === null), 'fine dell\'ascolto: le mani tornano a seguire te');
  // pausa: niente residui, dita a casa
  await live(page);
  await page.keyboard.type('f');
  await page.keyboard.press('Escape');
  await frameAt(page, (await nowS(page)) + 0.8);
  const paused = await H(page, () => {
    const h = DDSuonaApp.hands3d, homes = { lp: 'a', lr: 's', lm: 'd', li: 'f', ri: 'j', rm: 'k', rr: 'l', rp: 'ò' };
    const far = Object.entries(homes).filter(([f, k]) => Math.hypot(h.tip(f)[0] - h.keyTop(k)[0], h.tip(f)[2] - h.keyTop(k)[2]) > 0.008).map(([f]) => f);
    return { far, lit: h.kb.all.filter((e) => e.glow > 0.05).map((e) => e.key.k), next: DDSuonaApp.state.run.expected, held: h.held.length, paused: DDSuonaApp.state.run.paused };
  });
  // come la tastiera piatta, in pausa resta indicato solo il tasto della prossima nota
  check(paused.paused && paused.far.length === 0 && paused.held === 0 && paused.lit.every((k) => k === paused.next),
    `pausa: dita a casa, nessun residuo, acceso solo il tasto della prossima nota (${JSON.stringify(paused)})`);
  await live(page);
  await page.keyboard.press('Escape');
  // cambio brano: ogni palco con la sua luce
  const stages = await H(page, () => {
    const seen = {};
    for (const g of DDSuona.catalog()) { const s = DDSuona.genreOf(g).stage; if (!seen[s] && DDSuona.availability(g, 'it').ok) seen[s] = g.id; }
    return seen;
  });
  for (const [stage, id] of Object.entries(stages)) {
    await page.click('#btn-songs');
    await page.click(`#cat-groups [data-song="${id}"]`);
    await page.waitForFunction((s) => document.body.dataset.stage === s, stage);
    await frameAt(page, (await nowS(page)) + 0.8);
    const s = await H(page, () => { const h = DDSuonaApp.hands3d; return { stage: h.stage, light: '#' + h.keyLight.color.getHexString(), lit: h.kb.all.filter((e) => e.glow > 0.05).map((e) => e.key.k), fx: DDSuonaApp.state.fx.length }; });
    check(s.stage === stage && s.lit.length <= 2, `palco ${stage} («${id}»): luce ${s.light}, accesi solo i tasti della prima nota (${s.lit.join(' ') || 'nessuno'})`);
    await shot(page, `06-palco-${stage}`);
    await live(page);
  }
  check(errors.length === 0, `nessun errore${errors.length ? ': ' + errors.join(' | ') : ''}`);
  await ctx.close();
}

// ====================== Tastiera US: tasti morti, Maiusc ======================
console.log('Tastiera US, tasti morti e Maiusc');
{
  const { page, ctx, errors } = await open();
  await page.click('[data-layout="us"]');
  await page.waitForFunction(() => DDSuonaApp.hands3d && DDSuonaApp.hands3d.layoutId === 'us');
  const us = await H(page, () => { const h = DDSuonaApp.hands3d; return { semi: !!h.kb.byId(';'), o: !!h.kb.byId('ò'), rp: [h.homeTips.rp.toArray(), h.keyTop(';')] }; });
  check(us.semi && !us.o && dist2(us.rp[0], us.rp[1]) < 0.008, 'US: tastiera ricostruita, mignolo destro a riposo sul ;');
  // «è» su US = tasto morto ` (mignolo sinistro) poco prima, poi la E (medio sinistro) sulla nota
  const dead = await H(page, () => {
    const h = DDSuonaApp.hands3d;
    const plan = DDSuonaApp.planFor('è');
    h.previewStart({ events: [{ t: 0.4, dur: 0.5, ch: 'a' }, { t: 1, dur: 0.5, ch: 'è' }], plans: [DDSuonaApp.planFor('a'), plan], clock: () => 0, deadLead: 0.22 });
    const out = h.timeline.presses.map((p) => ({ f: p.f, id: h.idOf(p.key), tc: +p.tc.toFixed(3) }));
    h.clearDemo();
    return { plan, out };
  });
  const dk = dead.out.find((p) => p.id === '`'), e = dead.out.find((p) => p.id === 'e');
  check(dead.plan.length === 2 && dk && e && dk.f === 'lp' && e.f === 'lm' && dk.tc < e.tc && e.tc === 1,
    `US «è»: tasto morto col mignolo sinistro a ${dk && dk.tc} s, poi la E col medio sinistro sulla nota (1 s)`);
  // maiuscola: lettera e Maiusc della mano opposta, tutte e due le dita si preparano
  await H(page, () => DDSuonaApp.hands3d.suggest(DDSuonaApp.planFor('F')[0], ''));
  await frameAt(page, (await nowS(page)) + 0.8);
  const caps = await H(page, () => { const h = DDSuonaApp.hands3d; const sk = h.kb.shiftKey('rp'); return { li: [h.tip('li'), h.keyTop('f')], rp: h.tip('rp'), aim: h._hover('rp', sk).toArray() }; });
  await live(page);
  check(dist2(...caps.li) < 0.008 && dist2(caps.rp, caps.aim) < 0.012, `«F»: indice sinistro sopra la F e mignolo destro sopra il Maiusc destro (${(dist2(caps.rp, caps.aim) * 1000).toFixed(1)} mm)`);
  await page.click('[data-layout="it"]');
  await page.waitForFunction(() => DDSuonaApp.hands3d.layoutId === 'it');
  check(errors.length === 0, `nessun errore${errors.length ? ': ' + errors.join(' | ') : ''}`);
  await ctx.close();
}

// ====================== Pannello Mani: aspetto, tastiera piatta, ricordati ======================
console.log('Pannello Mani: aspetto e tastiera piatta');
{
  const { page, ctx, errors } = await open({ force: '' });
  check(await H(page, () => document.body.dataset.hands) === '3d', 'senza forzature le mani 3D sono il predefinito');
  await page.click('#btn-hands');
  await page.waitForSelector('#hp-look select');
  const opts = await page.$$eval('#hp-look select', (s) => s.map((x) => x.options.length));
  check(opts.length >= 4, `aspetto: inquadratura, stile, smalto e colore dei peli (${opts.join(', ')} voci)`);
  check(await page.$eval('#hp-look [data-k="style"]', (s) => s.value) === 'sagoma', 'stile predefinito: Sagoma');
  await page.selectOption('#hp-look [data-k="style"]', 'piene');
  await page.click('#hp-look [data-skin="t5"]');
  await page.$eval('#hp-look [data-k="hair"]', (el) => { el.value = '50'; el.dispatchEvent(new Event('input', { bubbles: true })); });
  const look = await H(page, (k) => JSON.parse(localStorage.getItem(k)).hands.look, KEY);
  check(look.style === 'piene' && look.skin === 't5' && look.hair.amount === 0.5 && look.opacity === 0.6, `aspetto salvato: ${JSON.stringify(look)}`);
  check(await H(page, () => DDSuonaApp.hands3d.look.skin) === 't5', 'la scena cambia subito');
  // inquadratura cambiata a nota ferma: il segno dalla linea di battuta arriva ancora sul tasto da premere
  const gapFn = () => {
    const h = DDSuonaApp.hands3d, r = DDSuonaApp.state.run, p = h._project(h.kb.byId(DDSuonaApp.planFor(r.expected)[0][0].id));
    const d = document.getElementById('desk').getBoundingClientRect(), b = document.getElementById('hands3d').getBoundingClientRect(), c = document.getElementById('link-dot');
    return Math.hypot(+c.getAttribute('cx') - (b.left - d.left + p.x), +c.getAttribute('cy') - (b.top - d.top + p.y));
  };
  // il ridisegno arriva al fotogramma dopo: con la grafica software e la macchina carica può volerci qualche secondo
  const linkGap = async () => { try { await page.waitForFunction(`(${gapFn.toString()})() < 2`, null, { timeout: 15000 }); } catch { /* si misura sotto */ } return H(page, gapFn); };
  const cams = await page.$$eval('#hp-look [data-k="cam"] option', (o) => o.map((x) => x.value));
  const cur = await page.$eval('#hp-look [data-k="cam"]', (s) => s.value);
  await page.selectOption('#hp-look [data-k="cam"]', cams.find((c) => c !== cur));
  const gap = await linkGap();
  check(gap < 2, `cambiata l'inquadratura, il segno resta sul tasto (scarto ${gap.toFixed(1)} px)`);
  await page.selectOption('#hp-look [data-k="cam"]', cur);
  await page.click('[data-hview="2d"]');
  const flat = await H(page, () => ({ hands: document.body.dataset.hands, kb: getComputedStyle(document.getElementById('kb-wrap')).display, three: !!DDSuonaApp.hands3d, on: JSON.parse(localStorage.getItem('dieciDita.suona.v2')).hands.on }));
  check(flat.hands === '2d' && flat.kb !== 'none' && !flat.three && flat.on === false, 'Tastiera piatta: torna la tastiera disegnata, scelta ricordata');
  await page.reload();
  await page.waitForFunction(() => window.DDSuonaApp && document.body.dataset.hands === '2d');
  check(await H(page, () => !DDSuonaApp.hands3d && !!document.querySelector('#picto svg')), 'dopo il ricaricamento resta la tastiera piatta con le sagome');
  await page.click('#btn-hands');
  await page.click('[data-hview="3d"]');
  await page.waitForFunction(() => document.body.dataset.hands === '3d', null, { timeout: 60000 });
  check(await H(page, () => DDSuonaApp.hands3d.look.skin) === 't5', 'riaccese le mani 3D, l\'aspetto scelto è ancora lì');
  check(errors.length === 0, `nessun errore${errors.length ? ': ' + errors.join(' | ') : ''}`);
  await ctx.close();
}

// ====================== Ripieghi automatici ======================
console.log('Ripieghi: senza WebGL, movimento ridotto, file://, fotogrammi troppo bassi, versione di prova');
{
  const a = await open({ force: '', noWebgl: true });
  await a.page.click('#btn-hands');
  check(await H(a.page, () => document.body.dataset.hands) === '2d' && /non disegna la grafica 3D/.test(await a.page.textContent('#hp-why')), 'senza WebGL: tastiera piatta e il perché nel pannello');
  check(a.errors.length === 0, 'nessun errore senza WebGL');
  await a.ctx.close();
  const b = await open({ force: '', reduced: true });
  check(await H(b.page, () => document.body.dataset.hands) === '2d', 'con «meno animazioni» del sistema: tastiera piatta');
  await b.ctx.close();
  const c = await open({ force: '', url: 'file://' + path.join(ROOT, 'suona.html'), seed: null, wait: false });
  await c.page.waitForFunction(() => window.DDSuonaApp && document.body.dataset.hands === '2d', null, { timeout: 20000 });
  check(true, 'da file://: tastiera piatta');
  await c.ctx.close();
  // controllo dei fotogrammi acceso: con WebGL software i fotogrammi restano bassi e si torna alla tastiera piatta
  const d = await open({ force: '', guard: true });
  await d.page.waitForFunction(() => document.body.dataset.hands === '2d', null, { timeout: 40000 });
  const status = await d.page.textContent('#status');
  const on = await H(d.page, (k) => JSON.parse(localStorage.getItem(k) || '{}').hands, KEY);
  check(/troppo lente/.test(status) && (!on || on.on !== false), `fotogrammi troppo bassi: avviso sobrio e tastiera piatta, preferenza intatta («${status}»)`);
  check(d.errors.length === 0, 'nessun errore nel passaggio alla tastiera piatta');
  await d.ctx.close();
  // versione di prova: niente scritture
  const e = await open({ force: '3d', url: PAGE + '?prova=1', seed: null });
  await e.page.click('#btn-hands');
  await e.page.click('[data-hmode="avanti"]');
  check(await H(e.page, (k) => localStorage.getItem(k), KEY) === null, '?prova=1: le preferenze delle mani non si scrivono');
  await e.ctx.close();
}

// ====================== Correzioni della review ======================
console.log('Review: ascolto che non si interrompe, caricamenti falliti, memoria, cambi durante il caricamento');
{
  // 1. passare tra 3D e piatta durante l'ascolto non interrompe l'ascolto (stesso calendario, nessun silenzio)
  const { page, ctx, errors } = await open();
  await page.click('#btn-listen');
  await page.waitForFunction(() => DDSuonaApp.state.preview && DDSuonaApp.hands3d.timeline, null, { timeout: 10000 });
  const p0 = await H(page, () => { const p = DDSuonaApp.state.preview; p.__mark = 'ascolto'; return { t0: p.t0, k: p.k, sil: DDSuonaApp.piano.log.filter((e) => e.type === 'silence').length }; });
  await H(page, () => DDSuonaApp.unmount3d());
  await page.waitForTimeout(900);
  const p1 = await H(page, () => { const p = DDSuonaApp.state.preview; return { mark: p && p.__mark, t0: p && p.t0, k: p && p.k, sil: DDSuonaApp.piano.log.filter((e) => e.type === 'silence').length, hands: document.body.dataset.hands }; });
  check(p1.mark === 'ascolto' && p1.t0 === p0.t0 && p1.k > p0.k && p1.sil === p0.sil && p1.hands === '2d',
    `ripiego durante l'ascolto: stesso ascolto, note avanti (${p0.k} → ${p1.k}), nessun silenzio`);
  await H(page, () => DDSuonaApp.mount3d());
  const p2 = await H(page, () => { const p = DDSuonaApp.state.preview; return { mark: p && p.__mark, sil: DDSuonaApp.piano.log.filter((e) => e.type === 'silence').length, tl: !!(DDSuonaApp.hands3d && DDSuonaApp.hands3d.timeline) }; });
  check(p2.mark === 'ascolto' && p2.sil === p0.sil && p2.tl, 'mani 3D tornate a ascolto in corso: lo prendono in mano senza fermarlo');
  // 3. cambiare tastiera più volte non accumula geometrie né texture
  await page.click('#btn-listen');
  const mem = [];
  for (const lay of ['us', 'it', 'us', 'it', 'us', 'it']) {
    await page.click(`[data-layout="${lay}"]`);
    await page.waitForFunction((l) => DDSuonaApp.hands3d.layoutId === l, lay);
    mem.push(await H(page, () => { const h = DDSuonaApp.hands3d; h.renderAt(performance.now() / 1000); h.release(); const m = h.renderer.info.memory; return [m.geometries, m.textures]; }));
  }
  // stesso layout = stesse geometrie; le texture possono variare di una (la scritta a inchiostro si carica quando un
  // tasto si accende), mentre una perdita ne aggiungerebbe una settantina a ogni cambio
  check(mem[1][0] === mem[3][0] && mem[3][0] === mem[5][0] && mem[0][0] === mem[4][0] && Math.abs(mem[5][1] - mem[1][1]) <= 2,
    `IT/US avanti e indietro tre volte: memoria stabile (geometrie e texture ${JSON.stringify(mem)})`);
  // 6. Avanti: le doppie si mostrano due volte, il ridisegno della stessa nota no
  const dbl = await H(page, () => {
    const h = DDSuonaApp.hands3d, l = [{ id: 'l', finger: 'rr' }];
    h.setMode('avanti');
    const n = () => h.contacts('rr').filter((c) => c.id === 'l').length;
    h.suggest(l, ''); const a = n();
    h.suggest(l, ''); const b = n();          // ridisegno della stessa nota
    h.tap('l', l); h.suggest(l, ''); const c = n();   // la seconda l di «gialli»
    h.setMode('specchio');
    return [a, b, c];
  });
  check(dbl[0] === 1 && dbl[1] === 1 && dbl[2] === 2, `Avanti: doppia «ll» mostrata due volte, nessun gesto in più al ridisegno (${dbl})`);
  // 7. Avanti: pausa e cambio di frase non rifanno la vecchia nota
  await page.click('#btn-hands'); await page.click('[data-hmode="avanti"]'); await page.click('#hp-close');
  await page.click('#btn-restart');
  await page.keyboard.press('Escape');
  const pz = await H(page, () => { const now = performance.now() / 1000, h = DDSuonaApp.hands3d; return ['lp', 'lr', 'lm', 'li', 'ri', 'rm', 'rr', 'rp', 'lt', 'rt'].flatMap((f) => h.contacts(f).filter((c) => c.t > now)).length; });
  check(pz === 0, `Avanti in pausa: nessuna pressione in calendario (${pz})`);
  await page.keyboard.press('Escape');
  // istante del clic misurato nella pagina (non dopo: con la macchina carica la nuova nota può essere già suonata);
  // i contatti dopo il clic devono essere solo della nota nuova, anche se la vecchia era ancora in arrivo
  // dimostrazione della nota vecchia appena programmata (contatto fra circa 0,3 s): il cambio di frase la deve annullare
  // (clearFx). L'instabilità di prima era del test: contava anche i contatti già avvenuti nei 50 ms prima della lettura,
  // e la dimostrazione della ripresa (Esc) poteva toccare il tasto proprio a ridosso del clic.
  await H(page, () => { const h = DDSuonaApp.hands3d; h.lastDemo = { sig: '', t: -1 }; h.suggest(DDSuonaApp.planFor(DDSuonaApp.state.run.expected)[0], ''); });
  await H(page, () => document.addEventListener('click', () => { window.__tClick = performance.now() / 1000; }, { capture: true, once: true }));
  await page.click('#phrases li:nth-child(2) button');
  const ph = await H(page, () => {
    const h = DDSuonaApp.hands3d, exp = DDSuonaApp.state.run.expected;
    const fut = ['lp', 'lr', 'lm', 'li', 'ri', 'rm', 'rr', 'rp', 'lt', 'rt'].flatMap((f) => h.contacts(f).filter((c) => c.t > window.__tClick).map((c) => c.id));
    return { exp, fut };
  });
  check(ph.fut.length >= 1 && ph.fut.every((id) => id === ph.exp), `Avanti al cambio di frase: si mostra solo la nuova nota «${ph.exp}» (${ph.fut})`);
  await page.click('#btn-hands'); await page.click('[data-hmode="specchio"]'); await page.click('#hp-close');
  // 8. «meno animazioni» acceso a pagina aperta: la scena si smonta, spento torna
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForFunction(() => document.body.dataset.hands === '2d', null, { timeout: 5000 }).catch(() => {});
  check(await H(page, () => document.body.dataset.hands) === '3d', '(con la 3D forzata dai test «meno animazioni» non smonta: forzatura rispettata)');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  check(errors.length === 0, `nessun errore${errors.length ? ': ' + errors.join(' | ') : ''}`);
  await ctx.close();
}
{
  // 8. senza forzature: «meno animazioni» a pagina aperta smonta, tolto rimonta
  const { page, ctx } = await open({ force: '' });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForFunction(() => document.body.dataset.hands === '2d', null, { timeout: 5000 });
  check(await H(page, () => document.querySelectorAll('#hands3d canvas').length) === 0, '«meno animazioni» a pagina aperta: tastiera piatta, tela tolta');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.waitForFunction(() => document.body.dataset.hands === '3d', null, { timeout: 60000 });
  check(await H(page, () => document.querySelectorAll('#hands3d canvas').length) === 1, 'tolto «meno animazioni»: mani 3D di nuovo, una tela sola');
  await ctx.close();
}
{
  // 2. modello mancante: nessuna scena a metà nella pagina; riprovando, una tela sola
  let fail = true;
  const { page, ctx, errors } = await open({ force: '', allow404: /assets\/mani\/right\.glb$/, route: (c) => c.route('**/assets/mani/right.glb', (r) => (fail ? r.fulfill({ status: 404, body: '' }) : r.continue())) });
  await page.waitForFunction(() => DDSuonaApp.h3.block === 'error', null, { timeout: 30000 });
  const gone = await H(page, () => ({ canvas: document.querySelectorAll('#hands3d canvas').length, hands: document.body.dataset.hands, two: !!document.querySelector('#picto svg') && !DDSuonaApp.hands3d }));
  check(gone.canvas === 0 && gone.hands === '2d' && gone.two, 'modello mancante: tastiera piatta e nessuna tela lasciata nella pagina');
  await page.click('#btn-hands');
  await page.click('[data-hview="3d"]');
  await page.waitForFunction(() => DDSuonaApp.h3.block === 'error' && !DDSuonaApp.h3.loading, null, { timeout: 30000 });
  check(await H(page, () => document.querySelectorAll('#hands3d canvas').length) === 0 && !/accese/.test(await page.textContent('#status')),
    `secondo tentativo fallito: ancora nessuna tela, e lo stato non dice «accese» («${await page.textContent('#status')}»)`);
  fail = false;
  await page.click('[data-hview="3d"]');
  await page.waitForFunction(() => document.body.dataset.hands === '3d', null, { timeout: 60000 });
  check(await H(page, () => document.querySelectorAll('#hands3d canvas').length) === 1 && /Mani 3D accese/.test(await page.textContent('#status')), 'modello tornato: una tela sola e «Mani 3D accese» a montaggio finito');
  check(errors.length === 0, `nessun errore della pagina${errors.length ? ': ' + errors.join(' | ') : ''}`);
  await ctx.close();
}
{
  // 4. tastiera e modo cambiati mentre le mani si caricano: la scena parte già allineata
  const { page, ctx } = await open({ force: '', wait: false, route: (c) => c.route('**/assets/mani/left.glb', async (r) => { await new Promise((ok) => setTimeout(ok, 3000)); await r.continue(); }) });
  await page.waitForFunction(() => window.DDSuonaApp && document.body.dataset.hands === 'loading', null, { timeout: 30000 });
  if (await page.isVisible('#intro')) await page.click('#intro-skip');
  await page.click('[data-layout="us"]');
  await page.click('#btn-hands'); await page.click('[data-hmode="avanti"]'); await page.click('#hp-close');
  await page.waitForFunction(() => document.body.dataset.hands === '3d', null, { timeout: 60000 });
  const al = await H(page, () => ({ lay: DDSuonaApp.hands3d.layoutId, mode: DDSuonaApp.hands3d.mode, semi: !!DDSuonaApp.hands3d.kb.byId(';') }));
  check(al.lay === 'us' && al.mode === 'avanti' && al.semi, `cambi durante il caricamento applicati: tastiera ${al.lay}, modo ${al.mode}`);
  await ctx.close();
}
{
  // 7. Avanti salvato, mani lente ad arrivare, pausa prima che arrivino: al montaggio nessuna dimostrazione
  const slow = (c) => c.route('**/assets/mani/left.glb', async (r) => { await new Promise((ok) => setTimeout(ok, 3000)); await r.continue(); });
  const { page, ctx, errors } = await open({ force: '', wait: false, seed: { v: 2, guide: true, hands: { on: true, mode: 'avanti' } }, route: slow });
  await page.waitForFunction(() => window.DDSuonaApp && document.body.dataset.hands === 'loading', null, { timeout: 30000 });
  if (await page.isVisible('#intro')) await page.click('#intro-skip');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.body.dataset.hands === '3d', null, { timeout: 60000 });
  const zero = await H(page, () => { const h = DDSuonaApp.hands3d; return { paused: DDSuonaApp.state.run.paused, n: ['lp', 'lr', 'lm', 'li', 'ri', 'rm', 'rr', 'rp', 'lt', 'rt'].flatMap((f) => h.contacts(f)).length, goal: !!h.goals.li }; });
  check(zero.paused && zero.n === 0 && zero.goal, `montaggio in pausa con Avanti: solo l'indicazione (dito pronto), nessuna pressione (${zero.n})`);
  await page.keyboard.press('Escape');
  const after = await H(page, () => DDSuonaApp.hands3d.contacts('li').length);
  check(after >= 1, 'ripreso il giro: le mani mostrano la nota');
  check(errors.length === 0, `nessun errore${errors.length ? ': ' + errors.join(' | ') : ''}`);
  await ctx.close();
}
{
  // basso: 3D chiesta e subito annullata mentre si carica: nessun avviso sbagliato, il pannello segue la scelta
  const slow = (c) => c.route('**/assets/mani/left.glb', async (r) => { await new Promise((ok) => setTimeout(ok, 3000)); await r.continue(); });
  const { page, ctx, errors } = await open({ force: '', seed: { v: 2, guide: true, hands: { on: false } }, route: slow });
  await page.click('#btn-hands');
  await page.click('[data-hview="3d"]');
  await page.waitForFunction(() => DDSuonaApp.h3.loading, null, { timeout: 10000 });
  await page.click('[data-hview="2d"]');
  const mid = await H(page, () => document.querySelector('[data-hview="2d"]').getAttribute('aria-checked'));
  await page.waitForFunction(() => !DDSuonaApp.h3.loading, null, { timeout: 60000 });
  await page.waitForTimeout(200);
  const fin = await H(page, () => ({ st: document.getElementById('status').textContent, two: document.querySelector('[data-hview="2d"]').getAttribute('aria-checked'), canvas: document.querySelectorAll('#hands3d canvas').length, hands: document.body.dataset.hands }));
  check(mid === 'true' && fin.two === 'true' && fin.hands === '2d' && fin.canvas === 0 && /Tastiera piatta/.test(fin.st),
    `annullato durante il caricamento: resta «${fin.st}», pannello su Tastiera piatta, nessuna tela`);
  check(errors.length === 0, `nessun errore${errors.length ? ': ' + errors.join(' | ') : ''}`);
  await ctx.close();
}
{
  // 5. tastiera piatta salvata: aprire il pannello Mani non scarica three.js né le mani
  const { page, ctx, requests } = await open({ force: '', seed: { v: 2, guide: true, hands: { on: false } } });
  await page.click('#btn-hands');
  await page.waitForTimeout(800);
  // l'animazione «Guarda come si fa» carica sempre il suo controllo leggero (intro.js, intro-script.js): non è la 3D
  const heavy = requests.filter((u) => /vendor\/three|js\/mani3d\/(?!intro\.js|intro-script\.js)|assets\/mani/.test(u));
  check(heavy.length === 0 && await H(page, () => !DDSuonaApp.hands3d), `tastiera piatta salvata: pannello aperto, niente download della 3D (${heavy.length})`);
  check(/con le mani 3D accese/.test(await page.textContent('#hp-look-note')), 'il pannello dice che l\'aspetto si sceglie con le mani 3D accese');
  await ctx.close();
}
{
  // 8. click su «Mani 3D» dove non si può: lo stato dice il perché, non «accese»
  const { page, ctx } = await open({ force: '', noWebgl: true, seed: { v: 2, guide: true, hands: { on: false } } });
  await page.click('#btn-hands');
  await page.click('[data-hview="3d"]');
  await page.waitForTimeout(300);
  const st = await page.textContent('#status');
  check(!/accese/.test(st) && /grafica 3D/.test(st), `senza WebGL il click spiega il perché: «${st}»`);
  await ctx.close();
}

// ====================== Predefiniti: Dall'alto e Avanti di una nota; migrazione delle preferenze vecchie ======================
console.log('Predefiniti nuovi e migrazione');
{
  const { page, ctx, errors } = await open({ force: '', seed: { v: 2, guide: true } });
  const d = await H(page, () => ({ mode: DDSuonaApp.hands3d.mode, cam: DDSuonaApp.hands3d.look.cam, style: DDSuonaApp.hands3d.look.style }));
  check(d.mode === 'avanti' && d.cam === 'piombo' && d.style === 'sagoma', `primo accesso: Avanti di una nota, Dall'alto, Sagoma (${JSON.stringify(d)})`);
  await page.click('#btn-hands');
  await page.waitForSelector('#hp-look select');
  const ui = await H(page, () => ({ checked: document.querySelector('[data-hmode][aria-checked="true"]').dataset.hmode, cam: document.querySelector('#hp-look [data-k="cam"]').value,
    desc: document.getElementById('hp-mode-d').textContent, first: document.querySelector('[data-hmode]').dataset.hmode }));
  check(ui.checked === 'avanti' && ui.first === 'avanti' && ui.cam === 'piombo' && /prima di te/.test(ui.desc), `pannello Mani: Avanti per primo e scelto, inquadratura Dall'alto (${JSON.stringify(ui)})`);
  // Avanti dal primo accesso: prima che tu scriva, l'indice sinistro mostra la F
  const demo = await H(page, () => DDSuonaApp.state.fx.some((e) => e.kind === 'demo' && e.three && e.finger === 'li'));
  check(demo, 'Avanti: la prima nota (F) si vede suonata dalle mani prima di scriverla');
  check(errors.length === 0, `nessun errore${errors.length ? ': ' + errors.join(' | ') : ''}`);
  await ctx.close();
  // preferenze salvate prima con i vecchi predefiniti (nessuna traccia di scelta): passano ai nuovi, il resto resta
  const m = await open({ force: '', seed: { v: 2, guide: true, hands: { on: true, mode: 'specchio', look: { cam: 'attuale', skin: 't5' } } } });
  const mv = await H(m.page, () => ({ mode: DDSuonaApp.hands3d.mode, cam: DDSuonaApp.hands3d.look.cam, skin: DDSuonaApp.hands3d.look.skin }));
  check(mv.mode === 'avanti' && mv.cam === 'piombo' && mv.skin === 't5', `preferenze vecchie migrate: ${JSON.stringify(mv)}`);
  await m.ctx.close();
  // scelte fatte dopo la migrazione (v: 2): restano
  const k = await open({ force: '', seed: { v: 2, guide: true, hands: OLD } });
  const kv = await H(k.page, () => ({ mode: DDSuonaApp.hands3d.mode, cam: DDSuonaApp.hands3d.look.cam }));
  check(kv.mode === 'specchio' && kv.cam === 'attuale', `Specchio e Davanti scelti a mano restano: ${JSON.stringify(kv)}`);
  await k.ctx.close();
}

// ====================== 1920x1080 ======================
console.log('Grande schermo');
{
  const { page, ctx, errors } = await open({ viewport: { width: 1920, height: 1080 } });
  const st = await H(page, () => ({ box: document.getElementById('hands3d').getBoundingClientRect().toJSON(), vh: innerHeight }));
  check(st.box.bottom <= st.vh + 1 && st.box.height >= 400, `1920x1080: scena alta ${Math.round(st.box.height)} px, tutta in vista`);
  await frameAt(page, (await nowS(page)) + 0.8);
  await shot(page, '07-riposo-1920');
  await live(page);
  await page.keyboard.type('f');
  await shot(page, '08-specchio-1920');
  check(errors.length === 0, 'nessun errore');
  await ctx.close();
}

await browser.close();
server.close();
console.log(failures ? `\n${failures} controlli falliti` : '\nTutto ok');
process.exit(failures ? 1 : 0);
