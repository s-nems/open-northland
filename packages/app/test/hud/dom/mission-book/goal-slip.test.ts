// @vitest-environment jsdom

import { slipColumn } from '@open-northland/ui/layout/slip-column';
import type { MissionGoal } from '@open-northland/world/game/map/mission-brief';
import { afterEach, describe, expect, it } from 'vitest';
import { GoalMarks } from '../../../../src/hud/dom/mission-book/goal-marks.js';
import { createGoalSlip } from '../../../../src/hud/dom/mission-book/goal-slip.js';

const goals: readonly MissionGoal[] = [
  { key: 'g0', text: 'Call reinforcements three times.', emphasis: false, rule: 'authored', state: 'open' },
];

afterEach(() => document.body.replaceChildren());

describe('the goal slip in the column it shares', () => {
  it("hides under the open book without unrolling the map buttons' sheet", () => {
    const column = slipColumn(document.body);
    column.present('actions', true);
    const slip = createGoalSlip({
      plane: document.body,
      bookKey: () => null,
      onOpenBook: () => {},
      cue: () => {},
    });
    const marks = new GoalMarks();
    const dock = document.querySelector<HTMLElement>('.on-slip');
    slip.update(goals, marks, false, [], null);
    expect(column.open()).toBe('goals');
    slip.update(goals, marks, true, [], null);
    expect(dock?.hidden).toBe(true);
    expect(column.open()).toBe('goals');
    expect(document.querySelector('.on-slip__tab--open')).toBeNull();
    slip.update(goals, marks, false, [], null);
    expect(dock?.querySelector('[data-fold]')?.getAttribute('aria-expanded')).toBe('true');
  });
});
