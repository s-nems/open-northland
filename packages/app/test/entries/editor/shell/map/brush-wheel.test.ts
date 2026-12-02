// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest';
import { watchBrushWheel } from '../../../../../src/entries/editor/shell/map/brush-wheel.js';

function wheel(options: { sizes: boolean; brushed?: boolean }) {
  const canvas = document.body.appendChild(document.createElement('canvas'));
  const lifetime = new AbortController();
  const steps: number[] = [];
  const zooms: number[] = [];
  canvas.addEventListener('wheel', (event) => zooms.push(event.deltaY));
  watchBrushWheel(
    {
      canvas,
      sizes: () => options.sizes,
      brushed: () => options.brushed !== false,
      resize: (direction) => steps.push(direction),
    },
    lifetime.signal,
  );
  let time = 0;
  const roll = (deltaY: number, altKey = false) => {
    time += 1000;
    const event = new WheelEvent('wheel', { deltaY, altKey, bubbles: true, cancelable: true });
    Object.defineProperty(event, 'timeStamp', { value: time });
    canvas.dispatchEvent(event);
  };
  return { roll, steps, zooms, stop: () => lifetime.abort() };
}

afterEach(() => document.body.replaceChildren());

describe('the wheel over the map', () => {
  it('sizes the armed brush a step a notch where the toggle says so, and zooms with Alt', () => {
    const { roll, steps, zooms } = wheel({ sizes: true });
    roll(-100);
    roll(100);
    roll(-100, true);
    expect([steps, zooms]).toEqual([[1, -1], [-100]]);
  });

  it('zooms as before where the toggle says so, and sizes the brush with Alt', () => {
    const { roll, steps, zooms } = wheel({ sizes: false });
    roll(100);
    roll(-100, true);
    expect([steps, zooms]).toEqual([[1], [100]]);
  });

  it('zooms whatever the toggle while no tool with a brush is armed', () => {
    const { roll, steps, zooms } = wheel({ sizes: true, brushed: false });
    roll(100);
    roll(100, true);
    expect([steps, zooms]).toEqual([[], [100, 100]]);
  });
});
