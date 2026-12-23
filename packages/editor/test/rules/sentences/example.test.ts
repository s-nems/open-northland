import { describe, expect, it } from 'vitest';
import { catalogueEntries } from '../../../src/rules/catalogue.js';
import { entryExample } from '../../../src/rules/sentences/example.js';
import { type Sentence, sentenceText } from '../../../src/rules/sentences/sentence.js';
import { testContext } from '../../support/rule-vocabulary.js';

const context = testContext();
const example = (sentence: Sentence) => sentenceText(sentence, '…');

describe('picker examples', () => {
  it("fills every required field with an example and leaves the optional parts at rest, the seat's tribe hidden", () => {
    expect(example(entryExample({ table: 'results', kind: 'spawnPeople' }, context))).toBe(
      'spawnPeople seat=2 figure=job:soldier_sword_short point="point" count=8',
    );
  });

  it('leaves no gap in the example of any entry the picker offers', () => {
    for (const table of ['goals', 'results'] as const) {
      for (const entry of catalogueEntries(table)) {
        expect(example(entryExample(entry, context)), entry.kind).not.toContain('…');
      }
    }
  });
});
