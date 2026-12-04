import { describe, expect, it } from 'vitest';
import { makeGhostPlotAt } from '../../../src/view/placement/ghost-plot.js';

const FOOTPRINT = {
  blocked: [
    { dx: 0, dy: 0 },
    { dx: -1, dy: 1 },
  ],
  familyBody: [],
  reserved: [],
  door: { dx: 0, dy: 1 },
  workArea: [],
};

describe('makeGhostPlotAt', () => {
  it('translates the body and the door onto the anchor, an odd row shifting its odd offsets east', () => {
    const plotAt = makeGhostPlotAt();

    expect(plotAt(FOOTPRINT, 10, 4)).toEqual({
      cells: [
        { col: 10, row: 4 },
        { col: 9, row: 5 },
      ],
      door: { col: 10, row: 5 },
    });
    expect(plotAt(FOOTPRINT, 10, 5)).toEqual({
      cells: [
        { col: 10, row: 5 },
        { col: 10, row: 6 },
      ],
      door: { col: 11, row: 6 },
    });
  });

  it('adds the ground the later levels grow onto, only where they outgrow the body', () => {
    const grownBody = [...FOOTPRINT.blocked, { dx: 1, dy: 0 }];
    const plotAt = makeGhostPlotAt();

    expect(plotAt({ ...FOOTPRINT, familyBody: grownBody }, 10, 4)?.grown).toEqual([
      { col: 10, row: 4 },
      { col: 9, row: 5 },
      { col: 11, row: 4 },
    ]);
    expect(plotAt({ ...FOOTPRINT, familyBody: FOOTPRINT.blocked }, 10, 4)?.grown).toBeUndefined();
  });

  it('hands the same plot back while the cursor rests on a node', () => {
    const plotAt = makeGhostPlotAt();

    expect(plotAt(FOOTPRINT, 10, 4)).toBe(plotAt(FOOTPRINT, 10, 4));
  });

  it('marks no plot for a footprint that blocks nothing', () => {
    const plotAt = makeGhostPlotAt();
    expect(plotAt(undefined, 10, 4)).toBeUndefined();
    expect(plotAt({ ...FOOTPRINT, blocked: [] }, 10, 4)).toBeUndefined();
  });
});
