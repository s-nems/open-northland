import { describe, expect, it } from 'vitest';
import {
  type Command,
  diffSnapshots,
  HashTrace,
  type LoggedCommand,
  localizeDivergence,
  type RunReplay,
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
 * Tests for `localizeDivergence()` - the headless composition that wires the four replay-inspector
 * primitives (`HashTrace.divergedFrom` → `replay` ×2 → `diffSnapshots`) into the inspector's
 * documented "hash diverged at tick N → jump there → inspect what differs" workflow.
 */

const HEADQUARTERS = 1;
const SAWMILL = 2;
const WOODCUTTER = 1;
const CARPENTER = 2;
const VIKING = 1;

/** Drive a fresh sim through a scripted schedule, recording its log + a per-tick HashTrace (with snapshots). */
function recordRun(
  seed: number,
  ticks: number,
  schedule: ReadonlyMap<number, readonly Command[]>,
  map: TerrainMap,
): { run: RunReplay; trace: HashTrace } {
  const sim = new Simulation({ seed, content: testContent(), map });
  const trace = new HashTrace({ snapshotCapacity: ticks });
  for (let tick = 1; tick <= ticks; tick++) {
    for (const cmd of schedule.get(tick) ?? []) sim.enqueueSetup(cmd);
    sim.step();
    trace.record(sim.tick, sim.hashState(), sim.snapshot());
  }
  // The log is a plain value (LoggedCommand[]) - the replay inputs the tests reconstruct from.
  const log: LoggedCommand[] = [...sim.commands.log];
  return { run: { content: testContent(), seed, map, log }, trace };
}

describe('localizeDivergence', () => {
  it('localizes the first split tick and diffs the two runs there', () => {
    const map = grassMap(6, 1);
    // Two runs identical except run B spawns an EXTRA settler at tick 7 - so they diverge at tick 7.
    const base = new Map<number, Command[]>([
      [1, [{ kind: 'placeBuilding', ...placing(content, HEADQUARTERS, VIKING), x: 5, y: 0 }]],
      [2, [{ kind: 'spawnSettler', jobType: WOODCUTTER, x: 1, y: 0, tribe: VIKING }]],
    ]);
    const variant = new Map<number, Command[]>([
      ...base,
      [7, [{ kind: 'spawnSettler', jobType: CARPENTER, x: 4, y: 0, tribe: VIKING }]],
    ]);

    const a = recordRun(7, 20, base, map);
    const b = recordRun(7, 20, variant, map);

    const report = localizeDivergence(a.run, a.trace, b.run, b.trace);

    expect(report).not.toBeNull();
    if (report === null) return;
    // The runs are byte-identical through tick 6; tick 7 is where B's extra spawnSettler applies.
    expect(report.tick).toBe(7);
    expect(report.hashA).toBe(a.trace.hashAt(7));
    expect(report.hashB).toBe(b.trace.hashAt(7));
    expect(report.hashA).not.toBe(report.hashB);
    // The diff is over the SAME tick of two runs, so both endpoints are tick 7.
    expect(report.diff.fromTick).toBe(7);
    expect(report.diff.toTick).toBe(7);
    // The new carpenter opens the smithy, the player's first discovery, so the carrier of the persistent
    // discoveries arrives with it.
    expect(report.diff.removed).toHaveLength(0);
    expect(report.diff.changed).toHaveLength(0);
    expect(report.diff.added.map((entity) => Object.keys(entity.components).sort())).toEqual([
      expect.arrayContaining(['Settler']),
      ['TechnologyDiscoveries'],
    ]);
  });

  it('the report diff equals a hand-replayed diffSnapshots at the same tick (the composition is faithful)', () => {
    const map = grassMap(5, 1);
    const base = new Map<number, Command[]>([
      [1, [{ kind: 'placeBuilding', ...placing(content, HEADQUARTERS, VIKING), x: 3, y: 0 }]],
      [3, [{ kind: 'spawnSettler', jobType: WOODCUTTER, x: 0, y: 0, tribe: VIKING }]],
    ]);
    const variant = new Map<number, Command[]>([
      ...base,
      [5, [{ kind: 'placeBuilding', ...placing(content, SAWMILL, VIKING), x: 2, y: 0 }]],
    ]);

    const a = recordRun(2, 15, base, map);
    const b = recordRun(2, 15, variant, map);

    // Hand-compute the expected diff: replay BOTH runs to the split tick, capture each plain
    // snapshot, diff them. This must equal what localizeDivergence produced.
    const splitTick = a.trace.divergedFrom(b.trace)?.tick;
    expect(splitTick).toBe(5);
    if (splitTick === undefined) return;

    const snapA = replay({ ...a.run, untilTick: splitTick }).snapshot();
    const snapB = replay({ ...b.run, untilTick: splitTick }).snapshot();
    const expectedDiff = diffSnapshots(snapA, snapB);

    const report = localizeDivergence(a.run, a.trace, b.run, b.trace);
    expect(report).not.toBeNull();
    // Byte-identical: the composition just wires divergedFrom → replay×2 → diffSnapshots.
    expect(JSON.stringify(report?.diff)).toBe(JSON.stringify(expectedDiff));
  });

  it('returns null when the two runs agree on every overlapping tick (no divergence)', () => {
    const map = grassMap(4, 1);
    const schedule = new Map<number, Command[]>([
      [1, [{ kind: 'placeBuilding', ...placing(content, HEADQUARTERS, VIKING), x: 2, y: 0 }]],
      [2, [{ kind: 'spawnSettler', jobType: WOODCUTTER, x: 0, y: 0, tribe: VIKING }]],
    ]);

    const a = recordRun(3, 12, schedule, map);
    const b = recordRun(3, 12, schedule, map); // same seed + same schedule ⇒ identical run

    expect(localizeDivergence(a.run, a.trace, b.run, b.trace)).toBeNull();
  });
});
