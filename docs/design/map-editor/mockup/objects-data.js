// Mock catalogue of the Objects stage: what can stand on a map, the scatter presets, where each
// thing may stand, and the demo content. Names follow the game's catalogues; the search words in
// `words` are stand-ins for the original graphic names the real catalogue will carry.

import { STEEP_HEIGHT, fromNode, mulberry, toNode } from './placeholder-terrain.js';
import { nextId, project } from './state.js';

const OBJECTS_SEED = 77;
export const DEFAULT_AMOUNT = 200;
export const MAX_AMOUNT = 9999;
export const DEFAULT_COUNT = 4;
export const MAX_COUNT = 20;
export const NOBODY = null;

// `forms`: one, few, many, for the count line of the stage.
export const CATEGORIES = [
  { id: 'trees', label: 'Drzewa', tip: 'Drzewa, krzewy, grzyby i zioła', forms: ['drzewo', 'drzewa', 'drzew'] },
  { id: 'rocks', label: 'Skały', tip: 'Głazy i skały', forms: ['skała', 'skały', 'skał'] },
  { id: 'deposits', label: 'Złoża', tip: 'Złoża z ilością surowca', forms: ['złoże', 'złoża', 'złóż'] },
  { id: 'animals', label: 'Zwierzęta', tip: 'Dzikie stada i zwierzęta hodowlane', forms: ['zwierzę', 'zwierzęta', 'zwierząt'] },
  { id: 'fish', label: 'Ławice ryb', tip: 'Ławice ryb, tylko na wodzie', forms: ['ławica', 'ławice', 'ławic'] },
  { id: 'owned', label: 'Budynki i ludzie', tip: 'Budynki, ludzie, wehikuły, drogowskazy i skrzynie', forms: ['budynek lub osoba', 'budynki i ludzie', 'budynków i ludzi'] },
];
export const categoryOf = (id) => CATEGORIES.find((category) => category.id === id);

// Where a thing may stand. `grow`: ground that plants take; `build`: ground a building takes.
const kind = (category, label, site, words, extra = {}) => ({ category, label, site, words, ...extra });
const building = (label, words = '') => kind('owned', label, 'build', `budynek dom house sethouse ${words}`, { sub: 'building', ownable: true });
const person = (label, words = '') => kind('owned', label, 'walk', `człowiek osadnik human sethuman ${words}`, { sub: 'person', ownable: true });
const vehicle = (label, site, words = '') => kind('owned', label, site, `wehikuł pojazd vehicle setvehicle ${words}`, { sub: 'vehicle', ownable: true });
const deposit = (label, good, colour, words) => kind('deposits', label, 'land', `złoże surowiec ruda ${words}`, { amount: true, good, colour });
const herd = (label, words, ownable = false) => kind('animals', label, 'walk', `zwierzę stado animal setanimal ${words}`, { count: true, ownable });

export const KINDS = [
  kind('trees', 'Dąb', 'grow', 'drzewo liściaste oak tree'),
  kind('trees', 'Buk', 'grow', 'drzewo liściaste beech tree'),
  kind('trees', 'Brzoza', 'grow', 'drzewo liściaste birch tree'),
  kind('trees', 'Świerk', 'grow', 'drzewo iglaste choinka spruce tree'),
  kind('trees', 'Sosna', 'grow', 'drzewo iglaste pine tree'),
  kind('trees', 'Palma', 'grow', 'drzewo palm tree'),
  kind('trees', 'Krzak', 'grow', 'krzew zarośla bush'),
  kind('trees', 'Grzyby', 'grow', 'grzyb polana mushroom'),
  kind('trees', 'Zioła', 'grow', 'zioło herb'),
  kind('rocks', 'Głaz', 'land', 'kamień rock boulder'),
  kind('rocks', 'Mały głaz', 'land', 'kamień rock'),
  kind('rocks', 'Skalna iglica', 'land', 'skała rock spire'),
  kind('rocks', 'Zwalone drzewo', 'land', 'pień kłoda log'),
  deposit('Złoże żelaza', 'Żelazo', '#b9c2cc', 'żelazo iron'),
  deposit('Złoże złota', 'Złoto', '#f2c14e', 'złoto gold'),
  deposit('Złoże kamienia', 'Kamień', '#d8d2c2', 'kamień kamieniołom stone'),
  deposit('Złoże gliny', 'Glina', '#d08a5a', 'glina clay'),
  herd('Wilki', 'wilk wolf drapieżnik'),
  herd('Niedźwiedzie', 'niedźwiedź bear drapieżnik'),
  herd('Dziki', 'dzik boar'),
  herd('Zające', 'zając hare'),
  herd('Owca', 'owce sheep hodowla', true),
  herd('Wół', 'woły bydło ox hodowla', true),
  kind('fish', 'Ławica ryb', 'water', 'ryba ryby fish łowisko', { amount: true, good: 'Ryba', colour: '#cfe6f2' }),
  building('Kwatera główna', 'hq siedziba'),
  building('Dom (poziom 1)'),
  building('Magazyn (poziom 1)', 'skład'),
  building('Farma', 'pole'),
  building('Kuźnia (poziom 1)', 'kowal'),
  building('Koszary', 'wojsko'),
  building('Wieża obronna (poziom 1)', 'obrona'),
  building('Mur obronny', 'palisada brama'),
  person('Cywil'),
  person('Tragarz'),
  person('Budowniczy'),
  person('Zwiadowca'),
  person('Kupiec', 'handel'),
  person('Druid'),
  person('Włócznik', 'żołnierz wojownik'),
  person('Miecznik', 'żołnierz wojownik'),
  person('Łucznik', 'żołnierz wojownik'),
  vehicle('Wózek ręczny', 'walk', 'wóz'),
  vehicle('Zaprzęg', 'walk', 'wóz'),
  vehicle('Katapulta', 'walk', 'oblężenie'),
  vehicle('Statek', 'water', 'okręt łódź ship'),
  vehicle('Statek handlowy', 'water', 'okręt łódź ship'),
  kind('owned', 'Drogowskaz', 'walk', 'guide setguide znak', { sub: 'signpost', ownable: true }),
  kind('owned', 'Skrzynia', 'walk', 'skarb chest', { sub: 'chest' }),
];
export const KIND = Object.fromEntries(KINDS.map((item) => [item.label, item]));
export const SUB_LABELS = { building: 'Budynek', person: 'Człowiek', vehicle: 'Wehikuł', signpost: 'Drogowskaz', chest: 'Skrzynia' };

