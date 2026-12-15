#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.11"
# dependencies = [
#   "numpy==2.5.5",
#   "scipy==1.18.1",
#   "pyloudnorm==0.2.0",
# ]
# ///
"""Test dell'analizzatore con riprese sintetiche generate al volo (niente audio versionato).

Uso:  uv run --script tests/audio/test_analizza_suona.py [-v]
"""
from __future__ import annotations

import io
import json
import re
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np
from scipy.io import wavfile

QUI = Path(__file__).resolve().parent
sys.path.insert(0, str(QUI))
import analizza_suona as A  # noqa: E402

# Ritmo dell'Inno alla gioia in battiti (durate diverse: puntate, crome, minime).
_F1 = [1] * 12 + [1.5, 0.5, 2]
_F3 = [1, 1, 1, 1, 1, 0.5, 0.5, 1, 1, 1, 0.5, 0.5, 1, 1, 1, 1, 2]
DURATE = _F1 + _F1 + _F3 + _F1
assert len(DURATE) == len(A.ODE_MIDI) == 62


def nota_sintetica(f: float, durata: float, sr: int, amp: float) -> np.ndarray:
    """Suono simile a un pianoforte: armoniche leggermente inarmoniche, decadimento, colpo di martelletto."""
    n = int(durata * sr)
    t = np.arange(n) / sr
    y = np.zeros(n)
    for h in range(1, 9):
        fh = h * f * np.sqrt(1 + 1e-4 * h * h)
        if fh > sr / 2.2:
            break
        y += np.sin(2 * np.pi * fh * t) * np.exp(-t * (1.2 + 0.6 * h)) / h ** 1.2
    rng = np.random.default_rng(int(f * 10))
    k = min(n, int(0.004 * sr))
    y[:k] += rng.normal(0, 0.3, k) * np.linspace(1, 0, k)
    att = min(n, int(0.002 * sr))
    y[:att] *= np.linspace(0, 1, att)
    rel = min(n, int(0.03 * sr))
    y[n - rel:] *= np.linspace(1, 0, rel)
    return amp * y / np.max(np.abs(y))


_CACHE: dict = {}


def ripresa(bpm: int, sr: int = 44100, **alterazioni):
    """Restituisce (audio, manifest); le riprese pulite sono generate una volta sola per (bpm, sr)."""
    if alterazioni:
        return _ripresa(bpm, sr, **alterazioni)
    if (bpm, sr) not in _CACHE:
        _CACHE[(bpm, sr)] = _ripresa(bpm, sr)
    x, man = _CACHE[(bpm, sr)]
    return x.copy(), json.loads(json.dumps(man))


def _ripresa(bpm: int, sr: int = 44100, start: float = 0.1, durate=None, note=None,
             sposta=None, togli=(), extra=(), gain_nota=None, coda: float = 1.0, ritmo_audio_bpm=None,
             risonanza: float | None = None, durate_audio=None):
    """Le alterazioni toccano solo l'audio; il manifest resta quello giusto (salvo `durate`, che cambia il brano)."""
    durate = DURATE if durate is None else durate
    note = A.ODE_MIDI if note is None else note
    sposta, gain_nota = sposta or {}, gain_nota or {}
    beat = 60.0 / bpm
    beat_audio = 60.0 / (ritmo_audio_bpm or bpm)
    tempi = start + np.concatenate([[0], np.cumsum(durate[:-1])]) * beat
    da = durate if durate_audio is None else durate_audio
    tempi_audio = start + np.concatenate([[0], np.cumsum(da[:-1])]) * beat_audio
    totale = tempi_audio[-1] + da[-1] * beat_audio + coda
    x = np.zeros(int(totale * sr))
    eventi = []
    for i, (m, t) in enumerate(zip(note, tempi_audio)):
        if i in togli:
            continue
        dm, dt = sposta.get(i, (0, 0.0))
        eventi.append((t + dt, m + dm, gain_nota.get(i, 1.0)))
    for t, m in extra:
        eventi.append((t, m, 1.0))
    eventi.sort()
    for j, (t, m, g) in enumerate(eventi):
        fine = eventi[j + 1][0] + 0.05 if j + 1 < len(eventi) else t + 1.5
        if risonanza is not None and j + 1 < len(eventi):
            fine = t + risonanza  # le note si sovrappongono come col pedale
        seg = nota_sintetica(440 * 2 ** ((m - 69) / 12), fine - t, sr, 0.25 * g)
        a = int(t * sr)
        seg = seg[: max(0, len(x) - a)]
        x[a:a + len(seg)] += seg
    man = {"bpm": bpm, "notes": [{"midi": int(m), "time": float(t)} for m, t in zip(A.ODE_MIDI, tempi)],
           "peak": float(np.max(np.abs(x)))}
    return x, man


