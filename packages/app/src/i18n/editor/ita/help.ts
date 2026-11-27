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
    left: {
      keys: 'Tasto sinistro',
      does: 'usa lo strumento della fase: dipinge, posa, seleziona, indica',
    },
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
      does: 'ingrandisce e rimpicciolisce dove si trova il cursore, dal 20% al 300%',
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
      does: 'nella fase Terreno: copia, taglia e incolla la parte di mappa scelta con «Seleziona»',
    },
    brush: { keys: '[, ]', does: 'pennello più piccolo e più grande (Terreno, Oggetti)' },
    letters: {
      keys: 'Lettere',
      does: 'scelgono gli strumenti della fase: la lettera di ogni strumento è nel suo suggerimento',
    },
    arrows: { keys: 'Frecce', does: 'spostano la vista, qualunque tasto sia assegnato nel gioco' },
    zoom: {
      keys: 'Ctrl + più, Ctrl + meno, Ctrl + 0',
      does: 'ingrandisci, rimpicciolisci, ingrandimento 100%. Un passo oltre il 100% si ferma al 100%',
    },
    flat: { keys: 'V', does: 'la vista piatta «Tipi di suolo»' },
    pane: { keys: 'M', does: 'mostra o nascondi la mappa nella disposizione larga (Regole, Testi e file)' },
    help: { keys: 'F1', does: 'questo aiuto' },
    play: { keys: 'F5', does: 'Gioca: salva la mappa e apre su di essa l’avvio della partita' },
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
      'Dipingi suolo, acqua, tinte e strade, alza e leviga il terreno, disegna le aree meteo. Rive e passaggi tra i suoli si dispongono da soli; «Ritocca casella» li cambia a mano in una casella. «Seleziona» prende un rettangolo della mappa da copiare, tagliare, spostare e incollare, anche specchiato o ruotato di 180°. «Dimensione» nella barra in basso cambia la dimensione della mappa.',
    objects:
      '«Spargi» posa con una pennellata un gruppo naturale: un bosco, una radura, una vena di minerale. «Posa» mette un oggetto per clic, anche edifici, persone e veicoli dei giocatori. «Seleziona» mostra un edificio, una persona o un veicolo con proprietario, livello, mestiere e scorte. «Gomma» toglie gli oggetti sotto il pennello. «Trova sulla mappa…» porta a ogni oggetto di un tipo.',
    players:
      'Chi gioca, con quale tribù e colore, e dove parte ogni giocatore. Una partenza va sulla mappa con i suoi edifici, persone e scorte. Qui anche: squadre e atteggiamenti, le impostazioni della stanza e il piano del computer. «Confronta le partenze» mostra fianco a fianco con che cosa parte ogni giocatore e che cosa c’è intorno alla sua partenza.',
    rules:
      'Che cosa succede durante la partita e come finisce. Una regola ha condizioni e azioni: quando le condizioni sono soddisfatte, il gioco esegue le azioni. «Regole pronte» creano interi gruppi di regole, come ondate di attacchi o un obiettivo con ricompensa. Luoghi e gruppi si indicano sulla mappa. La pagina «Come funzionano le regole» dice quando il gioco le controlla.',
    texts:
      'Nome e descrizione della mappa, i testi di regole e obiettivi, le pagine del briefing, immagini e registrazioni. Ogni testo può avere più lingue; l’editor mostra quali traduzioni mancano.',
    check:
      'Che cosa blocca il gioco e che cosa va controllato. Ogni riga porta al punto dove si corregge; F8 passa alla successiva. Una nota che deve restare si segna «Va bene così». In fondo c’è «Salva su file».',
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
    play: {
      title: 'Gioca',
      text: '«Gioca» (F5) salva la mappa e apre su di essa un normale avvio della partita. Se il gioco non carica la mappa, mostra che cosa correggere. Per tornare, nel gioco premi Esc e scegli «Torna all’editor». L’editor si apre sulla stessa fase, con la mappa com’era salvata prima della partita e con una nuova cronologia degli annullamenti.',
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
      'Il gioco non ricorda le condizioni: a ogni controllo le legge da capo. «Il giocatore 3 ha almeno 50 abitanti» vale a ogni controllo finché è vero; un’unità che esce da un’area rende di nuovo falsa la sua condizione.',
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
      'Ogni giocatore ha qui una riga con nome, tribù e colore. «Posiziona la partenza» e un clic sulla mappa mettono la sua partenza, con edifici, persone e scorte.',
    check: 'Ogni riga porta al punto dove il problema si corregge. F8 passa alla successiva.',
  },
} as const satisfies EditorMessages['help'];
