import type { SubMapId } from '@open-northland/data';
import type { MapModel, ModelChange } from '@open-northland/editor/model';
import { describe, expect, it } from 'vitest';
import { keptScopes } from '../../src/view/kept-scopes.js';

const CAVE = 'cave' as SubMapId;

/** A model that tells its listeners the changes `tell` is given. */
function changingModel() {
  const listeners = new Set<(change: ModelChange) => void>();
  const model: Pick<MapModel, 'listen'> = {
    listen(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const tell = (change: ModelChange): void => {
    for (const listener of listeners) listener(change);
  };
  return { model, listeners, tell };
}

/** A scope that notes when it is let go, its context lost while `lost` says so. */
function scope(subMap: SubMapId | null, gone: (SubMapId | null)[], lost = () => false) {
  return { subMap, contextLost: lost, dispose: () => gone.push(subMap) };
}

describe('the scope a view left for another', () => {
  it('waits for the way back, which takes it once', () => {
    const gone: (SubMapId | null)[] = [];
    const scopes = keptScopes(changingModel().model);
    const main = scope(null, gone);
    scopes.park(main, CAVE);

    expect(scopes.take(CAVE)).toBeNull();
    expect(scopes.take(null)).toBe(main);
    expect(scopes.take(null)).toBeNull();
    expect(gone).toEqual([]);
  });

  it('lets a scope go once its terrain is replaced or its sub-map leaves the map', () => {
    const gone: (SubMapId | null)[] = [];
    const { model, tell } = changingModel();
    const scopes = keptScopes(model);
    scopes.park(scope(CAVE, gone), null);
    tell({ kind: 'terrain', subMap: null, moved: { columns: 0, rows: 0 }, parts: [] });
    expect(gone).toEqual([]);
    tell({ kind: 'subMap', subMap: CAVE, listed: false, parts: [] });
    expect(gone).toEqual([CAVE]);
    expect(scopes.take(CAVE)).toBeNull();

    scopes.park(scope(null, gone), CAVE);
    tell({ kind: 'terrain', subMap: null, moved: { columns: 1, rows: 0 }, parts: [] });
    expect(gone).toEqual([CAVE, null]);
  });

  it('lets a scope go on the way back while its context is lost, and keeps one that got it back', () => {
    const gone: (SubMapId | null)[] = [];
    const scopes = keptScopes(changingModel().model);
    let lost = true;
    const main = scope(null, gone, () => lost);
    scopes.park(main, CAVE);
    lost = false;
    expect(scopes.take(null)).toBe(main);
    scopes.park(main, CAVE);
    lost = true;
    expect(scopes.take(null)).toBeNull();
    expect(gone).toEqual([null]);
  });
});
