import {
  BUTTON_ICONS,
  CHEST_TYPE_NAMES,
  LOGIC_SOUND_NAMES,
  MAP_MUSIC_NAMES,
  PLAYER_COLOR_NAMES,
} from '@open-northland/data';
import { WEATHER_DENSITY_STEP } from '../../src/script/lines.js';
import { type CorpusMap, corpusLines, headerOf, storedAsset, terrainOf } from './corpus.js';

/** The id number of the first of the buttons that carry one picture each. */
const FIRST_ICON_BUTTON = 10;
const FIRST_ICON_QUESTION = 10;
const ICONS_PER_QUESTION = 4;

/**
 * Every Kind: a map made by a generator that holds every kind of rule line, each field filled, every
 * named form a field takes used at least once, the first sixteen seat colours, a WebP picture and a
 * film with its poster and subtitles. Its rules, one kind to a rule named after it, are written by
 * hand in the corpus's `corpus-lines.json`.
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
/** Weather a line lets fall at four tenths of full. */
const DENSITY = 40 * WEATHER_DENSITY_STEP;
const SAMPLE_SECONDS = 30;
const SAMPLE_RANGE = 3;

const picture = storedAsset(MAP, 'fc25a5eaae747296', 'image/webp');
/** The recording the map's music and its sound and music lines play. */
const recording = storedAsset(MAP, '9f6a6127fd36cf91', 'audio/ogg');
/** The film a page and a line play, two seconds of a 64 x 36 picture with sound, whose poster is the
 *  map's picture; and its English subtitles and French ones, a language a later release may add. */
const film = storedAsset(MAP, '314275f776cfa845', 'video/webm');
const subtitles = storedAsset(MAP, 'e89aaa75b00cc9d2', 'text/vtt');
const frenchSubtitles = storedAsset(MAP, '8015bf18f8c0b046', 'text/vtt');
/** A minimal BMD with one empty frame, which custom settler and building graphics name. */
const graphic = storedAsset(MAP, '42a1e3a0534c0883', 'application/x-bmd');
/** The same one-frame BMD with another version word, listed without a label. */
const plainGraphic = storedAsset(MAP, '6c4f7d50d9dfd0d8', 'application/x-bmd');

