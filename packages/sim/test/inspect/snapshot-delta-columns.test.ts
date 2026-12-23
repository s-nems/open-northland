import { describe, expect, it } from 'vitest';
import {
  DeltaColumns,
  DeltaShapes,
  deltaChanges,
  deltaValues,
  type SnapshotDelta,
  touchedIds,
} from '../../src/inspect/snapshot-delta.js';

const ENTITY = 1;

function columnsOf(write: (columns: DeltaColumns) => void): ReturnType<DeltaColumns['columns']> {
  const columns = new DeltaColumns();
  columns.begin(ENTITY);
  write(columns);
  columns.end();
  return columns.columns();
}

const nullProto: Record<string, unknown> = Object.create(null);
nullProto.a = 1;
nullProto.b = 2;

describe('delta column element types', () => {
  const deltaOf = (columns: DeltaColumns): SnapshotDelta => ({
    ...columns.columns(),
    tick: 0,
    sequence: 0,
    rebuild: false,
    removed: [],
    events: [],
  });

  it('widen the per-entity and per-value columns once an entry passes 16 bits', () => {
    const narrow = columnsOf((columns) => columns.writeLive('P', { x: 1 }));
    expect(narrow.changes).toBeInstanceOf(Int16Array);
    expect(narrow.changeOf).toBeInstanceOf(Int16Array);
    // Each entity writes a component of its own, so the change entries pass 16 bits.
    const CHANGES = 1 << 15;
    const columns = new DeltaColumns();
    for (let id = 1; id <= CHANGES + 1; id++) {
      columns.begin(id);
      columns.writeLive(`C${id}`, 7);
      columns.end();
    }
    const wide = deltaOf(columns);
    expect(wide.changeOf).toBeInstanceOf(Int32Array);
    expect(wide.changeOf[CHANGES]).toBe(CHANGES);
  });

  it('read touched ids back across gaps past 16 bits, in 16 bits until a gap passes 2^30 + 2^15', () => {
    const idsOf = (ids: readonly number[]): SnapshotDelta => {
      const columns = new DeltaColumns();
      for (const id of ids) {
        columns.begin(id);
        columns.end();
      }
      return deltaOf(columns);
    };
    const near = [0, 1, 40_000, 40_001, 2 ** 30 - 1];
    expect(idsOf(near).touchedGaps).toBeInstanceOf(Int16Array);
    expect(Array.from(touchedIds(idsOf(near)))).toEqual(near);
    const far = [5, 2 ** 31 - 1];
    expect(idsOf(far).touchedGaps).toBeInstanceOf(Int32Array);
    expect(Array.from(touchedIds(idsOf(far)))).toEqual(far);
    expect(() => idsOf([3, 3])).toThrow(/must ascend/);
  });
});

describe('delta shapes', () => {
  it('starts over past its bound and still writes exact deltas', () => {
    const shapes = new DeltaShapes();
    // Each entity writes a component of its own: one new change step apiece.
    const MANY = (1 << 16) + 2;
    const filling = new DeltaColumns(shapes);
    for (let id = 1; id <= MANY; id++) {
      filling.begin(id);
      filling.writeLive(`C${id}`, { v: id });
      filling.end();
    }
    const kept = shapes.firstStep;
    const next = new DeltaColumns(shapes);
    expect(shapes.firstStep).not.toBe(kept);
    next.begin(1);
    next.writeLive('C1', { v: 7, on: true });
    next.end();
    const delta = { ...next.columns(), tick: 0, sequence: 0, rebuild: false, removed: [], events: [] };
    expect(deltaValues(delta)).toEqual([{ v: 7, on: true }]);
    expect(deltaChanges(delta)).toEqual([{ written: ['C1'], kinds: [0], removed: [] }]);
  });
});
