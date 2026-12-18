// e2e dei formati di tastiera (js/formati.js) in Suona (piatta e 3D) e in Scorciatoie (disegnata e 3D), a 1366x768.
//   node tests/e2e-formati.mjs
// Server statico interno su loopback, Chromium con WebGL software (SwiftShader).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { chromium, launchOptions } from './pw.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FMT = createRequire(import.meta.url)('../js/formati.js');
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
let failures = 0;
function check(cond, msg) { if (cond) console.log('  ok  ' + msg); else { failures++; console.log('  NO  ' + msg); } }
const SIZES = FMT.SIZES.map((s) => s.id);
const ALL = SIZES.flatMap((s) => [[s, 'ansi'], [s, 'iso']]);

async function open(page, { hands = '2d', fmt = null, layout = 'it', query = '', viewport = { width: 1366, height: 768 }, settings = false } = {}) {
  const ctx = await browser.newContext({ viewport });
  await ctx.addInitScript(([h, f, l, st, pg]) => {
    window.DD_HANDS_FORCE = h; window.DD_HANDS_NO_GUARD = true;
    if (st) window.DD_SETTINGS_FORCE = 'open';
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    if (f) localStorage.setItem('dieciDita.tastiera.v1', JSON.stringify({ v: 1, ...f }));
    if (pg === 'suona') localStorage.setItem('dieciDita.suona.v2', JSON.stringify({ v: 2, guide: true, layout: l, settings: st }));
    else localStorage.setItem('dieciDita.scorciatoie.v1', JSON.stringify({ v: 1, layout: l, platform: 'pc', hands: h === '3d' }));
  }, [hands, fmt, layout, settings, page]);
  const pg = await ctx.newPage();
  const errors = [];
  pg.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  pg.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  if (page === 'suona') {
    await pg.goto(ORIGIN + '/suona.html' + query);
    await pg.waitForFunction(() => window.DDSuonaApp && document.body.dataset.hands && document.body.dataset.hands !== 'loading', null, { timeout: 90000 });
    if (await pg.isVisible('#intro')) await pg.click('#intro-skip');
  } else {
    await pg.goto(ORIGIN + '/scorciatoie.html' + query);
    await pg.waitForFunction(() => window.DDScApp);
  }
  return { ctx, pg, errors };
}

