import { MISSION_TRIBUTE_SLOTS } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import type { LoweringRows } from '../../src/lower/names.js';
import { ScriptNotLowered } from '../../src/lower/refusal.js';
import { createScriptLowerer, lowerScript, tradeAgreementCount } from '../../src/lower/script.js';
import { ScriptDocument } from '../../src/script/document.js';
import { rule, SEAT, scriptWithRules } from '../validate/fixture.js';

const GOLD = 9;
const ROWS: LoweringRows = {
  tribes: [{ typeId: 1, id: 'viking', kind: 'civilization' }],
  animals: [],
  species: [],
  jobs: [{ typeId: 3, id: 'carrier' }],
  goods: [{ typeId: GOLD, id: 'gold' }],
  weapons: [],
  buildings: [{ typeId: 3, id: 'home' }],
  buildingSets: [{ id: 'viking', nation: 1 }],
  buildingLooks: [
    { set: 'viking', typeId: 3, record: { tribeId: 1, editName: 'viking home' }, stageLevels: [0] },
  ],
  jobExperience: [],
};

type Fields = Readonly<Record<string, unknown>>;

const SEATS = [0, 1, 2].map((seat) => ({ ...SEAT, seat, color: ['blue', 'red', 'green'][seat] }));
const store = (id: string, seat: number, group: string) => ({
  id,
  kind: 'building',
  hx: 1,
  hy: 1,
  seat,
  houseType: 'home',
  set: 'viking',
  group,
});
/** Three kills since the rule's switch on hand the seat's store one gold: one rule for three seats. */
const KILLS_FOR_GOLD = rule(
  'r1',
  [{ kind: 'casualtyCount', seat: 'thisSeat', count: 3, tally: 'peopleKilled', since: 'activation' }],
  [{ kind: 'addGoodsToGroup', group: 'gb4', good: 'gold', amount: 1 }],
  { seats: [0, 1, 2], repeat: true },
);
const STORES = {
  seats: SEATS,
  groups: [
    { id: 'gb4', kind: 'buildings', perSeat: true },
    { id: 'gb5', kind: 'buildings' },
  ],
  units: [store('u1', 0, 'gb4'), store('u2', 1, 'gb4'), store('u3', 2, 'gb4')],
};

const lowered = (rules: readonly Fields[], fields: Fields = {}) =>
  lowerScript(ScriptDocument.parse(scriptWithRules(rules, { seats: SEATS, units: [], ...fields })), ROWS);
const linesOf = (rules: readonly Fields[], fields: Fields = {}) =>
  lowered(rules, fields).script.missions.map(({ goals, results }) => ({ goals, results }));

