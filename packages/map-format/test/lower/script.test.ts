import {
  ATTACH_ROLE,
  CATAPULT_FIGHT_TRACK,
  NAMED_SEAT_PLAYER,
  PERSONAL_FIGHT_TRACK,
} from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import type { LoweringRows } from '../../src/lower/names.js';
import { ScriptNotLowered } from '../../src/lower/refusal.js';
import { createScriptLowerer, lowerScript, tradeAgreementCount } from '../../src/lower/script.js';
import { NO_PEOPLE_NAME } from '../../src/lower/units.js';
import { ScriptDocument } from '../../src/script/document.js';
import { rule, script, scriptWithRules } from '../validate/fixture.js';

const VIKING_HALL = { tribeId: 1, editName: 'viking hall' };
/** The record level each stage of the hall stands at. */
const HALL_LEVELS = [0, 2, 5];

/** The type ids of the invented pack's soldier jobs and of the sword its peoples fight as swordsmen. */
const UNARMED = 31;
const SWORDSMAN = 33;
const SWORD = 20;
const WEREWOLF_SPECIES = 7;
const ROWS: LoweringRows = {
  // Two peoples, an animal, and a monster that has no form but its unarmed one.
  tribes: [
    { typeId: 1, id: 'viking', kind: 'civilization' },
    // A people that offers no woman.
    {
      typeId: 2,
      id: 'frank',
      kind: 'civilization',
      permissions: { job: [3, UNARMED, SWORDSMAN, 42], house: [3] },
    },
    { typeId: 11, id: 'bears', kind: 'animal' },
    {
      typeId: 6,
      id: 'werewolf',
      kind: 'monster',
      permissions: { job: [UNARMED], house: [] },
      monster: { forms: [{ jobType: UNARMED, species: 'werewolf' }] },
    },
  ],
  animals: [{ tribeType: 11, hitpointsAdult: 100 }],
  species: [{ typeId: WEREWOLF_SPECIES, id: 'werewolf' }],
  jobs: [
    { typeId: 3, id: 'carrier' },
    { typeId: 2, id: 'woman' },
    { typeId: UNARMED, id: 'soldier_unarmed' },
    { typeId: SWORDSMAN, id: 'soldier_sword', baseJob: UNARMED },
    { typeId: 42, id: 'hero_unarmed' },
    { typeId: 44, id: 'hero_sword_bjarni' },
  ],
  goods: [
    { typeId: 4, id: 'wood' },
    { typeId: 5, id: 'stone' },
    { typeId: SWORD, id: 'sword_short' },
  ],
  weapons: [
    { tribeType: 1, goodType: SWORD, jobType: SWORDSMAN },
    { tribeType: 2, goodType: SWORD, jobType: SWORDSMAN },
  ],
  buildings: [
    { typeId: 7, id: 'tower', kind: 'military' },
    { typeId: 3, id: 'home' },
    { typeId: 4, id: 'farm' },
  ],
  buildingSets: [{ id: 'viking', nation: 1 }],
  // A home of two looks, one of them of three stages at the record levels a pack may leave gaps between.
  buildingLooks: [
    { set: 'viking', typeId: 3, variant: 'hall', record: VIKING_HALL, stageLevels: HALL_LEVELS },
    {
      set: 'viking',
      typeId: 3,
      variant: 'hut',
      record: { tribeId: 1, editName: 'viking hut' },
      stageLevels: [0],
    },
    { set: 'viking', typeId: 4, record: { tribeId: 1, editName: 'viking farm' }, stageLevels: [0] },
  ],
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
  { id: 'sq1', kind: 'square', hx: 8, hy: 9, range: 3 },
];
const GROUPS = [
  { id: 'gp200', kind: 'people' },
  { id: 'gb31', kind: 'buildings' },
];

/** A line that puts up the hall at its first stage. */
const SPAWN_HALL = {
  kind: 'spawnBuilding',
  seat: 1,
  houseType: 'home',
  set: 'viking',
  variant: 'hall',
  built: true,
  point: 'p1',
  into: 'gb31',
};

