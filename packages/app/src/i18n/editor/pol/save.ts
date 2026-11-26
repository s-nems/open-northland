export const save = {
  label: 'Stan zapisu mapy',
  state: {
    copy: 'Kopia, niezapisana',
    unsaved: 'Niezapisane zmiany',
    saving: 'Zapisywanie…',
    savingCopy: 'Zapisuję kopię…',
    saved: 'Zapisano',
    failed: 'Nie zapisano',
  },
  tipSavedAt: '{state}. Ostatni zapis: {time}',
  about: {
    copy: 'To kopia mapy z gry. Zapis doda ją do „Moich map” jako nową mapę, a mapa z gry zostanie bez zmian.',
    mission: 'Kopia to osobna mapa poza kampanią.',
    missionWithSubMaps: 'Kopia to osobna mapa poza kampanią, z mapami podrzędnymi tej mapy.',
    unsaved: 'Mapa ma zmiany, których nie ma jeszcze w „Moich mapach”.',
    saving: 'Zapisuję mapę…',
    saved: 'Mapa jest zapisana w „Moich mapach”. W grze znajdziesz ją na liście map.',
  },
  lastSave: 'Ostatni zapis: {time}.',
  cause: {
    library:
      'Za mało miejsca w bibliotece map: zajęte {used} z {budget} MiB, ta mapa potrzebuje {needs} MiB.',
    browser: 'Za mało miejsca w przeglądarce na tę mapę ({needs} MiB).',
    disk: 'Za mało miejsca na dysku na tę mapę ({needs} MiB).',
    changed:
      'Tę mapę zapisano w międzyczasie w innym oknie: w „Moich mapach” jest teraz tamta wersja. Żeby jej nie nadpisać, edytor nie zapisze na niej twoich zmian.',
    removed: 'Zapisaną mapę usunięto w międzyczasie z „Moich map”, na przykład w innym oknie.',
    failed: 'Nie udało się zapisać mapy.',
  },
  details: 'Szczegóły',
  storedIntact: 'Ostatni zapis z {time} jest nienaruszony.',
  notStoredYet: 'Tej mapy nie ma jeszcze w „Moich mapach”.',
  changesKept:
    'Twoje zmiany są w otwartym edytorze: pracujesz dalej, cofanie działa. Przepadną dopiero, gdy zamkniesz edytor bez zapisu.',
  unsavedSteps: {
    one: 'Niezapisane: {count} zmiana.',
    few: 'Niezapisane: {count} zmiany.',
    many: 'Niezapisane: {count} zmian.',
  },
  action: {
    save: 'Zapisz',
    saveCopy: 'Zapisz kopię',
    retry: 'Spróbuj ponownie',
    saveAsNew: 'Zapisz jako nową mapę',
    openStored: 'Wczytaj zapisaną wersję',
  },
  saveKey: 'Ctrl+S',
  toast: {
    saved: 'Mapa zapisana.',
    savedCopy: 'Mapa zapisana w „Moich mapach” jako „{name}”.',
    failed: 'Nie udało się zapisać mapy. Powód jest pod „Nie zapisano” na górnym pasku.',
  },
  leave: {
    title: 'Mapa nie jest zapisana',
    copy: 'To kopia mapy z gry, której nie ma jeszcze w „Moich mapach”.',
    lose: 'Jeśli wyjdziesz bez zapisu, niezapisane zmiany przepadną.',
    stay: 'Zostań w edytorze',
    discard: 'Wyjdź bez zapisu',
    saveAndLeave: 'Zapisz i wyjdź',
    saveAsNewAndLeave: 'Zapisz jako nową mapę i wyjdź',
  },
  openStored: {
    title: 'Wczytać zapisaną wersję?',
    body: 'Edytor otworzy mapę tak, jak jest zapisana w „Moich mapach”. Zmiany z tego okna przepadną.',
    cancel: 'Anuluj',
  },
  noDataPack: 'Ta wersja gry nie zna swojej paczki danych, więc edytor nie otworzy mapy z gry jako kopii.',
} as const;
