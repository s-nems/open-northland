import { LandscapeGfx } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { resolveLandscapeGroups } from '../../../src/stages/ir/landscape-groups.js';

describe('resolveLandscapeGroups', () => {
  const gfx = ['shrub 01', 'Stone 02', 'shrub 01'].map((editName, index) =>
    LandscapeGfx.parse({ index, editName }),
  );

  it("spells each item as its graphic's record does, leaving out items and groups no record places", () => {
    const groups = resolveLandscapeGroups(
      [
        {
          name: 'Mixed',
          items: [
            { graphic: 'Shrub 01', level: 2, weight: 5 },
            { graphic: 'stone 02', level: 1, weight: 1 },
            { graphic: 'missing 01', level: 1, weight: 1 },
          ],
        },
        { name: 'Gone', items: [{ graphic: 'missing 02', level: 1, weight: 1 }] },
      ],
      gfx,
    );
    expect(groups).toEqual([
      {
        name: 'Mixed',
        items: [
          { graphic: 'shrub 01', level: 2, weight: 5 },
          { graphic: 'Stone 02', level: 1, weight: 1 },
        ],
      },
    ]);
  });
});