describe('lowerScript, rules', () => {
  it('names a hero beside the hero profession job, the bare one as the hero its own job plays', () => {
    const bjarni = { tribe: 'viking', profession: 'hero', hero: 'bjarni' };
    const document = scriptWithRules(
      [
        rule(
          'r0',
          [
            {
              kind: 'personCount',
              seat: 0,
              identity: { profession: 'hero', hero: 'bjarni' },
              count: 1,
              into: 'keep',
            },
            {
              kind: 'personCount',
              seat: 0,
              identity: { profession: 'hero', hero: 'unarmed' },
              count: 1,
              into: 'keep',
            },
          ],
          [
            {
              kind: 'spawnPeople',
              seat: 0,
              figure: bjarni,
              point: 'p1',
              into: 'none',
              behavior: [],
              count: 2,
            },
          ],
        ),
      ],
      { places: PLACES, groups: GROUPS },
    );
    const name = (slug: string) => ({ ref: 'name', name: slug });
    const [lines] = linesOf(document);
    expect(lines?.goals).toEqual([
      {
        opcode: 'BuildHumans',
        player: 0,
        job: name('hero_unarmed'),
        hero: name('bjarni'),
        amount: 1,
        humanId: 12345,
      },
      {
        opcode: 'BuildHumans',
        player: 0,
        job: name('hero_unarmed'),
        hero: name('unarmed'),
        amount: 1,
        humanId: 12345,
      },
    ]);
    expect(lines?.results).toEqual([
      {
        opcode: 'SetHumanX',
        player: 0,
        tribe: name('viking'),
        job: name('hero_unarmed'),
        hero: name('bjarni'),
        point: { hx: 64, hy: 40 },
        humanId: 0,
        behaviour: 0,
        amount: 2,
        // A hero keeps his people.
        pinned: true,
      },
    ]);
  });

  it('dresses the people a line or a computer task puts in a group in its look', () => {
    const groups = [
      { id: 'gp200', kind: 'people', palettes: ['ghost'] },
      { id: 'gp201', kind: 'people' },
    ];
    const carrier = { profession: 'carrier' };
    const spawn = (into: string) => ({
      kind: 'spawnPeople',
      seat: 0,
      figure: carrier,
      point: 'p1',
      into,
      behavior: [],
      count: 1,
    });
    const task = {
      kind: 'spawnPeople',
      condition: 'always',
      figure: { ...carrier, tribe: 'viking' },
      point: 'p1',
      into: 'gp200',
      count: 1,
    };
    const document = scriptWithRules([rule('r0', [], [spawn('gp200'), spawn('gp201'), spawn('none')])], {
      places: PLACES,
      groups,
      computer: [{ seat: 1, conditions: [], tasks: [task] }],
    });
    const palettesOf = (made: object) => ('palettes' in made ? made.palettes : undefined);
    expect(linesOf(document)[0]?.results.map(palettesOf)).toEqual([['ghost'], undefined, undefined]);
    expect(lowered(document).script.ai[0]?.tasks.map(palettesOf)).toEqual([['ghost']]);
  });

  it('names the job a person holds on a line of permission or discovery, as a ban and a paper do', () => {
    const bjarni = { profession: 'hero', hero: 'bjarni' };
    const document = scriptWithRules(
      [
        rule(
          'r0',
          [{ kind: 'professionDiscovered', seat: 0, figure: { profession: 'civilian', sex: 'female' } }],
          [
            { kind: 'allowProfession', seat: 0, figure: { tribe: 'viking', ...bjarni } },
            { kind: 'discoverProfession', seat: 0, figure: { profession: 'soldier', weapon: 'sword_short' } },
          ],
        ),
      ],
      {
        places: PLACES,
        groups: GROUPS,
        start: {
          papers: [{ seat: 0, kind: 'learnPermit', ...bjarni }],
          bans: [{ seat: 0, kind: 'profession', ...bjarni }],
          weather: [],
        },
      },
    );
    const name = (slug: string) => ({ ref: 'name', name: slug });
    const { script: lowerings } = lowered(document);
    const [lines] = lowerings.missions;
    expect(lines?.goals).toEqual([
      { opcode: 'JobEnabled', player: 0, tribe: name('viking'), job: name('woman') },
    ]);
    // A hero is his own job and a soldier the soldier's, whatever weapon he holds.
    expect(lines?.results).toEqual([
      { opcode: 'AllowJob', player: 0, tribe: name('viking'), job: name('hero_sword_bjarni') },
      { opcode: 'EnableJob', player: 0, tribe: name('viking'), job: name('soldier_unarmed') },
    ]);
    const BJARNI_JOB = 44;
    expect(lowerings.permissions).toEqual([
      { player: 0, tribe: 1, kind: 'job', typeId: BJARNI_JOB, allowed: false },
    ]);
    expect(lowerings.specialItems).toEqual([{ player: 0, kind: 6, param: BJARNI_JOB }]);
  });

  it('lowers a typed line to the goal or result the game runs, each field under its parameter', () => {
    const document = scriptWithRules(
      [
        rule(
          'r0',
          [
            { kind: 'groupInArea', group: 'gp200', area: 'a1' },
            { kind: 'personCount', seat: 0, identity: { profession: 'soldier' }, count: 4, into: 'keep' },
            { kind: 'professionDiscovered', seat: 0, figure: { profession: 'carrier' } },
            { kind: 'animalCount', seat: 'wild', species: 'bears', count: 2 },
            { kind: 'seatAttacked', victim: 1, attacker: 2 },
            { kind: 'never' },
          ],
          [
            {
              kind: 'spawnPeople',
              seat: 3,
              figure: { tribe: 'frank', profession: 'soldier', weapon: 'sword_short' },
              point: 'p1',
              into: 'none',
              behavior: [],
              count: 8,
            },
            {
              kind: 'spawnPeople',
              seat: 0,
              figure: { species: 'werewolf' },
              point: 'p1',
              into: 'none',
              behavior: [],
              count: 1,
            },
            {
              kind: 'spawnVehicle',
              seat: 0,
              vehicleType: 'ship',
              point: 'p1',
              into: 'none',
              withCaptain: false,
            },
            {
              kind: 'spawnAnimal',
              seat: 'wild',
              species: 'bears',
              age: 'young',
              point: 'p1',
              into: 'none',
              behavior: [],
            },
            { kind: 'revealArea', seat: 0, area: 'wholeMap' },
            { kind: 'setWeather', square: 'sq1', weather: 'snow', density: 4000 },
            { kind: 'clearInfoLine', seat: 'every', infoLine: 2 },
            { kind: 'switchOnRule', rule: 'r1' },
            { kind: 'namePerson', people: 'gp200', text: 't12' },
            { kind: 'showPage', page: 'pg3', current: false },
            { kind: 'travelToMap', map: 's2' },
            { kind: 'travelToMap', map: { campaign: 0, mission: 52190 } },
            { kind: 'setGateOpen', seat: 1, point: 'p1', open: true },
            { kind: 'equipPeople', people: 'gp200', good: 'mead' },
            { ...SPAWN_HALL, stage: 2 },
            { ...SPAWN_HALL, houseType: 'farm', variant: undefined },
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
        { opcode: 'BuildHumans', player: 0, job: name('soldier_unarmed'), amount: 4, humanId: 12345 },
        // A figure that names no tribe is of the people of the line's seat.
        { opcode: 'JobEnabled', player: 0, tribe: name('viking'), job: name('carrier') },
        // The wild animals' count is the goal of its own.
        { opcode: 'CheckNumberOfWildAnimals', tribe: name('bears'), amount: 2 },
        // Original behavior: the line reads the victim first, under its second player.
        { opcode: 'PlayerAttackedByPlayer', otherPlayer: 1, player: 2 },
        { opcode: 'False' },
      ],
      results: [
        // A line that names its people's tribe, or a monster's species, pins what it makes to it.
        {
          opcode: 'SetHumanX',
          player: 3,
          tribe: name('frank'),
          job: name('soldier_unarmed'),
          weapon: name('sword_short'),
          point: { hx: 64, hy: 40 },
          humanId: 0,
          behaviour: 0,
          amount: 8,
          pinned: true,
        },
        {
          opcode: 'SetHuman',
          player: 0,
          tribe: name('werewolf'),
          species: name('werewolf'),
          point: { hx: 64, hy: 40 },
          humanId: 0,
          behaviour: 0,
          pinned: true,
        },
        {
          opcode: 'SetVehicle',
          player: 0,
          tribe: name('viking'),
          vehicleType: name('ship'),
          point: { hx: 64, hy: 40 },
          vehicleId: 0,
          withCaptain: false,
        },
        {
          opcode: 'SetAnimal',
          player: 20,
          tribe: name('bears'),
          job: name('baby_animal'),
          point: { hx: 64, hy: 40 },
          objectId: 0,
          behaviour: 0,
        },
        { opcode: 'ExploreArea', player: 0, point: { hx: 0, hy: 0 }, range: 0, wholeMap: true },
        { opcode: 'SetWeather', point: { hx: 8, hy: 9 }, range: 3, flag: true, amount: 40 },
        { opcode: 'InfoClear', player: 20, index: 2 },
        { opcode: 'ActivateMission', missionIndex: 1 },
        { opcode: 'SetHumanName', humanId: 200, stringId: 12 },
        { opcode: 'PlayCutscene', cutscene: 3, player: NAMED_SEAT_PLAYER, replay: false },
        { opcode: 'StartSubMission', campaignId: 2147483647, mapId: 2 },
        { opcode: 'StartSubMission', campaignId: 0, mapId: 52190 },
        { opcode: '1 Open/0 CloseWallGate', player: 1, point: { hx: 64, hy: 40 }, flag: true },
        { opcode: 'EquipHumans', humanId: 200, good: name('mead') },
        // A building reaches the game as its look, and its stage as the record level the stage stands at.
        {
          opcode: 'SetHouse',
          player: 1,
          houseName: { ref: 'look', houseType: 'home', set: 'viking', variant: 'hall', stage: 2 },
          level: HALL_LEVELS[2],
          built: true,
          point: { hx: 64, hy: 40 },
          objectId: 31,
        },
        {
          opcode: 'SetHouse',
          player: 1,
          houseName: { ref: 'look', houseType: 'farm', set: 'viking', stage: 0 },
          level: 0,
          built: true,
          point: { hx: 64, hy: 40 },
          objectId: 31,
        },
      ],
    });
  });

  it('numbers rules in run order across folders, and a repeating rule names itself last', () => {
    const repeating = rule('r7', [], [{ kind: 'switchOnRule', rule: 'r3' }], { repeat: true });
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
    const skipped = rule('r0', [{ kind: 'timePassed', seconds: 5 }], [{ kind: 'winMatch', seat: 0 }], {
      skip: true,
      objective: 't4',
    });
    const { missions } = lowered(
      scriptWithRules([skipped, rule('r1', [], [{ kind: 'switchOnRule', rule: 'r1' }])]),
    ).script;
    expect(missions[0]).toEqual({
      descriptionStringId: -1,
      active: false,
      visible: false,
      // Any of no conditions: it never holds for a rule that reads it.
      successfullIf: 1,
      goals: [],
      results: [],
      other: [],
    });
    expect(missions[1]?.results[0]).toEqual({ opcode: 'ActivateMission', missionIndex: 1 });
  });

  it('lowers the header of a rule, an absent flag as false and an absent objective as none', () => {
    const typed = rule('r0', [], [], { label: 'intro', objective: 't9', require: 'half', visible: true });
    const bare = { id: 'r1', require: 'none', conditions: [], actions: [] };
    const [first, second] = lowered(scriptWithRules([typed, bare])).script.missions;
    expect(first).toEqual({
      debugName: 'intro',
      descriptionStringId: 9,
      active: true,
      visible: true,
      successfullIf: 2,
      goals: [],
      results: [],
      other: [],
    });
    expect(second).toEqual({
      descriptionStringId: -1,
      active: false,
      visible: false,
      successfullIf: 3,
      goals: [],
      results: [],
      other: [],
    });
  });
});

describe('lowerScript, roster', () => {
  const texts = { t5: { pol: 'Wikingowie', eng: 'Vikings' }, t6: {} };

  it('lowers seats to roster rows and the lines the game reads their names and flags from', () => {
    const document = script({
      seats: [
        { seat: 0, control: 'human', tribe: 'viking', color: 'orange', name: 't5', shortName: 't7' },
        { seat: 2, control: 'computer', tribe: 'frank', color: 'blue', name: 't6', neverDies: true },
      ],
      relations: [{ from: 0, to: 2, stance: 'enemy' }],
      relationFlags: [
        { kind: 'locked', a: 0, b: 2 },
        { kind: 'hidden', a: 0, b: 2 },
        { kind: 'detailsHidden', a: 0, b: 2 },
      ],
      lobby: {
        offers: [{ seat: 2, allowed: ['human', 'computer'], noIdle: true }],
        hidden: [2],
        fixedColors: true,
      },
      victory: [
        { kind: 'goods', goods: [{ good: 'stone', amount: 50 }] },
        { kind: 'inhabitants', count: 30 },
        { kind: 'inhabitants', count: 10, soldiers: true },
        { kind: 'wonByRule' },
        { kind: 'lostByRule' },
      ],
      start: {
        papers: [
          { seat: 0, kind: 'placeHouse', houseType: 'tower' },
          { seat: 0, kind: 'indulgence' },
          { seat: 2, kind: 'learnPermit', profession: 'soldier' },
          { seat: 2, kind: 'producePermit', good: 'wood' },
        ],
        bans: [
          { seat: 2, kind: 'houseType', houseType: 'tower' },
          { seat: 0, kind: 'profession', profession: 'carrier' },
          { seat: 0, kind: 'profession', profession: 'soldier' },
          { seat: 0, tribe: 'frank', kind: 'profession', profession: 'civilian', sex: 'female' },
          { seat: 0, kind: 'good', good: 'wood' },
        ],
        weather: [{ kind: 'snow', min: { hx: 1, hy: 2 }, max: { hx: 3, hy: 4 }, density: 5000 }],
      },
    });
    const { script: roster } = lowered(document, { texts, multiplayer: true });
    expect(roster.players).toEqual([
      { player: 0, type: 'human', tribeId: 1, colorId: 7, name: { pol: 'Wikingowie', eng: 'Vikings' } },
      { player: 2, type: 'ai', tribeId: 2, colorId: 0 },
    ]);
    expect(roster.misc.map(({ section, key, values }) => `${section} ${key} ${values.join(' ')}`)).toEqual([
      'playermisc nametribe 0 5',
      'playermisc nametribeshort 0 7',
      'playermisc nametribe 2 6',
      'playermisc playerneverdies 2',
    ]);
    expect(roster.diplomacy).toEqual([{ from: 0, to: 2, state: 'enemy' }]);
    expect(roster.relationFlags).toEqual([
      { kind: 'notChangeable', a: 0, b: 2 },
      { kind: 'hide', a: 0, b: 2 },
      { kind: 'hideDetails', a: 0, b: 2 },
    ]);
    expect(roster.multiplayer).toEqual({
      slotOptions: [{ player: 2, allowed: ['human', 'ai'], noIdle: true }],
      hiddenSlots: [2],
      fixedColors: true,
      other: [],
    });
    expect(roster.multiplayerGoals).toEqual([
      { kind: 'goods', goods: [{ good: 5, amount: 50 }] },
      { kind: 'inhabitants', count: 30, soldiers: false },
      { kind: 'inhabitants', count: 10, soldiers: true },
      { kind: 'wonByMission' },
      { kind: 'lostByMission' },
    ]);
    expect(roster.specialItems).toEqual([
      { player: 0, kind: 3, param: 7 },
      { player: 0, kind: 1, param: 0 },
      { player: 2, kind: 6, param: UNARMED },
      { player: 2, kind: 7, param: 4 },
    ]);
    // A ban is the one row the format holds, so every row forbids. One that names no tribe is of the
    // people of its seat, one of the soldier bans the soldier's trade, whatever weapon he would hold, and
    // one may name what its people does not offer.
    expect(roster.permissions).toEqual([
      { player: 2, tribe: 2, kind: 'house', typeId: 7, allowed: false },
      { player: 0, tribe: 1, kind: 'job', typeId: 3, allowed: false },
      { player: 0, tribe: 1, kind: 'job', typeId: UNARMED, allowed: false },
      { player: 0, tribe: 2, kind: 'job', typeId: 2, allowed: false },
      { player: 0, tribe: 1, kind: 'good', typeId: 4, allowed: false },
    ]);
    expect(roster.weather).toEqual([
      { weather: 'snow', min: { hx: 1, hy: 2 }, max: { hx: 3, hy: 4 }, density: 5000 },
    ]);
  });

  it('lowers a multiplayer map without a lobby table, or with an empty one, to an empty table', () => {
    const empty = { slotOptions: [], hiddenSlots: [], other: [] };
    expect(lowered(script({ lobby: { offers: [] } }), { multiplayer: true }).script.multiplayer).toEqual(
      empty,
    );
    expect(lowered(script(), { multiplayer: true }).script.multiplayer).toEqual(empty);
  });

  it('gives a map not listed for multiplayer, without victory rows or bans none', () => {
    const { script: roster } = lowered(script());
    expect(roster.multiplayer).toBeUndefined();
    expect(roster.multiplayerGoals).toBeUndefined();
    expect(roster.permissions).toBeUndefined();
  });

  it('lowers the rows a group carries to the rows of their sections', () => {
    const document = script({
      groups: [
        { id: 'gp200', kind: 'people', name: 't8', palettes: ['lion01', 'lion02'] },
        {
          id: 'gb31',
          kind: 'buildings',
          trades: [{ give: { good: 'wood', amount: 2 }, take: { good: 'stone', amount: 1 } }],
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

  it('counts the trade agreements the map hands the game', () => {
    const trade = { give: { good: 'wood', amount: 2 }, take: { good: 'stone', amount: 1 } };
    const document = ScriptDocument.parse(
      script({
        groups: [
          { id: 'gb31', kind: 'buildings', trades: [trade, trade] },
          { id: 'gb32', kind: 'buildings' },
        ],
      }),
    );
    expect(tradeAgreementCount(document)).toBe(2);
    expect(lowerScript(document, ROWS).script.tradeAgreements).toHaveLength(2);
  });
});

describe('lowerScript, computer seats', () => {
  const seat = (fields: Fields = {}) => ({
    seat: 1,
    planOnly: true,
    switchedOff: ['military'],
    conditions: [],
    tasks: [],
    ...fields,
  });

  it('lowers a program to the rows the game runs', () => {
    const document = script({
      places: PLACES,
      groups: GROUPS,
      signals: [{ id: 'sg4' }],
      computer: [
        seat({
          civilians: { target: 40 },
          idleArea: 'a1',
          conditions: [
            { id: 'c0', kind: 'timeSinceStart', seconds: 120 },
            { id: 'c1', kind: 'combined', sticky: true, require: 'either', conditions: ['c0', 'always'] },
            { id: 'c2', kind: 'combined', require: 'any', conditions: ['never'] },
            { id: 'c3', kind: 'buildingInArea', area: 'a1', seat: 'others', enemiesOnly: true },
            { kind: 'signalRaised', signal: 'sg4' },
            { id: 'c5', kind: 'stanceIs', from: 0, to: 1, stance: 'enemy' },
            { id: 'c6', kind: 'timerCycle', delaySeconds: 0, onSeconds: 20, offSeconds: 40 },
            { id: 'c7', kind: 'always' },
            { id: 'c8', kind: 'delayedChange', of: 'c0', delaySeconds: 10 },
            {
              id: 'c9',
              kind: 'delayedChange',
              sticky: true,
              of: 'c0',
              onDeactivation: true,
              delaySeconds: 5,
            },
            { id: 'c10', kind: 'someoneInArea', area: 'a1', seat: 2, soldiersOnly: true },
            { id: 'c11', kind: 'seatMet', seer: 1, seen: 0 },
            { id: 'c12', kind: 'seatDiedOut', seat: 0 },
            { id: 'c13', kind: 'soldierCount', seat: 2, count: 6 },
          ],
          tasks: [
            {
              kind: 'attack',
              weight: 5,
              condition: 'c1',
              area: 'a1',
              soldiers: { min: 2, max: 9 },
              rally: 'p1',
              orders: 'defend',
            },
            { kind: 'defend', inactive: true, weight: 3, condition: 'c1', area: 'a1', soldiers: { min: 0 } },
            {
              kind: 'spawnPeople',
              condition: 'always',
              figure: { species: 'werewolf' },
              point: 'p1',
              into: 'gp200',
              count: 3,
              once: true,
            },
            { kind: 'setStance', label: 'peace', condition: 'c5', to: 0, stance: 'friend' },
            { kind: 'disband', condition: 'c12' },
          ],
        }),
        { seat: 2, disabled: true, civilians: { cap: 250 }, conditions: [], tasks: [] },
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
          { kind: 'onConditions', slot: 2, sticky: false, mode: 2, slots: [100001] },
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
          { kind: 'true', slot: 7 },
          {
            kind: 'onConditionChangeDelayed',
            slot: 8,
            sticky: false,
            source: 0,
            onActivation: true,
            delayTicks: 120,
          },
          {
            kind: 'onConditionChangeDelayed',
            slot: 9,
            sticky: true,
            source: 0,
            onActivation: false,
            delayTicks: 60,
          },
          {
            kind: 'onCreatureInRange',
            slot: 10,
            sticky: false,
            x: 120,
            y: 88,
            range: 10,
            player: 2,
            enemiesOnly: false,
            soldiersOnly: true,
          },
          { kind: 'onPlayerSeen', slot: 11, sticky: false, seer: 1, seen: 0 },
          { kind: 'onPlayerDead', slot: 12, player: 0 },
          { kind: 'onNumberOfSoldiers', slot: 13, sticky: false, count: 6, player: 2 },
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
            tribe: 6,
            species: WEREWOLF_SPECIES,
            pinned: true,
            x: 64,
            y: 40,
            missionId: 200,
            count: 3,
            once: true,
          },
          { kind: 'changeDiplomacy', priority: 1, condition: 5, player: 0, state: 1 },
          { kind: 'selfDestroyPlayer', condition: 12 },
        ],
      },
      {
        player: 2,
        allDisabled: true,
        computerDisabled: false,
        disabledComputerModules: [],
        unitLimit: 80,
        maxUnitLimit: 250,
        conditions: [],
        tasks: [],
      },
    ]);
  });

  it('refuses a signal condition whose signal the script lacks', () => {
    const document = script({
      computer: [seat({ conditions: [{ kind: 'signalRaised', signal: 'sg9' }] })],
    });
    expect(refusal(document)).toBe('danglingReference computer.0.conditions.0.signal (sg9)');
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
          houseType: 'home',
          set: 'viking',
          variant: 'hall',
          stage: 2,
          group: 'gb31',
          stock: [{ good: 'wood', amount: 30 }],
          conditionPct: 40,
          hitpoints: 9000,
          noUpgrade: true,
          noStockLimit: true,
        },
        {
          id: 'u2',
          kind: 'vehicle',
          hx: 4,
          hy: 4,
          seat: 0,
          vehicleType: 'ship',
          label: 'flagship',
        },
        {
          id: 'u3',
          kind: 'person',
          hx: 11,
          hy: 13,
          seat: 0,
          profession: 'carrier',
          group: 'gp200',
          behavior: ['idle', 'passive'],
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
        {
          id: 'u4',
          kind: 'person',
          hx: 12,
          hy: 13,
          seat: 0,
          tribe: 'frank',
          profession: 'soldier',
          crews: { vehicle: 'u2' },
          equipment: { weapon: 'sword_short' },
        },
        { id: 'u5', kind: 'animal', hx: 1, hy: 2, seat: 'wild', species: 'bears', behavior: ['fixedPlace'] },
        { id: 'u6', kind: 'signpost', hx: 3, hy: 3, seat: 0 },
        { id: 'u7', kind: 'building', hx: 14, hy: 12, seat: 0, houseType: 'farm', set: 'viking' },
        { id: 'u8', kind: 'person', hx: 13, hy: 13, seat: 0, noPeople: true },
        {
          id: 'u9',
          kind: 'monster',
          hx: 15,
          hy: 13,
          seat: 1,
          species: 'werewolf',
          group: 'gp200',
          behavior: ['passive'],
          hitpoints: 700,
          scalePct: 120,
        },
        {
          id: 'u10',
          kind: 'person',
          hx: 16,
          hy: 13,
          seat: 0,
          tribe: 'viking',
          profession: 'hero',
          hero: 'bjarni',
          equipment: { boots: 'shoes' },
        },
        { id: 'u11', kind: 'vehicle', hx: 5, hy: 4, seat: 0, tribe: 'frank', vehicleType: 'ship' },
      ],
      families: [
        { kind: 'couple', woman: 'u3', man: 'u4' },
        { kind: 'child', child: 'u4', mother: 'u3' },
      ],
    });
    expect(lowered(document).entities).toEqual({
      buildings: [
        {
          houseType: 'home',
          set: 'viking',
          variant: 'hall',
          stage: 2,
          player: 1,
          hx: 10,
          hy: 12,
          missionId: 31,
          goods: [{ name: 'wood', count: 30 }],
          conditionPct: 40,
          hitpoints: 9000,
          noUpgrade: true,
          noStockLimit: true,
        },
        { houseType: 'farm', set: 'viking', stage: 0, player: 0, hx: 14, hy: 12 },
      ],
      // A vehicle that names no tribe is of the people of its seat.
      vehicles: [
        { tribe: 'viking', type: 'ship', player: 0, hx: 4, hy: 4 },
        { tribe: 'frank', type: 'ship', player: 0, hx: 5, hy: 4 },
      ],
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
        // A soldier holds his weapon beside his trade's job; one of a people the unit names is pinned to it,
        // as are a man of no people, a monster and a hero.
        {
          tribe: 'frank',
          role: 'soldier_unarmed',
          pinned: true,
          player: 0,
          hx: 12,
          hy: 13,
          boardVehicleAt: { hx: 4, hy: 4, inside: false },
          equipment: { weapon: 'sword_short' },
        },
        { tribe: NO_PEOPLE_NAME, role: NO_PEOPLE_NAME, pinned: true, player: 0, hx: 13, hy: 13 },
        // A monster stands among the people, in the order of the units, of its species alone.
        {
          tribe: 'werewolf',
          species: 'werewolf',
          pinned: true,
          player: 1,
          hx: 15,
          hy: 13,
          missionId: 200,
          behaviourFlags: 4,
          hitpoints: 700,
          scalePct: 120,
        },
        // A hero is the hero profession's job with his hero named beside it.
        {
          tribe: 'viking',
          role: 'hero_unarmed',
          hero: 'bjarni',
          pinned: true,
          player: 0,
          hx: 16,
          hy: 13,
          equipment: { boots: 'shoes' },
        },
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

describe('lowerScript, counters', () => {
  const rules = [
    rule(
      'r0',
      [],
      [
        { kind: 'addToCounter', counter: 'sc2', amount: 1 },
        { kind: 'addToCounter', counter: 'ct1', amount: 1 },
      ],
    ),
  ];
  const sharedCounters = [
    { id: 'sc1', start: 3 },
    { id: 'sc2', start: 4 },
  ] as const;
  const counted = (document: Fields, surroundings = {}) => {
    const { script } = lowered(document, surroundings);
    const named = script.missions[0]?.results.map((op) => ('counter' in op ? op.counter : null));
    return { counters: script.counters, shared: script.sharedCounters, named };
  };

  it("puts the shared counters first in every script of the map, a script's own after them", () => {
    expect(counted(scriptWithRules(rules, { sharedCounters, counters: [{ id: 'ct1', start: 7 }] }))).toEqual({
      counters: [3, 4, 7],
      shared: 2,
      named: [1, 2],
    });
    const cave = scriptWithRules(rules, { counters: [{ id: 'ct1', start: 8 }] }, 's1');
    expect(counted(cave, { sharedCounters })).toEqual({ counters: [3, 4, 8], shared: 2, named: [1, 2] });
  });

  it('gives a sub-map the shared counters its rules never name, which it passes on', () => {
    expect(counted(scriptWithRules([], {}, 's1'), { sharedCounters })).toMatchObject({
      counters: [3, 4],
      shared: 2,
    });
  });
});

describe('createScriptLowerer', () => {
  it('lowers each edit of a script as a whole lowering does, keeping the rules it changed nothing of', () => {
    const base = ScriptDocument.parse(
      scriptWithRules(
        [
          rule('r0', [], [SPAWN_HALL]),
          rule('r1', [], [{ kind: 'switchOnRule', rule: 'r2' }]),
          rule('r2', [{ kind: 'timePassed', seconds: 5 }], []),
        ],
        { places: PLACES, groups: GROUPS },
      ),
    );
    const folder = base.folders[0];
    const [first, second, third] = folder?.rules ?? [];
    if (folder === undefined || first === undefined || second === undefined || third === undefined)
      throw new Error('one folder of three rules');
    const movedUnits = { ...base, units: base.units.map((unit) => ({ ...unit, hx: unit.hx + 2 })) };
    const otherRule = {
      ...movedUnits,
      folders: [{ ...folder, rules: [first, second, { ...third, conditions: [] }] }],
    };
    // The second rule keeps its index, and the rule it switches on moves.
    const reordered = { ...otherRule, folders: [{ ...folder, rules: [third, second, first] }] };
    const movedPlace = {
      ...reordered,
      places: reordered.places.map((place) => (place.id === 'p1' ? { ...place, hx: place.hx + 4 } : place)),
    };
    const lower = createScriptLowerer();
    const kept = lower(base, ROWS);
    expect(kept).toEqual(lowerScript(base, ROWS));
    const afterUnits = lower(movedUnits, ROWS);
    expect(afterUnits).toEqual(lowerScript(movedUnits, ROWS));
    // The rules were lowered beside the same documents: they are the very rules lowered before.
    expect(afterUnits.script.missions[0]).toBe(kept.script.missions[0]);
    for (const [document, surroundings] of [
      [otherRule, {}],
      [reordered, {}],
      [movedPlace, {}],
      [movedPlace, { subMaps: ['s1'] }],
    ] as const)
      expect(lower(document, ROWS, surroundings)).toEqual(lowerScript(document, ROWS, surroundings));
  });
});

describe('lowerScript, refusals', () => {
  const withAction = (action: Fields, fields: Fields = {}) =>
    scriptWithRules([rule('r0', [], [action])], fields);

  it('refuses a document it cannot lower with a reason and the path of the value', () => {
    expect(refusal(withAction({ kind: 'namePerson', people: 'untaggedPeople', text: null }))).toBe(
      'emptyField rules.r0.actions.0.text',
    );
    expect(refusal(withAction({ kind: 'switchOnRule', rule: 'r9' }))).toBe(
      'danglingReference rules.r0.actions.0.rule (r9)',
    );
    expect(refusal(withAction({ kind: 'travelToMap', map: 's1' }))).toBe(
      'danglingReference rules.r0.actions.0.map (s1)',
    );
    expect(refusal(withAction({ kind: 'revealArea', seat: 0, area: 'a7' }, { places: PLACES }))).toBe(
      'danglingReference rules.r0.actions.0.area (a7)',
    );
    expect(refusal(script({ seats: [{ seat: 0, control: 'human', tribe: 'goths', color: 'blue' }] }))).toBe(
      'unknownName seats.0.tribe (goths)',
    );
    expect(refusal(script({ places: [PLACES[0], PLACES[0]] }))).toBe('repeatedId places p1');
    const stranger = { id: 'u2', kind: 'person', hx: 2, hy: 2, seat: 0, profession: 'carrier' };
    expect(refusal(script({ units: [{ ...stranger, work: 'u2' }] }))).toBe(
      'danglingReference units.0.work (u2)',
    );
    expect(refusal(script({ units: [{ ...stranger, experience: [{ track: 'flying', amount: 1 }] }] }))).toBe(
      'unknownName units.0.experience.0.track (flying)',
    );
  });

  it('refuses a person the content plays as no job, and one of no people on a seat the roster lacks', () => {
    const person = { id: 'u2', kind: 'person', hx: 2, hy: 2, seat: 0, profession: 'carrier' };
    const unit = (fields: Fields) => refusal(script({ units: [{ ...person, ...fields }] }));
    expect(unit({ profession: 'smith' })).toBe('unknownName units.0 (unknownProfession)');
    expect(unit({ profession: 'soldier', equipment: { weapon: 'wood' } })).toBe(
      'unknownName units.0 (unoffered)',
    );
    expect(unit({ tribe: 'werewolf' })).toBe('unknownName units.0 (notAPeople)');
    expect(unit({ seat: 4 })).toBe('danglingReference units.0 (noTribe)');
    expect(unit({ seat: 4, tribe: 'frank' })).toBe('lowered');
    const cart = { id: 'u2', kind: 'vehicle', hx: 2, hy: 2, seat: 4, vehicleType: 'ship' };
    expect(refusal(script({ units: [cart] }))).toBe('danglingReference units.0.seat');
    const ban = { seat: 4, kind: 'houseType', houseType: 'tower' };
    expect(refusal(script({ start: { papers: [], bans: [ban], weather: [] } }))).toBe(
      'danglingReference start.bans.0.seat',
    );
  });

  it('refuses a building that names no look, on a unit and on a line, with what it misses', () => {
    const placed = { id: 'u2', kind: 'building', hx: 2, hy: 2, seat: 0 };
    const unit = (house: Fields) => refusal(script({ units: [{ ...placed, ...house }] }));
    expect(unit({ houseType: 'home', set: 'viking' })).toBe('unknownBuilding units.0 (variantRequired)');
    expect(unit({ houseType: 'tower', set: 'viking' })).toBe('unknownBuilding units.0 (typeNotInSet)');
    expect(unit({ houseType: 'farm', set: 'viking', stage: 1 })).toBe(
      'unknownBuilding units.0 (stageOnUnstagedLook)',
    );
    const line = withAction({ ...SPAWN_HALL, stage: HALL_LEVELS.length }, { places: PLACES, groups: GROUPS });
    expect(refusal(line)).toBe('unknownBuilding rules.r0.actions.0.houseType (stageOutOfRange)');
  });
});
