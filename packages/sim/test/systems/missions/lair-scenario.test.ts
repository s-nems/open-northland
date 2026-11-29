import { describe, expect, it } from 'vitest';
import {
  Health,
  isWildlife,
  missionRecords,
  Owner,
  Position,
  Settler,
} from '../../../src/components/index.js';
import { TICKS_PER_SECOND } from '../../../src/core/loop.js';
import type { Entity } from '../../../src/ecs/world.js';
import type { Simulation } from '../../../src/index.js';
import type { MissionDefinition } from '../../../src/systems/missions/index.js';
import { SUCCESSFUL_IF } from '../../../src/systems/missions/index.js';
import { STAG, wildContent } from '../../fixtures/wildlife.js';
import { missionSim, PASS_TICKS, POINT, WILD } from './support.js';

/**
 * An animal lair written with the original's lines alone: a rule never switched on holds while none of
 * its conditions does, here "at least CAP wild stags in the area", and a repeating spawner probes it
 * beside its pause. A pause cannot stand in the capped rule itself: under `none` an unelapsed pause
 * counts as a condition that does not hold, so the rule would fire on every pass.
 */

const CAP = 3;
const PAUSE_SECONDS = 6;
const PAUSE_TICKS = PAUSE_SECONDS * TICKS_PER_SECOND;
/** Wider than a stag grazes from its birth point (10 + 4 map points in `wildContent`), so the area
 *  holds every stag the lair made and the whole map's count is the area's. */
const LAIR_RANGE = 20;
const LIMIT = 0;
const SPAWNER = 1;
/** By then the lair is full: one stag a pause from the load pass on, with a pause and a pass to spare. */
const FILLED_TICK = (CAP + 1) * PAUSE_TICKS + PASS_TICKS;
/** Two more pauses with the lair full, which must add nobody. */
const KILL_TICK = FILLED_TICK + 2 * PAUSE_TICKS;
const KILLED = 2;
const END_TICK = KILL_TICK + (KILLED + 1) * PAUSE_TICKS;

const LAIR: readonly MissionDefinition[] = [
  {
    successfullIf: SUCCESSFUL_IF.none,
    active: false,
    visible: false,
    goals: [
      {
        opcode: 'NumberOfAnimalsInArea',
        player: WILD,
        tribe: STAG,
        amount: CAP,
        point: POINT,
        range: LAIR_RANGE,
      },
    ],
    results: [],
  },
  {
    successfullIf: SUCCESSFUL_IF.all,
    active: true,
    visible: false,
    goals: [
      { opcode: 'CheckMission', missionIndex: LIMIT },
      { opcode: 'TimeGone', seconds: PAUSE_SECONDS },
    ],
    results: [
      { opcode: 'SetAnimal', player: WILD, tribe: STAG, job: 0, point: POINT, objectId: 0, behaviour: 0 },
      { opcode: 'ActivateMission', missionIndex: SPAWNER },
    ],
  },
];

/** Every stag on the map nobody owns. */
function wildStags(sim: Simulation): Entity[] {
  const { world } = sim;
  return [...world.query(Settler, Position)].filter(
    (e) => isWildlife(world, e) && world.get(e, Settler).tribe === STAG && !world.has(e, Owner),
  );
}

/** Step to `tick`: the ticks the wild stag count changed on, with the count, and the most it reached. */
function watch(sim: Simulation, tick: number): { changes: { tick: number; count: number }[]; most: number } {
  const changes: { tick: number; count: number }[] = [];
  let count = wildStags(sim).length;
  let most = count;
  while (sim.tick < tick) {
    sim.step();
    const now = wildStags(sim).length;
    if (now !== count) changes.push({ tick: sim.tick, count: now });
    count = now;
    most = Math.max(most, now);
  }
  return { changes, most };
}

const gaps = (changes: readonly { tick: number }[]): number[] =>
  changes.slice(1).map((change, i) => change.tick - (changes[i]?.tick ?? change.tick));

/** The counts `from + 1` to `to`, one stag at a time. */
const climb = (from: number, to: number): number[] =>
  Array.from({ length: to - from }, (_, i) => from + i + 1);

describe('an animal lair capped by a probed none-rule', () => {
  it('adds one stag a pause up to the cap, never past it, and refills after deaths', () => {
    const sim = missionSim(LAIR, wildContent());
    const filled = watch(sim, KILL_TICK);
    expect(filled.changes.map(({ count }) => count)).toEqual(climb(0, CAP));
    expect(gaps(filled.changes)).toEqual(climb(1, CAP).map(() => PAUSE_TICKS));

    for (const e of wildStags(sim).slice(0, KILLED)) sim.world.mut(e, Health).hitpoints = 0;
    const refilled = watch(sim, END_TICK);
    const [death, ...births] = refilled.changes;
    expect(death?.count).toBe(CAP - KILLED);
    expect(births.map(({ count }) => count)).toEqual(climb(CAP - KILLED, CAP));
    // The pause ran out while the lair was full, so the first stag comes back on the next pass.
    expect((births[0]?.tick ?? END_TICK) - (death?.tick ?? 0)).toBeLessThanOrEqual(PASS_TICKS);
    expect(gaps(births)).toEqual(climb(CAP - KILLED + 1, CAP).map(() => PAUSE_TICKS));

    expect(Math.max(filled.most, refilled.most)).toBe(CAP);
    expect(missionRecords(sim.world)[SPAWNER]?.fireCount).toBe(CAP + KILLED);
  });
});
