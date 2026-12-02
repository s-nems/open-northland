import { scriptIndex } from '@open-northland/editor/rules';
import { ScriptDocument as ScriptSchema } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { thingsScript } from '../../../../../../editor/test/fixtures/rules.js';
import { testNames } from '../../../../../../editor/test/support/rule-vocabulary.js';
import { tributeAsks } from '../../../../../src/editor/stages/rules/signals/links.js';

describe('the title of a tribute without a name', () => {
  it('titles a tribute by its first three goods and counts the rest in words', () => {
    const base = thingsScript();
    const goods = ['stone', 'food', 'water', 'iron'].map((good) => ({
      kind: 'addTributeGoods',
      tribute: 'tr1',
      good,
      amount: 5,
    }));
    const script = ScriptSchema.parse({
      ...base,
      folders: base.folders.map((folder) => ({
        ...folder,
        rules: folder.rules.map((rule) =>
          rule.id === 'r4' ? { ...rule, actions: [...rule.actions, ...goods] } : rule,
        ),
      })),
    });
    const names = testNames({ content: (_kind, name) => name });
    const words = {
      asks: '{amount} × {good}',
      list: ', ',
      more: { one: 'i {count} inny', few: 'i {count} inne', many: 'i {count} innych' },
    };
    expect(tributeAsks(scriptIndex({ script }), 'tr1', names, words)).toBe(
      '20 × wood, 5 × stone, 5 × food i 2 inne',
    );
  });
});
