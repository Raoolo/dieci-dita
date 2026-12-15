# Campioni di pianoforte (prova «Suona»)

`suona.html` suona con quattro note registrate di un pianoforte vero. Se i file `.mp3` mancano da questa cartella,
si scaricano una volta con

```bash
./samples/fetch.sh
```

Lo script li prende da un commit fissato di [Tonejs/audio](https://github.com/Tonejs/audio)
(`efd8296360f9526e379bfbe5c1698ff54d6a1d34`, cartella `salamander/`) e ne controlla l'impronta SHA-256.
La pagina li legge da questa cartella, sulla stessa origine: nessuna rete esterna mentre si suona.

| File | Nota | Usato per (nel brano) |
|------|------|------------------------|
| `Fs3.mp3` | Fa♯3 | Sol3 |
| `C4.mp3` | Do4 | Do4 |
| `Ds4.mp3` | Re♯4 | Re4, Mi4 |
| `Fs4.mp3` | Fa♯4 | Fa4, Sol4 |

Ogni nota usa il campione più vicino, alzato o abbassato con `playbackRate` (al massimo un semitono).
Se i file mancano, la pagina lo dice e si può suonare lo stesso, in silenzio.

## Crediti e licenza

Salamander Grand Piano V2/V3, Yamaha C5, registrato da **Alexander Holm**.
Licenza **Creative Commons Attribution 3.0** (CC BY 3.0): <https://creativecommons.org/licenses/by/3.0/>.
Fonte della licenza: file `salamander/README` nello stesso commit di Tonejs/audio («Licence: CC-by», «Author: Alexander Holm»).
Conversione in mp3 a cura del progetto Tone.js. I campioni non sono stati modificati.
