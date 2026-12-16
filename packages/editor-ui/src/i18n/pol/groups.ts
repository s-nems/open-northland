import type { EditorMessages } from '../eng/index.js';
import { plural } from '../plural.js';

export const groups = {
  intro: {
    title: 'Grupy',
    text: 'Grupa to nazwani ludzie, budynki, wehikuły albo zwierzęta, których dotyczą reguły: reguła wysyła grupę dalej, liczy ją albo sprawdza, czy ktoś z niej żyje. Wybierz grupę z listy albo dodaj nową.',
  },
  sections: {
    people: { title: 'Ludzie', none: 'Mapa nie ma jeszcze grup ludzi.' },
    buildings: { title: 'Budynki', none: 'Mapa nie ma jeszcze grup budynków.' },
    vehicles: { title: 'Wehikuły', none: 'Mapa nie ma jeszcze grup wehikułów.' },
    animals: { title: 'Zwierzęta', none: 'Mapa nie ma jeszcze grup zwierząt.' },
  },
  addMenu: {
    people: {
      name: 'Grupa ludzi',
      hint: 'Reguły wysyłają ich dalej, liczą albo sprawdzają, czy żyją.',
    },
    buildings: {
      name: 'Grupa budynków',
      hint: 'Reguły je liczą, dokładają im towarów albo sprawdzają, czy stoją.',
    },
    vehicles: {
      name: 'Grupa wehikułów',
      hint: 'Reguły wysyłają je dalej albo sprawdzają, czy są.',
    },
    animals: {
      name: 'Grupa zwierząt',
      hint: 'Reguły je liczą albo sprawdzają, czy żyją.',
    },
  },
  name: 'Nazwa grupy',
  unnamed: 'Grupa bez nazwy',
  emptyAtStart: 'pusta na starcie, zapełniają ją reguły',
  empty: 'pusta na starcie',
  about: 'Nazwę widzi tylko autor: tak tę grupę nazywają zdania reguł.',
  leads: {
    people:
      'Do grupy należą ludzie postawieni na mapie, których tu wskażesz, i ci, których stworzy reguła z polem „grupa”. Reguła wysyła ich dalej, liczy ich albo sprawdza, czy żyją.',
    buildings:
      'Do grupy należą budynki postawione na mapie, które tu wskażesz, i te, które postawi reguła z polem „grupa”. Reguła liczy je, dokłada im towarów albo sprawdza, czy stoją.',
    vehicles:
      'Do grupy należą wehikuły postawione na mapie, które tu wskażesz, i te, które stworzy reguła z polem „grupa”. Reguła wysyła je dalej albo sprawdza, czy są.',
    animals:
      'Do grupy należą zwierzęta postawione na mapie, które tu wskażesz, i te, które stworzy reguła z polem „grupa”. Reguła liczy je albo sprawdza, czy żyją.',
  },
  members: {
    people: plural('Na mapie: {count} osoba.', 'Na mapie: {count} osoby.', 'Na mapie: {count} osób.'),
    buildings: plural(
      'Na mapie: {count} budynek.',
      'Na mapie: {count} budynki.',
      'Na mapie: {count} budynków.',
    ),
    vehicles: plural(
      'Na mapie: {count} wehikuł.',
      'Na mapie: {count} wehikuły.',
      'Na mapie: {count} wehikułów.',
    ),
    animals: plural(
      'Na mapie: {count} zwierzę.',
      'Na mapie: {count} zwierzęta.',
      'Na mapie: {count} zwierząt.',
    ),
  },
  nobody: {
    people: 'Na mapie nikt nie należy do tej grupy.',
    buildings: 'Na mapie nic nie należy do tej grupy.',
    vehicles: 'Na mapie nic nie należy do tej grupy.',
    animals: 'Na mapie nic nie należy do tej grupy.',
  },
  filled: 'Zapełnią ją reguły.',
  pickNote: {
    people:
      'Klikaj na mapie tych, którzy mają należeć do grupy; kliknięcie kogoś z grupy wyjmuje go z niej. Esc kończy.',
    buildings:
      'Klikaj na mapie to, co ma należeć do grupy; kliknięcie czegoś z grupy wyjmuje to z niej. Esc kończy.',
    vehicles:
      'Klikaj na mapie to, co ma należeć do grupy; kliknięcie czegoś z grupy wyjmuje to z niej. Esc kończy.',
    animals:
      'Klikaj na mapie to, co ma należeć do grupy; kliknięcie czegoś z grupy wyjmuje to z niej. Esc kończy.',
  },
  emptyGroup: 'Usuń wszystkich z grupy',
  emptied: 'Grupa {group} nie ma już nikogo na mapie.',
  usedBy: 'Używają jej reguły',
  unused: 'Żadna reguła nie używa tej grupy.',
  computer: 'Używa jej też plan komputera: {seats}.',
  followed: 'Idą za nią miejsca: {places}.',
  deleting: {
    title: 'Usunąć grupę {name}?',
    confirm: 'Usuń grupę',
    deleted: 'Usunięto grupę {name}.',
    lines: plural(
      'Używa jej {count} linia reguł.',
      'Używają jej {count} linie reguł.',
      'Używa jej {count} linii reguł.',
    ),
    members: plural(
      'Na mapie {count} członek grupy zostanie bez grupy.',
      'Na mapie {count} członków grupy zostanie bez grupy.',
      'Na mapie {count} członków grupy zostanie bez grupy.',
    ),
    views: plural(
      '{count} widok mapy w odprawach pokazuje tę grupę: zniknie razem z nią.',
      '{count} widoki mapy w odprawach pokazują tę grupę: znikną razem z nią.',
      '{count} widoków mapy w odprawach pokazuje tę grupę: znikną razem z nią.',
    ),
    moves: plural(
      '{count} przesunięcie widoku gry w odprawach prowadzi do tej grupy: zniknie razem z nią.',
      '{count} przesunięcia widoku gry w odprawach prowadzą do tej grupy: znikną razem z nią.',
      '{count} przesunięć widoku gry w odprawach prowadzi do tej grupy: znikną razem z nią.',
    ),
    followed: 'Idące za nią miejsca ({places}) zostaną na swoich węzłach.',
    computer: 'Plan komputera ({seats}) straci tę grupę.',
  },
} as const satisfies EditorMessages['rules']['groups'];
