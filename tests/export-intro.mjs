// Esporta l'animazione «Guarda come si fa» in video (uso promozionale). Il video NON va nel repository.
// Fotogrammi a tempo fermo (DDIntro.renderAt, quindi fluidi anche con la grafica software), audio dal pianoforte di
// Suona renderizzato offline con lo stesso calendario di note, poi ffmpeg compone WebM (VP9 + Opus) e MP4 (H.264 + AAC).
//   node tests/export-intro.mjs [cartella] [--fps 30] [--size 1920x1080] [--from 0] [--to 14.8] [--stage classica] [--no-mp4]
// La scena è quella del gioco: tastiera 3D e mani «Sagoma» viste dall'alto, riga di testo e sottotitoli compresi.
// ffmpeg: variabile FFMPEG, poi `ffmpeg` nel PATH, poi quello del pacchetto Python imageio-ffmpeg via `uv` (scaricato
// una volta nella cache di uv). Senza ffmpeg restano fotogrammi e audio, con il comando da lanciare.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium, launchOptions } from './pw.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const opt = (name, def) => { const i = argv.indexOf('--' + name); return i >= 0 ? argv[i + 1] : def; };
const OUT = argv[0] && !argv[0].startsWith('--') ? path.resolve(argv[0]) : '/tmp/intro-video';
const FPS = Number(opt('fps', 30));
const [W, H] = opt('size', '1920x1080').split('x').map(Number);
const STAGE = opt('stage', 'classica');
const MP4 = !argv.includes('--no-mp4');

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

const frames = path.join(OUT, 'fotogrammi');
fs.rmSync(frames, { recursive: true, force: true });
fs.mkdirSync(frames, { recursive: true });

const browser = await chromium.launch(launchOptions(['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required']));
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
await ctx.addInitScript((stage) => {
  window.DD_HANDS_FORCE = '2d';
  window.DD_INTRO_FORCE = 'film';
  localStorage.setItem('dieciDita.suona.v2', JSON.stringify({ v: 2, guide: true }));
  localStorage.setItem('dieciDita.intro.v1', JSON.stringify({ v: 1, seen: true }));
  document.addEventListener('DOMContentLoaded', () => { document.body.dataset.stage = stage; });
}, STAGE);
const page = await ctx.newPage();
page.on('pageerror', (e) => console.error('pagina:', e.message));
await page.goto(`http://127.0.0.1:${server.address().port}/suona.html`);
await page.waitForFunction(() => window.DDIntro && window.DDSuonaApp);
await page.evaluate(() => { document.body.dataset.stage = document.body.dataset.stage; window.DDIntro.open({ auto: true }); });
await page.waitForFunction(() => window.DDIntro.state.phase === 'poster' || window.DDIntro.state.errors.length, null, { timeout: 120000 });
const err = await page.evaluate(() => window.DDIntro.state.errors);
if (err.length) { console.error('La scena non parte:', err); process.exit(1); }
await page.evaluate(() => window.DDIntro.exportMode());
const DUR = await page.evaluate(() => window.DDIntro.DURATION);
const FROM = Number(opt('from', 0)), TO = Math.min(DUR, Number(opt('to', DUR)));

