import {
  type BuildingIdentity,
  decodeOriginalGoal,
  type LoweredRule,
  type MissionResult,
} from '@open-northland/data';
import { SUCCESSFUL_IF } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { type AuthoredWorldRows, resolveMissionScript } from '../../../src/game/world/index.js';
import { runResult } from '../../support/lowered-script.js';

/**
 * The map-script join: the goals and results of the lowered rules get every content name as a numeric
 * typeId, so nothing past this point joins against `ir.json` by name. A rule's lines are written here
 * as an original script writes them, which reads the same goals and results.
 */

const ROWS: AuthoredWorldRows = {
  // The same typeId under two civilizations and two levels, the shape the shipped house table has.
  buildingBobs: [
    { editName: 'viking home', level: 0, typeId: 12, tribeId: 1 },
    { editName: 'viking home', level: 1, typeId: 13, tribeId: 1 },
    { editName: 'frank home', level: 0, typeId: 12, tribeId: 2 },
  ],
  buildings: [
    { typeId: 12, id: 'home', kind: 'home' },
    { typeId: 13, id: 'home_large', kind: 'home' },
  ],
  buildingSets: [
    { id: 'viking', nation: 1 },
    { id: 'frank', nation: 2 },
  ],
  buildingLooks: [
    { set: 'viking', typeId: 12, record: { tribeId: 1, editName: 'viking home' }, stageLevels: [0] },
    { set: 'viking', typeId: 13, record: { tribeId: 1, editName: 'viking home' }, stageLevels: [1] },
    { set: 'frank', typeId: 12, record: { tribeId: 2, editName: 'frank home' }, stageLevels: [0] },
  ],
  jobs: [{ typeId: 7, id: 'builder', name: 'builder' }],
  tribes: [
    { typeId: 1, id: 'viking' },
    { typeId: 10, id: 'bear', name: 'brown bears' },
  ],
  animals: [{ tribeType: 10, hitpointsAdult: 15000 }],
  goods: [{ typeId: 4, id: 'wheat', name: 'wheat' }],
  vehicles: [{ typeId: 3, id: 'oxcart', name: 'ox cart' }],
  landscapeGfx: [{ index: 72, editName: 'mist effect' }],
};

/** A `SetHouse` line as lowering leaves it: the look, and the record level its stage stands at. */
function setHouse(player: number, look: BuildingIdentity, level: number): MissionResult {
  return {
    opcode: 'SetHouse',
    player,
    houseName: { ref: 'look', ...look },
    level,
    built: false,
    point: { hx: 30, hy: 40 },
    objectId: 9,
  };
}

function mission(lines: Partial<LoweredRule>): LoweredRule {
  return { goals: [], results: [], other: [], ...lines };
}

function goalsOf(...values: string[][]): LoweredRule[] {
  return [mission({ goals: values.map((v) => decodeOriginalGoal({ key: 'goal', values: v })) })];
}

function resultsOf(...values: string[][]): LoweredRule[] {
  return [mission({ results: values.map((v) => runResult({ key: 'result', values: v })) })];
}