def scrivi(cartella: Path, bpm: int, x: np.ndarray, man: dict, sr: int = 44100, formato: str = "int16") -> None:
    if formato == "int16":
        data = (np.clip(x, -1, 1) * 32767).astype(np.int16)
    else:
        data = x.astype(np.float32)
    wavfile.write(str(cartella / f"{bpm}.wav"), sr, data)
    (cartella / f"{bpm}.json").write_text(json.dumps(man))


class Base(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self._tmp.name)

    def tearDown(self):
        self._tmp.cleanup()

    def tre_riprese(self, **per_bpm):
        for b in (60, 80, 100):
            spec = per_bpm.get(f"b{b}", {})
            sr = spec.pop("sr", 44100)
            formato = spec.pop("formato", "int16")
            ritocca = spec.pop("manifest", None)
            ritocca_audio = spec.pop("audio", None)
            x, man = ripresa(b, sr=sr, **spec)
            if ritocca:
                ritocca(man)
            if ritocca_audio:
                x = ritocca_audio(x, sr)
            scrivi(self.dir, b, x, man, sr, formato)

    def analizza(self):
        out = io.StringIO()
        code = A.main([str(self.dir)], out=out)
        self.report = out.getvalue()
        return code

    def assertViola(self, testo):
        code = self.analizza()
        self.assertEqual(code, 1, self.report)
        self.assertIn(testo, self.report, self.report)


class Spartito(unittest.TestCase):
    def test_coincide_con_tunes_ode_dell_app(self):
        js = (QUI.parent.parent / "js" / "music.js").read_text()
        riga = re.search(r"id: 'ode'.*?seq\('([^']+)'\)", js).group(1)
        app = [A.nome_a_midi(t) for t in riga.split() if t != "|"]
        self.assertEqual(app, A.ODE_MIDI)
        self.assertEqual(len(A.ODE_MIDI), 62)
        self.assertEqual(A.ODE_MIDI[:2], [64, 64])  # Mi Mi iniziale

    def test_durate_dello_script_uguali_a_quelle_del_test(self):
        self.assertEqual(A.ODE_DURATE, [float(d) for d in DURATE])
        self.assertEqual(sum(A.ODE_DURATE), 64.0)  # 16 battute in 4/4


class Positivi(Base):
    def test_tre_riprese_pulite_pcm16(self):
        self.tre_riprese()
        self.assertEqual(self.analizza(), 0, self.report)
        self.assertIn("ESITO: OK", self.report)
        self.assertIn("62/62 trovati", self.report)
        self.assertIn("valori diversi", self.report)  # durate non tutte uguali, misurate e non supposte

    def test_float32_a_48k(self):
        self.tre_riprese(b60={"sr": 48000, "formato": "float"}, b80={"formato": "float"}, b100={"sr": 48000})
        self.assertEqual(self.analizza(), 0, self.report)

    def test_note_sovrapposte_col_pedale(self):
        self.tre_riprese(b60={"risonanza": 2.5}, b80={"risonanza": 2.5}, b100={"risonanza": 2.5})
        self.assertEqual(self.analizza(), 0, self.report)

    def test_report_json(self):
        self.tre_riprese()
        out = self.dir / "r.json"
        self.assertEqual(A.main([str(self.dir), "--json", str(out)], out=io.StringIO()), 0)
        rep = json.loads(out.read_text())
        self.assertEqual(rep["violazioni_totali"], 0)
        self.assertEqual(rep["riprese"]["80"]["dati"]["attacchi_trovati"], 62)


