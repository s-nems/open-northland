// @vitest-environment jsdom

import type { RuleFlow } from '@open-northland/editor/rules';
import type { RuleId } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import {
  anchoredScroll,
  boardAnchor,
  createBoardPlace,
} from '../../../../../src/editor/stages/rules/flow/board-place.js';
import {
  cardRect,
  type FlowGrid,
  flowGrid,
  type ScrollBox,
} from '../../../../../src/editor/stages/rules/flow/layout.js';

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
  it('anchors on the first preferred card in view, else the card at the middle, else the grid there', () => {
    const middle = boardAnchor(full, box, []);
    expect(middle.kind).toBe('card');
    // r1 stands above the view; r76 in it.
    const preferred = boardAnchor(full, box, ['r1', null, 'r76']);
    expect(preferred).toEqual({ kind: 'card', rule: 'r76', at: onScreen(full, 'r76', box.left, box.top) });
    // Past the last row there is no card at the middle.
    const below = { ...box, top: full.height };
    expect(boardAnchor(full, below, [])).toEqual({ kind: 'point', at: { x: 400, y: 250 } });
    const pointer = { x: 10, y: 20 };
    expect(boardAnchor(full, box, ['r76'], pointer)).toEqual({ kind: 'point', at: pointer });
  });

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

  it('keeps the share of the view of a card a shrinking view would leave out', () => {
    const anchor = { kind: 'card', rule: 'r76', at: { x: 700, y: 250 } } as const;
    const narrow = { width: 400, height: 500 };
    const to = anchoredScroll(full, full, box, narrow, anchor);
    expect(onScreen(full, 'r76', to.left, to.top)).toEqual({ x: 350, y: 250 });
    // A card the narrower view still holds keeps its very place.
    const near = { kind: 'card', rule: 'r76', at: { x: 200, y: 250 } } as const;
    const kept = anchoredScroll(full, full, box, narrow, near);
    expect(onScreen(full, 'r76', kept.left, kept.top)).toEqual({ x: 200, y: 250 });
  });

  it('scrolls the view back to the anchored card after a change that reset it, in scroll px', () => {
    const scroll = document.createElement('div');
    let scale = 1;
    scroll.scrollLeft = box.left;
    scroll.scrollTop = box.top;
    let grid = full;
    let scrolled = 0;
    const place = createBoardPlace({
      scroll,
      grid: () => grid,
      box: () => ({
        left: scroll.scrollLeft / scale,
        top: scroll.scrollTop / scale,
        width: box.width / scale,
        height: box.height / scale,
      }),
      scale: () => scale,
      scrolled: () => {
        scrolled += 1;
      },
    });
    const before = onScreen(full, 'r76', box.left, box.top);
    place.keep(
      () => {
        grid = rows;
        scroll.scrollLeft = 0;
        scroll.scrollTop = 0;
      },
      { prefer: ['r76'] },
    );
    expect(onScreen(rows, 'r76', scroll.scrollLeft, scroll.scrollTop)).toEqual(before);
    expect(scrolled).toBe(1);
    // A change that moves nothing scrolls nothing.
    place.keep(() => {});
    expect(scrolled).toBe(1);
    // Zoomed in, the card stays on the same screen point: its board px times the scale.
    place.keep(
      () => {
        scale = 2;
      },
      { prefer: ['r76'] },
    );
    const zoomed = onScreen(rows, 'r76', scroll.scrollLeft / scale, scroll.scrollTop / scale);
    expect([zoomed.x * scale, zoomed.y * scale]).toEqual([before.x, before.y]);
  });
});