// ====================== Suona, tastiera piatta ======================
console.log('Suona: tastiera piatta in ogni formato');
for (const [size, std] of ALL) {
  const { ctx, pg, errors } = await open('suona', { fmt: { size, std } });
  const geo = FMT.geometry(size, std, 'it', 'pc');
  const r = await pg.evaluate(() => {
    const kb = document.getElementById('keyboard'), R = kb.getBoundingClientRect();
    const keys = [...kb.querySelectorAll('.key')];
    const sp = DDSuonaApp.keyEls[' '].getBoundingClientRect(), f = DDSuonaApp.keyEls.f.getBoundingClientRect();
    const out = keys.filter((k) => { const b = k.getBoundingClientRect(); return b.right > R.right + 1 || b.left < R.left - 1 || b.bottom > R.bottom + 1; }).length;
    const h = keys.map((k) => k.getBoundingClientRect().height).filter((x) => x > 0);
    return { fmt: kb.dataset.format, n: keys.length, right: R.right, bottom: sp.bottom, vw: innerWidth, vh: innerHeight, out, fw: f.width, fh: f.height,
      iso: !!kb.querySelector('.key.iso-enter'), lt: !!kb.querySelector('[data-ch="<"]'), minH: Math.min(...h),
      knobs: [...kb.querySelectorAll('.knob')].map((n) => { const b = n.getBoundingClientRect(), d = n.querySelector('.dial').getBoundingClientRect();
        const del = kb.querySelector('[data-code="Delete"]'), db = del && del.getBoundingClientRect();
        return { label: n.getAttribute('aria-label'), role: n.getAttribute('role'), inside: b.right <= R.right + 1 && b.top >= R.top - 1, round: Math.abs(d.width - d.height) < 1 && d.width > 15,
          rightOfDel: !!db && b.left >= db.right - 1 && Math.abs(b.top - db.top) < 2 }; }) };
  });
  if (geo.knob) {
    const k = r.knobs[0] || {};
    check(r.knobs.length === 1 && k.label === 'Manopola del volume' && k.role === 'img', `${size} ${std}: manopola del volume disegnata, con etichetta`);
    check(k.inside && k.round && k.rightOfDel, `${size} ${std}: manopola tonda, a destra di Canc, dentro la tastiera ${JSON.stringify(k)}`);
  } else check(!r.knobs.length, `${size} ${std}: nessuna manopola`);
  check(r.fmt === `${size}-${std}` && r.n === geo.keys.length, `${size} ${std}: ${r.n} tasti disegnati come nel formato`);
  check(r.right <= r.vw && r.bottom <= r.vh && !r.out, `${size} ${std}: tastiera tutta nello schermo (destra ${Math.round(r.right)}, Spazio a ${Math.round(r.bottom)})`);
  check(r.fh >= 20 && r.fw >= r.fh * 0.9, `${size} ${std}: tasto F leggibile (${Math.round(r.fw)}x${Math.round(r.fh)})`);
  check(r.iso === (std === 'iso') && r.lt === (std === 'iso'), `${size} ${std}: Invio a L e tasto < solo su ISO`);
  // la prima nota (f) suona dal tasto giusto
  await pg.keyboard.type('f');
  const played = await pg.evaluate(() => DDSuonaApp.state.played.length);
  check(played === 1, `${size} ${std}: la prima nota suona`);
  check(!errors.length, `${size} ${std}: nessun errore ${errors.join(' | ')}`);
  await ctx.close();
}

console.log('Suona: scelta nel pannello, ricordata e comune; mai scritta in prova');
{
  const { ctx, pg, errors } = await open('suona', { settings: true });
  check(await pg.inputValue('#kb-size') === '75' && await pg.inputValue('#kb-std') === 'ansi', 'predefinito: 75% ANSI');
  check(await pg.$eval('#keyboard', (k) => k.dataset.format) === '75-ansi', 'tastiera predefinita 75% ANSI');
  await pg.selectOption('#kb-size', '100');
  await pg.selectOption('#kb-std', 'iso');
  check(await pg.$eval('#keyboard', (k) => k.dataset.format) === '100-iso', 'cambio dal pannello: 100% ISO');
  check(JSON.parse(await pg.evaluate(() => localStorage.getItem('dieciDita.tastiera.v1'))).size === '100', 'ricordato in dieciDita.tastiera.v1');
  await pg.goto(ORIGIN + '/scorciatoie.html');
  await pg.waitForFunction(() => window.DDScApp);
  check(await pg.$eval('#fake-kb', (k) => k.dataset.format) === '100-iso' && await pg.inputValue('#kb-size') === '100', 'Scorciatoie legge la stessa scelta');
  check(!errors.length, 'nessun errore ' + errors.join(' | '));
  await ctx.close();
}
{
  const { ctx, pg } = await open('suona', { settings: true, query: '?prova=1', fmt: { size: '60', std: 'ansi' } });
  await pg.selectOption('#kb-size', 'tkl');
  check(JSON.parse(await pg.evaluate(() => localStorage.getItem('dieciDita.tastiera.v1'))).size === '60', '?prova=1: la scelta non si scrive');
  await ctx.close();
}

