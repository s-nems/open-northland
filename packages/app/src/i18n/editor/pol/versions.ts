import type { EditorMessages } from '../eng/index.js';

export const versions = {
  open: 'Wersje',
  openTip: 'Zachowane kopie całej mapy, do których możesz wrócić',
  chipTip: 'Teraz: {version}. Wersje to zachowane kopie całej mapy, do których możesz wrócić',
  title: 'Wersje',
  close: 'Wróć do mapy',
  current: {
    named: 'Teraz: {version}',
    none: 'Teraz: jeszcze bez nazwanej wersji',
  },
  changed: '{label} + zmiany',
  name: {
    label: 'Nazwa wersji',
    action: 'Nazwij wersję',
    tip: 'Zapisuje mapę i zachowuje ją jako wersję o tej nazwie',
    empty: 'Wpisz nazwę wersji.',
    long: {
      one: 'Nazwa wersji może mieć najwyżej {count} znak.',
      few: 'Nazwa wersji może mieć najwyżej {count} znaki.',
      many: 'Nazwa wersji może mieć najwyżej {count} znaków.',
    },
  },
  named: 'Nazwane wersje',
  auto: {
    heading: 'Wersje automatyczne ({count})',
    about:
      'Edytor sam zachowuje mapę na początku każdej sesji edycji oraz przed przywróceniem, importem i aktualizacją formatu. Trzyma {count} ostatnich.',
  },
  reason: {
    session: 'Początek sesji',
    beforeRestore: 'Przed przywróceniem',
    beforeImport: 'Przed importem',
    beforeMigration: 'Przed aktualizacją formatu',
  },
  now: { same: 'teraz', changed: 'teraz, ze zmianami' },
  basedOn: 'na podstawie {label}',
  revision: 'Zapis nr {revision}',
  release: 'wydanie {release}',
  format: 'format mapy {format}',
  kib: '{size} KiB',
  mib: '{size} MiB',
  autoCalled: '{reason}, {date}',
  action: {
    restore: 'Przywróć',
    openAsMap: 'Otwórz jako osobną mapę',
    restoreTip: 'Mapa wraca do tej wersji. Jej obecny stan zostaje zachowany.',
    openAsMapTip:
      'Zapisuje tę wersję jako nową, osobną mapę w „Moich mapach”. Ta mapa i jej wersje się nie zmieniają.',
    download: 'Pobierz',
    remove: 'Usuń',
  },
  newerTip:
    'Zapisana w nowszym wydaniu gry (format mapy {format}). Zaktualizuj grę, żeby ją przywrócić albo otworzyć.',
  restore: {
    title: 'Przywrócić „{version}”?',
    body: 'Mapa przyjmie zawartość tej wersji. Jej obecny stan edytor najpierw zachowa jako wersję automatyczną „{before}”, więc niczego nie stracisz.',
    others: 'Pozostałe wersje zostają na liście i do każdej możesz wrócić.',
    unsaved: 'Niezapisane zmiany zostaną najpierw zapisane.',
    confirm: 'Przywróć',
    cancel: 'Anuluj',
    failed: 'Nie przywrócono wersji.',
  },
  restored: {
    notice:
      'Przywrócono „{version}”. Poprzedni stan mapy jest zachowany jako wersja automatyczna „{before}”.',
    undo: 'Cofnij przywrócenie',
    show: 'Pokaż wersje',
  },
  remove: {
    title: 'Usunąć „{version}”?',
    trash: 'Wersja trafi do kosza systemu.',
    permanent: 'Wersja zniknie na zawsze. Tego nie da się cofnąć.',
    confirm: 'Usuń',
    cancel: 'Anuluj',
  },
  toast: {
    named: 'Zachowano wersję „{version}”.',
    removed: 'Usunięto wersję „{version}”.',
    trashed: 'Wersja „{version}” trafiła do kosza.',
    removeFailed: 'Nie udało się usunąć wersji.',
  },
  failure: {
    notSaved: 'Mapa się nie zapisała, więc wersja nie dostała nazwy.',
    notKept: 'Mapa zapisała się z tą nazwą wersji, ale nie udało się zachować jej kopii.',
    full: 'Brakuje miejsca.',
    missing: 'Tej wersji już nie ma. Może ktoś usunął ją w innym oknie.',
    removed: 'Tej mapy nie ma już w „Moich mapach” albo leży w koszu.',
    changed: 'W międzyczasie mapę zapisano w innym oknie.',
    newer: 'Zapisano ją w nowszym wydaniu gry (format mapy {format}), którego to wydanie nie odczyta.',
    beforeNotKept: 'Nie udało się najpierw zachować obecnego stanu mapy jako wersji.',
    failed: 'Nie udało się zapisać mapy.',
    noDataPack: 'To wydanie gry nie zna swojej paczki danych, więc nie otworzy wersji jako mapy.',
    notOpened: 'Nie otwarto wersji jako mapy.',
  },
  total: 'Wersje tej mapy zajmują razem {size}.',
  empty:
    'Wersja to zachowana kopia całej mapy, do której możesz wrócić. Mapa, nad którą pracujesz, zapisuje się dalej jak zwykle.',
  noNamed: 'Nie ma jeszcze nazwanych wersji.',
  nameInEditor: 'Nową wersję nazwiesz w edytorze: otwórz mapę i kliknij przycisk wersji obok jej nazwy.',
  unavailable: 'Nie udało się odczytać wersji.',
} as const satisfies EditorMessages['versions'];
