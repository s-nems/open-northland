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
    unliftable:
      'Notatki edytora tej mapy pochodzą ze starszego wydania i nie dało się ich przenieść do obecnego, więc je pominięto: oznaczenia „Tak ma być” i zakończenie gry odczytano z mapy na nowo. Zapisanie mapy zastąpi je obecnymi notatkami edytora.',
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
  folderTip: 'Folder mapy: skopiowany z „Moich map” albo ze starej gry, z plikiem map.dat.',
  loading: 'Wczytuję „{file}”…',
  progress: '„{file}”: {step}',
  cancel: 'Anuluj',
  cancelled: 'Przerwano wczytywanie „{file}”. W „Moich mapach” nic się nie zmieniło.',
  loaded: 'Wczytano mapę „{name}”.',
  loadedRenamed: 'Wczytano mapę jako „{name}”: na liście jest już mapa o tej nazwie.',
  replaced: 'Zastąpiono mapę „{name}”. Jej poprzedni stan jest w wersjach tej mapy.',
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
    changed: 'W międzyczasie tę mapę zmieniono w innym oknie. Wczytaj plik jeszcze raz.',
    notKept: 'Nie udało się najpierw zachować twojej mapy jako wersji, więc jej nie zastąpiono.',
    openNotSaved: 'Nie udało się zapisać otwartej mapy, więc jej nie zastąpiono.',
    noDataPack: 'Ta wersja gry nie zna swojej paczki danych, więc nie wczyta mapy z pliku.',
    noOriginalMap:
      'Nie ma w nim mapy. Wybierz plik zapisany przez „Zapisz do pliku” albo archiwum z folderem mapy starej gry, w którym jest map.dat.',
    noMapInFolder:
      'Nie ma w nim mapy. Wybierz folder mapy skopiowany z „Moich map” albo folder mapy starej gry, w którym jest map.dat.',
    severalInFolder: 'W tym folderze jest kilka map. Wybierz folder jednej z nich.',
    emptyFolder: 'W tym folderze nie ma plików. Wybierz folder, w którym leży mapa.',
    brokenMapDat: 'Nie umiem odczytać terenu mapy: plik map.dat jest uszkodzony albo pochodzi z innej gry.',
  },
  held: {
    title: 'Masz już tę mapę',
    unnamed: 'Mapa',
    verdict: {
      identical: 'Mapa „{name}” z tego pliku jest już w „Moich mapach”, w tej samej wersji.',
      newer: 'W pliku jest nowsza wersja mapy „{name}”.',
      older: 'W pliku jest starsza wersja mapy „{name}” niż twoja.',
      diverged:
        'W pliku jest inna kopia tej samej wersji mapy „{name}”: ten sam numer zapisu, ale inna zawartość. Ktoś mógł zmieniać mapę równolegle z tobą.',
    },
    incoming: 'W pliku',
    yours: 'Twoja',
    noVersion: 'bez nazwy wersji',
    revision: 'zapis nr {revision}',
    saved: 'zapisana {date}',
    author: 'autor: {author}',
    olderWarning: 'Zastąpienie cofnie twoją mapę do starszej wersji.',
    divergedWarning: 'Zastąpienie wstawi kopię z pliku w miejsce twojej.',
    savedGames: 'Zapisane gry z twojej mapy przestaną się wczytywać, bo mapa z pliku ma inne reguły.',
    binned: 'Twoja mapa leży w koszu. Zastąpienie wyjmie ją z kosza.',
    open: 'Ta mapa jest otwarta w edytorze. Po zastąpieniu otworzy się na nowo.',
    kept: 'Przed zastąpieniem edytor zachowa twoją mapę jako wersję automatyczną „Przed importem”.',
    notReplaceable:
      'Ta mapa pochodzi z katalogu albo ze starej gry, więc nie da się jej zastąpić. Możesz zachować obie.',
    replace: 'Zastąp',
    keepBoth: 'Zachowaj obie',
    cancel: 'Anuluj',
    close: 'Zamknij',
    openHeld: 'Otwórz',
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