console.log('Suona: la disposizione si propone dal tasto a destra della L, senza forzarla');
{
  const { ctx, pg } = await open('suona', { layout: 'it' });
  await pg.keyboard.press('Semicolon');      // tastiera US vera: «;»
  check(await pg.isVisible('#kb-detect') && /US International/.test(await pg.textContent('#kb-detect')), 'proposta della US International');
  check(await pg.evaluate(() => DDSuonaApp.state.layout) === 'it', 'la disposizione non cambia da sola');
  await pg.click('#kb-detect-no');
  check(!(await pg.isVisible('#kb-detect')), '«Resta» chiude la proposta');
  await pg.keyboard.press('Semicolon');
  check(!(await pg.isVisible('#kb-detect')), 'una volta detto no, non ripropone');
  await ctx.close();
}
{
  const { ctx, pg } = await open('suona', { layout: 'us' });
  await pg.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ò', code: 'Semicolon', bubbles: true })));
  check(await pg.isVisible('#kb-detect'), 'ò su US: proposta della italiana');
  await pg.click('#kb-detect-yes');
  check(await pg.evaluate(() => DDSuonaApp.state.layout) === 'it', '«Passa» cambia la disposizione');
  await ctx.close();
}

console.log('Proposta di disposizione: mai durante la composizione di un accento');
{
  const { ctx, pg } = await open('suona', { layout: 'it' });
  const key = (o) => pg.evaluate((o) => document.getElementById('catcher').dispatchEvent(new KeyboardEvent('keydown', { code: 'Semicolon', bubbles: true, ...o })), o);
  await pg.click('#stand');
  await key({ key: ';', isComposing: true });
  check(!(await pg.isVisible('#kb-detect')), 'Suona: «;» con isComposing non propone la US');
  await pg.evaluate(() => document.getElementById('catcher').dispatchEvent(new CompositionEvent('compositionstart', { data: '' })));
  await key({ key: ';' });
  check(!(await pg.isVisible('#kb-detect')), 'Suona: «;» durante una composizione aperta non propone la US');
  await pg.evaluate(() => document.getElementById('catcher').dispatchEvent(new CompositionEvent('compositionend', { data: '' })));
  await pg.evaluate(() => document.getElementById('catcher').dispatchEvent(new KeyboardEvent('keydown', { key: 'Dead', code: 'Quote', bubbles: true })));
  await key({ key: ';' });
  check(!(await pg.isVisible('#kb-detect')), 'Suona: «;» con un tasto morto in attesa non propone la US');
  await pg.evaluate(() => document.getElementById('catcher').dispatchEvent(new CompositionEvent('compositionend', { data: '' })));
  await key({ key: ';' });
  check(await pg.isVisible('#kb-detect'), 'Suona: il «;» normale dopo propone ancora la US (segnalazione non consumata)');
  await ctx.close();
}
{
  const { ctx, pg } = await open('sc', { layout: 'it' });
  await pg.click('[data-start="testo"]');
  await pg.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Semicolon', key: ';', isComposing: true, bubbles: true })));
  check(!(await pg.isVisible('#kb-detect')), 'Scorciatoie: «;» con isComposing non propone la US');
  await pg.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Semicolon', key: ';', bubbles: true })));
  check(await pg.isVisible('#kb-detect'), 'Scorciatoie: il «;» normale dopo propone la US');
  await ctx.close();
}
console.log('Proposta accettata con un brano solo italiano: la seconda domanda tiene il fuoco');
{
  const { ctx, pg } = await open('suona', { layout: 'it' });
  await pg.evaluate(() => document.querySelector('#cat-groups [data-song="conto-alla-rovescia"]').click());
  await pg.waitForFunction(() => DDSuonaApp.state.song && DDSuonaApp.state.song.id === 'conto-alla-rovescia');
  await pg.click('#stand');
  await pg.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: ';', code: 'Semicolon', bubbles: true })));
  check(await pg.isVisible('#kb-detect'), 'proposta della US con il brano solo italiano');
  await pg.click('#kb-detect-yes');
  await pg.waitForTimeout(150);
  const r = await pg.evaluate(() => ({ ask: !document.getElementById('kb-ask').classList.contains('hidden'), focus: document.activeElement && document.activeElement.id }));
  check(r.ask && r.focus === 'kb-ask-no', `seconda domanda aperta, fuoco su «Resta» (${JSON.stringify(r)})`);
  await ctx.close();
}

