import { describe, expect, it } from 'vitest';
import { liftIni } from '../support/script.js';

const ai = (...lines: string[]) => `[AIData]\n${lines.join('\n')}\n`;

describe('computer seats', () => {
  it('lifts a seat program to places, names and the fixed references', () => {
    const { document, report } = liftIni(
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
      { seat: 2, disabled: true, conditions: [], tasks: [] },
      {
        seat: 3,
        switchedOff: ['military'],
        idleArea: 'a1',
        conditions: [
          { id: 'c0', kind: 'timeSinceStart', seconds: 120 },
          // A reference the game never holds is `never`.
          { id: 'c1', kind: 'combined', sticky: true, require: 'any', conditions: ['c0', 'always', 'never'] },
          {
            id: 'c2',
            kind: 'buildingInArea',
            area: 'a1',
            seat: 'others',
            enemiesOnly: true,
            houseType: 'home_level_01',
            finishedOnly: true,
          },
          { kind: 'signalRaised', signal: 'sg7', raisedAtStart: true },
        ],
        tasks: [
          { kind: 'defend', weight: 5, condition: 'never', area: 'a1', soldiers: { min: 2, max: 8 } },
          // A cap of 0 is none, and a priority of 0 a task that never runs.
          {
            kind: 'attack',
            weight: 6,
            condition: 'c1',
            area: 'a2',
            soldiers: { min: 3 },
            rally: 'p1',
            orders: 'defend',
          },
          {
            kind: 'spawnPeople',
            weight: 1,
            condition: 'c0',
            // The Byzantine wooden spearman is spawned as the dragon, as a placed one is.
            tribe: 'dragon',
            job: 'soldier_unarmed',
            point: 'p2',
            into: 'gp44',
            count: 5,
            once: true,
          },
          { kind: 'setStance', inactive: true, weight: 1, condition: 'c2', to: 4, stance: 'enemy' },
        ],
      },
    ]);
    // A `signalRaised` condition names the signal of its slot.
    expect(document.signals).toEqual([{ id: 'sg7' }]);
    expect(document.groups).toEqual([{ id: 'gp44', kind: 'people' }]);
    // The indexed switch no reader decodes is left out.
    expect(report.dropped).toEqual({ undecodedLine: 1 });
  });

  it('writes a flag only where the source sets it, and the limits a seat has', () => {
    const { document } = liftIni(
      ai(
        'HAI_Disable 1',
        'AI_UnitLimit 1 40',
        'AI_MaxUnitLimit 1 250',
        'AI_SetCondition_OnCreatureInRange 1 0 1 4 4 2 20 0 1',
        'AI_SetCondition_OnPlayerSeen 1 1 0 1 2',
        'AI_SetCondition_OnPlayerDead 1 2 0',
        'AI_SetCondition_OnNumberOfSoldiers 1 3 0 6 2',
        'AI_SetCondition_OnDiplomacyChange 1 4 0 0 2 3',
        'AI_SetCondition_OnConditionChangeDelayed 1 5 1 0 0 5',
        'AI_SetCondition_OnExternal 1 6 0',
        'AI_MainTask_CreateCreatures 1 1 0 1 8 4 4 0 2 0',
        'AI_MainTask_SelfDestroyPlayer 1 2',
        'AI_MaxUnitLimit 2 90',
      ),
    );
    expect(document.computer).toEqual([
      {
        seat: 1,
        planOnly: true,
        civilians: { target: 40, cap: 250 },
        conditions: [
          { id: 'c0', kind: 'someoneInArea', sticky: true, area: 'a1', seat: 'others', soldiersOnly: true },
          { id: 'c1', kind: 'seatMet', seer: 1, seen: 2 },
          { id: 'c2', kind: 'seatDiedOut', seat: 0 },
          { id: 'c3', kind: 'soldierCount', seat: 2, count: 6 },
          { id: 'c4', kind: 'stanceIs', from: 0, to: 2, stance: 'enemy' },
          { id: 'c5', kind: 'delayedChange', sticky: true, of: 'c0', onDeactivation: true, delaySeconds: 5 },
          { kind: 'signalRaised', signal: 'sg6' },
        ],
        tasks: [
          {
            kind: 'spawnPeople',
            weight: 1,
            condition: 'c0',
            tribe: 'viking',
            job: 'collector',
            point: 'p1',
            into: 'none',
            count: 2,
          },
          { kind: 'disband', condition: 'c2' },
        ],
      },
      { seat: 2, civilians: { cap: 90 }, conditions: [], tasks: [] },
    ]);
  });

  it('writes a soldier count asking for none as always, and one of no seat as never holding', () => {
    const lifted = liftIni(
      ai(
        'AI_SetCondition_OnNumberOfSoldiers 1 3 1 0 2',
        'AI_SetCondition_OnNumberOfSoldiers 1 4 0 0 20',
        'AI_SetCondition_OnNumberOfSoldiers 1 5 1 6 20',
      ),
    );
    expect(lifted.document.computer[0]?.conditions).toEqual([
      { id: 'c3', kind: 'always' },
      { id: 'c4', kind: 'always' },
      { id: 'c5', kind: 'combined', require: 'any', conditions: ['never'] },
    ]);
    expect(lifted.report.changed).toEqual({ heldAtOnce: 2, neverHolds: 1 });
  });

  it('keeps the first condition of a slot and the conditions a combinator reads', () => {
    const lifted = liftIni(
      ai(
        'AI_SetCondition_True 1 4',
        'AI_SetCondition_OnTime 1 4 9',
        'AI_SetCondition_OnConditions 1 5 0 3 4 6 7',
        'AI_SetCondition_OnConditions 1 6 0 9 4',
      ),
    );
    expect(lifted.document.computer[0]?.conditions).toEqual([
      { id: 'c4', kind: 'always' },
      { id: 'c5', kind: 'combined', require: 'not', conditions: ['c4'] },
      { id: 'c6', kind: 'combined', require: 'any', conditions: ['never'] },
    ]);
    expect(lifted.report.dropped).toEqual({ repeatedConditionSlot: 1 });
    expect(lifted.report.changed).toEqual({ surplusConditionSlots: 1, neverHolds: 1 });
  });

  it('names a condition by its slot, and a slot no condition holds as never', () => {
    const lifted = liftIni(
      ai(
        'AI_SetCondition_True 1 42',
        'AI_SetCondition_OnExternal 1 5 0',
        'AI_SetCondition_OnConditions 1 7 0 2 42 5 3',
        'AI_SetCondition_OnHouseInRange 1 3 0 4 4 2 0 0 0 0',
        'AI_MainTask_SelfDestroyPlayer 1 5',
        'AI_MainTask_SelfDestroyPlayer 1 8',
      ),
    );
    expect(lifted.document.computer[0]).toEqual({
      seat: 1,
      conditions: [
        { id: 'c42', kind: 'always' },
        { kind: 'signalRaised', signal: 'sg5' },
        { id: 'c7', kind: 'combined', require: 'any', conditions: ['c42', 'sg5', 'c3'] },
        // House type 0 takes any building.
        { id: 'c3', kind: 'buildingInArea', area: 'a1', seat: 0 },
      ],
      tasks: [
        { kind: 'disband', condition: 'sg5' },
        { kind: 'disband', condition: 'never' },
      ],
    });
    expect(lifted.report.changed).toEqual({ neverHolds: 1 });
  });

  it('reads a condition lost on lifting as never, and loses a delay that counts from one', () => {
    const lifted = liftIni(
      ai(
        'AI_SetCondition_OnPlayerDead 1 0 33',
        'AI_SetCondition_OnConditionChangeDelayed 1 1 0 0 1 5',
        'AI_SetCondition_OnConditionChangeDelayed 1 2 0 1 1 5',
        'AI_SetCondition_OnConditionChangeDelayed 1 3 0 9 1 5',
        'AI_SetCondition_OnConditions 1 4 0 2 0 2',
        'AI_MainTask_SelfDestroyPlayer 1 1',
      ),
    );
    expect(lifted.document.computer[0]).toEqual({
      seat: 1,
      conditions: [{ id: 'c4', kind: 'combined', require: 'any', conditions: ['never', 'never'] }],
      tasks: [{ kind: 'disband', condition: 'never' }],
    });
    // The lost seat line, the two delays counting from it and the one counting from no condition.
    expect(lifted.report.lost).toEqual({ valueOutOfRange: 4 });
    expect(lifted.report.changed).toEqual({ neverHolds: 2 });
  });

  it('leaves out a row the typed form cannot hold and counts it as lost, by its reason', () => {
    const lifted = liftIni(
      ai(
        'AI_Disable 1',
        'AI_SetCondition_OnPlayerDead 1 0 33',
        'AI_SetCondition_OnDiplomacyChange 1 1 0 0 2 9',
        'AI_SetCondition_OnHouseInRange 1 2 0 4 4 2 0 0 999 0',
        'AI_MainTask_Attack 1 1 0 4 4 2 0 0 4 4 9',
        // A unit the content plays as another, whose tribe it lacks: the change of form is not counted.
        'AI_MainTask_CreateCreatures 1 1 0 77 31 4 4 0 1 0',
        'AI_UnitLimit 1 -4',
        'AI_SetCondition_OnTime 1 9 3',
        'AI_SetCondition_OnExternal 1 3 0',
        'AI_SetCondition_OnExternal 1 3 1',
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
        disabled: true,
        conditions: [
          { id: 'c9', kind: 'timeSinceStart', seconds: 180 },
          { kind: 'signalRaised', signal: 'sg3' },
        ],
        tasks: [],
      },
    ]);
    // A lost row leaves no place behind.
    expect(lifted.document.places).toEqual([]);
    expect(lifted.report.lost).toEqual({
      valueOutOfRange: 4,
      nameWithoutRecord: 2,
      // The second `OnExternal` line of slot 3, whose raised flag the game reads.
      externalOfRepeatedSlot: 1,
      // The whole program of seat 40.
      seatPastSeats: 1,
    });
    expect(lifted.report.dropped).toEqual({ undecodedLine: 2 });
    expect(lifted.report.changed).toEqual({});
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
    { id: 'c0', kind: 'timerCycle', delaySeconds: 0, onSeconds: 100, offSeconds: 533 },
    { id: 'c1', kind: 'delayedChange', of: 'c0', delaySeconds: 30 },
  ]);
  // The limit the format leaves out by default is no field.
  expect(lifted.document.computer[0]?.civilians).toBeUndefined();
  expect(lifted.report.changed).toEqual({ roundedTime: 1 });
});
