/* Parole e frasi usate per gli esercizi. Parole comuni, corte e medie, con lettere varie. */
(function (root) {
  'use strict';

  const WORDS = {
    it: `
il la le lo un una uno di da in con su per tra fra che chi non si se ma anche come dove quando
io tu lui lei noi voi loro mio tuo suo nostro vostro questo quello qui qua là lì
casa cane gatto sole luna mare cielo terra fuoco acqua aria vento pioggia neve nebbia
pane vino latte pasta pizza riso carne pesce frutta mela pera uva noce miele sale olio
rosso verde blu giallo nero bianco grigio viola rosa azzurro marrone
uno due tre quattro cinque sei sette otto nove dieci cento mille
mano piede testa occhio naso bocca dente cuore sangue osso pelle dito braccio gamba
padre madre figlio figlia fratello sorella nonno nonna zio zia amico amica
giorno notte sera mattina ora minuto anno mese settimana oggi ieri domani sempre mai spesso
lunedì martedì mercoledì giovedì venerdì sabato domenica
strada via piazza ponte porta finestra muro tetto scala stanza cucina letto tavolo sedia
libro penna carta foglio lettera parola frase nome numero segno punto riga pagina
scuola lavoro ufficio negozio banca mercato chiesa parco treno auto bici nave aereo
uomo donna bambino bambina ragazzo ragazza gente persona popolo mondo paese città
tempo vita morte pace guerra amore odio gioia paura forza luce buio suono voce
essere avere fare dire andare venire vedere dare sapere volere potere dovere stare
mangiare bere dormire correre camminare parlare leggere scrivere aprire chiudere
giocare cantare ballare ridere piangere pensare credere sentire guardare cercare trovare
grande piccolo alto basso lungo corto largo stretto caldo freddo buono cattivo bello brutto
nuovo vecchio giovane forte debole veloce lento facile difficile vero falso aperto chiuso
molto poco tanto tutto niente qualcosa nessuno ognuno altro stesso
sì no forse già ancora più meno quasi solo proprio davvero bene male così però perché
è c'è ciò cioè caffè città età virtù perciò lassù laggiù giù
sarà farà andrà verrà dirà potrà dovrà avrà
tè può più né sé
zucchero zaino zebra zona zero pazzo mezzo prezzo piazza pizza
chiave chiesa chilo chiodo occhio orecchio ghiaccio spaghetti funghi laghi
vaso vita volo vela vento verde viaggio voglia vuoto
quale quanto questo qui quadro quaderno acqua cinque
scarpa scuola sci scatola schermo schiena
jazz yogurt kiwi web wifi taxi extra
`,
    en: `
the of and to in is you that it he was for on are as with his they at be this from have or
one had by word but not what all were we when your can said there use an each which she do
how their if will up other about out many then them these so some her would make like him
into time has look two more write go see number no way could people my than first water been
call who oil its now find long down day did get come made may part
cat dog sun moon sea sky land fire water air wind rain snow fog
bread wine milk pasta rice meat fish fruit apple pear grape nut honey salt
red green blue yellow black white grey purple pink brown
one two three four five six seven eight nine ten hundred thousand
hand foot head eye nose mouth tooth heart blood bone skin finger arm leg
father mother son daughter brother sister friend family baby child
day night evening morning hour minute year month week today yesterday tomorrow always never often
monday tuesday wednesday thursday friday saturday sunday
street road square bridge door window wall roof stairs room kitchen bed table chair
book pen paper letter word sentence name number sign point line page
school work office shop bank market church park train car bike ship plane
man woman boy girl people person world country city town village
life death peace war love hate joy fear power light dark sound voice
be have do say go come see give know want can must stay
eat drink sleep run walk talk read write open close
play sing dance laugh cry think believe feel watch search find
big small tall short long wide narrow hot cold good bad nice ugly
new old young strong weak fast slow easy hard true false open closed
very little much every nothing something nobody everyone other same
yes no maybe already still more less almost only really well badly so but because
jazz zebra zone zero quick quiet queen question jump junk just joke
box fox mix six tax wax yes yellow yard you your
keep kind king kiss kick kite
`,
  };

  const SENTENCES = {
    it: [
      'Il gatto dorme sul divano tutto il giorno.',
      'Domani andiamo al mare con gli amici.',
      'La pizza con i funghi è la mia preferita.',
      'Ho letto un libro molto bello questa settimana.',
      'Il treno parte alle otto e mezza in punto.',
      'Mia sorella studia medicina a Bologna.',
      'Fa freddo oggi, prendi la giacca pesante.',
      'Perché non vieni a cena da noi sabato sera?',
      'La città era piena di luci e di musica.',
      'Non so se potrò venire, te lo dico più tardi.',
      'Il caffè è pronto, lo vuoi con lo zucchero?',
      'Abbiamo camminato per ore lungo il fiume.',
      'Il computer si è spento all\'improvviso.',
      'Scrivere con dieci dita è una questione di pratica.',
      'Ogni mattina corro nel parco prima del lavoro.',
      'Quel vituperabile xenofobo zelante assaggia il whisky ed esclama: alleluja!',
      'Il bambino gioca con la palla in giardino.',
      'Chiudi la finestra, entra troppo vento.',
      'La nonna prepara gli gnocchi ogni domenica.',
      'Vorrei un chilo di mele e mezzo chilo di pere.',
      'Il lunedì è sempre il giorno più lungo.',
      'Quanto costa questo quaderno a quadretti?',
      'Guarda che bello il cielo stasera!',
      'Il progetto sarà pronto fra due settimane.',
      'Hai già visto il nuovo film al cinema?',
      'La strada per il paese è stretta e piena di curve.',
      'Mettiamo in ordine la cucina dopo pranzo.',
      'Non c\'è fretta, abbiamo tutto il tempo.',
      'Il nostro cane abbaia quando suona il telefono.',
      'Mi piace leggere la sera prima di dormire.',
    ],
    en: [
      'The quick brown fox jumps over the lazy dog.',
      'The cat sleeps on the sofa all day long.',
      'Tomorrow we are going to the beach with friends.',
      'Pizza with mushrooms is my favourite.',
      'I read a very good book this week.',
      'The train leaves at half past eight sharp.',
      'My sister studies medicine in London.',
      'It is cold today, take your heavy jacket.',
      'Why don\'t you come to dinner on Saturday night?',
      'The city was full of lights and music.',
      'I don\'t know if I can come, I will tell you later.',
      'The coffee is ready, do you want sugar?',
      'We walked for hours along the river.',
      'The computer shut down all of a sudden.',
      'Touch typing is a matter of practice.',
      'Every morning I run in the park before work.',
      'Pack my box with five dozen liquor jugs.',
      'The child plays with the ball in the garden.',
      'Close the window, too much wind is coming in.',
      'Grandma makes pancakes every Sunday.',
      'I would like a kilo of apples and two pears.',
      'Monday is always the longest day.',
      'How much does this notebook cost?',
      'Look how beautiful the sky is tonight!',
      'The project will be ready in two weeks.',
      'Have you seen the new film at the cinema yet?',
      'The road to the village is narrow and winding.',
      'Let\'s tidy the kitchen after lunch.',
      'There is no hurry, we have plenty of time.',
      'Our dog barks when the phone rings.',
    ],
  };

  const api = {
    WORDS: Object.fromEntries(Object.entries(WORDS).map(([k, v]) => [k, v.split(/\s+/).filter(Boolean)])),
    SENTENCES,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.DD = root.DD || {};
  Object.assign(root.DD, api);
})(typeof globalThis !== 'undefined' ? globalThis : this);