// One stroke of "Rozsiej" places a natural-looking group: a mix of kinds in given shares.
const preset = (category, label, mix, words, noun) => ({ category, label, mix, words, noun });
export const PRESETS = [
  preset('trees', 'Las', { Dąb: 3, Buk: 3, Świerk: 2, Krzak: 1 }, 'drzewa bór forest', ['drzewo', 'drzewa', 'drzew']),
  preset('trees', 'Las iglasty', { Świerk: 3, Sosna: 3 }, 'drzewa bór świerki forest', ['drzewo', 'drzewa', 'drzew']),
  preset('trees', 'Gaj brzozowy', { Brzoza: 4, Krzak: 1 }, 'drzewa brzozy', ['drzewo', 'drzewa', 'drzew']),
  preset('trees', 'Gaj palmowy', { Palma: 1 }, 'drzewa palmy', ['drzewo', 'drzewa', 'drzew']),
  preset('trees', 'Grzybowa polana', { Grzyby: 4, Krzak: 1 }, 'grzyby łąka', ['kępa', 'kępy', 'kęp']),
  preset('trees', 'Zioła na łące', { Zioła: 1 }, 'zioło zielarz', ['kępa', 'kępy', 'kęp']),
  preset('rocks', 'Rumowisko', { Głaz: 2, 'Mały głaz': 4 }, 'kamienie głazy', ['głaz', 'głazy', 'głazów']),
  preset('rocks', 'Skalne iglice', { 'Skalna iglica': 3, Głaz: 1 }, 'skały góry', ['skała', 'skały', 'skał']),
  preset('deposits', 'Żyła rudy żelaza', { 'Złoże żelaza': 1 }, 'żelazo ruda kopalnia', ['złoże', 'złoża', 'złóż']),
  preset('deposits', 'Żyła złota', { 'Złoże złota': 1 }, 'złoto ruda kopalnia', ['złoże', 'złoża', 'złóż']),
  preset('deposits', 'Kamieniołom', { 'Złoże kamienia': 1 }, 'kamień', ['złoże', 'złoża', 'złóż']),
  preset('deposits', 'Glinianka', { 'Złoże gliny': 1 }, 'glina', ['złoże', 'złoża', 'złóż']),
  preset('animals', 'Dzika zwierzyna', { Dziki: 2, Zające: 3 }, 'zwierzęta polowanie', ['stado', 'stada', 'stad']),
  preset('animals', 'Drapieżniki', { Wilki: 3, Niedźwiedzie: 1 }, 'wilki niedźwiedzie', ['stado', 'stada', 'stad']),
  preset('fish', 'Łowisko', { 'Ławica ryb': 1 }, 'ryby ławice', ['ławica', 'ławice', 'ławic']),
];
export const PRESET = Object.fromEntries(PRESETS.map((item) => [item.label, item]));

// ---------- where a thing may stand ----------
const PLANT_FREE = new Set(['mountain', 'snow', 'ice']);
const GROUND_WORDS = { mountain: 'na skale', snow: 'na śniegu', ice: 'na lodzie' };

