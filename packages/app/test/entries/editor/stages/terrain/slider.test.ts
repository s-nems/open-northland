// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSlider } from '../../../../../src/entries/editor/stages/terrain/slider.js';

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe('a slider', () => {
  it('commits a value the pointer lets go of at once, and a run of key presses once when it ends', () => {
    vi.useFakeTimers();
    const committed: number[] = [];
    const slider = createSlider(
      'Natężenie',
      '',
      { least: 0, most: 100, step: 1 },
      () => {},
      (value) => committed.push(value),
    );
    document.body.append(slider.element);
    const input = slider.element.querySelector('input');
    if (input === null) throw new Error('a slider holds an input');
    input.value = '40';
    input.dispatchEvent(new Event('change'));
    expect(committed).toEqual([40]);
    for (const value of ['41', '42', '43']) {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
      input.value = value;
      input.dispatchEvent(new Event('change'));
    }
    expect(committed).toEqual([40]);
    vi.advanceTimersByTime(1000);
    expect(committed).toEqual([40, 43]);
  });
});
