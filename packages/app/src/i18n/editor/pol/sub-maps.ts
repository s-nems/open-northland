import type { EditorMessages } from '../eng/index.js';
import { plural } from '../plural.js';

export const subMaps = {
  main: 'Mapa główna',
  switchTip:
    'Mapa główna i jej mapy podrzędne: tu wybierasz, którą edytujesz, dodajesz nową, zmieniasz nazwę i usuwasz.',
  menu: 'Mapy do edycji',
  scopeMain: 'mapa główna',
  scopeSub: 'mapa podrzędna „{title}”',
  undone: 'Cofnięto: {step} ({scope})',
  redone: 'Ponowiono: {step} ({scope})',
  missing: 'Ta mapa nie ma mapy podrzędnej, którą wskazuje adres. Otwarto mapę główną.',
  gone: 'Mapy podrzędnej „{title}” już nie ma. Otwarto mapę główną.',
  failed: 'Ta mapa się nie otworzyła. Edytujesz dalej poprzednią.',
  ending:
    'Jak kończy się gra, ustala mapa główna. Mapa podrzędna oddaje jej grę skutkiem „wróć na mapę główną”.',
  room: 'Mapa podrzędna gra tylko w grze jednoosobowej: ustawienia pokoju ma mapa główna.',
  emptyRules: 'Mapa podrzędna zwykle zaczyna od odprawy i celu.',
  list: {
    heading: 'Mapy podrzędne',
    note: 'Mapa może mieć w sobie inne mapy, na przykład jaskinię. Reguła przenosi tam gracza skutkiem „przejdź na mapę podrzędną”. Mapy podrzędne grają tylko w grze jednoosobowej.',
    size: '{width} x {height} pól',
    none: 'Ta mapa nie ma map podrzędnych.',
    title: 'Nazwa mapy podrzędnej',
    rename: 'Zmień nazwę',
    remove: 'Usuń',
    removeTip: 'Usuwa mapę podrzędną „{title}”',
    add: 'Dodaj mapę podrzędną',
    full: 'Mapa ma już {count} map podrzędnych, najwięcej, ile mieści.',
    empty: 'Mapa podrzędna potrzebuje nazwy.',
    taken: 'Tę nazwę nosi już mapa podrzędna {number}.',
  },
  add: {
    title: 'Nowa mapa podrzędna',
    subtitle:
      'Osobna mapa w tej mapie, na przykład jaskinia. Reguła przenosi tam gracza skutkiem „przejdź na mapę podrzędną”.',
    name: 'Nazwa mapy podrzędnej',
    defaultName: 'Mapa podrzędna {number}',
    create: 'Dodaj mapę podrzędną',
    done: 'Dodano mapę podrzędną „{title}”.',
    tooLarge:
      'Nie dodano mapy podrzędnej: mapa byłaby za duża, żeby gra ją wczytała (ponad {max} MiB). Usuń inną mapę podrzędną albo zmniejsz którąś z map.',
  },
  remove: {
    title: 'Usunąć mapę podrzędną „{title}”?',
    terrain: 'Zniknie jej teren {width} x {height} pól ze wszystkim, co na nim stoi.',
    lost: 'Znikną też: {list}.',
    rules: plural('{count} reguła', '{count} reguły', '{count} reguł'),
    pages: plural('{count} strona odprawy', '{count} strony odpraw', '{count} stron odpraw'),
    texts: plural('{count} tekst', '{count} teksty', '{count} tekstów'),
    emptied: plural(
      '{count} reguła innej mapy przenosi na nią: jej pole zostanie puste, do uzupełnienia.',
      '{count} reguły innych map przenoszą na nią: ich pole zostanie puste, do uzupełnienia.',
      '{count} reguł innych map przenosi na nią: ich pole zostanie puste, do uzupełnienia.',
    ),
    undo: 'Ten krok można cofnąć.',
    confirm: 'Usuń mapę podrzędną',
    cancel: 'Anuluj',
    done: 'Usunięto mapę podrzędną „{title}”.',
  },
  slot: {
    itself: 'Mapa podrzędna nie może przenosić na samą siebie: gra odrzuci taką mapę.',
    loop: 'Reguły mapy „{title}” prowadzą już z powrotem tutaj: gra odrzuci taką pętlę.',
  },
} as const satisfies EditorMessages['subMaps'];