// ====================== Suona, mani 3D ======================
console.log('Suona: mani 3D in ogni formato (tastiera e mani nell\'inquadratura, dita a casa)');
for (const [size, std] of [['60', 'ansi'], ['65', 'iso'], ['75', 'ansi'], ['tkl', 'iso'], ['96', 'ansi'], ['100', 'iso']]) {
  const { ctx, pg, errors } = await open('suona', { hands: '3d', fmt: { size, std } });
  const r = await pg.evaluate(() => {
    const h = DDSuonaApp.hands3d;
    if (!h) return null;
    const cam = h.camera, kb = h.kb;
    const P = (v) => { const p = v.clone().project(cam); return [p.x, p.y]; };
    const keys = kb.all.map((e) => P(kb.topOf(e.key)));
    const tips = Object.values(h.homeTips).map(P);
    const xs = keys.map((k) => k[0]), ys = keys.map((k) => k[1]);
    // le dita di casa sopra i loro tasti (A S D F J K L ò)
    const home = { lp: 'a', lr: 's', lm: 'd', li: 'f', ri: 'j', rm: 'k', rr: 'l' };
    const off = Object.entries(home).map(([f, ch]) => h.homeTips[f].distanceTo(kb.topOf(kb.byId(ch))));
    const knob = kb.knob ? P(kb.knob.getWorldPosition(kb.knob.position.clone().set(0, 0, 0))) : null;
    return { knob, knobLabel: kb.knob && kb.knob.userData.label, fmt: `${kb.format.size}-${kb.format.std}`, n: kb.all.length, kx: [Math.min(...xs), Math.max(...xs)], ky: [Math.min(...ys), Math.max(...ys)],
      tx: [Math.min(...tips.map((t) => t[0])), Math.max(...tips.map((t) => t[0]))], off: Math.max(...off) };
  });
  const geo = FMT.geometry(size, std, 'it', 'pc');
  check(r && r.fmt === `${size}-${std}` && r.n === geo.keys.length, `${size} ${std}: tastiera 3D del formato (${r && r.n} tasti)`);
  check(r && r.kx[0] > -1 && r.kx[1] < 1 && r.ky[0] > -1 && r.ky[1] < 1, `${size} ${std}: tutti i tasti nell'inquadratura ${r && JSON.stringify([r.kx, r.ky].map((a) => a.map((x) => +x.toFixed(2))))}`);
  if (geo.knob) check(r && r.knob && Math.abs(r.knob[0]) < 1 && Math.abs(r.knob[1]) < 1 && r.knobLabel === 'Manopola del volume', `${size} ${std}: manopola 3D nell'inquadratura`);
  else check(r && !r.knob, `${size} ${std}: niente manopola 3D`);
  check(r && r.tx[0] > -0.95 && r.tx[1] < 0.95, `${size} ${std}: punte delle dita nell'inquadratura`);
  check(r && r.off < 0.012, `${size} ${std}: dita di casa sui loro tasti (scarto ${r && (r.off * 1000).toFixed(1)} mm)`);
  // il dito va sul tasto giusto: la prima nota (f) è segnata sul tasto F
  await pg.keyboard.type('f');
  const tap = await pg.evaluate(() => DDSuonaApp.state.fx.filter((x) => x.three && x.kind === 'tap').map((x) => x.ch));
  check(tap.includes('f'), `${size} ${std}: il dito suona la f`);
  check(!errors.length, `${size} ${std}: nessun errore ${errors.join(' | ')}`);
  await ctx.close();
}

