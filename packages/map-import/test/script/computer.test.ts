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
        'AI_MainTask_Attack 3 6 1 20 22 4 3 9 14 15 2',
        'AI_MainTask_CreateCreatures 3 1 0 3 31 16 17 44 5 1',
        'AI_MainTask_ChangeDiplomacy 3 1 2 4 3',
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
          { slot: 0, kind: 'onTime', ticks: 1440 },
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
          { slot: 7, kind: 'onExternal', raised: true },
        ],
        tasks: [
          { kind: 'defend', priority: 5, condition: 'never', area: 'a1', min: 2, max: 8 },
          {
            kind: 'attack',
            priority: 6,
            condition: 1,
            area: 'a2',
            min: 3,
            max: 9,
            rally: 'p1',
            stance: 'defend',
          },
          {
            kind: 'createCreatures',
            priority: 1,
            condition: 0,
            // The Byzantine wooden spearman is spawned as the dragon, as a placed one is.
            tribe: 'dragon',
            job: 'soldier_unarmed',
            point: 'p2',
            group: 'g1',
            count: 5,
            once: true,
          },
          { kind: 'changeDiplomacy', priority: 1, condition: 2, player: 4, stance: 'enemy' },
        ],
        unparsed: [{ key: 'HAI_DisableHouseBuild', values: ['3', '2'] }],
      },
    ]);
    // An `onExternal` condition receives the signal of its slot.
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

  it('leaves out a row whose value no stored field holds, and keeps a line of no seat with the script', () => {
    const lifted = liftIni(
      ai(
        'AI_Disable 1',
        'AI_SetCondition_OnPlayerDead 1 0 33',
        'AI_SetCondition_OnDiplomacyChange 1 1 0 0 2 9',
        'AI_SetCondition_OnHouseInRange 1 2 0 4 4 2 0 0 999 0',
        'AI_MainTask_Attack 1 1 0 4 4 2 0 0 4 4 9',
        'AI_MainTask_CreateCreatures 1 1 0 77 31 4 4 0 1 0',
        'AI_Disable 40',
        'HAI_Disable x',
        'AI_NoSuchLine 9 1',
      ),
    );
    expect(lifted.document.computer).toMatchObject([{ seat: 1, conditions: [], tasks: [] }]);
    expect(lifted.document.places).toEqual([]);
    expect(lifted.document.unparsed).toEqual([
      { section: 'aidata', key: 'HAI_Disable', values: ['x'] },
      { section: 'aidata', key: 'AI_NoSuchLine', values: ['9', '1'] },
    ]);
    expect(lifted.report.dropped).toEqual({ computerRowOutOfRange: 5, computerSeatPastSeats: 1 });
  });
});
