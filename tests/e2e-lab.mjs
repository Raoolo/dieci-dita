/* Test end-to-end del laboratorio (lab.html) con Playwright, aperto da file:// (nessun server).
 * Uso: node tests/e2e-lab.mjs        (SHOTS=/tmp/cartella per salvare le schermate)
 * Variabili PW_MODULE / PW_CHROME come in tests/e2e.mjs.
 * Copre: tre modalità, errori, maiuscole, pausa, cambio modalità, ferma, muto, guida decrescente,
 * aiuto nel finale, conclusione e confronto, ripasso facoltativo, focus, mobile, nessuna richiesta di rete,
 * verifica audio strutturale (note immediate, accordi del Concerto, identità stabile, render offline senza saturazione).
 */
import { chromium, launchOptions } from './pw.mjs';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const URL = 'file://' + ROOT + '/lab.html';
const shots = process.env.SHOTS || '';

const browser = await chromium.launch(launchOptions(['--autoplay-policy=no-user-gesture-required']));

async function open(viewport, opts = {}) {
  const page = await browser.newPage({ viewport, ...opts });
  const errors = [];
  const remote = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('request', (r) => { if (!r.url().startsWith('file://') && !r.url().startsWith('data:')) remote.push(r.url()); });
  await page.goto(URL);
  return { page, errors, remote };
}

const st = (page) => page.evaluate(() => {
  const r = DDLabApp.active();
  return r ? { state: r.state, step: r.stepIndex, pos: r.pos, expected: r.expected, errors: r.errors, done: r.done, final: r.step && r.step.final } : null;
});
const status = (page) => page.textContent('#status');
const shot = (page, n) => (shots ? page.screenshot({ path: `${shots}/${n}.png`, fullPage: true }) : null);

/** Suona il carattere atteso; controlla che la nota parta subito. */
async function typeExpected(page, { check = true } = {}) {
  const s = await st(page);
  await page.keyboard.type(s.expected);
  if (!check) return;
  const last = await page.evaluate(() => {
    const a = DDLabApp.audio;
    const ev = a.log.filter((e) => e.type === 'note' || e.type === 'brush').at(-1);
    return { ev, now: a.now };
  });
  assert.ok(last.ev, 'suono per il tasto giusto');
  assert.ok(last.ev.when - last.now < 0.03, `nota immediata (${(last.ev.when - last.now).toFixed(3)}s)`);
}
async function typeUntil(page, cond) {
  for (let g = 0; g < 400; g++) {
    const s = await st(page);
    if (cond(s)) return s;
    await typeExpected(page, { check: g % 5 === 0 });
  }
  throw new Error('typeUntil: condizione mai raggiunta');
}

