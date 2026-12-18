// e2e dell'aspetto delle mani 3D in Suona: peli a ciuffi, stile «Dita colorate», cornetto portafortuna sul mignolo.
// Server statico interno su loopback, Chromium con WebGL software; controlli sullo stato della scena a tempo fermo.
//   node tests/e2e-aspetto.mjs
//   SHOTS=/tmp/aspetto node tests/e2e-aspetto.mjs     # anche le schermate (cornetto Davanti / Dall'alto, dita colorate)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, launchOptions } from './pw.mjs';
import DITA from '../js/dita.js';   // colori delle dita: unica tabella

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = process.env.SHOTS || '';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.glb': 'model/gltf-binary',
  '.mp3': 'audio/mpeg', '.woff2': 'font/woff2', '.css': 'text/css', '.json': 'application/json' };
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
const PAGE = `http://127.0.0.1:${server.address().port}/suona.html`;
let failures = 0;
function check(cond, msg) { if (cond) console.log('  ok  ' + msg); else { failures++; console.log('  NO  ' + msg); } }
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

const browser = await chromium.launch(launchOptions(['--use-angle=swiftshader', '--enable-unsafe-swiftshader']));
const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
await ctx.addInitScript(() => {
  window.DD_HANDS_FORCE = '3d'; window.DD_HANDS_NO_GUARD = true; window.DD_INTRO_FORCE = 'off';
  if (!localStorage.getItem('dieciDita.suona.v2')) localStorage.setItem('dieciDita.suona.v2', JSON.stringify({ v: 2, guide: true, hands: { on: true } }));
});
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(PAGE);
await page.waitForFunction(() => window.DDSuonaApp && window.DDSuonaApp.hands3d, null, { timeout: 120000 });
const H = (fn, arg) => page.evaluate(fn, arg);
await H(() => window.DDSuonaApp.hands3d.renderer.setAnimationLoop(null));
const frame = (t = 5) => H((t) => { const h = window.DDSuonaApp.hands3d; h.renderAt(t); h.renderAt(t + 0.3); h.renderAt(t + 0.6); }, t);
const shot = async (name) => {
  if (!SHOTS) return;
  const bb = await page.locator('#hands3d').boundingBox();
  await page.screenshot({ path: path.join(SHOTS, name + '.png'), clip: bb });
};

