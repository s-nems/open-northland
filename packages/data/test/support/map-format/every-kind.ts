import {
  GOAL_FIELDS,
  type LineField,
  type LineValue,
  RESULT_FIELDS,
  WEATHER_DENSITY_STEP,
} from '../../../src/map-format/lines.js';
import {
  ANIMAL_TRAITS,
  BUILDING_TRAITS,
  CHEST_CONTENTS,
  MASK_BITS,
  type MaskTable,
  nameOfBit,
  PERSON_TRAITS,
  UNNAMED_BIT,
} from '../../../src/map-format/masks.js';
import { PLAYER_COLOR_NAMES } from '../../../src/schema/maps/script.js';
import { type CorpusMap, headerOf, storedAsset, terrainOf } from './corpus.js';

/**
 * Every Kind: a map made by a generator that holds every kind of rule line, each field filled, every
 * named form a field takes used at least once, the first sixteen seat colours and a WebP picture. Its
 * rules are listed one kind to a rule, conditions first, named after their kind.
 */
const MAP = '7c1e9a42-3d5b-4f86-a0e2-9b4d6c8f1a37';
const header = headerOf(MAP);
/** A map past 256 nodes, so a set of its far object's node takes two bytes. */
const SIDE = 12;
const PACK = '0f1e2d3c4b5a69788796a5b4c3d2e1f00f1e2d3c4b5a69788796a5b4c3d2e1f0';
/** The side of the map's picture, in px. */
const PICTURE_SIDE = 2;
const SEATS = 16;
/** The seats the computer plays; the rest are closed. */
const COMPUTER_SEATS = 8;
/** A campaign and mission number of a separate map. */
const CAMPAIGN = 3;
const MISSION = 7;
/** Weather a line lets fall at four tenths of full. */
const DENSITY = 40 * WEATHER_DENSITY_STEP;
const SAMPLE_SECONDS = 30;
const SAMPLE_RANGE = 3;
const SAMPLE_MARKER = 2;
const SAMPLE_LIMIT = 4;
const SAMPLE_INTEGER = -7;

const picture = storedAsset(MAP, 'fc25a5eaae747296', 'image/webp');

/** Every bit `table` names, and the first it does not, by the names a mask is written with. */
function everyBit(table: MaskTable): string[] {
  const unnamed = Array.from({ length: MASK_BITS }, (_, bit) => nameOfBit(table, bit)).find((name) =>
    UNNAMED_BIT.test(name),
  );
  return [...Object.keys(table), ...(unnamed === undefined ? [] : [unnamed])];
}

/** The values a field of each kind takes in turn, every named form among them. */
const SAMPLES: { readonly [Value in LineValue]: readonly unknown[] } = {
  seat: [0, 'wild'],
  wildSeat: [0, 'wild'],
  everySeat: [0, 'every'],
  tribe: ['fjordfolk'],
  job: ['warden'],
  vehicleType: ['barrow'],
  good: ['axe'],
  houseType: ['hall'],
  house: ['Hall'],
  landscape: ['birch'],
  point: ['p1'],
  pointOrClear: ['p1', 'clear'],
  area: ['a1'],
  areaOrWholeMap: ['a1', 'wholeMap'],
  square: ['sq1'],
  range: [SAMPLE_RANGE],
  seconds: [SAMPLE_SECONDS],
  people: ['g1', 'untagged'],
  vehicles: ['g3', 'untagged'],
  buildings: ['g2', 'untagged'],
  animals: ['g4', 'untagged'],
  newPeople: ['g1', 'none'],
  newPeopleOrKeep: ['g1', 'none', 'keep'],
  newVehicles: ['g3', 'none'],
  newBuildings: ['g2', 'none'],
  newAnimals: ['g4', 'none'],
  rule: ['r0'],
  text: ['t1'],
  page: ['pg1'],
  tribute: ['tr1'],
  signal: ['sg1'],
  map: [{ campaign: CAMPAIGN, mission: MISSION }],
  separateMap: [{ campaign: CAMPAIGN, mission: MISSION + 1 }],
  stance: ['friend', 'neutral', 'enemy'],
  personTraits: [everyBit(PERSON_TRAITS)],
  animalTraits: [everyBit(ANIMAL_TRAITS)],
  chestContents: [everyBit(CHEST_CONTENTS)],
  buildingTrait: everyBit(BUILDING_TRAITS),
  flag: [true, false],
  integer: [SAMPLE_INTEGER],
  count: [1],
  atLeastOne: [2],
  limit: [SAMPLE_LIMIT, 'all'],
  weather: ['rain', 'snow'],
  density: [DENSITY],
  landscapeSize: [1],
  marker: [SAMPLE_MARKER],
  infoLine: [1],
};
/** Fields that name an animal hold its species and age, which the pack names apart from people. */
const FIELD_SAMPLES: Readonly<Record<string, readonly unknown[]>> = { species: ['elk'], age: ['grown'] };