describe('lowerScript, a rule for each seat', () => {
  it("waits in each seat's run for that seat's press of one button, and answers that seat", () => {
    const buttons = [{ id: 'bt1', text: 't1', icon: 'horn' }];
    const called = rule(
      'r1',
      [{ kind: 'buttonPressed', button: 'bt1', seat: 'thisSeat' }],
      [{ kind: 'hideButton', button: 'bt1', seat: 'thisSeat' }],
      { seats: [0, 2] },
    );
    expect(linesOf([called], { buttons })).toEqual(
      [0, 2].map((player) => ({
        goals: [{ opcode: 'ButtonPressed', button: 0, player }],
        results: [{ opcode: 'HideButton', button: 0, player }],
      })),
    );
  });

  it('runs one rule per seat, each on its own seat, its own group and itself', () => {
    const { script, entities } = lowered([KILLS_FOR_GOLD, rule('r2', [], [])], STORES);
    // The first seat's group keeps the document's number; the others take numbers past every group's.
    const groups = [4, 6, 7];
    expect(script.missions.slice(0, 3).map(({ goals, results }) => ({ goals, results }))).toEqual(
      [0, 1, 2].map((seat) => ({
        goals: [{ opcode: 'NumberOfHumansKilled', player: seat, amount: 3, sinceActivation: true }],
        results: [
          {
            opcode: 'AddGoodsToHouses',
            objectId: groups[seat],
            good: { ref: 'name', name: 'gold' },
            amount: 1,
          },
          { opcode: 'ActivateMission', missionIndex: seat },
        ],
      })),
    );
    expect(script.missions).toHaveLength(4);
    expect(entities.buildings.map((building) => building.missionId)).toEqual(groups);
  });

  it('gives each seat its own counter, place and tribute, and lists its objective for it alone', () => {
    const own = rule(
      'r1',
      [
        { kind: 'counterIs', counter: 'ct2', comparison: 'atLeast', value: 3 },
        { kind: 'tributePaid', tribute: 'tr1' },
      ],
      [{ kind: 'setScreenMarker', marker: 0, point: 'p1' }],
      { seats: [1, 2], objective: 't1', objectiveSeat: 'thisSeat', objectiveCounter: 'ct2' },
    );
    const { script } = lowered([own], {
      counters: [
        { id: 'ct1', start: 5 },
        { id: 'ct2', start: 1, perSeat: true },
        { id: 'ct3', start: 7 },
      ],
      tributes: [{ id: 'tr1', perSeat: true }, { id: 'tr0' }, { id: 'tr2' }],
      places: [
        { id: 'p1', kind: 'point', hx: 2, hy: 2, perSeat: true, seatNodes: [{ seat: 2, hx: 8, hy: 6 }] },
      ],
    });
    // One counter for each seat a rule runs for stands where the document's stands.
    expect(script.counters).toEqual([5, 1, 1, 7]);
    expect(
      script.missions.map(({ goals, results, descriptionPlayer, descriptionCounter }) => ({
        counter: goals[0],
        tribute: goals[1],
        point: results[0],
        descriptionPlayer,
        descriptionCounter,
      })),
    ).toEqual([
      {
        counter: { opcode: 'CounterIs', counter: 1, comparison: 'atLeast', value: 3 },
        tribute: { opcode: 'PayTribute', slot: 1 },
        point: { opcode: 'SetGuiMarker', objectId: 0, point: { hx: 2, hy: 2 }, clear: false },
        descriptionPlayer: 1,
        descriptionCounter: 1,
      },
      {
        counter: { opcode: 'CounterIs', counter: 2, comparison: 'atLeast', value: 3 },
        tribute: { opcode: 'PayTribute', slot: 3 },
        point: { opcode: 'SetGuiMarker', objectId: 0, point: { hx: 8, hy: 6 }, clear: false },
        descriptionPlayer: 2,
        descriptionCounter: 2,
      },
    ]);
  });

  it("switches on a seat's own rule from a rule for that seat, and every seat's from any other", () => {
    const own = rule('r1', [], [], { seats: [0, 2] });
    const sameSeat = rule('r2', [], [{ kind: 'switchOnRule', rule: 'r1' }], { seats: [2] });
    const otherSeat = rule('r3', [], [{ kind: 'switchOffRule', rule: 'r1' }], { seats: [1] });
    const once = rule(
      'r4',
      [],
      [
        { kind: 'switchOnRule', rule: 'r1' },
        { kind: 'switchOnRandomRules', rules: ['r4', 'r1'], count: 1 },
      ],
    );
    expect(linesOf([own, sameSeat, otherSeat, once]).map(({ results }) => results)).toEqual([
      [],
      [],
      [{ opcode: 'ActivateMission', missionIndex: 1 }],
      [
        { opcode: 'DeactivateMission', missionIndex: 0 },
        { opcode: 'DeactivateMission', missionIndex: 1 },
      ],
      [
        { opcode: 'ActivateMission', missionIndex: 0 },
        { opcode: 'ActivateMission', missionIndex: 1 },
        { opcode: 'ActivateRandomMissions', missionIndexes: [4, 0, 1], count: 1 },
      ],
    ]);
  });

  it("moves each seat's place under a number of its own and follows each seat's group", () => {
    const places = [
      { id: 'p1', kind: 'point', hx: 2, hy: 2 },
      { id: 'p2', kind: 'point', hx: 4, hy: 4, perSeat: true },
      { id: 'a1', kind: 'area', hx: 6, hy: 6, range: 2, perSeat: true, follows: 'gp1' },
    ];
    const moves = rule(
      'r1',
      [{ kind: 'groupInArea', group: 'gp1', area: 'a1' }],
      [
        { kind: 'movePlace', place: 'p2', group: 'gp1' },
        { kind: 'setScreenMarker', marker: 0, point: 'p2' },
      ],
      { seats: [0, 1, 2] },
    );
    const lines = linesOf([moves], { places, groups: [{ id: 'gp1', kind: 'people', perSeat: true }] });
    expect(lines.map(({ goals, results }) => [goals[0], results[0], results[1]])).toEqual(
      [
        { group: 1, place: 1 },
        { group: 2, place: 3 },
        { group: 3, place: 4 },
      ].map(({ group, place }) => [
        {
          opcode: 'FindPosByHumans',
          humanId: group,
          point: { hx: 6, hy: 6 },
          range: 2,
          at: [{ params: ['point'], kind: 'group', group, groupKind: 'people' }],
        },
        { opcode: 'MovePlace', place, group, groupKind: 'people' },
        {
          opcode: 'SetGuiMarker',
          objectId: 0,
          point: { hx: 4, hy: 4 },
          clear: false,
          at: [{ params: ['point'], kind: 'moved', place }],
        },
      ]),
    );
  });

  it('refuses the seat of a rule that runs once, and tributes past the slots of the game', () => {
    const reason = (rules: readonly Fields[], fields: Fields = {}): string => {
      try {
        lowered(rules, fields);
      } catch (error) {
        if (error instanceof ScriptNotLowered) return `${error.reason} ${error.where}`;
        throw error;
      }
      return 'lowered';
    };
    const kills = { kind: 'casualtyCount', seat: 'thisSeat', count: 3, tally: 'peopleKilled' };
    expect(reason([rule('r1', [kills], [])])).toBe('noSeat rules.r1.conditions.0.seat');
    expect(reason([rule('r1', [], [], { objective: 't1', objectiveSeat: 'thisSeat' })])).toBe(
      'noSeat rules.r1.objectiveSeat',
    );
    // A group each seat has one of is no group of a rule that runs once.
    expect(reason([rule('r1', [{ kind: 'groupGone', group: 'gb4' }], [])], STORES)).toBe(
      'danglingReference rules.r1.conditions.0.group (gb4)',
    );
    const held = (count: number) => Array.from({ length: count }, (_, slot) => ({ id: `tr${slot + 1}` }));
    const tributes = (plain: number) => [{ id: 'tr0', perSeat: true }, ...held(plain)];
    const forEach = [rule('r1', [], [], { seats: [0, 1, 2] })];
    const free = MISSION_TRIBUTE_SLOTS - SEATS.length;
    expect(reason(forEach, { tributes: tributes(free) })).toBe('lowered');
    expect(reason(forEach, { tributes: tributes(free + 1) })).toBe('noFreeSlot tributes.0');
    // A seat no rule runs for, no unit joins a group for and no place holds a node for takes no slot.
    expect(reason([], { tributes: tributes(free + 1) })).toBe('lowered');
  });
});

