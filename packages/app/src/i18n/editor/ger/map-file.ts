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
      'The editor notes of this map come from a newer release, so they are left out: its "Intended" marks and how the match ends are read from the map anew. Saving the map replaces them with the ones the editor has now.',
    unreadable:
      'The editor notes of this map could not be read, so they are left out: its "Intended" marks and how the match ends are read from the map anew. Saving the map replaces them with the ones the editor has now.',
  },
  missing: {
    mapPicture: 'Die Datei wurde nicht gespeichert: Das Bild der Karte fehlt.',
    picture: 'Die Datei wurde nicht gespeichert: Ein Bild der Einleitungsseite „{page}“ fehlt.',
    recording:
      'Die Datei wurde nicht gespeichert: Eine Aufnahme ({language}) der Einleitungsseite „{page}“ fehlt.',
    unusedPicture: 'Die Datei wurde nicht gespeichert: Ein Bild, das die Karte nennt, fehlt.',
    unusedRecording: 'Die Datei wurde nicht gespeichert: Eine Aufnahme, die die Karte nennt, fehlt.',
    fix: 'Füge es in „{stage}“ auf dem Reiter „{tab}“ neu hinzu oder entferne es.',
  },
  loadTip:
    'Eine mit „In Datei speichern“ gespeicherte Karte oder eine Karte des alten Spiels: ZIP, RAR, C2M, Setup-EXE oder eine einzelne map.dat.',
  folderTip: 'Ein Kartenordner des alten Spiels, in dem die Datei map.dat liegt.',
  loading: 'Lade „{file}“…',
  progress: '„{file}“: {step}',
  cancel: 'Abbrechen',
  cancelled: 'Laden von „{file}“ abgebrochen. In „Meine Karten“ hat sich nichts geändert.',
  loaded: 'Karte „{name}“ geladen.',
  loadedRenamed: 'Karte als „{name}“ geladen: In der Liste steht schon eine Karte mit diesem Namen.',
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
    language: 'Its texts are written for a language this version of the editor does not know: {language}.',
    full: 'Nicht genug Platz für diese Karte ({needs} MiB).',
    failed: 'Die Karte ließ sich nicht laden.',
    noDataPack:
      'Diese Version des Spiels kennt ihr Datenpaket nicht, deshalb lädt sie keine Karte aus einer Datei.',
    noOriginalMap:
      'Darin ist keine Karte. Eine Karte des alten Spiels ist ein Ordner mit der Datei map.dat: Wähle ein Archiv, in dem ein solcher Ordner liegt.',
    noMapDat:
      'Darin fehlt die Datei map.dat, also das Gelände der Karte. Wähle den Ordner, in dem map.dat liegt.',
    emptyFolder: 'In diesem Ordner sind keine Dateien. Wähle den Ordner, in dem map.dat liegt.',
    brokenMapDat:
      'Ich kann das Gelände der Karte nicht lesen: Die Datei map.dat ist beschädigt oder stammt aus einem anderen Spiel.',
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
    resolved: 'Rule lines left out or replaced',
    resolvedLine: {
      dropped: 'Rule {rule}, action {line}: left out, because the game cannot act on it.',
      always: 'Rule {rule}, condition {line}: saved as "at once", because the game always meets it.',
      never: 'Rule {rule}, condition {line}: saved as "never", because the game never meets it.',
    },
    changed: 'Bei der Umwandlung geändert',
    recordings: 'Sprecheraufnahmen im Format Ogg Opus gespeichert: {count}, zusammen {size} MiB.',
    roads: 'Gemalte Straßen sind jetzt Straßen, auf denen die Siedler gehen.',
    neverHolds:
      'Regeln, deren Bedingung das Spiel nie erfüllt, als Regeln gespeichert, die nie greifen: {count}.',
    roundedTimes: 'Computer plan times between two whole seconds, rounded to the nearest second: {count}.',
    ok: 'OK',
    whole: 'Die Karte „{name}“ wurde als Kopie im neuen Format geladen. Alles wurde übernommen.',
  },
} as const satisfies EditorMessages['mapFile'];
