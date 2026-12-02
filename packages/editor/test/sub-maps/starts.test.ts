import { describe, expect, it } from 'vitest';
import { addSubMap, startLoops } from '../../src/sub-maps/index.js';
import { SUB_MAP } from '../fixtures/map.js';
import { GROUND, mapWithRules, RULES, startRule } from '../support/sub-map-rules.js';

describe('a start of a sub-map', () => {
  it('refuses a sub-map starting itself or one whose starts lead back to it, and lets the main map start any', () => {
    const { model, history } = mapWithRules(new Map([[SUB_MAP, [startRule('r1', 's2')]]]));
    addSubMap(model, history, { size: { width: 60, height: 60 }, ground: GROUND, title: 'Wieża' }, RULES);
    addSubMap(model, history, { size: { width: 60, height: 60 }, ground: GROUND, title: 'Studnia' }, RULES);

    expect(startLoops(model, SUB_MAP)(SUB_MAP)).toBe('itself');
    // s1 starts s2, so s2 may not start s1; s3 leads nowhere back.
    const fromSecond = startLoops(model, 's2');
    expect([fromSecond(SUB_MAP), fromSecond('s3')]).toEqual(['loop', null]);
    expect(startLoops(model, SUB_MAP)('s3')).toBeNull();
    expect(startLoops(model, null)(SUB_MAP)).toBeNull();
  });
});
