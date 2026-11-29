/**
 * Writes the committed map of the current format version, `test/fixtures/map-format/v<N>/`: every
 * document through the format's writers, beside the map's two asset files, which never change and
 * are kept as they are. After a change to the documents, run it, then the read test:
 * `npx tsx packages/data/test/support/map-format-fixture.ts`.
 */
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { assetIdOf } from '../../src/map-format/assets.js';
import { BriefingDocument } from '../../src/map-format/briefing.js';
import { writeMapDocument } from '../../src/map-format/canonical.js';
import {
  assetOfSuffix,
  MAP_DOCUMENT_SUFFIXES,
  type MapAssetFile,
  subMapDocumentSuffix,
} from '../../src/map-format/files.js';
import { encodeIndexSet, encodeLane } from '../../src/map-format/lanes.js';
import { MetaDocument } from '../../src/map-format/meta.js';
import { ScriptDocument } from '../../src/map-format/script.js';
import { StringsDocument } from '../../src/map-format/strings.js';
import { TerrainDocument } from '../../src/map-format/terrain.js';
import {
  decodeTerrain,
  encodeTerrain,
  NO_OVERLAY,
  overlayValue,
} from '../../src/map-format/terrain-lanes.js';
import { MAP_FORMAT_VERSION } from '../../src/map-format/version.js';
import { HALF_CELLS_PER_CELL } from '../../src/schema/maps/terrain/file.js';

const OUT = new URL(`../fixtures/map-format/v${MAP_FORMAT_VERSION}/`, import.meta.url);
const MAP = '3f6b2c1d-8e4a-4b7f-9c2d-5a1e7f3b9d40';
const SOURCE_MAP = '9a4e7c21-5b3f-4d8a-b6e2-0c7f1d9e3a58';
const MODE_OF = 'c27d5e90-1f4b-4a63-8d2e-7b9a0e6f4c15';
const PACK = '5e1d0c4b3a29f8e7d6c5b4a39281706f5e4d3c2b1a09f8e7d6c5b4a392817060';
/** The side of the map's picture, in px. */
const PICTURE_SIDE = 4;
const header = (document: string, subMap?: string) => ({
  document,
  format: MAP_FORMAT_VERSION,
  map: MAP,
  ...(subMap === undefined ? {} : { subMap }),
});

/** The map's picture and recording, read from the files the fixture keeps. */
function storedAsset(type: MapAssetFile['type']): { readonly id: string; readonly bytes: Uint8Array } {
  for (const name of readdirSync(OUT)) {
    const asset = assetOfSuffix(name.slice(MAP.length));
    if (asset?.type !== type) continue;
    const bytes = new Uint8Array(readFileSync(new URL(name, OUT)));
    if (assetIdOf(bytes) !== asset.id) throw new Error(`${name} does not hold the bytes its id names`);
    return { id: asset.id, bytes };
  }
  throw new Error(`the fixture keeps no ${type} file`);
}
const picture = storedAsset('image/png');
const recording = storedAsset('audio/ogg');
const PNG = picture.id;
const OGG = recording.id;

/** The palette index the map tints a cell with, and a rule tints an area with. */
const TINT = 17;
/** The last rows and columns of a terrain are shallows, the rest heath. */
const SHALLOWS_CELLS = 2;
/** Shades the shading rule never gives, as it gives 0 or 4 to 255, so the exceptions differ from the
 *  rule whatever the content's ground. */
const UNCOMPUTED_SHADES = [2, 3];
/** A road node's roughness the rule never gives, as it gives 1 there, or 0 without a continent. */
const UNCOMPUTED_ROAD_ROUGHNESS = 15;
const WALL_LEVEL = 100;

/** A terrain document of `width` x `height` cells; with `everyLane` each lane and list holds values,
 *  otherwise only the ground and one object. */
