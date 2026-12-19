import { describe, expect, it } from 'vitest';
import { missionCounters, missionRecords, movedPlaces, Person } from '../../../src/components/index.js';
import { Simulation } from '../../../src/index.js';
import { hexDistance } from '../../../src/nav/halfcell.js';
import type { MissionDefinition, MissionResultOp } from '../../../src/systems/missions/index.js';
import { missionObjects, SUCCESSFUL_IF } from '../../../src/systems/missions/index.js';
import type { NumberSourceOp } from '../../../src/systems/missions/script.js';
import { entityPoint } from '../../../src/systems/missions/targets.js';
import { resolveCombatHit } from '../../../src/systems/settlers/atomics/effects/combat/hit/resolution.js';
import { placing } from '../../fixtures/buildings.js';
import { ctxOf } from '../../fixtures/context.js';
import { grassNodeMap } from '../../fixtures/terrain.js';
import {
  enableMissions,
  firingMission,
  goalMission,
  HUT,
  houseContent,
  kill,
  LOAD_PASS,
  MAP_NODES,
  PASS_TICKS,
  POINT,
  roundTrip,
  SOLDIER,
  spawn,
  stamped,
  VIKING,
  WILD,
  WOLF,
} from './support.js';

const OWNER = 2;
const ENEMY = 3;
/** More than any fixture person's hit points. */
const LETHAL = { damage: 100000 };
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

  it("is a seat's casualty tally since the match started, each seat its own", () => {
    const tallies = (player: number): NumberSourceOp[] => [
      { kind: 'peopleLost', player },
      { kind: 'soldiersLost', player },
      { kind: 'peopleKilled', player },
    ];
    const sources = [...tallies(OWNER), ...tallies(ENEMY)];
    // Switching itself back on, the rule reads the tallies again every pass.
    const rereads = firingMission([
      ...sources.map((source, at) => reads(source, at)),
      { opcode: 'ActivateMission', missionIndex: 0 },
    ]);
    const sim = counting(
      [rereads],
      sources.map(() => -1),
    );
    spawn(sim, { player: OWNER, missionId: 1 });
    spawn(sim, { player: OWNER, job: SOLDIER, missionId: 2 });
    spawn(sim, { player: ENEMY, missionId: 3, at: { hx: POINT.hx + 1, hy: POINT.hy } });
    sim.run(LOAD_PASS + 1);
    expect(missionCounters(sim.world)).toEqual([0, 0, 0, 0, 0, 0]);
    kill(sim, stamped(sim, 2));
    resolveCombatHit(sim.world, ctxOf(sim), stamped(sim, 3), stamped(sim, 1), LETHAL, [], 'melee');
    sim.run(PASS_TICKS);
    expect(missionCounters(sim.world)).toEqual([2, 1, 0, 0, 0, 1]);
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

describe('a place that moves', () => {
  const LEADER = 70;
  const THERE = { hx: POINT.hx + 12, hy: POINT.hy };
  const NOWHERE = { hx: 0, hy: 0 };
  const atGroup = {
    at: [{ params: ['point'], kind: 'group', group: LEADER, groupKind: 'people' }],
  } as const;
  /** Adds the owner's people within 2 of the group to counter 0. */
  const countsAround: MissionResultOp = {
    opcode: 'AddToCounter',
    counter: 0,
    amount: 0,
    live: {
      amount: { kind: 'people', player: OWNER, point: NOWHERE, range: 2, wholeMap: false, ...atGroup },
    },
  };
  const movesPlace: MissionResultOp = { opcode: 'MovePlace', place: 3, group: LEADER, groupKind: 'people' };
  const spawnsAtPlace: MissionResultOp = {
    opcode: 'SetHuman',
    player: OWNER,
    tribe: VIKING,
    job: SOLDIER,
    point: FAR,
    humanId: GROUP,
    behaviour: 0,
    at: [{ params: ['point'], kind: 'moved', place: 3 }],
  };

  it('stands where the member of its group longest on the map stands, each time a line reads it', () => {
    const sim = counting([{ ...firingMission([countsAround]), goals: [] }], [0]);
    spawn(sim, { player: OWNER, missionId: LEADER, at: THERE });
    spawn(sim, { player: OWNER, missionId: LEADER, at: FAR });
    spawn(sim, { player: OWNER, at: THERE });
    sim.run(LOAD_PASS);
    expect(missionCounters(sim.world)).toEqual([2]);
  });

  it('fails its condition and does nothing in its action while the group has nobody on the map', () => {
    const near = { opcode: 'FindPosByPlayersMapMoveable', player: OWNER, point: POINT, range: 9 } as const;
    const missions = [
      goalMission({ ...near, ...atGroup }),
      firingMission([countsAround]),
      goalMission({ ...near, ...atGroup, negated: true }),
    ];
    const sim = counting(missions, [0]);
    spawn(sim, { player: OWNER });
    sim.run(LOAD_PASS);
    // „Not near the group” holds of a group that is nowhere, as it does of one far away.
    expect(missionRecords(sim.world).map(({ evaluated }) => evaluated)).toEqual([false, true, true]);
    expect(missionCounters(sim.world)).toEqual([0]);
  });

  it('stays where a rule moved it, through a save, and on its own node before', () => {
    const later: MissionDefinition = { ...firingMission([spawnsAtPlace]), active: false };
    const sim = counting(
      [firingMission([spawnsAtPlace, movesPlace, { opcode: 'ActivateMission', missionIndex: 1 }]), later],
      [],
    );
    spawn(sim, { player: OWNER, missionId: LEADER, at: THERE });
    sim.run(LOAD_PASS);
    const [first, second] = missionObjects(sim.world, GROUP).map((e) => entityPoint(sim.world, e));
    expect(first).toEqual(FAR);
    expect(hexDistance(second ?? NOWHERE, THERE)).toBeLessThanOrEqual(1);
    expect(movedPlaces(roundTrip(sim).world)).toEqual([{ place: 3, ...THERE }]);
  });
});
