import { describe, expect, it } from 'vitest';
import { liftWarnings, type RawLineReason } from '../../src/script/report.js';
import { NEVER_SECONDS } from '../../src/script/rules.js';
import { liftIni, ruleOf } from '../support/script.js';

/** The rules of the lifted document, in run order. */
const rulesOf = (ini: string) => liftIni(ini).document.folders.flatMap((folder) => folder.rules);

describe('typed lines', () => {
  it('stores a line as the fields of its opcode, naming places and groups by id', () => {
    const { document } = liftIni(
      ruleOf(
        'goal "FindPosByHumans" 200 12 8 10',
        'goal "FindPosByHumans" 200 12 8 10',
        'result "SetHumanX" 3 "viking" "soldier_sword_short" 6 4 201 0 8',
      ),
    );
    const [rule] = document.folders[0]?.rules ?? [];
    // The same node and range make one area, the same number one group.
    expect(rule?.conditions).toEqual([
      { op: 'FindPosByHumans', people: 'g1', area: 'a1' },
      { op: 'FindPosByHumans', people: 'g1', area: 'a1' },
    ]);
    expect(rule?.actions).toEqual([
      {
        op: 'SetHumanX',
        player: 3,
        tribe: 'viking',
        job: 'soldier_sword_short',
        point: 'p1',
        people: 'g2',
        behaviour: 0,
        amount: 8,
      },
    ]);
    expect(document.places).toEqual([
      { id: 'a1', kind: 'area', hx: 12, hy: 8, range: 10 },
      { id: 'p1', kind: 'point', hx: 6, hy: 4 },
    ]);
    expect(document.groups).toEqual([
      { id: 'g1', kind: 'people', number: 200 },
      { id: 'g2', kind: 'people', number: 201 },
    ]);
  });

  it('writes the named forms of a group, an area and player 20, and the slug of a numeric name', () => {
    const [rule] = rulesOf(
      ruleOf(
        'goal "BuildHumans" 0 "collector" 3 12345',
        'goal "GoodsGlobal" 0 2 50',
        'result "ExploreArea" 0 0 14 6',
        'result "SetAnimal" 20 "cattle" "collector" 5 5 0 0',
        'result "InfoShowString" 20 1 7',
      ),
    );
    expect(rule?.conditions).toEqual([
      { op: 'BuildHumans', player: 0, job: 'collector', amount: 3, people: 'keep' },
      { op: 'GoodsGlobal', player: 0, good: 'stone', amount: 50 },
    ]);
    expect(rule?.actions).toEqual([
      { op: 'ExploreArea', player: 0, area: 'wholeMap' },
      {
        op: 'SetAnimal',
        player: 'wild',
        tribe: 'cattle',
        job: 'collector',
        point: 'p1',
        animals: 'untagged',
        behaviour: 0,
      },
      { op: 'InfoShowString', player: 'every', line: 1, text: 't7' },
    ]);
  });

  it('stores a spawned unit the content plays as another, and a retired trade as its replacement', () => {
    const lifted = liftIni(
      ruleOf(
        'result "SetHuman" 1 "byzantine" "soldier_spear_wooden" 4 4 0 0',
        'result "SetHuman" 1 "viking" "soldier_saber_short" 4 4 0 0',
        'result "SetHuman" 1 "viking" 36 4 4 0 0',
        'goal "BuildHumans" 1 "soldier_spear_wooden" 1 0',
      ),
    );
    const [rule] = lifted.document.folders[0]?.rules ?? [];
    expect(rule?.actions.map((line) => (line.op === 'SetHuman' ? [line.tribe, line.job] : line))).toEqual([
      ['dragon', 'soldier_unarmed'],
      ['viking', 'soldier_sword_short'],
      ['viking', 'soldier_sword_short'],
    ]);
    // Only a spawn moves: a trade named anywhere else keeps meaning that trade.
    expect(rule?.conditions).toEqual([
      { op: 'BuildHumans', player: 1, job: 'soldier_spear_wooden', amount: 1, people: 'untagged' },
    ]);
    expect(lifted.report.changed).toEqual({ legacyUnit: 1 });
  });

  it('types a name only as a slug that leads back to the record it names', () => {
    const lifted = liftIni(ruleOf('goal "BuildVehicles" 0 "oxcart" 1 0', 'goal "BuildVehicles" 0 6 1 0'));
    // The slug `oxcart` names the cart of type 2, so the cart of type 6 has no slug to be stored by.
    expect(lifted.document.folders[0]?.rules[0]?.conditions).toEqual([
      { op: 'BuildVehicles', player: 0, vehicleType: 'oxcart', amount: 1, vehicles: 'untagged' },
      { op: 'raw', tokens: ['BuildVehicles', '0', '6', '1', '0'] },
    ]);
    expect(lifted.report.rawLines).toEqual({ nameUnresolved: 1 });
  });

  it('reads missing tokens as 0 and drops surplus ones, as the game decodes the line', () => {
    const lifted = liftIni(ruleOf('goal "TimeGone"', 'goal "TimeGone" 30 99'));
    expect(lifted.document.folders[0]?.rules[0]?.conditions).toEqual([
      { op: 'TimeGone', seconds: 0 },
      { op: 'TimeGone', seconds: 30 },
    ]);
    expect(lifted.report.changed).toEqual({ tokenCount: 2 });
  });

  it('gives a number only rules name an animals group unless a building slot reads it', () => {
    const { document } = liftIni(
      ruleOf('goal "AnimalsDied" 7', 'goal "AnimalsDied" 8', 'goal "HousesDied" 8', 'goal "HousesDied" 9'),
    );
    expect(document.groups.map(({ kind, number }) => [number, kind])).toEqual([
      [7, 'animals'],
      [8, 'buildings'],
      [9, 'buildings'],
    ]);
  });
});

