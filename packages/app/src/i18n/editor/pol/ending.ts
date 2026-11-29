import type { EditorMessages } from '../eng/index.js';

const forms = (one: string, few: string, many: string) => ({ one, few, many });

export const ending = {
  waiting: 'czeka na graczy',
  unwritten: 'nie zapisano',
  byRules: 'decydują reguły mapy',
  byLastStanding: 'do ostatniego na mapie',
  more: 'Szczegóły',
  less: 'Zwiń',
  noWin: 'Żadna reguła nie daje wygranej. Gra mimo to wczyta mapę.',
  detail: {
    lastStanding:
      'Wygrywa ostatni gracz albo ostatnia drużyna na mapie. Gra pilnuje tego sama, więc edytor niczego nie zapisuje.',
    rivals: 'Wygrywa {human}, gdy odpadną: {rivals}.',
    otherHumans:
      'Wygrywa tylko {human}. Inni gracze sterowani przez człowieka liczą się jako rywale: {others}.',
    goodsRow: 'Wygrywa, kto pierwszy zbierze {goods}. To wiersz tabeli celów mapy, bez reguł.',
    goodsRule: 'Wygrywa {human}, gdy zbierze {goods}.',
    goodsItem: '{amount} × {good}',
    peopleRow: 'Wygrywa, kto pierwszy będzie miał {people}. To wiersz tabeli celów mapy, bez reguł.',
    peopleRule: 'Wygrywa {human}, gdy będzie miał {people}.',
    timeWon: 'Po {time} gry {human} wygrywa.',
    timeLost: 'Po {time} gry {human} przegrywa i wszystkie reguły się wyłączają.',
    ownRules: 'O wyniku decydują twoje reguły ze skutkami „wygrywa” i „przegrywa”.',
    written: 'Edytor zapisał to jako zwykłą regułę w folderze {folder}.',
    edited:
      'Reguły w folderze {folder} różnią się od tego, co edytor zapisałby dla obecnych graczy: zmieniłeś je albo zmienili się gracze.',
    editedRows: 'Wiersze tabeli celów, które kończą grę, zmieniłeś po tym, jak zapisał je edytor.',
    waits:
      'Najpierw dodaj graczy: gracza sterowanego przez człowieka i jego rywala. Edytor zapisze regułę „{choice}”, gdy będą na mapie.',
    openPlayers: 'Otwórz etap Gracze',
    verdictRules:
      'Reguły tej mapy ogłaszają wygraną albo porażkę, więc gra nie dodaje swojej zasady „Ostatni na mapie”: o końcu decydują te reguły.',
    noVerdictRules:
      'Żadna reguła nie ogłasza wygranej ani porażki i żaden wiersz tabeli celów nie liczy towarów ani ludzi, więc gra kończy mecz zasadą „Ostatni na mapie”.',
    allies: 'Nie muszą odpaść ci, którzy na starcie są w przyjaźni z {human}: {allies}.',
    unwritten: 'Reguła tego zakończenia nie jest zapisana: cofnąłeś zapis edytora.',
    write: 'Zapisz regułę',
  },
  inhabitants: forms('{count} mieszkańca', '{count} mieszkańców', '{count} mieszkańców'),
  soldiers: forms('{count} żołnierza', '{count} żołnierzy', '{count} żołnierzy'),
  fields: {
    amount: 'Ile',
    goods: 'Towary, wszystkie naraz',
    addGood: 'Dodaj towar…',
    removeGood: 'Usuń: {name}',
    people: 'Kogo',
    inhabitants: 'mieszkańców',
    soldiers: 'żołnierzy',
    time: 'Po jakim czasie',
    outcome: 'Wtedy gracz',
    won: 'wygrywa',
    lost: 'przegrywa',
  },
  ask: {
    title: 'Co zrobić z regułami w folderze {folder}?',
    rowsTitle: 'Co zrobić ze zmienionymi wierszami tabeli celów?',
    text: 'Reguły w nim różnią się od tego, co edytor zapisałby dla obecnych graczy: zmieniłeś je albo zmienili się gracze. Możesz je zostawić jako własne reguły: zostaną i będą działać obok nowego zakończenia. Albo usunąć je razem z poprzednim zakończeniem. Cofnij (Ctrl + Z) przywraca wszystko.',
    keep: 'Zostaw jako moje reguły',
    remove: 'Usuń te reguły',
    cancel: 'Anuluj',
  },
  removed: 'Folder {folder} zniknął razem z poprzednim zakończeniem.',
  emptied: forms(
    '{count} linia innej reguły, która go nazywała, jest teraz pusta.',
    '{count} linie innych reguł, które go nazywały, są teraz puste.',
    '{count} linii innych reguł, które go nazywały, jest teraz pustych.',
  ),
  rowsRemoved: forms(
    'Z tabeli celów zniknął {count} wiersz.',
    'Z tabeli celów zniknęły {count} wiersze.',
    'Z tabeli celów zniknęło {count} wierszy.',
  ),
  pending: 'Na mapie są już gracze, więc edytor zapisał regułę zakończenia w folderze {folder}.',
  pendingAgain: 'Gracze na mapie się zmienili, więc edytor zapisał regułę zakończenia od nowa.',
} as const satisfies EditorMessages['rules']['ending'];
