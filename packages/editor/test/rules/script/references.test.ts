import { describe, expect, it } from 'vitest';
import { hasEmptyField } from '../../../src/rules/script/references.js';
import { rulesScript } from '../../fixtures/rules.js';

describe('hasEmptyField', () => {
  it('finds a rule with a typed line field left empty, and passes a raw line by', () => {
    const rules = rulesScript().folders.flatMap((folder) => folder.rules);
    // `r5` sends people to a point not picked yet; its raw line names nothing.
    expect(rules.filter(hasEmptyField).map((rule) => rule.id)).toEqual(['r5']);
  });
});
