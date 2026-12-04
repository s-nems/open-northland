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
  editorDropped: {
    newer:
      'Notatki edytora tej mapy pochodzą z nowszego wydania, więc je pominięto: oznaczenia „Tak ma być” i zakończenie gry odczytano z mapy na nowo. Zapisanie mapy zastąpi je obecnymi notatkami edytora.',
    unreadable:
      'Nie udało się odczytać notatek edytora tej mapy, więc je pominięto: oznaczenia „Tak ma być” i zakończenie gry odczytano z mapy na nowo. Zapisanie mapy zastąpi je obecnymi notatkami edytora.',
  },
  missing: {
    mapPicture: 'Nie zapisano pliku: brakuje obrazu mapy.',
    picture: 'Nie zapisano pliku: brakuje obrazu ze strony odprawy „{page}”.',
    recording: 'Nie zapisano pliku: brakuje nagrania ({language}) ze strony odprawy „{page}”.',
    unusedPicture: 'Nie zapisano pliku: brakuje obrazu, który mapa wymienia.',
    unusedRecording: 'Nie zapisano pliku: brakuje nagrania, które mapa wymienia.',
    fix: 'Wstaw go ponownie albo usuń w „{stage}”, na karcie „{tab}”.',
  },
  loadTip:
    'Mapa zapisana przez „Zapisz do pliku” albo mapa starej gry: ZIP, RAR, C2M, EXE instalatora albo sam plik map.dat.',
  folderTip: 'Folder mapy starej gry, w którym leży plik map.dat.',
  loading: 'Wczytuję „{file}”…',
  progress: '„{file}”: {step}',
  cancel: 'Anuluj',
  cancelled: 'Przerwano wczytywanie „{file}”. W „Moich mapach” nic się nie zmieniło.',
  loaded: 'Wczytano mapę „{name}”.',
  loadedRenamed: 'Wczytano mapę jako „{name}”: na liście jest już mapa o tej nazwie.',
  draft: 'To wersja robocza. {reason}',
  refused: 'Nie wczytano pliku „{file}”. {reason}',
  refusedFolder: 'Nie wczytano folderu „{file}”. {reason}',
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
    language: 'Jego teksty są pisane w języku, którego ta wersja edytora nie zna: {language}.',
    full: 'Za mało miejsca na tę mapę ({needs} MiB).',
    failed: 'Nie udało się wczytać mapy.',
    noDataPack: 'Ta wersja gry nie zna swojej paczki danych, więc nie wczyta mapy z pliku.',
    noOriginalMap:
      'Nie ma w nim mapy. Mapa starej gry to folder z plikiem map.dat: wybierz archiwum, w którym jest taki folder.',
    noMapDat: 'Brakuje w nim pliku map.dat, czyli terenu mapy. Wybierz folder, w którym leży map.dat.',
    emptyFolder: 'W tym folderze nie ma plików. Wybierz folder, w którym leży map.dat.',
    brokenMapDat: 'Nie umiem odczytać terenu mapy: plik map.dat jest uszkodzony albo pochodzi z innej gry.',
  },
  choose: {
    title: 'Które mapy wczytać?',
    subtitle: {
      one: 'W „{name}” jest {count} mapa',
      few: 'W „{name}” są {count} mapy',
      many: 'W „{name}” jest {count} map',
    },
    note: 'Każda zaznaczona mapa trafi do „Moich map” jako osobna kopia. Plik na dysku zostaje bez zmian.',
    unconverted: 'Tej mapy nie da się wczytać. {reason}',
    load: 'Wczytaj zaznaczone',
    cancel: 'Anuluj',
  },
  several: {
    title: {
      one: 'Wczytano {done} z {count} mapy',
      few: 'Wczytano {done} z {count} map',
      many: 'Wczytano {done} z {count} map',
    },
    note: 'Każda wczytana mapa jest kopią w nowym formacie, już zapisaną w „Moich mapach”. Plik na dysku zostaje bez zmian.',
    notes: 'Nie przeniesiono: {lost}, zmieniono: {changed}. Szczegóły zobaczysz, gdy otworzysz tę mapę.',
    whole: 'Wszystko się przeniosło.',
    draft: 'Wersja robocza: {reason}',
    ok: 'OK',
  },
  converted: {
    title: 'Mapa wczytana',
    intro:
      'To kopia w nowym formacie, już zapisana w „Moich mapach”. Plik na dysku zostaje bez zmian, a edytor nie zapisuje map w starym formacie.',
    terrainOnly: 'Wczytano sam teren. Żeby wczytać całą mapę, wybierz jej folder, a nie sam plik map.dat.',
    draft: 'Kopia jest wersją roboczą. Gra jej nie wczyta, dopóki tego nie poprawisz: {reason}',
    lost: 'Nie przeniesiono',
    resolved: 'Linie reguł pominięte albo zastąpione',
    resolvedLine: {
      dropped: 'Reguła {rule}, skutek {line}: pominięty, bo gra nie może go wykonać.',
      always: 'Reguła {rule}, warunek {line}: zapisany jako „od razu”, bo gra zawsze uznaje go za spełniony.',
      never: 'Reguła {rule}, warunek {line}: zapisany jako „nigdy”, bo gra nigdy nie uznaje go za spełniony.',
    },
    changed: 'Zmieniono przy konwersji',
    recordings: 'Nagrania lektora zapisane w formacie Ogg Opus: {count}, razem {size} MiB.',
    roads: 'Namalowane drogi są teraz drogami, po których chodzą osadnicy.',
    neverHolds:
      'Reguły, których warunku gra nigdy nie spełnia, zapisane jako reguły, które nigdy nie zachodzą: {count}.',
    keptGroups:
      'Liczenia wehikułów i budynków, które dawały policzonym grupę 12345, teraz liczą bez zmiany grup, więc policzone zostają w swoich grupach: {count}.',
    filmlessEnd:
      'Zakończenia z filmem, którego kampania nie ma, zapisane jako zwykłe zakończenia. Gdy grasz sam dalej po porażce lub zwycięstwie, gra teraz je pomija zamiast opuszczać mapę: {count}.',
    roundedTimes:
      'Czasy z planów komputera, które nie wypadały w pełnej sekundzie, zaokrąglone do najbliższej sekundy: {count}.',
    ok: 'OK',
    whole: 'Mapa „{name}” wczytana jako kopia w nowym formacie. Wszystko się przeniosło.',
  },
} as const satisfies EditorMessages['mapFile'];
