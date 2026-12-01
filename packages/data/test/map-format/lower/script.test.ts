import { describe, expect, it } from 'vitest';
import type { LoweringRows } from '../../../src/map-format/lower/names.js';
import { ScriptNotLowered } from '../../../src/map-format/lower/refusal.js';
import { lowerScript, tradeAgreementCount } from '../../../src/map-format/lower/script.js';
import { NO_PEOPLE_NAME } from '../../../src/map-format/lower/units.js';
import { ScriptDocument } from '../../../src/map-format/script.js';
import {
  ATTACH_ROLE,
  CATAPULT_FIGHT_TRACK,
  PERSONAL_FIGHT_TRACK,
} from '../../../src/schema/maps/entities.js';
import { rule, script, scriptWithRules } from '../validate/fixture.js';

const ROWS: LoweringRows = {
  tribes: [
    { typeId: 1, id: 'viking' },
    { typeId: 2, id: 'frank' },
    { typeId: 11, id: 'bears' },
  ],
  animals: [{ tribeType: 11, hitpointsAdult: 100 }],
  jobs: [
    { typeId: 3, id: 'carrier' },
    { typeId: 9, id: 'soldier' },
  ],
  goods: [
    { typeId: 4, id: 'wood' },
    { typeId: 5, id: 'stone' },
  ],
  buildings: [{ typeId: 7, id: 'tower', kind: 'military' }],
  jobExperience: [{ typeId: 30, id: 'carrying' }],
};

type Fields = Readonly<Record<string, unknown>>;

function lowered(document: Fields, surroundings: Parameters<typeof lowerScript>[2] = {}) {
  return lowerScript(ScriptDocument.parse(document), ROWS, surroundings);
}

/** The reason `document` is not lowered for, with the path of the value. */
function refusal(document: Fields): string {
  try {
    lowered(document);
  } catch (error) {
    if (error instanceof ScriptNotLowered) return `${error.reason} ${error.where}`;
    throw error;
  }
  return 'lowered';
}

const linesOf = (document: Fields, surroundings?: Parameters<typeof lowerScript>[2]) =>
  lowered(document, surroundings).script.missions.map(({ goals, results }) => ({ goals, results }));

const PLACES = [
  { id: 'p1', kind: 'point', hx: 64, hy: 40 },
  { id: 'a1', kind: 'area', hx: 120, hy: 88, range: 10 },
  { id: 'sq1', kind: 'square', hx: 8, hy: 9, half: 3 },
];
const GROUPS = [
  { id: 'g1', kind: 'people', number: 200 },
  { id: 'g2', kind: 'buildings', number: 31 },
];