function terrainOf(width: number, height: number, subMap: string | undefined, everyLane: boolean): string {
  const cells = width * height;
  const lattice = { width: width * HALF_CELLS_PER_CELL, height: height * HALF_CELLS_PER_CELL };
  const node = (hx: number, hy: number) => hy * lattice.width + hx;
  const cell = (x: number, y: number) => y * width + x;
  const cellLane = (value: (x: number, y: number) => number) =>
    encodeLane(Array.from({ length: cells }, (_, i) => value(i % width, Math.floor(i / width))));
  const shallows = (x: number, y: number) => x >= width - SHALLOWS_CELLS && y >= height - SHALLOWS_CELLS;
  const shore = { x: width - SHALLOWS_CELLS - 1, y: height - SHALLOWS_CELLS - 1 };
  const objects = everyLane
    ? [
        { at: node(2, 2), type: 0, level: 3 },
        { at: node(9, 2), type: 2, level: WALL_LEVEL, owner: 0 },
        { at: node(10, 2), type: 2, level: WALL_LEVEL, owner: 1 },
        { at: node(3, 6), type: 1, level: 1 },
      ]
    : [{ at: node(1, 1), type: 0, level: 2 }];
  const owned = objects.filter((object) => object.owner !== undefined);
  const roads = everyLane ? [node(4, 4), node(6, 4), node(5, 5)] : [];
  const roughRoad = node(6, 4);
  const empty = encodeIndexSet([]);
  const document = TerrainDocument.parse({
    header: header('terrain', subMap),
    width,
    height,
    materials: { names: ['heath', 'shallows'], cells: cellLane((x, y) => (shallows(x, y) ? 1 : 0)) },
    ground: {
      patterns: ['heath 01', 'heath 02', 'shallows 01'],
      a: cellLane((x, y) => (shallows(x, y) ? 2 : (x + y) % 2)),
      b: cellLane((x, y) => (shallows(x, y) ? 2 : 0)),
    },
    transitions: {
      records: everyLane ? ['heath shore 1', 'heath shore 2'] : ['heath shore 1'],
      a1: cellLane((x, y) => (x === shore.x && y > shore.y ? overlayValue(0, 1) : NO_OVERLAY)),
      b1: cellLane((x, y) => (y === shore.y && x > shore.x ? overlayValue(0, 3) : NO_OVERLAY)),
      a2: cellLane((x, y) => (everyLane && x === shore.x && y === shore.y ? overlayValue(1, 2) : NO_OVERLAY)),
      b2: cellLane(() => NO_OVERLAY),
    },
    elevation: cellLane((x, y) => (shallows(x, y) ? 0 : 8 + x * 3 + y * 2)),
    ...(everyLane ? { tints: cellLane((x, y) => (x === 1 && y === 1 ? TINT : 0)) } : {}),
    shade: everyLane
      ? { cells: encodeIndexSet([cell(2, 1), cell(3, 2)]), values: encodeLane(UNCOMPUTED_SHADES) }
      : { cells: empty, values: encodeLane([]) },
    roughness: everyLane
      ? { nodes: encodeIndexSet([roughRoad]), values: encodeLane([UNCOMPUTED_ROAD_ROUGHNESS]) }
      : { nodes: empty, values: encodeLane([]) },
    roads: { nodes: encodeIndexSet(roads) },
    objects: {
      types: everyLane ? ['birch', 'boulder', 'palisade'] : ['birch'],
      nodes: encodeIndexSet(objects.map((object) => object.at)),
      type: encodeLane(objects.map((object) => object.type)),
      level: encodeLane(objects.map((object) => object.level)),
      owners: {
        nodes: encodeIndexSet(owned.map((object) => object.at)),
        seats: encodeLane(owned.map((object) => object.owner ?? 0)),
      },
    },
    fish: everyLane
      ? [{ hx: lattice.width - SHALLOWS_CELLS, hy: lattice.height - SHALLOWS_CELLS, count: 12 }]
      : [],
    picks: { transitions: everyLane ? encodeIndexSet([cell(shore.x, shore.y)]) : empty },
  });
  return writeMapDocument(TerrainDocument, encodeTerrain(decodeTerrain(document)));
}

