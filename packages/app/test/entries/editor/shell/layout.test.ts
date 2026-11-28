import { describe, expect, it } from 'vitest';
import { clampPanelWidth } from '../../../../src/entries/editor/shell/layout.js';

describe('the panel beside the map', () => {
  it('keeps 300 px and leaves the map 120 px of the frame', () => {
    expect(clampPanelWidth(100, 1366)).toBe(300);
    expect(clampPanelWidth(1366, 1366)).toBe(1366 - 120);
    expect(clampPanelWidth(500, 1366)).toBe(500);
  });
});
