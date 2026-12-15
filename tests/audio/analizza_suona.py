#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.11"
# dependencies = [
#   "numpy==2.5.5",
#   "scipy==1.18.1",
#   "pyloudnorm==0.2.0",
# ]
# ///
"""Analisi del render offline di "Suona" (Inno alla gioia) rispetto allo spartito.

Uso:  uv run --script tests/audio/analizza_suona.py <cartella> [--bpm 60,80,100] [--json report.json]

Nella cartella si aspettano <bpm>.wav (mono, PCM 16 bit o float) e <bpm>.json
({"bpm": 60, "notes": [{"midi": 64, "time": 0.1}, ...], "peak": 0.5}).
Esito: 0 nessuna violazione, 1 violazioni dei limiti oggettivi, 2 input mancante o illeggibile.

Due livelli, tenuti separati nel report:
- LIMITI: controlli oggettivi con soglia fissa (note sbagliate, attacchi mancanti o fuori tempo,
  silenzi interni, saturazione, scala dei tempi fra i BPM). Ogni violazione fa uscire con 1.
- INDICATIVI: numeri da leggere (LUFS, dispersione della dinamica, intonazione media...). Non sono voti.
"""
from __future__ import annotations

import argparse
import json
import math
import sys
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
from scipy.io import wavfile
from scipy.signal import resample_poly

# ---------------------------------------------------------------------------
# Spartito di riferimento, scritto qui in modo indipendente dal manifest e da js/music.js
# (un test controlla solo che coincida con TUNES 'ode' dell'app).
ODE_NOMI = (
    "E4 E4 F4 G4 G4 F4 E4 D4 C4 C4 D4 E4 E4 D4 D4 "
    "E4 E4 F4 G4 G4 F4 E4 D4 C4 C4 D4 E4 D4 C4 C4 "
    "D4 D4 E4 C4 D4 E4 F4 E4 C4 D4 E4 F4 E4 D4 C4 D4 G3 "
    "E4 E4 F4 G4 G4 F4 E4 D4 C4 C4 D4 E4 D4 C4 C4"
)
_PC = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}


def nome_a_midi(nome: str) -> int:
    pc = _PC[nome[0]] + (1 if nome[1] == "s" else 0)
    return 12 * (int(nome[-1]) + 1) + pc


ODE_MIDI = [nome_a_midi(n) for n in ODE_NOMI.split()]
# Durate in battiti (da un attacco al successivo; l'ultima è la minima finale).
# Frasi 1, 2 e 4: dodici semiminime, poi puntata, croma, minima. Frase 3 con le crome.
_FRASE_A = [1.0] * 12 + [1.5, 0.5, 2.0]
_FRASE_C = [1, 1, 1, 1, 1, 0.5, 0.5, 1, 1, 1, 0.5, 0.5, 1, 1, 1, 1, 2]
ODE_DURATE = _FRASE_A + _FRASE_A + [float(d) for d in _FRASE_C] + _FRASE_A
assert len(ODE_DURATE) == len(ODE_MIDI) == 62
_NOMI_IT = ["Do", "Do#", "Re", "Re#", "Mi", "Fa", "Fa#", "Sol", "Sol#", "La", "La#", "Si"]


def nome_it(midi: float) -> str:
    m = int(round(midi))
    return f"{_NOMI_IT[m % 12]}{m // 12 - 1}"


# ---------------------------------------------------------------------------
# Soglie. LIMITI = violazioni; il resto è solo informativo.
LIMITI = {
    "attacco_scarto_ms": 30.0,        # attacco spostato rispetto all'allineamento mediano
    "offset_globale_ms": 50.0,        # tutto l'audio sfasato rispetto ai tempi del manifest
    "altezza_cent": 50.0,             # oltre mezzo semitono = nota sbagliata
    "attacco_extra_rel": 0.25,        # attacco non previsto, forza >= 25% della mediana
    "nota_muta_db": -20.0,            # picco d'attacco 20 dB sotto la mediana = nota quasi muta
    "silenzio_db": -45.0,             # livello (rel. mediana attacchi) sotto cui è silenzio
    "silenzio_ms": 150.0,             # durata minima di un buco interno
    "coda_min_s": 0.25,               # audio dopo l'ultimo attacco
    "fine_troncata_db": -40.0,        # ultimi 5 ms sopra questo livello = taglio udibile
    "prima_inizio_db": -50.0,         # suono prima del primo attacco
    "clip_soglia": 0.999,             # campioni a fondo scala
    "clip_run": 3,                    # campioni consecutivi a fondo scala = saturazione
    "true_peak_dbtp": 0.0,
    "lufs_min": -50.0,                # sotto: render quasi muto
    "scala_beat": 0.02,               # manifest: intervallo fra attacchi contro spartito e fra BPM, in battiti
    "scala_audio_beat": 0.06,         # audio: intervallo fra attacchi rilevati contro spartito e fra BPM, in battiti
}


