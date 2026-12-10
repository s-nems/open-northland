import { PLAYER_COLOR_NAMES } from '@open-northland/data';
import { type CorpusMap, corpusLines, headerOf, smallScope, terrainOf } from './corpus.js';
import { EVERY_KIND } from './every-kind.js';
import { FROST_BAY } from './frost-bay.js';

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

const { unfilled } = corpusLines();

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
  groups: [{ id: 'gp1', kind: 'people' }],
  signals: [],
  tributes: [],
  folders: [
    {
      id: 'f1',
      rules: [
        { id: 'r0', require: 'all', conditions: unfilled.conditions, actions: [] },
        { id: 'r1', require: 'all', conditions: [], actions: unfilled.actions },
      ],
    },
  ],
  computer: [
    {
      seat: 1,
      idleArea: null,
      conditions: [
        { id: 'c0', kind: 'combined', require: 'all', conditions: [null] },
        { id: 'c1', kind: 'someoneInArea', area: null, seat: 'others' },
        { id: 'c2', kind: 'buildingInArea', area: null, seat: 'others' },
        { id: 'c3', kind: 'delayedChange', of: null, delaySeconds: 0 },
        { id: 'c4', kind: 'counterIs', counter: null, comparison: 'atLeast', value: 1 },
        { id: 'c5', kind: 'forceInArea', area: null, atLeastPct: 100 },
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
          figure: { profession: 'porter' },
          point: null,
          into: 'none',
          count: 1,
        },
        { kind: 'disband', condition: null },
        { kind: 'switchOnRule', condition: null, rule: null },
        { kind: 'setParts', condition: null, parts: ['military'], on: true },
        { kind: 'build', condition: null, houseType: 'hall', area: null },
        { kind: 'manTowers', condition: null },
        {
          kind: 'landing',
          weight: 1,
          condition: null,
          area: null,
          soldiers: { min: 0 },
          rally: null,
          landAt: null,
          orders: 'attack',
        },
        {
          kind: 'patrol',
          weight: 1,
          condition: null,
          soldiers: { min: 0 },
          points: [null, null],
          orders: 'attack',
        },
        {
          kind: 'attackSeat',
          weight: 1,
          condition: null,
          soldiers: { min: 0 },
          rally: null,
          target: 0,
          orders: 'attack',
        },
      ],
    },
  ],
  units: [
    {
      id: 'u1',
      kind: 'building',
      hx: 2,
      hy: 2,
      seat: 0,
      houseType: 'hall',
      set: 'fjord',
      variant: 'longhouse',
    },
    { id: 'u2', kind: 'vehicle', hx: 6, hy: 2, seat: 0, vehicleType: 'barrow' },
    {
      id: 'u3',
      kind: 'person',
      label: 'Nikt',
      hx: 4,
      hy: 4,
      seat: 0,
      noPeople: true,
      group: 'gp1',
      behavior: ['idle'],
      gathers: 'timber',
      home: 'u1',
      work: 'u1',
      crews: { vehicle: 'u2' },
      experience: [{ track: 'hauling', amount: EXPERIENCE }],
      equipment: { tool: 'axe' },
      hitpoints: HITPOINTS,
      scalePct: SCALE_PCT,
      frostBlows: true,
    },
    { id: 'u4', kind: 'person', hx: 5, hy: 4, seat: 1, noPeople: true },
  ],
  families: [],
};

const SUB = 's1';
const PNG_SIDE = 4;
const WEBP_SIDE = 2;
/** Unlabelled pictures from the other corpus maps, so both labelled and unlabelled pictures are tested. */
const [png] = FROST_BAY.assets;
const [webp] = EVERY_KIND.assets;
if (png === undefined || webp === undefined) throw new Error('expected corpus pictures');

export const DRAFT: CorpusMap = {
  id: MAP,
  meta: {
    header: header('meta'),
    identity: {
      revision: 2,
      created: { release: '0.9.0', at: '2026-12-01T09:00:00Z' },
      saved: { release: '0.9.0', at: '2026-12-01T09:30:00Z' },
      version: { label: '0.1', revision: 1 },
    },
    title: { pol: 'Szkic' },
    language: 'pol',
    checkedAgainst: { pack: PACK },
    origin: { kind: 'editor', copyOf: { map: SOURCE_MAP } },
    listing: { types: ['userSinglePlayer'], roomDefaults: {} },
    subMaps: [{ id: SUB, title: { pol: 'Piwnica' } }],
    assets: [
      { id: png.id, type: 'image/png', bytes: png.bytes.length, width: PNG_SIDE, height: PNG_SIDE },
      { id: webp.id, type: 'image/webp', bytes: webp.bytes.length, width: WEBP_SIDE, height: WEBP_SIDE },
    ],
  },
  main: {
    terrain: terrainOf(header, SIDE, SIDE, undefined, { everyLane: false }),
    script,
    texts: { header: header('texts'), texts: {} },
    briefing: { header: header('briefing'), pages: [] },
  },
  subMaps: new Map([[SUB, smallScope(header, SUB)]]),
  assets: [png, webp],
};