describe('raw lines', () => {
  const RAW: readonly (readonly [RawLineReason, string, readonly string[]])[] = [
    [
      'unknownOpcode',
      'result "SetLandspace" 4 6 "tree pine" 1',
      ['SetLandspace', '4', '6', 'tree pine', '1'],
    ],
    // A result of our own is no original line: an original script naming it reads it as unknown.
    ['unknownOpcode', 'result "EquipHumans" 5 "mead"', ['EquipHumans', '5', 'mead']],
    [
      'nameUnresolved',
      'goal "BuildHumans" 0 "no such job" 1 0',
      ['BuildHumans', '0', 'no such job', '1', '0'],
    ],
    ['nameUnresolved', 'goal "GoodsGlobal" 0 999 1', ['GoodsGlobal', '0', '999', '1']],
    [
      'nameUnresolved',
      'result "SetHouse" 0 "viking home" 7 1 4 4 0',
      ['SetHouse', '0', 'viking home', '7', '1', '4', '4', '0'],
    ],
    ['playerNotASeat', 'goal "PlayerDied" 17', ['PlayerDied', '17']],
    ['ruleOutOfScript', 'goal "CheckMission" 1', ['CheckMission', '1']],
    [
      'stanceUnreadable',
      'result "SetDiplomacy" 0 1 #DIPLOMACY_STATE_FRIEND',
      ['SetDiplomacy', '0', '1', '#DIPLOMACY_STATE_FRIEND'],
    ],
    ['valueOutOfRange', 'goal "TimeGone" -5', ['TimeGone', '-5']],
    ['valueOutOfRange', 'goal "TimeGone" 99999999999999999999', ['TimeGone', '99999999999999999999']],
    ['valueOutOfRange', 'goal "PayTribute" 40', ['PayTribute', '40']],
    ['valueOutOfRange', 'result "SetExternalFlag" 0 100 1', ['SetExternalFlag', '0', '100', '1']],
    ['valueOutOfRange', 'goal "FindPosByHumans" -3 4 4 2', ['FindPosByHumans', '-3', '4', '4', '2']],
  ];

  it.each(RAW)('keeps a line raw for %s: %s', (reason, line, tokens) => {
    const lifted = liftIni(ruleOf(line));
    const [rule] = lifted.document.folders[0]?.rules ?? [];
    expect([...(rule?.conditions ?? []), ...(rule?.actions ?? [])]).toEqual([{ op: 'raw', tokens }]);
    expect(lifted.report.rawLines).toEqual({ [reason]: 1 });
    // A raw line names nothing, so it leaves no place, group, signal or tribute behind.
    const { places, groups, signals, tributes } = lifted.document;
    expect([places, groups, signals, tributes]).toEqual([[], [], [], []]);
  });

  it('names the settler of a spawn line kept raw as the content plays it', () => {
    const lifted = liftIni(
      ruleOf(
        'result "SetHumanX" 77 "Byzantine" "soldier_spear_wooden" 6 4 201 0 8',
        'result "SetHumanX" 77 "viking" 31 6 4 201 0 8',
      ),
    );
    expect(lifted.document.folders[0]?.rules[0]?.actions).toEqual([
      { op: 'raw', tokens: ['SetHumanX', '77', 'dragon', 'soldier_unarmed', '6', '4', '201', '0', '8'] },
      { op: 'raw', tokens: ['SetHumanX', '77', 'viking', '31', '6', '4', '201', '0', '8'] },
    ]);
    expect(lifted.report.changed).toEqual({ legacyUnit: 1 });
  });

  it('keeps a building slot raw where its number is an animals group of placed animals', () => {
    const lifted = liftIni(
      `[StaticObjects]\nsetanimal 20 "cattle" "adult" 4 4 5 0\n${ruleOf('goal "HousesDied" 5', 'goal "AnimalsDied" 5')}`,
    );
    expect(lifted.document.folders[0]?.rules[0]?.conditions).toEqual([
      { op: 'raw', tokens: ['HousesDied', '5'] },
      { op: 'AnimalsDied', animals: 'g1' },
    ]);
    expect(lifted.report.rawLines).toEqual({ groupOfOtherKind: 1 });
  });
});