const timeGone = (seconds: number) => ({ op: 'TimeGone', seconds });
const mainScript = {
  header: header('script'),
  seats: [
    { seat: 3, type: 'none', tribe: 'fjordfolk', colour: 'grey' },
    { seat: 0, type: 'human', tribe: 'fjordfolk', colour: 'blue', name: 't10', shortName: 't11' },
    { seat: 1, type: 'computer', tribe: 'marshfolk', colour: 'red', neverDies: true },
    { seat: 2, type: 'computer', tribe: 'marshfolk', colour: 'green', hideInMenu: true },
  ],
  lobby: {
    offers: [
      { seat: 2, allowed: ['computer'] },
      { seat: 1, allowed: ['computer', 'human'] },
    ],
    hidden: [2],
    fixedColours: true,
    unparsed: [{ section: 'multiplayer', key: 'playeroption', values: ['17', '1', '0'] }],
  },
  goals: [
    {
      kind: 'goods',
      goods: [
        { good: 'timber', amount: 50 },
        { good: 'flint', amount: 20 },
      ],
    },
    { kind: 'inhabitants', count: 30, soldiers: true },
    { kind: 'wonByMission' },
    { kind: 'lostByMission' },
  ],
  relations: [
    { from: 1, to: 0, stance: 'enemy' },
    { from: 0, to: 1, stance: 'enemy' },
    { from: 1, to: 2, stance: 'friend' },
    { from: 2, to: 1, stance: 'friend' },
    { from: 0, to: 2, stance: 'neutral' },
  ],
  relationLocks: [
    { kind: 'noFirstSeenMessage', a: 0, b: 1 },
    { kind: 'notChangeable', a: 1, b: 2 },
    { kind: 'hide', a: 0, b: 2 },
    { kind: 'hideDetails', a: 0, b: 1 },
  ],
  places: [
    { id: 'p1', kind: 'point', hx: 4, hy: 4, label: 'Przystań' },
    { id: 'p2', kind: 'point', hx: 10, hy: 6 },
    { id: 'a1', kind: 'area', hx: 8, hy: 6, range: 4, label: 'Polana' },
    { id: 'a2', kind: 'area', hx: 12, hy: 8, range: 2 },
    { id: 'sq1', kind: 'square', hx: 6, hy: 6, half: 3, label: 'Śnieżyca' },
  ],
  groups: [
    {
      id: 'g1',
      kind: 'people',
      number: 200,
      label: 'Drwale',
      name: 't12',
      palettes: ['cloak_grey', 'cloak_red'],
    },
    {
      id: 'g2',
      kind: 'buildings',
      number: 31,
      label: 'Targ',
      trades: [{ give: 'timber', giveAmount: 2, take: 'flint', takeAmount: 1 }],
    },
    { id: 'g3', kind: 'vehicles', number: 40 },
    { id: 'g4', kind: 'animals', number: 32, label: 'Stado' },
  ],
  signals: [{ id: 'sg1', slot: 4, label: 'Róg' }],
  tributes: [
    { id: 'tr1', slot: 0, label: 'Danina' },
    { id: 'tr2', slot: 1 },
  ],
  units: [
    {
      id: 'u1',
      kind: 'building',
      hx: 4,
      hy: 4,
      seat: 0,
      house: 'Hall',
      level: 1,
      group: 'g2',
      stock: [
        { good: 'timber', count: 10 },
        { good: 'flint', count: 5 },
      ],
    },
    { id: 'u2', kind: 'building', hx: 12, hy: 4, seat: 'wild', house: 'Lodge', level: 0 },
    {
      id: 'u3',
      kind: 'person',
      hx: 5,
      hy: 6,
      seat: 0,
      tribe: 'fjordfolk',
      job: 'porter',
      group: 'g1',
      behaviour: 6,
      gathers: 'timber',
      attachedTo: ['u1'],
      crews: { vehicle: 'u6', inside: false },
      experience: [
        { track: 'hauling', amount: 5 },
        { track: 72, amount: 9 },
      ],
    },
    {
      id: 'u4',
      kind: 'person',
      hx: 6,
      hy: 6,
      seat: 0,
      tribe: 'fjordfolk',
      job: 'warden',
      equipment: { tool: 'axe', misc: ['mead', 'mead'] },
      hitpoints: 9999,
      scalePct: 150,
    },
    { id: 'u5', kind: 'person', hx: 12, hy: 8, seat: 1, tribe: 'marshfolk', job: 'porter' },
    {
      id: 'u6',
      kind: 'vehicle',
      hx: 5,
      hy: 5,
      seat: 0,
      tribe: 'fjordfolk',
      vehicle: 'barrow',
      group: 'g3',
      stock: [{ good: 'mead', count: 3 }],
    },
    { id: 'u7', kind: 'animal', hx: 2, hy: 9, seat: 'wild', species: 'elk', group: 'g4', behaviour: 1 },
    { id: 'u8', kind: 'animal', hx: 3, hy: 10, seat: 0, species: 'hare' },
    { id: 'u9', kind: 'signpost', hx: 7, hy: 3, seat: 0 },
    { id: 'u10', kind: 'person', hx: 6, hy: 7, seat: 'wild', tribe: 'fjordfolk', job: 'porter' },
  ],
  families: [
    { kind: 'marry', woman: 'u3', man: 'u4' },
    { kind: 'childOf', child: 'u10', woman: 'u3' },
  ],
  start: {
    papers: [
      { seat: 0, kind: 3, house: 'hall' },
      { seat: 0, kind: 1 },
    ],
    permissions: [
      { seat: 1, tribe: 'marshfolk', kind: 'job', name: 'warden', allowed: false },
      { seat: 0, tribe: 'fjordfolk', kind: 'house', name: 'keep', allowed: true },
      { seat: 0, tribe: 'fjordfolk', kind: 'good', name: 'axe', allowed: false },
    ],
    weather: [
      { weather: 'snow', min: { hx: 0, hy: 0 }, max: { hx: 7, hy: 5 }, density: 5000 },
      { weather: 'rain', min: { hx: 8, hy: 6 }, max: { hx: 15, hy: 11 }, density: 10000 },
    ],
  },
  folders: [
    {
      id: 'f1',
      rules: [
        {
          id: 'r0',
          label: 'Początek',
          active: true,
          visible: true,
          goalText: 't1',
          require: 'all',
          conditions: [
            timeGone(30),
            { op: 'DiplomacyState', player: 0, otherPlayer: 1, stance: 'enemy' },
            { op: 'BuildHumans', player: 0, job: 'porter', amount: 3, people: 'keep' },
            { op: 'FindPosByHumans', people: 'g1', area: 'a1' },
            { op: 'JobEnabled', player: 0, tribe: 'fjordfolk', job: 'warden' },
            { op: 'raw', tokens: ['NoSuchGoal', '1'] },
          ],
          actions: [
            {
              op: 'SetHuman',
              player: 0,
              tribe: 'fjordfolk',
              job: 'warden',
              point: 'p1',
              people: 'g1',
              behaviour: 6,
            },
            { op: 'SetHouse', player: 0, house: 'Hall', level: 0, built: true, point: 'p2', buildings: 'g2' },
            { op: 'SetLandscape', point: 'p2', landscape: 'birch', level: 1, force: false },
            {
              op: 'SetVehicle',
              player: 0,
              tribe: 'fjordfolk',
              vehicleType: 'barrow',
              point: 'p1',
              vehicles: 'g3',
              withCaptain: true,
            },
            { op: 'PlayCutscene', page: 'pg1', replay: false },
            { op: 'ExploreArea', player: 0, area: 'wholeMap' },
            { op: 'ExploreArea', player: 1, area: 'a2' },
            { op: 'SetExternalFlag', player: 0, signal: 'sg1', flag: true },
            { op: 'CreateTribute', tribute: 'tr1', player: 1, otherPlayer: 0, text: 't3' },
            { op: 'SetGuiMarker', marker: 2, point: 'p1' },
            { op: 'SetWeather', square: 'sq1', snow: true, density: 40 },
            { op: 'InfoClear', player: 'every', line: 1 },
            {
              op: 'InfoCountGoodsInArea',
              player: 'every',
              line: 2,
              text: 't4',
              good: 'timber',
              area: 'a1',
              second: 0,
            },
            { op: 'SetHouseBehaviourFlag', buildings: 'g2', bit: 3, flag: true },
            {
              op: 'SetAnimal',
              player: 'wild',
              tribe: 'elk',
              job: 'grown',
              point: 'p2',
              animals: 'g4',
              behaviour: 0,
            },
            { op: 'SetPlayerBehaviourFlag', player: 1, behaviour: 512, flag: true },
            { op: 'SetHumanName', people: 'g1', text: 't12' },
            { op: 'MoveUnitsInArea', player: 0, area: 'a1', destination: 'p2' },
            { op: 'ChangeMissionIdOfVehicles', vehicles: 'g3', toVehicles: 'untagged' },
            { op: 'SetVertexColor', area: 'a2', tint: TINT },
            { op: 'AllowMap', map: { campaign: 3, mission: 7 } },
            { op: 'StartSubMission', map: 's1' },
            { op: 'StartSubMission', map: { campaign: 0, mission: 52190 } },
            { op: 'ActivateMission', rule: 'r1' },
            { op: 'raw', tokens: ['SetLandspace', '4', '6', 'birch', '1'] },
          ],
        },
        {
          id: 'r1',
          active: false,
          visible: false,
          require: 'any',
          conditions: [
            { op: 'IsMissionDone', rule: 'r0' },
            { op: 'PayTribute', tribute: 'tr1' },
            { op: 'NumberOfAnimals', player: 'wild', tribe: 'elk', amount: 2 },
            { op: 'AnimalsDied', animals: 'g4' },
            { op: 'FindHumansByHumans', people: 'g1', otherPeople: 'untagged', range: 6 },
            { op: 'BuildVehicles', player: 0, vehicleType: 'barrow', amount: 1, vehicles: 'g3' },
          ],
          actions: [{ op: 'MissionFailed', player: 1 }],
        },
        {
          id: 'r2',
          label: 'Co minutę',
          active: true,
          visible: false,
          require: 'half',
          conditions: [
            { op: 'BuildHouses', player: 0, houseType: 'hall', amount: 2, buildings: 'untagged' },
            timeGone(60),
          ],
          actions: [{ op: 'InfoShowString', player: 0, line: 0, text: 't2' }],
          repeat: true,
        },
        {
          id: 'r3',
          active: true,
          visible: true,
          goalText: 't2',
          require: 'none',
          conditions: [timeGone(5)],
          actions: [{ op: 'MissionWon', player: 0 }],
          skip: true,
        },
        {
          id: 'r4',
          active: true,
          visible: false,
          require: 'all',
          conditions: [timeGone(2147483647)],
          actions: [],
          unparsed: [
            { key: 'description', values: ['-7'] },
            { key: 'successfullif', values: ['9'] },
            { key: 'sound', values: ['3'] },
          ],
        },
      ],
    },
    {
      id: 'f2',
      label: 'Koniec gry',
      rules: [
        {
          id: 'r5',
          label: 'Wygrana',
          active: true,
          visible: true,
          goalText: 't5',
          require: 'all',
          conditions: [{ op: 'CheckMission', rule: 'r2' }],
          actions: [{ op: 'MissionWon', player: 0 }],
        },
      ],
    },
  ],
  computer: [
    {
      seat: 2,
      allDisabled: true,
      computerDisabled: true,
      disabledModules: [],
      conditions: [],
      tasks: [],
      unparsed: [],
    },
    {
      seat: 1,
      allDisabled: false,
      computerDisabled: false,
      disabledModules: ['roadBuild', 'military'],
      unitLimit: 40,
      maxUnitLimit: 250,
      defaultPosition: 'a1',
      conditions: [
        { slot: 0, kind: 'true', label: 'Zawsze' },
        { slot: 1, kind: 'onTime', ticks: 1440 },
        { slot: 2, kind: 'onConditions', sticky: true, mode: 'either', slots: [0, 'always'] },
        { slot: 3, kind: 'onConditions', sticky: false, mode: 'not', slots: ['never'] },
        { slot: 4, kind: 'onExternal', raised: false },
        {
          slot: 5,
          kind: 'onConditionChangeDelayed',
          sticky: false,
          source: 1,
          onActivation: true,
          delayTicks: 120,
        },
        { slot: 6, kind: 'onDiplomacyChange', sticky: false, from: 0, to: 1, stance: 'enemy' },
        {
          slot: 7,
          kind: 'onCreatureInRange',
          sticky: true,
          area: 'a1',
          player: 'any',
          enemiesOnly: true,
          soldiersOnly: false,
        },
        {
          slot: 8,
          kind: 'onHouseInRange',
          sticky: false,
          area: 'a2',
          player: 0,
          enemiesOnly: true,
          houseType: 'any',
          finishedOnly: true,
        },
        { slot: 9, kind: 'onPlayerSeen', sticky: false, seer: 1, seen: 0 },
        { slot: 10, kind: 'onPlayerDead', player: 0 },
        { slot: 11, kind: 'onNumberOfSoldiers', sticky: false, count: 10, player: 'any' },
        { slot: 12, kind: 'onTimer', delayTicks: 0, activeTicks: 240, inactiveTicks: 480 },
        { slot: 13, kind: 'onConditions', sticky: false, mode: 'all', slots: [1, 6] },
        { slot: 14, kind: 'onConditions', sticky: true, mode: 'any', slots: [7, 8, 9] },
        { slot: 15, kind: 'onConditions', sticky: false, mode: 'never', slots: ['never'] },
      ],
      tasks: [
        { kind: 'defend', priority: 3, condition: 2, area: 'a1', min: 2, max: 8 },
        {
          kind: 'attack',
          priority: 5,
          condition: 14,
          area: 'a2',
          min: 2,
          max: 9,
          rally: 'p1',
          stance: 'defend',
        },
        {
          kind: 'createCreatures',
          priority: 1,
          condition: 'always',
          tribe: 'marshfolk',
          job: 'warden',
          point: 'p2',
          group: 'g1',
          count: 3,
          once: true,
        },
        { kind: 'changeDiplomacy', priority: 0, condition: 6, player: 0, stance: 'friend' },
        { kind: 'selfDestroyPlayer', condition: 10 },
      ],
      unparsed: [
        { key: 'AI_SetCondition_OnTime', values: ['1', '20', '2'] },
        { key: 'AI_MainTask_SelfDestroyPlayer', values: ['1', '20'], at: 1 },
      ],
    },
  ],
  modules: {
    siege: {
      stronghold: { seat: 1, building: 'keep', x: 12, y: 8, range: 3 },
      tribe: 'marshfolk',
      jobMix: [
        { job: 'warden', weight: 3 },
        { job: 'porter', weight: 1 },
      ],
      attacks: {
        launches: [
          { landMen: 4, ships: 1, atSeconds: 600, notice: { title: 't20', detail: 't21' } },
          { landMen: 6, ships: 0, atSeconds: 1200 },
        ],
        repeat: { everySeconds: 900, waves: [{ landMen: 5, ships: 1 }] },
        endDeadPct: 60,
        endAfterSeconds: 600,
        targets: [{ seat: 0, raider: 2, x: 4, y: 4, landings: [{ spawnX: 14, spawnY: 10, x: 12, y: 9 }] }],
        notice: { title: 't22' },
      },
      guard: {
        base: 10,
        perSeatStep: 2,
        stepSeconds: 300,
        perSeatMax: 20,
        refill: { everySeconds: 60, baseMen: 2, stepMen: 1, stepSeconds: 300, maxMen: 6 },
      },
      landings: { vehicle: 'skiff', menPerShip: 6, notice: { title: 't23' }, revealNodes: 4 },
      catapults: { respawnSeconds: 600 },
      builders: { count: 2 },
      porters: { count: 1, vehicle: 'barrow', x: 12, y: 7, radius: 4 },
      towerGarrison: { slots: [{ job: 'warden', count: 2 }] },
    },
    gearSchedule: {
      seats: [1, 2],
      steps: [
        {
          atSeconds: 300,
          notice: { title: 't24' },
          grants: [{ goods: ['axe'], chancePct: 50, extraChancePct: 10 }],
          weaponUpgrades: [{ from: 'axe', to: 'flint' }],
        },
      ],
    },
    heroes: {
      placed: [
        {
          seat: 0,
          job: 'warden',
          tribe: 'fjordfolk',
          x: 6,
          y: 4,
          hitpoints: 500,
          equipment: ['axe'],
          name: 't25',
          hero: true,
          scalePct: 120,
        },
      ],
    },
    deathDrops: { withheldSeats: [1] },
    demobilizedStart: {},
  },
  unparsed: [
    { section: 'playerdata', key: 'player', values: ['17', '2', '1', '3'] },
    { section: 'misc_startpositions', key: 'startposition', values: ['0', '4', '4'] },
    { section: 'misc_weather', key: 'setsnowrectangle', values: ['8', '0', '15', '5', '90000'], at: 1 },
    { section: 'aidata', key: 'AI_Disable', values: ['16'] },
  ],
};

