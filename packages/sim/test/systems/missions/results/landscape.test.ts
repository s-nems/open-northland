import { describe, expect, it } from 'vitest';
import type { Simulation, TerrainMap } from '../../../../src/index.js';
import { hexDistance } from '../../../../src/nav/halfcell.js';
import { SUCCESSFUL_IF } from '../../../../src/systems/missions/index.js';
import type { MissionResultOp } from '../../../../src/systems/missions/script.js';
import { POINT, WALL, map as wallMap } from '../../landscape/support.js';
import { houseContent, LOAD_PASS, missionSim } from '../support.js';

/** The fixture's smoke landscape, laid four times; its wall (typeId 1, id 0) stands on POINT. */
const SMOKE = 2;
const NEAR = { hx: 5, hy: 5 };
const FAR = { hx: 11, hy: 11 };
const THIRD = { hx: 9, hy: 5 };
/** A node of the map border's cells, where a script removes nothing. */
const BORDER = { hx: 2, hy: 0 };
const UNKNOWN_TYPE = 999;

function smokeMap(): TerrainMap {
  const base = wallMap();
  const landscapes = base.landscapes;
  if (landscapes === undefined) throw new Error('the fixture lays landscapes');
  return {
    ...base,
    landscapes: {
      ...landscapes,
      placements: [
        { id: 0, typeId: WALL.typeId, ...POINT, level: 0 },
        { id: 1, typeId: SMOKE, ...NEAR, level: 0 },
        { id: 2, typeId: SMOKE, ...FAR, level: 0 },
        { id: 3, typeId: SMOKE, ...THIRD, level: 0 },
        { id: 4, typeId: SMOKE, ...BORDER, level: 0 },
      ],
    },
  };
}

function ran(results: readonly MissionResultOp[]): Simulation {
  const sim = missionSim(
    [{ active: true, visible: false, successfullIf: SUCCESSFUL_IF.all, goals: [], results }],
    houseContent(),
    smokeMap(),
  );
  sim.run(LOAD_PASS);
  return sim;
}

const removeSmoke = (
  point: { hx: number; hy: number },
  range: number,
  wholeMap = false,
  landscape = SMOKE,
): MissionResultOp => ({ opcode: 'RemoveLandscapeTypeInArea', landscape, point, range, wholeMap });

describe('RemoveLandscapeTypeInArea', () => {
  it('removes the named landscape within the area, the ring at its range included, and nothing else', () => {
    // A point area walks fewer nodes than the type has placements; a wider one reads the type's list.
    expect(ran([removeSmoke(NEAR, 0)]).landscapeEdits().removed).toEqual([1]);
    const reach = hexDistance(NEAR, THIRD);
    expect(ran([removeSmoke(NEAR, reach)]).landscapeEdits().removed).toEqual([1, 3]);
    expect(ran([removeSmoke(NEAR, reach - 1)]).landscapeEdits().removed).toEqual([1]);
    expect(ran([removeSmoke(POINT, 0)]).landscapeEdits().removed).toEqual([]);
  });

  it('on the whole map removes every one, a script-laid one too, but leaves the border and other types', () => {
    const laid: MissionResultOp = {
      opcode: 'SetLandscape',
      point: { hx: 6, hy: 9 },
      landscape: SMOKE,
      level: 1,
      flag: true,
    };
    expect(ran([laid]).landscapeEdits().added).toHaveLength(1);
    const sim = ran([laid, removeSmoke({ hx: 0, hy: 0 }, 0, true)]);
    expect(sim.landscapeEdits().removed).toEqual([1, 2, 3]);
    expect(sim.landscapeEdits().added).toEqual([]);
  });

  it('reports a landscape the map does not know and changes nothing', () => {
    const sim = ran([removeSmoke(NEAR, 0, true, UNKNOWN_TYPE)]);
    expect(sim.landscapeEdits().removed).toEqual([]);
    expect(sim.events.current()).toContainEqual({
      kind: 'missionResultFailed',
      mission: 0,
      opcode: 'RemoveLandscapeTypeInArea',
    });
  });
});
