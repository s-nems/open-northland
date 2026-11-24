// The one map the mockup has open, and a small event bus the stages use to hear about changes.

import { DEMO_MAP_CELLS, DEMO_MAP_NAME, PLAYERS } from './data.js';
import { DEMO_GROUPS, DEMO_PLACES, buildDemoRules } from './rules-data.js';

const listeners = new Map();

export const bus = {
  on(type, listener) {
    listeners.set(type, [...(listeners.get(type) ?? []), listener]);
  },
  emit(type, detail) {
    for (const listener of listeners.get(type) ?? []) listener(detail);
  },
};

// `ending.mode`: rivals, goods, time or own. `intended` holds the keys of warnings marked as intended.
export const project = {};

// Problems that come from stages the mockup only sketches. `place` is in script units.
const DEMO_PROBLEMS = [
  { key: 'start3', level: 'blocking', stage: 'players', text: 'Gracz 3 Kupcy z południa nie ma miejsca startu.', action: 'Ustaw start gracza 3', focus: 'player-3' },
  { key: 'iron2', level: 'warning', stage: 'objects', text: 'Gracz 2 nie ma dojścia do żadnego złoża żelaza.', action: 'Pokaż okolicę startu', place: { x: 168, y: 184 } },
  { key: 'steep0', level: 'warning', stage: 'terrain', text: 'Start gracza 0 leży przy stromym zboczu: zmieści się tam mało budynków.', action: 'Pokaż na mapie', place: { x: 60, y: 68 } },
  { key: 'english', level: 'warning', stage: 'texts', text: 'W języku angielskim brakuje 14 tekstów. Gracz zobaczy je po polsku.', action: 'Pokaż brakujące teksty', focus: 'missing-texts' },
];

export function loadDemo() {
  const { folders, rules } = buildDemoRules();
  replaceProject({
    name: DEMO_MAP_NAME,
    kind: 'scenario',
    cells: DEMO_MAP_CELLS,
    demo: true,
    ground: null,
    players: structuredClone(PLAYERS),
    places: structuredClone(DEMO_PLACES),
    groups: structuredClone(DEMO_GROUPS),
    folders,
    rules,
    ending: { mode: 'own', good: 'Złoto', n: 200, time: 3600 },
    problems: DEMO_PROBLEMS,
    submaps: ['Jaskinia pod górą'],
  });
}

export function loadBlank({ name, kind, cells, ground }) {
  replaceProject({
    name,
    kind,
    cells,
    demo: false,
    ground,
    players: [],
    places: [],
    groups: [],
    folders: [],
    rules: [],
    ending: { mode: 'rivals', good: 'Złoto', n: 200, time: 3600 },
    problems: [],
    submaps: [],
  });
}

function replaceProject(next) {
  for (const key of Object.keys(project)) delete project[key];
  Object.assign(project, next, { intended: new Set(), serial: next.rules.length });
  bus.emit('project');
}

export const playerOf = (n) => project.players.find((player) => player.n === n);
export const placeOf = (id) => project.places.find((place) => place.id === id);
export const groupOf = (id) => project.groups.find((group) => group.id === id);
export const ruleOf = (id) => project.rules.find((rule) => rule.id === id);
export const orderOf = (rule) => project.rules.indexOf(rule) + 1;
export const nextId = (prefix) => `${prefix}${++project.serial}n`;

// Rules and their parts changed: lists, counts and the map marks redraw.
export const touchRules = () => bus.emit('rules');
