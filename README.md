# Dieci dita

Un gioco nel browser per imparare a scrivere con dieci dita suonando un pianoforte. Ogni tasto giusto suona la
nota successiva di un brano vero: se sbagli la musica aspetta, se ti fermi aspetta anche lei.

*A browser game to learn touch typing by playing real melodies on a sampled piano. Italian interface and texts.*

## Come si gioca

Apri **Suona** (`suona.html`), scegli un brano e scrivi il testo che compare sotto il pentagramma. Ogni lettera, e
anche lo Spazio, è una nota. Sotto la lettera da premere vedi la mano e il dito da usare, dello stesso colore del
tasto sulla tastiera disegnata.

- **Brani**: sette, dal più facile (solo F, J, D, K e Spazio) a un pezzo elettronico che usa tutta la tastiera.
  Inno alla gioia, Fra Martino, Brilla brilla e un estratto di Per Elisa sono di pubblico dominio; gli altri sono
  melodie originali scritte per il gioco.
- **Tempo**: ogni brano ha un tempo di riferimento in battiti al minuto (BPM). Puoi ascoltare l'esempio a 60, 80,
  100 BPM, al tempo del brano o a un valore tuo da 40 a 200.
- **Guida del ritmo**: facoltativa. Un segno sotto la lettera si riempie quando arriva il momento della nota
  successiva, secondo le durate scritte. Non suona niente da solo e non ti penalizza se esiti.
- **Frasi**: puoi suonare il brano intero o una frase sola, e rifarla quante volte vuoi.
- **Giro mirato**: alla fine il gioco ti dice su quale lettera hai sbagliato di più e ti propone lo stesso brano con
  parole piene di quella lettera.

Ci sono anche altre due prove: `index.html` è la prima versione, a lezioni (22 tappe, dalla fila di casa ai testi
liberi), e `lab.html` è un laboratorio con tre modi di unire musica e scrittura. Aggiungendo `?prova=1`
all'indirizzo si aprono tutte le lezioni e tutti i passi, senza salvare niente.

## Avviarlo

Serve solo un server di file statici, per esempio:

```bash
python3 -m http.server 8800
```

poi apri <http://localhost:8800/suona.html>. Da `file://` il pianoforte di Suona resta muto, perché il browser non
lascia leggere i campioni audio. Non c'è build e non ci sono dipendenze da installare.

I progressi della prima versione restano nel `localStorage` del tuo browser. Il gioco non manda dati da nessuna
parte. La sola eccezione è la modalità «band» della prima versione, che al primo uso scarica gli strumenti da
internet.

## Test

```bash
node --test tests/*.test.mjs        # logica: spartiti, brani, sessioni, giro mirato
node tests/e2e-suona.mjs            # Suona in un browser vero (serve Playwright con Chromium)
node tests/e2e-lab.mjs              # laboratorio
node tests/e2e-prova.mjs            # versione di prova
uv run --script tests/audio/test_analizza_suona.py   # analisi audio in Python
```

I test nel browser cercano Playwright e Chromium dove indicano le variabili `PW_MODULE` e `PW_CHROME`
(vedi l'intestazione di `tests/e2e.mjs`). Con `AUDIO_DIR=/tmp/x node tests/e2e-suona.mjs` il test esporta
l'anteprima registrata in WAV, che `tests/audio/analizza_suona.py` confronta con lo spartito: note, attacchi,
ritmo, volume e saturazione.

## Crediti e licenze

Il codice è sotto licenza MIT (vedi `LICENSE`). Il resto ha licenze proprie:

- Pianoforte: [Salamander Grand Piano](https://github.com/Tonejs/audio) (Yamaha C5) registrato da Alexander Holm,
  licenza [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). Dettagli in `samples/README.md`.
- Font: Bodoni Moda e Atkinson Hyperlegible Next, SIL Open Font License 1.1 (`fonts/`).
- `vendor/smplr.mjs`: [smplr](https://github.com/danigb/smplr), licenza MIT.
- Tempo di Beethoven per l'Inno alla gioia (minima = 80): M. Noorduin, «The metronome marks for Beethoven's Ninth
  Symphony in context», *Early Music* 49 (2021), [doi:10.1093/em/caab005](https://doi.org/10.1093/em/caab005).
