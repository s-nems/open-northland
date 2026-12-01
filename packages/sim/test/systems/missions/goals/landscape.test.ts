import { describe, expect, it } from 'vitest';
import { missionRecords } from '../../../../src/components/index.js';
import type { TerrainMap } from '../../../../src/index.js';
import type { HalfCellNode } from '../../../../src/nav/halfcell.js';
import type { ScriptLandscapePlacement } from '../../../../src/nav/terrain/landscapes.js';
import type { MissionDefinition, MissionResultOp } from '../../../../src/systems/missions/index.js';
import { SUCCESSFUL_IF } from '../../../../src/systems/missions/index.js';
import { grassNodeMap } from '../../../fixtures/terrain.js';
import { holds, LOAD_PASS, missionSim } from '../support.js';

/** The fixture's two graphics: the construction sign and a flag drawn without one. */
const SIGN = 89;
const FLAG = 135;
const MAP_NODES = 16;
const POINT = { hx: 8, hy: 8 };
const NEIGHBOUR = { hx: 9, hy: 8 };
const SIGN_GOAL = { opcode: 'IsLandscapePlayer10ConstructionSignOnPoint', point: POINT } as const;
const LEVEL = 1;
const FORCE = true;
const EXIT: MissionResultOp = { opcode: 'Exit' };

function signMap(placements: readonly ScriptLandscapePlacement[]): TerrainMap {
  return {
    ...grassNodeMap(MAP_NODES, MAP_NODES),
    landscapes: {
      types: [
        { typeId: SIGN, walk: [], build: [], groups: [], constructionSign: true },
        { typeId: FLAG, walk: [], build: [], groups: [] },
      ],
      placements,
    },
  };
}

const laid = (typeId: number, point: HalfCellNode): ScriptLandscapePlacement => ({
  id: 0,
  typeId,
  ...point,
  level: LEVEL,
});

const rule = (fields: Partial<MissionDefinition>): MissionDefinition => ({
  successfullIf: SUCCESSFUL_IF.all,
  active: true,
  visible: false,
  goals: [],
  results: [],
  ...fields,
});

const lay = (landscape: number): MissionResultOp => ({
  opcode: 'SetLandscape',
  point: POINT,
  landscape,
  level: LEVEL,
  flag: FORCE,
});

describe('IsLandscapePlayer10ConstructionSignOnPoint', () => {
  it.each([
    { what: 'a sign on the point', placements: [laid(SIGN, POINT)], expected: true },
    { what: 'another graphic on the point', placements: [laid(FLAG, POINT)], expected: false },
    { what: 'a sign on the next point', placements: [laid(SIGN, NEIGHBOUR)], expected: false },
    { what: 'nothing', placements: [], expected: false },
  ])('reads the object anchored on exactly its point: $what', ({ placements, expected }) => {
    const sim = missionSim([rule({ goals: [SIGN_GOAL] })], undefined, signMap(placements));
    sim.run(LOAD_PASS);
    expect(holds(sim)).toBe(expected);
  });

  it('holds once a rule lays the sign and no longer once a later one lays a flag over it', () => {
    const sim = missionSim(
      [
        rule({ results: [lay(SIGN)] }),
        rule({ goals: [SIGN_GOAL], results: [lay(FLAG), { opcode: 'ActivateMission', missionIndex: 2 }] }),
        rule({ active: false, successfullIf: SUCCESSFUL_IF.none, goals: [SIGN_GOAL], results: [EXIT] }),
      ],
      undefined,
      signMap([]),
    );
    sim.run(LOAD_PASS);
    // One pass: the second rule reads the sign the first laid, the third the flag the second laid.
    expect(missionRecords(sim.world).map((record) => record.evaluated)).toEqual([true, true, true]);
    expect(sim.events.current().filter((event) => event.kind === 'missionExit')).toHaveLength(1);
  });
});