// The reason a kind cannot stand on a cell, or null. Said at the cursor, in the status bar.
export function siteProblem(item, terrain, cell) {
  if (cell === null || !terrain.inside(cell.c, cell.r)) return 'poza mapą';
  const index = terrain.index(cell.c, cell.r);
  const ground = terrain.kindOf(index);
  const water = terrain.isWater(index);
  if (item.site === 'water') return water ? null : item.category === 'fish' ? 'ryby tylko na wodzie' : 'statek tylko na wodzie';
  if (water) return item.category === 'trees' ? 'drzewa nie rosną w wodzie' : 'to nie stanie na wodzie';
  const steep = terrain.height[index] >= STEEP_HEIGHT;
  if (item.site === 'grow' && PLANT_FREE.has(ground.id)) return `drzewa nie rosną ${GROUND_WORDS[ground.id]}`;
  if (item.site === 'grow' && steep) return 'drzewa nie rosną na stromym zboczu';
  if (item.site === 'build' && (ground.blocked || ground.walkOnly || steep)) return 'tu nie da się budować';
  if (item.site === 'walk' && (ground.blocked || steep)) return 'tu nie da się dojść';
  return null;
}
// What no switch overrides: water things on land and land things on water.
export const hardProblem = (item, terrain, cell) => {
  const problem = siteProblem(item, terrain, cell);
  if (problem === null || cell === null || !terrain.inside(cell.c, cell.r)) return problem;
  const water = terrain.isWater(terrain.index(cell.c, cell.r));
  return water !== (item.site === 'water') ? problem : null;
};

export function makeObject(item, node, { owner = NOBODY, amount = DEFAULT_AMOUNT, count = DEFAULT_COUNT } = {}) {
  const made = { id: nextId('o'), category: item.category, kind: item.label, x: node.x, y: node.y };
  if (item.ownable) made.owner = owner;
  if (item.amount) made.amount = amount;
  if (item.count) made.count = count;
  return made;
}

// ---------- demo content ----------
const FORESTS = 16;
const TREES_PER_FOREST = 14;
const FOREST_REACH_CELLS = 5;
const DEMO_SINGLES = [
  ['Głaz', 26],
  ['Złoże żelaza', 4],
  ['Złoże złota', 2],
  ['Złoże kamienia', 4],
  ['Złoże gliny', 3],
  ['Wilki', 2],
  ['Dziki', 2],
  ['Zające', 3],
  ['Ławica ryb', 8],
  ['Skrzynia', 2],
];
const GROUP_KINDS = { people: ['Miecznik', 'Włócznik', 'Cywil'], houses: ['Koszary', 'Magazyn (poziom 1)'], vehicles: ['Statek'] };
const ATTEMPTS = 60;

// Forests in clusters, single things where they may stand, and the people, buildings and vehicles
// that the demo groups already point at, so a selected object can show its group.
export function demoObjects(terrain) {
  const random = mulberry(OBJECTS_SEED);
  const size = terrain.size;
  const objects = [];
  const taken = new Set();
  const cellAt = () => ({ c: Math.floor(random() * size), r: Math.floor(random() * size) });
  const put = (item, cell, extra) => {
    const node = toNode(cell.c, cell.r);
    if (taken.has(`${node.x},${node.y}`) || siteProblem(item, terrain, cell) !== null) return false;
    taken.add(`${node.x},${node.y}`);
    objects.push(makeObject(item, node, extra));
    return true;
  };
  for (const group of project.groups) {
    group.members.forEach((member, index) => {
      const names = GROUP_KINDS[group.type];
      taken.add(`${member.x},${member.y}`);
      objects.push(makeObject(KIND[group.name === 'Bjarni' ? 'Zwiadowca' : names[index % names.length]], member, { owner: group.player }));
    });
  }
  const forests = PRESETS.filter((item) => item.category === 'trees').slice(0, 3);
  for (let forest = 0; forest < FORESTS; forest++) {
    const centre = cellAt();
    const kinds = Object.keys(forests[forest % forests.length].mix);
    for (let tree = 0; tree < TREES_PER_FOREST; tree++) {
      const cell = { c: centre.c + Math.round((random() - 0.5) * 2 * FOREST_REACH_CELLS), r: centre.r + Math.round((random() - 0.5) * 2 * FOREST_REACH_CELLS) };
      if (terrain.inside(cell.c, cell.r)) put(KIND[kinds[Math.floor(random() * kinds.length)]], cell);
    }
  }
  for (const [label, wanted] of DEMO_SINGLES) {
    for (let placed = 0, attempt = 0; placed < wanted && attempt < ATTEMPTS; attempt++) {
      if (put(KIND[label], cellAt(), { amount: 100 + Math.floor(random() * 7) * 50, count: 2 + Math.floor(random() * 5) })) placed++;
    }
  }
  for (const player of project.players) {
    if (player.start === null) continue;
    const cell = fromNode(player.start.x + 8, player.start.y + 4);
    if (terrain.inside(cell.c, cell.r)) put(KIND.Drogowskaz, cell, { owner: player.n });
    // A herd of the player beside a wild one of the same kind: only the layer „Właściciele” tells them apart.
    const herd = fromNode(player.start.x + 14, player.start.y - 6);
    const wild = fromNode(player.start.x + 20, player.start.y - 2);
    if (terrain.inside(herd.c, herd.r)) put(KIND.Owca, herd, { owner: player.n, count: 4 });
    if (terrain.inside(wild.c, wild.r)) put(KIND.Owca, wild, { count: 3 });
  }
  return objects;
}
