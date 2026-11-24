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

// One hint per stage of the side layout. It leaves when the author does what it says.
export const HINTS = {
  terrain: 'Wybierz podłoże z palety po lewej i przeciągnij myszą po mapie. Brzegi i styki podłoży zrobią się same.',
  objects: 'Wybierz „Las” i pociągnij po mapie tam, gdzie mają rosnąć drzewa.',
  players: 'Wybierz, ilu jest graczy, a potem kliknij na mapie, gdzie każdy z nich zaczyna.',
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
  { id: 'skirmish', label: 'Potyczka', note: 'O tym, kto gra którym graczem, decyduje się przed startem gry. Wygrywa ten, kto pokona wszystkich rywali. Reguł nie potrzebujesz.' },
  { id: 'scenario', label: 'Scenariusz', note: 'Mapa z fabułą: z góry wiadomo, którym graczem gra człowiek. Odprawy, cele i reguły prowadzą rozgrywkę.' },
];

export const MAP_SIZES = [
  { id: 'small', label: 'Mała', cells: 120, note: '2 graczy' },
  { id: 'medium', label: 'Średnia', cells: 200, note: '2-4 graczy' },
  { id: 'large', label: 'Duża', cells: 350, note: '4-8 graczy' },
  { id: 'custom', label: 'Własny rozmiar', cells: 0, note: 'do 1000 x 1000' },
];

// The lobby's colour order. A player without an authored name shows its colour name.
export const LOBBY_COLOURS = [
  ['niebieski', '#4f8fe6'],
  ['żółty', '#e0b23c'],
  ['czerwony', '#d9574a'],
  ['fioletowy', '#b77be0'],
  ['zielony', '#5fb85a'],
  ['pomarańczowy', '#e8893a'],
  ['turkusowy', '#4cc3c0'],
  ['biały', '#e9e4d6'],
];
export const TRIBES = ['Wiking', 'Frank', 'Bizantyjczyk', 'Saracen', 'Egipcjanin'];
export const TRIBE_OPEN = 'Do wyboru w pokoju';
// `control` uses the lobby's own words for who steers a player. "Wybiera pokój" leaves it to the room.
export const CONTROLS = ['Wybiera pokój', 'Człowiek', 'Komputer', 'AI mapy'];
export const CONTROL_OPEN = 'Wybiera pokój';
export const DEFAULT_KIT = 'zwykly';

// Numbers are the script's, from 0. `start` is a position in hexes or null. The Players stage fills
// in what a start holds (`people`, `houses`, `stock`) from the kit when it is missing.
export function makePlayer(n, kind) {
  const [colourName, colour] = LOBBY_COLOURS[n % LOBBY_COLOURS.length];
  const scenario = kind === 'scenario';
  return { n, name: null, colourName, colour, tribe: scenario ? TRIBES[0] : TRIBE_OPEN, control: scenario ? (n === 0 ? 'Człowiek' : 'Komputer') : CONTROL_OPEN, team: null, start: null, kit: DEFAULT_KIT };
}

const fiordPlayer = (n, name, tribe, control, start) => ({ ...makePlayer(n, 'scenario'), name, tribe, control, start });
const islandPlayer = (n, start) => ({ ...makePlayer(n, 'skirmish'), start });

// "fiord" is the large scenario with one blocking problem; "wyspy" is a small skirmish that can be
// played at once, so the way from "Zagraj" back to the editor can be seen.
export const DEMO_MAPS = {
  fiord: {
    name: 'Fiord Północny',
    kind: 'scenario',
    cells: 120,
    players: [fiordPlayer(0, 'Osada Eryka', 'Wiking', 'Człowiek', { x: 60, y: 68 }), fiordPlayer(1, 'Frankowie z doliny', 'Frank', 'AI mapy', { x: 176, y: 60 }), fiordPlayer(2, null, 'Wiking', 'Komputer', { x: 168, y: 184 }), fiordPlayer(3, 'Kupcy z południa', 'Bizantyjczyk', 'AI mapy', null)],
  },
  wyspy: { name: 'Dwie wyspy', kind: 'skirmish', cells: 120, players: [islandPlayer(0, { x: 60, y: 68 }), islandPlayer(1, { x: 176, y: 180 })] },
};

// A chip shows "2 czerwony"; running text says "gracz 2 (czerwony)".
export const playerLabel = (player) => `${player.n} ${player.name ?? player.colourName}`;
export const playerText = (player) => `gracz ${player.n} (${player.name ?? player.colourName})`;
export const playerChip = (player) => `<span class="ed-pchip" style="--player:${player.colour}"><i>${player.n}</i>${escapeText(player.name ?? player.colourName)}</span>`;
const escapeText = (text) => String(text).replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char]);

export const LIBRARY_MAPS = [
  { name: DEMO_MAPS.fiord.name, kind: 'Scenariusz', size: '120 x 120', players: 4, changed: 'dziś, 14:32', blocking: 1, warnings: 6, hue: 150, demo: 'fiord' },
  { name: DEMO_MAPS.wyspy.name, kind: 'Potyczka', size: '120 x 120', players: 2, changed: 'wczoraj, 21:05', blocking: 0, warnings: 0, hue: 195, demo: 'wyspy' },
  { name: 'Przełęcz wilków', kind: 'Potyczka', size: '350 x 350', players: 6, changed: '18 listopada', blocking: 0, warnings: 2, hue: 95 },
];

export const GAME_MAPS = [
  { name: DEMO_MAPS.fiord.name, kind: 'Scenariusz', size: '120 x 120', note: '4 graczy, 198 reguł, odprawy', demo: 'fiord' },
  { name: DEMO_MAPS.wyspy.name, kind: 'Potyczka', size: '120 x 120', note: '2 graczy, bez reguł, gotowa do gry', demo: 'wyspy', starter: true },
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
  back: 'M11 6l-6 6 6 6M5 12h14',
  target: 'M12 3v5M12 16v5M3 12h5M16 12h5M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  more: 'M6 12h.5M12 12h.5M18 12h.5',
  sound: 'M5 10v4h3l4 4V6l-4 4zM16 9a4 4 0 0 1 0 6',
  file: 'M7 3h7l4 4v14H7zM14 3v4h4',
  lock: 'M7 11V8a5 5 0 0 1 10 0v3M6 11h12v9H6z',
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
