# Dieci dita

Un gioco nel browser per imparare a scrivere con dieci dita suonando un pianoforte. Ogni tasto giusto suona la
nota successiva di un brano vero: se sbagli la musica aspetta, se ti fermi aspetta anche lei.

*A browser game to learn touch typing by playing real melodies on a sampled piano. Italian interface and texts.*

## Come si gioca

Apri **Suona** (`suona.html`). Alla prima visita un'animazione di quindici secondi, «Guarda come si fa», mostra l'idea con
la tastiera e le mani del gioco: con un dito solo si cerca ogni tasto e si sbaglia, con dieci dita si suona a tempo. Poi una guida di tre
schede spiega dove appoggiare le dita. Scegli un brano e scrivi il testo che scorre sul leggio: ogni carattere,
Spazio compreso, è una nota. Ogni lettera ha il colore del dito che la deve premere. Nello stesso riquadro, sotto lo
spartito, due mani in 3D suonano la tastiera con te: guardi lo schermo, non le tue mani.

- **Percorso**: in cima al catalogo 18 tappe in ordine. Si parte da «Passi di casa» (F J D K), poi undici studi brevi
  aggiungono due lettere alla volta (prima in sequenze, poi in parole vere fatte solo delle lettere già imparate), con
  una canzone di ripasso dopo ogni gruppo. Una tappa è fatta con un giro intero preciso e regolare; tutto resta aperto
  e il gioco consiglia la tappa successiva.
- **Brani**: oltre al percorso, un catalogo con filtri per genere (classica, pop, elettronica, popolare italiana).
  Ogni scheda dice quali tasti servono (livello 1-7) e quanto è veloce il brano in parole al minuto. Ci sono estratti e
  versioni complete (Inno alla gioia, Per Elisa, Fra Martino a canone, Brilla brilla, il Minuetto in Sol di Petzold),
  canzoni napoletane, Grieg, Offenbach, Rossini e brani originali pop ed elettronici. Ogni genere ha il suo palco.
- **Tastiera**: forma fisica a scelta (60%, 65%, 75% come la NuPhy Air75 V3, TKL, 96%, 100%; ANSI o ISO) e
  disposizione italiana o US International, proposta dal gioco in base ai tasti che premi.
- **Tempo**: con «Segue te» (predefinito) all'inizio conta solo prendere le lettere giuste. Il brano parte da un
  tempo consigliato, calcolato dalla densità delle note, e poi segue la tua velocità: se trovi la lettera prima del
  tempo scritto accelera, se ti fermi ti aspetta, gli errori non fanno mai accelerare. Con «Tempo fisso» scegli tu
  una percentuale del brano. L'ascolto suona il brano al suo tempo vero, oppure al tuo.
- **Mani 3D**: in modalità «Specchio» premono insieme a te e prima di ogni nota il dito giusto si prepara sul tasto;
  in «Avanti di una nota» ti mostrano il gesto prima che tocchi a te. Inquadratura, stile (Sagoma, piene, lettere
  sopra le mani), opacità, tono della pelle, smalto, peli e corporatura si scelgono nel pannello «Mani». Senza WebGL,
  con il movimento ridotto o su un computer lento il gioco torna da solo alla tastiera piatta.
- **Scorrimento a tempo** (interruttore): lo spartito scorre verso una linea al centro e un cerchio si stringe sulla
  nota fino al momento di premere; un segno tratteggiato porta dalla nota al tasto. Le lettere stanno a passo
  regolare, con la durata in una barretta sotto ciascuna; Spazio e respiri hanno un segno proprio. Se sei in ritardo,
  lo scorrimento ti aspetta. Puoi trascinare la striscia per tornare a un passaggio.
- **Modalità pianista** (interruttore, spenta di default): più fedele allo spartito, con le lettere distanziate
  secondo la durata. Sulle note lunghe il suono dura finché tieni premuto. È un traguardo a parte («completato da
  pianista»), che non tocca precisione e tempo. Quando scrivi davvero, premi e rilascia: tenere premuto un tasto non
  produce mai note in più.
- **Consigli del maestro** (interruttore): una nota a margine alla volta, scelta dagli errori del giro: tornare su F e
  J, il Maiusc con l'altra mano, il dito che si allunga e torna, prima la precisione e poi la velocità, la postura.
- **Testo della canzone** (interruttore): per i brani con un testo di pubblico dominio scrivi le parole vere; la prima
  lettera di ogni sillaba suona la sua nota.
- **Fine del giro**: un verdetto in una frase e un pulsante con il passo successivo, poi precisione, tempo raggiunto,
  lettera più difficile. Prima la precisione, poi la velocità: sotto il 95% il gioco propone un ripasso sulla stessa
  melodia con parole piene della lettera sbagliata, sopra propone di salire di tempo. Ogni tanto una curiosità con la
  sua fonte, e un confronto onesto con la velocità media in uno studio su 168.000 persone. I progressi restano nel
  tuo browser.

