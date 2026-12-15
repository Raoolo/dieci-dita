# Dieci dita

Un gioco nel browser per imparare a scrivere con dieci dita suonando un pianoforte. Ogni tasto giusto suona la
nota successiva di un brano vero: se sbagli la musica aspetta, se ti fermi aspetta anche lei.

*A browser game to learn touch typing by playing real melodies on a sampled piano. Italian interface and texts.*

## Come si gioca

Apri **Suona** (`suona.html`). Al primo accesso una guida di tre schede spiega dove appoggiare le dita. Poi scegli
un brano e scrivi il testo che scorre sotto il pentagramma: ogni carattere, Spazio compreso, è una nota. Ogni lettera
ha il colore del dito che la deve premere, e sotto la lettera da premere vedi la mano con quel dito evidenziato.

- **Brani**: tredici, dal livello 1 (solo F, J, D, K e Spazio) al 7 (cifre e tutta la tastiera). Ci sono estratti
  brevi e versioni complete: Inno alla gioia, Per Elisa (prima parte), Fra Martino a canone, Brilla brilla, il
  Minuetto in Sol di Petzold, più tre brani originali pop ed elettronici. I livelli 6 e 7 allenano maiuscole (con
  Maiusc della mano opposta), punteggiatura, lettere accentate e cifre.
- **Tastiera**: italiana o US International, si sceglie in alto. Su US gli accenti si scrivono con il tasto morto.
- **Tempo**: parte dal tempo del brano. Puoi scendere al 75% o al 50%, oppure scegliere un valore da 40 a 200
  battiti al minuto (BPM).
- **Scorrimento a tempo** (interruttore): lo spartito scorre verso una linea al centro, sopra le mani, e un cerchio si
  stringe sulla nota fino al momento di premere. Le lettere sono distanziate secondo la durata della nota, con una
  barretta lunga quanto la nota: un passaggio veloce si vede fitto. Se sei in ritardo, lo scorrimento ti aspetta.
- **Modalità pianista** (interruttore, spenta di default): sulle note lunghe il suono dura finché tieni premuto.
  Quando scrivi davvero, premi e rilascia: tenere premuto un tasto non produce mai note in più.
- **Testo della canzone** (interruttore): per i brani con un testo di pubblico dominio (Fra Martino, Twinkle Twinkle
  Little Star) scrivi le parole vere; la prima lettera di ogni sillaba suona la sua nota.
- **Ascolto**: prima di suonare puoi ascoltare il brano o una frase; la tastiera a schermo accende i tasti nel colore
  del dito.
- **Fine del giro**: precisione, tempo raggiunto rispetto al brano, lettera più difficile e il passo consigliato.
  Prima la precisione, poi la velocità: sotto il 95% il gioco propone un ripasso sulla stessa melodia con parole piene
  della lettera sbagliata, sopra propone di salire di tempo. I progressi restano nel tuo browser.

Ci sono anche altre due prove: `index.html` è la prima versione, a lezioni (22 tappe, dalla fila di casa ai testi
liberi), e `lab.html` è un laboratorio con tre modi di unire musica e scrittura. Aggiungendo `?prova=1`
all'indirizzo si aprono tutte le lezioni e tutti i passi, senza salvare niente.

Si può provare online su <https://dieci-dita.raulgatto.com>.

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
- Testi veri delle canzoni (modalità «testo della canzone»), solo di pubblico dominio e con la fonte nel dato
  (`lyrics.source` in `js/suona/songs.js`): «Fra' Martino campanaro», testo tradizionale anonimo, dalla
  [Teca digitale del CAI](https://tecadigitale.cai.it/musica/ricerca_dettaglio.php?id=192194&tipo=partitura),
  con il titolo attestato già nel 1930; «The Star» (*Twinkle, Twinkle, Little Star*) di Jane Taylor, *Rhymes for the Nursery*
  (1806), da [Wikisource](https://en.wikisource.org/wiki/Rhymes_for_the_Nursery/The_Star). Gli altri brani usano
  parole scritte per il gioco.
- Tempo di Beethoven per l'Inno alla gioia (minima = 80): M. Noorduin, «The metronome marks for Beethoven's Ninth
  Symphony in context», *Early Music* 49 (2021), [doi:10.1093/em/caab005](https://doi.org/10.1093/em/caab005).
