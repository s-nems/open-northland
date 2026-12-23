import { expect, it } from 'vitest';
import { PaintedSheet } from '../../../src/gpu/textures/painted-sheet.js';

it('cuts its frames row by row, frees them, and paints them again when asked after that', () => {
  const [frameWidth, frameHeight, columns, rows] = [4, 3, 2, 2];
  const pixels = new Uint8Array(frameWidth * columns * frameHeight * rows * 4);
  const sheet = new PaintedSheet(() => ({ pixels, frameWidth, frameHeight, columns, rows }));
  const secondRow = { x: 0, y: 3, width: 4, height: 3 };
  const third = sheet.frame(2);
  expect(third.frame).toMatchObject(secondRow);
  const { source } = third;
  sheet.destroy();
  expect([third.destroyed, source.destroyed]).toEqual([true, true]);
  const again = sheet.frame(2);
  expect(again.frame).toMatchObject(secondRow);
  expect(again.source.destroyed).toBe(false);
  sheet.destroy();
});