describe('rules', () => {
  it('numbers rules by their place and turns a closing self-activation into repeat', () => {
    const rules = rulesOf(
      `${ruleOf('goal "TimeGone" 60', 'result "ActivateMission" 1', 'result "ActivateMission" 0')}` +
        '[MissionData]\nactive 1\nvisible 1\nsuccessfullif 2\ndescription 4\n' +
        'result "ActivateMission" 1\nresult "MissionWon" 0\natak 3\n',
    );
    expect(rules).toEqual([
      {
        id: 'r0',
        label: 'rule',
        active: false,
        visible: false,
        require: 'all',
        conditions: [{ op: 'TimeGone', seconds: 60 }],
        actions: [{ op: 'ActivateMission', rule: 'r1' }],
        repeat: true,
      },
      {
        id: 'r1',
        active: true,
        visible: true,
        goalText: 't4',
        require: 'half',
        conditions: [],
        // A self-activation that is not the last action stays a line.
        actions: [
          { op: 'ActivateMission', rule: 'r1' },
          { op: 'MissionWon', player: 0 },
        ],
        unparsed: [{ key: 'atak', values: ['3'] }],
      },
    ]);
  });

  it('keeps a header the rule cannot hold in its unparsed lines', () => {
    const long = 'x'.repeat(300);
    const lifted = liftIni(`[MissionData]\ndebuginfo "${long}"\ndescription -7\n`);
    expect(lifted.document.folders[0]?.rules).toEqual([
      {
        id: 'r0',
        active: false,
        visible: false,
        require: 'all',
        conditions: [],
        actions: [],
        unparsed: [
          { key: 'debuginfo', values: [long] },
          { key: 'description', values: ['-7'] },
        ],
      },
    ]);
    expect(lifted.report.unparsed).toEqual({ labelTooLong: 1, ruleHeaderOutOfRange: 1 });
  });

  it('stores a rule the game holds for no count as one that needs a time no match reaches', () => {
    const lifted = liftIni(
      '[MissionData]\nactive 1\nvisible 1\ndescription 4\nsuccessfullif 9\n' +
        'goal "BuildHumans" 0 "collector" 3 7\nresult "MissionWon" 0\n',
    );
    // What the next package lowers: every condition and the time, under `all`, so the rule's goals
    // are still evaluated, it lists its goal text, and a probe of it answers false.
    expect(lifted.document.folders[0]?.rules).toEqual([
      {
        id: 'r0',
        active: true,
        visible: true,
        goalText: 't4',
        require: 'all',
        conditions: [
          { op: 'BuildHumans', player: 0, job: 'collector', amount: 3, people: 'g1' },
          { op: 'TimeGone', seconds: NEVER_SECONDS },
        ],
        actions: [{ op: 'MissionWon', player: 0 }],
        unparsed: [{ key: 'successfullif', values: ['9'] }],
      },
    ]);
    expect(lifted.report.changed).toEqual({ ruleNeverHolds: 1 });
    expect(liftWarnings(lifted.report)).toEqual(['script rows changed: ruleNeverHolds 1']);
  });
});
