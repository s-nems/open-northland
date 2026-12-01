import { EDITOR_FORMAT, type EditorDocument } from '../../../../editor/src/model/editor-document.js';
import { type CorpusMap, headerOf, storedAsset, TINT, terrainOf } from './corpus.js';

/**
 * Frost Bay: a small two-seat skirmish made in the editor, read as an author would write one: every
 * document, a sub-map, rules and computer seats of many kinds, a picture and a recording, and the
 * editor's document with a mark of every kind.
 */
const MAP = '3f6b2c1d-8e4a-4b7f-9c2d-5a1e7f3b9d40';
const SOURCE_MAP = '9a4e7c21-5b3f-4d8a-b6e2-0c7f1d9e3a58';
const MODE_OF = 'c27d5e90-1f4b-4a63-8d2e-7b9a0e6f4c15';
/** The revision of the map this one was copied from, when the copy was made. */
const SOURCE_REVISION = 2;
const PACK = '5e1d0c4b3a29f8e7d6c5b4a39281706f5e4d3c2b1a09f8e7d6c5b4a392817060';
/** The side of the map's picture, in px. */
const PICTURE_SIDE = 4;
const header = headerOf(MAP);
/** The map's sides, and its sub-map's, in cells. */
const SIDES = { width: 8, height: 6 } as const;
const SUB_SIDE = 4;
/** A terrain cell an intended mark names. */
const MARKED_CELL = 5;

const picture = storedAsset(MAP, '852289ab919cd6d4', 'image/png');
const recording = storedAsset(MAP, '9f6a6127fd36cf91', 'audio/ogg');
const PNG = picture.id;
const OGG = recording.id;