Apri **Scorciatoie** (`scorciatoie.html`) per le scorciatoie da tastiera, suonate come accordi: Ctrl, Maiusc e Alt sono
il basso tenuto, l'ultimo tasto fa suonare l'accordo. 43 combinazioni in 6 livelli, per PC e Mac, dalle più utili
(copia, incolla, annulla, selezione) a quelle da conoscere per non premerle per sbaglio. Quelle sicure si provano dal
vivo in un campo di testo; quelle che aprono o chiudono schede, finestre e programmi (Ctrl+W, Alt+F4, cmd+Q…) si
suonano solo sulla tastiera disegnata, perché una pagina web non può fermarle.

Nel codice ci sono anche due prove precedenti, non pubblicate online: `index.html` (lezioni a tappe) e `lab.html`
(laboratorio). `mani3d.html` è la pagina di prova delle mani 3D.

Si può provare online su <https://diecidita.raulgatto.com>.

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
node tests/e2e-suona3d.mjs          # Suona con le mani 3D
node tests/e2e-mani3d.mjs           # pagina di prova delle mani 3D
node tests/e2e-intro.mjs            # animazione «Guarda come si fa»
node tests/e2e-aspetto.mjs          # aspetto delle mani 3D (peli, dita colorate)
node tests/scorciatoie-e2e.mjs      # scorciatoie da tastiera
node tests/export-intro.mjs /tmp/x  # esporta l'animazione in video (fuori dal repository)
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
- Font: Bodoni Moda, Atkinson Hyperlegible Next, Fredoka e Chakra Petch, SIL Open Font License 1.1 (`fonts/`).
- Mani 3D: modelli «generic-hand» di [WebXR Input Profiles](https://github.com/immersive-web/webxr-input-profiles),
  licenza MIT, Copyright 2019 Amazon (`assets/mani/`). Motore 3D: [three.js](https://threejs.org) r187, licenza MIT
  (`vendor/three/`).
- `vendor/smplr.mjs`: [smplr](https://github.com/danigb/smplr), licenza MIT.
- Testi veri delle canzoni (modalità «testo della canzone»), solo di pubblico dominio e con la fonte nel dato
  (`lyrics.source` in `js/suona/songs.js`): «Fra' Martino campanaro», testo tradizionale anonimo, dalla
  [Teca digitale del CAI](https://tecadigitale.cai.it/musica/ricerca_dettaglio.php?id=192194&tipo=partitura),
  con il titolo attestato già nel 1930; «The Star» (*Twinkle, Twinkle, Little Star*) di Jane Taylor, *Rhymes for the Nursery*
  (1806), da [Wikisource](https://en.wikisource.org/wiki/Rhymes_for_the_Nursery/The_Star); «Santa Lucia», testo
  italiano di Enrico Cossovich (1822-1911) sulla musica di Teodoro Cottrau (1827-1879), verificato sulla
  [stampa di G. Braga](https://commons.wikimedia.org/wiki/File:Santa_Lucia_(IA_b10277377).pdf); ritornello di
  «Funiculì funiculà» di Peppino Turco (1846-1903) e Luigi Denza (1846-1922), nella grafia della
  [prima edizione Ricordi](https://commons.wikimedia.org/wiki/File:Funicul%C3%AC_Funicul%C3%A0_original_sheet_music.pdf).
  Gli altri brani usano parole scritte per il gioco.
- Melodie di pubblico dominio trascritte per il gioco: oltre a quelle già citate, Grieg («Nell'antro del re della
  montagna», 1875), Offenbach (Can-can dal *Galop infernal*, 1858), Rossini (finale del *Guglielmo Tell*, 1829).
  «'O sole mio» non c'è: il Tribunale di Torino (2002) ha riconosciuto coautore della musica Alfredo Mazzucchi, morto
  nel 1972, quindi la melodia è protetta fino al 2042. «Viale di neon», «Quattro quarti» e «Otto bit» sono originali.
- Velocità di riferimento per il tempo consigliato (`js/suona/metrics.js`): V. Dhakal, A. M. Feit, P. O. Kristensson,
  A. Oulasvirta, «Observations on Typing from 136 Million Keystrokes», CHI 2018,
  [doi:10.1145/3173574.3174220](https://doi.org/10.1145/3173574.3174220).
- Tempo di Beethoven per l'Inno alla gioia (minima = 80): M. Noorduin, «The metronome marks for Beethoven's Ninth
  Symphony in context», *Early Music* 49 (2021), [doi:10.1093/em/caab005](https://doi.org/10.1093/em/caab005).