// ====================== Scorciatoie ======================
console.log('Scorciatoie: tastiera disegnata in ogni formato');
for (const [size, std] of ALL) {
  const { ctx, pg, errors } = await open('sc', { fmt: { size, std } });
  await pg.click('[data-start="muoversi"]');
  const geo = FMT.geometry(size, std, 'it', 'pc');
  const r = await pg.evaluate(() => {
    const kb = document.getElementById('fake-kb'), R = kb.getBoundingClientRect();
    const kn = kb.querySelector('.knob');
    return { n: kb.querySelectorAll('button.k').length, right: R.right, left: R.left, vw: innerWidth,
      knob: kn ? { label: kn.getAttribute('aria-label'), x: +kn.style.getPropertyValue('--x'), tab: kn.tabIndex } : null };
  });
  check(geo.knob ? r.knob && r.knob.label === 'Manopola del volume' && r.knob.x === geo.knob.x && r.knob.tab < 0 : !r.knob,
    `${size} ${std}: manopola ${geo.knob ? 'disegnata, fuori dai tasti cliccabili' : 'assente'}`);
  check(r.n === geo.keys.length && r.left >= 0 && r.right <= r.vw, `${size} ${std}: ${r.n} tasti, tutta nello schermo (${Math.round(r.left)}–${Math.round(r.right)})`);
  check(!errors.length, `${size} ${std}: nessun errore ${errors.join(' | ')}`);
  await ctx.close();
}

console.log('Scorciatoie 60%: tasti assenti con Fn, dal vivo invariato');
{
  const { ctx, pg, errors } = await open('sc', { fmt: { size: '60', std: 'ansi' } });
  await pg.click('[data-start="muoversi"]');
  const go = (key) => pg.evaluate((key) => {
    const S = DDScApp.S;
    S.session.idx = S.session.steps.findIndex((st) => { const sc = window.DDSc.byId(st.id); return sc.combo.pc && sc.combo.pc.key === key && sc.combo.pc.mods.join() === 'Control'; });
    DDScApp.renderStep();
  }, key);
  await go('ArrowRight');
  check(/Ctrl\+Fn\+L/.test((await pg.textContent('#sc-combo')).replace(/\s/g, '')), 'Ctrl + → sul 60%: Ctrl + Fn + L');
  check(/dipende dalla tastiera/i.test(await pg.textContent('#sc-fnnote')), 'una riga dice che dipende dalla tastiera');
  const lit = await pg.$$eval('#fake-kb .k.on', (bs) => bs.map((b) => b.dataset.code).sort());
  check(JSON.stringify(lit) === JSON.stringify(['ControlLeft', 'Fn', 'KeyL']), 'accesi Ctrl, Fn e L ' + lit);
  // dal vivo: la tastiera vera manda la freccia (Fn lo gestisce la tastiera): il passo vale
  await pg.focus('#field');
  await pg.keyboard.press('Control+ArrowRight');
  await pg.waitForFunction(() => DDScApp.S.session.idx > 0 && /Giusto/.test(document.getElementById('sc-status').textContent), null, { timeout: 5000 }).catch(() => {});
  check(/Giusto/.test(await pg.textContent('#sc-status')), 'dal vivo Ctrl + → vale anche col formato 60%');
  check(!errors.length, 'nessun errore ' + errors.join(' | '));
  await ctx.close();
}
{
  const { ctx, pg, errors } = await open('sc', { fmt: { size: '60', std: 'iso' } });
  await pg.click('[data-start="schede"]');
  await pg.evaluate(() => {
    const S = DDScApp.S;
    S.session.idx = S.session.steps.findIndex((st) => { const sc = window.DDSc.byId(st.id); return sc.combo.pc && sc.combo.pc.key === 'F5'; });
    DDScApp.renderStep();
  });
  check(/Fn\+5/.test((await pg.textContent('#sc-combo')).replace(/\s/g, '')), 'Ricarica (F5) sul 60%: Fn + 5');
  await pg.click('#fake-kb [data-code="Digit5"]');
  check(/Riprova|non è/.test(await pg.textContent('#sc-status')), 'solo 5, senza Fn: non vale');
  await pg.click('#fake-kb [data-code="Fn"]');
  check(await pg.$eval('#fake-kb [data-code="Fn"]', (b) => b.classList.contains('latched')), 'Fn resta agganciato');
  await pg.click('#fake-kb [data-code="Digit5"]');
  check(/Giusto|Ecco/.test(await pg.textContent('#sc-status')), 'Fn + 5 sulla tastiera disegnata vale');
  check(!errors.length, 'nessun errore ' + errors.join(' | '));
  await ctx.close();
}

