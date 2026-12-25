import { describe, expect, it } from 'vitest';
import { summaryLayout } from '../../../../src/hud/statistics/result/layout.js';

const WIDE = 1120;
const NARROW = 820;

describe('the bands of the match statistics', () => {
  it('gives the chart what the table leaves, and never more height than there is', () => {
    const tall = summaryLayout({ width: WIDE, height: 600 }, 2);
    const low = summaryLayout({ width: WIDE, height: 340 }, 2);
    expect(tall.chartHeight).toBeGreaterThan(low.chartHeight);
    expect(tall.height).toBeLessThanOrEqual(600);
    expect(low.height).toBeLessThanOrEqual(340);
  });

  it('scrolls a long table instead of pushing the chart out', () => {
    const { chartHeight, tableMaxHeight, height } = summaryLayout({ width: WIDE, height: 420 }, 16);
    expect(chartHeight).toBeGreaterThan(0);
    expect(tableMaxHeight).toBeLessThan(16 * 28);
    expect(height).toBeLessThanOrEqual(420);
  });

  it('leaves the key out with the bars it explains', () => {
    expect(summaryLayout({ width: WIDE, height: 600 }, 2)).toMatchObject({ barsShown: true, keyShown: true });
    expect(summaryLayout({ width: NARROW, height: 600 }, 2)).toMatchObject({
      barsShown: false,
      keyShown: false,
    });
  });
});