const timeGone = (seconds: number) => ({ kind: 'timePassed', seconds });
const mainScript = {
  header: header('script'),
  seats: [
    { seat: 3, control: 'none', tribe: 'fjordfolk', color: 'grey' },
    { seat: 0, control: 'human', tribe: 'fjordfolk', color: 'blue', name: 't10', shortName: 't11' },
    { seat: 1, control: 'computer', tribe: 'marshfolk', color: 'red', neverDies: true },
    { seat: 2, control: 'computer', tribe: 'marshfolk', color: 'green' },
  ],
  lobby: {
    offers: [
      { seat: 2, allowed: ['computer'] },
      { seat: 1, allowed: ['computer', 'human'] },
    ],
    hidden: [2],
    fixedColors: true,
  },
  victory: [
    {
      kind: 'goods',
      goods: [
        { good: 'timber', amount: 50 },
        { good: 'flint', amount: 20 },
      ],
    },
    { kind: 'inhabitants', count: 30, soldiers: true },
    { kind: 'inhabitants', count: 80 },
    { kind: 'wonByRule' },
    { kind: 'lostByRule' },
  ],
  relations: [
    { from: 1, to: 0, stance: 'enemy' },
    { from: 0, to: 1, stance: 'enemy' },
    { from: 1, to: 2, stance: 'friend' },
    { from: 2, to: 1, stance: 'friend' },
    { from: 0, to: 2, stance: 'neutral' },
  ],
  relationFlags: [
    { kind: 'firstMeetingSilent', a: 0, b: 1 },
    { kind: 'locked', a: 1, b: 2 },
    { kind: 'hidden', a: 0, b: 2 },
    { kind: 'detailsHidden', a: 0, b: 1 },
  ],
  places: [
    { id: 'p1', kind: 'point', hx: 4, hy: 4, label: 'Przystań' },
    { id: 'p2', kind: 'point', hx: 10, hy: 6 },
    { id: 'a1', kind: 'area', hx: 8, hy: 6, range: 4, label: 'Polana' },
    { id: 'a2', kind: 'area', hx: 12, hy: 8, range: 2 },
    { id: 'sq1', kind: 'square', hx: 6, hy: 6, range: 3, label: 'Śnieżyca' },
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
      trades: [{ give: { good: 'timber', amount: 2 }, take: { good: 'flint', amount: 1 } }],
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
      label: 'Dwór wodza',
      hx: 4,
      hy: 4,
      seat: 0,
      house: 'Hall',
      level: 1,
      group: 'g2',
      stock: [
        { good: 'timber', amount: 10 },
        { good: 'flint', amount: 5 },
      ],
      conditionPct: 40,
    },
    { id: 'u2', kind: 'building', hx: 12, hy: 4, seat: 1, house: 'Lodge', level: 0 },
    {
      id: 'u3',
      kind: 'person',
      hx: 5,
      hy: 6,
      seat: 0,
      tribe: 'fjordfolk',
      job: 'porter',
      group: 'g1',
      behavior: ['idle', 'passive', 'bit10'],
      gathers: 'timber',
      home: 'u2',
      work: 'u1',
      crews: { vehicle: 'u6', inside: true },
      experience: [
        { track: 'hauling', amount: 5 },
        { track: 'fight', amount: 9 },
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
      vehicleType: 'barrow',
      group: 'g3',
      stock: [{ good: 'mead', amount: 3 }],
    },
    {
      id: 'u7',
      kind: 'animal',
      hx: 2,
      hy: 9,
      seat: 'wild',
      species: 'elk',
      group: 'g4',
      behavior: ['fixedPlace'],
    },
    { id: 'u8', kind: 'animal', hx: 3, hy: 10, seat: 0, species: 'hare' },
    { id: 'u9', kind: 'signpost', hx: 7, hy: 3, seat: 0 },
    {
      id: 'u10',
      kind: 'person',
      hx: 6,
      hy: 7,
      seat: 0,
      tribe: 'fjordfolk',
      job: 'porter',
      crews: { vehicle: 'u6' },
    },
    { id: 'u11', kind: 'person', hx: 7, hy: 7, seat: 1, noPeople: true },
  ],
  families: [
    { kind: 'couple', woman: 'u3', man: 'u4' },
    { kind: 'child', child: 'u10', mother: 'u3' },
  ],
  start: {
    papers: [
      { seat: 0, kind: 'placeHouse', houseType: 'hall' },
      { seat: 0, kind: 'indulgence' },
      { seat: 1, kind: 'learnPermit', job: 'warden' },
      { seat: 1, kind: 'producePermit', good: 'axe' },
    ],
    bans: [
      { seat: 1, tribe: 'marshfolk', kind: 'job', job: 'warden' },
      { seat: 0, tribe: 'fjordfolk', kind: 'houseType', houseType: 'keep' },
      { seat: 0, tribe: 'fjordfolk', kind: 'good', good: 'axe' },
    ],
    weather: [
      { kind: 'snow', min: { hx: 0, hy: 0 }, max: { hx: 7, hy: 5 }, density: 5000 },
      { kind: 'rain', min: { hx: 8, hy: 6 }, max: { hx: 15, hy: 11 }, density: 10000 },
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
          objective: 't1',
          require: 'all',
          conditions: [
            timeGone(30),
            { kind: 'stanceIs', from: 0, to: 1, stance: 'enemy' },
            { kind: 'personCount', seat: 0, job: 'porter', count: 3, people: 'keep' },
            { kind: 'peopleInArea', people: 'g1', area: 'a1' },
            { kind: 'jobDiscovered', seat: 0, tribe: 'fjordfolk', job: 'warden' },
            { kind: 'seatAttacked', victim: 0, attacker: 1 },
            { kind: 'always' },
          ],
          actions: [
            {
              kind: 'spawnPerson',
              seat: 0,
              tribe: 'fjordfolk',
              job: 'warden',
              point: 'p1',
              people: 'g1',
              behavior: ['idle', 'passive'],
            },
            {
              kind: 'spawnBuilding',
              seat: 0,
              house: 'Hall',
              level: 0,
              built: true,
              point: 'p2',
              buildings: 'g2',
            },
            { kind: 'placeObject', point: 'p2', object: 'birch', size: 1, force: false },
            {
              kind: 'spawnVehicle',
              seat: 0,
              tribe: 'fjordfolk',
              vehicleType: 'barrow',
              point: 'p1',
              vehicles: 'g3',
              withCaptain: true,
            },
            { kind: 'showPage', page: 'pg1', current: false },
            { kind: 'revealArea', seat: 0, area: 'wholeMap' },
            { kind: 'revealArea', seat: 1, area: 'a2' },
            { kind: 'setSignal', seat: 0, signal: 'sg1', raised: true },
            { kind: 'openTribute', tribute: 'tr1', from: 1, to: 0, text: 't3' },
            { kind: 'setScreenMarker', marker: 2, point: 'p1' },
            { kind: 'setScreenMarker', marker: 3, point: 'clear' },
            { kind: 'setWeather', square: 'sq1', weather: 'snow', density: 4000 },
            { kind: 'clearInfoLine', seat: 'every', infoLine: 1 },
            {
              kind: 'showInfoGoodsAmountInArea',
              seat: 'every',
              infoLine: 2,
              text: 't4',
              good: 'timber',
              area: 'a1',
              secondNumber: 0,
            },
            { kind: 'setBuildingBehavior', buildings: 'g2', trait: 'indestructible', active: true },
            { kind: 'setBuildingBehavior', buildings: 'g2', trait: 'bit3', active: false },
            { kind: 'dropChest', point: 'p1', chestContents: ['goods', 'armor', 'bit20'] },
            {
              kind: 'spawnAnimal',
              seat: 'wild',
              species: 'elk',
              age: 'grown',
              point: 'p2',
              animals: 'g4',
              behavior: [],
            },
            { kind: 'setSeatPeopleBehavior', seat: 1, behavior: ['walksSlowly'], active: true },
            { kind: 'namePerson', people: 'g1', text: 't12' },
            { kind: 'teleportSeatFromArea', seat: 0, area: 'a1', destination: 'p2' },
            { kind: 'regroupVehicles', vehicles: 'g3', toVehicles: 'none' },
            {
              kind: 'transferAnimalsInArea',
              from: 'wild',
              species: 'elk',
              area: 'a1',
              limit: 'all',
              to: 0,
            },
            { kind: 'setGateOpen', seat: 0, point: 'p2', open: true },
            { kind: 'tintArea', area: 'a2', tint: TINT },
            { kind: 'unlockMap', map: { campaign: 3, mission: 7 } },
            { kind: 'travelToMap', map: 's1' },
            { kind: 'travelToMap', map: { campaign: 0, mission: 52190 } },
            { kind: 'switchOnRule', rule: 'r1' },
          ],
        },
        {
          id: 'r1',
          require: 'any',
          conditions: [
            { kind: 'ruleLastHeld', rule: 'r0' },
            { kind: 'tributePaid', tribute: 'tr1' },
            { kind: 'animalCount', seat: 'wild', species: 'elk', count: 2 },
            { kind: 'animalsGone', animals: 'g4' },
            { kind: 'peopleNearPeople', people: 'g1', otherPeople: 'untagged', range: 6 },
            { kind: 'vehicleCount', seat: 0, vehicleType: 'barrow', count: 1, vehicles: 'g3' },
          ],
          actions: [{ kind: 'loseMatch', seat: 1 }],
        },
        {
          id: 'r2',
          label: 'Co minutę',
          active: true,
          require: 'half',
          conditions: [
            { kind: 'buildingCount', seat: 0, houseType: 'hall', count: 2, buildings: 'none' },
            timeGone(60),
          ],
          actions: [{ kind: 'showInfoText', seat: 0, infoLine: 0, text: 't2' }],
          repeat: true,
        },
        {
          id: 'r3',
          active: true,
          visible: true,
          objective: 't2',
          require: 'none',
          conditions: [timeGone(5)],
          actions: [{ kind: 'winMatch', seat: 0 }],
          skip: true,
        },
        {
          id: 'r4',
          active: true,
          require: 'never',
          conditions: [{ kind: 'never' }],
          actions: [],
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
          objective: 't5',
          require: 'all',
          conditions: [{ kind: 'ruleHolds', rule: 'r2' }],
          actions: [{ kind: 'winMatch', seat: 0 }],
        },
      ],
    },
  ],
  computer: [
    { seat: 2, disabled: true, planOnly: true, conditions: [], tasks: [] },
    {
      seat: 1,
      switchedOff: ['roadBuild', 'military'],
      civilians: { target: 40, cap: 250 },
      idleArea: 'a1',
      conditions: [
        { slot: 0, kind: 'always', label: 'Zawsze' },
        { slot: 1, kind: 'timeSinceStart', seconds: 120 },
        { slot: 2, kind: 'combined', sticky: true, require: 'either', conditions: [0, 'always'] },
        { slot: 3, kind: 'combined', require: 'not', conditions: ['never'] },
        { kind: 'signalRaised', signal: 'sg1' },
        { slot: 5, kind: 'delayedChange', of: 1, delaySeconds: 10 },
        { slot: 6, kind: 'stanceIs', from: 0, to: 1, stance: 'enemy' },
        { slot: 7, kind: 'someoneInArea', sticky: true, area: 'a1', seat: 'any', enemiesOnly: true },
        {
          slot: 8,
          kind: 'buildingInArea',
          area: 'a2',
          seat: 0,
          enemiesOnly: true,
          houseType: 'any',
          finishedOnly: true,
        },
        { slot: 9, kind: 'seatMet', seer: 1, seen: 0 },
        { slot: 10, kind: 'seatDefeated', seat: 0 },
        { slot: 11, kind: 'soldierCount', seat: 'any', count: 10 },
        { slot: 12, kind: 'timerCycle', delaySeconds: 0, activeSeconds: 20, inactiveSeconds: 40 },
        { slot: 13, kind: 'combined', require: 'all', conditions: [1, 6] },
        { slot: 14, kind: 'combined', sticky: true, require: 'any', conditions: [7, 8, 9] },
        { slot: 15, kind: 'combined', require: 'never', conditions: ['never'] },
        { slot: 16, kind: 'delayedChange', sticky: true, of: 2, onDeactivation: true, delaySeconds: 5 },
        { slot: 17, kind: 'someoneInArea', area: 'a2', seat: 0, soldiersOnly: true },
      ],
      tasks: [
        {
          kind: 'defend',
          label: 'Straż polany',
          weight: 3,
          condition: 2,
          area: 'a1',
          soldiers: { min: 2, max: 8 },
        },
        {
          kind: 'attack',
          weight: 5,
          condition: 14,
          area: 'a2',
          soldiers: { min: 2 },
          rally: 'p1',
          orders: 'defend',
        },
        {
          kind: 'spawnPeople',
          weight: 1,
          condition: 'always',
          tribe: 'marshfolk',
          job: 'warden',
          point: 'p2',
          group: 'g1',
          count: 3,
          once: true,
        },
        {
          kind: 'spawnPeople',
          weight: 1,
          condition: 1,
          tribe: 'marshfolk',
          job: 'porter',
          point: 'p1',
          count: 1,
        },
        { kind: 'setStance', inactive: true, weight: 1, condition: 6, to: 0, stance: 'friend' },
        { kind: 'disband', condition: 10 },
      ],
    },
    {
      seat: 0,
      civilians: { cap: 120 },
      conditions: [{ kind: 'signalRaised', signal: 'sg1', raised: true }],
      tasks: [],
    },
  ],
  modules: {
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
    deathDrops: { withheldSeats: [1] },
  },
};

