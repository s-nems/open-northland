// Mock content shared by every stage. Polish labels that are not in index.html live in the data
// files, so a second language can later replace them. Words follow ../GLOSSARY.md.

export const STAGES = [
  { id: 'terrain', label: 'Teren', layout: 'side' },
  { id: 'objects', label: 'Obiekty', layout: 'side' },
  { id: 'players', label: 'Gracze', layout: 'side' },
  { id: 'rules', label: 'Reguły', layout: 'wide' },
  { id: 'texts', label: 'Teksty i pliki', layout: 'wide' },
  { id: 'check', label: 'Sprawdzenie', layout: 'side' },
];

export const HINTS = {
  terrain: 'Wybierz podłoże z palety po lewej i przeciągnij myszą po mapie. Brzegi i styki podłoży zrobią się same.',
  objects: 'Wybierz „Las” i pociągnij po mapie tam, gdzie mają rosnąć drzewa.',
  players: 'Dodaj graczy i wskaż na mapie, gdzie każdy z nich zaczyna. Start to Kwatera główna, osadnicy i zapasy.',
  rules: 'Reguła to zdanie: gdy spełnią się Warunki, gra wykonuje Skutki. Zacznij od tego, jak kończy się gra.',
  texts: 'Nazwa i opis mapy trafiają na listę map w grze. Jeden język wystarczy.',
  check: 'Każdy wiersz prowadzi do miejsca, w którym problem się naprawia.',
};

export const TOOL_GROUPS = [
  { label: 'Malowanie', tools: ['ground', 'water'] },
  { label: 'Fragment', tools: ['region'] },
  { label: 'Poprawki', tools: ['manual'] },
  { label: 'Rzeźba terenu', tools: ['raise', 'lower', 'smooth', 'level'] },
];

// `mouse` is the status bar line: what the left button does with this tool.
export const TOOLS = {
  ground: { label: 'Podłoże', key: 'B', tip: 'Maluje wybrane podłoże', mouse: 'maluje podłoże', brush: true },
  water: { label: 'Woda', key: 'W', tip: 'Maluje wodę. Brzeg powstaje sam z podłoża obok wody', mouse: 'maluje wodę', brush: true },
  raise: { label: 'Podnieś', key: 'R', tip: 'Podnosi teren pod pędzlem', mouse: 'podnosi teren', brush: true },
  lower: { label: 'Obniż', key: 'F', tip: 'Obniża teren pod pędzlem', mouse: 'obniża teren', brush: true },
  smooth: { label: 'Wygładź', key: 'G', tip: 'Łagodzi ostre różnice wysokości', mouse: 'wygładza teren', brush: true },
  level: { label: 'Ustaw wysokość', key: 'T', tip: 'Ustawia teren pod pędzlem na jednej wysokości', mouse: 'ustawia wysokość', brush: true },
  region: { label: 'Zaznacz', key: 'S', tip: 'Zaznacza prostokąt do kopiowania, przenoszenia, obracania i odbijania', mouse: 'zaznacza prostokąt' },
  manual: { label: 'Popraw pole', key: 'H', tip: 'Ręczny wybór styku podłoży lub cienia w jednym polu', mouse: 'wybiera pole' },
};

// Names and colours are stand-ins: the real palette lists the ground patterns of the data pack with
// their art, grouped the same way.
export const GROUND_GROUPS = [
  { label: 'Ląd', ids: ['grass', 'meadow', 'darkgrass', 'litter', 'soil', 'clay'] },
  { label: 'Piasek i plaża', ids: ['sand', 'beach', 'desert'] },
  { label: 'Góry i śnieg', ids: ['gravel', 'rock', 'darkrock', 'snow', 'ice'] },
  { label: 'Bagno', ids: ['swamp', 'mud'] },
];

export const GROUNDS = [
  { id: 'grass', label: 'Trawa', colour: '#6f9a48' },
  { id: 'meadow', label: 'Łąka', colour: '#8fae4e' },
  { id: 'darkgrass', label: 'Ciemna trawa', colour: '#4f7a3c' },
  { id: 'litter', label: 'Ściółka leśna', colour: '#5d6a36' },
  { id: 'soil', label: 'Ziemia', colour: '#8a6a44' },
  { id: 'clay', label: 'Glina', colour: '#a8683f' },
  { id: 'sand', label: 'Piasek', colour: '#d6c184' },
  { id: 'beach', label: 'Plaża', colour: '#e3d3a0' },
  { id: 'desert', label: 'Kamienista pustynia', colour: '#cfa765' },
  { id: 'gravel', label: 'Żwir', colour: '#9c978a' },
  { id: 'rock', label: 'Skała', colour: '#7d7f80', blocked: true },
  { id: 'darkrock', label: 'Ciemna skała', colour: '#55585c', blocked: true },
  { id: 'snow', label: 'Śnieg', colour: '#e6ecee', walkOnly: true },
  { id: 'ice', label: 'Lód', colour: '#b9d6e0', walkOnly: true },
  { id: 'swamp', label: 'Bagno', colour: '#4c5f48', walkOnly: true },
  { id: 'mud', label: 'Błoto', colour: '#6b5238', walkOnly: true },
];

export const WATER = [
  { id: 'shallow', label: 'Płytka woda', colour: '#4f93b0', walkOnly: true },
  { id: 'deep', label: 'Głęboka woda', colour: '#2d6384', blocked: true },
];

