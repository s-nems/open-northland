import { describe, expect, it } from 'vitest';
import { liftIni } from '../support/script.js';

const ai = (...lines: string[]) => `[AIData]\n${lines.join('\n')}\n`;

describe('computer seats', () => {
  it('lifts a seat program to places, names and the fixed references', () => {
    const { document } = liftIni(
      ai(
        'AI_Disable 2',
        'HAI_DisableMilitary 3',
        'AI_UnitLimit 3 80',
        'AI_MaxUnitLimit 3 0',
        'AI_SoldiersDefaultPosition 3 10 12 6',
        'AI_SetCondition_OnTime 3 0 2',
        'AI_SetCondition_OnConditions 3 1 1 2 0 100000 250',
        'AI_SetCondition_OnHouseInRange 3 2 0 10 12 6 20 1 3 1',
        'AI_SetCondition_OnExternal 3 7 1',
        'AI_MainTask_Defend 3 5 100001 10 12 6 2 8',
        'AI_MainTask_Attack 3 6 1 20 22 4 3 0 14 15 2',
        'AI_MainTask_CreateCreatures 3 1 0 3 31 16 17 44 5 1',
        'AI_MainTask_ChangeDiplomacy 3 0 2 4 3',
        'HAI_DisableHouseBuild 3 2',
      ),
    );
    expect(document.computer).toEqual([
      {
        seat: 2,
        allDisabled: true,
        computerDisabled: false,
        disabledModules: [],
        conditions: [],
        tasks: [],
        unparsed: [],
      },
      {
        seat: 3,
        allDisabled: false,
        computerDisabled: false,
        disabledModules: ['military'],
        defaultPosition: 'a1',
        conditions: [
          { slot: 0, kind: 'onTime', seconds: 120 },
          // A reference the game never holds is `never`.
          { slot: 1, kind: 'onConditions', sticky: true, mode: 'any', slots: [0, 'always', 'never'] },
          {
            slot: 2,
            kind: 'onHouseInRange',
            sticky: false,
            area: 'a1',
            player: 'any',
            enemiesOnly: true,
            houseType: 'home_level_01',
            finishedOnly: true,
          },
          { kind: 'onExternal', signal: 'sg7', raised: true },
        ],
        tasks: [
          { kind: 'defend', weight: 5, condition: 'never', area: 'a1', min: 2, max: 8 },
          // A cap of 0 is none, and a priority of 0 a task that never runs.
          { kind: 'attack', weight: 6, condition: 1, area: 'a2', min: 3, rally: 'p1', stance: 'defend' },
          {
            kind: 'createCreatures',
            weight: 1,
            condition: 0,
            // The Byzantine wooden spearman is spawned as the dragon, as a placed one is.
            tribe: 'dragon',
            job: 'soldier_unarmed',
            point: 'p2',
            group: 'g1',
            count: 5,
            once: true,
          },
          {
            kind: 'changeDiplomacy',
            inactive: true,
            weight: 1,
            condition: 2,
            player: 4,
            stance: 'enemy',
          },
        ],
        unparsed: [{ key: 'HAI_DisableHouseBuild', values: ['3', '2'] }],
      },
    ]);
    // An `onExternal` condition names the signal of its slot.
    expect(document.signals).toEqual([{ id: 'sg7', slot: 7 }]);
    expect(document.groups).toEqual([{ id: 'g1', kind: 'people', number: 44 }]);
  });

  it('keeps the first condition of a slot and the slots a combinator reads', () => {
    const lifted = liftIni(
      ai(
        'AI_SetCondition_True 1 4',
        'AI_SetCondition_OnTime 1 4 9',
        'AI_SetCondition_OnConditions 1 5 0 3 4 6 7',
        'AI_SetCondition_OnConditions 1 6 0 9 4',
      ),
    );
    expect(lifted.document.computer[0]?.conditions).toEqual([
      { slot: 4, kind: 'true' },
      { slot: 5, kind: 'onConditions', sticky: false, mode: 'not', slots: [4] },
      { slot: 6, kind: 'onConditions', sticky: false, mode: 'never', slots: [4] },
    ]);
    expect(lifted.report.dropped).toEqual({ repeatedConditionSlot: 1 });
    expect(lifted.report.changed).toEqual({ surplusConditionSlots: 1, neverHolds: 1 });
  });

  it('keeps a row the typed form cannot hold as the line the original reads, since the game runs it', () => {
    const lifted = liftIni(
      ai(
        'AI_Disable 1',
        'AI_SetCondition_OnPlayerDead 1 0 33',
        'AI_SetCondition_OnDiplomacyChange 1 1 0 0 2 9',
        'AI_SetCondition_OnHouseInRange 1 2 0 4 4 2 0 0 999 0',
        'AI_MainTask_Attack 1 1 0 4 4 2 0 0 4 4 9',
        'AI_MainTask_CreateCreatures 1 1 0 77 31 4 4 0 1 0',
        'AI_UnitLimit 1 -4',
        'AI_SetCondition_OnTime 1 9 3',
        'AI_Disable 40',
        'AI_SetCondition_OnConditionChangeDelayed 40 2 1 0 1 5',
        'AI_MainTask_SelfDestroyPlayer 40 100000',
        'HAI_Disable x',
        'AI_NoSuchLine 9 1',
      ),
    );
    expect(lifted.document.computer).toEqual([
      {
        seat: 1,
        allDisabled: true,
        computerDisabled: false,
        disabledModules: [],
        conditions: [{ slot: 9, kind: 'onTime', seconds: 180 }],
        tasks: [],
        unparsed: [
          { key: 'AI_SetCondition_OnPlayerDead', values: ['1', '0', '33'] },
          { key: 'AI_SetCondition_OnDiplomacyChange', values: ['1', '1', '0', '0', '2', '9'] },
          {
            key: 'AI_SetCondition_OnHouseInRange',
            values: ['1', '2', '0', '4', '4', '2', '0', '0', '999', '0'],
          },
          {
            key: 'AI_MainTask_Attack',
            values: ['1', '1', '0', '4', '4', '2', '0', '0', '4', '4', '9'],
            at: 0,
          },
          {
            key: 'AI_MainTask_CreateCreatures',
            values: ['1', '1', '0', '77', '31', '4', '4', '0', '1', '0'],
            at: 0,
          },
          { key: 'AI_UnitLimit', values: ['1', '-4'] },
        ],
      },
    ]);
    // A refused row leaves no place behind, and the program of a seat past 15 stays whole.
    expect(lifted.document.places).toEqual([]);
    expect(lifted.document.unparsed).toEqual([
      { section: 'aidata', key: 'AI_Disable', values: ['40'] },
      {
        section: 'aidata',
        key: 'AI_SetCondition_OnConditionChangeDelayed',
        values: ['40', '2', '1', '0', '1', '5'],
      },
      { section: 'aidata', key: 'AI_MainTask_SelfDestroyPlayer', values: ['40', '100000'] },
      { section: 'aidata', key: 'HAI_Disable', values: ['x'] },
      { section: 'aidata', key: 'AI_NoSuchLine', values: ['9', '1'] },
    ]);
    expect(lifted.report.dropped).toEqual({});
    expect(lifted.report.unparsed).toEqual({
      valueOutOfRange: 4,
      nameWithoutRecord: 2,
      seatPastSeats: 3,
      undecodedLine: 2,
    });
  });
});