console.log('Scorciatoie: Fn agganciato e poi cambio formato: la combinazione giusta vale (guidato e a memoria)');
for (const pass of [1, 2]) {
  const { ctx, pg, errors } = await open('sc', { fmt: { size: '60', std: 'iso' } });
  await pg.click('[data-start="schede"]');
  await pg.evaluate((pass) => {
    const S = DDScApp.S;
    S.session.idx = S.session.steps.findIndex((st) => { const sc = window.DDSc.byId(st.id); return st.pass === pass && sc.combo.pc && sc.combo.pc.key === 'F5'; });
    DDScApp.renderStep();
  }, pass);
  await pg.click('#fake-kb [data-code="Fn"]');
  check(await pg.$eval('#fake-kb [data-code="Fn"]', (b) => b.classList.contains('latched')), `giro ${pass}: Fn agganciato sul 60%`);
  await pg.selectOption('#kb-size', '100');
  check(await pg.evaluate(() => DDScApp.S.latched.size) === 0, `giro ${pass}: cambiando formato gli agganci si sciolgono`);
  await pg.click('#fake-kb [data-code="F5"]');
  check(/Giusto|Ecco/.test(await pg.textContent('#sc-status')), `giro ${pass}: F5 sul 100% vale al primo colpo (${(await pg.textContent('#sc-status')).trim().slice(0, 60)})`);
  check(!errors.length, 'nessun errore ' + errors.join(' | '));
  await ctx.close();
}

console.log('Scorciatoie: mani 3D con frecce (75%) e con Fn (60%)');
for (const [size, key, want] of [['75', 'ArrowRight', ['ArrowRight', 'ControlLeft']], ['60', 'ArrowRight', ['ControlLeft', 'Fn', 'KeyL']], ['100', 'Home', ['Home']]]) {
  const { ctx, pg, errors } = await open('sc', { hands: '3d', fmt: { size, std: 'ansi' } });
  await pg.click('[data-start="muoversi"]');
  await pg.waitForFunction(() => document.body.dataset.hands === '3d', null, { timeout: 90000 });
  await pg.evaluate((key) => {
    const S = DDScApp.S;
    S.session.idx = S.session.steps.findIndex((st) => { const sc = window.DDSc.byId(st.id); return sc.combo.pc && sc.combo.pc.key === key; });
    DDScApp.renderStep();
  }, key);
  const r = await pg.evaluate(() => {
    const h = DDScApp.hands;
    const st = DDScApp.S.session.step;
    const sc = window.DDSc.byId(st.id);
    const geo = window.DD.Formati.geometry(DDScApp.S.fmt.size, DDScApp.S.fmt.std, DDScApp.S.layout, DDScApp.S.platform);
    const ps = window.DDSc.fingersFor(window.DDSc.comboFor(sc, 'pc'), 'pc', DDScApp.S.layout, geo).map((f) => ({ id: f.code }));
    const cam = h.camera;
    const xs = h.kb.all.map((e) => h.kb.topOf(e.key).project(cam));
    return { fmt: h.kb.format.size, ok: h.resolvable(ps).map((p) => p.id).sort(), all: ps.length, why: document.getElementById('stage-why').textContent,
      inside: xs.every((v) => Math.abs(v.x) < 1 && Math.abs(v.y) < 1) };
  });
  check(r.fmt === size && JSON.stringify(r.ok) === JSON.stringify(want.sort()) && r.ok.length === r.all, `${size}: la presa è tutta sulla tastiera 3D (${r.ok})`);
  check(r.inside, `${size}: tastiera 3D tutta nell'inquadratura`);
  check(!r.why, `${size}: nessun avviso di tasti mancanti`);
  check(!errors.length, `${size}: nessun errore ${errors.join(' | ')}`);
  await ctx.close();
}

