export const first = {
  subtitle: { none: 'Du hast noch keine Karte. Womit fängst du an?', some: 'Womit fängst du an?' },
  blank: {
    title: 'Leere Karte',
    text: 'Du wählst Art, Größe und Boden und malst den Rest nach deinen Vorstellungen.',
    players:
      'Bevor jemand darauf spielen kann, braucht eine neue Karte Spieler und ihre Starts: Die fügst du im Arbeitsschritt „Spieler“ hinzu.',
    start: 'Mit einer leeren Karte beginnen',
  },
  copy: {
    title: 'Kopie einer Karte aus dem Spiel',
    text: 'Du öffnest eine fertige Karte und änderst, was du willst. Das Original im Spiel bleibt unberührt.',
    all: 'Alle Karten des Spiels',
  },
  library: 'Meine Karten ({count})',
  libraryTip: 'Deine gespeicherten Karten, mit Suche und Papierkorb',
  newMap: {
    title: 'Neue Karte',
    subtitle: 'All das kannst du später ändern.',
    kind: 'Kartenart',
    kinds: {
      skirmish: {
        name: 'Gefecht',
        note: 'Wer welchen Spieler spielt, wird vor dem Spielstart entschieden. Es gewinnt, wer alle Gegner besiegt. Du brauchst keine Regeln.',
      },
      scenario: {
        name: 'Szenario',
        note: 'Eine Karte mit Handlung: Es steht vorher fest, welchen Spieler der Mensch spielt. Einleitungen, Ziele und Regeln führen durch das Spiel.',
      },
    },
    size: 'Größe',
    sizes: { small: 'Klein', medium: 'Mittel', large: 'Groß', custom: 'Eigene Größe' },
    cells: '{width} x {height} Felder',
    customNote: '{least} bis {most} Felder je Seite',
    width: 'Breite in Feldern',
    height: 'Höhe in Feldern',
    ground: 'Boden zu Beginn',
    groundTip: '{ground}: Die ganze Karte beginnt mit diesem Boden',
    name: 'Kartenname',
    cancel: 'Abbrechen',
    create: 'Karte erstellen',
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
    title: 'Kopie einer Karte aus dem Spiel öffnen',
    subtitle: 'Die Kopie kommt unter neuem Namen zu „Meine Karten“. Die Karte im Spiel ändert sich nicht.',
    search: {
      placeholder: 'Karte suchen…',
      label: 'Karte des Spiels suchen',
      tip: 'Sucht in den Kartennamen, in jeder ihrer Sprachen',
    },
    open: 'Kopie öffnen',
    openTip: 'Öffnet eine Kopie der Karte „{name}“',
    campaign: 'Kampagnenmission',
    players: { one: '{count} Spieler', few: '{count} Spieler', many: '{count} Spieler' },
    none: 'Nichts passt zu dieser Suche.',
    unavailable: 'Die Liste der Karten des Spiels ließ sich nicht lesen.',
    close: 'Schließen',
  },
  refused: {
    firstScreen: 'Startbildschirm des Editors',
    title: 'Eine solche neue Karte kann der Editor nicht erstellen.',
    kind: 'Die Adresse nennt keine Kartenart, die der Editor kennt.',
    ground: 'Die Adresse nennt einen Boden, mit dem eine neue Karte nicht beginnen kann.',
    picture:
      'The picture this map was to be made from is no longer loaded, for example after the page was reloaded. Go back to the first screen and choose it again.',
  },
} as const;
