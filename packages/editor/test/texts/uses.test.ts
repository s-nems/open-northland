import type { ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { openMapModel } from '../../src/model/index.js';
import { textUses } from '../../src/texts/index.js';
import { textsFixture } from '../fixtures/texts.js';

describe('the texts a scope names', () => {
  it('counts no text for a field holding none', () => {
    const { main } = openMapModel(textsFixture().map);
    const [folder] = main.script.folders;
    const [rule] = folder?.rules ?? [];
    if (folder === undefined || rule === undefined) throw new Error('the fixture has a rule');
    const notice = { kind: 'showNotice', seat: 'every', title: 't12', description: 'none' } as const;
    const script: ScriptDocument = {
      ...main.script,
      folders: [{ ...folder, rules: [{ ...rule, actions: [...rule.actions, notice] }] }],
    };
    const uses = textUses({ ...main, script });
    expect(uses.has('t12')).toBe(true);
    expect([...uses.keys()]).not.toContain('none');
  });
});
