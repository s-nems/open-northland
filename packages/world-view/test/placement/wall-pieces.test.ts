import { STONE_WALL_PIECES } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  fittingPieces,
  type KitPiece,
  type LaidPiece,
  nextPiece,
  openJoints,
  pieceAfter,
  planPiece,
} from '../../src/placement/wall-pieces.js';

const KIT: readonly KitPiece[] = STONE_WALL_PIECES.map((piece, gfxIndex) => ({
  gfxIndex,
  joints: piece.joints,
  shape: piece.shape,
}));
const at = (name: string): number => STONE_WALL_PIECES.findIndex((piece) => piece.name === name);
const H = at('stone_wall_h');
const V = at('stone_wall_v');
const CORNER_1 = at('stone_wall_corner_01');
const CORNER_4 = at('stone_wall_corner_04');
const GATE_H = at('stone_gate_h');
const laid = (index: number, col: number, row: number): LaidPiece => ({
  col,
  row,
  joints: KIT[index]?.joints ?? [],
});

/** A horizontal piece on an even row; its neighbour to the east stands 5.5 nodes on and 3 rows down. */
const FIRST = laid(H, 40, 20);
const EAST = { col: 45, row: 23 };

describe('wall pieces', () => {
  it('hang the next piece on the open end nearest the cursor', () => {
    const open = openJoints([FIRST]);
    expect(open).toHaveLength(2);
    // The cursor rests a little east of the laid piece's anchor.
    expect(planPiece(KIT, H, open, 42, 21)).toMatchObject({ index: H, ...EAST });
    // Far from every end the piece lies under the cursor, as it does with snapping off.
    expect(planPiece(KIT, H, open, 80, 60)).toMatchObject({ col: 80, row: 60, joint: null });
    expect(planPiece(KIT, H, open, 42, 21, { free: true })).toMatchObject({ col: 42, row: 21, joint: null });
  });

  it('close an end once a piece continues it', () => {
    const open = openJoints([FIRST, laid(H, EAST.col, EAST.row)]);
    expect(open.map((end) => end.joint.toward)).toEqual([-1, 1]);
    expect(open.map((end) => end.piece)).toEqual([FIRST, expect.objectContaining(EAST)]);
  });

  it('offer at an end only the pieces that continue its line that way', () => {
    const east = openJoints([FIRST]).find((end) => end.joint.toward === 1);
    if (east === undefined) throw new Error('expected an eastern end');
    expect(fittingPieces(KIT, east.joint)).toEqual([H, CORNER_1, CORNER_4, GATE_H]);
    // A held piece of the other line gives way to the straight piece of this one.
    expect(planPiece(KIT, V, [east], 44, 22)?.index).toBe(H);
    // The turn key steps through what fits, then round again.
    expect(nextPiece(KIT, H, east.joint)).toBe(CORNER_1);
    expect(nextPiece(KIT, GATE_H, east.joint)).toBe(H);
    expect(nextPiece(KIT, KIT.length - 1, null)).toBe(0);
  });

  it('turn a corner onto the other line and run straight on from it', () => {
    const east = openJoints([FIRST]).find((end) => end.joint.toward === 1);
    if (east === undefined) throw new Error('expected an eastern end');
    const corner = planPiece(KIT, CORNER_1, [east], 44, 22);
    if (corner === null) throw new Error('expected a corner plan');
    // Measured on the pack's maps: this corner stands 5 nodes east and 2 rows south of the wall it ends.
    expect(corner).toMatchObject({ index: CORNER_1, col: 45, row: 22 });
    const open = openJoints([FIRST, laid(CORNER_1, corner.col, corner.row)]);
    const up = open.find((end) => end.joint.line === 'v');
    expect(up?.joint.toward).toBe(1);
    expect(pieceAfter(KIT, CORNER_1)).toBe(H);
    // The straight piece held after the corner gives way to the vertical one at the corner's free end.
    expect(planPiece(KIT, H, open, 48, 20)).toMatchObject({ index: V, col: 49, row: 18 });
  });

  it('close a wall into an end its next piece would miss', () => {
    // An end two corners shifted off the line the first piece runs on, a straight piece and a little
    // more ahead of it: no straight piece meets it, a run through two more corners does.
    const shifted = laid(H, 53, 34);
    const open = openJoints([FIRST, shifted]);
    const plan = planPiece(KIT, H, open, 46, 24, { laid: [FIRST, shifted] });
    const run = plan?.closing ?? [];
    expect(run.map((piece) => piece.index)).toEqual([H, CORNER_4, at('stone_wall_corner_02')]);
    expect(
      openJoints([FIRST, shifted, ...run.map((piece) => laid(piece.index, piece.col, piece.row))]),
    ).toEqual([
      expect.objectContaining({ piece: FIRST, joint: expect.objectContaining({ toward: -1 }) }),
      expect.objectContaining({ piece: shifted, joint: expect.objectContaining({ toward: 1 }) }),
    ]);

    // A held gate leads a run that starts with it.
    const gated = planPiece(KIT, GATE_H, open, 46, 24, { laid: [FIRST, shifted] });
    expect(gated?.closing?.map((piece) => piece.index)).toEqual([
      GATE_H,
      CORNER_4,
      at('stone_wall_corner_02'),
    ]);
  });
});
