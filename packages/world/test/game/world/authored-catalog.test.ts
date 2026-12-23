import type { AuthoredJoinRows } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import type { AuthoredPlacement } from '../../../src/game/world/index.js';
import { authoredCatalogExtras } from '../../../src/game/world/index.js';

const building = (typeId: number, tribe = 1): AuthoredPlacement => ({
  kind: 'building',
  look: 0,
  stage: 0,
  typeId,
  tribe,
  x: 0,
  y: 0,
});
const human = (jobType: number, tribe = 1): AuthoredPlacement => ({
  kind: 'human',
  jobType,
  tribe,
  x: 0,
  y: 0,
});
const animal = (tribe: number): AuthoredPlacement => ({ kind: 'animal', tribe, x: 0, y: 0 });

const ROWS: AuthoredJoinRows = {
  buildings: [
    { typeId: 7, id: 'smithy', kind: 'workplace' },
    { typeId: 9, id: 'longhouse', kind: 'home' },
    { typeId: 11, id: 'watchtower' },
    { typeId: 13 },
  ],
};

describe('authored catalog extras', () => {
  it('names placed buildings from the IR rows, carrying an authored kind', () => {
    const extras = authoredCatalogExtras([building(9), building(11)], ROWS);

    expect(extras.buildings).toEqual([
      { typeId: 9, id: 'longhouse', kind: 'home' },
      // No kind in the IR row: the sandbox assembler owns that default, not this fold.
      { typeId: 11, id: 'watchtower' },
    ]);
  });

  it('collects the tribes of every placement kind, herds included', () => {
    const extras = authoredCatalogExtras([building(7, 2), human(4, 1), human(4, 2), animal(5)], ROWS);

    expect(extras.tribes).toEqual([
      { typeId: 1, id: 'tribe_1' },
      { typeId: 2, id: 'tribe_2' },
      { typeId: 5, id: 'tribe_5' },
    ]);
  });
});
