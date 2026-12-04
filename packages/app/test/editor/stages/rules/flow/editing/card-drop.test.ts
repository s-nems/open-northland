import type { RuleFlow } from '@open-northland/editor/rules';
import { describe, expect, it } from 'vitest';
import { cardDrop } from '../../../../../../src/editor/stages/rules/flow/editing/card-drop.js';
import { cardRect, flowGrid } from '../../../../../../src/editor/stages/rules/flow/layout.js';

/** Three step columns, the first holding three rules, and the never column. */
const flow: RuleFlow = {
  steps: [['r1', 'r2', 'r3'], ['r4'], ['r5', 'r6']],
  never: ['r7'],
  links: [],
  cards: new Map(),
};
const grid = flowGrid(flow, 'full');
const middleOf = (column: number, row: number) => {
  const rect = cardRect(grid, { column, row });
  return { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 };
};

describe('dropping a dragged card', () => {
  it('reorders in its own column at the line between the cards round the pointer', () => {
    const r5 = { column: 2, row: 0 };
    const below = middleOf(2, 1);
    expect(cardDrop(grid, r5, { ...below, y: below.y + 1 })).toEqual({ kind: 'order', line: 2 });
    expect(cardDrop(grid, r5, { ...below, y: below.y - 1 })).toEqual({ kind: 'order', line: 1 });
    // Above the first card and past the last the line stops at the column's ends.
    expect(cardDrop(grid, r5, { ...below, y: 0 })).toEqual({ kind: 'order', line: 0 });
    expect(cardDrop(grid, r5, { ...below, y: grid.height * 2 })).toEqual({ kind: 'order', line: 2 });
  });

  it('switches the start state into or out of the first column, and takes nothing elsewhere', () => {
    const r4 = { column: 1, row: 0 };
    expect(cardDrop(grid, r4, middleOf(0, 2))).toEqual({ kind: 'start', inStart: true });
    expect(cardDrop(grid, r4, middleOf(2, 0))).toBeNull();
    const r2 = { column: 0, row: 1 };
    // A card of the first column reorders there and switches off anywhere else.
    expect(cardDrop(grid, r2, middleOf(0, 0))).toEqual({ kind: 'order', line: 1 });
    expect(cardDrop(grid, r2, middleOf(3, 0))).toEqual({ kind: 'start', inStart: false });
    // A neighbourhood without the script's first column has no start state to change.
    const part = flowGrid(flow, 'full', false);
    expect(cardDrop(part, r4, middleOf(0, 0))).toBeNull();
  });
});
