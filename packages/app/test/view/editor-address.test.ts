import { describe, expect, it } from 'vitest';
import { editorEntry, REFUSALS_STAGE } from '../../src/view/editor-address.js';

describe('editorEntry', () => {
  it('opens the first screen, a map, or a map on a stage', () => {
    expect(editorEntry()).toBe('?editor');
    expect(editorEntry('walhalla')).toBe('?editor=walhalla');
    expect(editorEntry('walhalla', REFUSALS_STAGE)).toBe('?editor=walhalla&stage=check');
  });
});