const mainTexts = {
  header: header('texts'),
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
    t24: { pol: 'Nowe topory.' },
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
        eng: [{ kind: 'paragraph', style: 'title', words: 'Chronicle' }, { kind: 'voice' }],
        pol: [
          { kind: 'paragraph', style: 'title', words: 'Kronika', align: 'center', color: 'red' },
          { kind: 'blank', lines: 1 },
          { kind: 'picture', asset: PNG },
          {
            kind: 'views',
            views: [
              { kind: 'node', hx: 2, hy: 0 },
              { kind: 'person', group: 'g1' },
              { kind: 'portrait', group: 'g1' },
              { kind: 'empty' },
            ],
            align: 'center',
          },
          { kind: 'voice', asset: OGG },
          { kind: 'lookAt', hx: 3, hy: 4 },
          { kind: 'lookAtGroup', group: 'g3' },
          { kind: 'paragraph', style: 'body', words: 'Dawno temu\nza zatoką.' },
        ],
      },
    },
  ],
};

const meta = {
  header: header('meta'),
  identity: {
    revision: 3,
    created: { release: '0.8.0', at: '2026-11-01T10:00:00Z' },
    saved: { release: '0.8.1', at: '2026-11-20T18:30:00Z' },
  },
  title: { eng: 'Frost Bay', pol: 'Zatoka Szronu' },
  description: { pol: 'Dwie osady nad zamarzającą zatoką.', eng: 'Two settlements by a freezing bay.' },
  author: { name: 'Ola' },
  language: 'pol',
  checkedAgainst: { pack: PACK },
  origin: { kind: 'editor', copyOf: { map: SOURCE_MAP, revision: SOURCE_REVISION } },
  listing: {
    types: ['userMultiplayer', 'userSinglePlayer'],
    multiplayerOnly: true,
    music: 5,
    mode: { of: MODE_OF, title: { pol: 'Szybka gra' }, description: { pol: 'Krótsze czasy ataków.' } },
    roomDefaults: { oreYield: 3 },
  },
  picture: PNG,
  subMaps: [{ id: 's1', title: { pol: 'Jaskinia' }, description: { pol: 'Pod lodem.' }, music: 7 }],
  assets: [
    { id: PNG, type: 'image/png', bytes: picture.bytes.length, width: PICTURE_SIDE, height: PICTURE_SIDE },
    { id: OGG, type: 'audio/ogg', bytes: recording.bytes.length },
  ],
};

