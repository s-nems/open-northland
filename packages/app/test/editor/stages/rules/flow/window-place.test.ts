// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import {
  firstPlaces,
  maximisedBox,
  movedTo,
  pressDock,
  pressMaximise,
} from '../../../../../src/editor/stages/rules/flow/window-place.js';

const full = { left: 0, top: 52, width: 1600, height: 908 };
const docked = { left: 0, top: 52, width: 400, height: 908 };
const placed = { left: 200, top: 100, width: 600, height: 400 };
const maximised = () => full;
const dock = () => docked;

describe('where the flow window stands', () => {
  it('fills the whole width between the bars, measured round the map view', () => {
    const frame = document.createElement('div');
    const view = document.createElement('main');
    Object.defineProperty(frame, 'offsetWidth', { value: 1600 });
    frame.getBoundingClientRect = () => new DOMRect(0, 0, 1600, 1000);
    view.getBoundingClientRect = () => new DOMRect(400, 52, 1200, 908);
    expect(maximisedBox(frame, view)).toEqual(full);
  });

  it('opens maximised and leaves it for the box the author left, or a smaller one centred', () => {
    const first = firstPlaces();
    expect(first.at).toBe('maximised');
    const restored = pressMaximise(first, maximised);
    expect(restored.at).toEqual({ left: 200, top: 165.5, width: 1200, height: 681 });

    const free = movedTo(placed);
    const up = pressMaximise(free, maximised);
    expect(up).toEqual({ at: 'maximised', free: placed, undock: null });
    expect(pressMaximise(up, maximised).at).toEqual(placed);
  });

  it('turns docking off as it maximises and back, each going back where it came from', () => {
    // Docked from a free box, maximised, then restored: the free box.
    const dockedFree = pressDock(movedTo(placed), dock);
    expect(dockedFree).toEqual({ at: docked, free: placed, undock: placed });
    const up = pressMaximise(dockedFree, maximised);
    expect(up).toEqual({ at: 'maximised', free: placed, undock: null });
    expect(pressMaximise(up, maximised).at).toEqual(placed);

    // Docked from maximised, then undocked: maximised again.
    const dockedFull = pressDock(up, dock);
    expect(dockedFull.at).toEqual(docked);
    expect(pressDock(dockedFull, dock)).toEqual(up);

    // A drag leaves both.
    expect(movedTo(placed)).toEqual({ at: placed, free: placed, undock: null });
  });
});
