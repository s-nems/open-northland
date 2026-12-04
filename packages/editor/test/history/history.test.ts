import type { SubMapId } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { type Change, createHistory } from '../../src/history/history.js';
import type { StageId } from '../../src/model/index.js';

const UNLIMITED = { maxSteps: Number.MAX_SAFE_INTEGER, maxBytes: Number.MAX_SAFE_INTEGER };

/** A map of one array of cells; `write` changes a cell now and returns that change for the history. */
function fakeMap(size: number) {
  const cells: number[] = new Array<number>(size).fill(0);
  const write = (
    index: number,
    value: number,
    where: { stage?: StageId; subMap?: SubMapId | null; bytes?: number } = {},
  ): Change => {
    const before = cells[index] ?? 0;
    cells[index] = value;
    return {
      stage: where.stage ?? 'terrain',
      subMap: where.subMap ?? null,
      name: { key: 'paint', params: { cell: index } },
      bytes: where.bytes ?? 1,
      apply: () => {
        cells[index] = value;
      },
      revert: () => {
        cells[index] = before;
      },
    };
  };
  return { cells, write };
}

describe('undo history', () => {
  it('undoes a stroke between begin and end as one step under its name', () => {
    const map = fakeMap(4);
    const history = createHistory(UNLIMITED);
    history.record(map.write(0, 9));
    history.begin({ key: 'groundStroke', params: { ground: 'Trawa' } });
    history.record(map.write(1, 5));
    history.record(map.write(2, 5));
    history.record(map.write(1, 7));
    history.end();
    expect(map.cells).toEqual([9, 7, 5, 0]);

    expect(history.undo()?.name).toEqual({ key: 'groundStroke', params: { ground: 'Trawa' } });
    expect(map.cells).toEqual([9, 0, 0, 0]);
    expect(history.nextUndo?.name.key).toBe('paint');
    expect(history.redo()?.name.key).toBe('groundStroke');
    expect(map.cells).toEqual([9, 7, 5, 0]);
  });

  it('names a group by what its end gives, and takes a cancelled one back leaving no step', () => {
    const map = fakeMap(2);
    const history = createHistory(UNLIMITED);
    history.begin({ key: 'place', params: {} });
    history.record(map.write(0, 3));
    history.end({ key: 'places', params: { count: 1 } });
    history.begin({ key: 'place', params: {} });
    history.record(map.write(1, 4));
    history.record(map.write(0, 5));
    history.cancel();
    expect([map.cells, history.nextUndo?.name]).toEqual([[3, 0], { key: 'places', params: { count: 1 } }]);
  });

  it('keeps the redo steps a cancelled group would have dropped', () => {
    const map = fakeMap(2);
    const history = createHistory(UNLIMITED);
    const before = history.state;
    history.record(map.write(0, 3));
    history.undo();
    history.begin({ key: 'place', params: {} });
    history.record(map.write(1, 4));
    history.cancel();
    expect([history.nextRedo?.name.key, history.stepsTo(before)]).toEqual(['paint', 0]);
    history.redo();
    expect(map.cells).toEqual([3, 0]);
  });

  it('keeps no step for a group that changed nothing', () => {
    const map = fakeMap(1);
    const history = createHistory(UNLIMITED);
    history.record(map.write(0, 1));
    history.begin({ key: 'cancelledDialog', params: {} });
    history.end();
    expect(history.nextUndo?.name.key).toBe('paint');
  });

  it('drops the redo steps when a change follows an undo', () => {
    const map = fakeMap(3);
    const history = createHistory(UNLIMITED);
    history.record(map.write(0, 1));
    history.record(map.write(1, 1));
    history.undo();
    expect(history.nextRedo).not.toBeNull();
    history.record(map.write(2, 1));

    expect(history.nextRedo).toBeNull();
    expect(history.redo()).toBeNull();
    history.undo();
    history.undo();
    expect(map.cells).toEqual([0, 0, 0]);
    expect(history.undo()).toBeNull();
  });

  it('reports the stage and sub-map of a step from its first change', () => {
    const map = fakeMap(2);
    const history = createHistory(UNLIMITED);
    history.begin({ key: 'newCondition', params: {} });
    history.record(map.write(0, 1, { stage: 'rules', subMap: 's2' }));
    history.record(map.write(1, 1, { stage: 'texts', subMap: null }));
    history.end();
    history.record(map.write(1, 2, { stage: 'players', subMap: null }));

    expect(history.undo()).toMatchObject({ stage: 'players', subMap: null });
    expect(history.undo()).toMatchObject({ stage: 'rules', subMap: 's2' });
    expect(history.nextRedo).toMatchObject({ stage: 'rules', subMap: 's2' });
  });

  it('lets the oldest step leave past the byte budget, keeping the newest even alone over it', () => {
    const map = fakeMap(4);
    const history = createHistory({ maxSteps: UNLIMITED.maxSteps, maxBytes: 10 });
    history.record(map.write(0, 1, { bytes: 4 }));
    history.record(map.write(1, 1, { bytes: 4 }));
    history.record(map.write(2, 1, { bytes: 4 }));
    history.undo();
    history.undo();
    expect(history.undo()).toBeNull();
    expect(map.cells).toEqual([1, 0, 0, 0]);

    history.record(map.write(3, 1, { bytes: 11 }));
    expect(history.undo()).not.toBeNull();
    expect(map.cells[3]).toBe(0);
  });

  it('counts all bytes of a group against the budget when it ends', () => {
    const map = fakeMap(3);
    const history = createHistory({ maxSteps: UNLIMITED.maxSteps, maxBytes: 10 });
    history.record(map.write(0, 1, { bytes: 4 }));
    history.begin({ key: 'groundStroke', params: {} });
    history.record(map.write(1, 1, { bytes: 4 }));
    history.record(map.write(2, 1, { bytes: 4 }));
    history.end();
    expect(history.undo()?.name.key).toBe('groundStroke');
    expect(history.undo()).toBeNull();
    expect(map.cells).toEqual([1, 0, 0]);
  });

  it('lets the oldest step leave past the step limit', () => {
    const map = fakeMap(3);
    const history = createHistory({ maxSteps: 2, maxBytes: UNLIMITED.maxBytes });
    history.record(map.write(0, 1));
    history.record(map.write(1, 1));
    history.record(map.write(2, 1));
    history.undo();
    history.undo();
    expect(history.undo()).toBeNull();
    expect(map.cells).toEqual([1, 0, 0]);
  });

  it('names a state again after an undo back to it, never after a new step, and never one the limit dropped', () => {
    const map = fakeMap(3);
    const history = createHistory({ maxSteps: 2, maxBytes: UNLIMITED.maxBytes });
    const opening = history.state;
    history.record(map.write(0, 1));
    const first = history.state;
    history.record(map.write(1, 1));
    expect(history.state).not.toBe(first);
    history.undo();
    expect(history.state).toBe(first);
    history.redo();
    history.undo();
    history.undo();
    expect(history.state).toBe(opening);

    history.record(map.write(2, 1));
    expect([history.state === first, history.state === opening]).toEqual([false, false]);
    history.begin({ key: 'stroke', params: {} });
    expect(history.state).not.toBe(first);
    history.end();
    // Past the step limit the opening state is out of reach: undoing all that is left reaches another.
    history.record(map.write(0, 2));
    history.record(map.write(1, 2));
    history.undo();
    history.undo();
    expect(history.state).not.toBe(opening);
  });

  it('counts the undos or redos that lead back to a state, and none once no walk reaches it', () => {
    const map = fakeMap(3);
    const history = createHistory(UNLIMITED);
    const opening = history.state;
    history.record(map.write(0, 1));
    const saved = history.state;
    history.record(map.write(1, 1));
    history.record(map.write(2, 1));
    expect([history.stepsTo(saved), history.stepsTo(opening), history.stepsTo(history.state)]).toEqual([
      2, 3, 0,
    ]);
    history.undo();
    history.undo();
    history.undo();
    expect(history.stepsTo(saved)).toBe(1);
    history.begin({ key: 'stroke', params: {} });
    expect(history.stepsTo(saved)).toBeNull();
    history.end();
    // A new step drops the redo that led to the saved state.
    history.record(map.write(1, 2));
    expect(history.stepsTo(saved)).toBeNull();
    expect(history.stepsTo(opening)).toBe(1);
  });

  it('counts only the undos back to a state: none on the redo side, past the limit or in a group', () => {
    const map = fakeMap(3);
    const history = createHistory({ ...UNLIMITED, maxSteps: 2 });
    const opening = history.state;
    history.record(map.write(0, 1));
    const first = history.state;
    history.record(map.write(1, 1));
    expect([history.undosTo(first), history.undosTo(opening), history.undosTo(history.state)]).toEqual([
      1, 2, 0,
    ]);
    // The undone step's state lies one redo away, which no undo reaches.
    const newest = history.state;
    history.undo();
    expect([history.stepsTo(newest), history.undosTo(newest)]).toEqual([1, null]);
    history.begin({ key: 'stroke', params: {} });
    expect(history.undosTo(first)).toBeNull();
    history.end();
    // A new step drops the redo; two over a limit of two leave the opening state behind.
    history.record(map.write(2, 1));
    expect(history.undosTo(newest)).toBeNull();
    history.record(map.write(2, 2));
    expect([history.undosTo(opening), history.undosTo(first)]).toEqual([null, 2]);
  });

  it('keeps a step whose undo or redo throws, its map as it was', () => {
    const map = fakeMap(2);
    const history = createHistory(UNLIMITED);
    let refuse = true;
    const guarded = (change: Change): Change => ({
      ...change,
      apply: () => {
        if (refuse) throw new Error('busy');
        change.apply();
      },
      revert: () => {
        if (refuse) throw new Error('busy');
        change.revert();
      },
    });
    history.begin({ key: 'stroke', params: {} });
    history.record(guarded(map.write(0, 7)));
    history.record(map.write(1, 8));
    history.end();

    expect(() => history.undo()).toThrow('busy');
    expect([map.cells, history.nextUndo?.name.key]).toEqual([[7, 8], 'stroke']);
    refuse = false;
    history.undo();
    refuse = true;
    expect(() => history.redo()).toThrow('busy');
    expect([map.cells, history.nextRedo?.name.key]).toEqual([[0, 0], 'stroke']);
  });

  it('offers no undo or redo while a group is open', () => {
    const map = fakeMap(2);
    const history = createHistory(UNLIMITED);
    history.record(map.write(0, 1));
    history.record(map.write(1, 1));
    history.undo();
    history.begin({ key: 'groundStroke', params: {} });
    expect(history.nextUndo).toBeNull();
    expect(history.nextRedo).toBeNull();
    expect(() => history.undo()).toThrow();
    expect(() => history.redo()).toThrow();
    history.end();
    expect(history.nextUndo?.name.key).toBe('paint');
  });

  it('refuses a nested begin and an end without begin', () => {
    const history = createHistory(UNLIMITED);
    expect(() => history.end()).toThrow();
    history.begin({ key: 'groundStroke', params: {} });
    expect(() => history.begin({ key: 'groundStroke', params: {} })).toThrow();
  });
});
