import type { EditorMessages } from '../eng/index.js';

const forms = (one: string, few: string, many: string) => ({ one, few, many });

export const subMaps = {
  main: 'Mapa główna',
  switchTip: 'Ta mapa ma mapy podrzędne. Tu wybierasz, którą edytujesz.',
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
    listLabel: 'Mapy podrzędne',
    size: '{width} x {height} pól',
    none: 'Ta mapa nie ma map podrzędnych.',
    title: 'Nazwa mapy podrzędnej',
    description: 'Opis mapy podrzędnej',
    descriptionEmpty: 'Bez opisu. Księga misji pokazuje opis, gdy mapa podrzędna nie otwiera odprawy.',
    edit: 'Edytuj',
    editTip: 'Otwiera tę mapę podrzędną w edytorze',
    shown: 'Edytujesz ją teraz',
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
  },
  remove: {
    title: 'Usunąć mapę podrzędną „{title}”?',
    terrain: 'Zniknie jej teren {width} x {height} pól ze wszystkim, co na nim stoi.',
    lost: 'Znikną też: {list}.',
    rules: forms('{count} reguła', '{count} reguły', '{count} reguł'),
    pages: forms('{count} strona odprawy', '{count} strony odpraw', '{count} stron odpraw'),
    texts: forms('{count} tekst', '{count} teksty', '{count} tekstów'),
    emptied: forms(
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
