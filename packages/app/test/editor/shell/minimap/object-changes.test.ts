import { describe, expect, it } from 'vitest';
import { objectChanges } from '../../../../src/editor/shell/minimap/object-changes.js';

const TYPES = ['tree', 'stone', 'iron'];
const objects = (...placements: number[]) => ({ types: TYPES, placements: Int32Array.from(placements) });
const sorted = (changes: ArrayLike<number>) => {
  const quads: number[][] = [];
  for (let at = 0; at < changes.length; at += 4) quads.push(Array.from(changes).slice(at, at + 4));
  return quads.sort((a, b) => a.join().localeCompare(b.join()));
};

describe('objectChanges', () => {
  it('turns one world built anew into the next by what moved, wherever it stands in the list', () => {
    const before = objects(1, 1, 0, 2, 2, 0, 3, 3, 1, 9, 9, 2);
    // A tree grew on (5, 5) amid the list, the stone on (3, 3) went and a second iron joined (9, 9).
    const after = objects(1, 1, 0, 5, 5, 0, 2, 2, 0, 9, 9, 2, 9, 9, 2);
    expect(sorted(objectChanges(before, after)?.changes ?? [])).toEqual([
      [3, 3, 1, -1],
      [5, 5, 0, 1],
      [9, 9, 2, 1],
    ]);
  });

  it('finds nothing moved in the same set, in another order or the same object', () => {
    const before = objects(1, 1, 0, 2, 2, 1);
    expect(objectChanges(before, before)?.changes).toHaveLength(0);
    expect(objectChanges(before, objects(2, 2, 1, 1, 1, 0))?.changes).toHaveLength(0);
  });

  it('leaves a set whose types are named anew to be handed whole', () => {
    expect(objectChanges(objects(1, 1, 0), { types: ['stone'], placements: [1, 1, 0] })).toBeNull();
  });
});
