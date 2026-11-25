import { describe, expect, it } from 'vitest';
import {
  clampPaneWidth,
  defaultPaneWidth,
  paneStartsOpen,
} from '../../../../src/entries/editor/shell/layout.js';

describe('the wide layout map pane', () => {
  it('keeps 260 px and leaves the workspace 620 px, opening at 30 % of the frame', () => {
    expect(clampPaneWidth(100, 1366)).toBe(260);
    expect(clampPaneWidth(900, 1366)).toBe(1366 - 620);
    expect(clampPaneWidth(500, 1366)).toBe(500);
    expect(defaultPaneWidth(1920)).toBe(576);
  });

  it('starts open in Rules from 1500 px of frame and closed elsewhere', () => {
    expect(paneStartsOpen('rules', 1500)).toBe(true);
    expect(paneStartsOpen('rules', 1499)).toBe(false);
    expect(paneStartsOpen('texts', 1920)).toBe(false);
  });
});
