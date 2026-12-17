/* Scorciatoie da tastiera: solo dati, richiedibili da Node. Fonti delle combinazioni: Chrome
 * https://support.google.com/chrome/answer/157179?hl=it , Windows https://support.microsoft.com/it-it/windows/scelte-rapide-da-tastiera-in-windows-dcc61a57-8ff0-cffe-9796-cb9706c75eec ,
 * Mac https://support.apple.com/it-it/102650 . Tasti che una pagina non può fermare: elenco dei comandi riservati di
 * Chromium (chrome/browser/ui/accelerator_table.cc) e tasti reserved="true" di Firefox (browser/base/content/browser-sets.inc).
 *
 * Testi (does, where, tip, warn, task e l'intro dei livelli): una stringa, o { pc, mac } se cambiano col sistema (letti con
 * textFor in core.js). Una scorciatoia: { id, label, level, does, where, tip, combo: { pc, mac } (ognuna { mods, key } o null se non esiste
 * su quel sistema), alt: { pc: [...], mac: [...] } varianti accettate, practice, risk, warn?, remedy?, setup? }.
 *  - mods: nomi di KeyboardEvent ('Control', 'Alt', 'Shift', 'Meta'); key: lettera minuscola, cifra, segno o nome
 *    (`ArrowLeft`, `Home`, `End`, `Backspace`, `Tab`, `Escape`, `F4`, `Space`).
 *  - practice: 'field' = dal vivo nel campo di prova, il browser fa davvero l'azione; 'live' = dal vivo, la pagina la
 *    riceve e la ferma (preventDefault); 'sim' = solo sulla tastiera disegnata, mai chiesta sulla tastiera vera.
 *  - setup (solo field/live): testo del campo, selezione [inizio, fine] e, facoltativi:
 *    prep 'type:<testo>' scrive col comando del browser (si può annullare), 'mark:<testo>' scrive e lo lascia
 *    selezionato (evidenziato), 'typeUndo:<testo>' scrive e annulla (si può ripetere);
 *    want = la parola che dovrebbe arrivare incollando (se negli appunti c'è altro, il gioco lo dice);
 *    then = dopo il passo giusto il cursore va in `at` e si rimette la parola tagliata con Incolla (facoltativo);
 *    after = id del passo che, appena fatto nello stesso campo, lascia il campo pronto (Ripeti dopo Annulla: la
 *    cronologia del campo resta quella); alone = consegna quando il campo si prepara da capo (il gioco fa e annulla).
 * Nessuna combinazione PC usa Ctrl+Alt: su Windows AltGr arriva come Ctrl+Alt (@ # [ ] sulla tastiera italiana).
 */