/**
 * One line of each kind of `fields`, and more of a kind whose field has samples no earlier line used,
 * until every sample is used: a line takes each field's next unused sample, or its first.
 */
function linesOf(fields: Readonly<Record<string, readonly LineField[]>>, next: Map<string, number>) {
  return Object.entries(fields).map(([kind, list]) => {
    const samplesOf = (field: LineField) => FIELD_SAMPLES[field.name] ?? SAMPLES[field.value];
    const keyOf = (field: LineField) => (field.name in FIELD_SAMPLES ? field.name : field.value);
    const remaining = Math.max(
      1,
      ...list.map((field) => samplesOf(field).length - (next.get(keyOf(field)) ?? 0)),
    );
    const lines = Array.from({ length: remaining }, () =>
      Object.fromEntries([
        ['kind', kind],
        ...list.map((field) => {
          const samples = samplesOf(field);
          const at = next.get(keyOf(field)) ?? 0;
          if (at < samples.length) next.set(keyOf(field), at + 1);
          return [field.name, samples[at < samples.length ? at : 0]];
        }),
      ]),
    );
    return { kind, lines };
  });
}

const used = new Map<string, number>();
const conditions = linesOf(GOAL_FIELDS, used);
const actions = linesOf(RESULT_FIELDS, used);
const rules = [
  ...conditions.map(({ kind, lines }) => ({ label: kind, require: 'all', conditions: lines, actions: [] })),
  ...actions.map(({ kind, lines }) => ({
    label: kind,
    require: 'all',
    conditions: [{ kind: 'always' }],
    actions: lines,
  })),
].map((rule, index) => ({ id: `r${index}`, ...rule }));

