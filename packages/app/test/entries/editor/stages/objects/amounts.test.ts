import type { LandscapeKind } from '@open-northland/editor/objects';
import { describe, expect, it } from 'vitest';
import { depositUnits, objectMeasure } from '../../../../../src/entries/editor/stages/objects/amounts.js';
import type {
  CatalogueEntry,
  LevelField,
} from '../../../../../src/entries/editor/stages/objects/catalogue.js';

/** A landscape entry of the catalogue: its kind of `category` and what its level means. */
function entry(name: string, category: LandscapeKind['category'], level: LevelField): CatalogueEntry {
  return {
    thing: 'landscape',
    kind: {
      name,
      category,
      ground: { anywhere: false, land: true, water: false },
      ownable: false,
      highest: 6,
      states: 6,
    },
    label: name,
    gameName: null,
    level,
    group: null,
    rarelyPlaced: false,
    size: null,
    bodyCells: 0,
    alike: null,
    search: { name: [], graphic: [], category: [] },
  };
}

describe('what the comparison makes of the Obiekty catalogue', () => {
  it('counts a tree, the units of a rock and of a deposit by the game’s name of its good, and nothing else', () => {
    const rock = entry('rock 01', 'rocks', { kind: 'amount', good: 'Kamień', goodId: 'stone' });
    const measure = objectMeasure([
      entry('tree 01', 'trees', { kind: 'growth' }),
      rock,
      entry('iron 01', 'deposits', { kind: 'amount', good: 'Żelazo', goodId: 'iron' }),
      entry('boulder 01', 'rocks', { kind: 'size' }),
      entry('flowers 01', 'other', { kind: 'fixed' }),
    ]);
    if (rock.thing !== 'landscape') throw new Error('the rock is a landscape kind');
    expect(measure('tree 01', 1)).toEqual({ column: 'trees' });
    expect(measure('rock 01', 3)).toEqual({ column: 'stone', units: depositUnits(rock.kind, 3) });
    expect(measure('iron 01', 6)).toEqual({
      column: 'deposits',
      good: 'Żelazo',
      units: depositUnits(rock.kind, 6),
    });
    expect(measure('boulder 01', 1)).toBeUndefined();
    expect(measure('flowers 01', 1)).toBeUndefined();
  });
});