// ---------- Peli ----------
console.log('Peli');
{
  const r = await H(() => {
    const h = window.DDSuonaApp.hands3d, L = h.hands.left;
    h.setLook({ style: 'piene', opacity: 0.6, hair: { amount: 0, color: 'auto' } }); h.renderAt(5);
    const off = L.hairMeshes.map((m) => m.visible);
    h.setLook({ hair: { amount: 0.5, color: 'auto' } }); h.renderAt(5);
    const half = L.hairMeshes.map((m) => m.visible);
    const g = L.hairMeshes[0].geometry;
    const aR = g.attributes.aR.array;
    let below = 0; for (let i = 0; i < aR.length; i += 6) if (aR[i] < 0.5) below++;
    return { off, half, tris: L.hairTriangles + h.hands.right.hairTriangles, strands: aR.length / 6, below,
      taper: [...g.attributes.aT.array.slice(0, 6)], hasSkin: !!g.attributes.skinIndex, alpha: L.hairU.uHairAlpha.value };
  });
  check(r.off.every((v) => !v), 'senza peli niente da disegnare');
  check(r.half.every((v) => v), 'con i peli: mano e avambraccio');
  check(r.tris < 20000, `leggeri: ${r.tris} triangoli per le due mani (i gusci di prima erano molti di più)`);
  check(Math.abs(r.below / r.strands - 0.5) < 0.06, `a metà quantità si vede circa metà dei peli (${(r.below / r.strands).toFixed(2)})`);
  check(r.taper.join() === '0,0,1,0,0,1', 'ogni pelo: due lame con la punta assottigliata');
  check(r.hasSkin, 'i peli della mano seguono lo scheletro');
  const z = await H(() => {
    // zone: niente peli oltre le falangi prossimali (punte e polpastrelli puliti)
    const L = window.DDSuonaApp.hands3d.hands.left, g = L.hairMeshes[0].geometry;
    const names = L.mesh.skeleton.bones.map((b) => b.name);
    const si = g.attributes.skinIndex.array, sw = g.attributes.skinWeight.array;
    let far = 0, prox = 0, back = 0;
    for (let i = 0; i < si.length; i += 24) {
      let k = 0; for (let c = 1; c < 4; c++) if (sw[i + c] > sw[i + k]) k = c;
      const n = names[si[i + k]];
      if (/intermediate|distal|tip/.test(n)) far++;
      else if (/proximal/.test(n) && !/thumb/.test(n)) prox++;
      else back++;
    }
    return { far, prox, back };
  });
  check(z.far <= (z.prox + z.back) * 0.01, `praticamente nessun pelo su falangi medie, distali e punte (${z.far})`);
  check(z.prox > 0 && z.prox < z.back * 0.35, `un accenno sulle falangi prossimali (${z.prox} contro ${z.back} su dorso e polso)`);
  const s = await H(() => { const h = window.DDSuonaApp.hands3d; h.setLook({ style: 'sagoma', opacity: 0.35 }); h.renderAt(5); return h.hands.left.hairU.uHairAlpha.value; });
  check(s < r.alpha, `con la Sagoma i peli si attenuano (${s.toFixed(2)} contro ${r.alpha.toFixed(2)})`);
  check(await H(() => { const L = window.DDSuonaApp.hands3d.hands.left; L.setHairShells(4); const ok = L.hairU.uCount.value === 4; L.setHairShells(12); return ok; }), 'densità riducibile al volo se i fotogrammi calano');
  // il degrado taglia anche i vertici: si disegnano solo i ciuffi tenuti (drawRange), ciuffi interi
  const dr = await H(() => {
    const h = window.DDSuonaApp.hands3d, L = h.hands.left;
    h.setLook({ style: 'piene', opacity: 0.6, hair: { amount: 1, color: 'auto' } }); h.renderAt(5);
    const g = L.hairMeshes[0].geometry, all = g.attributes.position.count;
    const full = g.drawRange.count;
    L.setHairShells(4);
    const low = g.drawRange.count;
    const aR = g.attributes.aR.array, k = L.hairU.uHair.value * L.hairU.uCount.value / 12;
    let kept = 0; for (let i = 0; i < aR.length; i += 6) if (aR[i] < k) kept++;
    L.setHairShells(12);
    return { all, full, low, kept };
  });
  check(dr.full >= dr.all && dr.low < dr.all * 0.4 && dr.low % 6 === 0 && dr.low >= dr.kept * 6, `degrado: vertici disegnati ${dr.low} su ${dr.all} (ciuffi tenuti ${dr.kept})`);
  for (const cam of ['attuale', 'tre-quarti']) for (const skin of ['t2', 't5']) for (const amount of [0.5, 1]) {
    await H((o) => window.DDSuonaApp.hands3d.setLook({ cam: o.cam, style: 'piene', opacity: 0.6, skin: o.skin, hair: { amount: o.amount, color: 'auto' } }), { cam, skin, amount });
    await frame();
    await shot(`peli-${cam}-${skin}-${amount}`);
  }
  await H(() => window.DDSuonaApp.hands3d.setLook({ hair: { amount: 0, color: 'auto' } }));
}

// ---------- Dita colorate ----------
console.log('Dita colorate');
{
  const opts = await H(() => [...document.querySelectorAll('#hp-look [data-k="style"] option')].map((o) => o.value));
  check(opts.includes('colorate'), `nel pannello Mani c'è lo stile «Dita colorate» (${opts.join(', ')})`);
  await page.click('#btn-hands');
  await page.selectOption('#hp-look [data-k="style"]', 'colorate');
  const saved = await H(() => JSON.parse(localStorage.getItem('dieciDita.suona.v2')).hands.look.style);
  check(saved === 'colorate', 'scelta ricordata nelle preferenze');
  await page.click('#hp-close');
  await frame();
  const u = await H(() => { const L = window.DDSuonaApp.hands3d.hands.left.material.userData.u; return { tint: L.uTintAll.value, index: '#' + L.uFC.value[2].getHexString(), pinky: '#' + L.uFC.value[5].getHexString() }; });
  check(u.tint > 0.3 && u.tint <= 0.6, `tinta tenue (${u.tint})`);
  check(u.index === DITA.FILL.li && u.pinky === DITA.FILL.lp, `ogni dito nel colore del gioco (indice ${u.index}, mignolo ${u.pinky})`);
  await H(() => { const h = window.DDSuonaApp.hands3d; h.setLook({ style: 'piene', opacity: 0.6 }); h.renderAt(5); });
  check(await H(() => window.DDSuonaApp.hands3d.hands.left.material.userData.u.uTintAll.value) === 0, 'gli altri stili restano senza tinta');
  for (const cam of ['attuale', 'tre-quarti']) for (const skin of ['t2', 't5']) {
    await H((o) => { const h = window.DDSuonaApp.hands3d; h.setLook({ cam: o.cam, style: 'colorate', opacity: 0.6, skin: o.skin }); h.suggest([{ id: 'k', finger: 'rm' }], 'k'); }, { cam, skin });
    await frame(10);
    await shot(`dita-colorate-${cam}-${skin}`);
  }
}

