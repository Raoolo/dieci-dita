# Analisi audio di "Suona" (Inno alla gioia)

Controlla il render offline del pianoforte di Suona rispetto allo spartito dell'Inno alla gioia
(`TUNES` id `ode`, 62 note), alle velocità di anteprima 60, 80 e 100 BPM. Gira in locale con
`uv`, senza servizi né rete a parte il primo scaricamento delle dipendenze (numpy, scipy,
pyloudnorm, versioni fissate nell'intestazione PEP 723 degli script).

## Uso

```bash
# cartella con 60.wav 60.json 80.wav 80.json 100.wav 100.json
uv run --script tests/audio/analizza_suona.py <cartella> [--bpm 60,80,100] [--json report.json]

# test con riprese sintetiche generate al volo (circa un minuto)
uv run --script tests/audio/test_analizza_suona.py
```

WAV mono, PCM 16 bit o float, qualsiasi frequenza di campionamento. JSON:
`{"bpm": 60, "notes": [{"midi": 64, "time": 0.1}, ...], "peak": 0.5}` con `time` assoluto in secondi
e `peak` misurato prima della conversione. Esito: `0` nessuna violazione, `1` violazioni, `2` file
mancanti o illeggibili.

## Cosa controlla

Lo spartito è scritto nello script, indipendente dal manifest: altezze (`ODE_NOMI`, un test
verifica che coincidano con `js/music.js`) e durate in battiti (`ODE_DURATE`: frasi 1, 2 e 4 con
dodici semiminime, poi 1,5 + 0,5 + 2; frase 3 `1 1 1 1 1 ½ ½ 1 1 1 ½ ½ 1 1 1 1 2`). L'audio si confronta con le altezze dello spartito e con i tempi
del manifest, quindi un audio sbagliato viene trovato anche con un manifest corretto, e un manifest
sbagliato anche con un audio corretto.

Limiti oggettivi (ogni superamento è una violazione, soglie in `LIMITI`):

- manifest: 62 note uguali allo spartito, tempi crescenti, `bpm` uguale al nome del file;
- attacchi rilevati dall'audio (spectral flux): ogni nota ha il suo attacco, compreso il primo e
  le note ribattute (Mi Mi, Do Do...); scarto oltre 30 ms dall'allineamento comune, sfasamento
  comune oltre 50 ms, attacchi in più;
- altezza della nota che entra (energia spettrale nuova rispetto ai 80 ms prima): oltre 50 cent
  dallo spartito è nota sbagliata, ottave comprese;
- note quasi mute (20 dB sotto la mediana), silenzi interni sotto -45 dB per più di 150 ms, suono
  prima del primo attacco, coda sotto 0,25 s, fine troncata con click;
- saturazione: 3 campioni consecutivi a fondo scala, campioni float oltre 1, true peak oltre
  0 dBTP, `peak` del manifest oltre 1, render quasi muto (sotto -50 LUFS);
- ritmo contro lo spartito: per ogni ripresa l'intervallo fra due attacchi, convertito in
  battiti col BPM del file, deve valere la durata dello spartito (manifest entro 0,02 battiti,
  attacchi rilevati nell'audio entro 0,06). Così un errore uguale a tutte le velocità (per esempio
  1,5 + 0,5 suonati 1 + 1) o un BPM sbagliato viene trovato anche se le riprese sono coerenti fra loro;
- scala dei tempi fra i BPM: gli stessi intervalli devono coincidere anche fra le riprese.

Numeri indicativi (stampati, mai causa di errore): LUFS integrati (ITU BS.1770 con pyloudnorm) e
differenza fra BPM, dispersione e escursione dei picchi d'attacco, fattore di cresta, intonazione
media in cent, silenzio iniziale e coda, coerenza fra `peak` del manifest e picco del WAV. Non
c'è nessun voto di qualità: il giudizio musicale resta all'ascolto di Raul.

## Limiti noti

- Le soglie sono tarate su riprese sintetiche simili a un pianoforte. Sui render veri del
  pianoforte (prova del 14/12/2026) tutto rientra con margine: attacchi entro 5 ms dallo
  sfasamento comune (+16 ms), altezze entro 13 cent, ritmo entro 0,011 battiti, nessun silenzio.
  Un esito pulito non vuol dire che il suono sia bello.
- Un errore d'ottava verso l'alto su una nota ribattuta, mentre la precedente risuona ancora, non
  viene trovato in modo affidabile (le due altezze condividono le stesse parziali pari).
- Una nota che si spegne prima della successiva lasciando più di 150 ms sotto -45 dB conta come
  silenzio interno: a 60 BPM un suono molto corto viene segnalato.
- L'analisi è monofonica: funziona per la melodia sola, non con base o accordi sotto.
- Se un attacco nell'audio si sposta di più di 120 ms (o di metà intervallo), non viene abbinato:
  il report lo mostra come attacco mancante più attacco in più, non come errore di ritmo.
- Il ritmo è quello semplificato dell'app (una durata per attacco, nessuna pausa): se l'app cambia
  arrangiamento, `ODE_DURATE` va aggiornato a mano.