// ====================== Desktop ======================
{
  const { page, errors, remote } = await open({ width: 1280, height: 900 });
  assert.equal(await page.textContent('#intro-title'), 'Duetto');
  assert.equal((await page.$$('#steps li')).length, 6);
  assert.equal((await page.$$('.key[data-ch]')).length, 27, '26 lettere + spazio');
  assert.equal((await page.$$('.key .bump')).length, 2, 'rilievi su F e J');
  await shot(page, 'lab-01-intro');

  // ---- Duetto: ascolto, risposta, errore, maiuscole ----
  await page.click('#btn-start');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'catcher', 'focus sulla tastiera fisica');
  assert.match(await status(page), /Ascolta: «fj»/);
  assert.equal((await st(page)).state, 'listening');
  assert.ok(await page.$('#keyboard.colors'), 'guida piena: colori delle dita');
  assert.equal(await page.locator('.key.is-next').count(), 0, 'in ascolto nessun tasto fermo acceso');
  await page.waitForFunction(() => /Tocca a te/.test(document.getElementById('status').textContent), null, { timeout: 4000 });
  assert.equal(await page.$eval('.key.is-next', (e) => e.dataset.ch), 'f', 'al proprio turno torna il suggerimento');
  const calls = await page.evaluate(() => DDLabApp.audio.log.filter((e) => e.type === 'call').map((e) => e.midi));
  assert.deepEqual(calls, await page.evaluate(() => ['f', 'j'].map(DDLab.keyPitch)), 'la frase ascoltata ha le note dei tasti');
  for (const e of await page.evaluate(() => DDLabApp.audio.log.filter((x) => x.type === 'call')))
    assert.ok(e.attack > 0 && e.attack < 0.02 && e.dur > 0.5 && e.peak < 0.35, 'inviluppo morbido');

  await page.keyboard.type('k');
  assert.equal((await st(page)).pos, 0, 'errore non avanza');
  assert.match(await status(page), /Stonatura: qui va «f», con l'indice sinistro\./);
  assert.ok(await page.$('#text .ch.wrong'));
  assert.equal(await page.evaluate(() => DDLabApp.audio.log.at(-1).type), 'error');
  await page.keyboard.type('F');
  assert.match(await status(page), /blocco maiuscole/);
  assert.equal((await st(page)).errors, 1, 'maiuscola non conta come stonatura');
  await typeExpected(page);
  await typeExpected(page);
  assert.equal((await st(page)).pos, 2);
  assert.match(await status(page), /Premi Spazio/);
  assert.equal(await page.textContent('#text .sp.current'), '␣');

  // ---- Pausa con Esc: tasti ignorati, tempo fermo ----
  await page.keyboard.press('Escape');
  assert.equal((await st(page)).state, 'paused');
  assert.ok(await page.isVisible('#veil'));
  const ms1 = await page.evaluate(() => DDLabApp.active().activeMs());
  await page.keyboard.type(' ');
  await page.waitForTimeout(300);
  assert.equal((await st(page)).pos, 2, 'in pausa non si avanza');
  assert.equal(await page.evaluate(() => DDLabApp.active().activeMs()), ms1, 'tempo fermo in pausa');
  await shot(page, 'lab-02-pausa');
  await page.keyboard.press('Escape');
  assert.notEqual((await st(page)).state, 'paused');

  // ---- Cambio modalità sicuro ----
  await page.click('#tab-concerto');
  assert.ok(await page.isVisible('#switch-confirm'));
  assert.equal((await st(page)).state, 'paused', 'in attesa di conferma lo studio si ferma');
  await page.click('#switch-no');
  assert.ok(!(await page.isVisible('#switch-confirm')));
  assert.notEqual((await st(page)).state, 'paused');
  assert.equal((await st(page)).pos, 2, 'lo studio continua da dove era');

  // ---- Focus perso e ritrovato ----
  await page.evaluate(() => document.getElementById('catcher').blur());
  await page.waitForTimeout(120);
  assert.match(await status(page), /Clicca sul foglio/);
  await page.click('#text');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'catcher');

  assert.match(await status(page), /Premi Spazio/);
  await page.keyboard.press('Space');
  assert.match(await status(page), /Ascolta: «jf»/);
  assert.equal(await page.locator('#text .sp.current').count(), 0);

  // ---- Riascolta e Ferma ----
  await page.click('#btn-replay');
  assert.equal((await st(page)).state, 'listening');
  await page.click('#btn-stop');
  assert.ok(await page.isVisible('#intro'));
  assert.match(await status(page), /Studio fermato/);
  assert.equal(await page.evaluate(() => DDLabApp.audio.phrasePlaying), false);

  // ---- Muto ----
  await page.click('#btn-mute');
  assert.equal(await page.getAttribute('#btn-mute', 'aria-pressed'), 'true');
  assert.equal(await page.textContent('#mute-label'), 'Muto');
  await page.click('#btn-mute');
  assert.equal(await page.evaluate(() => DDLabApp.audio.muted), false);

  // ---- Duetto completo con stonature: guida decrescente, aiuto nel finale ----
  await page.click('#btn-start');
  await typeUntil(page, (s) => s.step === 2);
  assert.ok(!(await page.$('#keyboard.colors')), 'dal passo 3 niente colori');
  await page.waitForFunction(() => DDLabApp.active().state === 'playing', null, { timeout: 4000 });
  assert.ok(await page.$('.key.is-next'), 'passo 3: tasto acceso al proprio turno');
  await typeUntil(page, (s) => s.step === 4);
  await page.waitForFunction(() => DDLabApp.active().state === 'playing', null, { timeout: 4000 });
  assert.equal(await page.$('.key.is-next'), null, 'passo 5: tasto spento');
  await page.waitForSelector('.key.is-next', { timeout: 4000 });  // si accende dopo un'esitazione
  await typeUntil(page, (s) => s.final);
  await page.waitForFunction(() => DDLabApp.active().state === 'playing', null, { timeout: 4000 });
  await shot(page, 'lab-03-finale');
  assert.equal(await page.$('.key.is-next'), null, 'finale senza aiuto');
  assert.equal(await page.$('#hands:not(.hidden)'), null, 'finale senza mani');
  const exp = (await st(page)).expected;
  const wrong = exp === 'q' ? 'w' : 'q';
  for (let i = 0; i < 3; i++) await page.keyboard.type(wrong);
  assert.ok(await page.$(`.key.is-next[data-ch="${exp === ' ' ? ' ' : exp}"]`), 'dopo 3 stonature si mostra il tasto');
  assert.match(await status(page), /Ecco il tasto/);
  await typeUntil(page, (s) => s.done);
  await page.waitForSelector('#results:not(.hidden)');
  await shot(page, 'lab-04-risultati-duetto');
  assert.match(await page.textContent('#res-title'), /Studio finito in Duetto/);
  assert.match(await page.textContent('#res-metrics'), /1 aiuto/);
  assert.match(await page.textContent('#res-compare'), /Prova anche Concerto e Improvvisazione/);

  // ---- Ripasso facoltativo: mirato e senza toccare i risultati ----
  assert.ok(await page.isVisible('#review'));
  const reason = await page.textContent('#review-reason');
  const letter = await page.evaluate(() => DDLabApp.state.review.letter);
  assert.match(reason, new RegExp(`sulla «${letter}»`));
  const tableBefore = await page.textContent('#res-table');
  const compareBefore = await page.textContent('#res-compare');
  await page.click('#btn-review');
  assert.match(await page.textContent('#step-title'), /Ripasso/);
  assert.equal((await page.$$('#steps li')).length, 1);
  await typeUntil(page, (s) => s.done);
  await page.waitForSelector('#results:not(.hidden)');
  assert.match(await page.textContent('#review-outcome'), /Ripasso finito: nessuna stonatura/);
  assert.equal(await page.textContent('#res-table'), tableBefore, 'tabella intatta');
  assert.equal(await page.textContent('#res-compare'), compareBefore, 'confronto intatto');

  // ---- Concerto: base attiva, note sempre sull'accordo ----
  assert.match(await page.textContent('#btn-next'), /Prova Concerto/);
  await page.click('#btn-next');
  assert.equal(await page.textContent('#intro-title'), 'Concerto');
  await page.click('#btn-start');
  assert.equal(await page.evaluate(() => DDLabApp.audio.backingOn), true);
  assert.notEqual(await status(page), '');
  await typeUntil(page, (s) => s.step === 2);
  await page.waitForFunction(() => DDLabApp.audio.currentBar() >= 1, null, { timeout: 5000 });
  for (let i = 0; i < 4; i++) await typeExpected(page);   // note sul secondo accordo (Sol)
  const concert = await page.evaluate(() => {
    const a = DDLabApp.audio; const b = a._backing; const barDur = b.beat * 4;
    const bad = a.log.filter((e) => e.type === 'note' && e.when > b.t0).filter((e) => {
      const chord = DDLab.chordAt(Math.max(0, Math.floor((e.when - b.t0) / barDur)));
      return !chord.pcs.includes(((e.midi % 12) + 12) % 12);
    });
    return { bad: bad.length, ticks: a.log.filter((e) => e.type === 'tick').length, pads: a.log.filter((e) => e.type === 'pad').length };
  });
  assert.equal(concert.bad, 0, 'note del Concerto sugli accordi');
  assert.ok(concert.ticks > 4 && concert.pads >= 3, 'base ritmica attiva ' + JSON.stringify(concert));
  // pausa: contesto sospeso, base ferma; ripresa
  await page.click('#btn-pause');
  await page.waitForFunction(() => DDLabApp.audio.ctx.state === 'suspended', null, { timeout: 2000 });
  await page.click('#btn-resume-veil');
  await page.waitForFunction(() => DDLabApp.audio.ctx.state === 'running', null, { timeout: 2000 });
  await typeUntil(page, (s) => s.done);
  await page.waitForSelector('#results:not(.hidden)');
  assert.equal(await page.evaluate(() => DDLabApp.audio.backingOn), false, 'base spenta alla fine');
  assert.match(await page.textContent('#res-compare'), /finale senza aiuto/i);
  assert.equal(await page.evaluate(() => DDLabApp.state.results.concerto.finalText), await page.evaluate(() => DDLabApp.state.results.duetto.finalText), 'stesso finale: confronto a parità di testo');
  assert.ok(!(await page.isVisible('#review')), 'zero stonature: nessun ripasso proposto');

  // ---- Improvvisazione: identità stabile, bordone ----
  await page.click('#btn-next');
  await page.click('#btn-start');
  assert.equal(await page.evaluate(() => DDLabApp.audio.droneOn), true);
  const startIdx = await page.evaluate(() => DDLabApp.audio.log.length);
  await typeUntil(page, (s) => s.done);
  await page.waitForSelector('#results:not(.hidden)');
  const ident = await page.evaluate((from) => DDLabApp.audio.log.slice(from).filter((e) => e.type === 'note' && e.vel > 0.6), startIdx);
  const typed = await page.evaluate(() => DDLab.studySteps(0).map((s) => s.text).join('').replace(/ /g, ''));
  assert.deepEqual(ident.map((e) => e.midi), await page.evaluate((t) => Array.from(t).map(DDLab.keyPitch), typed), 'ogni tasto, sempre la sua nota');
  assert.equal(await page.evaluate(() => DDLabApp.audio.droneOn), false);
  assert.equal((await page.$$('#res-table .fav')).length, 3);
  await page.click('#res-table tbody tr:nth-child(1) .fav');
  assert.equal(await page.getAttribute('#res-table tbody tr:nth-child(1) .fav', 'aria-pressed'), 'true');
  assert.ok(!(await page.isVisible('#btn-next')), 'tutte provate');
  await shot(page, 'lab-05-confronto');

  // ---- Nessun salvataggio nel browser della v1 ----
  assert.equal(await page.evaluate(() => localStorage.length), 0, 'niente localStorage');

  // ---- Verifica audio offline: inviluppi e assenza di saturazione ----
  const render = await page.evaluate(async () => {
    const sr = 44100; const off = new OfflineAudioContext(2, sr * 8, sr);
    const a = new DDLab.LabAudio({ context: off });
    a.ensure();
    a.startBacking = a.startBacking.bind(a);
    a._backing = { out: (() => { const g = off.createGain(); g.connect(a.bus); return g; })(), beat: 60 / DDLab.CONCERT_BPM, t0: 0.1, next: 0 };
    a.scheduleBackingUntil(6);
    // raffica di note veloci sopra la base (caso peggiore) + errore + spazio
    'lei ride se fa freddo'.split('').forEach((c, i) => {
      const m = DDLab.keyPitch(c);
      if (m !== null) a.voice(DDLab.snapToChord(m, DDLab.chordAt(Math.floor(i * 0.12 / (4 * a._backing.beat)))), 0.2 + i * 0.12, { vel: 0.62, row: DDLab.rowOf(c) });
    });
    const buf = await off.startRendering();
    const d = buf.getChannelData(0);
    let peak = 0, sum = 0, tail = 0;
    for (let i = 0; i < d.length; i++) { const v = Math.abs(d[i]); if (v > peak) peak = v; sum += v * v; }
    for (let i = d.length - sr * 0.25; i < d.length; i++) tail = Math.max(tail, Math.abs(d[i]));
    return { peak, rms: Math.sqrt(sum / d.length), first: Math.abs(d[0]), tail };
  });
  assert.ok(render.peak < 1, `nessuna saturazione (picco ${render.peak.toFixed(3)})`);
  assert.ok(render.peak > 0.05 && render.rms > 0.005, 'si sente');
  assert.ok(render.first < 0.001, 'nessun clic iniziale');
  console.log(`  audio offline: picco ${render.peak.toFixed(3)}, RMS ${render.rms.toFixed(4)}`);

  assert.deepEqual(remote, [], 'nessuna richiesta di rete');
  assert.deepEqual(errors, [], 'nessun errore in console');
  await page.close();
  console.log('desktop: ok');
}

