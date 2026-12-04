import { describe, expect, it } from 'vitest';
import { boxCoversWholeMap, coversWholeMap } from '../../src/script/whole-map.js';
import { agentModel } from '../support/agent-map.js';

/** The fixture's main map: 3 x 2 cells, 6 x 4 nodes. */
const scope = agentModel().main;

describe('a stored size that covers the whole map', () => {
  it('holds for a square whose half side reaches every edge and an area whose range passes them', () => {
    expect(coversWholeMap({ id: 'sq1', kind: 'square', hx: 0, hy: 0, range: 9001 }, scope)).toBe(true);
    expect(coversWholeMap({ id: 'sq1', kind: 'square', hx: 0, hy: 0, range: 5 }, scope)).toBe(false);
    expect(coversWholeMap({ id: 'a1', kind: 'area', hx: 2, hy: 2, range: 10 }, scope)).toBe(true);
    expect(coversWholeMap({ id: 'a1', kind: 'area', hx: 2, hy: 2, range: 9 }, scope)).toBe(false);
    expect(coversWholeMap({ id: 'p1', kind: 'point', hx: 2, hy: 2 }, scope)).toBe(false);
  });

  it('holds for a weather box that reaches past every edge', () => {
    expect(boxCoversWholeMap({ hx: 0, hy: 0 }, { hx: 500, hy: 500 }, scope)).toBe(true);
    expect(boxCoversWholeMap({ hx: 0, hy: 0 }, { hx: 5, hy: 2 }, scope)).toBe(false);
  });
});
