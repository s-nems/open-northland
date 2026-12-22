import { describe, expect, it } from 'vitest';
import { FLAT_VIEW_LETTER, FRAME_LETTER } from '../../src/shell/keys.js';
import { TOOL_IDS, TOOL_LETTERS } from '../../src/stages/terrain/tools.js';

describe('the help popover', () => {
  it('gives each Terrain tool a letter of its own, none the shell takes', () => {
    const letters = TOOL_IDS.map((id) => TOOL_LETTERS[id]);
    expect(new Set(letters).size).toBe(letters.length);
    expect(letters).not.toContain(FLAT_VIEW_LETTER);
    expect(letters).not.toContain(FRAME_LETTER);
  });
});