const mainStrings = {
  header: header('strings'),
  texts: {
    t31: { pol: 'Na północnym brzegu zatoki czeka osada.', eng: 'A settlement waits on the north shore.' },
    t1: { pol: 'Zbuduj przystań.', eng: 'Build a harbour.' },
    t2: { pol: 'Trzymaj targ.' },
    t3: { pol: 'Danina dla wodza bagien.' },
    t4: { pol: 'Drewno: %d' },
    t5: { pol: 'Pokonaj ludzi bagien.' },
    t9: {},
    t10: { pol: 'Ludzie fiordu', eng: 'Fjord folk' },
    t11: { pol: 'Fiord' },
    t12: { pol: 'Brodacz' },
    t20: { pol: 'Nadciągają łodzie!' },
    t21: { pol: 'Wróg płynie od wschodu.' },
    t22: { pol: 'Atak!' },
    t23: { pol: 'Łodzie na horyzoncie.' },
    t24: { pol: 'Nowe topory.' },
    t25: { pol: 'Ingrid' },
    t30: { pol: 'Zatoka Szronu', eng: 'Frost Bay' },
    t32: { pol: 'Ingrid' },
    t33: { pol: 'Płyniemy o świcie.', eng: 'We sail at dawn.' },
    t34: { pol: 'by Autor' },
  },
};

