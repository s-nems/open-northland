// The one map the mockup has open, a small event bus the stages use to hear about changes, and the
// single way to change the map so that every change is one named undo step.

import { CONTROL_CLOSED, DEMO_MAPS, makePlayer } from './data.js';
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

// `ending.mode`: rivals, goods, people, time or own. `intended` holds the keys of warnings marked as
// intended. `demo` names the demo map ("fiord", "wyspy") or is null for a map the author started.
export const project = {};

// Problems of the demo scenario that no stage of the mockup computes. `place` is in hexes.
const FIORD_PROBLEMS = [
  { key: 'iron2', level: 'warning', stage: 'objects', text: 'Gracz 2 (czerwony) nie ma dojścia do żadnego złoża żelaza.', action: 'Pokaż okolicę startu', place: { x: 168, y: 184 } },
  { key: 'steep0', level: 'warning', stage: 'terrain', text: 'Start gracza 0 (Osada Eryka) leży przy stromym zboczu: zmieści się tam mało budynków.', action: 'Pokaż na mapie', place: { x: 60, y: 68 } },
];

const EMPTY = { players: [], attitudes: {}, room: {}, objects: [], texts: null, addons: {}, places: [], groups: [], folders: [], rules: [], problems: [], submaps: [] };

export function loadDemo(id) {
  const map = DEMO_MAPS[id];
  const scripted = id === 'fiord' ? buildDemoRules() : { folders: [], rules: [] };
  replaceProject({
    ...structuredClone(EMPTY),
    name: map.name,
    kind: map.kind,
    cells: map.cells,
    demo: id,
    ground: null,
    players: structuredClone(map.players),
    places: id === 'fiord' ? structuredClone(DEMO_PLACES) : [],
    groups: id === 'fiord' ? structuredClone(DEMO_GROUPS) : [],
    ...scripted,
    ending: { mode: map.kind === 'scenario' ? 'own' : 'rivals', good: 'Złoto', n: 200, time: 3600 },
    problems: id === 'fiord' ? FIORD_PROBLEMS : [],
    submaps: id === 'fiord' ? ['Jaskinia pod górą'] : [],
  });
}

export function loadBlank({ name, kind, cells, ground }) {
  replaceProject({ ...structuredClone(EMPTY), name, kind, cells, demo: null, ground, ending: { mode: kind === 'scenario' ? 'own' : 'rivals', good: 'Złoto', n: 200, time: 3600 } });
}

function replaceProject(next) {
  for (const key of Object.keys(project)) delete project[key];
  Object.assign(project, next, { intended: new Set(), serial: next.rules.length, started: new Set() });
  bus.emit('project');
}

export const playerOf = (n) => project.players.find((player) => player.n === n);
// The map view hides what a closed seat owns, as a match does.
export const seatClosed = (n) => playerOf(n)?.control === CONTROL_CLOSED;
export const hiddenObject = (object) => object.owner !== undefined && object.owner !== null && seatClosed(object.owner);
export const placeOf = (id) => project.places.find((place) => place.id === id);
export const groupOf = (id) => project.groups.find((group) => group.id === id);
export const ruleOf = (id) => project.rules.find((rule) => rule.id === id);
export const orderOf = (rule) => project.rules.indexOf(rule) + 1;
export const nextId = (prefix) => `${prefix}${++project.serial}n`;

// Player numbers come from scripts, so a new player takes the lowest free number and deleting one
// never renumbers the others.
export function addPlayer() {
  let n = 0;
  while (playerOf(n) !== undefined) n++;
  const player = makePlayer(n, project.kind);
  project.players.push(player);
  project.players.sort((a, b) => a.n - b.n);
  return player;
}

// ---------- one way to change the map ----------
// What an undo step saves. Terrain keeps its own snapshots (see terrain.js).
const SAVED_KEYS = ['kind', 'players', 'attitudes', 'room', 'objects', 'texts', 'addons', 'places', 'groups', 'folders', 'rules', 'ending', 'name'];
const capture = () => structuredClone(Object.fromEntries(SAVED_KEYS.map((key) => [key, project[key]])));
const restore = (saved) => Object.assign(project, structuredClone(saved));
export const TOPICS = ['rules', 'players', 'objects', 'texts'];

let recorder = null;
export const setRecorder = (record) => (recorder = record);

// Runs `apply` as one undo step named `label`, then tells the stages that listen to `topic`.
export function change(label, apply, topic = 'rules') {
  const commit = recorder(label, capture, restore);
  apply();
  commit();
  project.started.add(topic);
  bus.emit(topic);
}

// Rules and their parts changed: lists, counts and the map marks redraw.
export const touchRules = () => bus.emit('rules');
