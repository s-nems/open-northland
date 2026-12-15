import { describe, expect, it } from 'vitest';
import { cpuSelfTree } from '../../bench/profile.js';
import {
  focusAttribution,
  narrowToSystem,
  parseFocus,
  systemBreakdown,
} from '../../bench/profile-attribution.js';

/** Native frames (no url), so locations resolve without a source map; `line` tells same-named ones
 *  apart. */
function node(id: number, functionName: string, children: number[] = [], line = 0) {
  return {
    id,
    callFrame: { functionName, scriptId: '0', url: '', lineNumber: line, columnNumber: 0 },
    children,
  };
}

/**
 * plannerSystem asks for `get` directly (1 ms) and through `cellOf`, a wrapper that is nearly all
 * `get` (4 of 5 ms), and through `scorePlot`, which mostly does its own work (2 of 6 ms). movementSystem
 * asks directly (3 ms). Every call goes through `tryGet`.
 */
const NODES = [
  node(1, '(root)', [2]),
  node(2, 'step', [3]),
  node(3, 'runHooked', [4, 20]),
  node(4, 'plannerSystem', [5, 7, 10]),
  node(5, 'tryGet', [6]),
  node(6, 'get'),
  node(7, 'cellOf', [8]),
  node(8, 'tryGet', [9]),
  node(9, 'get'),
  node(10, 'scorePlot', [11]),
  node(11, 'tryGet', [12]),
  node(12, 'get'),
  node(20, 'movementSystem', [21]),
  node(21, 'tryGet', [22]),
  node(22, 'get'),
];
const SELF_MS: readonly (readonly [number, number])[] = [
  [4, 2],
  [6, 1],
  [7, 1],
  [9, 4],
  [10, 4],
  [12, 2],
  [20, 1],
  [22, 3],
];
const TREE = cpuSelfTree(NODES, new Map(SELF_MS.map(([id, ms]) => [id, ms * 1000])));

describe('systemBreakdown', () => {
  it('charges each system its subtree and lists the self cost inside it', () => {
    const systems = systemBreakdown(TREE);
    expect(systems.map((s) => [s.name, s.total])).toEqual([
      ['plannerSystem', 14],
      ['movementSystem', 4],
    ]);
    expect(systems[0]?.functions.map((f) => [f.name, f.self])).toEqual([
      ['get', 7],
      ['scorePlot', 4],
      ['plannerSystem', 2],
      ['cellOf', 1],
    ]);
  });
});

describe('narrowToSystem', () => {
  it('keeps one system subtree, by schedule name or function name', () => {
    for (const name of ['movement', 'movementSystem']) {
      const narrowed = narrowToSystem(TREE, name);
      expect(narrowed.nodes.map((n) => n.callFrame.functionName)).toEqual([
        'movementSystem',
        'tryGet',
        'get',
      ]);
    }
  });

  it('names the systems that ran when none matches', () => {
    expect(() => narrowToSystem(TREE, 'combat')).toThrow(/plannerSystem, movementSystem/);
  });
});

describe('focusAttribution', () => {
  it('splits the cost by direct caller, by the caller that asks, and by system', () => {
    const focus = focusAttribution(TREE, parseFocus('get'));
    expect([focus.total, focus.self]).toEqual([10, 10]);
    expect(focus.byCaller.map((r) => [r.name, r.cost])).toEqual([['tryGet', 10]]);
    // tryGet and cellOf pass the call through; scorePlot does its own work and is the one asking.
    expect(focus.byAsker.map((r) => [r.name, r.cost])).toEqual([
      ['plannerSystem', 5],
      ['movementSystem', 3],
      ['scorePlot', 2],
    ]);
    expect(focus.bySystem.map((r) => [r.name, r.cost])).toEqual([
      ['plannerSystem', 7],
      ['movementSystem', 3],
    ]);
  });

  it('matches the file part against the location and reports a miss', () => {
    expect(parseFocus('get@ecs/world')).toEqual({ name: 'get', file: 'ecs/world' });
    expect(focusAttribution(TREE, parseFocus('get@nowhere')).matched).toEqual([]);
  });
});
