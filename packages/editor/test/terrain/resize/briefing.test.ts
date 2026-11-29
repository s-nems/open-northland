import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import { BriefingDocument } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { nodeShift, resizeFrame } from '../../../src/model/index.js';
import { movedBriefing } from '../../../src/terrain/resize/briefing.js';
import { openedFixture } from '../../fixtures/map.js';
import { movedApart, nodesIn, pathOf } from '../../support/node-walk.js';

/** The map the briefing shows: 160 x 140 nodes. */
const SIZE = { width: 80, height: 70 } as const;
/** The briefing's callback kinds: a view onto a node, onto a group of humans, and a spoken clip. */
const [ONTO_NODE, ONTO_HUMANS, VOICE] = [1000, 1001, 2000];
/** User icons: the map round a node, and the person of group number 7 on a card. */
const ICON_AT_NODE = (hx: number, hy: number): [number, number, number, number] => [1, hx, hy, 0];
const FIGURE: [number, number, number, number] = [0, 7, 0, 0];

/** A page laid out in the editor with a map view round a node near the north-west corner and one of a
 *  person, a converted page in two languages whose moves of the view look at a node near the north-west
 *  corner, one near the south-east corner, one off the map past its east, a group of humans, with a
 *  spoken clip and an English map view round a node near the south-east corner beside a figure, and an
 *  editor page whose one view shows a person. */
function briefing(): BriefingDocument {
  const { header } = openedFixture().map.main.briefing;
  const text = (value: string) => ({ kind: 'text', style: 'body', text: value }) as const;
  return BriefingDocument.parse({
    header,
    pages: [
      {
        id: 'pg1',
        label: 'Strona 1',
        layout: [
          { kind: 'title', text: 't1' },
          { kind: 'view', shows: { kind: 'node', hx: 10, hy: 12 } },
          { kind: 'view', shows: { kind: 'human', group: 'g1' } },
        ],
      },
      {
        id: 'pg2',
        label: 'Strona 2',
        converted: {
          eng: [
            { kind: 'callback', args: [ONTO_NODE, 10, 12] },
            text('Here.'),
            { kind: 'callback', args: [ONTO_NODE, 150, 130] },
            text('There.'),
            { kind: 'icons', icons: [ICON_AT_NODE(150, 130), FIGURE], align: 'center' },
          ],
          pol: [
            { kind: 'callback', args: [ONTO_NODE, 10, 12] },
            { kind: 'callback', args: [VOICE, 3, 0] },
            text('Tu.'),
            { kind: 'callback', args: [ONTO_HUMANS, 7, 0] },
            { kind: 'callback', args: [ONTO_NODE, 170, 20] },
            text('Daleko.'),
          ],
        },
      },
      {
        id: 'pg3',
        label: 'Strona 3',
        layout: [{ kind: 'view', shows: { kind: 'figure', group: 'g1' } }],
      },
    ],
  });
}

describe('moved briefing', () => {
  it('finds the views onto a node by their shape', () => {
    const shapes = new Set(nodesIn(briefing()).map(({ path, keys }) => `${pathOf(path)} ${keys.join(',')}`));
    expect([...shapes].sort()).toEqual([
      'pages.#.converted.eng.#.args 1,2',
      'pages.#.converted.eng.#.icons.# 1,2',
      'pages.#.converted.pol.#.args 1,2',
      'pages.#.layout.#.shows hx,hy',
    ]);
  });

  it('moves every view onto a node a growth keeps by two nodes a cell, and nothing else', () => {
    const before = briefing();
    for (const anchor of ['se', 'c', 'nw', 's'] as const) {
      const frame = resizeFrame(SIZE, { width: SIZE.width + 13, height: SIZE.height + 14, anchor });
      const moved = movedBriefing(before, SIZE, frame, nodeShift(frame));
      const [dx, dy] = [frame.west * HALF_CELLS_PER_CELL, frame.north * HALF_CELLS_PER_CELL];
      expect(movedApart(before, moved.briefing, dx, dy), anchor).toBeNull();
      expect([moved.cut, moved.strays, moved.cutMapViews, moved.strayMapViews], anchor).toEqual([0, 1, 0, 0]);
      // A page that shows no node stays the very page.
      expect(moved.briefing.pages[2], anchor).toBe(before.pages[2]);
    }
  });

  it('takes out a view onto a node a crop cuts off, and moves on one the old map did not hold', () => {
    // Keeps nodes 40..159 across and 20..139 down.
    const frame = resizeFrame(SIZE, { width: 60, height: 60, anchor: 'se' });
    const { briefing: moved, ...counts } = movedBriefing(briefing(), SIZE, frame, nodeShift(frame));
    // The move onto the cut corner that both languages hold counts once.
    expect(counts).toEqual({ cut: 1, strays: 1, cutMapViews: 1, strayMapViews: 0 });
    const made = moved.pages[0];
    expect(made !== undefined && 'layout' in made ? made.layout : null).toEqual([
      { kind: 'title', text: 't1' },
      { kind: 'view', shows: { kind: 'human', group: 'g1' } },
    ]);
    const page = moved.pages[1];
    expect(page !== undefined && 'converted' in page ? page.converted : null).toEqual({
      eng: [
        { kind: 'text', style: 'body', text: 'Here.' },
        { kind: 'callback', args: [ONTO_NODE, 110, 110] },
        { kind: 'text', style: 'body', text: 'There.' },
        { kind: 'icons', icons: [ICON_AT_NODE(110, 110), FIGURE], align: 'center' },
      ],
      pol: [
        { kind: 'callback', args: [VOICE, 3, 0] },
        { kind: 'text', style: 'body', text: 'Tu.' },
        { kind: 'callback', args: [ONTO_HUMANS, 7, 0] },
        { kind: 'callback', args: [ONTO_NODE, 130, 0] },
        { kind: 'text', style: 'body', text: 'Daleko.' },
      ],
    });
    expect(BriefingDocument.safeParse(moved).success).toBe(true);
  });

  it('answers the very briefing a resize that moves no view leaves as it was', () => {
    const before = briefing();
    const frame = resizeFrame(SIZE, { width: SIZE.width + 5, height: SIZE.height + 5, anchor: 'nw' });
    expect(movedBriefing(before, SIZE, frame, nodeShift(frame)).briefing).toBe(before);
  });
});