describe('lowerScript, rules', () => {
  it('lowers a typed line to the goal or result the game runs, each field under its parameter', () => {
    const document = scriptWithRules(
      [
        rule(
          'r0',
          [
            { op: 'FindPosByHumans', people: 'g1', area: 'a1' },
            { op: 'BuildHumans', player: 0, job: 'soldier', amount: 4, people: 'keep' },
            { op: 'NumberOfAnimals', player: 'wild', species: 'bears', amount: 2 },
            { op: 'PlayerAttackedByPlayer', victim: 1, attacker: 2 },
            { op: 'False' },
          ],
          [
            {
              op: 'SetHumanX',
              player: 3,
              tribe: 'viking',
              job: 'soldier',
              point: 'p1',
              people: 'none',
              behaviour: 0,
              count: 8,
            },
            { op: 'ExploreArea', player: 0, area: 'wholeMap' },
            { op: 'SetWeather', square: 'sq1', snow: true, density: 40 },
            { op: 'InfoClear', player: 'every', line: 2 },
            { op: 'ActivateMission', rule: 'r1' },
            { op: 'SetHumanName', people: 'g1', text: 't12' },
            { op: 'PlayCutscene', page: 'pg3', replay: false },
            { op: 'StartSubMission', map: 's2' },
            { op: 'StartSubMission', map: { campaign: 0, mission: 52190 } },
            { op: 'SetWallGate', player: 1, point: 'p1', open: true },
            { op: 'EquipHumans', people: 'g1', good: 'mead' },
          ],
        ),
        rule('r1', [], []),
      ],
      { places: PLACES, groups: GROUPS },
    );
    const name = (slug: string) => ({ ref: 'name', name: slug });
    expect(linesOf(document, { subMaps: ['s1', 's2'] })[0]).toEqual({
      goals: [
        { opcode: 'FindPosByHumans', humanId: 200, point: { hx: 120, hy: 88 }, range: 10 },
        { opcode: 'BuildHumans', player: 0, job: name('soldier'), amount: 4, humanId: 12345 },
        { opcode: 'NumberOfAnimals', player: 20, tribe: name('bears'), amount: 2 },
        // Original behavior: the line reads the victim first, under its second player.
        { opcode: 'PlayerAttackedByPlayer', otherPlayer: 1, player: 2 },
        { opcode: 'False' },
      ],
      results: [
        {
          opcode: 'SetHumanX',
          player: 3,
          tribe: name('viking'),
          job: name('soldier'),
          point: { hx: 64, hy: 40 },
          humanId: 0,
          behaviour: 0,
          amount: 8,
        },
        { opcode: 'ExploreArea', player: 0, point: { hx: 0, hy: 0 }, range: 0, wholeMap: true },
        { opcode: 'SetWeather', point: { hx: 8, hy: 9 }, range: 3, flag: true, amount: 40 },
        { opcode: 'InfoClear', player: 20, index: 2 },
        { opcode: 'ActivateMission', missionIndex: 1 },
        { opcode: 'SetHumanName', humanId: 200, stringId: 12 },
        { opcode: 'PlayCutscene', cutscene: 3, replay: false },
        { opcode: 'StartSubMission', campaignId: 2147483647, mapId: 2 },
        { opcode: 'StartSubMission', campaignId: 0, mapId: 52190 },
        { opcode: '1 Open/0 CloseWallGate', player: 1, point: { hx: 64, hy: 40 }, flag: true },
        { opcode: 'EquipHumans', humanId: 200, good: name('mead') },
      ],
    });
  });

  it('numbers rules in run order across folders, and a repeating rule names itself last', () => {
    const repeating = rule('r7', [], [{ op: 'ActivateMission', rule: 'r3' }], { repeat: true });
    const document = script({
      folders: [
        { id: 'f1', rules: [rule('r3', [], [])] },
        { id: 'f2', rules: [repeating] },
      ],
    });
    expect(linesOf(document)[1]?.results).toEqual([
      { opcode: 'ActivateMission', missionIndex: 0 },
      { opcode: 'ActivateMission', missionIndex: 1 },
    ]);
  });

  it('lowers a skipped rule to one that does nothing and keeps the index of the next', () => {
    const skipped = rule('r0', [{ op: 'TimeGone', seconds: 5 }], [{ op: 'MissionWon', player: 0 }], {
      skip: true,
      goalText: 't4',
    });
    const { missions } = lowered(
      scriptWithRules([skipped, rule('r1', [], [{ op: 'ActivateMission', rule: 'r1' }])]),
    ).script;
    expect(missions[0]).toEqual({
      descriptionStringId: -1,
      active: false,
      visible: false,
      successfullIf: 0,
      goals: [],
      results: [],
      other: [],
    });
    expect(missions[1]?.results[0]).toEqual({ opcode: 'ActivateMission', missionIndex: 1 });
  });

  it('lowers the header of a rule, from its unparsed lines where its fields could not hold it', () => {
    const typed = rule('r0', [], [], { label: 'intro', goalText: 't9', require: 'half', visible: true });
    const kept = rule('r1', [], [], {
      require: 'never',
      unparsed: [
        { key: 'description', values: ['-7'] },
        { key: 'sound', values: ['3'] },
      ],
    });
    const [first, second] = lowered(scriptWithRules([typed, kept])).script.missions;
    expect(first).toMatchObject({
      debugName: 'intro',
      descriptionStringId: 9,
      successfullIf: 2,
      visible: true,
    });
    // Original behavior: a rule whose code is none of 0..3 holds for no count of conditions.
    expect(second).toMatchObject({
      descriptionStringId: -7,
      successfullIf: 4,
      other: [{ key: 'sound', values: ['3'] }],
    });
    expect(lowered(scriptWithRules([rule('r0', [], [])])).script.missions[0]?.descriptionStringId).toBe(-1);
  });
});

