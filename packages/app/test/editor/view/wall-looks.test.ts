import { describe, expect, it } from 'vitest';
import { POST_STRENGTH } from '../../../src/content/map/palisade-rows.js';
import type { MapObjectsData } from '../../../src/content/object-gfx/objects.js';
import { wallStateLevel, withWallLooks } from '../../../src/editor/view/wall-looks.js';

/** A post of the content: five states, one and a half pools of a 100-point row. */
const POST = { states: 5, scale: POST_STRENGTH, highest: 100 };

describe('a wall drawn by the landscape loader', () => {
  it('stands at the state the world draws it at: a fifth of its health per state, full from 80 %', () => {
    const levels = [100, 99, 80, 79, 60, 59, 40, 39, 20, 19, 1];
    expect(levels.map((level) => wallStateLevel(POST, level))).toEqual([5, 5, 5, 4, 4, 3, 3, 2, 2, 1, 1]);
  });

  it('hands the loader the rest of the list as it came, the tints with it', async () => {
    const listed: MapObjectsData[] = [];
    const load = withWallLooks((objects) => {
      listed.push(objects);
      return Promise.resolve({ sprites: [], byPlacement: new Map() });
    }, {});
    const objects = { types: ['tree'], placements: [2, 2, 0], levels: [1], tints: [17] };
    await load(objects);
    expect(listed).toEqual([objects]);
  });
});
