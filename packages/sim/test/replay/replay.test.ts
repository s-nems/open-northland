import { describe, expect, it } from 'vitest';
import {
  type Command,
  type Entity,
  type LoggedCommand,
  playerCommand,
  replay,
  Simulation,
  type TerrainMap,
} from '../../src/index.js';
import { placing } from '../fixtures/buildings.js';
import { testContent } from '../fixtures/content.js';
import { grassNodeMap as grassMap } from '../fixtures/terrain.js';

/** The content the tests' houses resolve in: the one each simulation here runs. */
const content = testContent();

/**
 * `replay()` rebuilds a run from content, seed, map, and logged commands. A replay to tick N must
 * hash identically to the original at that tick; persisted save/load is a separate format.
 */

const HEADQUARTERS = 1;
const SAWMILL = 2;
const WOODCUTTER = 1;
const CARPENTER = 2;
const VIKING = 1;

/** Drive a fresh sim through a scripted command schedule and return its log + per-tick hashes. */
function recordRun(
  seed: number,
  ticks: number,
  schedule: ReadonlyMap<number, readonly Command[]>,
  map?: TerrainMap,
): { log: LoggedCommand[]; hashes: string[] } {
  const sim = new Simulation({ seed, content: testContent(), ...(map !== undefined ? { map } : {}) });
  const hashes: string[] = [];
  for (let tick = 1; tick <= ticks; tick++) {
    for (const cmd of schedule.get(tick) ?? []) sim.enqueueSetup(cmd);
    sim.step();
    hashes.push(sim.hashState());
  }
  // The log is a plain value (LoggedCommand[]) - the replay inputs the tests reconstruct from.
  return { log: [...sim.commands.log], hashes };
}

