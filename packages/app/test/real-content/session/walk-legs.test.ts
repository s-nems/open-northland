import { collectRebuiltPositioned } from '@open-northland/render/data';
import {
  components,
  diffSnapshots,
  type EntitySnapshot,
  entityById,
  ONE,
  positionAt,
  positionedWithin,
  SnapshotMirror,
} from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { hasRealIr } from '../helpers.js';
import { realMapWorld } from '../real-map-world.js';

/**
 * A walker's read view announces its leg once and derives the steps between, so over a long stretch of
 * a real map with six computer seats building, every mirrored walker must stand exactly where the sim's
 * own Position is, after deltas of one to four ticks. Tolerance: none, the derivation replays the sim's
 * own step.
 */

const RUN_TICKS = 4000;
/** Ticks between two whole-world comparisons, which also cover the walkers that just stopped. */
const WHOLE_EVERY = 500;
const RUN_TIMEOUT_MS = 600_000;

const { PathFollow, Position } = components;

describe.runIf(hasRealIr())('walk legs over a real map', () => {
  it(
    'derive every mirrored walker where the sim stands it',
    async () => {
      const { sim } = await realMapWorld({ mapId: 'magiczny_las', machineSeats: [0, 1, 2, 3, 4, 5] });
      const deltas = sim.snapshotDeltas();
      const mirror = new SnapshotMirror();
      mirror.apply(deltas.next() ?? missing());
      let checked = 0;
      let announced = 0;
      for (let tick = 0; tick < RUN_TICKS; ) {
        const span = 1 + (tick % 4);
        for (let i = 0; i < span; i++) sim.step();
        tick += span;
        mirror.apply(deltas.next() ?? missing());
        const snapshot = mirror.snapshot();
        for (const e of sim.world.query(PathFollow, Position)) {
          const live = sim.world.get(e, Position);
          const view = entityById(snapshot, e)?.components.Position;
          const at = positionAt(view, snapshot.tick);
          if (at?.x !== live.x || at.y !== live.y) {
            expect({ tick: snapshot.tick, entity: e, at }).toEqual({
              tick: snapshot.tick,
              entity: e,
              at: live,
            });
          }
          checked++;
          if (typeof view === 'object' && view !== null && 'at' in view) announced++;
        }
        if (tick % WHOLE_EVERY < span) {
          // Both box queries a frame draws from find each walker where it stands, not where its leg began.
          const missed: number[] = [];
          for (const e of sim.world.query(PathFollow, Position)) {
            const { x, y } = sim.world.get(e, Position);
            const box = { minX: x / ONE, maxX: x / ONE, minY: y / ONE, maxY: y / ONE };
            const walker = entityById(snapshot, e);
            const rebuilt: EntitySnapshot[] = [];
            const count = collectRebuiltPositioned(snapshot, box, rebuilt);
            const drawn = rebuilt.slice(0, count).some((entity) => entity === walker);
            if (!drawn || !positionedWithin(snapshot, box).some((entity) => entity === walker))
              missed.push(e);
          }
          expect({ tick: snapshot.tick, missed }).toEqual({ tick: snapshot.tick, missed: [] });
          const { added, removed, changed } = diffSnapshots(snapshot, sim.snapshot());
          expect({ tick: snapshot.tick, added, removed, changed }).toEqual({
            tick: snapshot.tick,
            added: [],
            removed: [],
            changed: [],
          });
          expect(sim.world.verifyCaches()).toEqual([]);
        }
      }
      // The run walks: most checked walkers stood on an announced leg, not on a carried position.
      expect(checked).toBeGreaterThan(RUN_TICKS * 20);
      expect(announced).toBeGreaterThan(checked / 2);
    },
    RUN_TIMEOUT_MS,
  );
});

function missing(): never {
  throw new Error('the stream had no delta');
}