const mainBriefing = {
  header: header('briefing'),
  pages: [
    {
      id: 'pg1',
      label: 'Powitanie',
      layout: [
        { kind: 'title', text: 't30' },
        { kind: 'picture', asset: PNG },
        { kind: 'body', text: 't31', align: 'justify', color: 'red' },
        { kind: 'speech', speaker: 't32', text: 't33' },
        { kind: 'signature', text: 't34' },
        { kind: 'voice', assets: { pol: OGG } },
        { kind: 'blank', lines: 2 },
      ],
    },
    {
      id: 'pg2',
      label: 'Dawna kronika',
      converted: {
        eng: [{ kind: 'text', style: 'title', text: 'Chronicle' }],
        pol: [
          { kind: 'text', style: 'title', text: 'Kronika', align: 'center', color: 'red' },
          { kind: 'blank', lines: 1 },
          { kind: 'picture', file: `${PNG}.png`, width: PICTURE_SIDE, height: PICTURE_SIDE },
          { kind: 'icons', icons: [[1, 2, 0, 0]], align: 'center' },
          { kind: 'callback', args: [2000, 1, 0] },
          { kind: 'text', style: 'body', text: 'Dawno temu\nza zatoką.' },
        ],
      },
      voices: { pol: { '1': OGG } },
    },
  ],
};