@dataclass
class Esito:
    violazioni: list[str] = field(default_factory=list)
    misure: list[str] = field(default_factory=list)
    indicativi: list[str] = field(default_factory=list)
    dati: dict = field(default_factory=dict)

    def viola(self, msg: str) -> None:
        self.violazioni.append(msg)


# ---------------------------------------------------------------------------
# Lettura


def leggi_wav(path: Path) -> tuple[np.ndarray, int, str]:
    sr, data = wavfile.read(str(path))
    formato = str(data.dtype)
    if data.ndim > 1:
        raise ValueError(f"{path.name}: atteso mono, trovati {data.shape[1]} canali")
    if data.dtype == np.int16:
        x = data.astype(np.float64) / 32768.0
    elif data.dtype == np.int32:
        x = data.astype(np.float64) / 2147483648.0
    elif data.dtype in (np.float32, np.float64):
        x = data.astype(np.float64)
    else:
        raise ValueError(f"{path.name}: formato {data.dtype} non gestito")
    return x, int(sr), formato


def leggi_manifest(path: Path) -> dict:
    m = json.loads(path.read_text())
    if not isinstance(m, dict) or "notes" not in m or "bpm" not in m:
        raise ValueError(f"{path.name}: mancano 'bpm' o 'notes'")
    return m


# ---------------------------------------------------------------------------
# Analisi del segnale


def db(v: float) -> float:
    return 20.0 * math.log10(max(v, 1e-12))