const script = {
  header: header('script'),
  seats: Array.from({ length: SEATS }, (_, seat) => ({
    seat,
    control: seat === 0 ? 'human' : seat < COMPUTER_SEATS ? 'computer' : 'none',
    tribe: seat % 2 === 0 ? 'fjordfolk' : 'marshfolk',
    color: PLAYER_COLOR_NAMES[seat],
  })),
  victory: [],
  relations: [],
  relationFlags: [],
  start: {
    papers: [
      { seat: 0, kind: 'placeAny' },
      { seat: 0, kind: 'placeStockedHouse', houseType: 'lodge' },
      { seat: 1, kind: 'buildPermit', houseType: 'keep' },
    ],
    bans: [],
    weather: [{ kind: 'sand', min: { hx: 0, hy: 0 }, max: { hx: 3, hy: 3 }, density: DENSITY }],
  },
  places: [
    { id: 'p1', kind: 'point', hx: 4, hy: 4 },
    { id: 'a1', kind: 'area', hx: 8, hy: 8, range: SAMPLE_RANGE },
    { id: 'sq1', kind: 'square', hx: 6, hy: 6, range: 1 },
  ],
  groups: [
    { id: 'g1', kind: 'people', number: 1 },
    { id: 'g2', kind: 'buildings', number: 2 },
    { id: 'g3', kind: 'vehicles', number: 3, label: 'Wozy' },
    { id: 'g4', kind: 'animals', number: 4 },
  ],
  signals: [{ id: 'sg1', slot: 1 }],
  tributes: [{ id: 'tr1', slot: 0 }],
  folders: [{ id: 'f1', rules }],
  computer: [
    {
      seat: 1,
      switchedOff: ['collectResources', 'guideBuild', 'homeExpansion', 'houseBuild', 'military', 'roadBuild'],
      civilians: { target: 60 },
      conditions: [],
      tasks: [
        { kind: 'defend', inactive: true, weight: 1, condition: 'always', area: 'a1', soldiers: { min: 1 } },
        ...['none', 'attack', 'ignore', 'flee'].map((orders) => ({
          kind: 'attack',
          label: `Atak ${orders}`,
          inactive: true,
          weight: 1,
          condition: 'always',
          area: 'a1',
          soldiers: { min: 1 },
          rally: 'p1',
          orders,
        })),
        {
          kind: 'spawnPeople',
          label: 'Posiłki',
          inactive: true,
          weight: 1,
          condition: 'never',
          tribe: 'marshfolk',
          job: 'porter',
          point: 'p1',
          count: 2,
        },
        { kind: 'setStance', label: 'Pokój', weight: 1, condition: 'never', to: 0, stance: 'neutral' },
        { kind: 'disband', label: 'Rozejście', condition: 'never' },
      ],
    },
    {
      seat: 2,
      conditions: [
        { slot: 2, kind: 'always' },
        { slot: 3, label: 'Po minucie', kind: 'timeSinceStart', seconds: SAMPLE_SECONDS },
        { slot: 4, label: 'Oba', kind: 'combined', require: 'all', conditions: [2, 3] },
        { slot: 5, label: 'Zwłoka', kind: 'delayedChange', of: 3, delaySeconds: SAMPLE_SECONDS },
        { slot: 6, label: 'Wojna', kind: 'stanceIs', sticky: true, from: 2, to: 0, stance: 'enemy' },
        { slot: 7, label: 'Obcy', kind: 'someoneInArea', area: 'a1', seat: 0 },
        {
          slot: 8,
          label: 'Dom',
          kind: 'buildingInArea',
          sticky: true,
          area: 'a1',
          seat: 0,
          houseType: 'hall',
        },
        { slot: 9, label: 'Spotkanie', kind: 'seatMet', sticky: true, seer: 2, seen: 0 },
        { slot: 10, label: 'Upadek', kind: 'seatDefeated', seat: 0 },
        { slot: 11, label: 'Armia', kind: 'soldierCount', sticky: true, seat: 0, count: 5 },
        { label: 'Róg', kind: 'signalRaised', signal: 'sg1' },
        {
          slot: 12,
          label: 'Rytm',
          kind: 'timerCycle',
          delaySeconds: 0,
          activeSeconds: SAMPLE_SECONDS,
          inactiveSeconds: SAMPLE_SECONDS,
        },
      ],
      tasks: [],
    },
  ],
  modules: {
    gearSchedule: {
      seats: [1],
      steps: [
        { atSeconds: SAMPLE_SECONDS, grants: [{ goods: ['axe'] }] },
        { atSeconds: 2 * SAMPLE_SECONDS, weaponUpgrades: [{ from: 'axe', to: 'mail' }] },
      ],
    },
  },
  units: [
    {
      id: 'u1',
      kind: 'person',
      label: 'Zwiadowca',
      hx: 2,
      hy: 2,
      seat: 0,
      tribe: 'fjordfolk',
      job: 'warden',
      behavior: everyBit(PERSON_TRAITS),
      equipment: { armor: 'mail', boots: 'shoes' },
    },
    { id: 'u2', kind: 'building', hx: 6, hy: 2, seat: 0, house: 'Hall', level: 0 },
    {
      id: 'u3',
      kind: 'animal',
      label: 'Łoś',
      hx: 2,
      hy: 8,
      seat: 'wild',
      species: 'elk',
      behavior: everyBit(ANIMAL_TRAITS),
    },
    {
      id: 'u4',
      kind: 'vehicle',
      label: 'Taczka',
      hx: 4,
      hy: 8,
      seat: 0,
      tribe: 'fjordfolk',
      vehicleType: 'barrow',
    },
    { id: 'u5', kind: 'signpost', label: 'Drogowskaz', hx: 8, hy: 2, seat: 0 },
  ],
  families: [],
};

const meta = {
  header: header('meta'),
  identity: {
    revision: 1,
    created: { release: '0.9.0', at: '2026-12-01T08:00:00Z' },
    saved: { release: '0.9.0', at: '2026-12-01T08:00:00Z' },
  },
  title: { eng: 'Every Kind' },
  language: 'eng',
  checkedAgainst: { pack: PACK },
  origin: { kind: 'generator' },
  listing: { types: ['singlePlayer'], mode: { title: { eng: 'Every line' } } },
  picture: picture.id,
  subMaps: [],
  assets: [
    {
      id: picture.id,
      type: 'image/webp',
      bytes: picture.bytes.length,
      width: PICTURE_SIDE,
      height: PICTURE_SIDE,
    },
  ],
};

export const EVERY_KIND: CorpusMap = {
  id: MAP,
  meta,
  main: {
    terrain: terrainOf(header, SIDE, SIDE, undefined, { everyLane: false, farObject: true }),
    script,
    texts: { header: header('texts'), texts: { t1: { eng: 'A line of the rules.' } } },
    briefing: {
      header: header('briefing'),
      pages: [
        {
          id: 'pg1',
          label: 'Widoki',
          layout: [
            { kind: 'title', text: 't1', align: 'right', color: 'dark' },
            { kind: 'body', text: 't1', color: 'white' },
            { kind: 'body', text: 't1', color: 'dimmed' },
            { kind: 'view', shows: { kind: 'node', hx: 2, hy: 2 } },
            { kind: 'view', shows: { kind: 'person', group: 'g1' } },
            { kind: 'view', shows: { kind: 'portrait', group: 'g1' } },
          ],
        },
      ],
    },
  },
  subMaps: new Map(),
  assets: [picture],
};
