// Copertura della pubblicazione: ogni file locale che Suona e Scorciatoie caricano (HTML, CSS, script classici,
// moduli ES importati staticamente o dinamicamente, font nei CSS, cartelle di risorse) deve stare nell'elenco che
// deploy/cloudflare/pubblica.sh passa a `git archive`. Senza questo controllo un file nuovo (es. js/dita.js) resta
// fuori dalla copia pubblica e il sito si rompe solo online.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { dirname, join, normalize, posix } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PAGES = ['suona.html', 'scorciatoie.html'];

export function archiveList(sh) {
  const m = sh.match(/git -C "\$SRC" archive HEAD ([\s\S]*?)\|\s*tar/);
  assert.ok(m, 'riga git archive non trovata in pubblica.sh');
  return m[1].replace(/\\\n/g, ' ').split(/\s+/).filter(Boolean);
}

export function covered(list, file) {
  return list.some(p => file === p || file.startsWith(p.replace(/\/$/, '') + '/'));
}

const isLocal = u => u && !/^(?:[a-z]+:|\/\/|#|data:)/i.test(u);
const rel = (from, u) => posix.normalize(posix.join(posix.dirname(from), u.split(/[?#]/)[0]));

// Tutti i riferimenti locali raggiungibili dalle pagine, con chi li cita.
export function collect(pages, read = f => readFileSync(join(ROOT, f), 'utf8')) {
  const seen = new Map();
  const todo = [];
  const add = (file, by) => { if (!seen.has(file)) { seen.set(file, by); todo.push(file); } };
  let importMap = {};
  for (const page of pages) {
    add(page, '(pagina)');
    const html = read(page);
    const im = html.match(/<script type="importmap">([\s\S]*?)<\/script>/);
    if (im) importMap = { ...importMap, ...JSON.parse(im[1]).imports };
  }
  const resolveSpec = (from, spec) => {
    if (spec.startsWith('.') || spec.startsWith('/')) return rel(from, spec);
    for (const [k, v] of Object.entries(importMap)) {
      if (spec === k) return posix.normalize(v);
      if (k.endsWith('/') && spec.startsWith(k)) return posix.normalize(v + spec.slice(k.length));
    }
    return null;
  };
  while (todo.length) {
    const f = todo.shift();
    if (f.startsWith('vendor/')) continue; // librerie: si pubblicano per cartella intera
    if (!existsSync(join(ROOT, f)) || statSync(join(ROOT, f)).isDirectory()) continue;
    const src = read(f);
    if (f.endsWith('.html')) {
      for (const m of src.matchAll(/<(?:script|link)\b[^>]*?\b(?:src|href)="([^"]+)"/g)) if (isLocal(m[1])) add(rel(f, m[1]), f);
      for (const m of src.matchAll(/<a\b[^>]*?\bhref="([^"]+)"/g)) if (isLocal(m[1])) add(rel(f, m[1]), f);
      for (const v of Object.values(importMap)) add(posix.normalize(v.replace(/\/$/, '')), f);
    } else if (f.endsWith('.css')) {
      for (const m of src.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)) if (isLocal(m[1])) add(rel(f, m[1]), f);
    } else if (f.endsWith('.js') || f.endsWith('.mjs')) {
      const specs = [
        ...src.matchAll(/\bfrom\s*['"]([^'"]+)['"]/g),
        ...src.matchAll(/\bimport\s*['"]([^'"]+)['"]/g),
        ...src.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g),
      ].map(m => m[1]);
      for (const s of specs) { const r = resolveSpec(f, s); if (r) add(r, f); }
      // import(new URL('js/…', document.baseURI)) e basi di risorse relative alla pagina
      for (const m of src.matchAll(/new URL\(\s*['"]([^'"]+)['"]\s*,\s*document\.baseURI/g)) add(posix.normalize(m[1]), f);
      for (const m of src.matchAll(/['"]((?:assets|samples|fonts)\/[^'"]*)['"]/g)) add(posix.normalize(m[1]).replace(/\/$/, ''), f);
    }
  }
  return seen;
}

test('pubblica.sh copre ogni file locale di Suona e Scorciatoie', () => {
  const list = archiveList(readFileSync(join(ROOT, 'deploy/cloudflare/pubblica.sh'), 'utf8'));
  const refs = collect(PAGES);
  // samples/*.mp3 sono copiati a parte (ignorati da git): la cartella samples/ basta che esista nella copia
  const extra = ['samples'];
  const missing = [...refs].filter(([f]) => !extra.includes(f) && !covered(list, f)).map(([f, by]) => `${f} (da ${by})`);
  assert.deepEqual(missing, [], 'file usati ma non pubblicati');
  // nessuna voce dell'elenco deve essere inesistente (git archive fallirebbe)
  for (const p of list) assert.ok(existsSync(join(ROOT, p)), `voce inesistente in pubblica.sh: ${p}`);
});

test('il controllo vede i moduli importati e i file dei colori', () => {
  const refs = collect(PAGES);
  for (const f of ['css/dita.css', 'js/dita.js', 'js/mani3d/keyboard.js', 'js/mani3d/intro-scene.js',
    'js/scorciatoie/mani.js', 'vendor/three/three.module.js', 'fonts/fredoka-latin.woff2', 'assets/mani'])
    assert.ok(refs.has(f), `riferimento non trovato: ${f}`);
  assert.equal(covered(['js/suona'], 'js/suonax.js'), false);
  assert.equal(covered(['js/suona'], 'js/suona/ui.js'), true);
});
