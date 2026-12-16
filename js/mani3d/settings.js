/* Impostazioni della pagina Mani in 3D: inquadrature, toni della pelle, smalto, opacità, confronto A/B.
 * Ricordate in localStorage con la chiave STORE_KEY (solo preferenze di vista, nessun progresso).
 */

export const STORE_KEY = 'dieciDita.mani3d.v2';   // v2: inquadratura e stile separati, predefinito Sagoma

/**
 * Inquadrature: posizione della camera e punto guardato (metri; tastiera centrata in x = 0, fila di casa a z = 0,
 * chi scrive sta verso +z). fov in gradi.
 */
export const CAMERAS = {
  attuale: { label: 'Davanti', desc: 'Come vedi le tue mani mentre scrivi: tastiera intera, mani in primo piano.',
    pos: [-0.007, 0.40, 0.245], look: [-0.007, 0, 0.012], fov: 26 },
  piombo: { label: 'Dall’alto', desc: 'Vista da sopra: si vedono meglio i tasti tra le dita e le unghie.',
    pos: [-0.007, 0.50, 0.035], look: [-0.007, 0, 0.0], fov: 30 },
  alta: { label: 'Più alta', desc: 'Davanti, ma da più in alto: si vede più tastiera sopra le dita.',
    pos: [-0.007, 0.47, 0.19], look: [-0.007, 0, -0.008], fov: 26 },
  vicina: { label: 'Più bassa e vicina', desc: 'Più vicino ai tasti: lettere e dita più grandi, meno tastiera ai lati.',
    pos: [-0.007, 0.27, 0.235], look: [-0.007, 0, 0.004], fov: 23 },
  pianista: { label: 'Da chi suona', desc: 'Da dietro le mani e un po’ più in alto: le mani stanno in basso sullo schermo.',
    pos: [-0.007, 0.25, 0.27], look: [-0.007, 0.0, -0.04], fov: 30 },
  'tre-quarti': { label: 'Di tre quarti', desc: 'Di lato: si vede bene il dito che scende sul tasto e risale.',
    pos: [0.29, 0.27, 0.27], look: [-0.035, 0.0, 0.025], fov: 31 },
};
export const CAMERA_IDS = Object.keys(CAMERAS);

/**
 * Toni della pelle dal più chiaro al più scuro, ispirati ai campioni della Monk Skin Tone Scale (Google, CC BY 4.0;
 * gradini 2, 4, 5, 6, 8, 10), più due colori non umani. sheen = luce radente morbida (più presente sui toni
 * scuri, così la forma non si appiattisce sulla tastiera scura); il colore del bordo resta caldo, mai grigio.
 */
export const SKINS = {
  t1: { label: 'Tono 1', color: '#f3e7db', sheen: '#fff1e6', sheenAmount: 0.3, roughness: 0.62, rim: 0.04 },
  t2: { label: 'Tono 2', color: '#eadaba', sheen: '#ffe9cf', sheenAmount: 0.32, roughness: 0.62, rim: 0.05 },
  t3: { label: 'Tono 3', color: '#d7bd96', sheen: '#ffdcb8', sheenAmount: 0.35, roughness: 0.6, rim: 0.06 },
  t4: { label: 'Tono 4', color: '#a07e56', sheen: '#e2a87c', sheenAmount: 0.35, roughness: 0.55, rim: 0.1 },
  t5: { label: 'Tono 5', color: '#604134', sheen: '#b07052', sheenAmount: 0.3, roughness: 0.48, rim: 0.16 },
  t6: { label: 'Tono 6', color: '#292420', sheen: '#7a5040', sheenAmount: 0.3, roughness: 0.42, rim: 0.22 },
  pietra: { label: 'Grigio pietra', color: '#9a958f', sheen: '#e6e1da', sheenAmount: 0.35, roughness: 0.7, rim: 0.06 },
  lilla: { label: 'Lilla', color: '#b7a2d8', sheen: '#efe4ff', sheenAmount: 0.4, roughness: 0.62, rim: 0.06 },
};
export const SKIN_IDS = Object.keys(SKINS);

/** Smalto: nessuno, un colore per tutte (preset o libero), oppure ogni unghia nel colore del suo dito. */
export const NAIL_MODES = { nessuno: 'Nessuno', uno: 'Un colore', dita: 'Colori delle dita' };
export const NAIL_PRESETS = ['#b3243b', '#e2b45c', '#2f6f8f', '#1f1a22', '#f2d6dc'];

export const OPACITY_MIN = 0.35;
/** Opacità del dito che si muove: sale fin qui mentre parte, resta sul tasto, torna giù mentre rientra. */
export const ACTIVE_OPACITY = 0.78;

/**
 * Stile delle mani, indipendente dall'inquadratura. opacity = mani a riposo; rimBoost = contorno più chiaro;
 * labels = tutte le lettere dei tasti scritte sopra le mani (la lettera del tasto da premere lo è sempre).
 */