describe('lowerScript, roster', () => {
  const texts = { t5: { pol: 'Wikingowie', eng: 'Vikings' }, t6: {} };

  it('lowers seats to roster rows and the lines the game reads their names and flags from', () => {
    const document = script({
      seats: [
        { seat: 0, type: 'human', tribe: 'viking', colour: 'orange', name: 't5', shortName: 't7' },
        { seat: 2, type: 'computer', tribe: 'frank', colour: 'blue', name: 't6', neverDies: true },
      ],
      relations: [{ from: 0, to: 2, stance: 'enemy' }],
      relationLocks: [
        { kind: 'hide', a: 0, b: 2 },
        { kind: 'noFirstSeenMessage', a: 0, b: 2 },
      ],
      lobby: {
        offers: [{ seat: 2, allowed: ['human', 'computer'] }],
        hidden: [2],
        fixedColours: true,
        unparsed: [],
      },
      goals: [{ kind: 'goods', goods: [{ good: 'stone', amount: 50 }] }, { kind: 'wonByMission' }],
      start: {
        papers: [
          { seat: 0, kind: 'placeHouse', house: 'tower' },
          { seat: 0, kind: 'indulgence' },
          { seat: 2, kind: 'learnPermit', job: 'soldier' },
          { seat: 2, kind: 'producePermit', good: 'wood' },
        ],
        permissions: [{ seat: 2, tribe: 'frank', kind: 'houseType', name: 'tower', allowed: false }],
        weather: [],
      },
    });
    const { script: roster } = lowered(document, { texts });
    expect(roster.players).toEqual([
      { player: 0, type: 'human', tribeId: 1, colorId: 7, name: { pol: 'Wikingowie', eng: 'Vikings' } },
      { player: 2, type: 'ai', tribeId: 2, colorId: 0 },
    ]);
    expect(roster.misc.map(({ section, key, values }) => `${section} ${key} ${values.join(' ')}`)).toEqual([
      'playermisc nametribe 0 5',
      'playermisc nametribeshort 0 7',
      'playermisc nametribe 2 6',
      'playermisc playerneverdies 2',
      'playermisc noseenfirstmessage 0 2',
    ]);
    expect(roster.diplomacy).toEqual([{ from: 0, to: 2, state: 'enemy' }]);
    expect(roster.relationFlags).toEqual([{ kind: 'hide', a: 0, b: 2 }]);
    expect(roster.multiplayer).toEqual({
      slotOptions: [{ player: 2, allowed: ['human', 'ai'] }],
      hiddenSlots: [2],
      fixedColors: true,
      other: [],
    });
    expect(roster.multiplayerGoals).toEqual([
      { kind: 'goods', goods: [{ good: 5, amount: 50 }] },
      { kind: 'wonByMission' },
    ]);
    expect(roster.specialItems).toEqual([
      { player: 0, kind: 3, param: 7 },
      { player: 0, kind: 1, param: 0 },
      { player: 2, kind: 6, param: 9 },
      { player: 2, kind: 7, param: 4 },
    ]);
    expect(roster.permissions).toEqual([{ player: 2, tribe: 2, kind: 'house', typeId: 7, allowed: false }]);
  });

  it('gives a map without a lobby table, goals or permissions none', () => {
    const { script: roster } = lowered(script());
    expect(roster.multiplayer).toBeUndefined();
    expect(roster.multiplayerGoals).toBeUndefined();
    expect(roster.permissions).toBeUndefined();
    expect(roster.modules).toBeUndefined();
  });

  it('lowers the rows a group carries to the rows of their sections', () => {
    const document = script({
      groups: [
        { id: 'g1', kind: 'people', number: 200, name: 't8', palettes: ['lion01', 'lion02'] },
        {
          id: 'g2',
          kind: 'buildings',
          number: 31,
          trades: [{ give: 'wood', giveAmount: 2, take: 'stone', takeAmount: 1 }],
        },
      ],
    });
    const { script: rows } = lowered(document);
    expect(rows.humanNames).toEqual([{ humanId: 200, stringId: 8 }]);
    expect(rows.humanPalettes).toEqual([
      { humanId: 200, recipe: 'lion01' },
      { humanId: 200, recipe: 'lion02' },
    ]);
    expect(rows.tradeAgreements).toEqual([
      { missionId: 31, giveGood: 4, giveAmount: 2, takeGood: 5, takeAmount: 1 },
    ]);
  });

  it('counts the trade agreements the map hands the game: typed trades and kept lines the reader takes', () => {
    const document = ScriptDocument.parse(
      script({
        groups: [
          {
            id: 'g2',
            kind: 'buildings',
            number: 31,
            trades: [{ give: 'wood', giveAmount: 2, take: 'stone', takeAmount: 1 }],
          },
        ],
        unparsed: [
          { section: 'misc_tradeagreement', key: 'tradeagreement', values: ['31', '50', '3', '5', '1'] },
          // Short of its five numbers, which the reader skips.
          { section: 'misc_tradeagreement', key: 'tradeagreement', values: ['4', '8', '20', '53'] },
        ],
      }),
    );
    expect(tradeAgreementCount(document)).toBe(2);
    expect(lowerScript(document, ROWS).script.tradeAgreements).toHaveLength(tradeAgreementCount(document));
  });

  it('reads the rows kept as lines back as the original reads them, after the typed rows', () => {
    const document = script({
      seats: [{ seat: 0, type: 'human', tribe: 'viking', colour: 'blue' }],
      unparsed: [
        { section: 'playerdata', key: 'player', values: ['17', '2', '99', '3'] },
        // A second row of a seat, and a colour the original has not, make no row.
        { section: 'playerdata', key: 'player', values: ['0', '1', '2', '1'] },
        { section: 'playerdata', key: 'player', values: ['4', '1', '1', '12'] },
        { section: 'playerdata', key: 'diplomacy', values: ['0', '17', '3'] },
        { section: 'allowedthings', key: 'forbidjob', values: ['0', '1', '38'] },
        { section: 'misc_startpositions', key: 'startposition', values: ['0', '10', '10'] },
        { section: 'aidata', key: 'AI_Disable', values: ['16'] },
        { section: 'elsewhere', key: 'anything', values: ['1'] },
      ],
    });
    const { script: rows } = lowered(document);
    expect(rows.players.map(({ player, tribeId }) => [player, tribeId])).toEqual([
      [0, 1],
      [17, 99],
    ]);
    expect(rows.diplomacy).toEqual([{ from: 0, to: 17, state: 'enemy' }]);
    expect(rows.permissions).toEqual([{ player: 0, tribe: 1, kind: 'job', typeId: 38, allowed: false }]);
    expect(rows.ai).toMatchObject([{ player: 16, allDisabled: true }]);
    expect(rows.misc.map(({ section, key, values }) => `${section} ${key} ${values.join(' ')}`)).toEqual([
      'playerdata player 0 1 2 1',
      'playerdata player 4 1 1 12',
      'misc_startpositions startposition 0 10 10',
      'elsewhere anything 1',
    ]);
  });
});

