// Trova Playwright e Chromium per i test nel browser, senza percorsi legati a una macchina.
// Ordine: variabili PW_MODULE / PW_CHROME, poi un'installazione normale (`npm i -D playwright`),
// poi la cache di `npx playwright` nella home. Se Chromium non si trova, Playwright usa il suo.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function findModule() {
  if (process.env.PW_MODULE) return path.join(process.env.PW_MODULE, 'playwright/package.json');
  try { return createRequire(import.meta.url).resolve('playwright/package.json'); } catch { /* non installato qui */ }
  const npx = path.join(os.homedir(), '.npm/_npx');
  for (const d of fs.existsSync(npx) ? fs.readdirSync(npx) : []) {
    const p = path.join(npx, d, 'node_modules/playwright/package.json');
    if (fs.existsSync(p)) return p;
  }
  throw new Error('Playwright non trovato: installalo con «npm i -D playwright» oppure indica PW_MODULE.');
}

function findChrome() {
  if (process.env.PW_CHROME) return process.env.PW_CHROME;
  const cache = path.join(os.homedir(), '.cache/ms-playwright');
  for (const d of fs.existsSync(cache) ? fs.readdirSync(cache).sort().reverse() : []) {
    const p = path.join(cache, d, 'chrome-headless-shell-linux64/chrome-headless-shell');
    if (d.startsWith('chromium_headless_shell') && fs.existsSync(p)) return p;
  }
  return undefined;
}

export const { chromium } = createRequire(findModule())('playwright');
export const CHROME = findChrome();
/** Opzioni di avvio: eseguibile trovato (se c'è) più argomenti extra. */
export const launchOptions = (args = []) => ({ ...(CHROME ? { executablePath: CHROME } : {}), args });