export const STYLES = {
  sagoma: { label: 'Sagoma', desc: 'Mani leggere con il contorno chiaro: i tasti sotto si leggono, il dito che suona si fa più pieno.',
    opacity: 0.35, rimBoost: 0.75 },
  piene: { label: 'Piene al 60%', desc: 'Mani più visibili, ancora un po’ trasparenti.', opacity: 0.6 },
  lettere: { label: 'Lettere sopra le mani', desc: 'Come «Piene al 60%», ma tutte le lettere dei tasti restano scritte sopra le mani.',
    opacity: 0.6, labels: true },
  colorate: { label: 'Dita colorate', desc: 'Ogni dito ha una tinta leggera del suo colore, più viva verso la punta: lo leghi ai tasti della sua colonna. Il dito che suona si colora di più.',
    opacity: 0.6, fingerTint: 0.5 },
};
export const STYLE_IDS = Object.keys(STYLES);

/** Applica uno stile: cambia opacità ed effetti, tiene inquadratura, pelle e smalto. */
export function applyStyle(view, id) {
  const st = STYLES[id] || STYLES.sagoma;
  return { ...view, style: STYLES[id] ? id : 'sagoma', opacity: st.opacity };
}

/** Effetti dello stile della vista (per il disegno). */
export function styleOf(view) {
  const st = STYLES[view.style] || STYLES.sagoma;
  return { labels: !!st.labels, rimBoost: st.rimBoost || 0, fingerTint: st.fingerTint || 0 };
}

export const HAIR_COLOR_IDS = ['auto', 'castani', 'neri', 'biondi', 'rossi', 'grigi'];

/** Predefinito della pagina di prova mani3d.html: inquadratura «Davanti», stile «Sagoma», nessun pelo, corporatura 0. */
export function defaultView() {
  return applyStyle({ cam: 'attuale', skin: 't3', nail: { mode: 'nessuno', color: NAIL_PRESETS[0] },
    hair: { amount: 0, color: 'auto' }, build: 0 }, 'sagoma');
}
/** Predefinito dentro Suona (scelta di Raul, dicembre 2026): inquadratura «Dall'alto», stile «Sagoma». */
export function suonaView() {
  return { ...defaultView(), cam: 'piombo' };
}

/** Luci e colori della tastiera 3D per ogni palco di Suona (body[data-stage]): gioco e animazione iniziale. */
export const STAGE_THEMES = {
  classica: { plate: '#241d29', cap: '#3a3141', key: '#fff1e0', rim: '#c9b8ff', sky: '#fff3e6' },
  pop: { plate: '#2b1520', cap: '#472a39', key: '#ffe7da', rim: '#ff9a7a', sky: '#fff0e8' },
  elettronica: { plate: '#0a1019', cap: '#18243a', key: '#e6f4ff', rim: '#43e0ff', sky: '#dff4ff' },
  popolare: { plate: '#2a1610', cap: '#3f2b25', key: '#fff4e0', rim: '#86a6e8', sky: '#fff6e8' },
};

export function defaultSettings() {
  return { split: false, views: [defaultView(), { ...defaultView(), cam: 'piombo' }] };
}

const isHex = (c) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);

/** Corregge una vista letta dal disco: valori ignoti tornano al predefinito d, l'opacità resta in 0,35..1. */
export function cleanView(v, d = defaultView()) {
  if (!v || typeof v !== 'object') return d;
  const op = Number(v.opacity);
  const style = STYLE_IDS.includes(v.style) ? v.style : d.style;
  return {
    cam: CAMERA_IDS.includes(v.cam) ? v.cam : d.cam,
    style,
    opacity: Number.isFinite(op) ? Math.min(1, Math.max(OPACITY_MIN, op)) : STYLES[style].opacity,
    skin: SKIN_IDS.includes(v.skin) ? v.skin : d.skin,
    hair: {
      amount: v.hair && Number.isFinite(Number(v.hair.amount)) ? Math.min(1, Math.max(0, Number(v.hair.amount))) : 0,
      color: v.hair && HAIR_COLOR_IDS.includes(v.hair.color) ? v.hair.color : 'auto',
    },
    build: Number.isFinite(Number(v.build)) ? Math.min(1, Math.max(-1, Number(v.build))) : 0,
    nail: {
      mode: v.nail && v.nail.mode in NAIL_MODES ? v.nail.mode : d.nail.mode,
      color: v.nail && isHex(v.nail.color) ? v.nail.color.toLowerCase() : d.nail.color,
    },
  };
}

export function loadSettings(storage = globalThis.localStorage) {
  const d = defaultSettings();
  try {
    const raw = storage && storage.getItem(STORE_KEY);
    if (!raw) return d;
    const s = JSON.parse(raw);
    const views = Array.isArray(s.views) ? s.views : [];
    return { split: !!s.split, views: [cleanView(views[0] || d.views[0]), cleanView(views[1] || d.views[1])] };
  } catch (e) {
    return d;
  }
}

export function saveSettings(s, storage = globalThis.localStorage) {
  try { storage && storage.setItem(STORE_KEY, JSON.stringify(s)); } catch (e) { /* storage pieno o vietato */ }
}