describe('resolveMissionScript', () => {
  it('keeps the mission header flags the loader defaults', () => {
    const { script } = resolveMissionScript(
      [mission({ active: true, visible: true, successfullIf: 2 }), mission({})],
      ROWS,
    );
    expect(script.missions).toEqual([
      { successfullIf: 2, active: true, visible: true, goals: [], results: [] },
      { successfullIf: SUCCESSFUL_IF.all, active: false, visible: false, goals: [], results: [] },
    ]);
  });

  it('resolves a landscape EditName to its graphic index and reports missing names', () => {
    const { script, unresolvedNames } = resolveMissionScript(
      resultsOf(
        ['SetLandscape', '10', '20', ' MIST EFFECT ', '3', '1'],
        ['SetLandscape', '10', '20', 'missing effect', '1', '0'],
      ),
      ROWS,
    );
    expect(script.missions[0]?.results).toEqual([
      { opcode: 'SetLandscape', point: { hx: 10, hy: 20 }, landscape: 72, level: 3, flag: true },
      { opcode: 'SetLandscape', point: { hx: 10, hy: 20 }, landscape: -1, level: 1, flag: false },
    ]);
    expect(unresolvedNames).toEqual(['missing effect']);
  });

  it('resolves every name kind to its content typeId', () => {
    const { script, unresolvedNames } = resolveMissionScript(
      resultsOf(
        ['SetHuman', '3', 'viking', 'builder', '10', '20', '105', '0'],
        ['SetVehicle', '1', 'viking', 'ox cart', '5', '6', '7', '1'],
        ['AddGoodsToHouses', '900', 'wheat', '40'],
        ['EnableHouse', '0', 'viking', 'viking home'],
      ),
      ROWS,
    );
    expect(unresolvedNames).toEqual([]);
    expect(script.missions[0]?.results).toEqual([
      {
        opcode: 'SetHuman',
        player: 3,
        tribe: 1,
        job: 7,
        point: { hx: 10, hy: 20 },
        humanId: 105,
        behaviour: 0,
      },
      {
        opcode: 'SetVehicle',
        player: 1,
        tribe: 1,
        vehicleType: 3,
        point: { hx: 5, hy: 6 },
        vehicleId: 7,
        withCaptain: true,
      },
      { opcode: 'AddGoodsToHouses', objectId: 900, good: 4, amount: 40 },
      { opcode: 'EnableHouse', player: 0, tribe: 1, houseType: 12 },
    ]);
  });

  it('resolves the look a lowered line names to its house type and the tribe of its record', () => {
    const { script, unresolvedNames } = resolveMissionScript(
      [
        mission({
          results: [
            setHouse(1, { houseType: 'home_large', set: 'viking' }, 1),
            setHouse(2, { houseType: 'home', set: 'frank' }, 0),
          ],
        }),
      ],
      ROWS,
    );
    expect(unresolvedNames).toEqual([]);
    // The second line takes the same type's other civilization: one typeId belongs to both.
    expect(script.missions[0]?.results).toEqual([
      { ...setHouse(1, { houseType: 'home_large', set: 'viking' }, 1), houseName: { typeId: 13, tribe: 1 } },
      { ...setHouse(2, { houseType: 'home', set: 'frank' }, 0), houseName: { typeId: 12, tribe: 2 } },
    ]);
  });

  it('counts a look the content lacks, and a house name, which no lowered line holds', () => {
    const { script, unresolvedNames } = resolveMissionScript(
      [
        mission({ results: [setHouse(1, { houseType: 'home', set: 'viking', stage: 4 }, 4)] }),
        ...resultsOf(['SetHouse', '1', 'viking home', '0', '0', '30', '40', '9']),
      ],
      ROWS,
    );
    expect(unresolvedNames).toEqual(['viking home', 'viking/home @ 4']);
    for (const rule of script.missions)
      expect(rule.results[0]).toMatchObject({ houseName: { typeId: -1, tribe: -1 } });
  });

  it('reads an animal species through the same tribe field', () => {
    const { script, unresolvedNames } = resolveMissionScript(
      goalsOf(['CheckNumberOfWildAnimals', 'brown bears', '3']),
      ROWS,
    );
    expect(unresolvedNames).toEqual([]);
    expect(script.missions[0]?.goals).toEqual([{ opcode: 'CheckNumberOfWildAnimals', tribe: 10, amount: 3 }]);
  });

  it('passes through the bare id a script writes where a name belongs', () => {
    const { script, unresolvedNames } = resolveMissionScript(
      resultsOf(['EnableHouse', '0', 'viking', '41']),
      ROWS,
    );
    expect(unresolvedNames).toEqual([]);
    expect(script.missions[0]?.results[0]).toMatchObject({ houseType: 41 });
  });

  it('counts a name the catalog does not know and leaves an id nothing matches', () => {
    const { script, unresolvedNames } = resolveMissionScript(
      resultsOf(['AddGoodsToHouses', '900', 'unobtainium', '40']),
      ROWS,
    );
    expect(unresolvedNames).toEqual(['unobtainium']);
    expect(script.missions[0]?.results[0]).toMatchObject({ good: -1 });
  });
});