console.log('Scorciatoie: la mano 3D arriva davvero sui tasti lontani (punta sul tasto al contatto) e torna a casa');
const FAR = /^(Escape|F\d+|Insert|Delete|Home|End|PageUp|PageDown|Arrow|Numpad|NumLock|PrintScreen|ScrollLock|Pause)/;
for (const size of SIZES) {
  const { ctx, pg, errors } = await open('sc', { hands: '3d', fmt: { size, std: 'ansi' } });
  await pg.click('[data-start="muoversi"]');
  await pg.waitForFunction(() => document.body.dataset.hands === '3d', null, { timeout: 90000 });
  const geo = FMT.geometry(size, 'ansi', 'it', 'pc');
  const codes = geo.keys.filter((k) => FAR.test(k.code)).map((k) => ({ code: k.code, f3: k.f === 'th' ? 'rt' : k.f }));
  const r = await pg.evaluate(async (codes) => {
    const h = DDScApp.hands;
    const step = (t) => { h.manualClock = t; h._animate(t); };    // senza disegnare: solo movimento e IK
    const out = [];
    let t = 1000;
    await new Promise((r) => setTimeout(r, 700));     // la presa dimostrativa del passo (dopo 450 ms) non si mescola
    h.renderAt(t); h._suggested = null; h.clearFx();
    for (const { code, f3 } of codes) {
      h.renderAt(t);
      h.chord([{ id: code, f3, finger: f3[1] === 't' ? 'th' : f3, role: 'key' }]);
      const c = h.contacts(f3).find((x) => x.id === code);
      if (!c) { out.push({ code, miss: 'nessun contatto' }); continue; }
      for (; t < c.t; t += 1 / 60) step(t);
      step(c.t);
      const tip = h.tip(f3), key = h.keyTop(code);
      const d = Math.hypot(tip[0] - key[0], tip[2] - key[2]), dy = tip[1] - key[1];
      // ritorno: un secondo e mezzo dopo, mano e dita di nuovo a casa
      for (t = c.t; t < c.t + 1.5; t += 1 / 60) step(t);
      const hand = f3[0] === 'l' ? h.hands.left : h.hands.right;
      const back = hand.root.position.distanceTo(hand.home);
      const home = Math.hypot(h.tip(f3)[0] - h.homeTips[f3].x, h.tip(f3)[2] - h.homeTips[f3].z);
      out.push({ code, f3, d, dy, back, home });
    }
    h.release();
    return out;
  }, codes);
  const bad = r.filter((x) => x.miss || x.d > 0.008 || x.dy > 0.007 || x.dy < -0.004);
  const worst = r.reduce((a, x) => (x.d > (a ? a.d : -1) ? x : a), null);
  check(r.length === codes.length && !bad.length,
    `${size}: ${r.length} tasti lontani, punta sul tasto al contatto (peggiore ${worst ? worst.code + ' ' + (worst.d * 1000).toFixed(1) + ' mm' : '-'})${bad.length ? ' NO: ' + bad.map((x) => `${x.code} ${x.miss || (x.d * 1000).toFixed(0) + 'mm/' + (x.dy * 1000).toFixed(0)}`).join(', ') : ''}`);
  const notBack = r.filter((x) => !x.miss && (x.back > 0.0015 || x.home > 0.004));
  check(!notBack.length, `${size}: dopo la presa mano e dito tornano a casa${notBack.length ? ' NO: ' + notBack.map((x) => x.code).join(', ') : ''}`);
  check(!errors.length, `${size}: nessun errore ${errors.join(' | ')}`);
  await ctx.close();
}

await browser.close();
server.close();
console.log(failures ? `\n${failures} controlli falliti` : '\nTutto ok');
process.exit(failures ? 1 : 0);
