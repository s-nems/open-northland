import { describe, expect, it } from 'vitest';
import {
  createDragJumpFilter,
  type DragStep,
  JUMP_FLOOR_PX,
  REFERENCE_FRAME_MS,
} from '../../src/camera/drag-jump-filter.js';

/** Which drag steps the jump filter applies, holds back, and drops as a browser-reported cursor warp. */

const FRAME = REFERENCE_FRAME_MS;
const NORMAL_PX = 40;
const step = (dx: number, dy = 0, dtMs: number | undefined = FRAME): DragStep => ({ dx, dy, dtMs });

const drag = () => {
  const filter = createDragJumpFilter();
  const applied: { dx: number; dy: number }[] = [];
  const dropped: string[] = [];
  const feed = (...steps: DragStep[]): void => {
    for (const s of steps) {
      const result = filter.step(s);
      applied.push({ dx: result.dx, dy: result.dy });
      if (result.dropped) dropped.push(result.dropped.reason);
    }
  };
  const total = (): number => applied.reduce((sum, a) => sum + a.dx, 0);
  return { filter, applied, dropped, feed, total };
};

describe('createDragJumpFilter', () => {
  it('passes ordinary and gradually quickening steps straight through', () => {
    const { feed, dropped, total } = drag();
    feed(step(10), step(NORMAL_PX), step(NORMAL_PX * 2), step(NORMAL_PX * 2.5), step(-NORMAL_PX * 2));
    expect(dropped).toEqual([]);
    expect(total()).toBe(10 + NORMAL_PX + NORMAL_PX * 2 + NORMAL_PX * 2.5 - NORMAL_PX * 2);
  });

  it('drops one jump between normal steps, which still apply', () => {
    const { feed, applied, dropped } = drag();
    feed(step(NORMAL_PX), step(JUMP_FLOOR_PX * 3), step(NORMAL_PX));
    expect(applied).toEqual([
      { dx: NORMAL_PX, dy: 0 },
      { dx: 0, dy: 0 },
      { dx: NORMAL_PX, dy: 0 },
    ]);
    expect(dropped).toEqual(['isolated']);
  });

  it('drops a jump and the jump back as one warp', () => {
    const { feed, dropped, total } = drag();
    const warp = JUMP_FLOOR_PX * 2;
    feed(step(NORMAL_PX), step(0, -warp), step(0, warp), step(NORMAL_PX));
    expect(dropped).toEqual(['reversal']);
    expect(total()).toBe(NORMAL_PX * 2);
  });

  it('applies a fast throw from rest once a second step confirms it, together with the first', () => {
    const { feed, applied, dropped } = drag();
    const throwPx = JUMP_FLOOR_PX * 2;
    feed(step(throwPx), step(throwPx), step(throwPx), step(NORMAL_PX));
    expect(applied).toEqual([
      { dx: 0, dy: 0 },
      { dx: throwPx * 2, dy: 0 },
      { dx: throwPx, dy: 0 },
      { dx: NORMAL_PX, dy: 0 },
    ]);
    expect(dropped).toEqual([]);
  });

  it('treats a long frame as spread motion, not a jump', () => {
    const { feed, dropped, total } = drag();
    const hitchFrames = 8;
    feed(step(NORMAL_PX), step(NORMAL_PX * hitchFrames, 0, FRAME * hitchFrames), step(NORMAL_PX));
    expect(dropped).toEqual([]);
    expect(total()).toBe(NORMAL_PX * (hitchFrames + 2));
  });
});
