export const library = {
  title: 'Meine Karten',
  subtitle: 'Diese Karten stehen auch in der Kartenliste des Spiels.',
  subtitleBrowser:
    'Diese Karten stehen auch in der Kartenliste des Spiels. Dieser Browser bewahrt sie auf, und „In Datei speichern“ speichert eine Karte als Datei.',
  close: 'Zurück zur Karte',
  binToggle: 'Papierkorb ({count})',
  binTip: 'Aus der Liste entfernte Karten. Der Papierkorb behält sie {days} Tage.',
  search: {
    placeholder: 'Karte suchen…',
    label: 'Karte suchen',
    tip: 'Sucht in den Kartennamen, in jeder ihrer Sprachen',
  },
  order: { label: 'Reihenfolge', recent: 'Zuletzt geändert', name: 'Nach Name' },
  kind: { skirmish: 'Gefecht', scenario: 'Szenario' },
  cells: '{width} x {height} Felder',
  players: { one: '{count} Spieler', few: '{count} Spieler', many: '{count} Spieler' },
  savedToday: 'heute, {time}',
  size: '{size} MiB',
  copyOf: 'Kopie der Karte „{name}“',
  copyOfGone: 'Kopie einer Karte, die es nicht mehr gibt',
  unnamed: 'Karte ohne Namen',
  missing: 'Ein Teil der Dateien dieser Karte fehlt, deshalb lässt sie sich nicht öffnen.',
  zipLine:
    'ZIP-Datei „{file}“ im Kartenordner. Das Spiel liest sie ohne Entpacken; „Bearbeiten“ entpackt sie in einen Kartenordner.',
  folder: {
    notMap: 'Das ist keine Karte.',
    severalMaps: 'Hier liegt mehr als eine Karte. Das Spiel liest eine Karte pro Ordner oder ZIP-Datei.',
    damaged: 'Die ZIP-Datei ist beschädigt oder das Spiel kann sie nicht lesen.',
    newer: 'Eine Karte aus einer neueren Version des Spiels. Aktualisiere das Spiel, um sie zu lesen.',
    foreignId:
      'Die Kennung dieser Karte gehört zu einer anderen Art von Karten. Lade sie im Editor mit „Aus Datei laden“, dann entsteht eine Kopie.',
    journal:
      'Hier liegt eine Datei .saving.json, die das Spiel nicht geschrieben hat. Entferne sie, dann liest das Spiel diese Karte wieder.',
    unreadable: 'Das ließ sich nicht vom Datenträger lesen.',
    link: 'Symbolische Links werden nicht unterstützt.',
    linkFile: 'Die Datei {file} ist ein symbolischer Link, und die unterstützt das Spiel nicht.',
    tooLarge: 'Die Datei ist zu groß.',
    tooLargeFile: 'Die Datei {file} ist zu groß.',
    json: 'Fehler in der Datei {file}.',
    jsonLine: 'Fehler in der Datei {file}, Zeile {line}.',
    jsonAt: 'Fehler in der Datei {file}, Zeile {line}, Spalte {column}.',
    documentAt: 'Fehler in der Datei {file}, bei {path}.',
    missingFile: 'Die Datei {file} fehlt.',
    sameMap: 'Dieselbe Karte wie „{name}“, die das Spiel verwendet.',
    copy: {
      newer: 'Diese Kopie ist neuer.',
      older: 'Diese Kopie ist älter.',
      identical: 'Beide Kopien sind gleich.',
      diverged: 'Das ist eine andere Kopie derselben Version.',
    },
    untouched: 'Das Spiel ändert und löscht hier nichts.',
  },
  unreadable: {
    newer: 'Mit einer neueren Version des Spiels gespeichert. Aktualisiere das Spiel, um sie zu öffnen.',
    older:
      'Mit einer früheren Version des Spiels gespeichert, die diese Version nicht lesen kann. Das Spiel behält sie: Du kannst ihre Dateien in eine Datei speichern.',
    broken:
      'Die gespeicherten Daten dieser Karte sind beschädigt, deshalb lässt sie sich nicht öffnen. Das Spiel behält sie: Du kannst ihre Dateien in eine Datei speichern.',
  },
  action: {
    open: 'Öffnen',
    play: 'Spielen',
    duplicate: 'Duplizieren',
    exportFile: 'In Datei speichern',
    remove: 'Entfernen',
    restore: 'Wiederherstellen',
    showFolder: 'Kartenordner öffnen',
    versions: 'Versionen',
    edit: 'Bearbeiten',
  },
  versionsTip:
    'Aufbewahrte Versionen dieser Karte: wiederherstellen, als eigene Karte öffnen oder herunterladen',
  playTip: 'Öffnet die Karte und fragt nach dem Spielstart',
  playOpenTip: 'Fragt nach dem Spielstart auf der geöffneten Karte',
  playZipTip: 'Öffnet den Spielstart auf dieser Karte aus der ZIP-Datei, ohne sie zu entpacken',
  playDraft: 'Das Spiel lädt keinen Entwurf. Öffne die Karte: Der Editor sagt, was zu korrigieren ist.',
  draftLine: 'Entwurf: Das Spiel lädt ihn noch nicht.',
  removeOpen: 'Diese Karte lässt sich nicht entfernen, solange sie im Editor geöffnet ist.',
  duplicating: 'Dupliziere…',
  toast: {
    binned: '„{name}“ ist im Papierkorb. Der Papierkorb behält Karten {days} Tage.',
    restored: 'Karte „{name}“ wiederhergestellt.',
    duplicated: 'Karte als „{name}“ dupliziert.',
    removedForGood: {
      one: '{count} Karte endgültig entfernt.',
      few: '{count} Karten endgültig entfernt.',
      many: '{count} Karten endgültig entfernt.',
    },
    changed:
      'Diese Karte wurde inzwischen in einem anderen Fenster geändert, deshalb blieb sie unberührt. Die Liste zeigt sie so, wie sie jetzt ist.',
    keptChanged:
      'Karten, die inzwischen in einem anderen Fenster geändert wurden, blieben, wo sie jetzt sind.',
    failed:
      'Die Kartenliste ließ sich nicht ändern. Die Liste zeigt die Karten so, wie sie gespeichert sind.',
    trashed: 'Die Karte „{name}“ liegt im Papierkorb des Systems.',
    notTrashed: 'Der Papierkorb des Systems hat die Karte nicht angenommen, sie bleibt, wo sie war.',
    unpackFull:
      'Zu wenig Platz auf dem Datenträger, um die ZIP-Datei zu entpacken. Die Datei bleibt, wo sie war.',
    unpackFailed: 'Die ZIP-Datei ließ sich nicht entpacken. Die Datei bleibt, wo sie war.',
  },
  copyFailed: {
    unreadable: 'Diese Karte lässt sich nicht öffnen, deshalb lässt sie sich nicht duplizieren.',
    full: 'Nicht genug Platz für eine Kopie dieser Karte ({needs} MiB).',
    failed: 'Die Karte ließ sich nicht duplizieren.',
    noDataPack:
      'Diese Version des Spiels kennt ihr Datenpaket nicht, deshalb dupliziert sie die Karte nicht.',
  },
  bin: {
    note: 'Eine Karte im Papierkorb steht nicht in der Kartenliste des Spiels. Der Papierkorb entfernt sie {days} Tage nach dem Entfernen endgültig.',
    since: 'Im Papierkorb seit {date}. Endgültig weg am {until}.',
    empty: 'Der Papierkorb ist leer.',
    emptyAction: 'Papierkorb leeren',
    emptyTitle: 'Papierkorb leeren?',
    emptyBody: {
      one: '{count} Karte ist dann endgültig weg. Das lässt sich nicht rückgängig machen.',
      few: '{count} Karten sind dann endgültig weg. Das lässt sich nicht rückgängig machen.',
      many: '{count} Karten sind dann endgültig weg. Das lässt sich nicht rückgängig machen.',
    },
    confirm: 'Endgültig entfernen',
    cancel: 'Abbrechen',
  },
  removeToTrash: {
    title: 'Karte „{name}“ entfernen?',
    body: 'Die Karte kommt in den Papierkorb des Systems.',
    confirm: 'Entfernen',
  },
  removeMissing: {
    title: 'Karte „{name}“ endgültig entfernen?',
    body: 'Ihre Dateien fehlen, deshalb lässt sie sich weder öffnen noch in den Papierkorb legen. Das lässt sich nicht rückgängig machen.',
  },
  removeKept: {
    title: 'Karte „{name}“ endgültig entfernen?',
    body: 'Diese Version des Spiels kann sie nicht lesen, aber ihre Dateien sind noch da. Beim Entfernen gehen sie endgültig verloren, und das lässt sich nicht rückgängig machen. Speichere sie vorher in eine Datei, um sie zu behalten.',
  },
  none: 'Du hast noch keine gespeicherte Karte. Speichere die geöffnete Karte, dann erscheint sie hier.',
  noneWithoutMap:
    'Du hast noch keine gespeicherte Karte. Beginne eine neue Karte oder öffne eine Kopie einer Karte aus dem Spiel.',
  noMatch: 'Nichts passt zu dieser Suche.',
  unavailable: 'Die Kartenliste ließ sich nicht lesen.',
  mayEvict:
    'Der Browser hat nicht zugesagt, diese Karten zu behalten: Wenn ihm der Platz ausgeht, kann er sie ohne Nachfrage entfernen. Du kannst es in den Einstellungen dieser Seite im Browser erlauben (dauerhafte Speicherung).',
} as const;