it('stores times in seconds, a time between two seconds as the nearer one', () => {
  const lifted = liftIni(
    ai(
      'AI_Disable 1',
      'AI_SetCondition_OnTimer 1 0 0 1200 6400',
      'AI_SetCondition_OnConditionChangeDelayed 1 1 0 0 1 30',
      'AI_UnitLimit 1 80',
    ),
  );
  expect(lifted.document.computer[0]?.conditions).toEqual([
    { slot: 0, kind: 'onTimer', delaySeconds: 0, activeSeconds: 100, inactiveSeconds: 533 },
    {
      slot: 1,
      kind: 'onConditionChangeDelayed',
      sticky: false,
      source: 0,
      onActivation: true,
      delaySeconds: 30,
    },
  ]);
  // The limit the format leaves out by default is no field.
  expect(lifted.document.computer[0]?.unitLimit).toBeUndefined();
  expect(lifted.report.changed).toEqual({ roundedTime: 1 });
});

it('counts the changes of a row kept as its line only as the line holds them', () => {
  // The spawned unit is one the content plays as another, and its group number no group holds: the
  // line names the unit as played, and the row's other changes of form do not count.
  const lifted = liftIni(ai('AI_Disable 3', 'AI_MainTask_CreateCreatures 3 1 250 3 31 16 17 4294967296 5 1'));
  expect(lifted.document.computer[0]?.tasks).toEqual([]);
  expect(lifted.document.computer[0]?.unparsed).toHaveLength(1);
  expect(lifted.report.changed).toEqual({ legacyUnit: 1 });
});

describe('kept computer lines', () => {
  it('keeps a task with its place among the tasks, a created creature as the game plays it', () => {
    const lifted = liftIni(
      ai(
        'AI_MainTask_SelfDestroyPlayer 1 100000',
        // The group number is past what a group holds, so the dragon's line is kept.
        'AI_MainTask_CreateCreatures 1 1 100000 3 31 4 4 4294967296 1 0',
        'AI_MainTask_SelfDestroyPlayer 1 100001',
      ),
    );
    expect(lifted.document.computer[0]?.tasks).toHaveLength(2);
    expect(lifted.document.computer[0]?.unparsed).toEqual([
      {
        key: 'AI_MainTask_CreateCreatures',
        values: ['1', '1', '100000', '42', '30', '4', '4', '4294967296', '1', '0'],
        at: 1,
      },
    ]);
  });

  it('keeps a second OnExternal line of a slot, whose raised flag the game reads', () => {
    const lifted = liftIni(ai('AI_SetCondition_OnExternal 1 3 0', 'AI_SetCondition_OnExternal 1 3 1'));
    expect(lifted.document.computer[0]?.conditions).toEqual([
      { kind: 'onExternal', signal: 'sg3', raised: false },
    ]);
    expect(lifted.document.computer[0]?.unparsed).toEqual([
      { key: 'AI_SetCondition_OnExternal', values: ['1', '3', '1'] },
    ]);
    expect(lifted.report.unparsed).toEqual({ externalOfRepeatedSlot: 1 });
  });
});