class AudioAlteratoManifestIntatto(Base):
    def test_nota_sbagliata_di_un_semitono(self):
        self.tre_riprese(b80={"sposta": {10: (1, 0.0)}})
        self.assertViola("nota sbagliata: nota 11")

    def test_ottava_sotto_con_note_sovrapposte(self):
        self.tre_riprese(b100={"sposta": {46: (-12, 0.0)}, "risonanza": 2.5})
        self.assertViola("nota sbagliata: nota 47 attesa Sol3, suona Sol2")

    def test_mi_ribattuto_sbagliato(self):
        self.tre_riprese(b60={"sposta": {1: (1, 0.0)}, "risonanza": 2.5})
        self.assertViola("nota sbagliata: nota 2 attesa Mi4, suona Fa4")

    def test_errore_di_ottava(self):
        self.tre_riprese(b100={"sposta": {3: (12, 0.0)}})
        self.assertViola("nota sbagliata: nota 4")

    def test_secondo_mi_senza_attacco(self):
        self.tre_riprese(b60={"togli": {1}})
        self.assertViola("attacco mancante: nota 2")

    def test_primo_attacco_mancante(self):
        self.tre_riprese(b80={"togli": {0}})
        self.assertViola("attacco mancante: primo attacco")

    def test_primo_attacco_in_ritardo(self):
        self.tre_riprese(b60={"sposta": {0: (0, 0.05)}})
        self.assertViola("primo attacco (Mi4) in ritardo")

    def test_attacco_in_ritardo(self):
        self.tre_riprese(b100={"sposta": {20: (0, 0.06)}})
        self.assertViola("nota 21 (Fa4) in ritardo")

    def test_silenzio_interno(self):
        def buco(x, sr):
            a = int((0.1 + 13.5 * 1.0 + 0.4) * sr)  # dentro la minima a fine prima frase (60 BPM)
            x[a:a + int(0.4 * sr)] = 0
            return x
        self.tre_riprese(b60={"audio": buco})
        self.assertViola("silenzio interno")

    def test_saturazione(self):
        self.tre_riprese(b80={"audio": lambda x, sr: np.clip(x * 8, -1, 1)})
        self.assertViola("saturazione")

    def test_attacco_in_piu(self):
        self.tre_riprese(b60={"extra": [(0.1 + 6.5, 67)]})
        self.assertViola("attacco in più")

    def test_nota_quasi_muta(self):
        self.tre_riprese(b80={"gain_nota": {30: 0.03}})
        self.assertViola("nota 31")

    def test_coda_tagliata(self):
        def taglia(x, sr):
            return x[: int((0.1 + sum(DURATE[:-1]) * 0.6 + 0.1) * sr)]
        self.tre_riprese(b100={"audio": taglia})
        self.assertViola("coda tagliata")

    def test_audio_al_ritmo_sbagliato(self):
        # manifest a 80 BPM corretto, audio suonato coi tempi dei 60 BPM
        self.tre_riprese(b80={"ritmo_audio_bpm": 60})
        self.assertViola("attacco mancante")


class ManifestAlteratoAudioIntatto(Base):
    def test_nota_del_manifest_diversa_dallo_spartito(self):
        def cambia(m):
            m["notes"][5]["midi"] = 66
        self.tre_riprese(b60={"manifest": cambia})
        self.assertViola("manifest: nota 6 è midi 66")

    def test_nota_mancante_nel_manifest(self):
        self.tre_riprese(b80={"manifest": lambda m: m["notes"].pop()})
        self.assertViola("manifest: 61 note")

    def test_peak_oltre_fondo_scala(self):
        self.tre_riprese(b100={"manifest": lambda m: m.update(peak=1.4)})
        self.assertViola("peak del manifest 1.400")

    def test_tempi_sfasati(self):
        def sfasa(m):
            for n in m["notes"]:
                n["time"] += 0.08
        self.tre_riprese(b60={"manifest": sfasa})
        self.assertViola("audio sfasato")

    def test_bpm_sbagliato(self):
        self.tre_riprese(b80={"manifest": lambda m: m.update(bpm=60)})
        self.assertViola("manifest: bpm=60")


