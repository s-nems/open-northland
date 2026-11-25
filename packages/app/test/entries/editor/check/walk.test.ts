import type { Finding, ProblemRow, ProblemSection } from '@open-northland/editor/check';
import { describe, expect, it } from 'vitest';
import {
  followMark,
  type ListMark,
  markStop,
  stepFrom,
  type WalkStop,
  whereIs,
} from '../../../../src/entries/editor/check/walk.js';

function finding(cell: number): Finding {
  return {
    check: 'terrain.unknownMaterial',
    subject: { subMap: null, thing: { kind: 'cell', cell } },
    message: { key: 'test.row', params: {} },
    fix: null,
  };
}

function row(name: string, section: ProblemSection = 'warning', cells: readonly number[] = [0]): ProblemRow {
  return {
    section,
    check: 'terrain.unknownMaterial',
    stage: 'terrain',
    message: { key: `test.${name}`, params: {} },
    findings: cells.map(finding),
    blocksPlay: false,
  };
}

const A = row('A');
const B = row('B');
const C = row('C');
const D = row('D');
const E = row('E');
const F = row('F');
const G = row('G');
/** A stop read as „row name/finding”. */
const named = (stop: WalkStop | null): string | null =>
  stop === null ? null : `${stop.row.message.key.slice('test.'.length)}/${stop.finding}`;
const at = (rows: readonly ProblemRow[], marked: ProblemRow, finding = 0): ListMark =>
  markStop(rows, { row: marked, finding });

describe('walking the problem list', () => {
  it('starts at either end, then steps and wraps around', () => {
    const rows = [A, B, C];
    expect([named(stepFrom(rows, null, 1)), named(stepFrom(rows, null, -1))]).toEqual(['A/0', 'C/0']);
    expect(named(stepFrom(rows, at(rows, B), 1))).toBe('C/0');
    expect(named(stepFrom(rows, at(rows, C), 1))).toBe('A/0');
    expect(named(stepFrom(rows, at(rows, A), -1))).toBe('C/0');
  });

  it('keeps the place of the marked row as the list changes, so a fix lands on the row after it', () => {
    const all = [A, B, C, D, E, F, G];
    let mark: ListMark | null = at(all, E);
    // A and B are fixed elsewhere and the list is read again; then E is fixed.
    const shifted = all.slice(2);
    mark = followMark(shifted, mark);
    const fixed = shifted.filter((each) => each !== E);
    expect([named(stepFrom(fixed, mark, 1)), named(stepFrom(fixed, mark, -1))]).toEqual(['F/0', 'D/0']);
  });

  it('leaves intended rows out of the walk and has nothing to walk when only they are left', () => {
    const kept = row('kept', 'intended');
    const rows = [A, B, kept];
    expect(named(stepFrom(rows, at(rows, B), 1))).toBe('A/0');
    expect(named(stepFrom(rows, null, -1))).toBe('B/0');
    // From an intended row the author clicked, a step goes on with the walk at either end.
    expect([named(stepFrom(rows, at(rows, kept), 1)), named(stepFrom(rows, at(rows, kept), -1))]).toEqual([
      'A/0',
      'B/0',
    ]);
    expect(whereIs(rows, at(rows, kept))?.walkIndex).toBeNull();
    expect(stepFrom([kept], null, 1)).toBeNull();
    expect(stepFrom([], null, 1)).toBeNull();
  });

  it('steps through the findings of a folded row before the next row, either way', () => {
    const fold = row('fold', 'warning', [7, 8, 9]);
    const rows = [A, fold, C];
    const forward: (string | null)[] = [];
    let mark: ListMark | null = at(rows, A);
    for (let step = 0; step < 4; step++) {
      const stop = stepFrom(rows, mark, 1);
      forward.push(named(stop));
      mark = stop === null ? null : markStop(rows, stop);
    }
    expect(forward).toEqual(['fold/0', 'fold/1', 'fold/2', 'C/0']);
    expect(named(stepFrom(rows, at(rows, C), -1))).toBe('fold/2');
    // The middle finding is fixed: the step lands on the one that took its place.
    const middle = at(rows, fold, 1);
    const fewer = { ...fold, findings: fold.findings.filter((_, index) => index !== 1) };
    const after = [A, fewer, C];
    expect([named(stepFrom(after, middle, 1)), named(stepFrom(after, middle, -1))]).toEqual([
      'fold/1',
      'fold/0',
    ]);
  });
});