const { everyKind } = corpusLines();
/** A rule that plays every sound a line can name, so each name stands in the corpus. */
const everySound = {
  id: 'r166',
  label: 'playSound every sound',
  require: 'all',
  conditions: [{ kind: 'always' }],
  actions: LOGIC_SOUND_NAMES.map((sound) => ({ kind: 'playSound', sound, point: 'p1' })),
};
/** A rule that plays every piece of music a line can name, so each name stands in the corpus. */
const everyMusic = {
  id: 'r196',
  label: 'playMusic every piece',
  require: 'all',
  conditions: [{ kind: 'always' }],
  // The first piece plays once, so both ways a music line plays are written.
  actions: MAP_MUSIC_NAMES.map((music, at) => ({
    kind: 'playMusic',
    seat: 'every',
    music,
    ...(at === 0 ? { play: 'once' } : {}),
  })),
};
/** A rule that lays a chest of every contents type, every other one by force. */
const everyChest = {
  id: 'r167',
  label: 'placeChest every contents type',
  require: 'all',
  conditions: [{ kind: 'always' }],
  actions: CHEST_TYPE_NAMES.map((contents, at) => ({
    kind: 'placeChest',
    point: 'p1',
    object: 'chest wooden',
    contents,
    force: at % 2 === 0,
  })),
};
/** A rule whose conditions are the conditions of every other rule, each turned round. */
const everyNegated = {
  id: 'r178',
  label: 'every condition negated',
  require: 'none',
  conditions: everyKind.flatMap((rule) =>
    (rule as { readonly conditions: readonly object[] }).conditions.map((line) => ({ ...line, not: true })),
  ),
  actions: [],
};
/** A rule for each of three seats, which reads and writes what each seat has one of. */
const forEachSeat = {
  id: 'r213',
  label: 'for each seat',
  seats: [0, 1, 2],
  active: true,
  objective: 't1',
  objectiveSeat: 'thisSeat',
  require: 'all',
  conditions: [
    { kind: 'animalCount', seat: 'thisSeat', species: 'elk', count: 2 },
    { kind: 'casualtyCount', seat: 'thisSeat', count: 3, tally: 'peopleKilled', since: 'activation' },
    {
      kind: 'counterIs',
      counter: 'ct3',
      comparison: 'atLeast',
      value: { kind: 'animals', seat: 'thisSeat', area: 'a4', species: 'elk' },
    },
    { kind: 'groupInArea', group: 'gp5', area: 'a4' },
    { kind: 'tributePaid', tribute: 'tr1' },
    { kind: 'ruleActive', rule: 'r213' },
  ],
  actions: [
    { kind: 'showPage', page: 'pg1', current: false, seat: 'thisSeat' },
    {
      kind: 'showInfoSoldierCountInArea',
      seat: 0,
      infoLine: 1,
      text: 't1',
      area: 'a4',
      secondNumber: 0,
      countedSeat: 'thisSeat',
    },
    { kind: 'addGoodsToGroup', group: 'gb7', good: 'axe', amount: 1 },
    { kind: 'addToCounter', counter: 'ct3', amount: 1 },
    { kind: 'openTribute', tribute: 'tr1', from: 'thisSeat', to: 0, text: 't1' },
    { kind: 'sendGroup', group: 'gp5', destination: 'p4' },
    { kind: 'movePlace', place: 'p4', group: 'gp5' },
    { kind: 'switchOnRule', rule: 'r213' },
  ],
  repeat: true,
};
/** A rule that runs once and switches the rule for each seat on for every seat. */
const everySeatOn = {
  id: 'r214',
  label: 'switches a rule on for every seat',
  require: 'all',
  conditions: [{ kind: 'always' }],
  actions: [
    { kind: 'switchOnRule', rule: 'r213' },
    { kind: 'switchOnRandomRules', rules: ['r1', 'r213'], count: 1 },
  ],
};
const rules = [...everyKind, everySound, everyMusic, everyChest, everyNegated, forEachSeat, everySeatOn];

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
    {
      id: 'rt1',
      kind: 'route',
      nodes: [
        { hx: 4, hy: 4 },
        { hx: 8, hy: 8 },
        { hx: 6, hy: 6 },
      ],
      label: 'Obchód',
    },
    {
      id: 'rt2',
      kind: 'route',
      nodes: [
        { hx: 2, hy: 2 },
        { hx: 3, hy: 3 },
      ],
    },
    { id: 'p2', kind: 'point', hx: 2, hy: 2, follows: 'gp1' },
    { id: 'a2', kind: 'area', hx: 2, hy: 2, range: SAMPLE_RANGE, follows: 'gv3', label: 'Wokół wozu' },
    { id: 'p3', kind: 'point', hx: 3, hy: 3 },
    { id: 'a3', kind: 'area', hx: 3, hy: 3, range: SAMPLE_RANGE },
    { id: 'p4', kind: 'point', hx: 5, hy: 5, perSeat: true, seatNodes: [{ seat: 1, hx: 6, hy: 5 }] },
    {
      id: 'a4',
      kind: 'area',
      hx: 5,
      hy: 5,
      range: SAMPLE_RANGE,
      perSeat: true,
      seatNodes: [
        { seat: 0, hx: 4, hy: 6 },
        { seat: 2, hx: 7, hy: 6 },
      ],
    },
  ],
  groups: [
    { id: 'gp1', kind: 'people' },
    { id: 'gb2', kind: 'buildings' },
    { id: 'gv3', kind: 'vehicles', label: 'Wozy' },
    { id: 'ga4', kind: 'animals' },
    { id: 'gp5', kind: 'people', label: 'Drużyna gracza', perSeat: true },
    { id: 'gv6', kind: 'vehicles', perSeat: true },
    { id: 'gb7', kind: 'buildings', perSeat: true },
    { id: 'ga8', kind: 'animals', perSeat: true },
  ],
  signals: [{ id: 'sg1' }],
  tributes: [{ id: 'tr0' }, { id: 'tr1', perSeat: true }],
  counters: [
    { id: 'ct1', label: 'Pokonane fale', start: 0 },
    { id: 'ct2', start: -4, values: [{ value: -4, label: 'Przed bitwą' }] },
    { id: 'ct3', label: 'Zabici przez gracza', start: 0, perSeat: true },
  ],
  buttons: [
    ...BUTTON_ICONS.map((icon, index) => ({ id: `bt${FIRST_ICON_BUTTON + index}`, text: 't1', icon })),
    { id: 'bt1', text: 't1', icon: 'sword' },
    {
      id: 'bt2',
      label: 'Posiłki',
      text: 't1',
      hint: 't1',
      icon: 'horn',
      pinned: true,
      once: true,
      shownAtStart: true,
      cooldownSeconds: 30,
      cost: [{ good: 'timber', amount: 5 }],
    },
  ],
  questions: [
    // Every picture an answer may carry, four answers to a question.
    ...Array.from({ length: Math.ceil(BUTTON_ICONS.length / ICONS_PER_QUESTION) }, (_, index) => ({
      id: `q${FIRST_ICON_QUESTION + index}`,
      title: 't1',
      answers: BUTTON_ICONS.slice(index * ICONS_PER_QUESTION, (index + 1) * ICONS_PER_QUESTION).map(
        (icon) => ({
          text: 't1',
          icon,
        }),
      ),
    })),
    { id: 'q1', title: 't1', answers: [{ text: 't1' }, { text: 't1' }] },
    {
      id: 'q2',
      label: 'Druid',
      title: 't1',
      text: 't1',
      picture: picture.id,
      answers: [{ text: 't1', icon: 'sword' }, { text: 't1', icon: 'bow' }, { text: 't1' }, { text: 't1' }],
      computerAnswer: 2,
    },
  ],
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
          condition: 'never',
          figure: { profession: 'porter' },
          point: 'p1',
          into: 'none',
          count: 2,
        },
        { kind: 'setStance', label: 'Pokój', condition: 'never', to: 0, stance: 'neutral' },
        { kind: 'disband', label: 'Rozejście', condition: 'never' },
        { kind: 'setParts', inactive: true, condition: 'never', parts: ['roadBuild'], on: false },
        ...['none', 'defend', 'ignore', 'flee'].map((orders) => ({
          kind: 'landing',
          inactive: true,
          weight: 1,
          condition: 'always',
          area: 'a1',
          soldiers: { min: 1 },
          rally: 'p1',
          landAt: 'p1',
          orders,
        })),
        ...['none', 'defend', 'ignore', 'flee'].map((orders) => ({
          kind: 'patrol',
          inactive: true,
          weight: 1,
          condition: 'always',
          soldiers: { min: 1 },
          route: 'rt2',
          orders,
        })),
        ...['none', 'defend', 'ignore', 'flee'].map((orders) => ({
          kind: 'attackSeat',
          inactive: true,
          weight: 1,
          condition: 'always',
          soldiers: { min: 1 },
          rally: 'p1',
          target: 2,
          orders,
        })),
      ],
    },
    {
      seat: 2,
      conditions: [
        { id: 'c2', kind: 'always' },
        { id: 'c3', label: 'Po minucie', kind: 'timeSinceStart', seconds: SAMPLE_SECONDS },
        { id: 'c4', label: 'Oba', kind: 'combined', require: 'all', conditions: ['c2', 'c3'] },
        { id: 'c5', label: 'Zwłoka', kind: 'delayedChange', of: 'c3', delaySeconds: SAMPLE_SECONDS },
        { id: 'c6', label: 'Wojna', kind: 'stanceIs', sticky: true, from: 2, to: 0, stance: 'enemy' },
        { id: 'c7', label: 'Obcy', kind: 'someoneInArea', area: 'a1', seat: 0 },
        {
          id: 'c8',
          label: 'Dom',
          kind: 'buildingInArea',
          sticky: true,
          area: 'a1',
          seat: 0,
          houseType: 'hall',
        },
        { id: 'c9', label: 'Spotkanie', kind: 'seatMet', sticky: true, seer: 2, seen: 0 },
        { id: 'c10', label: 'Upadek', kind: 'seatDiedOut', seat: 0 },
        { id: 'c11', label: 'Armia', kind: 'soldierCount', sticky: true, seat: 0, count: 5 },
        { label: 'Róg', kind: 'signalRaised', signal: 'sg1' },
        {
          id: 'c12',
          label: 'Rytm',
          kind: 'timerCycle',
          delaySeconds: 0,
          onSeconds: SAMPLE_SECONDS,
          offSeconds: SAMPLE_SECONDS,
        },
        { id: 'c13', label: 'Napad', kind: 'seatAttacked', victim: 2, attacker: 0 },
        { id: 'c14', label: 'Zapas', kind: 'goodsAmount', sticky: true, seat: 2, good: 'timber', amount: 20 },
        { id: 'c15', kind: 'inhabitantCount', seat: 2, count: 30 },
        { id: 'c16', kind: 'casualtyCount', sticky: true, seat: 2, tally: 'soldiersLost', count: 5 },
        { id: 'c17', kind: 'counterIs', counter: 'ct1', comparison: 'atLeast', value: -3 },
        { id: 'c18', label: 'Przewaga', kind: 'forceInArea', area: 'a1', atLeastPct: 150 },
        { id: 'c19', kind: 'seatAttacked', victim: 0, attacker: 2 },
        { id: 'c20', kind: 'goodsAmount', seat: 0, good: 'mead', amount: 0 },
        { id: 'c21', label: 'Ludność', kind: 'inhabitantCount', sticky: true, seat: 0, count: 1 },
        { id: 'c22', label: 'Straty', kind: 'casualtyCount', seat: 0, tally: 'peopleLost', count: 0 },
        { id: 'c23', kind: 'casualtyCount', seat: 0, tally: 'peopleKilled', count: 12 },
        {
          id: 'c24',
          label: 'Fale',
          kind: 'counterIs',
          sticky: true,
          counter: 'ct2',
          comparison: 'atMost',
          value: 9,
        },
        { id: 'c25', kind: 'counterIs', counter: 'ct1', comparison: 'equal', value: 0 },
        { id: 'c26', kind: 'forceInArea', sticky: true, area: 'a1', atLeastPct: 1 },
        {
          id: 'c27',
          label: 'Losowo',
          kind: 'randomTimeSinceStart',
          minSeconds: SAMPLE_SECONDS,
          maxSeconds: 2 * SAMPLE_SECONDS,
        },
        { id: 'c28', kind: 'randomTimeSinceStart', minSeconds: SAMPLE_SECONDS, maxSeconds: SAMPLE_SECONDS },
        { id: 'c29', label: 'Bez obrony', kind: 'seatDefenceless', sticky: true, seat: 0 },
        { id: 'c30', kind: 'seatDefenceless', seat: 2 },
        { id: 'c31', label: 'Najazd', kind: 'enemyNearBuildings', sticky: true, seat: 2, range: 12 },
        { id: 'c32', kind: 'enemyNearBuildings', seat: 0, range: 0, soldiersOnly: true },
      ],
      tasks: [
        { kind: 'setParts', label: 'Pobudka', condition: 'c13', parts: ['military', 'houseBuild'], on: true },
        { kind: 'switchOnRule', label: 'Odwet', condition: 'c16', rule: 'r1' },
        { kind: 'switchOnRule', inactive: true, condition: 'c26', rule: 'r2' },
        {
          kind: 'landing',
          label: 'Desant',
          weight: 4,
          condition: 'c6',
          area: 'a1',
          soldiers: { min: 2, max: 12 },
          rally: 'p1',
          vehicleType: 'skiff',
          landAt: 'p1',
          orders: 'attack',
        },
        { kind: 'build', label: 'Twierdza', condition: 'c6', houseType: 'keep', area: 'a1', count: 2 },
        { kind: 'build', inactive: true, condition: 'never', houseType: 'lodge', area: 'a1' },
        { kind: 'manTowers', label: 'Załoga', condition: 'c6', archers: 5 },
        { kind: 'manTowers', inactive: true, condition: 'never' },
        {
          kind: 'patrol',
          label: 'Obchód',
          weight: 2,
          condition: 'c6',
          soldiers: { min: 3, max: 6 },
          route: 'rt1',
          orders: 'attack',
          pauseSeconds: SAMPLE_SECONDS,
        },
        {
          kind: 'attackSeat',
          label: 'Najazd',
          weight: 3,
          condition: 'c6',
          soldiers: { min: 2, max: 8 },
          rally: 'p1',
          target: 0,
          orders: 'attack',
        },
      ],
    },
  ],
  units: [
    {
      id: 'u1',
      kind: 'person',
      label: 'Zwiadowca',
      hx: 2,
      hy: 2,
      seat: 0,
      profession: 'warden',
      behavior: [
        ...['needsFrozen', 'idle', 'passive', 'invulnerable', 'noMessages', 'uncontrollable', 'jobLocked'],
        ...['imported', 'walksAnywhere', 'walksSlowly', 'noJobExperience', 'shoesLast', 'hiddenFromAnimals'],
        ...['ghost', 'quietBlow', 'spawnsDefending', 'walksFast', 'ageless', 'glows', 'bit10'],
      ],
      equipment: { armor: 'mail', boots: 'shoes' },
    },
    {
      id: 'u2',
      kind: 'building',
      hx: 6,
      hy: 2,
      seat: 0,
      houseType: 'hall',
      set: 'fjord',
      variant: 'longhouse',
    },
    {
      id: 'u3',
      kind: 'animal',
      label: 'Łoś',
      hx: 2,
      hy: 8,
      seat: 'wild',
      species: 'elk',
      behavior: ['fixedPlace', 'neverBreeds', 'staysClose', 'takesNoDamage', 'bit4'],
      holdsPlace: true,
    },
    {
      id: 'u4',
      kind: 'vehicle',
      label: 'Taczka',
      hx: 4,
      hy: 8,
      seat: 0,
      vehicleType: 'barrow',
    },
    { id: 'u5', kind: 'signpost', label: 'Drogowskaz', hx: 8, hy: 2, seat: 0 },
    { id: 'u6', kind: 'monster', label: 'Topielec', hx: 10, hy: 8, seat: 1, species: 'bogwight' },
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
  title: { eng: 'Every Kind', fra: 'Chaque sorte' },
  description: { eng: 'One rule for each kind of line.', fra: 'Une règle par sorte de ligne.' },
  language: 'eng',
  checkedAgainst: { pack: PACK },
  origin: { kind: 'generator' },
  listing: {
    types: ['singlePlayer'],
    music: { recording: recording.id },
    mode: { title: { eng: 'Every line' } },
  },
  picture: picture.id,
  subMaps: [],
  balance: {
    personHitpoints: 6000,
    weapons: [
      {
        tribe: 'fjordfolk',
        weapon: 'wooden_spear',
        damage: [
          { armor: 0, value: 1200 },
          { armor: 1, value: 800 },
        ],
      },
      { tribe: 'fjordfolk', weapon: 'fist' },
    ],
    buildings: [
      {
        house: 'home_level_00',
        hitpoints: 35000,
        construction: [{ good: 'timber', amount: 2 }],
      },
      { house: 'headquarters' },
    ],
  },
  items: [
    {
      id: 'custom-shoes',
      typeId: 9101,
      name: 'Swift Shoes',
      base: 'shoes',
      slot: 'boots',
      icon: { kind: 'good', good: 'tool_iron' },
      ground: { kind: 'good', good: 'wood' },
    },
    {
      id: 'custom-sword',
      typeId: 9102,
      name: 'Bright Blade',
      base: 'sword_short',
      slot: 'weapon',
      icon: { kind: 'picture', asset: picture.id },
      ground: { kind: 'picture', asset: picture.id },
      values: {
        weaponDamage: [
          { armor: 1, value: 100 },
          { armor: 2, value: 60 },
        ],
        weaponWeight: 120,
      },
    },
    {
      id: 'custom-tool',
      typeId: 9103,
      name: 'Fine Tool',
      base: 'tool_wooden',
      slot: 'tool',
      icon: { kind: 'good', good: 'tool_wooden' },
      values: {
        workFactorPct: 150,
        uses: 80,
      },
    },
    {
      id: 'custom-armor',
      typeId: 9104,
      name: 'Hard Armor',
      base: 'armor_chain',
      slot: 'armor',
      icon: { kind: 'good', good: 'armor_wool' },
      values: {
        armorBlockingValue: 70,
        armorWeight: 150,
      },
    },
    {
      id: 'custom-brew',
      typeId: 9105,
      name: 'Honey Brew',
      base: 'mead',
      slot: 'misc',
      icon: { kind: 'good', good: 'mead' },
      values: {
        uses: 4,
        restorePct: { hunger: 40, fatigue: 30 },
        stopsToDrink: true,
        damageDealtPct: 120,
        criticalHit: { chancePct: 15, damagePct: 200 },
        damageTakenPct: 60,
        walkStepTicksSaved: 2,
        frostOnHitPct: 10,
      },
    },
    {
      id: 'custom-heal',
      typeId: 9106,
      name: 'Healing Draught',
      base: 'potion_heal_small',
      slot: 'misc',
      icon: { kind: 'good', good: 'potion_heal_big' },
      values: {
        restorePct: { healthMax: 25 },
      },
    },
    {
      id: 'custom-mead',
      typeId: 9107,
      name: 'Calm Mead',
      base: 'mead',
      slot: 'misc',
      icon: { kind: 'good', good: 'mead' },
      values: {
        restorePct: { hunger: 10 },
        stopsToDrink: false,
      },
    },
  ],
  peoples: [
    {
      id: 'custom-source',
      typeId: 9001,
      name: 'Custom Source',
      base: 'fjordfolk',
      icon: { kind: 'people', tribe: 'marshfolk' },
      names: { kind: 'source', tribe: 'marshfolk' },
      settlerArt: { tribe: 'marshfolk' },
      buildings: {
        allowed: [1],
        looks: [
          { typeId: 1, tribe: 'marshfolk' },
          { typeId: 2 },
          {
            typeId: 3,
            custom: {
              asset: graphic.id,
              source: 'hut.bmd',
              palettes: [{ name: 'team', palette: 'AA==' }],
              shadow: true,
            },
          },
        ],
      },
    },
    {
      id: 'custom-own',
      typeId: 9002,
      name: 'Custom Own',
      base: 'marshfolk',
      names: { kind: 'own', male: ['Aron'], female: ['Bera'] },
      settlerArt: {
        graphics: [
          {
            asset: graphic.id,
            source: 'cr_hum_body_00.bmd',
            palettes: [{ name: 'team', palette: 'AA==' }],
            shadow: false,
          },
          { asset: plainGraphic.id, source: 'shadow.bmd', palettes: [], shadow: true },
        ],
        slots: [
          { job: 6, part: 'body', tribe: 'marshfolk' },
          {
            job: 6,
            part: 'head',
            graphics: [
              {
                asset: graphic.id,
                source: 'cr_hum_head_00.bmd',
                palettes: [{ name: 'team', palette: 'AA==' }],
                shadow: false,
              },
            ],
          },
        ],
      },
      buildings: { allowed: [], looks: [] },
    },
    {
      id: 'custom-picture',
      typeId: 9003,
      name: 'Custom Picture',
      base: 'marshfolk',
      icon: { kind: 'picture', asset: picture.id },
      names: { kind: 'source', tribe: 'fjordfolk' },
      settlerArt: { tribe: 'fjordfolk' },
      buildings: { allowed: [], looks: [] },
    },
  ],
  assets: [
    {
      id: picture.id,
      type: 'image/webp',
      bytes: picture.bytes.length,
      width: PICTURE_SIDE,
      height: PICTURE_SIDE,
      label: 'Herb',
    },
    { id: recording.id, type: 'audio/ogg', bytes: recording.bytes.length },
    {
      id: film.id,
      type: 'video/webm',
      bytes: film.bytes.length,
      poster: picture.id,
      subtitles: { eng: subtitles.id, fra: frenchSubtitles.id },
      label: 'Fjord',
    },
    { id: subtitles.id, type: 'text/vtt', bytes: subtitles.bytes.length, label: 'Fjord (eng)' },
    { id: frenchSubtitles.id, type: 'text/vtt', bytes: frenchSubtitles.bytes.length },
    { id: graphic.id, type: 'application/x-bmd', bytes: graphic.bytes.length, label: 'Hut' },
    { id: plainGraphic.id, type: 'application/x-bmd', bytes: plainGraphic.bytes.length },
  ],
};

export const EVERY_KIND: CorpusMap = {
  id: MAP,
  meta,
  main: {
    terrain: terrainOf(header, SIDE, SIDE, undefined, { everyLane: false, farObject: true }),
    script,
    texts: {
      header: header('texts'),
      texts: { t1: { eng: 'A line of the rules.', fra: 'Une ligne des règles.' } },
    },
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
            { kind: 'view', shows: { kind: 'person', group: 'gp1' } },
            { kind: 'view', shows: { kind: 'portrait', group: 'gp1' } },
            { kind: 'film', asset: film.id },
          ],
        },
        {
          id: 'pg2',
          label: 'Kronika',
          converted: { fra: [{ kind: 'paragraph', style: 'body', words: 'Il était une fois.' }] },
        },
      ],
    },
  },
  subMaps: new Map(),
  assets: [picture, recording, film, subtitles, frenchSubtitles, graphic, plainGraphic],
};
