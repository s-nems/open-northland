import { describe, expect, it } from 'vitest';
import { callDeltas, startCallCounting, summarizeCalls } from '../../bench/call-counts.js';

function leaf(x: number): number {
  return x + 1;
}

function caller(n: number): number {
  let sum = 0;
  for (let i = 0; i < n; i++) sum = leaf(sum);
  return sum;
}

describe('call counting', () => {
  it('counts each call once over the counted span only, even for code optimized before it', async () => {
    for (let i = 0; i < 20_000; i++) caller(50);
    const counter = await startCallCounting();
    try {
      for (let i = 0; i < 5_000; i++) caller(50);
      await counter.take();
      for (let i = 0; i < 300; i++) caller(50);
      const counts = summarizeCalls(await counter.take());
      expect(counts.find((c) => c.name === 'leaf')?.calls).toBe(15_000);
      expect(counts.find((c) => c.name === 'caller')?.calls).toBe(300);
      expect(counts.find((c) => c.name === 'leaf')?.location).toMatch(/call-counts\.test\.ts:\d+$/);
    } finally {
      await counter.stop();
    }
  });
});

describe('callDeltas', () => {
  it('compares calls per tick by function and file, whatever line it moved to', () => {
    const before = {
      ticks: 10,
      stateHash: 'a',
      functions: [
        { name: 'get', location: 'ecs/store.ts:93', calls: 1000 },
        { name: 'plan', location: 'planner.ts:10', calls: 50 },
      ],
    };
    const after = {
      ticks: 20,
      stateHash: 'a',
      functions: [
        { name: 'get', location: 'ecs/store.ts:95', calls: 1000 },
        { name: 'plan', location: 'planner.ts:10', calls: 100 },
      ],
    };
    expect(callDeltas(before, after)).toEqual([
      { name: 'get', file: 'ecs/store.ts', beforePerTick: 100, afterPerTick: 50 },
    ]);
  });
});
