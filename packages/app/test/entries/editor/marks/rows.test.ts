import { describe, expect, it } from 'vitest';
import type { MemberMark } from '../../../../src/entries/editor/marks/layer.js';
import { membersIn, rowsOf } from '../../../../src/entries/editor/marks/rows.js';

const member = (hx: number, hy: number): MemberMark => ({
  hx,
  hy,
  round: true,
  colour: 0,
  label: null,
  lit: false,
});

describe('the member marks by row', () => {
  it('finds only the members inside a box of nodes', () => {
    const rows = rowsOf([member(1, 1), member(5, 1), member(2, 3), member(2, 900), member(-4, 2)]);
    expect(membersIn(rows, { x0: 0, x1: 4, y0: 0, y1: 3 }).map(({ hx, hy }) => [hx, hy])).toEqual([
      [1, 1],
      [2, 3],
    ]);
    expect(membersIn(rows, { x0: 0, x1: 10, y0: 4, y1: 8 })).toEqual([]);
  });
});
