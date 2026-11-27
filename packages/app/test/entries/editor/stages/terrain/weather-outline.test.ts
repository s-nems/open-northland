import { describe, expect, it } from 'vitest';
import { stackedLabel } from '../../../../../src/entries/editor/stages/terrain/weather-outline.js';

describe('the names of the weather frames', () => {
  const box = (left: number, top: number) => ({ left, top, right: left + 40, bottom: top + 10 });

  it('stacks a name under the names it would cover, and leaves one alone where it covers none', () => {
    const first = box(0, 0);
    const second = box(20, 5);
    expect(stackedLabel(box(100, 0), [first])).toEqual(box(100, 0));
    expect(stackedLabel(box(10, 0), [first])).toEqual(box(10, 10));
    expect(stackedLabel(box(10, 0), [first, second])).toEqual(box(10, 15));
  });
});
