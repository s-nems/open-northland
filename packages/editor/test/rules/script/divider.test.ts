import type { Rule } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { dividerTitle } from '../../../src/rules/script/divider.js';
import { scriptIndex } from '../../../src/rules/script/used-by.js';
import { ruleSentence } from '../../../src/rules/sentences/rule.js';
import { playersScript } from '../../fixtures/players.js';
import { testContext } from '../../support/rule-vocabulary.js';

const divider = (fields: Partial<Rule>): Rule => ({
  id: 'r1',
  require: 'all',
  conditions: [{ kind: 'never' }],
  actions: [],
  label: '------ Wave 2 ------',
  ...fields,
});
const UNNAMED = { named: false };

describe('a divider between rules', () => {
  it('is an off rule that does nothing, labelled by hyphens around an optional title', () => {
    expect(dividerTitle(divider({}), UNNAMED)).toBe('Wave 2');
    expect(dividerTitle(divider({ label: '---', conditions: [] }), UNNAMED)).toBe('');
    expect(dividerTitle(divider({ active: true }), UNNAMED)).toBeUndefined();
    expect(dividerTitle(divider({ label: 'Wave 2' }), UNNAMED)).toBeUndefined();
    expect(
      dividerTitle(divider({ conditions: [{ kind: 'seatDefeated', seat: 1 }] }), UNNAMED),
    ).toBeUndefined();
  });

  // The importer starts a folder only at a separator no line names: the two agree.
  it('is no divider where a line of another rule switches it on or asks after it', () => {
    const asked = { id: 'r2', require: 'all', conditions: [{ kind: 'ruleHolds', rule: 'r1' }], actions: [] };
    const script = playersScript({ folders: [{ id: 'f1', rules: [divider({}), asked] }] });
    const situation = scriptIndex({ script }).situation('r1');
    expect(situation.named).toBe(true);
    expect(dividerTitle(divider({}), situation)).toBeUndefined();
    expect(sentenceOf(divider({}), situation)).toEqual([{ kind: 'text', text: 'Nothing yet.' }]);
  });

  it('reads as a divider rather than a rule that does nothing yet', () => {
    expect(sentenceOf(divider({}), UNNAMED)).toEqual([{ kind: 'text', text: 'A divider.' }]);
    expect(sentenceOf(divider({ label: 'Wave 2' }), UNNAMED)).toEqual([
      { kind: 'text', text: 'Nothing yet.' },
    ]);
  });
});

function sentenceOf(rule: Rule, { named }: { readonly named: boolean }) {
  return ruleSentence(rule, { switchedOnAgain: false, named }, testContext());
}
