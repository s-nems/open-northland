import type { EditorMessages } from '../eng/index.js';

export const mapFile = {
  name: '{name}.zip',
  draftName: '{name} (Entwurf).zip',
  unnamed: 'Karte',
  saving: 'Speichere die Datei…',
  saved: 'Datei „{file}“ gespeichert.',
  savedAsOpen:
    'Datei „{file}“ mit der Karte gespeichert, wie sie jetzt geöffnet ist. In „Meine Karten“ bleibt der letzte Speicherstand.',
  savedCopy: 'Datei „{file}“ gespeichert. Diese Kopie ist noch nicht in „Meine Karten“.',
  saveFailed: 'Die Datei mit der Karte ließ sich nicht speichern.',
  editorDropped: {
    newer:
      'Die Editornotizen dieser Karte stammen aus einer neueren Version und werden deshalb ausgelassen: Die Markierungen „So gewollt“ und das Spielende werden neu aus der Karte gelesen. Beim Speichern der Karte ersetzt der Editor sie durch seine jetzigen.',
    unliftable:
      'Die Editornotizen dieser Karte stammen aus einer älteren Version und ließen sich nicht übernehmen, deshalb werden sie ausgelassen: Die Markierungen „So gewollt“ und das Spielende werden neu aus der Karte gelesen. Beim Speichern der Karte ersetzt der Editor sie durch seine jetzigen.',
    unreadable:
      'Die Editornotizen dieser Karte ließen sich nicht lesen und werden deshalb ausgelassen: Die Markierungen „So gewollt“ und das Spielende werden neu aus der Karte gelesen. Beim Speichern der Karte ersetzt der Editor sie durch seine jetzigen.',
  },
  missing: {
    mapPicture: 'Die Datei wurde nicht gespeichert: Das Bild der Karte fehlt.',
    picture: 'Die Datei wurde nicht gespeichert: Ein Bild der Einleitungsseite „{page}“ fehlt.',
    recording:
      'Die Datei wurde nicht gespeichert: Eine Aufnahme ({language}) der Einleitungsseite „{page}“ fehlt.',
    unusedPicture: 'Die Datei wurde nicht gespeichert: Ein Bild, das die Karte nennt, fehlt.',
    unusedRecording: 'Die Datei wurde nicht gespeichert: Eine Aufnahme, die die Karte nennt, fehlt.',
    film: 'Die Datei wurde nicht gespeichert: Ein Video der Einleitungsseite „{page}“ fehlt.',
    unusedFilm: 'Die Datei wurde nicht gespeichert: Ein Video, das die Karte nennt, fehlt.',
    unusedSubtitles: 'Die Datei wurde nicht gespeichert: Untertitel, die die Karte nennt, fehlen.',
    unusedGraphics: 'Die Datei wurde nicht gespeichert: Eine Grafik, die die Karte nennt, fehlt.',
    fix: 'Füge es in „{stage}“ auf dem Reiter „{tab}“ neu hinzu oder entferne es.',
  },
  loadTip:
    'Eine mit „In Datei speichern“ gespeicherte Karte oder eine Karte des alten Spiels: ZIP, RAR, C2M, Setup-EXE oder eine einzelne map.dat.',
  folderTip: 'Ein Kartenordner: aus „Meine Karten“ kopiert oder aus dem alten Spiel, mit der Datei map.dat.',
  loading: 'Lade „{file}“…',
  progress: '„{file}“: {step}',
  cancel: 'Abbrechen',
  cancelled: 'Laden von „{file}“ abgebrochen. In „Meine Karten“ hat sich nichts geändert.',
  loaded: 'Karte „{name}“ geladen.',
  loadedRenamed: 'Karte als „{name}“ geladen: In der Liste steht schon eine Karte mit diesem Namen.',
  replaced: 'Karte „{name}“ ersetzt. Ihr vorheriger Stand liegt in den Versionen dieser Karte.',
  draft: 'Es ist ein Entwurf. {reason}',
  refused: 'Die Datei „{file}“ wurde nicht geladen. {reason}',
  refusedFolder: 'Der Ordner „{file}“ wurde nicht geladen. {reason}',
  refusal: {
    tooLarge: 'Die Datei ist größer als die größte Karte ({size} MiB).',
    noMap: 'Diese Datei enthält keine im Editor gespeicherte Karte.',
    damaged: 'Die Datei ist beschädigt oder unvollständig.',
    locked: 'Die Datei ist verschlüsselt oder auf eine Weise gepackt, die das Spiel nicht lesen kann.',
    overfull: 'Die Datei enthält mehr, als eine Karte fasst.',
    badName:
      'Die Datei enthält einen Eintrag mit unzulässigem Namen oder eine Verknüpfung statt einer Datei.',
    sameName: 'Die Datei enthält zwei Einträge mit demselben Namen.',
    severalMaps: 'Die Datei enthält zwei oder mehr Karten. Lade jede aus einer eigenen Datei.',
    assets: 'Ein Bild oder eine Aufnahme der Karte fehlt darin, oder eines davon ist beschädigt.',
    language:
      'Ihre Texte sind in einer Sprache geschrieben, die diese Version des Editors nicht kennt: {language}.',
    full: 'Nicht genug Platz für diese Karte ({needs} MiB).',
    failed: 'Die Karte ließ sich nicht laden.',
    changed: 'Diese Karte wurde inzwischen in einem anderen Fenster geändert. Lade die Datei noch einmal.',
    notKept: 'Deine Karte ließ sich nicht zuerst als Version sichern, darum wurde sie nicht ersetzt.',
    openNotSaved: 'Die geöffnete Karte ließ sich nicht speichern, darum wurde sie nicht ersetzt.',
    noDataPack:
      'Diese Version des Spiels kennt ihr Datenpaket nicht, deshalb lädt sie keine Karte aus einer Datei.',
    noOriginalMap:
      'Darin ist keine Karte. Wähle eine mit „In Datei speichern“ gespeicherte Datei oder ein Archiv mit einem Kartenordner des alten Spiels, in dem map.dat liegt.',
    noMapInFolder:
      'Darin ist keine Karte. Wähle einen aus „Meine Karten“ kopierten Kartenordner oder einen des alten Spiels, in dem map.dat liegt.',
    severalInFolder: 'In diesem Ordner liegen mehrere Karten. Wähle den Ordner einer einzelnen Karte.',
    emptyFolder: 'In diesem Ordner sind keine Dateien. Wähle den Ordner, in dem die Karte liegt.',
    brokenMapDat:
      'Ich kann das Gelände der Karte nicht lesen: Die Datei map.dat ist beschädigt oder stammt aus einem anderen Spiel.',
  },
  held: {
    title: 'Diese Karte hast du schon',
    unnamed: 'Karte',
    verdict: {
      identical: 'Die Karte „{name}“ aus dieser Datei ist schon in „Meine Karten“, in derselben Version.',
      newer: 'Die Datei enthält eine neuere Version der Karte „{name}“.',
      older: 'Die Datei enthält eine ältere Version der Karte „{name}“ als deine.',
      diverged:
        'Die Datei enthält eine andere Kopie derselben Version der Karte „{name}“: dieselbe Speichernummer, aber anderer Inhalt. Vielleicht hat jemand die Karte neben dir bearbeitet.',
    },
    incoming: 'In der Datei',
    yours: 'Deine',
    noVersion: 'ohne Versionsnamen',
    revision: 'Speicherung {revision}',
    saved: 'gespeichert {date}',
    author: 'Autor: {author}',
    olderWarning: 'Ersetzen setzt deine Karte auf die ältere Version zurück.',
    divergedWarning: 'Ersetzen setzt die Kopie aus der Datei an die Stelle deiner.',
    savedGames:
      'Spielstände auf deiner Karte lassen sich dann nicht mehr laden, denn die Karte aus der Datei hat andere Regeln.',
    binned: 'Deine Karte liegt im Papierkorb. Ersetzen holt sie heraus.',
    open: 'Diese Karte ist im Editor geöffnet. Nach dem Ersetzen öffnet sie sich neu.',
    kept: 'Vor dem Ersetzen sichert der Editor deine Karte als automatische Version „Vor dem Import“.',
    notReplaceable:
      'Diese Karte stammt aus dem Katalog oder aus dem alten Spiel, darum lässt sie sich nicht ersetzen. Du kannst beide behalten.',
    replace: 'Ersetzen',
    keepBoth: 'Beide behalten',
    cancel: 'Abbrechen',
    close: 'Schließen',
    openHeld: 'Öffnen',
  },
  choose: {
    title: 'Welche Karten laden?',
    subtitle: {
      one: 'In „{name}“ ist {count} Karte',
      few: 'In „{name}“ sind {count} Karten',
      many: 'In „{name}“ sind {count} Karten',
    },
    note: 'Jede angehakte Karte kommt als eigene Kopie in „Meine Karten“. Die Datei auf der Festplatte bleibt unverändert.',
    unconverted: 'Diese Karte lässt sich nicht laden. {reason}',
    load: 'Angehakte laden',
    cancel: 'Abbrechen',
  },
  several: {
    title: {
      one: '{done} von {count} Karte geladen',
      few: '{done} von {count} Karten geladen',
      many: '{done} von {count} Karten geladen',
    },
    note: 'Jede geladene Karte ist eine Kopie im neuen Format, schon in „Meine Karten“ gespeichert. Die Datei auf der Festplatte bleibt unverändert.',
    notes:
      'Nicht übernommen: {lost}, geändert: {changed}. Die Einzelheiten siehst du, wenn du diese Karte öffnest.',
    whole: 'Alles wurde übernommen.',
    draft: 'Entwurf: {reason}',
    ok: 'OK',
  },
  converted: {
    title: 'Karte geladen',
    intro:
      'Das ist eine Kopie im neuen Format, schon in „Meine Karten“ gespeichert. Die Datei auf der Festplatte bleibt unverändert, und der Editor speichert keine Karten im alten Format.',
    terrainOnly:
      'Nur das Gelände wurde geladen. Um die ganze Karte zu laden, wähle ihren Ordner und nicht die Datei map.dat allein.',
    draft: 'Die Kopie ist ein Entwurf. Das Spiel lädt sie nicht, bis du das behebst: {reason}',
    lost: 'Nicht übernommen',
    resolved: 'Ausgelassene oder ersetzte Regelzeilen',
    resolvedLine: {
      dropped: 'Regel {rule}, Aktion {line}: ausgelassen, weil das Spiel sie nicht ausführen kann.',
      always:
        'Regel {rule}, Bedingung {line}: als „sofort“ gespeichert, weil das Spiel sie immer als erfüllt ansieht.',
      never:
        'Regel {rule}, Bedingung {line}: als „nie“ gespeichert, weil das Spiel sie nie als erfüllt ansieht.',
    },
    changed: 'Bei der Umwandlung geändert',
    recordings: 'Sprecheraufnahmen im Format Ogg Opus gespeichert: {count}, zusammen {size} MiB.',
    roads: 'Gemalte Straßen sind jetzt Straßen, auf denen die Siedler gehen.',
    neverHolds:
      'Regeln, deren Bedingung das Spiel nie erfüllt, als Regeln gespeichert, die nie greifen: {count}.',
    keptGroups:
      'Zählungen von Fahrzeugen und Gebäuden, die den Gezählten die Gruppe 12345 gaben, zählen jetzt ohne Umgruppieren, die Gezählten bleiben also in ihren Gruppen: {count}.',
    filmlessEnd:
      'Enden mit einem Film, den die Kampagne nicht hat, als einfache Enden gespeichert. Spielst du allein nach einer Niederlage oder einem Sieg weiter, übergeht das Spiel sie jetzt, statt die Karte zu verlassen: {count}.',
    roundedTimes:
      'Zeiten aus Computerplänen, die zwischen zwei vollen Sekunden lagen, auf die nächste Sekunde gerundet: {count}.',
    ok: 'OK',
    whole: 'Die Karte „{name}“ wurde als Kopie im neuen Format geladen. Alles wurde übernommen.',
  },
} as const satisfies EditorMessages['mapFile'];
