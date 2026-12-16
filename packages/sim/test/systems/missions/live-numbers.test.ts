import { describe, expect, it } from 'vitest';
import { missionCounters, missionRecords, Person } from '../../../src/components/index.js';
import { Simulation } from '../../../src/index.js';
import type { MissionDefinition, MissionResultOp } from '../../../src/systems/missions/index.js';
import { SUCCESSFUL_IF } from '../../../src/systems/missions/index.js';
import type { NumberSourceOp } from '../../../src/systems/missions/script.js';
import { placing } from '../../fixtures/buildings.js';
import { grassNodeMap } from '../../fixtures/terrain.js';
import {
  enableMissions,
  firingMission,
  HUT,
  houseContent,
  LOAD_PASS,
  MAP_NODES,
  POINT,
  SOLDIER,
  spawn,
  VIKING,
  WILD,
  WOLF,
} from './support.js';

const OWNER = 2;
const GROUP = 61;
const FAR = { hx: POINT.hx + 22, hy: POINT.hy };
const NEAR = { player: OWNER, point: POINT, range: 10, wholeMap: false } as const;
const EVERYWHERE = { ...NEAR, range: 0, wholeMap: true } as const;

function counting(missions: readonly MissionDefinition[], counters: readonly number[]): Simulation {
  const sim = new Simulation({
    seed: 1,
    content: houseContent(),
    map: grassNodeMap(MAP_NODES, MAP_NODES),
    missions: { missions, counters },
  });
  enableMissions(sim);
  return sim;
}

/** Sets counter `at` to what `source` reads. */
const reads = (source: NumberSourceOp, at: number): MissionResultOp => ({
  opcode: 'SetCounter',
  counter: at,
  value: 0,
  live: { value: source },
});

describe('a number a line reads from the map', () => {
  it('is a counter, what a seat has in an area or on the whole map, or the size of a group', () => {
    const sources: readonly (readonly [NumberSourceOp, number])[] = [
      [{ kind: 'counter', counter: 0 }, 7],
      [{ kind: 'people', ...NEAR }, 3],
      [{ kind: 'people', ...EVERYWHERE }, 4],
      [{ kind: 'soldiers', ...EVERYWHERE }, 1],
      [{ kind: 'civilians', ...EVERYWHERE }, 3],
      [{ kind: 'buildings', houseType: HUT, ...EVERYWHERE }, 1],
      [{ kind: 'vehicles', vehicleType: 1, ...EVERYWHERE }, 0],
      [{ kind: 'goods', good: 1, ...EVERYWHERE }, 0],
      [{ kind: 'animals', tribe: WOLF, ...EVERYWHERE, player: WILD }, 2],
      [{ kind: 'group', group: GROUP, groupKind: 'people' }, 2],
    ];
    const results = sources.map(([source], at) => reads(source, at + 1));
    const sim = counting([firingMission(results)], [7, ...sources.map(() => -1)]);
    spawn(sim, { player: OWNER, missionId: GROUP });
    spawn(sim, { player: OWNER });
    spawn(sim, { player: OWNER, job: SOLDIER });
    spawn(sim, { player: OWNER, at: FAR, missionId: GROUP });
    sim.enqueueSetup({ kind: 'spawnAnimalHerd', tribe: WOLF, x: FAR.hx, y: FAR.hy, count: 2 });
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HUT, VIKING),
      x: FAR.hx,
      y: FAR.hy + 8,
      owner: OWNER,
      force: true,
      underConstruction: false,
    });
    sim.run(LOAD_PASS);
    expect(missionCounters(sim.world)?.slice(1)).toEqual(sources.map(([, count]) => count));
  });

  it('is read as its line is judged or run, after the lines before it', () => {
    const sim = counting(
      [
        firingMission([
          { opcode: 'AddToCounter', counter: 0, amount: 4 },
          reads({ kind: 'counter', counter: 0 }, 1),
        ]),
        {
          successfullIf: SUCCESSFUL_IF.all,
          active: true,
          visible: false,
          goals: [
            {
              opcode: 'CounterIs',
              counter: 0,
              comparison: 'equal',
              value: 0,
              live: { value: { kind: 'counter', counter: 1 } },
            },
          ],
          results: [],
        },
      ],
      [1, 0],
    );
    sim.run(LOAD_PASS);
    expect(missionCounters(sim.world)).toEqual([5, 5]);
    expect(missionRecords(sim.world)[1]?.fireCount).toBe(1);
  });

  it('makes as many people as it counts, and nobody below none', () => {
    const people = (counter: number): MissionResultOp => ({
      opcode: 'SetHumanX',
      player: OWNER,
      tribe: VIKING,
      job: SOLDIER,
      point: POINT,
      humanId: 0,
      behaviour: 0,
      amount: 0,
      live: { amount: { kind: 'counter', counter } },
    });
    const sim = counting([firingMission([people(0), people(1)])], [-3, 2]);
    sim.run(LOAD_PASS);
    expect([...sim.world.query(Person)]).toHaveLength(2);
  });
});
