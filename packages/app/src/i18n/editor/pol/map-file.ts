import type { EditorMessages } from '../eng/index.js';

export const mapFile = {
  name: '{name}.zip',
  draftName: '{name} (wersja robocza).zip',
  unnamed: 'Mapa',
  saving: 'Zapisuję plik…',
  saved: 'Zapisano plik „{file}”.',
  savedAsOpen:
    'Zapisano plik „{file}” z mapą taką, jak jest teraz otwarta. „Moje mapy” mają nadal ostatni zapis.',
  savedCopy: 'Zapisano plik „{file}”. Tej kopii nie ma jeszcze w „Moich mapach”.',
  saveFailed: 'Nie udało się zapisać pliku z mapą.',
  loadTip: 'Mapa zapisana wcześniej przez „Zapisz do pliku”, na tym albo innym komputerze.',
  loading: 'Wczytuję „{file}”…',
  loaded: 'Wczytano mapę „{name}”.',
  loadedCopy: 'Wczytano mapę jako „{name}”: „Moje mapy” mają już tę mapę, więc to jej kopia.',
  draft: 'To wersja robocza. {reason}',
  refused: 'Nie wczytano pliku „{file}”. {reason}',
  refusal: {
    tooLarge: 'Plik jest większy niż największa mapa ({size} MiB).',
    noMap: 'W tym pliku nie ma mapy zapisanej w edytorze.',
    damaged: 'Plik jest uszkodzony albo niepełny.',
    locked: 'Plik jest zaszyfrowany albo spakowany sposobem, którego gra nie odczyta.',
    overfull: 'Plik zawiera więcej, niż mieści jedna mapa.',
    badName: 'Plik zawiera wpis o niedozwolonej nazwie albo skrót zamiast pliku.',
    sameName: 'Plik zawiera dwa wpisy o tej samej nazwie.',
    severalMaps: 'W pliku są dwie mapy albo więcej. Każdą wczytaj z osobnego pliku.',
    assets: 'Brakuje w nim obrazu albo nagrania mapy albo któryś z nich jest uszkodzony.',
    full: 'Za mało miejsca na tę mapę ({needs} MiB).',
    failed: 'Nie udało się wczytać mapy.',
    noDataPack: 'Ta wersja gry nie zna swojej paczki danych, więc nie wczyta mapy z pliku.',
    oneFile: 'Wybierz jeden plik z mapą.',
  },
} as const satisfies EditorMessages['mapFile'];