describe('lowerScript, computer seats', () => {
  const seat = (fields: Fields = {}) => ({
    seat: 1,
    allDisabled: false,
    computerDisabled: true,
    disabledModules: ['military'],
    conditions: [],
    tasks: [],
    unparsed: [],
    ...fields,
  });

  it('lowers a program to the rows the game runs', () => {
    const document = script({
      places: PLACES,
      groups: GROUPS,
      signals: [{ id: 'sg4', slot: 4 }],
      computer: [
        seat({
          unitLimit: 40,
          defaultPosition: 'a1',
          conditions: [
            { slot: 0, kind: 'onTime', seconds: 120 },
            { slot: 1, kind: 'onConditions', sticky: true, mode: 'either', slots: [0, 'always'] },
            { slot: 2, kind: 'onConditions', sticky: false, mode: 'never', slots: ['never'] },
            {
              slot: 3,
              kind: 'onHouseInRange',
              sticky: false,
              area: 'a1',
              player: 'any',
              enemiesOnly: true,
              houseType: 'any',
              finishedOnly: false,
            },
            { kind: 'onExternal', signal: 'sg4', raised: false },
            { slot: 5, kind: 'onDiplomacyChange', sticky: false, from: 0, to: 1, stance: 'enemy' },
            { slot: 6, kind: 'onTimer', delaySeconds: 0, activeSeconds: 20, inactiveSeconds: 40 },
          ],
          tasks: [
            {
              kind: 'attack',
              weight: 5,
              condition: 1,
              area: 'a1',
              min: 2,
              max: 9,
              rally: 'p1',
              stance: 'defend',
            },
            { kind: 'defend', inactive: true, weight: 3, condition: 1, area: 'a1', min: 0 },
            {
              kind: 'createCreatures',
              weight: 1,
              condition: 'always',
              tribe: 'bears',
              job: 'soldier',
              point: 'p1',
              group: 'g1',
              count: 3,
              once: true,
            },
          ],
        }),
      ],
    });
    expect(lowered(document).script.ai).toEqual([
      {
        player: 1,
        allDisabled: false,
        computerDisabled: true,
        disabledComputerModules: ['military'],
        unitLimit: 40,
        maxUnitLimit: 0,
        defaultPosition: { x: 120, y: 88, range: 10 },
        conditions: [
          { kind: 'onTime', slot: 0, ticks: 1440 },
          { kind: 'onConditions', slot: 1, sticky: true, mode: 4, slots: [0, 100000] },
          { kind: 'onConditions', slot: 2, sticky: false, mode: 0, slots: [100001] },
          {
            kind: 'onHouseInRange',
            slot: 3,
            sticky: false,
            x: 120,
            y: 88,
            range: 10,
            player: 20,
            enemiesOnly: true,
            houseType: 0,
            finishedOnly: false,
          },
          { kind: 'onExternal', slot: 4, raised: false },
          { kind: 'onDiplomacyChange', slot: 5, sticky: false, from: 0, to: 1, state: 3 },
          { kind: 'onTimer', slot: 6, delayTicks: 0, activeTicks: 240, inactiveTicks: 480 },
        ],
        tasks: [
          {
            kind: 'attack',
            priority: 5,
            condition: 1,
            x: 120,
            y: 88,
            range: 10,
            min: 2,
            max: 9,
            rallyX: 64,
            rallyY: 40,
            stance: 2,
          },
          { kind: 'defend', priority: 0, condition: 1, x: 120, y: 88, range: 10, min: 0, max: 0 },
          {
            kind: 'createCreatures',
            priority: 1,
            condition: 100000,
            tribe: 11,
            job: 9,
            x: 64,
            y: 40,
            missionId: 200,
            count: 3,
            once: true,
          },
        ],
      },
    ]);
  });

  it('refuses a signal condition whose signal the script lacks', () => {
    const document = script({
      computer: [seat({ conditions: [{ kind: 'onExternal', signal: 'sg9', raised: false }] })],
    });
    expect(refusal(document)).toBe('danglingReference computer.0.conditions.0.signal (sg9)');
  });

  it('runs the lines a seat keeps unparsed, as the original reads them', () => {
    const document = script({
      computer: [
        seat({
          conditions: [{ slot: 0, kind: 'true' }],
          unparsed: [
            { key: 'AI_SetCondition_OnTime', values: ['1', '3', '2'] },
            { key: 'AI_MainTask_SelfDestroyPlayer', values: ['1', '3'] },
            { key: 'AI_MaxUnitLimit', values: ['1', '250'] },
            { key: 'AI_Nonsense', values: ['1', '5'] },
          ],
        }),
      ],
    });
    const { ai, misc } = lowered(document).script;
    expect(ai[0]).toMatchObject({
      unitLimit: 80,
      maxUnitLimit: 250,
      conditions: [
        { kind: 'true', slot: 0 },
        { kind: 'onTime', slot: 3, ticks: 1440 },
      ],
      tasks: [{ kind: 'selfDestroyPlayer', condition: 3 }],
    });
    expect(misc).toEqual([{ section: 'aidata', key: 'AI_Nonsense', values: ['1', '5'] }]);
  });
});

