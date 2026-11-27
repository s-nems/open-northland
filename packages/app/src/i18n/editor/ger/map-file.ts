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
    'Eine Karte, die früher mit „In Datei speichern“ gespeichert wurde, auf diesem oder einem anderen Computer.',
  loading: 'Lade „{file}“…',
  loaded: 'Karte „{name}“ geladen.',
  loadedRenamed: 'Karte als „{name}“ geladen: In der Liste steht schon eine Karte mit diesem Namen.',
  draft: 'Es ist ein Entwurf. {reason}',
  refused: 'Die Datei „{file}“ wurde nicht geladen. {reason}',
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
    full: 'Nicht genug Platz für diese Karte ({needs} MiB).',
    failed: 'Die Karte ließ sich nicht laden.',
    noDataPack:
      'Diese Version des Spiels kennt ihr Datenpaket nicht, deshalb lädt sie keine Karte aus einer Datei.',
    oneFile: 'Wähle eine Datei mit einer Karte.',
  },
} as const satisfies EditorMessages['mapFile'];