// ====================== Cambio modalità confermato ======================
{
  const { page, errors } = await open({ width: 1024, height: 768 });
  await page.click('#tab-improvvisazione');
  assert.equal(await page.textContent('#intro-title'), 'Improvvisazione', 'cambio libero prima di iniziare');
  await page.click('#btn-start');
  await typeExpected(page);
  await page.click('#tab-duetto');
  await page.click('#switch-yes');
  assert.equal(await page.textContent('#intro-title'), 'Duetto');
  assert.equal(await page.evaluate(() => DDLabApp.audio.droneOn), false, 'il bordone si ferma al cambio');
  assert.equal(await page.evaluate(() => DDLabApp.active()), null);
  // cambio finestra: pausa automatica
  await page.click('#btn-start');
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
  assert.equal((await st(page)).state, 'paused');
  assert.match(await status(page), /Pausa automatica/);
  assert.deepEqual(errors, []);
  await page.close();
  console.log('cambio modalità: ok');
}

// ====================== Casi della review: focus, conferma modale, incolla, arresti ======================
{
  const { page, errors } = await open({ width: 1280, height: 900 });
  const center = async (sel) => { const b = await (await page.$(sel)).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  await page.click('#btn-start');
  await page.waitForFunction(() => /Tocca a te/.test(document.getElementById('status').textContent), null, { timeout: 4000 });
  // clic sulla scheda già attiva: il focus torna alla tastiera e si continua a suonare
  await page.click('#tab-duetto');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'catcher', 'focus restituito alla tastiera');
  await page.keyboard.type('f');
  assert.equal((await st(page)).pos, 1, 'la f viene suonata dopo il clic sulla scheda');

  // conferma modale: il resto della pagina non risponde
  await page.click('#tab-concerto');
  assert.ok(await page.isVisible('#switch-confirm'));
  assert.ok(await page.evaluate(() => document.querySelector('main').inert && document.querySelector('.bar').inert));
  await page.mouse.click(...(await center('#tab-improvvisazione')));
  assert.match(await page.textContent('#switch-text'), /Concerto/, 'un secondo clic sulle schede non cambia la richiesta');
  assert.equal(await page.evaluate(([x, y]) => document.elementFromPoint(x, y).id, await center('#btn-pause')), 'switch-confirm', 'lo sfondo copre i comandi');
  await page.mouse.click(...(await center('#btn-pause')));
  await page.mouse.click(...(await center('#btn-mute')));
  assert.ok(await page.isVisible('#switch-confirm'), 'i comandi dietro la conferma non rispondono');
  assert.equal(await page.evaluate(() => DDLabApp.audio.muted), false);
  assert.ok(await page.evaluate(() => document.getElementById('btn-stop').inert || document.querySelector('main').inert), 'Ferma inerte');
  assert.ok(await page.evaluate(() => !!DDLabApp.active()), 'lo studio esiste ancora');
  await page.click('#switch-no');
  assert.notEqual((await st(page)).state, 'paused', 'si riprende come prima');
  assert.ok(!(await page.isVisible('#veil')));
  assert.equal(await page.evaluate(() => document.querySelector('main').inert), false);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'catcher');

  // pausa dell'utente, richiesta di cambio, "Continua": resta in pausa con il velo
  await page.keyboard.press('Escape');
  await page.click('#tab-improvvisazione');
  await page.click('#switch-no');
  assert.equal((await st(page)).state, 'paused', 'resta in pausa');
  assert.ok(await page.isVisible('#veil'), 'con il velo visibile');
  // stessa cosa con Esc dentro la conferma
  await page.click('#tab-concerto');
  await page.keyboard.press('Escape');
  assert.ok(!(await page.isVisible('#switch-confirm')));
  assert.equal((await st(page)).state, 'paused');
  assert.ok(await page.isVisible('#veil'));
  await page.click('#btn-resume-veil');
  await page.waitForFunction(() => DDLabApp.audio.ctx.state === 'running', null, { timeout: 2000 });

  // incolla, trascina, più caratteri insieme: non valgono e non generano note
  const before = await page.evaluate(() => ({ pos: DDLabApp.active().pos, n: DDLabApp.audio.log.length }));
  const prevented = await page.evaluate(() => {
    const c = document.getElementById('catcher');
    const p = new Event('paste', { cancelable: true, bubbles: true }); c.dispatchEvent(p);
    const d = new Event('drop', { cancelable: true, bubbles: true }); c.dispatchEvent(d);
    return [p.defaultPrevented, d.defaultPrevented];
  });
  assert.deepEqual(prevented, [true, true], 'incolla e trascina bloccati');
  await page.keyboard.insertText('j ff jj fj jf');
  assert.equal((await st(page)).pos, before.pos, 'un inserimento multiplo non fa avanzare');
  assert.match(await status(page), /un tasto alla volta/);
  assert.equal(await page.evaluate(() => DDLabApp.audio.log.length), before.n, 'nessuna nota per l\'inserimento multiplo');
  await typeExpected(page);
  assert.equal((await st(page)).pos, before.pos + 1, 'l\'input normale funziona ancora');

  // Ferma da pausa: le voci residue vengono staccate prima di riattivare il contesto
  await page.click('#tab-concerto'); await page.click('#switch-yes');
  await page.click('#btn-start');
  for (let i = 0; i < 4; i++) await typeExpected(page);
  await page.click('#btn-pause');
  await page.waitForFunction(() => DDLabApp.audio.ctx.state === 'suspended', null, { timeout: 2000 });
  const busBefore = await page.evaluate(() => { window.__oldBus = DDLabApp.audio.bus; return true; });
  await page.click('#btn-stop');
  const stopped = await page.evaluate(() => ({
    newBus: DDLabApp.audio.bus !== window.__oldBus, hard: DDLabApp.audio.log.at(-1).type, backing: DDLabApp.audio.backingOn,
  }));
  assert.ok(busBefore && stopped.newBus, 'bus delle voci sostituito: le code non suonano alla ripresa');
  assert.equal(stopped.hard, 'hardstop');
  assert.equal(stopped.backing, false);
  assert.ok(await page.isVisible('#intro'));
  assert.ok(!(await page.isVisible('#switch-confirm')));

  // Cadenza finale annullata se si riparte subito
  await page.click('#tab-improvvisazione');
  await page.click('#btn-start');
  await typeUntil(page, (s) => s.done);
  await page.waitForSelector('#results:not(.hidden)');
  await page.click('#btn-again');
  const mark = await page.evaluate(() => DDLabApp.audio.log.length);
  await page.waitForTimeout(700);
  const lateCadence = await page.evaluate((m) => DDLabApp.audio.log.slice(m).filter((e) => e.type === 'note' && e.vel === 0.5).length, mark);
  assert.equal(lateCadence, 0, 'nessuna nota della cadenza dopo la ripartenza');
  assert.deepEqual(errors, []);
  await page.close();
  console.log('casi della review: ok');
}

