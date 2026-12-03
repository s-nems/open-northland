import { describe, expect, it } from 'vitest';
import { COMMON_RESULTS, catalogueEntries, familyOf } from '../../src/rules/index.js';
import { shelvesOf } from '../../src/rules/shelves.js';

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
    expect(goals.at(-1)?.members).toEqual(catalogueEntries('goals'));
    const results = shelvesOf('results');
    expect(results[0]?.entries).toBe(COMMON_RESULTS);
    const categories = results.slice(1, -1).reduce((sum, view) => sum + view.members.length, 0);
    expect(categories).toBe(results.at(-1)?.members.length);
  });

  it('lists a family once, by its head, and finds each of its kinds among the members', () => {
    for (const table of ['goals', 'results'] as const) {
      const all = shelvesOf(table).at(-1);
      const listed = (all?.entries ?? []).map((entry) => entry.kind);
      expect(new Set(listed).size).toBe(listed.length);
      for (const entry of all?.members ?? []) {
        const family = entry.table === 'shortcuts' ? null : familyOf(entry.table, entry.kind);
        expect(listed).toContain(family === null ? entry.kind : family.kinds[0]);
        if (family !== null && entry.kind !== family.kinds[0]) expect(listed).not.toContain(entry.kind);
      }
    }
    const people = shelvesOf('results').find((view) => view.shelf === 'people');
    const kinds = people?.entries.map((entry) => entry.kind);
    expect(kinds).toContain('spawnPeople');
    expect(kinds).not.toContain('spawnAnimal');
  });
});
