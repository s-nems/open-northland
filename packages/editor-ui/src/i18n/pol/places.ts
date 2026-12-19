import type { EditorMessages } from '../eng/index.js';
import { plural } from '../plural.js';

export const places = {
  intro: {
    title: 'Miejsca',
    text: 'Punkt, obszar, kwadrat i trasa to nazwane miejsca mapy, które wskazują reguły. Wybierz jedno z listy albo dodaj nowe: wskażesz je na mapie i nazwiesz.',
  },
  sections: {
    point: { title: 'Punkty', none: 'Mapa nie ma jeszcze punktów.' },
    area: { title: 'Obszary', none: 'Mapa nie ma jeszcze obszarów.' },
    square: { title: 'Kwadraty', none: 'Mapa nie ma jeszcze kwadratów.' },
    route: { title: 'Trasy', none: 'Mapa nie ma jeszcze tras.' },
  },
  addTips: {
    point: 'Kliknij na mapie miejsce punktu, potem go nazwiesz.',
    area: 'Kliknij na mapie środek obszaru i przeciągnij, żeby ustawić zasięg, potem go nazwiesz.',
    square: 'Kliknij na mapie środek kwadratu i przeciągnij, żeby ustawić pół boku, potem go nazwiesz.',
    route: 'Klikaj na mapie kolejne punkty trasy. Enter kończy rysowanie, potem ją nazwiesz.',
  },
  addMenu: {
    point: {
      name: 'Punkt',
      hint: 'Jeden węzeł: reguła coś w nim stawia, wysyła tam ludzi albo przesuwa tam widok.',
    },
    area: {
      name: 'Obszar',
      hint: 'Koło wokół środka: reguła sprawdza, kto w nim stoi, albo je odkrywa.',
    },
    square: {
      name: 'Kwadrat',
      hint: 'Kwadrat wokół środka: reguła zmienia w nim pogodę.',
    },
    route: {
      name: 'Trasa',
      hint: 'Łamana przez kolejne punkty: reguła wysyła nią grupę ludzi albo wehikułów, a patrol komputera chodzi nią w kółko.',
    },
  },
  unnamed: {
    point: 'Punkt bez nazwy',
    area: 'Obszar bez nazwy',
    square: 'Kwadrat bez nazwy',
    route: 'Trasa bez nazwy',
  },
  usedIn: { one: 'w regule {rule}', more: 'w regule {rule} i innych' },
  names: { point: 'Nazwa punktu', area: 'Nazwa obszaru', square: 'Nazwa kwadratu', route: 'Nazwa trasy' },
  offMap: '{where}, poza mapą',
  about: 'Nazwę widzi tylko autor: tak to miejsce nazywają zdania reguł.',
  leads: {
    point:
      'Punkt to jeden węzeł mapy. Reguła stawia w nim ludzi, budynki albo skrzynie, wysyła tam ludzi albo przesuwa tam widok gracza.',
    area: 'Obszar to środek i zasięg: każdy hex nie dalej od środka niż zasięg, razem z brzegiem. Reguła sprawdza, kto w nim stoi, albo go odkrywa.',
    square:
      'Kwadrat to środek i pół boku: tyle węzłów od środka w każdą stronę. Reguła zmienia w nim pogodę.',
    route:
      'Trasa to łamana przez kolejne punkty. Reguła posyła nią grupę: każdy idzie od punktu do punktu, a drogę między nimi znajduje gra. Patrol komputera chodzi nią w kółko.',
  },
  offMapWarning:
    'To miejsce leży poza mapą, więc reguły nic w nim nie znajdą. Wpisz położenie albo wskaż je na mapie od nowa.',
  sizes: { area: 'Zasięg', square: 'Pół boku' },
  sizeTip:
    'Od 0. Reguła sięga hexów nie dalej niż rozmiar; warunek planu komputera i barwienie ziemi sięgają nieco bliżej.',
  wholeMap: 'Cała mapa',
  wholeMapValue: 'cała mapa',
  wholeMapTip:
    'Miejsce sięga każdego hexa mapy, gdziekolwiek leży jego środek. Wyłączone wraca do rozmiaru, jaki miało.',
  centreOnly:
    'Zasięg 0 to w regule sam środkowy hex, a w warunku planu komputera nic. Uwaga: „odkryj obszar” z takim obszarem odkrywa całą mapę.',
  repick: 'Wskaż na mapie od nowa',
  seatNodes: {
    title: 'Miejsca graczy',
    asPlace: 'tam, gdzie miejsce',
    at: '{x}, {y}',
    pick: 'Wskaż na mapie',
    clear: 'Jak miejsce',
    banner: 'Wskaż na mapie miejsce {seat}',
    tip: 'Kliknij, gdzie ma stać miejsce tego gracza. Pozostali gracze zostają tam, gdzie są.',
  },
  repickBanners: {
    point: 'Wskaż na mapie nowe miejsce punktu {name}',
    area: 'Wskaż na mapie nowy środek obszaru {name}',
    square: 'Wskaż na mapie nowy środek kwadratu {name}',
  },
  repickTips: {
    point: 'Kliknij nowe miejsce. Reguły, które używają tego punktu, pójdą za nim.',
    area: 'Kliknij nowy środek albo przeciągnij od niego, żeby ustawić też zasięg. Reguły, które używają tego obszaru, pójdą za nim.',
    square:
      'Kliknij nowy środek albo przeciągnij od niego, żeby ustawić też pół boku. Reguły, które używają tego kwadratu, pójdą za nim.',
  },
  follows: {
    label: 'Idzie za grupą',
    none: 'stoi w miejscu',
    on: 'Miejsce jest zawsze tam, gdzie stoi ten członek grupy, który jest na mapie najdłużej. Gdy nikogo z niej nie ma na mapie, skutek nic nie robi, a warunek nie zachodzi.',
    off: 'Wybierz grupę, żeby miejsce poruszało się razem z nią.',
    taken: 'To miejsce przesuwa reguła albo używa go plan komputera, więc nie może iść za grupą.',
  },
  route: {
    points: 'Punkty trasy',
    count: plural('{count} punkt', '{count} punkty', '{count} punktów'),
    point: 'Punkt {number}',
    remove: 'Usuń punkt {number}',
    edit: 'Edytuj na mapie',
    editBanner: 'Edytuj na mapie trasę {name}',
    editTip:
      'Przeciągnij punkt, żeby go przesunąć. Kliknij odcinek, żeby wstawić w nim punkt, albo puste miejsce, żeby dodać punkt na końcu. Alt i kliknięcie usuwa punkt. Każda zmiana to jeden krok cofania.',
    reverse: 'Odwróć kierunek',
    reverseTip:
      'Ostatni punkt staje się pierwszym. Reguła, która wysyła grupę trasą od końca, prowadzi ją wtedy tak samo jak dotąd w drugą stronę.',
    offMapWarning: 'Jeden z punktów tej trasy leży poza mapą. Wpisz jego położenie albo przesuń go na mapie.',
  },
  usedBy: 'Używają go reguły',
  unused: {
    point: 'Żadna reguła nie używa tego punktu.',
    area: 'Żadna reguła nie używa tego obszaru.',
    square: 'Żadna reguła nie używa tego kwadratu.',
    route: 'Żadna reguła nie używa tej trasy.',
  },
  computer: 'Używa go też plan komputera: {seats}.',
  deleting: {
    titles: {
      point: 'Usunąć punkt {name}?',
      area: 'Usunąć obszar {name}?',
      square: 'Usunąć kwadrat {name}?',
      route: 'Usunąć trasę {name}?',
    },
    confirms: { point: 'Usuń punkt', area: 'Usuń obszar', square: 'Usuń kwadrat', route: 'Usuń trasę' },
    deleted: {
      point: 'Usunięto punkt {name}.',
      area: 'Usunięto obszar {name}.',
      square: 'Usunięto kwadrat {name}.',
      route: 'Usunięto trasę {name}.',
    },
    lines: plural(
      'Używa go {count} linia reguł.',
      'Używają go {count} linie reguł.',
      'Używa go {count} linii reguł.',
    ),
    computer: 'Plan komputera ({seats}) straci to miejsce: jego pole zostanie puste.',
  },
} as const satisfies EditorMessages['rules']['places'];
