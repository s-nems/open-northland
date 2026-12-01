import { EDITOR_FORMAT, type EditorDocument } from '../../../../editor/src/model/editor-document.js';
import { GOAL_FIELDS, type LineField, RESULT_FIELDS } from '../../../src/map-format/lines.js';
import { PLAYER_COLOR_NAMES } from '../../../src/schema/maps/script.js';
import { type CorpusMap, headerOf, smallScope, terrainOf } from './corpus.js';

/**
 * A Draft: a scenario made in the editor and saved before it plays, so the game lists it as a draft.
 * It holds what the schema reads but a playable map does not: every kind of rule line with every
 * field unfilled, unfilled places and conditions of a computer seat, a man of no people with every
 * detail, the last eight seat colours, a sub-map without a description, and an empty room preset.
 */
const MAP = 'e5b07d3a-6f21-4c9e-8a4d-2f7b1c0e9d63';
const SOURCE_MAP = 'b81f4c6e-2a9d-4e37-9c05-7d3e1a6b8f24';
const PACK = 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90';
const header = headerOf(MAP);
const SIDE = 8;
/** The colours of the seats the other corpus maps leave unused. */
const FIRST_COLOR = 16;
const SEATS = PLAYER_COLOR_NAMES.length - FIRST_COLOR;
const HITPOINTS = 500;
const SCALE_PCT = 80;
const EXPERIENCE = 3;

/** One line of each kind of `fields`, every field unfilled. */
const unfilled = (fields: Readonly<Record<string, readonly LineField[]>>) =>
  Object.entries(fields).map(([kind, list]) =>
    Object.fromEntries([['kind', kind], ...list.map((field) => [field.name, null])]),
  );

const script = {
  header: header('script'),
  seats: Array.from({ length: SEATS }, (_, seat) => ({
    seat,
    control: seat === 0 ? 'human' : 'computer',
    tribe: 'fjordfolk',
    color: PLAYER_COLOR_NAMES[FIRST_COLOR + seat],
  })),
  victory: [],
  relations: [],
  relationFlags: [],
  start: { papers: [], bans: [], weather: [] },
  places: [],
  groups: [{ id: 'g1', kind: 'people', number: 1 }],
  signals: [],
  tributes: [],
  folders: [
    {
      id: 'f1',
      rules: [
        { id: 'r0', require: 'all', conditions: unfilled(GOAL_FIELDS), actions: [] },
        { id: 'r1', require: 'all', conditions: [], actions: unfilled(RESULT_FIELDS) },
      ],
    },
  ],
  computer: [
    {
      seat: 1,
      idleArea: null,
      conditions: [
        { slot: 0, kind: 'combined', require: 'all', conditions: [null] },
        { slot: 1, kind: 'someoneInArea', area: null, seat: 'any' },
        { slot: 2, kind: 'buildingInArea', area: null, seat: 'any', houseType: 'any' },
      ],
      tasks: [
        { kind: 'defend', weight: 1, condition: null, area: null, soldiers: { min: 0 } },
        {
          kind: 'attack',
          weight: 1,
          condition: null,
          area: null,
          soldiers: { min: 0 },
          rally: null,
          orders: 'attack',
        },
        {
          kind: 'spawnPeople',
          weight: 1,
          condition: null,
          tribe: 'fjordfolk',
          job: 'porter',
          point: null,
          count: 1,
        },
        { kind: 'disband', condition: null },
      ],
    },
  ],
  modules: {},
  units: [
    { id: 'u1', kind: 'building', hx: 2, hy: 2, seat: 0, house: 'Hall', level: 0 },
    { id: 'u2', kind: 'vehicle', hx: 6, hy: 2, seat: 0, tribe: 'fjordfolk', vehicleType: 'barrow' },
    {
      id: 'u3',
      kind: 'person',
      label: 'Nikt',
      hx: 4,
      hy: 4,
      seat: 0,
      noPeople: true,
      group: 'g1',
      behavior: ['idle'],
      gathers: 'timber',
      home: 'u1',
      work: 'u1',
      crews: { vehicle: 'u2' },
      experience: [{ track: 'hauling', amount: EXPERIENCE }],
      equipment: { tool: 'axe' },
      hitpoints: HITPOINTS,
      scalePct: SCALE_PCT,
    },
    { id: 'u4', kind: 'person', hx: 5, hy: 4, seat: 1, noPeople: true },
  ],
  families: [],
};

const SUB = 's1';

const editor: EditorDocument = {
  editorFormat: EDITOR_FORMAT,
  map: MAP,
  kind: 'scenario',
  ending: { choice: 'ownRules' },
  intended: [],
};

export const DRAFT: CorpusMap = {
  id: MAP,
  meta: {
    header: header('meta'),
    identity: {
      revision: 2,
      created: { release: '0.9.0', at: '2026-12-01T09:00:00Z' },
      saved: { release: '0.9.0', at: '2026-12-01T09:30:00Z' },
    },
    title: { pol: 'Szkic' },
    language: 'pol',
    checkedAgainst: { pack: PACK },
    origin: { kind: 'editor', copyOf: { map: SOURCE_MAP } },
    listing: { types: ['userSinglePlayer'], roomDefaults: {} },
    subMaps: [{ id: SUB, title: { pol: 'Piwnica' } }],
    assets: [],
  },
  main: {
    terrain: terrainOf(header, SIDE, SIDE, undefined, { everyLane: false }),
    script,
    texts: { header: header('texts'), texts: {} },
    briefing: { header: header('briefing'), pages: [] },
  },
  subMaps: new Map([[SUB, smallScope(header, SUB)]]),
  editor,
  assets: [],
};
