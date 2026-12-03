import type { Rule } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { dividerTitle } from '../../../src/rules/script/divider.js';
import { ruleSentence } from '../../../src/rules/sentences/rule.js';
import { testContext } from '../../support/rule-vocabulary.js';

const divider = (fields: Partial<Rule>): Rule => ({
  id: 'r1',
  require: 'all',
  conditions: [{ kind: 'never' }],
  actions: [],
  label: '------ Wave 2 ------',
  ...fields,
});

describe('a divider between rules', () => {
  it('is an off rule that does nothing, labelled by hyphens around an optional title', () => {
    expect(dividerTitle(divider({}))).toBe('Wave 2');
    expect(dividerTitle(divider({ label: '---', conditions: [] }))).toBe('');
    expect(dividerTitle(divider({ active: true }))).toBeUndefined();
    expect(dividerTitle(divider({ label: 'Wave 2' }))).toBeUndefined();
    expect(dividerTitle(divider({ conditions: [{ kind: 'seatDefeated', seat: 1 }] }))).toBeUndefined();
  });

  it('reads as a divider rather than a rule that does nothing yet', () => {
    const context = testContext();
    expect(ruleSentence(divider({}), { switchedOnAgain: false }, context)).toEqual([
      { kind: 'text', text: 'A divider.' },
    ]);
    expect(ruleSentence(divider({ label: 'Wave 2' }), { switchedOnAgain: false }, context)).toEqual([
      { kind: 'text', text: 'Nothing yet.' },
    ]);
  });
});
