import type { RuleId } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { hitOrder } from '../../../../../src/editor/stages/rules/flow/head.js';

const ids = (...names: string[]) => names as RuleId[];

describe('the flow search', () => {
  it('steps to the rules whose name holds the search before the ones that only mention it', () => {
    const board = ids('r1', 'r2', 'r3', 'r4', 'r5');
    const found = new Set(ids('r1', 'r3', 'r4', 'r5'));
    expect(hitOrder(board, found, new Set(ids('r4', 'r1')))).toEqual(ids('r1', 'r4', 'r3', 'r5'));
    expect(hitOrder(board, found, new Set())).toEqual(ids('r1', 'r3', 'r4', 'r5'));
  });
});