// ---------- audio: stesse note della pagina, render offline del pianoforte ----------
const wav = path.join(OUT, 'audio.wav');
const pcm = await page.evaluate(async ([from, to]) => {
  const notes = window.DDIntro.script().notes.filter((n) => n.t >= from - 1e-6 && n.t < to).map((n) => ({ midi: n.midi, t: n.t - from, vel: n.vel, dur: n.dur }));
  const r = await window.DDSuona.renderEvents(notes, { start: 0, tail: 0, base: 'samples/' });
  const len = Math.round((to - from) * r.sampleRate);
  const out = new Int16Array(len);
  // volume: picco a 0,8 (il pianoforte di Suona è tarato per suonare sotto la base, qui è da solo)
  const gain = r.peak > 0 ? Math.min(4, 0.8 / r.peak) : 1;
  for (let i = 0; i < len && i < r.data.length; i++) out[i] = Math.max(-1, Math.min(1, r.data[i] * gain)) * 32767;
  let s = '';
  const u8 = new Uint8Array(out.buffer);
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return { b64: btoa(s), rate: r.sampleRate, status: r.status };
}, [FROM, TO]);
if (pcm.status !== 'ready') console.warn('Pianoforte senza campioni (./samples/fetch.sh): audio muto');
const data = Buffer.from(pcm.b64, 'base64');
const head = Buffer.alloc(44);
head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVE', 8); head.write('fmt ', 12);
head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22); head.writeUInt32LE(pcm.rate, 24);
head.writeUInt32LE(pcm.rate * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(data.length, 40);
fs.writeFileSync(wav, Buffer.concat([head, data]));

// ---------- fotogrammi ----------
const stage = page.locator('#iv-stage');
const n = Math.round((TO - FROM) * FPS);
const t0 = Date.now();
for (let i = 0; i < n; i++) {
  await page.evaluate((t) => window.DDIntro.renderAt(t), FROM + i / FPS);
  await stage.screenshot({ path: path.join(frames, `${String(i).padStart(5, '0')}.png`) });
  if (i % FPS === 0) process.stdout.write(`\r  fotogramma ${i + 1}/${n} (${Math.round((Date.now() - t0) / 1000)} s)`);
}
process.stdout.write('\n');
await browser.close();
server.close();

// ---------- composizione ----------
function findFfmpeg() {
  if (process.env.FFMPEG) return process.env.FFMPEG;
  try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); return 'ffmpeg'; } catch { /* non nel PATH */ }
  try {
    return execFileSync('uv', ['run', '-q', '--with', 'imageio-ffmpeg', 'python', '-c', 'import imageio_ffmpeg as f; print(f.get_ffmpeg_exe())'], { encoding: 'utf8' }).trim();
  } catch { return null; }
}
// crediti: il video autonomo deve portare con sé attribuzione, licenza e fonte del pianoforte (CC BY 3.0) e dei modelli
// delle mani (MIT). Vanno nel file accanto al video, nei metadati del video e nella descrizione quando lo si pubblica.
const CREDITS = [
  'Pianoforte: Salamander Grand Piano (Yamaha C5), registrato da Alexander Holm, licenza CC BY 3.0',
  '(https://creativecommons.org/licenses/by/3.0/); campioni mp3 da Tone.js (github.com/Tonejs/audio, cartella salamander), non modificati.',
  'Mani 3D: modelli generic-hand di WebXR Input Profiles (github.com/immersive-web/webxr-input-profiles), licenza MIT, Copyright (c) 2019 Amazon.',
];
fs.writeFileSync(path.join(OUT, 'CREDITI.txt'), CREDITS.join('\n') + '\n');
console.log('Crediti (da allegare al video e alla sua descrizione):', path.join(OUT, 'CREDITI.txt'));
const META = ['-metadata', `comment=${CREDITS.join(' ')}`, '-metadata', 'copyright=Pianoforte Salamander di Alexander Holm, CC BY 3.0; mani WebXR Input Profiles, MIT'];
const ff = findFfmpeg();
const webm = path.join(OUT, 'guarda-come-si-fa.webm');
const mp4 = path.join(OUT, 'guarda-come-si-fa.mp4');
const input = ['-y', '-framerate', String(FPS), '-i', path.join(frames, '%05d.png'), '-i', wav];
const cmdWebm = [...input, '-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', '30', '-row-mt', '1', '-pix_fmt', 'yuv420p', '-c:a', 'libopus', '-b:a', '128k', ...META, '-shortest', webm];
const cmdMp4 = [...input, '-c:v', 'libx264', '-crf', '18', '-preset', 'slow', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-c:a', 'aac', '-b:a', '160k', ...META, '-shortest', mp4];
if (!ff) {
  console.log(`ffmpeg non trovato. Fotogrammi in ${frames}, audio in ${wav}. Componi con:\n  ffmpeg ${cmdWebm.join(' ')}`);
  process.exit(0);
}
execFileSync(ff, ['-hide_banner', '-loglevel', 'error', ...cmdWebm], { stdio: 'inherit' });
console.log('WebM:', webm);
if (MP4) { execFileSync(ff, ['-hide_banner', '-loglevel', 'error', ...cmdMp4], { stdio: 'inherit' }); console.log('MP4:', mp4); }
