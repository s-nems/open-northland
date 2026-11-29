import { describe, expect, it } from 'vitest';
import { POST_STRENGTH } from '../../../../src/content/map/palisade-rows.js';
import { wallStateLevel } from '../../../../src/entries/editor/view/wall-looks.js';

/** A post of the content: five states, one and a half pools of a 100-point row. */
const POST = { states: 5, scale: POST_STRENGTH, highest: 100 };

describe('a wall drawn by the landscape loader', () => {
  it('stands at the state the world draws it at: a fifth of its health per state, full from 80 %', () => {
    const levels = [100, 99, 80, 79, 60, 59, 40, 39, 20, 19, 1];
    expect(levels.map((level) => wallStateLevel(POST, level))).toEqual([5, 5, 5, 4, 4, 3, 3, 2, 2, 1, 1]);
  });
});
