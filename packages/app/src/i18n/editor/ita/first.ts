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
    terrain: 'Starting terrain',
    terrains: {
      plain: { name: 'One ground', note: 'You pick the size and the ground below.' },
      picture: {
        name: 'Own picture',
        note: 'A plan from a paint program: a pixel is one cell.',
      },
    },
    picture: {
      choose: 'Choose a picture…',
      chooseTip: 'A PCX or PNG picture from disk; you can also drop it on the preview',
      drop: 'Drop a PCX or PNG picture here',
      none: 'No picture chosen',
      hint: 'Paint with the colours of the legend. The picture has as many pixels as the map has cells: {least} to {most} a side.',
      reading: 'Reading the picture…',
      picture: 'Picture',
      map: 'Map',
      size: 'Map of {width} x {height} cells',
      template: 'Download template',
      templateTip:
        'A PCX picture of {side} x {side} pixels: all meadow, with a palette of the legend colours, to paint in a paint program',
      templateFile: 'map-template.pcx',
      legend: 'Legend: colour and ground',
      colourTip: '{ground}: colour {hex}, number {index} in the template palette',
      strange:
        '{share} of the picture has colours outside the legend. Those cells get the ground "{ground}"; they are pink in the map preview.',
      strangeTip: 'A colour outside the legend: {hex}',
      refusals: {
        fileSize: 'This file has {size} MB, and a map picture may have at most {most} MB.',
        format: 'This is not a PCX or PNG picture.',
        pcxColours:
          'This PCX does not have 256 colours with a palette. Save it as an 8-bit picture (256 colours) or as PNG.',
        pcxLayout: 'This PCX cannot be read. Save it again or as PNG.',
        broken: 'This picture cannot be read: the file is damaged or incomplete.',
        side: 'The picture has {width} x {height} pixels, and a map has {least} to {most} cells a side: one pixel is one cell.',
        noLegendColour:
          'No pixel of this picture has a legend colour. Paint with the legend colours or the template palette.',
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
      'The picture this map was to be made from is no longer loaded, for example after the page was reloaded. Go back to the first screen and choose it again.',
  },
} as const;