def rileva_attacchi(x: np.ndarray, sr: int) -> tuple[np.ndarray, np.ndarray]:
    """Spectral flux su magnitudine log-compressa; restituisce (tempi s, forza)."""
    n_fft = 1024
    hop = max(1, int(round(sr * 0.005)))
    picco = np.max(np.abs(x)) or 1.0
    y = np.concatenate([np.zeros(n_fft // 2), x / picco, np.zeros(n_fft)])
    n_frame = 1 + (len(y) - n_fft) // hop
    idx = np.arange(n_fft)[None, :] + hop * np.arange(n_frame)[:, None]
    win = np.hanning(n_fft)
    mag = np.abs(np.fft.rfft(y[idx] * win, axis=1))
    L = np.log1p(100.0 * mag)
    # superflux leggero: confronto con il massimo locale in frequenza del frame precedente
    prev = np.maximum.reduce([np.roll(L, s, axis=1) for s in (-1, 0, 1)])
    flux = np.zeros(n_frame)
    flux[1:] = np.sum(np.maximum(0.0, L[1:] - prev[:-1]), axis=1)
    tempi = np.arange(n_frame) * hop / sr  # centro del frame = tempo originale (padding n_fft/2)
    if not np.any(flux > 0):
        return np.array([]), np.array([])
    delta = 0.05 * np.percentile(flux, 99.5)
    k_med = 10
    picchi = []
    for k in range(1, n_frame - 1):
        lo, hi = max(0, k - 3), min(n_frame, k + 4)
        if flux[k] < np.max(flux[lo:hi]) or flux[k] <= 0:
            continue
        soglia = np.median(flux[max(0, k - k_med):k + k_med + 1]) + delta
        if flux[k] > soglia:
            picchi.append(k)
    # distanza minima 40 ms: tieni il più forte
    tenuti: list[int] = []
    for k in picchi:
        if tenuti and (k - tenuti[-1]) * hop / sr < 0.040:
            if flux[k] > flux[tenuti[-1]]:
                tenuti[-1] = k
            continue
        tenuti.append(k)
    tenuti_arr = np.array(tenuti, dtype=int)
    return tempi[tenuti_arr], flux[tenuti_arr]


def _spettro(seg: np.ndarray, nfft: int) -> np.ndarray:
    if len(seg) < 64:
        return np.zeros(nfft // 2 + 1)
    w = np.hanning(len(seg))
    return np.abs(np.fft.rfft(seg * w, nfft)) / np.sum(w)


def altezza_nuova(x: np.ndarray, sr: int, t0: float, t_prev: float | None, t_next: float,
                  atteso: int, ribattuta: bool = False) -> tuple[float, float]:
    """Altezza della nota che entra a t0, misurata sull'energia spettrale nuova (dopo meno prima),
    così le note precedenti che risuonano ancora non la confondono.
    Restituisce (midi misurato con decimali o nan, quota di energia nuova)."""
    nfft = 1 << 15
    a, b = int((t0 + 0.015) * sr), int(min(t0 + 0.095, t_next - 0.005) * sr)
    inizio_pre = max(0.0, t0 - 0.08, (t_prev + 0.015) if t_prev is not None else 0.0)
    pa, pb = int(inizio_pre * sr), int((t0 - 0.005) * sr)
    P = _spettro(x[max(0, a):max(0, b)], nfft)
    Q = _spettro(x[pa:pb], nfft) if pb > pa else np.zeros_like(P)
    if np.max(P) < 1e-6:
        return float("nan"), 0.0
    nuovo = np.maximum(0.0, P - Q)
    quota = float(np.sum(nuovo) / np.sum(P))
    # Nota ribattuta (stessa altezza della precedente): la differenza di spettri può annullarsi per fase,
    # quindi si usa lo spettro intero, dominato dall'attacco fresco.
    if ribattuta or quota < 0.1:
        nuovo = P
    hz_bin = sr / nfft

    def E(f: float) -> float:
        lo, hi = int(f * 2 ** (-35 / 1200) / hz_bin), int(math.ceil(f * 2 ** (35 / 1200) / hz_bin))
        if lo >= len(nuovo) - 1:
            return 0.0
        return float(np.max(nuovo[max(lo, 1):hi + 1]))

    def f_midi(m: float) -> float:
        return 440.0 * 2 ** ((m - 69) / 12)

    def punteggio(m: int) -> float:
        return sum(E(h * f_midi(m)) / h for h in range(1, 7) if h * f_midi(m) < sr / 2.2)

    cand = range(28, 101)
    mt = max(cand, key=punteggio)
    base = atteso if mt % 12 == atteso % 12 else mt
    f = f_midi(base)
    if E(f / 2) + E(1.5 * f) > 0.3 * (E(f) + E(2 * f)):
        base -= 12           # suona un'ottava sotto: compaiono parziali a f/2 e 3f/2
    elif E(f) + E(3 * f) < 0.15 * (E(2 * f) + E(4 * f)):
        base += 12           # suona un'ottava sopra: mancano f e 3f
    f = f_midi(base)
    k_parz = 1 if E(f) >= 0.2 * max(E(2 * f), 1e-12) else 2
    fc = k_parz * f
    lo, hi = int(fc * 2 ** (-60 / 1200) / hz_bin), int(math.ceil(fc * 2 ** (60 / 1200) / hz_bin))
    k = lo + int(np.argmax(nuovo[lo:hi + 1]))
    y0, y1, y2 = (math.log(max(nuovo[j], 1e-20)) for j in (k - 1, k, k + 1))
    den = y0 - 2 * y1 + y2
    sh = 0.5 * (y0 - y2) / den if den != 0 else 0.0
    f_mis = (k + sh) * hz_bin / k_parz
    return 69 + 12 * math.log2(f_mis / 440.0), quota


def frame_rms_db(x: np.ndarray, sr: int, win_s: float = 0.010) -> tuple[np.ndarray, np.ndarray]:
    n = max(1, int(sr * win_s))
    k = len(x) // n
    fr = x[: k * n].reshape(k, n)
    rms = np.sqrt(np.mean(fr * fr, axis=1))
    return np.arange(k) * win_s, 20 * np.log10(np.maximum(rms, 1e-12))


def runs(mask: np.ndarray) -> list[tuple[int, int]]:
    """Sequenze consecutive di True come (inizio, lunghezza)."""
    m = np.concatenate([[False], np.asarray(mask, dtype=bool), [False]])
    d = np.diff(m.astype(np.int8))
    inizi, fini = np.where(d == 1)[0], np.where(d == -1)[0]
    return list(zip(inizi.tolist(), (fini - inizi).tolist()))


def lufs(x: np.ndarray, sr: int) -> float:
    import pyloudnorm as pyln

    try:
        return float(pyln.Meter(sr).integrated_loudness(x))
    except ValueError:
        return float("-inf")


# ---------------------------------------------------------------------------
# Analisi di una ripresa


def analizza_ripresa(x: np.ndarray, sr: int, man: dict, bpm_atteso: int, formato: str) -> Esito:
    e = Esito()
    L = LIMITI
    note = man.get("notes", [])
    bpm = man.get("bpm")
    e.dati.update(bpm=bpm, sr=sr, formato=formato, durata_s=round(len(x) / sr, 3))

    # --- manifest contro spartito (indipendente dall'audio)
    if bpm != bpm_atteso:
        e.viola(f"manifest: bpm={bpm}, il file dice {bpm_atteso}")
    midi_man = [n.get("midi") for n in note]
    t_man = np.array([float(n.get("time", float("nan"))) for n in note])
    if len(note) != len(ODE_MIDI):
        e.viola(f"manifest: {len(note)} note, lo spartito ne ha {len(ODE_MIDI)}")
    diversi = [i for i, (a, b) in enumerate(zip(midi_man, ODE_MIDI)) if a != b]
    for i in diversi[:5]:
        e.viola(f"manifest: nota {i + 1} è midi {midi_man[i]}, lo spartito vuole {ODE_MIDI[i]} ({nome_it(ODE_MIDI[i])})")
    if len(diversi) > 5:
        e.viola(f"manifest: altre {len(diversi) - 5} note diverse dallo spartito")
    if len(t_man) == 0 or not np.all(np.isfinite(t_man)) or np.any(np.diff(t_man) <= 0) or t_man[0] < 0:
        e.viola("manifest: tempi mancanti, negativi o non crescenti")
        return e
    if t_man[-1] >= len(x) / sr:
        e.viola(f"manifest: l'ultima nota ({t_man[-1]:.2f} s) cade oltre la fine dell'audio ({len(x) / sr:.2f} s)")
        return e
    e.misure.append(f"spartito: {len(ODE_MIDI) - len(diversi) - abs(len(note) - len(ODE_MIDI))}/{len(ODE_MIDI)} note del manifest coincidono")
    # riferimento per l'audio: altezze dello spartito, tempi del manifest
    n_note = min(len(note), len(ODE_MIDI))
    rif_midi = ODE_MIDI[:n_note]
    t_man = t_man[:n_note]

    # --- saturazione e picchi
    peak = float(np.max(np.abs(x)))
    clip = np.abs(x) >= L["clip_soglia"]
    run_clip = [r for r in runs(clip) if r[1] >= L["clip_run"]]
    tp = float(np.max(np.abs(resample_poly(x, 4, 1)))) if len(x) else 0.0
    if run_clip:
        e.viola(f"saturazione: {len(run_clip)} tratti a fondo scala (primo a {run_clip[0][0] / sr:.2f} s, {run_clip[0][1]} campioni)")
    if peak > 1.0:
        e.viola(f"saturazione: picco campione {peak:.3f} > 1.0 (float fuori scala)")
    if db(tp) > L["true_peak_dbtp"]:
        e.viola(f"saturazione: true peak {db(tp):+.1f} dBTP > {L['true_peak_dbtp']:.0f}")
    mp = man.get("peak")
    if isinstance(mp, (int, float)):
        if mp > 1.0:
            e.viola(f"saturazione: peak del manifest {mp:.3f} > 1.0 prima della conversione")
        atteso = min(float(mp), 1.0)
        if atteso > 0 and abs(db(peak) - db(atteso)) > 1.0:
            e.indicativi.append(f"peak manifest {db(atteso):+.1f} dBFS, WAV {db(peak):+.1f} dBFS (normalizzato?)")
    lu = lufs(x, sr)
    e.dati.update(picco_dbfs=round(db(peak), 2), true_peak_dbtp=round(db(tp), 2), lufs=round(lu, 2))
    if lu < L["lufs_min"]:
        e.viola(f"livello: {lu:.1f} LUFS, render quasi muto")

    # --- attacchi: rilevati dall'audio, poi abbinati ai tempi del manifest
    t_on, forza = rileva_attacchi(x, sr)
    usati = np.zeros(len(t_on), dtype=bool)
    match = [-1] * n_note
    for i, t in enumerate(t_man):
        ioi_prev = t - t_man[i - 1] if i > 0 else 1.0
        ioi_next = t_man[i + 1] - t if i + 1 < n_note else 1.0
        w = min(0.12, 0.45 * ioi_prev, 0.45 * ioi_next)
        cand = [k for k in range(len(t_on)) if not usati[k] and abs(t_on[k] - t) <= w]
        if cand:
            k = min(cand, key=lambda k: abs(t_on[k] - t))
            usati[k] = True
            match[i] = k
    trovati = [i for i in range(n_note) if match[i] >= 0]
    dt = np.array([t_on[match[i]] - t_man[i] for i in trovati])
    off = float(np.median(dt)) if len(dt) else 0.0
    for i in range(n_note):
        if match[i] < 0:
            chi = "primo attacco" if i == 0 else f"nota {i + 1}"
            e.viola(f"attacco mancante: {chi} ({nome_it(rif_midi[i])}, {t_man[i]:.3f} s)")
    if abs(off) * 1000 > L["offset_globale_ms"]:
        e.viola(f"tempo: audio sfasato di {off * 1000:+.0f} ms rispetto al manifest")
    scarti = []
    for i in trovati:
        s = (t_on[match[i]] - t_man[i] - off) * 1000
        scarti.append((abs(s), i, s))
        if abs(s) > L["attacco_scarto_ms"]:
            verso = "in ritardo" if s > 0 else "in anticipo"
            chi = "primo attacco" if i == 0 else f"nota {i + 1}"
            e.viola(f"tempo: {chi} ({nome_it(rif_midi[i])}) {verso} di {abs(s):.0f} ms")
    med_forza = float(np.median(forza[[match[i] for i in trovati]])) if trovati else 0.0
    extra = [k for k in range(len(t_on)) if not usati[k]]
    extra_forti = [k for k in extra if forza[k] >= L["attacco_extra_rel"] * med_forza and t_on[k] >= t_man[0] - 0.12]
    for k in extra_forti[:5]:
        e.viola(f"attacco in più a {t_on[k]:.3f} s (forza {forza[k] / med_forza:.0%} della mediana)")
    if len(extra_forti) > 5:
        e.viola(f"altri {len(extra_forti) - 5} attacchi in più")
    peggiore = max(scarti) if scarti else (0, 0, 0)
    e.misure.append(
        f"attacchi: {len(trovati)}/{n_note} trovati, sfasamento comune {off * 1000:+.1f} ms, "
        f"peggiore nota {peggiore[1] + 1} {peggiore[2]:+.1f} ms, attacchi in più {len(extra_forti)}"
        + (f" (+{len(extra) - len(extra_forti)} deboli ignorati)" if len(extra) > len(extra_forti) else "")
    )
    coppie = [i for i in range(1, n_note) if rif_midi[i] == rif_midi[i - 1]]
    ok_coppie = sum(1 for i in coppie if match[i] >= 0 and match[i - 1] >= 0)
    e.misure.append(f"note ripetute (Mi Mi, Sol Sol...): {ok_coppie}/{len(coppie)} coppie con entrambi gli attacchi")
    e.dati.update(attacchi_trovati=len(trovati), sfasamento_ms=round(off * 1000, 2), attacchi_extra=len(extra_forti))

    # --- altezze e dinamica per nota
    t_eff = np.array([t_on[match[i]] if match[i] >= 0 else t_man[i] + off for i in range(n_note)])
    cents, picchi_db, sbagliate = [], [], 0
    for i in range(n_note):
        t0 = t_eff[i]
        fine_max = t_eff[i + 1] if i + 1 < n_note else len(x) / sr
        pa, pb = int(max(0, t0) * sr), min(len(x), int((t0 + 0.060) * sr))
        picchi_db.append(db(float(np.max(np.abs(x[pa:pb]))) if pb > pa else 0.0))
        m, _ = altezza_nuova(x, sr, t0, t_eff[i - 1] if i > 0 else None, fine_max, rif_midi[i],
                             ribattuta=i > 0 and rif_midi[i] == rif_midi[i - 1])
        if not math.isfinite(m):
            sbagliate += 1
            e.viola(f"altezza non misurabile: nota {i + 1} ({nome_it(rif_midi[i])}) a {t0:.3f} s")
            continue
        c = (m - rif_midi[i]) * 100
        cents.append(c)
        if abs(c) > L["altezza_cent"]:
            sbagliate += 1
            e.viola(f"nota sbagliata: nota {i + 1} attesa {nome_it(rif_midi[i])}, suona {nome_it(m)} ({c:+.0f} cent)")
    cents_arr = np.array(cents) if cents else np.array([0.0])
    e.misure.append(
        f"altezze: {n_note - sbagliate}/{n_note} entro {L['altezza_cent']:.0f} cent dallo spartito, "
        f"scarto mediano {np.median(cents_arr):+.1f} cent, massimo {np.max(np.abs(cents_arr)):.1f} cent"
    )
    pd = np.array(picchi_db)
    med_pd = float(np.median(pd))
    for i in np.where(pd < med_pd + L["nota_muta_db"])[0]:
        e.viola(f"dinamica: nota {i + 1} ({nome_it(rif_midi[i])}) quasi muta, {pd[i] - med_pd:+.1f} dB sulla mediana")
    e.misure.append(
        f"dinamica: picco {db(peak):+.1f} dBFS, true peak {db(tp):+.1f} dBTP, {lu:.1f} LUFS integrati"
    )
    e.indicativi.append(
        f"picchi d'attacco: mediana {med_pd:+.1f} dBFS, dev. std {np.std(pd):.1f} dB, "
        f"escursione {np.max(pd) - np.min(pd):.1f} dB (nota più debole {int(np.argmin(pd)) + 1})"
    )
    att = x[int(max(0, t_eff[0]) * sr):]
    rms_att = math.sqrt(float(np.mean(att * att))) if len(att) else 0.0
    e.indicativi.append(f"fattore di cresta {db(peak) - db(rms_att):.1f} dB; intonazione media {np.mean(cents_arr):+.1f} cent")
    e.dati.update(cent_mediano=round(float(np.median(cents_arr)), 2), attacchi_db_std=round(float(np.std(pd)), 2))

    # --- silenzi, inizio e coda
    ft, fdb = frame_rms_db(x, sr)
    rel = fdb - med_pd
    a, b = t_eff[0] + 0.02, t_eff[-1]
    zona = (ft >= a) & (ft + 0.010 <= b)
    buchi = [(s, n) for s, n in runs(zona & (rel < L["silenzio_db"])) if n * 10 >= L["silenzio_ms"]]
    for s, n in buchi[:5]:
        e.viola(f"silenzio interno: {n * 10} ms da {ft[s]:.2f} s")
    e.misure.append(f"silenzi interni > {L['silenzio_ms']:.0f} ms: {len(buchi)}")
    prima = rel[(ft + 0.010) <= t_eff[0] - 0.010]
    if len(prima) and np.max(prima) > L["prima_inizio_db"]:
        e.viola(f"inizio: suono prima del primo attacco ({np.max(prima):+.0f} dB sulla mediana)")
    coda = len(x) / sr - t_eff[-1]
    if coda < L["coda_min_s"]:
        e.viola(f"coda tagliata: {coda:.2f} s dopo l'ultimo attacco")
    ultimi = x[-max(1, int(0.005 * sr)):]
    fine_db = db(math.sqrt(float(np.mean(ultimi * ultimi)))) - med_pd
    if fine_db > L["fine_troncata_db"]:
        e.viola(f"fine troncata: ultimi 5 ms a {fine_db:+.0f} dB sulla mediana (click)")
    e.indicativi.append(f"silenzio iniziale {t_eff[0]:.2f} s, coda {coda:.2f} s")

    e.dati["beats_manifest"] = ((t_man - t_man[0]) * bpm_atteso / 60.0).tolist()
    e.dati["beats_audio"] = [((t_on[match[i]] - t_on[match[0]]) * bpm_atteso / 60.0) if match[i] >= 0 and match[0] >= 0 else None for i in range(n_note)]

    # --- ritmo contro lo spartito: intervalli assoluti, quindi anche la scala del BPM
    rif_ioi = np.array(ODE_DURATE[: n_note - 1])
    ioi_man = np.diff(t_man) * bpm_atteso / 60.0
    d_man = np.abs(ioi_man - rif_ioi)
    errati = np.where(d_man > L["scala_beat"])[0]
    for k in errati[:5]:
        e.viola(f"ritmo (manifest): dopo la nota {k + 1} ({nome_it(rif_midi[k])}) {ioi_man[k]:.3f} battiti, lo spartito vuole {rif_ioi[k]:g}")
    if len(errati) > 5:
        e.viola(f"ritmo (manifest): altri {len(errati) - 5} intervalli diversi dallo spartito")
    peggio_a, dove_a, n_a = 0.0, -1, 0
    for k in range(n_note - 1):
        if match[k] >= 0 and match[k + 1] >= 0:
            n_a += 1
            dd = abs((t_on[match[k + 1]] - t_on[match[k]]) * bpm_atteso / 60.0 - rif_ioi[k])
            if dd > peggio_a:
                peggio_a, dove_a = dd, k
    if peggio_a > L["scala_audio_beat"]:
        ioi_a = (t_on[match[dove_a + 1]] - t_on[match[dove_a]]) * bpm_atteso / 60.0
        e.viola(f"ritmo (audio): dopo la nota {dove_a + 1} ({nome_it(rif_midi[dove_a])}) {ioi_a:.3f} battiti, lo spartito vuole {rif_ioi[dove_a]:g}")
    e.misure.append(
        f"ritmo contro spartito a {bpm_atteso} BPM: manifest scarto massimo {float(np.max(d_man)) if len(d_man) else 0:.4f} battiti, "
        f"audio {peggio_a:.3f} battiti su {n_a} intervalli"
    )
    return e


def confronta_bpm(esiti: dict[int, Esito]) -> Esito:
    """Scala dei tempi fra le riprese: stessi intervalli in battiti, qualunque sia il ritmo."""
    c = Esito()
    bpms = sorted(b for b in esiti if "beats_manifest" in esiti[b].dati)
    if len(bpms) < 2:
        c.indicativi.append("meno di due riprese valide: scala dei tempi non confrontabile")
        return c
    ref = bpms[0]
    bm_ref = np.array(esiti[ref].dati["beats_manifest"])
    ioi = np.round(np.diff(bm_ref), 3)
    durate = sorted(set(ioi.tolist()))
    c.indicativi.append(
        f"durate fra attacchi a {ref} BPM (in battiti): {', '.join(f'{d:g}' for d in durate[:8])}"
        + (" (tutte uguali)" if len(durate) == 1 else f" ({len(durate)} valori diversi)")
    )
    for b in bpms[1:]:
        bm = np.array(esiti[b].dati["beats_manifest"])
        if len(bm) != len(bm_ref):
            c.viola(f"scala tempi: {b} BPM ha {len(bm)} note, {ref} BPM ne ha {len(bm_ref)}")
            continue
        d = np.abs(np.diff(bm) - np.diff(bm_ref))
        k = int(np.argmax(d))
        if d[k] > LIMITI["scala_beat"]:
            c.viola(f"scala tempi (manifest): a {b} BPM l'intervallo dopo la nota {k + 1} vale {np.diff(bm)[k]:.3f} battiti, a {ref} BPM {np.diff(bm_ref)[k]:.3f}")
        ba = esiti[b].dati["beats_audio"]
        br = esiti[ref].dati["beats_audio"]
        peggio = 0.0
        dove = -1
        for i in range(1, len(ba)):
            if None in (ba[i], ba[i - 1], br[i], br[i - 1]):
                continue
            dd = abs((ba[i] - ba[i - 1]) - (br[i] - br[i - 1]))
            if dd > peggio:
                peggio, dove = dd, i
        if peggio > LIMITI["scala_audio_beat"]:
            c.viola(f"scala tempi (audio): a {b} BPM l'intervallo prima della nota {dove + 1} differisce di {peggio:.3f} battiti da {ref} BPM")
        c.misure.append(f"{b} vs {ref} BPM: scarto massimo {float(np.max(d)):.4f} battiti (manifest), {peggio:.3f} battiti (audio)")
    lu = {b: esiti[b].dati.get("lufs") for b in bpms}
    validi = [v for v in lu.values() if v is not None and math.isfinite(v)]
    if len(validi) >= 2:
        c.indicativi.append("LUFS per BPM: " + ", ".join(f"{b}: {v:.1f}" for b, v in lu.items()) + f" (differenza {max(validi) - min(validi):.1f} LU)")
    return c


# ---------------------------------------------------------------------------
# CLI


def stampa(titolo: str, e: Esito, out) -> None:
    print(f"== {titolo} ==", file=out)
    for m in e.misure:
        print(f"  {m}", file=out)
    if e.indicativi:
        print("  indicativi (non sono limiti):", file=out)
        for m in e.indicativi:
            print(f"    - {m}", file=out)
    if e.violazioni:
        print(f"  VIOLAZIONI ({len(e.violazioni)}):", file=out)
        for v in e.violazioni:
            print(f"    ! {v}", file=out)
    else:
        print("  limiti: tutti rispettati", file=out)


def main(argv: list[str] | None = None, out=sys.stdout) -> int:
    ap = argparse.ArgumentParser(description="Analizza il render di Suona (Inno alla gioia) rispetto allo spartito.")
    ap.add_argument("cartella", type=Path)
    ap.add_argument("--bpm", default="60,80,100", help="riprese attese, separate da virgola")
    ap.add_argument("--json", type=Path, help="scrive anche un report JSON")
    args = ap.parse_args(argv)
    try:
        bpms = [int(b) for b in args.bpm.split(",") if b.strip()]
    except ValueError:
        print(f"--bpm non valido: {args.bpm}", file=out)
        return 2
    esiti: dict[int, Esito] = {}
    for b in bpms:
        wav, js = args.cartella / f"{b}.wav", args.cartella / f"{b}.json"
        if not wav.exists() or not js.exists():
            print(f"manca {wav.name} o {js.name} in {args.cartella}", file=out)
            return 2
        try:
            x, sr, formato = leggi_wav(wav)
            man = leggi_manifest(js)
        except (ValueError, json.JSONDecodeError) as err:
            print(f"input illeggibile: {err}", file=out)
            return 2
        esiti[b] = analizza_ripresa(x, sr, man, b, formato)
        d = esiti[b].dati
        stampa(f"{b} BPM ({wav.name}, {d['sr']} Hz, {d['formato']}, {d['durata_s']:.1f} s)", esiti[b], out)
    cross = confronta_bpm(esiti)
    stampa("Confronto fra BPM", cross, out)
    totale = sum(len(e.violazioni) for e in esiti.values()) + len(cross.violazioni)
    print(f"ESITO: {'OK' if totale == 0 else f'{totale} violazioni'}", file=out)
    if args.json:
        rep = {
            "limiti": LIMITI,
            "riprese": {
                str(b): {"violazioni": e.violazioni, "misure": e.misure, "indicativi": e.indicativi,
                         "dati": {k: v for k, v in e.dati.items() if not k.startswith("beats_")}}
                for b, e in esiti.items()
            },
            "confronto": {"violazioni": cross.violazioni, "misure": cross.misure, "indicativi": cross.indicativi},
            "violazioni_totali": totale,
        }
        args.json.write_text(json.dumps(rep, indent=2, ensure_ascii=False))
    return 0 if totale == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
