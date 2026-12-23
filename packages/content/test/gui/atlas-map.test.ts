import { describe, expect, it } from 'vitest';
import { type GuiFrameName, guiFrameIndex } from '../../src/gui/atlas-map.js';

describe('gui-atlas-map', () => {
  it('resolves a name to its index and throws on an unknown name', () => {
    expect(guiFrameIndex('overview_toggle_button')).toBe(145);
    // The runtime backstop for a caller that reached here with an unchecked string - the cast is
    // what such a caller looks like, since a typed one cannot compile.
    expect(() => guiFrameIndex('does_not_exist' as GuiFrameName)).toThrow(/no frame named/);
  });
});
