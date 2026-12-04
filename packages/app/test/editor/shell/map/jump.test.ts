// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { JUMP_TARGET_PX, watchMapJumps } from '../../../../src/editor/shell/map/jump.js';

/** Things drawn at client x 100 and 200, the first as large as the jump takes at least, the second a
 *  pixel smaller. */
const DRAWN = [
  { x: 100, px: JUMP_TARGET_PX, name: 'house' },
  { x: 200, px: JUMP_TARGET_PX - 1, name: 'bush' },
];
/** A press and release this far apart is a drag. In px. */
const DRAG_PX = 20;

function watched() {
  const canvas = document.createElement('canvas');
  const state = { jumps: true, picking: false };
  const jumped: string[] = [];
  watchMapJumps(
    {
      canvas,
      jumps: () => state.jumps,
      picking: () => state.picking,
      spaceGrabs: () => false,
      claims: () => false,
      thingAt: (x, _y, leastPx) => DRAWN.find((each) => each.x === x && each.px >= leastPx)?.name ?? null,
      jump: (thing) => jumped.push(thing),
    },
    new AbortController().signal,
  );
  const click = (x: number, to = x): void => {
    canvas.dispatchEvent(new MouseEvent('pointerdown', { clientX: x, clientY: 0, button: 0, buttons: 1 }));
    canvas.dispatchEvent(new MouseEvent('pointerup', { clientX: to, clientY: 0, button: 0, buttons: 0 }));
  };
  return { state, jumped, click };
}

describe('a click on the map of a stage without a tool', () => {
  it('jumps to a thing drawn 12 px or more, never to a smaller one, and not for a drag', () => {
    const { jumped, click } = watched();
    click(100);
    click(200);
    click(100, 100 + DRAG_PX);
    expect(jumped).toEqual(['house']);
  });

  it('leaves the click to a pick the map waits for, and to a stage with a tool of its own', () => {
    const { state, jumped, click } = watched();
    state.picking = true;
    click(100);
    state.picking = false;
    state.jumps = false;
    click(100);
    expect(jumped).toEqual([]);
  });
});
