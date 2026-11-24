// Mock content for the wireframe. Every Polish label that is not in index.html lives here,
// so a second language can later replace this file and the markup text.

export const STAGES = [
  { id: 'terrain', label: 'Teren' },
  { id: 'objects', label: 'Obiekty' },
  { id: 'players', label: 'Gracze' },
  { id: 'rules', label: 'Zasady' },
  { id: 'texts', label: 'Teksty' },
  { id: 'check', label: 'Sprawdzenie' },
];

export const HINTS = {
  terrain: 'Zacznij od lądu: wybierz podłoże z palety po lewej i przeciągnij myszą po mapie.',
  objects: 'Teraz zalesij mapę: wybierz „Las” i pociągnij pędzlem tam, gdzie mają rosnąć drzewa.',
  players: 'Dodaj graczy i kliknij na mapie miejsce, w którym każdy z nich zaczyna.',
  rules: 'Mapa działa bez żadnych zasad. Jeśli chcesz cel gry, zacznij od gotowego przepisu.',
  texts: 'Nadaj mapie nazwę i krótki opis. To zobaczą gracze na liście map.',
  check: 'Tu widać, czego mapie brakuje. Kliknij pozycję, a widok pokaże to miejsce.',
};

export const TOOL_GROUPS = [
  { label: 'Malowanie', tools: ['ground', 'water', 'eraser'] },
  { label: 'Fragment', tools: ['region'] },
  { label: 'Wysokość', tools: ['raise', 'lower', 'smooth', 'flatten'] },
  { label: 'Zaawansowane', tools: ['manual'], advanced: true },
];

export const TOOLS = {
  ground: { label: 'Podłoże', key: 'B', tip: 'Maluje wybrane podłoże' },
  water: { label: 'Woda', key: 'W', tip: 'Maluje wodę, brzegi powstają same' },
  eraser: { label: 'Gumka', key: 'E', tip: 'Przywraca podłoże początkowe i płaski teren' },
  raise: { label: 'Podnieś', key: 'R', tip: 'Podnosi teren pod pędzlem' },
  lower: { label: 'Obniż', key: 'F', tip: 'Obniża teren pod pędzlem' },
  smooth: { label: 'Wygładź', key: 'G', tip: 'Łagodzi ostre różnice wysokości' },
  flatten: { label: 'Wyrównaj', key: 'T', tip: 'Ustawia teren na jednym poziomie' },
  region: { label: 'Zaznacz', key: 'S', tip: 'Zaznacza prostokąt do kopiowania, przenoszenia i obracania' },
  manual: { label: 'Ręcznie', key: 'H', tip: 'Wybór przejścia lub odcienia w jednym polu' },
};

// Names and colours are stand-ins; the real palette will list the game's ground kinds with their art.
export const GROUNDS = [
  { id: 'grass', label: 'Trawa', colour: '#6f9a48' },
  { id: 'meadow', label: 'Łąka', colour: '#8fae4e' },
  { id: 'darkgrass', label: 'Ciemna trawa', colour: '#4f7a3c' },
  { id: 'litter', label: 'Ściółka leśna', colour: '#5d6a36' },
  { id: 'soil', label: 'Ziemia', colour: '#8a6a44' },
  { id: 'mud', label: 'Błoto', colour: '#6b5238' },
  { id: 'clay', label: 'Glina', colour: '#a8683f' },
  { id: 'sand', label: 'Piasek', colour: '#d6c184' },
  { id: 'gravel', label: 'Żwir', colour: '#9c978a' },
  { id: 'rock', label: 'Skała', colour: '#7d7f80' },
  { id: 'darkrock', label: 'Ciemna skała', colour: '#55585c' },
  { id: 'snow', label: 'Śnieg', colour: '#e6ecee' },
  { id: 'ice', label: 'Lód', colour: '#b9d6e0' },
  { id: 'swamp', label: 'Bagno', colour: '#4c5f48' },
  { id: 'desert', label: 'Pustynia', colour: '#cfa765' },
  { id: 'lava', label: 'Zastygła lawa', colour: '#4a3532' },
];