describe('lowerScript, kept rows of ordered lists', () => {
  it('puts a row kept as a line back where it stood among the typed rows', () => {
    const rectangle = (hx: number) => ({
      weather: 'rain',
      min: { hx, hy: 0 },
      max: { hx, hy: 1 },
      density: 5,
    });
    const kept = (hx: number, at?: number) => ({
      section: 'misc_weather',
      key: 'setsnowrectangle',
      values: [String(hx), '0', String(hx), '1', '90000'],
      ...(at === undefined ? {} : { at }),
    });
    const document = script({
      start: { papers: [], permissions: [], weather: [rectangle(1), rectangle(2)] },
      // The lines stand out of order, one past the end of the list and one without a place.
      unparsed: [kept(50, 9), kept(30, 1), kept(40), kept(10, 0), kept(11, 0)],
      computer: [
        {
          seat: 1,
          allDisabled: false,
          computerDisabled: false,
          disabledModules: [],
          conditions: [],
          tasks: [
            { kind: 'selfDestroyPlayer', condition: 1 },
            { kind: 'selfDestroyPlayer', condition: 2 },
          ],
          unparsed: [
            { key: 'AI_MainTask_SelfDestroyPlayer', values: ['1', '7'], at: 1 },
            { key: 'AI_MainTask_SelfDestroyPlayer', values: ['1', '9'] },
          ],
        },
      ],
    });
    const { weather, ai } = lowered(document).script;
    expect(weather.map((row) => row.min.hx)).toEqual([10, 11, 1, 30, 2, 50, 40]);
    expect(ai[0]?.tasks.map((task) => task.condition)).toEqual([1, 7, 2, 9]);
  });
});