const meta = {
  header: { document: 'meta', format: MAP_FORMAT_VERSION, map: MAP },
  identity: {
    id: MAP,
    revision: 3,
    created: { release: '0.8.0', at: '2026-11-01T10:00:00Z' },
    saved: { release: '0.8.1', at: '2026-11-20T18:30:00Z' },
  },
  title: { eng: 'Frost Bay', pol: 'Zatoka Szronu' },
  description: { pol: 'Dwie osady nad zamarzającą zatoką.', eng: 'Two settlements by a freezing bay.' },
  author: { name: 'Ola' },
  language: 'pol',
  kind: 'skirmish',
  ending: { choice: 'timeLimit', folder: 'f2' },
  checkedAgainst: { pack: PACK },
  origin: { kind: 'editor', copyOf: SOURCE_MAP },
  listing: {
    types: ['userMultiplayer', 'userSinglePlayer'],
    multiplayerOnly: true,
    music: 5,
    mode: { of: MODE_OF, name: { pol: 'Szybka gra' }, detail: { pol: 'Krótsze czasy ataków.' } },
    roomDefaults: { oreYield: 3 },
  },
  picture: PNG,
  subMaps: [{ id: 's1', title: { pol: 'Jaskinia' }, description: { pol: 'Pod lodem.' }, music: 7 }],
  assets: [
    { id: PNG, type: 'image/png', bytes: picture.bytes.length, width: PICTURE_SIDE, height: PICTURE_SIDE },
    { id: OGG, type: 'audio/ogg', bytes: recording.bytes.length },
  ],
  intended: [{ check: 'rules.repeatWithoutPause', subject: '/r2' }],
};

