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
  { label: 'Malowanie', tools: ['ground', 'water', 'tint', 'road'] },
  { label: 'Fragment', tools: ['region'] },
  { label: 'Poprawki', tools: ['manual'] },
  { label: 'Rzeźba terenu', tools: ['raise', 'lower', 'smooth', 'roughen', 'level'] },
  { label: 'Pogoda', tools: ['weather'] },
];

// `mouse` is the status bar line: what the left button does with this tool. `brush` tools share the
// brush size and shape; `protect` tools also follow "Chroń ręcznie poprawione pola".
export const TOOLS = {
  ground: { label: 'Podłoże', key: 'B', tip: 'Maluje wybrane podłoże', mouse: 'maluje podłoże', brush: true, protect: true, pick: 'pobiera podłoże' },
  water: { label: 'Woda', key: 'W', tip: 'Maluje wodę. Brzeg powstaje sam z podłoża obok wody', mouse: 'maluje wodę', brush: true, protect: true, pick: 'pobiera podłoże' },
  tint: { label: 'Barwa', key: 'C', tip: 'Zabarwia ziemię kolorem z tabeli barw gry', mouse: 'maluje barwę', brush: true, pick: 'pobiera barwę' },
  road: { label: 'Droga', key: 'A', tip: 'Kładzie albo usuwa drogę. W grze jest jedna droga', mouse: 'kładzie drogę' },
  raise: { label: 'Podnieś', key: 'R', tip: 'Podnosi teren pod pędzlem', mouse: 'podnosi teren', brush: true, protect: true, pick: 'pobiera podłoże' },
  lower: { label: 'Obniż', key: 'F', tip: 'Obniża teren pod pędzlem', mouse: 'obniża teren', brush: true, protect: true, pick: 'pobiera podłoże' },
  smooth: { label: 'Wygładź', key: 'G', tip: 'Łagodzi ostre różnice wysokości', mouse: 'wygładza teren', brush: true, protect: true, pick: 'pobiera podłoże' },
  roughen: { label: 'Nierówności', key: 'N', tip: 'Losowo podnosi i obniża teren pod pędzlem', mouse: 'dodaje nierówności', brush: true, protect: true, pick: 'pobiera podłoże' },
  level: { label: 'Ustaw wysokość', key: 'T', tip: 'Ustawia teren pod pędzlem na jednej wysokości', mouse: 'ustawia wysokość', brush: true, protect: true, pick: 'pobiera wysokość' },
  region: { label: 'Zaznacz', key: 'S', tip: 'Zaznacza prostokąt do kopiowania, przenoszenia, obracania, odbijania i wypełniania', mouse: 'zaznacza prostokąt' },
  manual: { label: 'Popraw pole', key: 'H', tip: 'Ręczny wybór styku podłoży lub cienia w jednym polu', mouse: 'wybiera pole' },
  weather: { label: 'Obszar pogody', key: 'P', tip: 'Deszcz, śnieg albo piasek, z którymi mapa zaczyna grę', mouse: 'rysuje obszar pogody' },
};

// A point the owner has not decided yet. The number is the row of research/sign-off-m0-d2.md.
export const openMark = (number, question) => `<span class="ed-open" tabindex="0" data-tip="Pytanie ${number} do decyzji: ${question}">? ${number}</span>`;

// The palette lists the ground materials of FORMAT.md `materials.names`; `material` is that name
// and the search matches it. Polish names and colours are stand-ins until the owner names them.
// `walkOnly`: people walk, nothing is built. `blocked`: nobody walks there.
export const GROUND_GROUPS = [
  { label: 'Ląd', ids: ['meadow', 'meadowDark', 'meadowMegaDark'] },
  { label: 'Piasek', ids: ['desertBrown', 'desertBrownA', 'desertBrownB', 'desertBrownC', 'desertBrownD', 'mud', 'ice', 'snowBuildable'] },
  { label: 'Plaża', ids: ['sand', 'sandNosound'] },
  { label: 'Kamienista pustynia i bruk', ids: ['desertStone', 'desertStoneOracle', 'desertStoneUnderworld', 'plaster'] },
  { label: 'Skała i śnieg', ids: ['mountain', 'snow'] },
  { label: 'Bagno', ids: ['swamp', 'lava'] },
  { label: 'Stare i nakładki', ids: ['legacyMountain', 'legacySand', 'legacyWater', 'legacyWaterBright', 'overlayRoad', 'overlayHouse'], question: [5, 'czy lista ma sześć starych i nakładkowych podłoży'], closed: true },
  { label: 'Pustka', ids: ['void'], question: [6, 'czy pustkę da się malować'], closed: true },
];

