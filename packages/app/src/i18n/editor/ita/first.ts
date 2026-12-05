export const first = {
  subtitle: { none: 'Non hai ancora nessuna mappa. Da dove cominci?', some: 'Da dove cominci?' },
  blank: {
    title: 'Mappa vuota',
    text: 'Scegli tipo, dimensione e suolo, e il resto lo dipingi a modo tuo.',
    players:
      'Prima che ci si possa giocare, una nuova mappa ha bisogno di giocatori e delle loro partenze: li aggiungi nella fase «Giocatori».',
    start: 'Comincia da una mappa vuota',
  },
  copy: {
    title: 'Copia di una mappa del gioco',
    text: "Apri una mappa già fatta e cambi ciò che vuoi. L'originale nel gioco resta intatto.",
    all: 'Tutte le mappe del gioco',
  },
  library: 'Le mie mappe ({count})',
  libraryTip: 'Le tue mappe salvate, con la ricerca e il cestino',
  newMap: {
    title: 'Nuova mappa',
    subtitle: 'Potrai cambiare tutto più avanti.',
    kind: 'Tipo di mappa',
    kinds: {
      skirmish: {
        name: 'Schermaglia',
        note: 'Chi gioca quale giocatore si decide prima che la partita cominci. Vince chi sconfigge tutti i rivali. Non servono regole.',
      },
      scenario: {
        name: 'Scenario',
        note: 'Una mappa con una storia: si sa in anticipo quale giocatore è controllato da un umano. Briefing, obiettivi e regole guidano la partita.',
      },
    },
    size: 'Dimensione',
    sizes: { small: 'Piccola', medium: 'Media', large: 'Grande', custom: 'Dimensione propria' },
    cells: '{width} x {height} caselle',
    customNote: 'da {least} a {most} caselle per lato',
    width: 'Larghezza in caselle',
    height: 'Altezza in caselle',
    ground: 'Suolo iniziale',
    groundTip: '{ground}: tutta la mappa comincia con questo suolo',
    name: 'Nome della mappa',
    cancel: 'Annulla',
    create: 'Crea la mappa',
    terrain: 'Terreno iniziale',
    terrains: {
      plain: { name: 'Un solo suolo', note: 'Scegli qui sotto la dimensione e il suolo.' },
      picture: {
        name: 'Immagine propria',
        note: 'Una pianta da un programma di grafica, stirata sulle dimensioni della mappa. L’editor aggiunge colline.',
      },
    },
    picture: {
      choose: "Scegli un'immagine…",
      chooseTip: "Un'immagine PCX o PNG dal disco; puoi anche rilasciarla sull'anteprima",
      drop: "Rilascia qui un'immagine PCX o PNG",
      none: 'Nessuna immagine scelta',
      hint: "Dipingi con i colori della legenda. Un'immagine da {least} a {most} pixel per lato viene stirata sulle dimensioni della mappa scelte sopra.",
      reading: "Lettura dell'immagine…",
      picture: 'Immagine',
      map: 'Mappa',
      size: 'Immagine di {width} x {height} pixel',
      template: 'Scarica il modello',
      templateTip:
        "Un'immagine PCX di {side} x {side} pixel: tutta prato, con una tavolozza dei colori della legenda, da dipingere in un programma di grafica",
      templateFile: 'modello-mappa.pcx',
      legend: 'Legenda: colore e suolo',
      colourTip: '{ground}: colore {hex}, numero {index} nella tavolozza del modello',
      strange:
        "{share} dell'immagine ha colori fuori dalla legenda. Quelle caselle ricevono il suolo «{ground}»; nell'anteprima della mappa sono rosa.",
      strangeTip: 'Un colore fuori dalla legenda: {hex}',
      refusals: {
        fileSize: "Questo file pesa {size} MB, e l'immagine di una mappa può pesare al massimo {most} MB.",
        format: "Questa non è un'immagine PCX o PNG.",
        pcxColours:
          'Questo PCX non ha 256 colori con una tavolozza. Salvalo come immagine a 8 bit (256 colori) o come PNG.',
        pcxLayout: 'Questo PCX non si può leggere. Salvalo di nuovo o come PNG.',
        broken: 'Impossibile leggere questa immagine: il file è danneggiato o incompleto.',
        side: "L'immagine è di {width} x {height} pixel, ma può averne da {least} a {most} per lato.",
        noLegendColour:
          'Nessun pixel di questa immagine ha un colore della legenda. Dipingi con i colori della legenda o della tavolozza del modello.',
      },
    },
  },
  gameMaps: {
    title: 'Apri una copia di una mappa del gioco',
    subtitle: 'La copia va in «Le mie mappe» con un nuovo nome. La mappa del gioco non cambia.',
    search: {
      placeholder: 'Cerca una mappa…',
      label: 'Cerca una mappa del gioco',
      tip: 'Cerca nei nomi delle mappe, in ognuna delle loro lingue',
    },
    open: 'Apri una copia',
    openTip: 'Apre una copia della mappa «{name}»',
    campaign: 'missione della campagna',
    players: { one: '{count} giocatore', few: '{count} giocatori', many: '{count} giocatori' },
    none: 'Niente corrisponde a questa ricerca.',
    unavailable: "Non è stato possibile leggere l'elenco delle mappe del gioco.",
    close: 'Chiudi',
  },
  refused: {
    firstScreen: "Schermata iniziale dell'editor",
    title: "L'editor non può creare una nuova mappa così.",
    kind: "L'indirizzo non indica un tipo di mappa che l'editor conosce.",
    ground: "L'indirizzo indica un suolo con cui una nuova mappa non può cominciare.",
    picture:
      "L'immagine da cui doveva nascere questa mappa non è più caricata, per esempio dopo che la pagina è stata ricaricata. Torna alla prima schermata e sceglila di nuovo.",
  },
} as const;