describe('replay', () => {
  it('reconstructs the exact final state of a recorded run (hash-identical)', () => {
    const schedule = new Map<number, Command[]>([
      [1, [{ kind: 'placeBuilding', ...placing(content, HEADQUARTERS, VIKING), x: 5, y: 0 }]],
      [2, [{ kind: 'spawnSettler', jobType: WOODCUTTER, x: 1, y: 0, tribe: VIKING }]],
      // Two commands on the SAME tick - a single Map value (a duplicate Map key drops one) - so the
      // FIFO same-tick apply order is also exercised end to end.
      [
        5,
        [
          { kind: 'placeBuilding', ...placing(content, SAWMILL, VIKING), x: 4, y: 0 },
          { kind: 'spawnSettler', jobType: CARPENTER, x: 4, y: 0, tribe: VIKING },
        ],
      ],
    ]);
    const { log, hashes } = recordRun(7, 60, schedule, grassMap(6, 1));
    const finalHash = hashes[hashes.length - 1];

    // The last command applies at tick 5; pass untilTick so replay runs the full 60-tick tail too.
    const reconstructed = replay({
      content: testContent(),
      seed: 7,
      map: grassMap(6, 1),
      log,
      untilTick: 60,
    });

    expect(reconstructed.tick).toBe(60);
    expect(reconstructed.hashState()).toBe(finalHash);
  });

  it('jumps to an intermediate tick: the state matches the live run AT that tick', () => {
    const schedule = new Map<number, Command[]>([
      [1, [{ kind: 'placeBuilding', ...placing(content, HEADQUARTERS, VIKING), x: 3, y: 0 }]],
      [3, [{ kind: 'spawnSettler', jobType: WOODCUTTER, x: 0, y: 0, tribe: VIKING }]],
    ]);
    const { log, hashes } = recordRun(2, 40, schedule, grassMap(5, 1));

    // Scrub to several ticks; each replay must reproduce the live hash recorded at that exact tick.
    for (const tick of [5, 12, 25, 40]) {
      const at = replay({ content: testContent(), seed: 2, map: grassMap(5, 1), log, untilTick: tick });
      expect(at.tick).toBe(tick);
      expect(at.hashState()).toBe(hashes[tick - 1]); // hashes[i] is the state after tick i+1
    }
  });

  it('replays a mapless run too (the determinism-golden path: no terrain graph)', () => {
    const schedule = new Map<number, Command[]>([
      [1, [{ kind: 'spawnSettler', jobType: WOODCUTTER, x: 0, y: 0, tribe: VIKING }]],
      [2, [{ kind: 'placeBuilding', ...placing(content, HEADQUARTERS, VIKING), x: 1, y: 1 }]],
    ]);
    const { log, hashes } = recordRun(1, 30, schedule);

    // Last command at tick 2; untilTick runs the full 30-tick run so the final state matches.
    const reconstructed = replay({ content: testContent(), seed: 1, log, untilTick: 30 });
    expect(reconstructed.hashState()).toBe(hashes[hashes.length - 1]);
  });

  it('an empty log replays to a bare world (default untilTick = 0, no steps)', () => {
    const reconstructed = replay({ content: testContent(), seed: 1, log: [] });
    expect(reconstructed.tick).toBe(0);
    expect(reconstructed.world.entityCount).toBe(0);
  });

  it('untilTick can run PAST the last command (the run continues deterministically)', () => {
    const schedule = new Map<number, Command[]>([
      [1, [{ kind: 'placeBuilding', ...placing(content, HEADQUARTERS, VIKING), x: 2, y: 0 }]],
      [2, [{ kind: 'spawnSettler', jobType: WOODCUTTER, x: 0, y: 0, tribe: VIKING }]],
    ]);
    const { log, hashes } = recordRun(3, 50, schedule, grassMap(4, 1));

    // Replay to tick 50 even though the last command applied at tick 2 - the sim keeps stepping.
    const reconstructed = replay({
      content: testContent(),
      seed: 3,
      map: grassMap(4, 1),
      log,
      untilTick: 50,
    });
    expect(reconstructed.tick).toBe(50);
    expect(reconstructed.hashState()).toBe(hashes[49]);
  });

  it('scrubs BACKWARD past later commands: tick N matches the live state before they applied', () => {
    const schedule = new Map<number, Command[]>([
      [1, [{ kind: 'placeBuilding', ...placing(content, HEADQUARTERS, VIKING), x: 0, y: 0 }]],
      [10, [{ kind: 'spawnSettler', jobType: WOODCUTTER, x: 0, y: 0, tribe: VIKING }]],
    ]);
    const { log, hashes } = recordRun(1, 15, schedule);

    // The whole point of a scrubber: jump to tick 5 - BEFORE the tick-10 command - and get the live
    // state AT tick 5 (the woodcutter not yet present). This is faithful, not a divergence.
    const at5 = replay({ content: testContent(), seed: 1, log, untilTick: 5 });
    expect(at5.tick).toBe(5);
    expect(at5.world.entityCount).toBe(1); // only the HQ - the tick-10 settler isn't replayed yet
    expect(at5.hashState()).toBe(hashes[4]);
  });

  it('throws only on a negative untilTick (a nonsense target)', () => {
    expect(() => replay({ content: testContent(), seed: 1, log: [], untilTick: -1 })).toThrow(/must be >= 0/);
  });

  it('reproduces a seat command the authority gate refused', () => {
    // Player 1 orders player 0's settler. The order is logged like any other, so replay must re-issue it
    // and reach the same refusal rather than a state where it moved.
    const live = new Simulation({ seed: 2, content: testContent(), map: grassMap(6, 1) });
    live.enqueueSetup({ kind: 'spawnSettler', jobType: WOODCUTTER, x: 0, y: 0, tribe: VIKING, owner: 0 });
    live.step();
    live.enqueue(playerCommand(1, { kind: 'moveUnit', entity: 1 as Entity, x: 10, y: 0 }));
    for (let tick = 2; tick <= 20; tick++) live.step();

    const log = [...live.commands.log];
    expect(log.map((e) => e.origin)).toEqual(['setup', 'player']);

    const reconstructed = replay({
      content: testContent(),
      seed: 2,
      map: grassMap(6, 1),
      log,
      untilTick: 20,
    });
    expect(reconstructed.hashState()).toBe(live.hashState());
  });

  it('replays an authorized log twice to the same hashes and the same (applyTick, sequence) order', () => {
    const schedule = new Map<number, Command[]>([
      [1, [{ kind: 'placeBuilding', ...placing(content, HEADQUARTERS, VIKING), x: 2, y: 0, owner: 0 }]],
      [3, [{ kind: 'spawnSettler', jobType: WOODCUTTER, x: 0, y: 0, tribe: VIKING, owner: 0 }]],
    ]);
    const { log, hashes } = recordRun(9, 20, schedule, grassMap(4, 1));
    const order = (entries: readonly LoggedCommand[]): Array<readonly [number, number]> =>
      entries.map((e) => [e.applyTick, e.sequence] as const);

    const first = replay({ content: testContent(), seed: 9, map: grassMap(4, 1), log, untilTick: 20 });
    const second = replay({ content: testContent(), seed: 9, map: grassMap(4, 1), log, untilTick: 20 });

    expect(first.hashState()).toBe(hashes[hashes.length - 1]);
    expect(second.hashState()).toBe(first.hashState());
    // A replayed log carries the numbering its live run recorded, so a bug report's entry index means
    // the same thing in the reconstruction.
    expect(order(first.commands.log)).toEqual(order(log));
    expect(order(second.commands.log)).toEqual(order(log));
  });

  it('faithfully replays a skipped (recoverable-bad) command that is still in the log', () => {
    const schedule = new Map<number, Command[]>([
      // A tech-gated building with no enabling job is skipped but STILL logged - replay must re-issue
      // it on the same tick so the recoverable-failure path is reproduced bit-for-bit.
      [1, [{ kind: 'placeBuilding', ...placing(content, 999, VIKING), x: 0, y: 0 }]],
      [2, [{ kind: 'spawnSettler', jobType: WOODCUTTER, x: 0, y: 0, tribe: VIKING }]],
    ]);
    const { log, hashes } = recordRun(4, 20, schedule);
    expect(log.some((l) => l.command.kind === 'placeBuilding')).toBe(true); // the bad command WAS logged

    const reconstructed = replay({ content: testContent(), seed: 4, log, untilTick: 20 });
    expect(reconstructed.hashState()).toBe(hashes[hashes.length - 1]);
  });
});