describe('tradeAgreementCount', () => {
  it('counts a trade of a group each seat has one of once for each seat that has one', () => {
    const trade = { give: { good: 'gold', amount: 2 }, take: { good: 'gold', amount: 1 } };
    const groups = [{ id: 'gb4', kind: 'buildings', perSeat: true, trades: [trade] }];
    const document = ScriptDocument.parse(scriptWithRules([], { ...STORES, groups }));
    expect(tradeAgreementCount(document)).toBe(SEATS.length);
    expect(lowerScript(document, ROWS).script.tradeAgreements).toHaveLength(SEATS.length);
  });
});

describe('createScriptLowerer, a rule for each seat', () => {
  it('lowers a change of the seats a rule runs for as a whole lowering does', () => {
    const base = ScriptDocument.parse(
      scriptWithRules([KILLS_FOR_GOLD, rule('r2', [], [{ kind: 'switchOnRule', rule: 'r1' }])], STORES),
    );
    const [folder] = base.folders;
    const [kills, after] = folder?.rules ?? [];
    if (folder === undefined || kills === undefined || after === undefined) throw new Error('two rules');
    const fewer = { ...base, folders: [{ ...folder, rules: [{ ...kills, seats: [1, 2] }, after] }] };
    const lower = createScriptLowerer();
    expect(lower(base, ROWS)).toEqual(lowerScript(base, ROWS));
    expect(lower(fewer, ROWS)).toEqual(lowerScript(fewer, ROWS));
    expect(lower(base, ROWS)).toEqual(lowerScript(base, ROWS));
  });

  it('lowers again the rules a unit moved by giving one more seat a counter of its own', () => {
    const reads = (id: string, counter: string, fields: Fields = {}) =>
      rule(id, [{ kind: 'counterIs', counter, comparison: 'atLeast', value: 1 }], [], fields);
    const fields = {
      ...STORES,
      seats: [...SEATS, { ...SEAT, seat: 3, color: 'yellow' }],
      counters: [
        { id: 'ct1', start: 0, perSeat: true },
        { id: 'ct2', start: 0 },
      ],
    };
    const rules = [reads('r1', 'ct1', { seats: [0, 1] }), reads('r2', 'ct2')];
    const base = ScriptDocument.parse(scriptWithRules(rules, fields));
    const more = ScriptDocument.parse(
      scriptWithRules(rules, { ...fields, units: [...STORES.units, store('u4', 3, 'gb4')] }),
    );
    const moved = { ...base, units: more.units };
    const lower = createScriptLowerer();
    lower(base, ROWS);
    expect(lower(moved, ROWS)).toEqual(lowerScript(moved, ROWS));
  });
});
