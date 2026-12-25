import { expect, it } from 'vitest';
import { snapshotLayout } from '../../../../../src/hud/statistics/result/snapshot/layout.js';
import { paintSnapshot } from '../../../../../src/hud/statistics/result/snapshot/paint.js';

const CHAR_W = 8;
const COLOUR = '#000000';

/** The caption and the points as painted, on a canvas whose every character is as wide as the next. */
function captionLine(caption: string, score: string) {
  const layout = snapshotLayout(0, []);
  const canvas = new Proxy<Record<string, unknown>>(
    { measureText: (text: string) => ({ width: text.length * CHAR_W }) },
    { get: (own, key) => own[String(key)] ?? (() => undefined) },
  );
  const texts = paintSnapshot(
    canvas as unknown as CanvasRenderingContext2D,
    layout,
    {
      title: 'Victory',
      caption,
      score,
      metric: 'Points',
      chart: { ticks: [], series: [], nowTick: 0, rangeMinutes: null },
      columns: [],
      lines: [],
      verdict: () => '',
      parts: [],
      credit: '',
    },
    { background: COLOUR, text: COLOUR, muted: COLOUR, title: COLOUR, rule: COLOUR, own: COLOUR },
    { body: 'serif', title: 'serif' },
  );
  const [said, points] = texts.filter(({ y }) => y === layout.captionY);
  const endOf = (said?.x ?? 0) + (said?.text.length ?? 0) * CHAR_W;
  return { said: said?.text, end: endOf, points: (points?.x ?? 0) - score.length * CHAR_W };
}

it('cuts a long caption before the points beside it, and no caption that fits', () => {
  const long = captionLine('a'.repeat(120), 'b'.repeat(60));
  expect(long.said).toMatch(/^a+…$/);
  expect(long.end).toBeLessThan(long.points);
  expect(captionLine('a'.repeat(60), 'b'.repeat(60)).said).toBe('a'.repeat(60));
});
