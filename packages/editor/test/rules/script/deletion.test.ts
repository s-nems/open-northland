import { type ScriptDocument, ScriptDocument as ScriptSchema } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { scriptIndex } from '../../../src/rules/index.js';
import { deletionOf } from '../../../src/rules/script/deletion.js';
import { rulesScript } from '../../fixtures/rules.js';

const deletion = (script: ScriptDocument, rules: Parameters<typeof deletionOf>[2]) =>
  deletionOf(script, scriptIndex({ script }), rules);

describe('what deleting rules does beyond them', () => {
  it("lists the other rules' lines that name them, in run order, and none of the deleted rules' own", () => {
    // r1 switches r2 on, r3 switches r2 off; r2 switches r3 on and r4 waits for r3.
    const { lines } = deletion(rulesScript(), ['r2', 'r3']);
    expect(lines).toEqual([
      { rule: 'r1', list: 'actions', index: 2 },
      { rule: 'r4', list: 'conditions', index: 0 },
    ]);
  });

  it('names the seats whose computer plan switches one of them on', () => {
    const script = rulesScript();
    const plans = ScriptSchema.parse({
      ...script,
      computer: script.computer.map((seat) => ({
        ...seat,
        tasks: [...seat.tasks, { kind: 'switchOnRule', condition: 'always', rule: 'r3' }],
      })),
    });
    expect(deletion(plans, ['r2', 'r3']).plans).toEqual([1]);
    expect(deletion(plans, ['r2']).plans).toEqual([]);
  });

  it('says which rules the removed lines leave without a condition, by whether they then fire', () => {
    expect(deletion(rulesScript(), ['r3'])).toMatchObject({ firesAtOnce: ['r4'], neverFires: [] });
    const script = rulesScript();
    const anyOf = ScriptSchema.parse({
      ...script,
      folders: script.folders.map((folder) => ({
        ...folder,
        rules: folder.rules.map((rule) => (rule.id === 'r4' ? { ...rule, require: 'any' } : rule)),
      })),
    });
    expect(deletion(anyOf, ['r3'])).toMatchObject({ firesAtOnce: [], neverFires: ['r4'] });
  });
});
