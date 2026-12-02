import { describe, expect, it } from 'vitest';
import {
  clampPanelWidth,
  PLAYERS_DETAIL_MIN_PX,
  PLAYERS_LIST_MIN_PX,
  panelMinimum,
  RULES_LIST_MIN_PX,
  RULES_OPENED_MIN_PX,
} from '../../../../../src/entries/editor/shell/frame/layout.js';

describe('the panel beside the map', () => {
  it('keeps 300 px and leaves the map 120 px of the frame', () => {
    expect(clampPanelWidth(100, 1366)).toBe(300);
    expect(clampPanelWidth(1366, 1366)).toBe(1366 - 120);
    expect(clampPanelWidth(500, 1366)).toBe(500);
  });

  it('holds the Reguły columns side by side on that stage, and lets them go while the list steps aside', () => {
    expect(panelMinimum('rules', false)).toBeGreaterThanOrEqual(RULES_LIST_MIN_PX + RULES_OPENED_MIN_PX);
    expect(panelMinimum('rules', true)).toBe(clampPanelWidth(0, 1366));
    expect(panelMinimum('terrain', false)).toBe(clampPanelWidth(0, 1366));
  });

  it('holds the Gracze columns side by side on that stage, an armed map included', () => {
    for (const armed of [false, true])
      expect(panelMinimum('players', armed)).toBeGreaterThanOrEqual(
        PLAYERS_LIST_MIN_PX + PLAYERS_DETAIL_MIN_PX,
      );
  });
});
