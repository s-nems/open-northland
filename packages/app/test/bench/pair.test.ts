import { describe, expect, it } from 'vitest';
import { formatPairs, formatSuite, summarizePairs } from '../../bench/report/index.js';
import { report, window } from '../support/bench-report.js';

describe('summarizePairs', () => {
  it('takes each repeat as B over A and the median and spread over the repeats', () => {
    const repeats = [
      {
        a: report({ tickMs: { ...report().tickMs, meanMs: 4 } }),
        b: report({ tickMs: { ...report().tickMs, meanMs: 3 } }),
      },
      {
        a: report({ tickMs: { ...report().tickMs, meanMs: 5 } }),
        b: report({ tickMs: { ...report().tickMs, meanMs: 5 } }),
      },
      {
        a: report({ tickMs: { ...report().tickMs, meanMs: 2 } }),
        b: report({ tickMs: { ...report().tickMs, meanMs: 3 } }),
      },
      {
        a: report({ tickMs: { ...report().tickMs, meanMs: 10 } }),
        b: report({ tickMs: { ...report().tickMs, meanMs: 9 } }),
      },
    ];
    const tick = summarizePairs(repeats).metrics.find((m) => m.name === 'tick mean');
    expect(tick?.ratios).toEqual([0.75, 1, 1.5, 0.9]);
    // Even count: the two middle ratios averaged.
    expect(tick?.median).toBeCloseTo(0.95);
    expect([tick?.min, tick?.max]).toEqual([0.75, 1.5]);
  });

  it('leaves a ratio out where a side did not measure the metric', () => {
    const alloc = summarizePairs([
      { a: report({ allocKbPerTick: null }), b: report() },
      { a: report({ allocKbPerTick: 80 }), b: report({ allocKbPerTick: 40 }) },
    ]).metrics.find((m) => m.name === 'alloc KB/tick');
    expect(alloc?.ratios).toEqual([null, 0.5]);
    expect(alloc?.median).toBe(0.5);
  });

  it('compares the retained heap plus array buffers as one total', () => {
    const retained = (heap: number, buffers: number | null) =>
      report({ windows: [{ ...window(0, 5), retainedHeapMb: heap, retainedBuffersMb: buffers }] });
    const total = summarizePairs([
      { a: retained(100, 100), b: retained(120, 60) },
      { a: retained(100, null), b: retained(100, 100) },
    ]).metrics.find((m) => m.name === 'retained total MB');
    expect(total?.a).toEqual([200, null]);
    expect(total?.ratios).toEqual([0.9, null]);
  });

  it('flags a state that differs between the sides, and between repeats of one side', () => {
    const summary = summarizePairs([
      { a: report(), b: report({ stateHash: 'other' }) },
      { a: report({ stateHash: 'third' }), b: report({ stateHash: 'other' }) },
    ]);
    expect(summary.hashesMatch).toEqual([false, false]);
    expect(summary.notes).toEqual([expect.stringMatching(/^side A ended in different states/)]);
    expect(formatPairs(summary)).toMatch(/state hash A vs B: 1 DIFFERENT, 2 DIFFERENT/);
  });

  it('refuses reports of different worlds, within a repeat or across repeats', () => {
    const longer = report({ ticks: { warmup: 60, measured: 1200, windows: 2 } });
    expect(() => summarizePairs([{ a: report(), b: longer }])).toThrow(/different run lengths/);
    expect(() =>
      summarizePairs([
        { a: report(), b: report() },
        { a: longer, b: longer },
      ]),
    ).toThrow(/different run lengths/);
  });

  it('ranks the systems by how many milliseconds they moved', () => {
    const systems = (ai: number, movement: number) =>
      report({
        systems: [
          { name: 'ai', meanMs: ai, medianMs: ai, p95Ms: ai, maxMs: ai, sharePct: 50 },
          {
            name: 'movement',
            meanMs: movement,
            medianMs: movement,
            p95Ms: movement,
            maxMs: movement,
            sharePct: 50,
          },
        ],
      });
    const summary = summarizePairs([
      { a: systems(4, 1), b: systems(3.9, 0.5) },
      { a: systems(4, 1), b: systems(4.1, 0.5) },
    ]);
    expect(summary.systems.map((s) => [s.name, s.ratio])).toEqual([
      ['movement', 0.5],
      ['ai', 1],
    ]);
    expect(formatPairs(summary)).toMatch(/movement +A +1\.000 +B +0\.500/);
  });
});

describe('formatSuite', () => {
  it('prints one row per checkpoint and the geometric mean of their medians', () => {
    const at = (meanMs: number, hash = 'abc123') => ({
      a: report({ tickMs: { ...report().tickMs, meanMs: 4 } }),
      b: report({ tickMs: { ...report().tickMs, meanMs }, stateHash: hash }),
    });
    const text = formatSuite([
      { checkpoint: 'fr.t60000', summary: summarizePairs([at(2)]) },
      { checkpoint: 'ml.t60000', summary: summarizePairs([at(8, 'other')]) },
    ]);
    expect(text).toMatch(/fr\.t60000 +-50\.0%/);
    expect(text).toMatch(/ml\.t60000 +\+100\.0%.*DIFFERENT/);
    // sqrt(0.5 * 2) = 1.
    expect(text).toMatch(/geometric mean +\+0\.0%.*DIFFERENT/);
  });
});
