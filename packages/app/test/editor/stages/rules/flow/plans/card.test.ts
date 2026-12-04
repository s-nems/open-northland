// @vitest-environment jsdom

import type { PlanCard, RuleFlow } from '@open-northland/editor/rules';
import { describe, expect, it } from 'vitest';
import { flowGrid } from '../../../../../../src/editor/stages/rules/flow/layout.js';
import { PLAN_TASK_LINES, planBand } from '../../../../../../src/editor/stages/rules/flow/plans/band.js';
import {
  type PlanCardSource,
  planCardView,
} from '../../../../../../src/editor/stages/rules/flow/plans/card.js';
import { loadEditorMessages } from '../../../../../../src/i18n/editor/index.js';

/** Past the cap by this many, so „+N” stands for one more. */
const PAST_CAP = 2;
const TASKS = PLAN_TASK_LINES + PAST_CAP;
const SEAT = 1;

const card: PlanCard = {
  seat: SEAT,
  standing: {},
  standingAt: [],
  rows: [
    {
      ref: 'c0',
      condition: 0,
      tasks: { attack: TASKS },
      taskAt: Array.from({ length: TASKS }, (_, at) => at),
      raisedBy: [],
    },
  ],
};

describe('a plan card', () => {
  it("lists a row's tasks up to the cap, then „+N” reaching the first task it hides", async () => {
    const words = (await loadEditorMessages('pol')).rules;
    const source: PlanCardSource = {
      words,
      tag: 'pl',
      seatChip: () => undefined,
      seatText: (seat) => `gracz ${seat}`,
      condition: () => 'warunek',
      task: (_, at) => ({ line: `zadanie ${at}`, sentence: `gdy warunek: zadanie ${at}` }),
      tasks: () => undefined,
    };
    const flow: RuleFlow = { steps: [['r1']], never: [], links: [], cards: new Map() };
    const band = planBand(flowGrid(flow, 'full'), [card], new Set());
    const place = band?.places[0];
    if (band === null || place === undefined) throw new Error('no place');
    const node = planCardView(source, card, place, band.metrics, false, false);
    const lines = [...node.querySelectorAll<HTMLElement>('[data-task]')];
    const listed = PLAN_TASK_LINES - 1;
    expect(lines.map((line) => [line.textContent, line.dataset.task, line.dataset.condition])).toEqual([
      ...Array.from({ length: listed }, (_, at) => [`zadanie ${at}`, String(at), 'c0']),
      [`+${TASKS - listed}`, String(listed), 'c0'],
    ]);
    expect(lines[0]?.dataset.tip).toBe('gdy warunek: zadanie 0');
    // The stylesheet draws the lines at the height the band places them by.
    expect(node.style.getPropertyValue('--editor-flow-plan-line')).toBe(`${band.metrics.line}px`);
    // The lines drawn fill the height the band gave the card: the seat, the row and its task lines.
    expect(node.querySelectorAll('.editor-flow__plan-line')).toHaveLength(2 + PLAN_TASK_LINES);
  });
});