describe('lowerScript, units', () => {
  it('lowers units to placements of each kind, links as the nodes of the units they name', () => {
    const document = script({
      groups: GROUPS,
      units: [
        {
          id: 'u1',
          kind: 'building',
          hx: 10,
          hy: 12,
          seat: 1,
          house: 'viking home',
          level: 2,
          group: 'g2',
          stock: [{ good: 'wood', count: 30 }],
          conditionPct: 40,
        },
        { id: 'u2', kind: 'vehicle', hx: 4, hy: 4, seat: 0, tribe: 'viking', vehicle: 'ship' },
        {
          id: 'u3',
          kind: 'person',
          hx: 11,
          hy: 13,
          seat: 0,
          tribe: 'viking',
          job: 'carrier',
          group: 'g1',
          behaviour: 6,
          gathers: 'wood',
          home: 'u1',
          work: 'u7',
          crews: { vehicle: 'u2', inside: true },
          experience: [
            { track: 'carrying', amount: 5 },
            { track: 'fight', amount: 9 },
            { track: 'catapult', amount: 4 },
          ],
          equipment: { boots: 'shoes', misc: ['mead', 'potion_health_small'] },
          hitpoints: 9999,
          scalePct: 180,
        },
        { id: 'u4', kind: 'person', hx: 12, hy: 13, seat: 0, tribe: 'viking', job: 'carrier' },
        { id: 'u5', kind: 'animal', hx: 1, hy: 2, seat: 'wild', species: 'bears', behaviour: 1 },
        { id: 'u6', kind: 'signpost', hx: 3, hy: 3, seat: 0 },
        { id: 'u7', kind: 'building', hx: 14, hy: 12, seat: 0, house: 'viking farm', level: 0 },
        { id: 'u8', kind: 'person', hx: 13, hy: 13, seat: 0, noPeople: true },
      ],
      families: [
        { kind: 'marry', woman: 'u3', man: 'u4' },
        { kind: 'childOf', child: 'u4', woman: 'u3' },
      ],
    });
    expect(lowered(document).entities).toEqual({
      buildings: [
        {
          name: 'viking home',
          level: 2,
          player: 1,
          hx: 10,
          hy: 12,
          missionId: 31,
          goods: [{ name: 'wood', count: 30 }],
          conditionPct: 40,
        },
        { name: 'viking farm', level: 0, player: 0, hx: 14, hy: 12 },
      ],
      vehicles: [{ tribe: 'viking', type: 'ship', player: 0, hx: 4, hy: 4 }],
      humans: [
        {
          tribe: 'viking',
          role: 'carrier',
          player: 0,
          hx: 11,
          hy: 13,
          missionId: 200,
          behaviourFlags: 6,
          producedGood: 'wood',
          attach: [
            { hx: 10, hy: 12, role: ATTACH_ROLE.home },
            { hx: 14, hy: 12, role: ATTACH_ROLE.work },
          ],
          boardVehicleAt: { hx: 4, hy: 4, inside: true },
          experience: [
            { track: 30, amount: 5 },
            { track: PERSONAL_FIGHT_TRACK, amount: 9 },
            { track: CATAPULT_FIGHT_TRACK, amount: 4 },
          ],
          equipment: { boots: 'shoes', misc: ['mead', 'potion_health_small'] },
          hitpoints: 9999,
          scalePct: 180,
        },
        { tribe: 'viking', role: 'carrier', player: 0, hx: 12, hy: 13 },
        { tribe: NO_PEOPLE_NAME, role: NO_PEOPLE_NAME, player: 0, hx: 13, hy: 13 },
      ],
      animals: [{ species: 'bears', player: 20, hx: 1, hy: 2, behaviour: 1 }],
      guides: [{ player: 0, hx: 3, hy: 3 }],
      familyLinks: [
        { kind: 'marry', woman: { hx: 11, hy: 13 }, man: { hx: 12, hy: 13 } },
        { kind: 'childOfWoman', child: { hx: 12, hy: 13 }, woman: { hx: 11, hy: 13 } },
      ],
    });
  });
});