export const GROUNDS = [
  { id: 'meadow', label: 'Łąka', material: 'meadow green', colour: '#6f9a48' },
  { id: 'meadowDark', label: 'Ciemna łąka', material: 'meadow dark', colour: '#4f7a3c' },
  { id: 'meadowMegaDark', label: 'Bardzo ciemna łąka', material: 'meadow MegaDark', colour: '#3b5c33' },
  { id: 'desertBrown', label: 'Brunatna pustynia', material: 'desertBrown 3x3', colour: '#8a6a44' },
  { id: 'desertBrownA', label: 'Brunatna pustynia A', material: 'desertBrown a', colour: '#96744a' },
  { id: 'desertBrownB', label: 'Brunatna pustynia B', material: 'desertBrown b', colour: '#a17d50' },
  { id: 'desertBrownC', label: 'Brunatna pustynia C', material: 'desertBrown c', colour: '#ad8857' },
  { id: 'desertBrownD', label: 'Brunatna pustynia D', material: 'desertBrown d', colour: '#b8935f' },
  { id: 'mud', label: 'Błoto', material: 'mud 2x2', colour: '#6b5238' },
  { id: 'ice', label: 'Lód', material: 'ice 2x2', colour: '#b9d6e0' },
  { id: 'snowBuildable', label: 'Śnieg pod budowę', material: 'snow buildable 2x2', colour: '#d5dde0' },
  { id: 'sand', label: 'Piasek plaży', material: 'sand 2x2', colour: '#d6c184' },
  { id: 'sandNosound', label: 'Piasek bez szumu fal', material: 'sandNosound 2x2', colour: '#cdb87a' },
  { id: 'desertStone', label: 'Kamienista pustynia', material: 'desertStone 3x3', colour: '#cfa765' },
  { id: 'desertStoneOracle', label: 'Kamienista pustynia (wyrocznia)', material: 'desertStone oracle', colour: '#c49a5c' },
  { id: 'desertStoneUnderworld', label: 'Kamienista pustynia (podziemia)', material: 'desertStone underworld', colour: '#a98356' },
  { id: 'plaster', label: 'Bruk', material: 'plaster 1x1', colour: '#9c978a' },
  { id: 'mountain', label: 'Skała', material: 'mountain 3x3', colour: '#7d7f80', walkOnly: true },
  { id: 'snow', label: 'Śnieg', material: 'snow 2x2', colour: '#e6ecee', walkOnly: true },
  { id: 'swamp', label: 'Bagno', material: 'swamp 1x1', colour: '#4c5f48', blocked: true },
  { id: 'lava', label: 'Lawa', material: 'lava 1x1', colour: '#b3471f', blocked: true },
  { id: 'legacyMountain', label: 'Skała (pojedyncze wzory)', material: 'mountain all', colour: '#707273', walkOnly: true },
  { id: 'legacySand', label: 'Piasek (jeden wzór)', material: 'sand', colour: '#c9b47a' },
  { id: 'legacyWater', label: 'Woda (jeden wzór)', material: 'water all', colour: '#356f8f', blocked: true },
  { id: 'legacyWaterBright', label: 'Jasna woda (jeden wzór)', material: 'water bright', colour: '#5aa0bb', blocked: true },
  { id: 'overlayRoad', label: 'Nakładka drogi', material: 'road all', colour: '#a3875e' },
  { id: 'overlayHouse', label: 'Nakładka pod budynkiem', material: 'house all', colour: '#8f7a5c' },
  { id: 'void', label: 'Pustka', material: 'misc', colour: '#14110c', blocked: true },
];

export const WATER = [
  { id: 'shallow', label: 'Płytka woda', material: 'water shallow', colour: '#4f93b0', blocked: true },
  { id: 'deep', label: 'Głęboka woda', material: 'water 2x2', colour: '#2d6384', blocked: true },
];

// Stand-in for the game's vertex colour table (FORMAT.md `tints`): 255 entries, 116 of them the
// neutral value of entry 0, the rest 135 distinct colours with four repeats. A channel of 128
// leaves the ground as it is, more brightens, less darkens.
export const TINT_NEUTRAL = 128;
const TINT_HUES = 32;
const TINT_STRENGTHS = [28, 56, 96];
const TINT_REPEATS = 4;
const TINT_GREYS = 39;
const TINT_NEUTRAL_FROM = 140;
export const TINT_ENTRIES = 255;
export const TINTS = [[TINT_NEUTRAL, TINT_NEUTRAL, TINT_NEUTRAL]];
for (const strength of TINT_STRENGTHS) {
  for (let hue = 0; hue < TINT_HUES; hue++) {
    const angle = (hue / TINT_HUES) * Math.PI * 2;
    TINTS.push([0, 2, 4].map((third) => Math.round(TINT_NEUTRAL + strength * Math.cos(angle - (third * Math.PI) / 3))));
  }
}
for (let repeat = 1; repeat <= TINT_REPEATS; repeat++) TINTS.push(TINTS[repeat]);
for (let grey = 0; grey < TINT_GREYS; grey++) {
  const value = 255 - grey * 6;
  TINTS.push(Array(3).fill(value === TINT_NEUTRAL ? value + 1 : value));
}
while (TINTS.length <= TINT_ENTRIES) TINTS.push(TINTS[0]);
if (TINTS.findIndex((tint, index) => index > 0 && tint === TINTS[0]) !== TINT_NEUTRAL_FROM) throw new Error('the stand-in tint table lost its shape');

export const WEATHER_KINDS = [
  { id: 'rain', label: 'Deszcz', colour: '#9fc4e8' },
  { id: 'snow', label: 'Śnieg', colour: '#ffffff' },
  { id: 'sand', label: 'Piasek', colour: '#e8c98a' },
];

export const NEW_MAP_GROUNDS = ['meadow', 'desertBrown', 'sand', 'snowBuildable', 'deep'];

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