const SUB = 's1';
const subScript = {
  header: header('script', SUB),
  seats: [{ seat: 0, type: 'human', tribe: 'fjordfolk', colour: 'blue' }],
  relations: [],
  relationLocks: [],
  places: [{ id: 'p1', kind: 'point', hx: 3, hy: 3 }],
  groups: [],
  signals: [],
  tributes: [],
  units: [{ id: 'u1', kind: 'person', hx: 2, hy: 2, seat: 0, tribe: 'fjordfolk', job: 'warden' }],
  families: [],
  start: { papers: [], permissions: [], weather: [] },
  folders: [
    {
      id: 'f1',
      rules: [
        {
          id: 'r0',
          active: true,
          visible: true,
          goalText: 't1',
          require: 'all',
          conditions: [{ op: 'FindPos', player: 0, point: 'p1' }],
          actions: [
            { op: 'PlayCutscene', page: 'pg1', replay: true },
            { op: 'MissionWon', player: 0 },
          ],
        },
      ],
    },
  ],
  computer: [],
  modules: {},
  unparsed: [],
};
const subStrings = {
  header: header('strings', SUB),
  texts: { t1: { pol: 'Wyjdź z jaskini.' }, t2: { pol: 'Jaskinia' } },
};
const subBriefing = {
  header: header('briefing', SUB),
  pages: [{ id: 'pg1', label: 'Jaskinia', layout: [{ kind: 'title', text: 't2', align: 'center' }] }],
};