describe('lowerScript, modules', () => {
  it('gives each module this build revision and its texts as string ids', () => {
    const document = script({
      modules: {
        deathDrops: { withheldSeats: [0] },
        gearSchedule: {
          seats: [0],
          steps: [{ atSeconds: 60, notice: { title: 't21', detail: 't22' }, grants: [{ goods: ['shoes'] }] }],
        },
      },
    });
    expect(lowered(document).script.modules).toEqual({
      deathDrops: { version: 1, withheldSeats: [0] },
      gearSchedule: {
        version: 1,
        seats: [0],
        steps: [
          {
            atSeconds: 60,
            notice: { title: 21, detail: 22 },
            grants: [{ goods: ['shoes'], chancePct: 100, extraChancePct: 0 }],
            weaponUpgrades: [],
          },
        ],
      },
    });
  });
});

describe('lowerScript, refusals', () => {
  const withAction = (action: Fields, fields: Fields = {}) =>
    scriptWithRules([rule('r0', [], [action])], fields);

  it('refuses a document it cannot lower with a reason and the path of the value', () => {
    expect(refusal(withAction({ op: 'SetHumanName', people: 'untagged', text: null }))).toBe(
      'emptyField rules.r0.actions.0.text',
    );
    expect(refusal(withAction({ op: 'ActivateMission', rule: 'r9' }))).toBe(
      'danglingReference rules.r0.actions.0.rule (r9)',
    );
    expect(refusal(withAction({ op: 'StartSubMission', map: 's1' }))).toBe(
      'danglingReference rules.r0.actions.0.map (s1)',
    );
    expect(refusal(withAction({ op: 'ExploreArea', player: 0, area: 'a7' }, { places: PLACES }))).toBe(
      'danglingReference rules.r0.actions.0.area (a7)',
    );
    expect(refusal(script({ seats: [{ seat: 0, type: 'human', tribe: 'goths', colour: 'blue' }] }))).toBe(
      'unknownName seats.0.tribe (goths)',
    );
    expect(refusal(script({ places: [PLACES[0], PLACES[0]] }))).toBe('repeatedId places p1');
    const stranger = { id: 'u2', kind: 'person', hx: 2, hy: 2, seat: 0, tribe: 'viking', job: 'carrier' };
    expect(refusal(script({ units: [{ ...stranger, work: 'u2' }] }))).toBe(
      'danglingReference units.0.work (u2)',
    );
    expect(refusal(script({ units: [{ ...stranger, experience: [{ track: 'flying', amount: 1 }] }] }))).toBe(
      'unknownName units.0.experience.0.track (flying)',
    );
  });
});
