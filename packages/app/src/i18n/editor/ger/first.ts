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
    terrain: 'Gelände zu Beginn',
    terrains: {
      plain: { name: 'Ein Boden', note: 'Größe und Boden wählst du unten.' },
      picture: {
        name: 'Eigenes Bild',
        note: 'Ein Plan aus einem Malprogramm, auf die Größe der Karte gestreckt. Der Editor fügt Hügel hinzu.',
      },
    },
    picture: {
      choose: 'Bild wählen…',
      chooseTip: 'Ein PCX- oder PNG-Bild von der Festplatte; du kannst es auch auf die Vorschau ziehen',
      drop: 'PCX- oder PNG-Bild hier ablegen',
      none: 'Kein Bild gewählt',
      hint: 'Male mit den Farben der Legende. Ein Bild mit {least} bis {most} Pixeln je Seite wird auf die oben gewählte Kartengröße gestreckt.',
      reading: 'Bild wird gelesen…',
      picture: 'Bild',
      map: 'Karte',
      size: 'Bild mit {width} x {height} Pixeln',
      template: 'Vorlage herunterladen',
      templateTip:
        'Ein PCX-Bild mit {side} x {side} Pixeln: nur Wiese, mit einer Palette aus den Farben der Legende, zum Bemalen in einem Malprogramm',
      templateFile: 'kartenvorlage.pcx',
      legend: 'Legende: Farbe und Boden',
      colourTip: '{ground}: Farbe {hex}, Nummer {index} in der Palette der Vorlage',
      strange:
        '{share} des Bildes hat Farben außerhalb der Legende. Diese Felder bekommen den Boden „{ground}“; in der Kartenvorschau sind sie rosa.',
      strangeTip: 'Eine Farbe außerhalb der Legende: {hex}',
      refusals: {
        fileSize: 'Diese Datei hat {size} MB, ein Kartenbild darf höchstens {most} MB haben.',
        format: 'Das ist kein PCX- oder PNG-Bild.',
        pcxColours:
          'Dieses PCX hat keine 256 Farben mit Palette. Speichere es als 8-Bit-Bild (256 Farben) oder als PNG.',
        pcxLayout: 'Dieses PCX lässt sich nicht lesen. Speichere es erneut oder als PNG.',
        broken: 'Dieses Bild lässt sich nicht lesen: Die Datei ist beschädigt oder unvollständig.',
        side: 'Das Bild hat {width} x {height} Pixel, darf aber nur {least} bis {most} Pixel je Seite haben.',
        noLegendColour:
          'Kein Pixel dieses Bildes hat eine Farbe der Legende. Male mit den Farben der Legende oder der Palette der Vorlage.',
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
      'Das Bild, aus dem diese Karte entstehen sollte, ist nicht mehr geladen, zum Beispiel weil die Seite neu geladen wurde. Geh zurück zum ersten Bildschirm und wähle es erneut.',
  },
} as const;
