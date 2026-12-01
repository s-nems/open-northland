import { describe, expect, it } from 'vitest';
import { hasEmptyField } from '../../../src/rules/script/references.js';
import { rulesScript } from '../../fixtures/rules.js';

describe('hasEmptyField', () => {
  it('finds a rule with a line field left empty', () => {
    const rules = rulesScript().folders.flatMap((folder) => folder.rules);
    // `r5` sends people to a point not picked yet.
    expect(rules.filter(hasEmptyField).map((rule) => rule.id)).toEqual(['r5']);
  });
});