for (const name of readdirSync(OUT)) {
  if (assetOfSuffix(name.slice(MAP.length)) === null) rmSync(new URL(name, OUT));
}
const write = (suffix: string, text: string) => writeFileSync(new URL(`${MAP}${suffix}`, OUT), text);
write(MAP_DOCUMENT_SUFFIXES.terrain, terrainOf(8, 6, undefined, true));
write(MAP_DOCUMENT_SUFFIXES.script, writeMapDocument(ScriptDocument, ScriptDocument.parse(mainScript)));
write(MAP_DOCUMENT_SUFFIXES.meta, writeMapDocument(MetaDocument, MetaDocument.parse(meta)));
write(MAP_DOCUMENT_SUFFIXES.strings, writeMapDocument(StringsDocument, StringsDocument.parse(mainStrings)));
write(
  MAP_DOCUMENT_SUFFIXES.briefing,
  writeMapDocument(BriefingDocument, BriefingDocument.parse(mainBriefing)),
);
write(subMapDocumentSuffix(SUB, 'terrain'), terrainOf(4, 4, SUB, false));
write(subMapDocumentSuffix(SUB, 'script'), writeMapDocument(ScriptDocument, ScriptDocument.parse(subScript)));
write(
  subMapDocumentSuffix(SUB, 'strings'),
  writeMapDocument(StringsDocument, StringsDocument.parse(subStrings)),
);
write(
  subMapDocumentSuffix(SUB, 'briefing'),
  writeMapDocument(BriefingDocument, BriefingDocument.parse(subBriefing)),
);