// ====================== Mani: dito in sincrono con le note, suggerimento, riscontro ======================
{
  const { page, errors } = await open({ width: 1280, height: 900 });
  // Ogni pressione mostrata finisce nel registro DDLabApp.state.fx; a ogni nota del Duetto fotografiamo la scena.
  await page.evaluate(() => {
    window.__scene = [];
    const fx = DDLabApp.state.fx;
    const push = fx.push.bind(fx);
    fx.push = (e) => {
      const n = push(e);
      queueMicrotask(() => window.__scene.push({
        ...e,
        demo: [...document.querySelectorAll('#hands .digit.demo')].map((d) => d.dataset.finger),
        up: [...document.querySelectorAll('#hands .digit.up')].map((d) => d.dataset.finger),
        key: [...document.querySelectorAll('.key.is-demo')].map((k) => k.dataset.ch),
        next: [...document.querySelectorAll('.key.is-next')].map((k) => k.dataset.ch),
        label: document.getElementById('finger').textContent,
      }));
      return n;
    };
  });
  await page.click('#btn-start');
  assert.equal((await st(page)).state, 'listening');
  assert.equal(await page.locator('.key.is-next').count(), 0, 'in ascolto nessun tasto fermo acceso');
  assert.equal(await page.locator('#hands .digit.up').count(), 0, 'in ascolto nessun dito fermo alzato');
  await page.waitForFunction(() => DDLabApp.active().state === 'playing', null, { timeout: 4000 });
  let scene = await page.evaluate(() => window.__scene.filter((e) => e.kind === 'demo'));
  assert.deepEqual(scene.map((e) => e.ch), ['f', 'j'], 'un gesto per ogni nota della frase');
  for (const e of scene) {
    const f = await page.evaluate((c) => DDLab.fingerOf(c), e.ch);
    assert.deepEqual(e.demo, [f], `preme il dito giusto per «${e.ch}»`);
    assert.deepEqual(e.key, [e.ch], 'tasto coerente con la nota');
    assert.deepEqual(e.next, [], 'nessun suggerimento durante l\'esempio');
    assert.equal(e.label, `«${e.ch}»: ${await page.evaluate((x) => DDLab.FINGER_NAMES[x], f)}`, 'nome del dito coerente');
  }
  // sincronia assoluta: ogni gesto (anche il primo) contro l'istante programmato della sua nota, sullo stesso orologio audio
  const sync = await page.evaluate(() => {
    const calls = DDLabApp.audio.log.filter((e) => e.type === 'call');
    const demos = DDLabApp.state.fx.filter((e) => e.kind === 'demo');
    return { n: [calls.length, demos.length], d: calls.map((c, i) => Math.round((demos[i].at - c.when) * 1000)) };
  });
  assert.equal(sync.n[0], sync.n[1], 'un gesto per nota');
  assert.ok(sync.d.every((d) => Math.abs(d) <= 60), 'gesti in sincrono con le note (ms) ' + sync.d);
  // al proprio turno torna il suggerimento vero, senza residui dell'esempio
  await page.waitForTimeout(400);
  assert.equal(await page.$eval('.key.is-next', (e) => e.dataset.ch), 'f');
  assert.deepEqual(await page.$$eval('#hands .digit.up', (d) => d.map((x) => x.dataset.finger)), ['li']);
  assert.equal(await page.locator('#hands .demo, .key.is-demo').count(), 0, 'esempio finito, niente residui');
  assert.equal(await page.textContent('#finger'), '«f»: indice sinistro');

  // riscontro della nota suonata: distinto dal suggerimento della prossima
  await page.keyboard.type('f');
  const tap = await page.evaluate(() => ({
    tap: [...document.querySelectorAll('#hands .digit.tap')].map((d) => d.dataset.finger),
    ring: [...document.querySelectorAll('#hands .ring.on')].map((d) => d.dataset.finger),
    up: [...document.querySelectorAll('#hands .digit.up')].map((d) => d.dataset.finger),
  }));
  assert.deepEqual(tap, { tap: ['li'], ring: ['li'], up: ['ri'] }, 'tocco sull\'indice sinistro, suggerito il destro');
  await page.keyboard.type('j');
  assert.match(await status(page), /Premi Spazio/);
  assert.equal(await page.textContent('#finger'), 'Spazio: pollice');
  assert.deepEqual(await page.$$eval('#hands .digit.up', (d) => d.map((x) => x.dataset.finger)), ['th'], 'un solo pollice per lo Spazio');
  await page.keyboard.press('Space');
  assert.ok(await page.evaluate(() => DDLabApp.state.fx.some((e) => e.kind === 'tap' && e.ch === ' ' && e.finger === 'th')), 'il pollice suona lo Spazio');
  // lo Spazio fa partire subito l'esempio successivo: il tocco del pollice deve restare visibile nei fotogrammi seguenti
  const thumbFrame = await page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok({
    state: DDLabApp.active().state,
    tap: !!document.querySelector('#hands .digit.tap[data-finger="th"]'),
    ring: !!document.querySelector('#hands .ring.on[data-finger="th"]'),
  })))));
  assert.deepEqual(thumbFrame, { state: 'listening', tap: true, ring: true }, 'tocco del pollice visibile mentre parte l\'esempio');

  // note ripetute: «ff» si vede premere due volte; interruzione a metà: nessun residuo
  await typeUntil(page, (s) => s.pos === 5);
  await page.evaluate(() => { window.__scene.length = 0; });
  await page.keyboard.press('Space');
  await page.waitForFunction(() => window.__scene.filter((e) => e.kind === 'demo').length >= 2, null, { timeout: 3000 });
  scene = await page.evaluate(() => window.__scene.filter((e) => e.kind === 'demo'));
  assert.deepEqual(scene.map((e) => e.ch), ['f', 'f'], 'due pressioni per la nota ripetuta');
  // il click su Riascolta ricomincia l'esempio dall'inizio
  await page.evaluate(() => { window.__scene.length = 0; });
  await page.click('#btn-replay');
  await page.waitForFunction(() => window.__scene.some((e) => e.kind === 'demo'), null, { timeout: 2000 });
  await page.keyboard.press('Escape');
  assert.deepEqual(await page.$$eval('#hands .demo, #hands .tap, #hands .ring.on, .key.is-demo', (l) => l.map((e) => e.getAttribute('class') + ':' + e.dataset.finger)), [], 'pausa: niente residui');
  const n = await page.evaluate(() => DDLabApp.state.fx.length);
  await page.waitForTimeout(900);
  assert.equal(await page.evaluate(() => DDLabApp.state.fx.length), n, 'in pausa la mano non si muove');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__scene.filter((e) => e.kind === 'demo').length >= 1 && DDLabApp.active().state === 'listening', null, { timeout: 2000 });
  await page.keyboard.type('f');   // risponde prima della fine dell'esempio
  assert.equal(await page.locator('#hands .demo, .key.is-demo').count(), 0, 'interruzione: l\'esempio si spegne subito');
  await page.click('#tab-concerto'); await page.click('#switch-yes');
  assert.equal(await page.locator('#hands .demo, #hands .tap, #hands .ring.on, .key.is-demo, .key.is-next, #hands .digit.up').count(), 0, 'cambio modalità: niente residui');

  // uscita dall'ascolto senza avanzare: torna subito la guida (stonatura, maiuscola); Riascolta + pausa a metà parola
  const guideNow = () => page.evaluate(() => ({
    next: [...document.querySelectorAll('.key.is-next')].map((k) => k.dataset.ch),
    up: [...document.querySelectorAll('#hands .digit.up')].map((d) => d.dataset.finger),
    label: document.getElementById('finger').textContent,
    demo: document.querySelectorAll('#hands .demo, .key.is-demo').length,
  }));
  await page.click('#tab-duetto');
  for (const wrongKey of ['d', 'F']) {
    if (await page.isVisible('#btn-stop')) await page.click('#btn-stop');
    await page.click('#btn-start');
    await page.waitForSelector('#hands .digit.demo', { timeout: 2000 });
    await page.keyboard.type(wrongKey);
    assert.deepEqual(await guideNow(), { next: ['f'], up: ['li'], label: '«f»: indice sinistro', demo: 0 }, `guida dopo «${wrongKey}» durante l'ascolto`);
  }
  await page.waitForTimeout(300);
  await page.keyboard.type('f');
  await page.click('#btn-replay');
  await page.waitForSelector('#hands .digit.demo', { timeout: 2000 });
  await page.keyboard.press('Escape');
  assert.deepEqual(await guideNow(), { next: ['j'], up: ['ri'], label: '«j»: indice destro', demo: 0 }, 'guida in pausa dopo Riascolta a metà parola');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  assert.equal((await st(page)).state, 'playing');
  assert.deepEqual(await guideNow(), { next: ['j'], up: ['ri'], label: '«j»: indice destro', demo: 0 }, 'guida alla ripresa');
  await page.click('#tab-concerto'); await page.click('#switch-yes');

  // Concerto: la base non muove le dita
  await page.click('#btn-start');
  const m0 = await page.evaluate(() => DDLabApp.state.fx.length);
  await page.waitForTimeout(1500);
  assert.equal(await page.evaluate(() => DDLabApp.state.fx.length), m0, 'nessun dito per le note automatiche');
  assert.equal(await page.locator('#hands .demo, #hands .tap').count(), 0);
  await page.keyboard.type('f');
  assert.deepEqual(await page.evaluate(() => DDLabApp.state.fx.slice(-1).map((e) => [e.kind, e.finger])), [['tap', 'li']]);
  await page.click('#btn-stop');
  assert.equal(await page.locator('#hands .demo, #hands .tap, #hands .ring.on, .key.is-demo').count(), 0, 'ferma: niente residui');
  // Improvvisazione: stesso riscontro
  await page.click('#tab-improvvisazione');
  await page.click('#btn-start');
  await page.keyboard.type('f');
  assert.deepEqual(await page.$$eval('#hands .digit.tap', (d) => d.map((x) => x.dataset.finger)), ['li']);
  assert.deepEqual(errors, []);
  await page.close();

  // Movimento ridotto: segnale statico ma presente
  const rm = await open({ width: 1280, height: 900 }, { reducedMotion: 'reduce' });
  await rm.page.click('#btn-start');
  await rm.page.waitForSelector('#hands .digit.demo', { timeout: 2000 });
  const still = await rm.page.$eval('#hands .digit.demo', (d) => ({ anim: d.getAnimations().length, stroke: getComputedStyle(d.querySelector('.shape')).stroke }));
  assert.equal(still.anim, 0, 'nessuna animazione');
  assert.notEqual(still.stroke, 'none', 'contorno statico sul dito che suona');
  await rm.page.waitForFunction(() => DDLabApp.active().state === 'playing', null, { timeout: 4000 });
  await rm.page.keyboard.type('fj');
  await rm.page.keyboard.press('Space');
  const rmThumb = await rm.page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => {
    const ring = document.querySelector('#hands .ring.on[data-finger="th"]');
    ok({ ring: !!ring, opacity: ring ? getComputedStyle(ring).opacity : null });
  }))));
  assert.deepEqual(rmThumb, { ring: true, opacity: '0.9' }, 'movimento ridotto: anello fermo sul pollice');
  await shot(rm.page, 'lab-08-mani-ridotto');
  assert.deepEqual(rm.errors, []);
  await rm.page.close();
  console.log('mani: ok');
}

// ====================== Mobile (tocco) ======================
{
  const { page, errors, remote } = await open({ width: 390, height: 844 }, { hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'niente scorrimento orizzontale');
  await page.tap('#btn-start');
  await page.waitForFunction(() => DDLabApp.active().state === 'playing', null, { timeout: 4000 });
  await page.tap('.key[data-ch="j"]');
  assert.equal((await st(page)).pos, 0, 'tasto sbagliato a schermo non avanza');
  await page.tap('.key[data-ch="f"]');
  assert.equal((await st(page)).pos, 1, 'si suona toccando i tasti a schermo');
  const box = await page.$eval('.key[data-ch="f"]', (e) => { const r = e.getBoundingClientRect(); return { w: r.width, h: r.height }; });
  assert.ok(box.h >= 36, `tasto alto abbastanza (${box.h})`);
  const txt = await page.$eval('#text', (e) => e.getBoundingClientRect().right);
  assert.ok(txt <= 390, 'il testo resta nello schermo');
  await shot(page, 'lab-06-mobile');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  assert.deepEqual(remote, []);
  assert.deepEqual(errors, []);
  await page.close();
  console.log('mobile: ok');
}

await browser.close();
console.log('e2e laboratorio: tutto ok');
