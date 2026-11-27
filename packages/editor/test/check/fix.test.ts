import { describe, expect, it } from 'vitest';
import { type Fix, scopeToShow } from '../../src/check/fix.js';
import type { ProblemSubject } from '../../src/check/subject.js';
import { SUB_MAP } from '../fixtures/map.js';

const LABEL = { key: 'check.fix.rule', params: { number: 1 } } as const;
const onSubMap: ProblemSubject = { subMap: SUB_MAP, thing: { kind: 'id', id: 'r1' } };

describe('the scope a fix needs shown', () => {
  it("is the finding's own while the view shows another, but for a fix the Texts stage reaches anywhere", () => {
    const rule: Fix = { label: LABEL, to: { kind: 'rule', rule: 'r1' } };
    const text: Fix = { label: LABEL, to: { kind: 'text', subMap: SUB_MAP, text: 't1' } };
    expect(scopeToShow(onSubMap, rule, null)).toBe(SUB_MAP);
    expect(scopeToShow(onSubMap, rule, SUB_MAP)).toBeUndefined();
    expect(scopeToShow({ ...onSubMap, subMap: null }, rule, SUB_MAP)).toBeNull();
    expect(scopeToShow(onSubMap, text, null)).toBeUndefined();
    // A finding without a fix shows its scope, where its place stands.
    expect(scopeToShow(onSubMap, null, null)).toBe(SUB_MAP);
  });
});