class ScalaTempi(Base):
    def test_durata_diversa_solo_a_80_bpm(self):
        # a 80 BPM la puntata di fine frase diventa una semiminima: ogni ripresa è coerente con sé stessa,
        # ma la scala fra i BPM non torna
        d = list(DURATE)
        d[12], d[13] = 1.0, 1.0
        self.tre_riprese(b80={"durate": d})
        self.assertViola("scala tempi")


class RitmoControSpartito(Base):
    # stessa alterazione a tutte le velocità: il confronto fra BPM non la vede, lo spartito sì
    def _puntate_piatte(self):
        d = list(DURATE)
        for k in (12, 27, 59):  # puntata + croma delle frasi 1, 2 e 4 → due semiminime
            d[k], d[k + 1] = 1.0, 1.0
        return d

    def test_puntate_appiattite_a_tutte_le_velocita(self):
        d = self._puntate_piatte()
        self.tre_riprese(b60={"durate": d}, b80={"durate": d}, b100={"durate": d})
        self.assertViola("ritmo (manifest): dopo la nota 13 (Mi4) 1.000 battiti, lo spartito vuole 1.5")
        self.assertIn("ritmo (audio)", self.report)
        self.assertNotIn("scala tempi", self.report)

    def test_tutte_suonate_a_un_bpm_sbagliato(self):
        # ogni ripresa è a 72 BPM ma il manifest dice 60/80/100 coi tempi a 72: rapporti fra BPM falsati
        for b in (60, 80, 100):
            x, man = ripresa(72)
            man["bpm"] = b
            scrivi(self.dir, b, x, man)
        self.assertViola("ritmo (manifest)")

    def test_audio_appiattito_con_manifest_giusto(self):
        # scarto di mezzo battito: oltre la finestra di abbinamento, risulta attacco mancante + attacco in più
        d = self._puntate_piatte()
        self.tre_riprese(b60={"durate_audio": d}, b80={"durate_audio": d}, b100={"durate_audio": d})
        self.assertViola("attacco mancante: nota 14 (Re4")

    def test_puntata_accorciata_poco_nell_audio(self):
        # 1.5 → 1.42 e 0.5 → 0.58 a tutte le velocità: abbinato, ma fuori ritmo
        d = list(DURATE)
        d[12], d[13] = 1.42, 0.58
        self.tre_riprese(b60={"durate_audio": d}, b80={"durate_audio": d}, b100={"durate_audio": d})
        self.assertViola("ritmo (audio): dopo la nota 1")
        self.assertIn("nota 14 (Re4) in anticipo", self.report)

    def test_ritmo_giusto_passa(self):
        self.tre_riprese()
        self.assertEqual(self.analizza(), 0, self.report)
        self.assertIn("ritmo contro spartito a 100 BPM: manifest scarto massimo 0.0000", self.report)


class Cli(Base):
    def test_cartella_incompleta_esce_con_2(self):
        x, man = ripresa(60)
        scrivi(self.dir, 60, x, man)
        self.assertEqual(A.main([str(self.dir)], out=io.StringIO()), 2)

    def test_processo_esce_con_1_sulle_violazioni(self):
        self.tre_riprese(b60={"togli": {1}})
        r = subprocess.run([sys.executable, str(QUI / "analizza_suona.py"), str(self.dir)], capture_output=True, text=True)
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertIn("ESITO: 1 violazioni", r.stdout)


if __name__ == "__main__":
    unittest.main()
