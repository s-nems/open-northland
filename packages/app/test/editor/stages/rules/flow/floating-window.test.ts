import { describe, expect, it } from 'vitest';
import {
  fittedBox,
  keptBox,
  resizedBox,
} from '../../../../../src/editor/stages/rules/flow/floating-window.js';

describe('a floating window', () => {
  const least = { width: 200, height: 100 };
  const frame = { width: 800, height: 600 };
  const box = { left: 100, top: 100, width: 300, height: 200 };

  it('keeps its size between its least and the frame, its whole head inside the frame while dragged', () => {
    const head = 50;
    expect(keptBox({ left: 10, top: 10, width: 50, height: 2000 }, least, frame, head)).toEqual({
      left: 10,
      top: 10,
      width: 200,
      height: 600,
    });
    expect(keptBox({ left: -900, top: -40, width: 300, height: 200 }, least, frame, head)).toEqual({
      left: 0,
      top: 0,
      width: 300,
      height: 200,
    });
    // Its body may run past the bottom; its head and both sides stay in.
    expect(keptBox({ left: 2000, top: 2000, width: 300, height: 200 }, least, frame, head)).toEqual({
      left: 500,
      top: 550,
      width: 300,
      height: 200,
    });
  });

  it('fits wholly inside a frame that shrank, never larger than it', () => {
    expect(fittedBox({ left: 500, top: 400, width: 300, height: 200 }, least, frame)).toEqual({
      left: 500,
      top: 400,
      width: 300,
      height: 200,
    });
    expect(
      fittedBox({ left: 500, top: 400, width: 300, height: 200 }, least, { width: 600, height: 450 }),
    ).toEqual({ left: 300, top: 250, width: 300, height: 200 });
    // A frame under the least size cuts the least too.
    expect(fittedBox(box, least, { width: 150, height: 80 })).toEqual({
      left: 0,
      top: 0,
      width: 150,
      height: 80,
    });
  });

  it('sizes by each edge, the opposite edge staying, at least its least size', () => {
    expect(resizedBox(box, 'w', 40, 99, least, frame)).toEqual({
      left: 140,
      top: 100,
      width: 260,
      height: 200,
    });
    expect(resizedBox(box, 'e', 40, 99, least, frame)).toEqual({
      left: 100,
      top: 100,
      width: 340,
      height: 200,
    });
    expect(resizedBox(box, 'n', 99, -30, least, frame)).toEqual({
      left: 100,
      top: 70,
      width: 300,
      height: 230,
    });
    expect(resizedBox(box, 's', 99, 30, least, frame)).toEqual({
      left: 100,
      top: 100,
      width: 300,
      height: 230,
    });
    // Past the least size the dragged edge stops; the right edge stays where it was.
    expect(resizedBox(box, 'w', 250, 0, least, frame)).toEqual({
      left: 200,
      top: 100,
      width: 200,
      height: 200,
    });
  });

  it('sizes by each corner, two edges at once, inside the frame', () => {
    expect(resizedBox(box, 'nw', -20, -30, least, frame)).toEqual({
      left: 80,
      top: 70,
      width: 320,
      height: 230,
    });
    expect(resizedBox(box, 'ne', 20, -30, least, frame)).toEqual({
      left: 100,
      top: 70,
      width: 320,
      height: 230,
    });
    expect(resizedBox(box, 'sw', -20, 30, least, frame)).toEqual({
      left: 80,
      top: 100,
      width: 320,
      height: 230,
    });
    expect(resizedBox(box, 'se', 9999, 9999, least, frame)).toEqual({
      left: 100,
      top: 100,
      width: 700,
      height: 500,
    });
    expect(resizedBox(box, 'nw', -9999, -9999, least, frame)).toEqual({
      left: 0,
      top: 0,
      width: 400,
      height: 300,
    });
  });
});
