// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { createEditorHold } from '../../../../src/entries/editor/shell/hold.js';

describe('the editor held still', () => {
  it('makes the panels and the map inert while held, and lets them go', () => {
    const frame = document.createElement('div');
    const canvas = document.createElement('canvas');
    const hold = createEditorHold([frame, canvas]);
    hold.set(true);
    expect([hold.held, frame.hasAttribute('inert'), canvas.hasAttribute('inert')]).toEqual([
      true,
      true,
      true,
    ]);
    hold.set(false);
    expect([hold.held, frame.hasAttribute('inert'), canvas.hasAttribute('inert')]).toEqual([
      false,
      false,
      false,
    ]);
  });
});