export const WATER = [
  { id: 'shallow', label: 'Płytka', colour: '#4f93b0' },
  { id: 'deep', label: 'Głęboka', colour: '#2d6384' },
];

export const NEW_MAP_GROUNDS = ['grass', 'soil', 'sand', 'snow', 'rock'];

export const MAP_SIZES = [
  { id: 'small', label: 'Mała', cells: 120, note: '2 graczy' },
  { id: 'medium', label: 'Średnia', cells: 200, note: '2-4 graczy' },
  { id: 'large', label: 'Duża', cells: 350, note: '4-8 graczy' },
  { id: 'custom', label: 'Własny rozmiar', cells: 0, note: 'do 650 x 650' },
];

export const LIBRARY_MAPS = [
  { name: 'Fiord Północny', size: '200 x 200', players: 4, changed: 'dziś, 14:32', errors: 1, warnings: 3, hue: 150 },
  { name: 'Dwie wyspy', size: '120 x 120', players: 2, changed: 'wczoraj, 21:05', errors: 0, warnings: 0, hue: 195 },
  { name: 'Przełęcz wilków', size: '350 x 350', players: 6, changed: '18 listopada', errors: 0, warnings: 2, hue: 95 },
  { name: 'Bez nazwy 3', size: '120 x 120', players: 0, changed: '2 listopada', errors: 1, warnings: 0, hue: 40 },
];

// `cell` is a place on the placeholder terrain the view marks when the row is clicked.
export const PROBLEMS = [
  { level: 'error', text: 'Gracz 3 nie ma miejsca startu.', stage: 'Gracze', cell: [27, 9] },
  { level: 'warning', text: 'Gracz 2 nie ma dojścia do żadnego złoża żelaza.', stage: 'Obiekty', cell: [26, 27] },
  { level: 'warning', text: 'Start gracza 1 leży na stromym zboczu, zmieści się tam mało budynków.', stage: 'Teren', cell: [8, 9] },
  { level: 'warning', text: 'Brak opisu mapy w języku polskim.', stage: 'Teksty', cell: null },
];

const ICON_PATHS = {
  ground: 'M4 20c2.5 0 4-1.2 4-3.4S6.6 13.4 9 12l3 3c-1 2.6-2.4 5-8 5zM11 11l7.4-7.4a1.8 1.8 0 0 1 2.6 2.6L13.6 13.6z',
  water: 'M12 3c3 4 6 7.2 6 11a6 6 0 0 1-12 0c0-3.8 3-7 6-11z',
  eraser: 'M4 15l9-9 6 6-7 7H8zM9 10l6 6M3 20h18',
  raise: 'M12 15V4M7 9l5-5 5 5M3 20l5-4h8l5 4',
  lower: 'M12 4v11M7 10l5 5 5-5M3 20h18',
  smooth: 'M3 13c3-6 6-6 9 0s6 6 9 0M3 19h18',
  flatten: 'M3 12h18M6 12V7M12 12V5M18 12V8M3 18h18',
  region: 'M4 5h3M10 5h4M17 5h3v3M20 11v3M20 17v2h-3M14 19h-4M7 19H4v-3M4 13v-3M4 8V5',
  manual: 'M12 4l8 5-8 5-8-5zM12 14v6M9 18l3 2 3-2',
  library: 'M4 5h7v7H4zM13 5h7v7h-7zM4 14h7v5H4zM13 14h7v5h-7z',
  help: 'M9 9a3 3 0 1 1 4.5 2.6c-1 .6-1.5 1.2-1.5 2.4M12 18v.5',
  undo: 'M9 6L4 11l5 5M4 11h10a5 5 0 0 1 0 10h-3',
  redo: 'M15 6l5 5-5 5M20 11H10a5 5 0 0 0 0 10h3',
  warning: 'M12 4l9 16H3zM12 10v5M12 17.5v.5',
  search: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.5 15.5L20 20',
  close: 'M6 6l12 12M18 6L6 18',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  chevron: 'M6 9l6 6 6-6',
};

export function icon(name) {
  return `<svg aria-hidden="true" class="on-glyph" viewBox="0 0 24 24"><path d="${ICON_PATHS[name]}"/></svg>`;
}