const SUB = 's1' as const;
const subScript = {
  header: header('script', SUB),
  seats: [{ seat: 0, control: 'human', tribe: 'fjordfolk', color: 'blue' }],
  victory: [],
  relations: [],
  relationFlags: [],
  start: { papers: [], bans: [], weather: [] },
  places: [{ id: 'p1', kind: 'point', hx: 3, hy: 3 }],
  groups: [],
  signals: [],
  tributes: [],
  units: [{ id: 'u1', kind: 'person', hx: 2, hy: 2, seat: 0, tribe: 'fjordfolk', job: 'warden' }],
  families: [],
  folders: [
    {
      id: 'f1',
      rules: [
        {
          id: 'r0',
          active: true,
          visible: true,
          objective: 't1',
          require: 'all',
          conditions: [{ kind: 'pointRevealed', seat: 0, point: 'p1' }],
          actions: [
            { kind: 'showPage', page: 'pg1', current: true },
            { kind: 'winMatch', seat: 0 },
          ],
        },
      ],
    },
  ],
  computer: [],
  modules: {},
};
const subTexts = {
  header: header('texts', SUB),
  texts: { t1: { pol: 'Wyjdź z jaskini.' }, t2: { pol: 'Jaskinia' } },
};
const subBriefing = {
  header: header('briefing', SUB),
  pages: [{ id: 'pg1', label: 'Jaskinia', layout: [{ kind: 'title', text: 't2', align: 'center' }] }],
};

