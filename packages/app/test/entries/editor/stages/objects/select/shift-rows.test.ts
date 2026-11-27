import { placedNode } from '@open-northland/editor/model';
import { placeOfNode, shiftBetween } from '@open-northland/editor/objects';
import { describe, expect, it } from 'vitest';
import { shiftRows } from '../../../../../../src/entries/editor/stages/objects/select/shift-rows.js';

/** Nodes of a copy, several on one row and one node twice, as a unit and an object share one. */
const NODES = [
  { hx: 3, hy: 2 },
  { hx: 9, hy: 2 },
  { hx: 5, hy: 3 },
  { hx: 5, hy: 3 },
  { hx: 4, hy: 7 },
  { hx: 12, hy: 8 },
];
const ANCHOR = { hx: 6, hy: 5 };

describe('the shifts of a copy kept by row', () => {
  it('find the nodes they land on in a range, as a pass over them all does', () => {
    const shifts = NODES.map((node) => shiftBetween(ANCHOR, node));
    const rows = shiftRows(shifts);
    const key = ({ hx, hy }: { hx: number; hy: number }) => `${hx},${hy}`;
    for (const to of [ANCHOR, { hx: 7, hy: 6 }, { hx: 2, hy: 11 }])
      for (const range of [
        { x0: 0, x1: 20, y0: 0, y1: 20 },
        { x0: 5, x1: 9, y0: 3, y1: 8 },
        { x0: 30, x1: 40, y0: 0, y1: 4 },
      ]) {
        const place = placeOfNode(to.hx, to.hy);
        const all = shifts
          .map((shift) => placedNode(place, shift.du, shift.dv))
          .filter(({ hx, hy }) => hx >= range.x0 && hx <= range.x1 && hy >= range.y0 && hy <= range.y1);
        expect(rows.within(place, range).map(key).sort()).toEqual(all.map(key).sort());
      }
    expect(shiftRows([]).within(placeOfNode(0, 0), { x0: 0, x1: 4, y0: 0, y1: 4 })).toEqual([]);
  });
});
