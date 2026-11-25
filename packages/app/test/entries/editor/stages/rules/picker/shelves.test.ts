import { COMMON_RESULTS, catalogueEntries } from '@open-northland/editor/rules';
import { describe, expect, it } from 'vitest';
import { shelvesOf } from '../../../../../../src/entries/editor/stages/rules/picker/shelves.js';

describe("the picker's shelves", () => {
  it('opens on the most used, lists each category that holds an entry in order, and ends on all', () => {
    const goals = shelvesOf('goals');
    expect(goals.map((view) => view.shelf)).toEqual([
      'common',
      'flow',
      'players',
      'people',
      'places',
      'vehicles',
      'buildings',
      'goods',
      'map',
      'all',
    ]);
    expect(goals.at(-1)?.entries).toEqual(catalogueEntries('goals'));
    const results = shelvesOf('results');
    expect(results[0]?.entries).toBe(COMMON_RESULTS);
    const categories = results.slice(1, -1).reduce((sum, view) => sum + view.entries.length, 0);
    expect(categories).toBe(results.at(-1)?.entries.length);
  });
});