const editor: EditorDocument = {
  editorFormat: EDITOR_FORMAT,
  map: MAP,
  kind: 'skirmish',
  ending: { choice: 'goods', folder: 'f2' },
  intended: [
    { check: 'rules.noWayToWin', target: { kind: 'map' } },
    { check: 'players.computerWithoutUnit', target: { kind: 'seat', seat: 2 } },
    { check: 'objects.unitOffLand', target: { kind: 'cell', cell: MARKED_CELL } },
    { check: 'rules.unusedPlace', target: { kind: 'id', id: 'p2' } },
    { check: 'texts.unusedFile', target: { kind: 'asset', asset: PNG } },
    { check: 'rules.unusedPlace', subMap: SUB, target: { kind: 'id', id: 'p1' } },
  ],
};

export const FROST_BAY: CorpusMap = {
  id: MAP,
  meta,
  main: {
    terrain: terrainOf(header, SIDES.width, SIDES.height, undefined, { everyLane: true }),
    script: mainScript,
    texts: mainTexts,
    briefing: mainBriefing,
  },
  subMaps: new Map([
    [
      SUB,
      {
        terrain: terrainOf(header, SUB_SIDE, SUB_SIDE, SUB, { everyLane: false }),
        script: subScript,
        texts: subTexts,
        briefing: subBriefing,
      },
    ],
  ]),
  editor,
  assets: [picture, recording],
};
