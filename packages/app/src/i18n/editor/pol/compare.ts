import type { EditorMessages } from '../eng/index.js';

const forms = (one: string, few: string, many: string) => ({ one, few, many });

/** Słowa „Porównania startów” w etapie Gracze. */
export const compareWords = {
  open: 'Porównanie startów',
  title: 'Porównanie startów',
  subtitle: 'Z czym każdy gracz zaczyna i co ma w okolicy startu, czyli w {radius} hexach od niego.',
  back: 'Wróć do listy graczy',
  radius: 'Promień okolicy w hexach',
  rest: 'Miejsca, których nie zajmie człowiek',
  empty: 'Nie ma jeszcze graczy do porównania.',
  player: 'Gracz',
  columns: {
    people: 'Ludzie',
    buildings: 'Budynki',
    goods: 'Zapasy',
    room: 'Miejsce pod budowę',
    trees: 'Drzewa',
    stone: 'Kamień',
    deposits: 'Złoża',
    fish: 'Ryby',
    rival: 'Do najbliższego rywala',
  },
  tips: {
    people: 'Wszyscy ludzie gracza na mapie.',
    buildings: 'Wszystkie budynki gracza na mapie, razem z kwaterą główną.',
    goods:
      'Towary w budynkach, wozach i statkach startu; u gracza bez kwatery we wszystkich jego budynkach, wozach i statkach.',
    room: 'Ziemia w okolicy startu, na której da się teraz postawić budynek. Drzewa, skały i budynki ją zajmują.',
    trees:
      'Drzewa w okolicy startu, które drwal zetnie na drewno. Krzaki, grzyby, zioła i zboże się nie liczą.',
    stone: 'Ile kamienia dają skały w okolicy startu.',
    deposits:
      'Ile żelaza, złota i gliny mają złoża w okolicy startu. Każdy towar porównuje się osobno: znak mówi, którego gracz ma najmniej albo nie ma wcale.',
    fish: 'Ile ryb mają ławice w okolicy startu.',
    rival:
      'Kroki pieszo do najbliższego rywala, z obejściem wody i tego, co stoi na drodze. Rywal to wróg (do jego kwatery głównej, a bez kwatery do najbliższego budynku lub człowieka) albo gracz neutralny z kwaterą główną (do niej); sojusznik nigdy.',
  },
  room: forms('{count} pole', '{count} pola', '{count} pól'),
  hexes: forms('{count} hex', '{count} hexy', '{count} hexów'),
  rival: 'rywal: {player}',
  noRival: 'brak rywala',
  noRoute: 'pieszo nie dojdzie',
  straight: 'w linii prostej {hexes}, rywal: {player}',
  goodsJoiner: ' · ',
  good: '{good} {units}',
  goodMissing: '{good}: brak',
  goodLowest: '{good}: najmniej',
  lowest: 'najmniej',
  nearest: 'najbliżej',
  closed: 'Zamknięty: nie ma go w grze.',
  noStart: 'Bez miejsca startu.',
  place: 'Postaw start',
  pick: 'Pokaż ten start na mapie',
  position: '{hx}, {hy}',
  unitsPosition: 'start bez kwatery, {hx}, {hy}',
  note: 'Znak ostrzeżenia stoi przy najmniejszej wartości w kolumnie tylko wtedy, gdy jest niższa niż {share} wartości środkowej kolumny (połowa graczy ma więcej, połowa mniej). Porównuje się tylko miejsca, które może zająć człowiek; pozostali mają liczby bez znaków, a gdy człowiek nie zajmie żadnego miejsca, porównuje się wszystkich. Rywalem jest wróg albo gracz neutralny, także bez zapisanego stosunku, jeśli ma kwaterę główną; sojusznik nigdy. To podpowiedź, nie błąd: nierówna mapa może być zamierzona.',
} as const satisfies EditorMessages['players']['compare'];
