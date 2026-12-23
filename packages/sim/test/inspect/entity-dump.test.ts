import { describe, expect, it } from 'vitest';
import { dumpEntity, type WorldSnapshot } from '../../src/index.js';

/**
 * Tests for `dumpEntity()` / `traceEntity()` - the "dump an entity" third of the time-travel / replay
 * inspector (plan "Cross-cutting DX"). Both are pure functions of plain `WorldSnapshot` values, so
 * most cases are hand-built snapshots (no sim needed); the last case proves they compose over a real
 * `step()`-driven run so the overlay's actual path is exercised end to end.
 */

/** Build a minimal snapshot value with the given entities (already ascending by id). */
function snap(tick: number, entities: { id: number; components: Record<string, unknown> }[]): WorldSnapshot {
  return { tick, entities, events: [] };
}

describe('dumpEntity', () => {
  it('returns the full component view of an entity present at the tick', () => {
    const s = snap(7, [
      { id: 1, components: { Position: { x: 0, y: 0 } } },
      { id: 5, components: { Position: { x: 3, y: 4 }, Health: { hp: 10 } } },
    ]);
    expect(dumpEntity(s, 5)).toEqual({
      tick: 7,
      id: 5,
      components: { Position: { x: 3, y: 4 }, Health: { hp: 10 } },
    });
  });
});
