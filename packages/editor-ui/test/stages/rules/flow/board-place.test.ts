// @vitest-environment jsdom

import type { RuleFlow } from '@open-northland/editor/rules';
import type { RuleId } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { anchoredScroll, boardAnchor } from '../../../../src/stages/rules/flow/board-place.js';
import {
  cardRect,
  type FlowGrid,
  flowGrid,
  type ScrollBox,
} from '../../../../src/stages/rules/flow/layout.js';

const ids = (from: number, count: number): RuleId[] =>
  Array.from({ length: count }, (_, at) => `r${from + at}` as const);

/** Four step columns of 60 rules each; only the steps matter to the layout. */
const flow: RuleFlow = {
  steps: [ids(1, 60), ids(61, 60), ids(121, 60), ids(181, 60)],
  never: [],
  links: [],
  cards: new Map(),
};
const full = flowGrid(flow, 'full');
const rows = flowGrid(flow, 'compact');
const box: ScrollBox = { left: 200, top: 1200, width: 800, height: 500 };

/** Where rule `rule`'s middle stands in the view of `grid` scrolled to `left`, `top`, all in board px. */
function onScreen(grid: FlowGrid, rule: RuleId, left: number, top: number) {
  const place = grid.places.get(rule);
  if (place === undefined) throw new Error(`no card of ${rule}`);
  const rect = cardRect(grid, place);
  return { x: rect.x + rect.w / 2 - left, y: rect.y + rect.h / 2 - top };
}

describe("keeping the author's place on the board", () => {
  it('keeps the anchored card where it stood on screen across a level, as far as the grid scrolls', () => {
    const anchor = boardAnchor(full, box, ['r76']);
    const to = anchoredScroll(full, rows, box, box, anchor);
    expect(onScreen(rows, 'r76', to.left, to.top)).toEqual(anchor.at);
    // The same level and view leave the scroll where it was.
    expect(anchoredScroll(full, full, box, box, anchor)).toEqual({ left: box.left, top: box.top });
    // Near the grid's start a card cannot keep its place: the scroll stops at the edge.
    const start = { ...box, left: 0, top: 0 };
    expect(anchoredScroll(full, rows, start, start, boardAnchor(full, start, ['r2']))).toEqual({
      left: 0,
      top: 0,
    });
    // A card gone from the board holds the grid under its point instead.
    const gone = { kind: 'card', rule: 'r999', at: { x: 400, y: 250 } } as const;
    expect(anchoredScroll(full, full, box, box, gone)).toEqual({ left: box.left, top: box.top });
  });

  it('keeps the point under the pointer on screen as the board zooms', () => {
    // Twice as near, a board px before stands for half a board px of the view: the view holds half as
    // much of the board, and the point stands half as far into it.
    const ratio = 1 / 2;
    const pointer = { x: 300, y: 100 };
    const zoomedIn = { width: box.width * ratio, height: box.height * ratio };
    const to = anchoredScroll(full, full, box, zoomedIn, { kind: 'point', at: pointer }, ratio);
    expect([to.left + pointer.x * ratio, to.top + pointer.y * ratio].map(Math.round)).toEqual([
      box.left + pointer.x,
      box.top + pointer.y,
    ]);
    // A card anchor keeps the card's middle on the same screen point.
    const anchor = boardAnchor(full, box, ['r76']);
    const kept = anchoredScroll(full, full, box, zoomedIn, anchor, ratio);
    const stood = onScreen(full, 'r76', kept.left, kept.top);
    expect([stood.x / ratio, stood.y / ratio]).toEqual([anchor.at.x, anchor.at.y]);
  });
});
