import { describe, expect, it } from 'vitest';
import type { LoweringRows } from '../../src/lower/names.js';
import { ScriptNotLowered } from '../../src/lower/refusal.js';
import { createScriptLowerer, lowerScript, tradeAgreementCount } from '../../src/lower/script.js';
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
});

describe('lowerScript, roster', () => {
  it('lowers a multiplayer map without a lobby table, or with an empty one, to an empty table', () => {
    const empty = { slotOptions: [], hiddenSlots: [], other: [] };
    expect(lowered(script({ lobby: { offers: [] } }), { multiplayer: true }).script.multiplayer).toEqual(
      empty,
    );
    expect(lowered(script(), { multiplayer: true }).script.multiplayer).toEqual(empty);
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

  it('refuses a signal condition whose signal the script lacks', () => {
    const document = script({
      computer: [seat({ conditions: [{ kind: 'signalRaised', signal: 'sg9' }] })],
    });
    expect(refusal(document)).toBe('danglingReference computer.0.conditions.0.signal (sg9)');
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
});