// ---------- Cornetto ----------
console.log('Cornetto');
{
  const c0 = await H(() => { document.body.dataset.stage = 'classica'; const h = window.DDSuonaApp.hands3d; h.applyStage(); return h.charm(); });
  check(c0 === null, 'palco classica: niente cornetto');
  const c1 = await H(() => { document.body.dataset.stage = 'popolare'; return new Promise((r) => setTimeout(() => r(window.DDSuonaApp.hands3d.charm()), 50)); });
  check(c1 === 'cornetto', 'palco «popolare» (Santa Lucia, Funiculì): compare da solo');
  const on = await H(async () => {
    const THREE = await import('three');
    const h = window.DDSuonaApp.hands3d, R = h.hands.right, g = R.charm.group;
    let p = g.parent, bone = null;
    while (p) { if (p.isBone) { bone = p.name; break; } p = p.parent; }
    h.setLook({ cam: 'attuale', style: 'sagoma', opacity: 0.35 }); h.renderAt(5);
    const a = g.children[2].getWorldPosition(new THREE.Vector3());
    const opSag = g.children[2].material.opacity;
    h.suggest([{ id: 'p', finger: 'rp' }], 'p'); h.renderAt(5.3); h.renderAt(5.6); h.renderAt(5.9);
    const b = g.children[2].getWorldPosition(new THREE.Vector3());
    h.setLook({ style: 'piene', opacity: 0.6 }); h.renderAt(6);
    const opPiene = g.children[2].material.opacity;
    const left = !!h.hands.left.charm;
    return { bone, moved: a.distanceTo(b), opSag, opPiene, left };
  });
  check(on.bone === 'pinky-finger-phalanx-proximal', `anellino sulla falange del mignolo (${on.bone})`);
  check(on.moved > 0.004, `segue il dito quando il mignolo va su P (${(on.moved * 1000).toFixed(1)} mm)`);
  check(on.opSag < on.opPiene && on.opSag >= 0.5, `trasparenza dallo stile (Sagoma ${on.opSag.toFixed(2)}, Piene ${on.opPiene.toFixed(2)})`);
  check(!on.left, 'solo sulla mano destra');
  const forced = await H(() => { const h = window.DDSuonaApp.hands3d; h.setCharm(null); const a = h.charm(); h.setCharm('auto'); const b = h.charm(); document.body.dataset.stage = 'classica'; h.applyStage(); h.setCharm('cornetto'); const c = h.charm(); h.setCharm('auto'); const d = h.charm(); return [a, b, c, d]; });
  check(forced.join() === ',cornetto,cornetto,', `setCharm(null | 'auto' | 'cornetto'): ${JSON.stringify(forced)}`);
  await H(() => { document.body.dataset.stage = 'popolare'; window.DDSuonaApp.hands3d.applyStage(); });
  for (const cam of ['attuale', 'piombo']) for (const style of ['sagoma', 'piene']) {
    await H((o) => { const h = window.DDSuonaApp.hands3d; h.setLook({ cam: o.cam, style: o.style, opacity: o.style === 'sagoma' ? 0.35 : 0.6, skin: 't3' }); h.clearFx(); }, { cam, style });
    await frame(20);
    await shot(`cornetto-${cam}-${style}`);
  }
}

check(errors.length === 0, `nessun errore nella pagina (${errors.join(' | ')})`);
await browser.close();
server.close();
console.log(failures ? `\n${failures} controlli falliti` : '\nTutto ok');
process.exit(failures ? 1 : 0);