(function (root) {
  'use strict';
  const C = (...mods) => (key) => ({ mods, key });
  const ctrl = C('Control'), cmd = C('Meta'), shift = C('Shift'), alt = C('Alt'), none = C();
  const ctrlShift = C('Control', 'Shift'), cmdShift = C('Meta', 'Shift'), optShift = C('Alt', 'Shift');
  const win = C('Meta'), winShift = C('Meta', 'Shift'), cmdOpt = C('Meta', 'Alt');

  const T1 = 'Il mare è calmo stasera.';
  const T2 = 'Scrivere con dieci dita è come suonare il pianoforte.';
  const T3 = 'Prova qui le scorciatoie del browser: la pagina le ferma prima che agiscano.';

  const LEVELS = [
    { id: 'testo', n: 1, title: 'Il testo: le basi', short: 'Copia, incolla, annulla', practice: 'field', stage: 'classica',
      intro: 'Le sette scorciatoie che si usano di più, in qualsiasi programma. Le provi davvero, in un campo di testo.' },
    { id: 'muoversi', n: 2, title: 'Muoversi nel testo', short: 'Frecce, parole, righe', practice: 'field', stage: 'classica',
      intro: 'Spostarsi e selezionare senza mouse: una parola alla volta, fino a inizio o fine riga, tutto il testo.' },
    { id: 'browser', n: 3, title: 'Nel browser', short: 'Cerca, salva, zoom', practice: 'live', stage: 'elettronica',
      intro: 'Le scorciatoie del browser che non fanno danni. Le premi davvero: la pagina le ferma e ti dice cosa avrebbero fatto.' },
    { id: 'schede', n: 4, title: 'Schede e finestre', short: 'Nuova scheda, cambia scheda', practice: 'sim', stage: 'elettronica',
      intro: 'Queste aprono, spostano o ricaricano le schede: una pagina non può fermarle. Le suoni sulla tastiera disegnata.' },
    { id: 'sistema', n: 5, title: 'Il sistema', short: 'Finestre, appunti, schermate', practice: 'sim', stage: 'pop',
      intro: { pc: 'Le scorciatoie del sistema operativo arrivano prima del browser. Queste sono di Windows: su Linux cambiano da un ambiente all’altro. Le provi sulla tastiera disegnata.',
        mac: 'Le scorciatoie del sistema operativo arrivano prima del browser. Le provi sulla tastiera disegnata.' } },
    { id: 'attenzione', n: 6, title: 'Attenzione', short: 'Chiudono: mai per sbaglio', practice: 'sim', stage: 'popolare',
      intro: 'Chiudono una scheda, una finestra o un programma. Impari dove stanno per non premerle per sbaglio, e come rimediare.' },
  ];

  const SHORTCUTS = [
    // ---------- 1. Il testo: le basi (dal vivo nel campo) ----------
    { id: 'seleziona-tutto', label: 'Seleziona tutto', level: 'testo', practice: 'field', risk: 'low',
      combo: { pc: ctrl('a'), mac: cmd('a') }, task: 'Seleziona tutto il testo del campo.',
      does: 'Seleziona tutto il testo, o tutti gli elementi, dove ti trovi.', where: 'Prima di copiare o cancellare un testo intero.',
      tip: { pc: 'La A la tiene l’anulare: il mignolo è già su Ctrl.', mac: 'Pollice sinistro su cmd, mignolo sulla A: la mano resta ferma.' }, setup: { text: T1, sel: [0, 0] } },
    { id: 'copia', label: 'Copia', level: 'testo', practice: 'field', risk: 'low',
      combo: { pc: ctrl('c'), mac: cmd('c') }, task: 'Copia la parola selezionata, «mare».',
      does: 'Mette una copia della selezione negli appunti; il testo resta dov’è.', where: 'Ogni volta che vuoi riusare un testo, un file o un indirizzo in un altro punto.',
      tip: { pc: 'Prima il basso: Ctrl giù col mignolo, poi la C col medio. Non serve schiacciarli insieme.',
        mac: 'Prima il basso: cmd giù col pollice, poi la C col medio. Non serve schiacciarli insieme.' }, setup: { text: T1, sel: [3, 7] } },
    { id: 'incolla', label: 'Incolla', level: 'testo', practice: 'field', risk: 'low',
      combo: { pc: ctrl('v'), mac: cmd('v') }, task: 'Nella frase c’è un buco, «___», già selezionato. Incollaci la parola che hai copiato.',
      does: 'Inserisce il contenuto degli appunti dove sta il cursore.', where: 'Subito dopo Copia o Taglia.',
      tip: 'C e V stanno vicine: copi col medio, incolli con l’indice.', setup: { text: 'Il ___ è calmo stasera.', sel: [3, 6], want: 'mare' } },
    { id: 'taglia', label: 'Taglia', level: 'testo', practice: 'field', risk: 'low',
      combo: { pc: ctrl('x'), mac: cmd('x') }, task: 'In fondo alla frase «calmo» è fuori posto ed è già selezionata. Tagliala, poi la rimetti al posto giusto.',
      does: 'Toglie la selezione e la mette negli appunti, pronta da incollare altrove.', where: 'Quando vuoi spostare un pezzo di testo.',
      tip: { pc: 'X è la forbice: anulare sulla X, mignolo fermo su Ctrl.', mac: 'X è la forbice: anulare sulla X, pollice fermo su cmd.' }, setup: { text: 'Il mare è stasera calmo.', sel: [17, 23], then: { at: 9, word: 'calmo', after: 'è' } } },
    { id: 'annulla', label: 'Annulla', level: 'testo', practice: 'field', risk: 'low',
      combo: { pc: ctrl('z'), mac: cmd('z') }, task: 'Il gioco ha appena aggiunto in fondo «Domani piove.», evidenziato. Annulla questa modifica.',
      does: 'Torna indietro di un passo. Ripetuta, torna indietro di più passi.', where: 'Dopo un errore, prima di rifare a mano.',
      tip: { pc: 'La Z è sotto la A: anulare, e il mignolo resta su Ctrl.', mac: 'La Z è sotto la A: mignolo, e il pollice resta su cmd.' }, setup: { text: T1, sel: [T1.length, T1.length], prep: 'mark: Domani piove.' } },
    { id: 'ripeti', label: 'Ripeti', level: 'testo', practice: 'field', risk: 'low',
      combo: { pc: ctrl('y'), mac: cmdShift('z') }, alt: { pc: [ctrlShift('z')] }, task: 'Hai appena annullato «Domani piove.». Rimettilo dov’era.',
      does: 'Rifà quello che hai appena annullato.', where: 'Quando hai annullato un passo di troppo.',
      tip: { pc: 'C’è anche Ctrl + Maiusc + Z: è Annulla con un tasto in più.', mac: 'È Annulla con un tasto in più: cmd + maiusc + Z.' }, setup: { text: T1, sel: [T1.length, T1.length], prep: 'typeUndo: Domani piove.', after: 'annulla',
        alone: 'Il gioco ha scritto «Domani piove.» e l’ha subito annullato. Rimettilo dov’era.' } },
    { id: 'cancella-parola', label: 'Cancella una parola', level: 'testo', practice: 'field', risk: 'low',
      combo: { pc: ctrl('Backspace'), mac: C('Alt')('Backspace') }, task: 'Il cursore è dopo «stasera»: cancella tutta la parola in un colpo solo.',
      does: 'Cancella la parola intera prima del cursore, non una lettera sola.', where: 'Quando sbagli una parola mentre scrivi.',
      tip: 'Il Backspace lo prende il mignolo destro: le due mani suonano insieme.', setup: { text: T1, sel: [T1.length - 1, T1.length - 1] } },

    // ---------- 2. Muoversi nel testo (dal vivo nel campo) ----------
    { id: 'parola-dopo', label: 'Parola successiva', level: 'muoversi', practice: 'field', risk: 'low',
      combo: { pc: ctrl('ArrowRight'), mac: C('Alt')('ArrowRight') }, task: 'Salta avanti di una parola, senza scorrere lettera per lettera.',
      does: { pc: 'Sposta il cursore di una parola in avanti: su Windows all’inizio della parola successiva.', mac: 'Sposta il cursore in avanti fino alla fine della parola.' }, where: 'Quando devi correggere una parola più avanti, senza mouse.',
      tip: { pc: 'La freccia la tiene l’anulare destro; la sinistra resta su Ctrl.', mac: 'La freccia la tiene l’anulare destro; la sinistra resta su option.' }, setup: { text: T2, sel: [0, 0] } },
    { id: 'parola-prima', label: 'Parola precedente', level: 'muoversi', practice: 'field', risk: 'low',
      combo: { pc: ctrl('ArrowLeft'), mac: C('Alt')('ArrowLeft') }, task: 'Torna indietro di una parola.',
      does: 'Sposta il cursore di una parola intera all’indietro.', where: 'Quando vuoi tornare su una parola appena scritta.',
      tip: 'Freccia sinistra con l’indice destro.', setup: { text: T2, sel: [T2.length - 1, T2.length - 1] } },
    { id: 'fine-riga', label: 'Fine della riga', level: 'muoversi', practice: 'field', risk: 'low',
      combo: { pc: none('End'), mac: cmd('ArrowRight') }, task: 'Porta il cursore in fondo alla riga.',
      does: 'Porta il cursore alla fine della riga.', where: 'Quando vuoi aggiungere qualcosa in fondo a una frase.',
      tip: { pc: 'Fine sta sopra le frecce: un tasto solo, col medio destro.', mac: 'Pollice sinistro su cmd, freccia destra con l’anulare destro.' }, setup: { text: T2, sel: [8, 8] } },
    { id: 'inizio-riga', label: 'Inizio della riga', level: 'muoversi', practice: 'field', risk: 'low',
      combo: { pc: none('Home'), mac: cmd('ArrowLeft') }, task: 'Porta il cursore all’inizio della riga.',
      does: 'Porta il cursore all’inizio della riga.', where: 'Quando devi correggere la prima parola della riga.',
      tip: { pc: 'Home è sopra Fine: il medio sale di un tasto.', mac: 'Pollice sinistro su cmd, freccia sinistra con l’indice destro.' }, setup: { text: T2, sel: [20, 20] } },
    { id: 'seleziona-lettera', label: 'Seleziona una lettera', level: 'muoversi', practice: 'field', risk: 'low',
      combo: { pc: shift('ArrowRight'), mac: shift('ArrowRight') }, task: 'Seleziona la lettera dopo il cursore.',
      does: 'Allarga la selezione di un carattere.', where: 'Quando ti serve solo un pezzo di parola, lettera per lettera.',
      tip: 'Maiusc col mignolo sinistro, la freccia con la destra.', setup: { text: T2, sel: [0, 0] } },
    { id: 'seleziona-parola', label: 'Seleziona una parola', level: 'muoversi', practice: 'field', risk: 'low',
      combo: { pc: ctrlShift('ArrowRight'), mac: optShift('ArrowRight') }, task: 'Seleziona la parola dopo il cursore.',
      does: 'Allarga la selezione di una parola intera.', where: 'Quando vuoi copiare o cancellare parole intere.',
      tip: { pc: 'Accordo a tre: mignolo su Ctrl, anulare su Maiusc, poi la freccia.', mac: 'Accordo a tre: anulare su option, mignolo su maiusc, poi la freccia.' }, setup: { text: T2, sel: [0, 0] } },
    { id: 'seleziona-fine', label: 'Seleziona fino a fine riga', level: 'muoversi', practice: 'field', risk: 'low',
      combo: { pc: shift('End'), mac: cmdShift('ArrowRight') }, task: 'Seleziona dal cursore fino alla fine della riga.',
      does: 'Seleziona tutto quello che c’è tra il cursore e la fine della riga.', where: 'Quando vuoi riscrivere la fine di una frase.',
      tip: { pc: 'Il basso è Maiusc: tienilo giù finché non suona Fine.', mac: 'Il basso è cmd + maiusc: tienili giù finché non suona la freccia.' }, setup: { text: T2, sel: [9, 9] } },
    { id: 'inizio-testo', label: 'Inizio del testo', level: 'muoversi', practice: 'field', risk: 'low',
      combo: { pc: ctrl('Home'), mac: cmd('ArrowUp') }, task: 'Torna all’inizio di tutto il testo.',
      does: 'Porta il cursore all’inizio del documento.', where: 'Nei testi lunghi, quando vuoi tornare in cima.',
      tip: { pc: 'È Home con il basso di Ctrl: dalla riga passi a tutto il testo.', mac: 'Pollice su cmd e freccia su: dalla riga passi a tutto il testo.' }, setup: { text: T2 + '\n' + T1, sel: [T2.length + 5, T2.length + 5] } },
    { id: 'fine-testo', label: 'Fine del testo', level: 'muoversi', practice: 'field', risk: 'low',
      combo: { pc: ctrl('End'), mac: cmd('ArrowDown') }, task: 'Vai in fondo a tutto il testo.',
      does: 'Porta il cursore alla fine del documento.', where: 'Quando vuoi continuare a scrivere in fondo.',
      tip: { pc: 'Stesso accordo di Inizio del testo, un tasto più in basso.', mac: 'Stesso accordo di Inizio del testo, con la freccia giù.' }, setup: { text: T2 + '\n' + T1, sel: [4, 4] } },

    // ---------- 3. Nel browser (dal vivo, la pagina le ferma) ----------
    { id: 'cerca', label: 'Cerca nella pagina', level: 'browser', practice: 'live', risk: 'low', combo: { pc: ctrl('f'), mac: cmd('f') },
      does: 'Apre la ricerca: scrivi una parola e il browser la evidenzia nella pagina.', where: 'Nelle pagine lunghe, nei documenti e nei manuali.',
      stopped: 'il browser avrebbe aperto la casella di ricerca', tip: 'F è sotto l’indice sinistro: è la più facile del livello.', setup: { text: T3, sel: [0, 0] } },
    { id: 'salva', label: 'Salva', level: 'browser', practice: 'live', risk: 'low', combo: { pc: ctrl('s'), mac: cmd('s') },
      does: 'Salva il documento. Nel browser salva la pagina sul computer.', where: 'In ogni programma, spesso: salvare non costa niente.',
      stopped: 'il browser avrebbe chiesto dove salvare la pagina', tip: 'S con l’anulare: tienila a mente, la userai più di tutte.', setup: { text: T3, sel: [0, 0] } },
    { id: 'stampa', label: 'Stampa', level: 'browser', practice: 'live', risk: 'low', combo: { pc: ctrl('p'), mac: cmd('p') },
      does: 'Apre la finestra di stampa (anche per salvare in PDF).', where: 'Quando vuoi stampare una pagina o farne un PDF.',
      stopped: 'il browser avrebbe aperto la finestra di stampa', tip: 'La P è lontana: per una volta va bene usare la mano destra.', setup: { text: T3, sel: [0, 0] } },
    { id: 'preferiti', label: 'Aggiungi ai preferiti', level: 'browser', practice: 'live', risk: 'low', combo: { pc: ctrl('d'), mac: cmd('d') },
      does: 'Salva la pagina tra i preferiti del browser.', where: 'Quando una pagina ti servirà ancora.',
      stopped: 'il browser avrebbe aggiunto la pagina ai preferiti', tip: 'D col medio sinistro, accanto alla F.', setup: { text: T3, sel: [0, 0] } },
    { id: 'indirizzi', label: 'Vai alla barra degli indirizzi', level: 'browser', practice: 'live', risk: 'low', combo: { pc: ctrl('l'), mac: cmd('l') },
      alt: { pc: [alt('d'), none('F6')] },
      does: 'Seleziona l’indirizzo della pagina, pronto da copiare o da riscrivere.', where: 'Quando vuoi copiare un link o cercare qualcosa di nuovo.',
      stopped: 'il browser avrebbe selezionato l’indirizzo in alto', tip: 'L con l’anulare destro: le mani si dividono il lavoro.', setup: { text: T3, sel: [0, 0] } },
    { id: 'zoom-piu', label: 'Ingrandisci', level: 'browser', practice: 'live', risk: 'low', combo: { pc: ctrl('+'), mac: cmd('+') },
      alt: { pc: [ctrl('='), ctrlShift('+'), ctrlShift('=')], mac: [cmd('='), cmdShift('+'), cmdShift('=')] },
      does: 'Ingrandisce testo e immagini della pagina.', where: 'Quando il testo è troppo piccolo da leggere.',
      stopped: 'il browser avrebbe ingrandito la pagina', tip: 'Sulla tastiera italiana il + sta accanto alla È.', setup: { text: T3, sel: [0, 0] } },
    { id: 'zoom-meno', label: 'Rimpicciolisci', level: 'browser', practice: 'live', risk: 'low', combo: { pc: ctrl('-'), mac: cmd('-') },
      does: 'Rimpicciolisce la pagina.', where: 'Quando vuoi vedere una parte più grande della pagina.',
      stopped: 'il browser avrebbe rimpicciolito la pagina', tip: 'Il meno è in basso a destra sulla tastiera italiana.', setup: { text: T3, sel: [0, 0] } },
    { id: 'zoom-normale', label: 'Zoom normale', level: 'browser', practice: 'live', risk: 'low', combo: { pc: ctrl('0'), mac: cmd('0') },
      does: 'Riporta la pagina alla grandezza normale.', where: 'Dopo aver ingrandito o rimpicciolito troppo.',
      stopped: 'il browser avrebbe rimesso lo zoom al 100%', tip: 'Lo zero della fila dei numeri, non del tastierino.', setup: { text: T3, sel: [0, 0] } },

    // ---------- 4. Schede e finestre (solo sulla tastiera disegnata) ----------
    { id: 'nuova-scheda', label: 'Nuova scheda', level: 'schede', practice: 'sim', risk: 'medium', combo: { pc: ctrl('t'), mac: cmd('t') },
      does: 'Apre una scheda vuota del browser.', where: 'Quando vuoi cercare qualcosa senza lasciare la pagina in cui sei.',
      tip: 'T come «tab», scheda: indice sinistro.' },
    { id: 'scheda-dopo', label: 'Scheda successiva', level: 'schede', practice: 'sim', risk: 'medium', combo: { pc: ctrl('Tab'), mac: ctrl('Tab') },
      alt: { mac: [cmdOpt('ArrowRight')] },
      does: 'Passa alla scheda a destra di quella aperta.', where: 'Con molte schede aperte, quando vuoi girarle senza mouse.',
      tip: { pc: 'Mignolo su Ctrl, anulare su Tab.', mac: 'Qui è control, non cmd: mignolo su control, anulare su Tab. Va bene anche cmd + option + →.' } },
    { id: 'scheda-numero', label: 'Vai alla prima scheda', level: 'schede', practice: 'sim', risk: 'medium', combo: { pc: ctrl('1'), mac: cmd('1') },
      does: 'Va alla prima scheda; con 2, 3… 8 alle altre, con 9 all’ultima.', where: 'Quando vuoi tornare subito alla posta o al documento principale.',
      tip: { pc: 'L’1 è sopra la Q: il mignolo è su Ctrl, quindi sale l’anulare.', mac: 'L’1 è sopra la Q: il mignolo sale, il pollice resta su cmd.' } },
    { id: 'riapri-scheda', label: 'Riapri la scheda chiusa', level: 'schede', practice: 'sim', risk: 'low',
      combo: { pc: ctrlShift('t'), mac: cmdShift('t') },
      does: 'Riapre l’ultima scheda chiusa, anche più volte di fila. Riapre anche una finestra chiusa.', where: 'Quando hai chiuso una scheda per sbaglio: è il rimedio.',
      tip: 'È Nuova scheda con Maiusc in più: impara le due insieme.' },
    { id: 'ricarica', label: 'Ricarica la pagina', level: 'schede', practice: 'sim', risk: 'medium', combo: { pc: none('F5'), mac: cmd('r') },
      alt: { pc: [ctrl('r')] }, does: 'Scarica di nuovo la pagina. Quello che hai scritto nei campi può andare perso.',
      where: 'Quando una pagina è bloccata o non si aggiorna.', tip: { pc: 'Va bene anche Ctrl + R.', mac: 'Pollice su cmd, R con l’indice sinistro.' } },
    { id: 'indietro', label: 'Pagina precedente', level: 'schede', practice: 'sim', risk: 'medium', combo: { pc: alt('ArrowLeft'), mac: cmd('ArrowLeft') },
      does: 'Torna alla pagina di prima, come il pulsante Indietro.', where: 'Dopo aver seguito un link.',
      tip: { pc: 'Pollice su Alt, freccia sinistra con l’indice destro.', mac: 'Attenzione: dentro un campo di testo cmd + ← va a inizio riga, fuori torna alla pagina precedente.' } },
    { id: 'nuova-finestra', label: 'Nuova finestra', level: 'schede', practice: 'sim', risk: 'medium', combo: { pc: ctrl('n'), mac: cmd('n') },
      does: 'Apre una finestra nuova del browser.', where: 'Quando vuoi tenere separate due attività.',
      tip: { pc: 'N con l’indice destro: le mani si dividono Ctrl e lettera.', mac: 'N con l’indice destro: le mani si dividono cmd e lettera.' } },

    // ---------- 5. Il sistema (solo sulla tastiera disegnata) ----------
    { id: 'alt-tab', label: 'Passa tra le finestre', level: 'sistema', practice: 'sim', risk: 'medium', combo: { pc: alt('Tab'), mac: null },
      does: 'Su Windows passa all’ultima finestra usata. Tenendo Alt e premendo Tab più volte scegli le altre.', where: 'Quando passi dal browser a un documento.',
      tip: 'Pollice su Alt, mignolo su Tab: tieni il pollice giù e scegli.' },
    { id: 'desktop', label: 'Mostra il desktop', level: 'sistema', practice: 'sim', risk: 'medium', combo: { pc: win('d'), mac: null },
      does: 'Su Windows riduce tutte le finestre e mostra il desktop; di nuovo, le rimette.', where: 'Quando ti serve un file che sta sul desktop.',
      tip: 'Il tasto Windows sta tra Ctrl e Alt: pollice.' },
    { id: 'appunti', label: 'Cronologia degli appunti', level: 'sistema', practice: 'sim', risk: 'low', combo: { pc: win('v'), mac: null },
      does: 'Su Windows mostra le ultime cose copiate, per incollarne una vecchia. La prima volta chiede di attivare la cronologia.', where: 'Quando hai copiato due cose e ti serve la prima.',
      tip: 'È Incolla con Windows al posto di Ctrl.' },
    { id: 'ritaglio', label: 'Fotografa un pezzo di schermo', level: 'sistema', practice: 'sim', risk: 'low', combo: { pc: winShift('s'), mac: null },
      does: 'Su Windows ti fa scegliere un’area dello schermo e la copia negli appunti.', where: 'Quando vuoi mandare a qualcuno quello che vedi.',
      tip: 'Accordo a tre: pollice su Windows, mignolo su Maiusc, anulare su S.' },
    { id: 'blocca', label: 'Blocca il computer', level: 'sistema', practice: 'sim', risk: 'medium', combo: { pc: win('l'), mac: null },
      does: 'Su Windows blocca lo schermo: serve la password per rientrare. I programmi restano aperti.', where: 'Ogni volta che ti alzi dalla scrivania.',
      tip: 'L come «lock», chiudi a chiave.' },
    { id: 'cmd-tab', label: 'Passa tra le app', level: 'sistema', practice: 'sim', risk: 'medium', combo: { pc: null, mac: cmd('Tab') },
      does: 'Passa all’ultima app usata; tenendo cmd e premendo Tab scegli le altre.', where: 'Quando passi dal browser a un documento.',
      tip: 'Pollice su cmd, mignolo su Tab.' },
    { id: 'spotlight', label: 'Cerca nel Mac', level: 'sistema', practice: 'sim', risk: 'low', combo: { pc: null, mac: cmd('Space') },
      does: 'Apre Spotlight: scrivi il nome di un’app o di un file e premi Invio.', where: 'Quando vuoi aprire un programma senza cercarlo nelle cartelle.',
      tip: 'Due pollici: il sinistro su cmd, il destro sulla barra.' },
    { id: 'schermata', label: 'Fotografa un pezzo di schermo', level: 'sistema', practice: 'sim', risk: 'low', combo: { pc: null, mac: cmdShift('4') },
      does: 'Ti fa scegliere un’area dello schermo e la salva come immagine.', where: 'Quando vuoi mandare a qualcuno quello che vedi.',
      tip: 'Con 3 al posto di 4 fotografi tutto lo schermo.' },
    { id: 'uscita-forzata', label: 'Uscita forzata', level: 'sistema', practice: 'sim', risk: 'medium', combo: { pc: null, mac: cmdOpt('Escape') },
      does: 'Apre l’elenco delle app per chiudere quella che non risponde.', where: 'Quando un’app è bloccata.',
      tip: 'Pollice su cmd, anulare su option, mignolo su Esc.' },

    // ---------- 6. Attenzione (solo sulla tastiera disegnata) ----------
    { id: 'chiudi-scheda', label: 'Chiude la scheda', level: 'attenzione', practice: 'sim', risk: 'high', combo: { pc: ctrl('w'), mac: cmd('w') },
      alt: { pc: [ctrl('F4')] }, remedy: 'riapri-scheda',
      does: 'Chiude subito la scheda aperta, senza chiedere.',
      warn: { pc: 'Quello che stavi scrivendo in un modulo può andare perso. W sta accanto a Q, S e A: con Ctrl già giù per copiare o selezionare tutto, basta sbagliare di un tasto.',
        mac: 'Quello che stavi scrivendo in un modulo può andare perso. W sta accanto a Q, S e A: con cmd già giù per copiare o selezionare tutto, basta sbagliare di un tasto.' },
      where: 'Quando hai finito con una scheda e vuoi chiuderla.',
      tip: { pc: 'Se succede: Ctrl + Maiusc + T la riapre.', mac: 'Se succede: cmd + maiusc + T la riapre.' } },
    { id: 'chiudi-finestra', label: 'Chiude la finestra', level: 'attenzione', practice: 'sim', risk: 'high', combo: { pc: ctrlShift('w'), mac: cmdShift('w') },
      remedy: 'riapri-scheda',
      does: 'Chiude la finestra del browser con tutte le sue schede.',
      warn: 'Chiude tutte le schede in un colpo, non una sola. Basta tenere Maiusc per sbaglio mentre chiudi una scheda.',
      where: 'Raramente: meglio chiudere le schede una alla volta.',
      tip: { pc: 'Ctrl + Maiusc + T riapre anche la finestra intera.', mac: 'cmd + maiusc + T riapre anche la finestra intera.' } },
    { id: 'chiudi-programma', label: 'Chiude il programma', level: 'attenzione', practice: 'sim', risk: 'high', combo: { pc: alt('F4'), mac: cmd('q') },
      does: { pc: 'Chiude la finestra in primo piano: il browser, un documento, un programma.', mac: 'Esce dall’app con tutte le sue finestre.' },
      warn: { pc: 'Il programma si chiude: un documento non salvato può andare perso, o ti chiede di salvare all’ultimo.',
        mac: 'L’app si chiude: un documento non salvato può andare perso, o ti chiede di salvare all’ultimo. La Q sta accanto alla W e alla A.' },
      where: 'Quando hai finito di usare un programma.',
      tip: { pc: 'Prima salva con Ctrl + S: così chiudere non costa niente.', mac: 'Prima salva con cmd + S: così chiudere non costa niente.' } },
  ];

  const api = { SHORTCUTS, LEVELS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.DDSc = Object.assign(root.DDSc || {}, api);
})(typeof globalThis !== 'undefined' ? globalThis : this);
