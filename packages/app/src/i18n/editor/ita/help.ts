import type { EditorMessages } from '../eng/index.js';

export const help = {
  pagesLabel: "Pagine dell'aiuto",
  pages: {
    controls: 'Mouse e tasti',
    stages: 'Fasi',
    maps: 'Mappe e partita',
    rules: 'Come funzionano le regole',
  },
  mouse: 'Mouse',
  keys: 'Tasti',
  note: 'La barra in basso dice sempre che cosa fa ora il mouse.',
  rows: {
    left: { keys: 'Tasto sinistro', does: 'usa lo strumento della fase: dipinge, posa, seleziona, indica' },
    cancel: {
      keys: 'Tasto destro, Esc',
      does: 'interrompe ciò che è in corso: una pennellata (non lascia un passo da annullare), un incolla, uno spostamento, l’indicazione sulla mappa',
    },
    drag: {
      keys: 'Tasto centrale + trascina, Spazio + trascina',
      does: 'sposta la vista afferrando la mappa: il punto sotto il cursore resta sotto il cursore',
    },
    edge: {
      keys: 'Cursore sul bordo dello schermo',
      does: "sposta la vista come nel gioco, secondo l'impostazione dello scorrimento ai bordi",
    },
    wheel: {
      keys: 'Rotellina, due dita sul touchpad',
      does: 'ingrandisce e rimpicciolisce dove si trova il cursore, dal {least}% al {most}%',
    },
    selectDrag: {
      keys: 'Trascinamento',
      does: 'con «Seleziona», da un punto vuoto seleziona un rettangolo (Terreno, Oggetti); trascinare gli oggetti selezionati li sposta',
    },
    shiftClick: {
      keys: 'Maiusc + clic, Maiusc + trascinamento',
      does: 'nella fase Oggetti aggiunge alla selezione un oggetto o un rettangolo; Maiusc + clic su un oggetto selezionato lo toglie',
    },
    jump: {
      keys: 'Clic su un oggetto',
      does: 'in Giocatori, Regole, Testi e Verifica apre Oggetti con quell’oggetto selezionato',
    },
    pick: {
      keys: 'Alt + clic',
      does: 'prende dalla mappa ciò con cui dipinge lo strumento: un suolo, un’altezza, una tinta o un tipo di oggetto',
    },
    minimap: { keys: 'Clic sulla minimappa, trascinamento su di essa', does: 'porta la vista in quel punto' },
    undo: { keys: 'Ctrl + Z, Ctrl + Maiusc + Z, Ctrl + Y', does: 'annulla, ripeti (su Mac Cmd)' },
    save: { keys: 'Ctrl + S', does: 'salva subito la mappa' },
    clipboard: {
      keys: 'Ctrl + C, Ctrl + X, Ctrl + V',
      does: 'nella fase Terreno: copia, taglia e incolla la parte di mappa scelta con «Seleziona»; nella fase Oggetti: copia e incolla gli oggetti selezionati. Gli appunti restano quando si apre un’altra mappa',
    },
    remove: { keys: 'Canc, Backspace', does: 'toglie gli oggetti selezionati (Oggetti)' },
    brush: { keys: '[, ]', does: 'pennello più piccolo e più grande (Terreno, Oggetti)' },
    letters: {
      keys: 'Lettere',
      does: 'scelgono gli strumenti della fase: la lettera di ogni strumento è nel suo suggerimento',
    },
    arrows: {
      keys: 'Frecce',
      does: 'spostano sempre la vista, anche se nel gioco sono assegnati altri tasti. Solo una fila di schede raggiunta con Tab le usa per passare da una scheda all’altra',
    },
    zoom: {
      keys: 'Ctrl + più, Ctrl + meno, Ctrl + 0',
      does: 'ingrandisci, rimpicciolisci, torna al 100%. Con i tasti lo zoom si ferma sempre al 100% lungo la strada',
    },
    flat: { keys: 'V', does: 'la vista piatta «Tipi di suolo»' },
    pane: {
      keys: 'M',
      does: 'mostra o nascondi la mappa nella disposizione larga: in Regole, in Testi e file e accanto alle tabelle di Giocatori',
    },
    help: { keys: 'F1', does: 'questo aiuto' },
    play: {
      keys: 'F5',
      does: 'Gioca: controlla la mappa e apre la finestra «Gioca su questa mappa». Solo «Salva e gioca» salva la mappa',
    },
    problems: { keys: 'F8, Maiusc + F8', does: 'problema successivo e precedente della lista di Verifica' },
    escape: {
      keys: 'Esc',
      does: "chiude solo ciò che è aperto in cima: una finestra, poi un incolla o una selezione. Non esce mai dall'editor",
    },
  },
  stagesIntro:
    'Una mappa si fa in sei fasi, nell’ordine delle schede. Il segno su una scheda dice se la fase ha note o blocca il gioco.',
  stages: {
    terrain:
      'Dipingi suolo, acqua, tinte e strade. «Alza», «Abbassa», «Leviga» e «Imposta altezza» modellano il terreno, «Area meteo» disegna il tempo con cui la mappa comincia; «Irregolarità» alza e abbassa il terreno secondo un motivo che vedi e cambi: il motivo fissa la forma, e ogni pennellata lo aggiunge ancora. Rive e passaggi tra i suoli si formano da soli; «Ritocca casella» li cambia a mano in una casella. «Seleziona» prende un rettangolo della mappa: lo copi, lo tagli, lo sposti (D) e lo incolli, anche specchiato in orizzontale (X) o in verticale (Y), ruotato di 180° (O) o di 90° (Maiusc + O). Un quarto di giro allunga la forma, perché la griglia della mappa non è quadrata, e mura e strade in diagonale si spezzano: il pannello lo dice prima dell’incolla. Una parte copiata resta quando apri un’altra mappa nella stessa finestra, così la incolli anche lì; unità, mura e porte vanno ai giocatori con gli stessi numeri. «Dimensione» nella barra in basso cambia la dimensione della mappa. Sotto i pulsanti di «Seleziona» riempi la selezione con un suolo o un’altezza, e «Sostituisci suolo…» scambia un suolo con un altro nella selezione o, senza selezione, su tutta la mappa.',
    objects:
      '«Spargi» posa con una pennellata un gruppo naturale: un bosco, una radura, una vena di minerale. «Posa» mette un oggetto per clic, anche edifici, persone e veicoli dei giocatori. «Seleziona» seleziona oggetti: un clic ne prende uno, Maiusc + clic aggiunge o toglie, e un rettangolo prende tutto ciò che copre di quanto indica «Il rettangolo prende». La selezione si trascina altrove, si copia e si incolla, anche su un’altra mappa, o si toglie. Un oggetto mostra le sue proprietà: tipo, proprietario, livello o mestiere, posizione, gruppi e regole che lo usano; più oggetti mostrano un riepilogo e un proprietario comune. «Gomma» toglie gli oggetti sotto il pennello. «Trova sulla mappa…» porta a ogni oggetto di un tipo.',
    players:
      'Chi gioca, con quale tribù e colore, e dove parte ogni giocatore. Una partenza va sulla mappa con i suoi edifici, persone e scorte. Qui anche: squadre e atteggiamenti, le impostazioni della stanza e il piano del computer. «Confronta le partenze» mostra fianco a fianco con che cosa parte ogni giocatore e che cosa c’è intorno alla sua partenza.',
    rules:
      'Che cosa succede durante la partita e come finisce. Una regola ha condizioni e azioni: quando le condizioni sono soddisfatte, il gioco esegue le azioni. «Regole pronte» creano interi gruppi di regole, come ondate di attacchi o un obiettivo con ricompensa. Luoghi e gruppi si indicano sulla mappa. La pagina «Come funzionano le regole» dice quando il gioco le controlla.',
    texts:
      'Nome e descrizione della mappa, i testi di regole e obiettivi, le pagine del briefing, immagini e registrazioni. Ogni testo può avere più lingue; l’editor mostra quali traduzioni mancano.',
    check:
      'Che cosa blocca il gioco e che cosa va controllato. Ogni riga porta dove lo correggi; F8 passa alla successiva. Una nota che deve restare si segna «Va bene così». In fondo c’è «Salva su file».',
  },
  maps: {
    library: {
      title: 'Le mie mappe',
      text: 'Tutte le tue mappe. Sono anche nella lista delle mappe del gioco. Qui apri, duplichi, salvi su file ed elimini le mappe (una mappa eliminata aspetta nel cestino), inizi una nuova mappa o una copia di una mappa del gioco e torni al menu.',
    },
    saving: {
      title: 'Salvataggio',
      text: 'Una mappa di «Le mie mappe» si salva da sola poco dopo ogni modifica; se è salvata si vede accanto al nome della mappa nella barra in alto. Una copia di una mappa del gioco e una nuova mappa entrano in «Le mie mappe» al primo salvataggio (Ctrl + S).',
    },
    files: {
      title: 'File',
      text: '«Salva su file» scrive tutta la mappa in un solo file ZIP, da inviare o da conservare. «Carica da file» e «Carica cartella» in «Le mie mappe» e nella prima schermata dell’editor caricano un file così, o una mappa del vecchio gioco (ZIP, RAR, C2M, installer EXE, cartella con map.dat), come nuova mappa.',
    },
    subMaps: {
      title: 'Mappe secondarie',
      text: 'Una mappa può contenere altre mappe, per esempio una grotta. Ognuna ha il suo terreno, i suoi oggetti, giocatori, regole, testi e pagine del briefing; immagini e registrazioni sono in comune. Le mappe secondarie si aggiungono, si nominano, si descrivono e si eliminano in Regole, nella scheda «Aggiunte» sotto l’elenco delle aggiunte. Quando la mappa ha mappe secondarie, il selettore nella barra in alto sceglie quale modificare, «Mappa principale» o una di esse, e offre anche «Aggiungi mappa secondaria». Una regola porta il giocatore su una mappa secondaria con l’azione «passa alla mappa secondaria» e lo riporta indietro con «torna alla mappa principale». Le mappe secondarie si giocano solo in giocatore singolo, e la mappa principale stabilisce «Come finisce la partita» e le «Impostazioni della stanza». Una sola cronologia degli annullamenti copre tutte le mappe: annullare un passo di un’altra mappa mostra quella mappa.',
    },
    play: {
      title: 'Gioca',
      text: '«Gioca» (F5) prima controlla la mappa. Se il gioco non riuscisse a caricarla, l’editor rifiuta e non salva nulla: la finestra elenca i problemi, ognuno con la via per correggerlo, e porta a Verifica. Se la mappa è pronta, la finestra «Gioca su questa mappa» dice che cosa succede, e solo «Salva e gioca» salva la mappa e apre un normale avvio della partita, senza modalità di prova. Per tornare, nel gioco premi Esc e scegli «Torna all’editor». L’editor si apre sulla stessa fase, con la mappa com’era salvata prima della partita e con una nuova cronologia degli annullamenti.',
    },
  },
  rules: {
    checks: {
      one: 'Ogni {count} secondo il gioco controlla ogni regola attiva, dall’alto della lista in giù. Controlla anche una volta appena la mappa si apre, così un briefing iniziale compare subito.',
      few: 'Ogni {count} secondi il gioco controlla ogni regola attiva, dall’alto della lista in giù. Controlla anche una volta appena la mappa si apre, così un briefing iniziale compare subito.',
      many: 'Ogni {count} secondi il gioco controlla ogni regola attiva, dall’alto della lista in giù. Controlla anche una volta appena la mappa si apre, così un briefing iniziale compare subito.',
    },
    fires:
      'Una regola scatta quando sono soddisfatte tante sue condizioni quante ne chiede: tutte insieme, una qualsiasi, almeno metà o nessuna. Allora la regola si disattiva ed esegue le sue azioni in ordine.',
    once: 'Una regola scatta una volta. Per scattare di nuovo, qualcosa deve riattivarla: la regola stessa («Ripeti») o un’altra regola.',
    clock:
      'L’orologio di una regola parte quando la regola si attiva. «Sono passati 10 minuti» in una regola attivata al minuto 20 vale dal minuto 30.',
    levels:
      'Il gioco non ricorda le condizioni: a ogni controllo le legge da capo. «Il giocatore 3 ha almeno 50 abitanti» vale proprio ai controlli in cui è vero. Lo stesso vale per una condizione che un’unità stia in un’area: appena ne esce, la condizione non vale più.',
    tryOut:
      'Una regola si prova con «Gioca»: è una partita normale senza modalità di prova, quindi l’editor non prevede mai quando una regola scatta.',
  },
  showHints: 'Mostra i suggerimenti delle fasi',
  hintsShown: 'I suggerimenti tornano nelle fasi {stages}.',
  openKnowledge: 'Apri il Sapere',
  hint: {
    title: 'Suggerimento',
    dismiss: 'Ho capito',
    terrain:
      'Scegli un suolo dalla tavolozza a sinistra e trascina il mouse sulla mappa. Rive e passaggi tra i suoli si fanno da soli.',
    objects: 'Scegli «Spargi» e «Bosco», poi trascina sulla mappa dove devono crescere gli alberi.',
    players:
      'Ogni giocatore ha qui una riga con nome, tribù e colore. «Posiziona la partenza» o «Sposta sulla mappa» e un clic sulla mappa mettono la sua partenza, con edifici, persone e scorte.',
    check: 'Ogni riga porta dove correggi il problema. F8 passa alla successiva.',
  },
} as const satisfies EditorMessages['help'];
