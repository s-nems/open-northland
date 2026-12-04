import { describe, expect, it } from 'vitest';
import { otherNames } from '../../../src/editor/agent/english-names.js';
import { knowledgeContent } from '../../support/knowledge-content.js';

describe('otherNames', () => {
  it("gives a content name's game names in the other languages' tables, each once", () => {
    const content = knowledgeContent();
    const [good] = content.goods;
    if (good === undefined) throw new Error('the content holds no good');
    const typeId = String(good.typeId);
    const names = otherNames(content, [
      { goods: { [typeId]: 'Drewno' } },
      { goods: { [typeId]: 'Holz' } },
      { goods: { [typeId]: 'Drewno' } },
      { jobs: {} },
    ]);
    expect(names('good', good.id)).toEqual(['Drewno', 'Holz']);
    expect(names('good', 'no-such-good')).toEqual([]);
    expect(names('job', good.id)).toEqual([]);
  });
});
