import { type CorpusMap, headerOf, storedAsset, TINT_COLOUR, terrainOf } from './corpus.js';

/**
 * Frost Bay: a small two-seat skirmish made in the editor, read as an author would write one: every
 * document, a sub-map, rules and computer seats of many kinds, a picture, a recording and a silent
 * film.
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

const picture = storedAsset(MAP, '852289ab919cd6d4', 'image/png');
const recording = storedAsset(MAP, '9f6a6127fd36cf91', 'audio/ogg');
const film = storedAsset(MAP, '7e462c4c696c39db', 'video/webm');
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
      { seat: 1, allowed: ['computer', 'human'], noIdle: true },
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
      id: 'gp200',
      kind: 'people',
      label: 'Drwale',
      name: 't12',
      palettes: ['cloak_grey', 'cloak_red'],
    },
    {
      id: 'gb31',
      kind: 'buildings',
      label: 'Targ',
      trades: [{ give: { good: 'timber', amount: 2 }, take: { good: 'flint', amount: 1 } }],
    },
    { id: 'gv40', kind: 'vehicles' },
    { id: 'ga32', kind: 'animals', label: 'Stado' },
  ],
  signals: [{ id: 'sg4', label: 'Róg' }],
  tributes: [{ id: 'tr0', label: 'Danina' }, { id: 'tr1' }],
  counters: [
    {
      id: 'ct1',
      label: 'Próby',
      start: 2,
      option: {
        title: 't40',
        choices: [
          { value: 1, title: 't41' },
          { value: 2, title: 't42' },
        ],
      },
    },
  ],
  sharedCounters: [
    {
      id: 'sc1',
      label: 'Bonus',
      start: 0,
      values: [
        { value: 1, label: 'miecz' },
        { value: 2, label: 'tarcza' },
      ],
    },
    {
      id: 'sc2',
      start: -1,
      option: {
        title: 't40',
        choices: [
          { value: -1, title: 't41' },
          { value: 3, title: 't42' },
        ],
      },
    },
  ],
  units: [
    {
      id: 'u1',
      kind: 'building',
      label: 'Dwór wodza',
      hx: 4,
      hy: 4,
      seat: 0,
      houseType: 'hall',
      set: 'fjord',
      variant: 'longhouse',
      stage: 1,
      group: 'gb31',
      stock: [
        { good: 'timber', amount: 10 },
        { good: 'flint', amount: 5 },
      ],
      conditionPct: 40,
      hitpoints: 9000,
      noUpgrade: true,
      noStockLimit: true,
    },
    { id: 'u2', kind: 'building', hx: 12, hy: 4, seat: 1, houseType: 'lodge', set: 'fjord' },
    {
      id: 'u3',
      kind: 'person',
      hx: 5,
      hy: 6,
      seat: 0,
      profession: 'porter',
      group: 'gp200',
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
      profession: 'warden',
      equipment: { tool: 'axe', misc: ['mead', 'mead'] },
      hitpoints: 9999,
      scalePct: 150,
      frostBlows: true,
    },
    { id: 'u5', kind: 'person', hx: 12, hy: 8, seat: 1, profession: 'porter' },
    {
      id: 'u6',
      kind: 'vehicle',
      hx: 5,
      hy: 5,
      seat: 0,
      vehicleType: 'barrow',
      group: 'gv40',
      stock: [{ good: 'mead', amount: 3 }],
    },
    {
      id: 'u7',
      kind: 'animal',
      hx: 2,
      hy: 9,
      seat: 'wild',
      species: 'elk',
      group: 'ga32',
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
      profession: 'porter',
      crews: { vehicle: 'u6' },
    },
    { id: 'u11', kind: 'person', hx: 7, hy: 7, seat: 1, noPeople: true },
    {
      id: 'u12',
      kind: 'person',
      hx: 13,
      hy: 8,
      seat: 1,
      tribe: 'fjordfolk',
      profession: 'soldier',
      equipment: { weapon: 'pike', armor: 'mail' },
    },
    {
      id: 'u13',
      kind: 'person',
      hx: 8,
      hy: 7,
      seat: 0,
      tribe: 'fjordfolk',
      profession: 'hero',
      hero: 'unarmed',
    },
    {
      id: 'u14',
      kind: 'person',
      hx: 8,
      hy: 8,
      seat: 0,
      profession: 'civilian',
      stage: 'child',
      sex: 'female',
    },
    {
      id: 'u15',
      kind: 'monster',
      hx: 13,
      hy: 9,
      seat: 2,
      species: 'bogwight',
      group: 'gp200',
      behavior: ['passive'],
      hitpoints: 500,
      scalePct: 120,
      frostBlows: true,
    },
    { id: 'u16', kind: 'vehicle', hx: 12, hy: 9, seat: 1, tribe: 'fjordfolk', vehicleType: 'skiff' },
  ],
  families: [
    { kind: 'couple', woman: 'u3', man: 'u4' },
    { kind: 'child', child: 'u10', mother: 'u3' },
  ],
  start: {
    papers: [
      { seat: 0, kind: 'placeHouse', houseType: 'hall' },
      { seat: 0, kind: 'indulgence' },
      { seat: 1, kind: 'learnPermit', profession: 'warden' },
      { seat: 0, kind: 'learnPermit', profession: 'soldier' },
      { seat: 0, kind: 'learnPermit', profession: 'hero', hero: 'unarmed' },
      { seat: 0, kind: 'learnPermit', profession: 'civilian', stage: 'baby', sex: 'female' },
      { seat: 1, kind: 'producePermit', good: 'axe' },
    ],
    bans: [
      { seat: 1, kind: 'profession', profession: 'warden' },
      { seat: 1, kind: 'profession', profession: 'soldier' },
      { seat: 1, tribe: 'fjordfolk', kind: 'profession', profession: 'hero', hero: 'unarmed' },
      { seat: 1, kind: 'profession', profession: 'civilian', stage: 'child', sex: 'female' },
      { seat: 0, kind: 'houseType', houseType: 'keep' },
      { seat: 0, tribe: 'marshfolk', kind: 'houseType', houseType: 'lodge' },
      { seat: 0, tribe: 'marshfolk', kind: 'good', good: 'axe' },
      { seat: 1, kind: 'good', good: 'mead' },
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
            { kind: 'personCount', seat: 0, identity: { profession: 'porter' }, count: 3, into: 'keep' },
            { kind: 'groupInArea', group: 'gp200', area: 'a1' },
            {
              kind: 'professionDiscovered',
              seat: 0,
              figure: { profession: 'civilian', stage: 'child', sex: 'female' },
            },
            { kind: 'seatAttacked', victim: 0, attacker: 1 },
            { kind: 'always' },
          ],
          actions: [
            {
              kind: 'spawnPeople',
              seat: 0,
              figure: { profession: 'soldier', weapon: 'pike' },
              point: 'p1',
              into: 'gp200',
              behavior: ['idle', 'passive'],
              count: 1,
            },
            {
              kind: 'spawnBuilding',
              seat: 0,
              houseType: 'hall',
              set: 'fjord',
              variant: 'roundhouse',
              built: true,
              point: 'p2',
              into: 'gb31',
            },
            { kind: 'placeObject', point: 'p2', object: 'birch', size: 1, force: false },
            {
              kind: 'spawnVehicle',
              seat: 0,
              vehicleType: 'barrow',
              point: 'p1',
              into: 'gv40',
              withCaptain: true,
            },
            { kind: 'showPage', page: 'pg1', current: false },
            { kind: 'revealArea', seat: 0, area: 'wholeMap' },
            { kind: 'revealArea', seat: 1, area: 'a2' },
            { kind: 'setSignal', seat: 0, signal: 'sg4', raised: true },
            { kind: 'openTribute', tribute: 'tr0', from: 1, to: 0, text: 't3' },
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
            { kind: 'setBuildingBehavior', buildings: 'gb31', trait: 'indestructible', active: true },
            { kind: 'setBuildingBehavior', buildings: 'gb31', trait: 'bit3', active: false },
            { kind: 'dropChest', point: 'p1', chestContents: ['goods', 'armor', 'bit20'] },
            {
              kind: 'spawnAnimal',
              seat: 'wild',
              species: 'elk',
              age: 'adult',
              point: 'p2',
              into: 'ga32',
              behavior: [],
            },
            { kind: 'setSeatPeopleBehavior', seat: 1, behavior: ['walksSlowly'], active: true },
            { kind: 'namePerson', people: 'gp200', text: 't12' },
            { kind: 'teleportSeatFromArea', seat: 0, area: 'a1', destination: 'p2' },
            { kind: 'regroupVehicles', vehicles: 'gv40', into: 'none' },
            {
              kind: 'transferAnimalsInArea',
              from: 'wild',
              species: 'elk',
              area: 'a1',
              limit: 'all',
              to: 0,
            },
            { kind: 'setGateOpen', seat: 0, point: 'p2', open: true },
            { kind: 'tintArea', area: 'a2', tint: TINT_COLOUR, landOnly: false },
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
            { kind: 'tributePaid', tribute: 'tr0' },
            { kind: 'animalCount', seat: 'wild', species: 'elk', count: 2 },
            { kind: 'groupGone', group: 'ga32' },
            { kind: 'groupNear', group: 'gp200', otherGroup: 'gb31', range: 6 },
            { kind: 'vehicleCount', seat: 0, vehicleType: 'barrow', count: 1, into: 'gv40' },
          ],
          actions: [{ kind: 'loseMatch', seat: 1 }],
        },
        {
          id: 'r2',
          label: 'Co minutę',
          active: true,
          require: 'half',
          conditions: [
            { kind: 'buildingCount', seat: 0, houseType: 'hall', count: 2, into: 'none' },
            timeGone(60),
            { kind: 'counterIs', counter: 'sc1', comparison: 'equal', value: 2 },
            { kind: 'counterIs', counter: 'ct1', comparison: 'atMost', value: 2 },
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
          require: 'all',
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
        { id: 'c0', kind: 'always', label: 'Zawsze' },
        { id: 'c1', kind: 'timeSinceStart', seconds: 120 },
        { id: 'c2', kind: 'combined', sticky: true, require: 'either', conditions: ['c0', 'always'] },
        { id: 'c3', kind: 'combined', require: 'not', conditions: ['never'] },
        { kind: 'signalRaised', signal: 'sg4' },
        { id: 'c5', kind: 'delayedChange', of: 'c1', delaySeconds: 10 },
        { id: 'c6', kind: 'stanceIs', from: 0, to: 1, stance: 'enemy' },
        { id: 'c7', kind: 'someoneInArea', sticky: true, area: 'a1', seat: 'others', enemiesOnly: true },
        {
          id: 'c8',
          kind: 'buildingInArea',
          area: 'a2',
          seat: 0,
          enemiesOnly: true,
          finishedOnly: true,
        },
        { id: 'c9', kind: 'seatMet', seer: 1, seen: 0 },
        { id: 'c10', kind: 'seatDiedOut', seat: 0 },
        { id: 'c11', kind: 'soldierCount', seat: 0, count: 10 },
        { id: 'c12', kind: 'timerCycle', delaySeconds: 0, onSeconds: 20, offSeconds: 40 },
        { id: 'c13', kind: 'combined', require: 'all', conditions: ['c1', 'c6'] },
        { id: 'c14', kind: 'combined', sticky: true, require: 'any', conditions: ['c7', 'c8', 'c9'] },
        { id: 'c15', kind: 'combined', require: 'any', conditions: ['never'] },
        { id: 'c16', kind: 'delayedChange', sticky: true, of: 'c2', onDeactivation: true, delaySeconds: 5 },
        { id: 'c17', kind: 'someoneInArea', area: 'a2', seat: 0, soldiersOnly: true },
      ],
      tasks: [
        {
          kind: 'defend',
          label: 'Straż polany',
          weight: 3,
          condition: 'c2',
          area: 'a1',
          soldiers: { min: 2, max: 8 },
        },
        {
          kind: 'attack',
          weight: 5,
          condition: 'c14',
          area: 'a2',
          soldiers: { min: 2 },
          rally: 'p1',
          orders: 'defend',
        },
        {
          kind: 'spawnPeople',
          condition: 'always',
          figure: { profession: 'soldier', weapon: 'pike' },
          point: 'p2',
          into: 'gp200',
          count: 3,
          once: true,
        },
        {
          kind: 'spawnPeople',
          condition: 'c1',
          figure: { tribe: 'fjordfolk', profession: 'porter' },
          point: 'p1',
          into: 'none',
          count: 1,
        },
        { kind: 'setStance', inactive: true, condition: 'c6', to: 0, stance: 'friend' },
        { kind: 'disband', condition: 'c10' },
      ],
    },
    {
      seat: 0,
      civilians: { cap: 120 },
      conditions: [{ kind: 'signalRaised', signal: 'sg4', raisedAtStart: true }],
      tasks: [],
    },
  ],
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
    t30: { pol: 'Zatoka Szronu', eng: 'Frost Bay' },
    t32: { pol: 'Ingrid' },
    t40: { pol: 'Próby', eng: 'Attempts' },
    t41: { pol: 'Jedna', eng: 'One' },
    t42: { pol: 'Dwie', eng: 'Two' },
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
        { kind: 'voice', assets: { pol: OGG, fra: OGG } },
        { kind: 'film', asset: film.id },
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
              { kind: 'person', group: 'gp200' },
              { kind: 'portrait', group: 'gp200' },
              { kind: 'empty' },
            ],
            align: 'center',
          },
          { kind: 'voice', asset: OGG },
          { kind: 'lookAt', hx: 3, hy: 4 },
          { kind: 'lookAtGroup', group: 'gv40' },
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
    version: { label: '2.1', description: 'Nowa przystań.\nWięcej ryb w zatoce.', revision: 2 },
  },
  title: { eng: 'Frost Bay', pol: 'Zatoka Szronu' },
  description: { pol: 'Dwie osady nad zamarzającą zatoką.', eng: 'Two settlements by a freezing bay.' },
  author: { name: 'Ola' },
  language: 'pol',
  checkedAgainst: { pack: PACK },
  origin: { kind: 'editor', copyOf: { map: SOURCE_MAP, revision: SOURCE_REVISION } },
  listing: {
    types: ['userSinglePlayer', 'userMultiplayer'],
    multiplayerOnly: true,
    music: 'cultureArabs',
    mode: { of: MODE_OF, title: { pol: 'Szybka gra' }, description: { pol: 'Krótsze czasy ataków.' } },
    roomDefaults: { oreYield: 3 },
    traits: {
      style: 'military',
      nation: 'several',
      difficulty: 'hard',
      length: 'medium',
      resources: 'high',
      terrain: 'islands',
      year: 2026,
    },
  },
  picture: PNG,
  subMaps: [
    { id: 's1', title: { pol: 'Jaskinia' }, description: { pol: 'Pod lodem.' }, music: 'attackFranken' },
  ],
  assets: [
    {
      id: PNG,
      type: 'image/png',
      bytes: picture.bytes.length,
      width: PICTURE_SIDE,
      height: PICTURE_SIDE,
      label: 'Zatoka',
    },
    { id: OGG, type: 'audio/ogg', bytes: recording.bytes.length, label: 'Narracja' },
    { id: film.id, type: 'video/webm', bytes: film.bytes.length, poster: PNG },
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
  counters: [{ id: 'ct1', start: 9 }],
  units: [{ id: 'u1', kind: 'person', hx: 2, hy: 2, seat: 0, profession: 'warden' }],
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
          objectiveCounter: 'sc2',
          require: 'all',
          conditions: [
            { kind: 'pointRevealed', seat: 0, point: 'p1' },
            { kind: 'counterIs', counter: 'sc2', comparison: 'atLeast', value: -1 },
            { kind: 'counterIs', counter: 'ct1', comparison: 'equal', value: 9 },
          ],
          actions: [
            { kind: 'showPage', page: 'pg1', current: true },
            { kind: 'winMatch', seat: 0 },
          ],
        },
      ],
    },
  ],
  computer: [],
};
const subTexts = {
  header: header('texts', SUB),
  texts: { t1: { pol: 'Wyjdź z jaskini.' }, t2: { pol: 'Jaskinia' } },
};
const subBriefing = {
  header: header('briefing', SUB),
  pages: [{ id: 'pg1', label: 'Jaskinia', layout: [{ kind: 'title', text: 't2', align: 'center' }] }],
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
  assets: [picture, recording, film],
};
