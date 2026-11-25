import type { ProblemRow } from '@open-northland/editor/check';
import { describe, expect, it } from 'vitest';
import { markedIndex, markRow, stepFrom } from '../../../../src/entries/editor/check/walk.js';

function row(name: string): ProblemRow {
  return {
    section: 'warning',
    check: 'terrain.unknownMaterial',
    stage: 'terrain',
    message: { key: 'check.row', params: { name } },
    findings: [],
    blocksPlay: false,
  };
}

const [a, b, c, d] = ['a', 'b', 'c', 'd'].map(row) as [ProblemRow, ProblemRow, ProblemRow, ProblemRow];

describe('walking the problem list', () => {
  it('starts at either end, then steps and wraps around', () => {
    const rows = [a, b, c];
    expect(stepFrom(rows, null, 1)).toBe(0);
    expect(stepFrom(rows, null, -1)).toBe(2);
    expect(stepFrom(rows, markRow(rows, 1), 1)).toBe(2);
    expect(stepFrom(rows, markRow(rows, 2), 1)).toBe(0);
    expect(stepFrom(rows, markRow(rows, 0), -1)).toBe(2);
  });

  it('follows the marked row when the list is read again in a new order', () => {
    const mark = markRow([a, b, c], 1);
    expect(markedIndex([c, a, b], mark)).toBe(2);
    expect(stepFrom([c, a, b], mark, 1)).toBe(0);
  });

  it('steps from a fixed row to the row that took its place, or back to the one before it', () => {
    const mark = markRow([a, b, c, d], 1);
    const fixed = [a, c, d];
    expect(markedIndex(fixed, mark)).toBeNull();
    expect(stepFrom(fixed, mark, 1)).toBe(1);
    expect(stepFrom(fixed, mark, -1)).toBe(0);
    const lastFixed = markRow([a, b, c], 2);
    expect(stepFrom([a, b], lastFixed, 1)).toBe(0);
  });

  it('has nowhere to step in an empty list', () => {
    expect(stepFrom([], null, 1)).toBeNull();
    expect(stepFrom([], markRow([a], 0), -1)).toBeNull();
  });
});
