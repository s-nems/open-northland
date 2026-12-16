import { type ActionLine, RESULT_FIELDS } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { hasEmptyField, referentsIn, replaceReferents } from '../../../src/rules/script/references.js';
import { rulesScript } from '../../fixtures/rules.js';

describe('hasEmptyField', () => {
  it('finds a rule with a line field left empty', () => {
    const rules = rulesScript().folders.flatMap((folder) => folder.rules);
    // `r5` sends people to a point not picked yet.
    expect(rules.filter(hasEmptyField).map((rule) => rule.id)).toEqual(['r5']);
  });
});

describe('a number a line reads from the map', () => {
  const line: ActionLine = {
    kind: 'setCounter',
    counter: 'ct1',
    value: { kind: 'people', seat: 2, area: 'a1' },
  };
  const fields = RESULT_FIELDS.setCounter;

  it('names what its own fields name, and is emptied there alone', () => {
    expect(fields.flatMap((field) => referentsIn(field, Reflect.get(line, field.name)))).toEqual([
      'ct1',
      2,
      'a1',
    ]);
    expect(replaceReferents(line, fields, (named) => (named === 'a1' ? null : undefined))).toEqual({
      ...line,
      value: { kind: 'people', seat: 2, area: null },
    });
  });

  it('leaves its rule waiting while one of its fields is empty', () => {
    const [rule] = rulesScript().folders.flatMap((folder) => folder.rules);
    if (rule === undefined) throw new Error('no rule');
    expect(hasEmptyField({ ...rule, conditions: [], actions: [line] })).toBe(false);
    const value = { kind: 'people', seat: 2, area: null } as const;
    expect(hasEmptyField({ ...rule, conditions: [], actions: [{ ...line, value }] })).toBe(true);
  });
});