export const NEW_MAP_GROUNDS = ['grass', 'soil', 'sand', 'snow', 'deep'];

export const MAP_KINDS = [
  { id: 'skirmish', label: 'Potyczka', note: 'Gracze siadają w pokoju lub w lobby. Wygrywa ten, kto pokona wszystkich rywali. Reguły są dodatkiem.' },
  { id: 'scenario', label: 'Scenariusz', note: 'Mapa z fabułą: ustalony gracz-człowiek, odprawy, cele i reguły, które prowadzą rozgrywkę.' },
];

export const MAP_SIZES = [
  { id: 'small', label: 'Mała', cells: 120, note: '2 graczy' },
  { id: 'medium', label: 'Średnia', cells: 200, note: '2-4 graczy' },
  { id: 'large', label: 'Duża', cells: 350, note: '4-8 graczy' },
  { id: 'custom', label: 'Własny rozmiar', cells: 0, note: 'do 650 x 650' },
];

// `control` uses the lobby's own words for who steers a player. A player without an authored name
// shows its lobby colour name. Numbers are the script's, from 0.
export const PLAYERS = [
  { n: 0, name: 'Osada Eryka', colourName: 'niebieski', tribe: 'Wiking', control: 'Człowiek', colour: '#4f8fe6', start: [30, 34] },
  { n: 1, name: 'Frankowie z doliny', colourName: 'żółty', tribe: 'Frank', control: 'AI mapy', colour: '#e0b23c', start: [88, 30] },
  { n: 2, name: null, colourName: 'czerwony', tribe: 'Wiking', control: 'Komputer', colour: '#d9574a', start: [84, 92] },
  { n: 3, name: 'Kupcy z południa', colourName: 'fioletowy', tribe: 'Bizantyjczyk', control: 'AI mapy', colour: '#b77be0', start: null },
];

export const playerLabel = (player) => `${player.n} ${player.name ?? player.colourName}`;

export const DEMO_MAP_NAME = 'Fiord Północny';
export const DEMO_MAP_CELLS = 120;

export const LIBRARY_MAPS = [
  { name: DEMO_MAP_NAME, kind: 'Scenariusz', size: '120 x 120', players: 4, changed: 'dziś, 14:32', blocking: 1, warnings: 6, hue: 150, demo: true },
  { name: 'Dwie wyspy', kind: 'Potyczka', size: '120 x 120', players: 2, changed: 'wczoraj, 21:05', blocking: 0, warnings: 0, hue: 195 },
  { name: 'Przełęcz wilków', kind: 'Potyczka', size: '350 x 350', players: 6, changed: '18 listopada', blocking: 0, warnings: 2, hue: 95 },
];

export const GAME_MAPS = [
  { name: DEMO_MAP_NAME, kind: 'Scenariusz', size: '120 x 120', note: '4 graczy, 203 reguły, odprawy', demo: true },
  { name: 'Zielona dolina', kind: 'Potyczka', size: '120 x 120', note: '2 graczy, bez reguł', starter: true },
  { name: 'Trzy rzeki', kind: 'Potyczka', size: '200 x 200', note: '4 graczy, symetryczna', starter: true },
  { name: 'Pierwsza zima', kind: 'Scenariusz', size: '120 x 120', note: '12 reguł, jedna odprawa', starter: true },
  { name: 'Walhalla', kind: 'Scenariusz', size: '350 x 350', note: '526 reguł' },
];

const ICON_PATHS = {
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
  play: 'M8 5l11 7-11 7z',
  repeat: 'M5 9a7 7 0 0 1 12-3l2 2M19 4v4h-4M19 15a7 7 0 0 1-12 3l-2-2M5 20v-4h4',
  check: 'M5 12l5 5 9-10',
  arrow: 'M5 12h14M13 6l6 6-6 6',
  expand: 'M5 10V5h5M19 14v5h-5M5 5l6 6M19 19l-6-6',
  map: 'M4 6l5-2 6 2 5-2v14l-5 2-6-2-5 2zM9 4v14M15 6v14',
};

// Small interface glyphs in the game's line style. Tool pictures are not drawn here: see `placeholder`.
export function icon(name) {
  return `<svg aria-hidden="true" class="on-glyph" viewBox="0 0 24 24"><path d="${ICON_PATHS[name]}"/></svg>`;
}

// A labelled box where raster art is still missing; the README lists every one of them.
export function placeholder(label) {
  return `<span class="ed-art" aria-hidden="true" title="Brakująca grafika: ${label}">${label}</span>`;
}

const SECONDS_PER_MINUTE = 60;

export function formatTime(seconds) {
  const minutes = Math.floor(seconds / SECONDS_PER_MINUTE);
  return `${minutes}:${String(seconds % SECONDS_PER_MINUTE).padStart(2, '0')}`;
}

// Accepts "10:00" and the script's plain seconds ("600"), so numbers copied from a script still work.
export function parseTime(text) {
  const parts = text.trim().split(':').map(Number);
  if (parts.some((part) => !Number.isFinite(part) || part < 0)) return null;
  return parts.length === 2 ? parts[0] * SECONDS_PER_MINUTE + parts[1] : parts[0];
}

export function plural(count, one, few, many) {
  const lastTwo = count % 100;
  const last = count % 10;
  if (count === 1) return one;
  if (last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14)) return few;
  return many;
}
