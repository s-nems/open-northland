import { type ScriptDocument, ScriptDocument as ScriptSchema } from '@open-northland/data/map-format';
import { scriptIndex } from '@open-northland/editor/rules';
import { describe, expect, it } from 'vitest';
import { rulesScript } from '../../../../../../../editor/test/fixtures/rules.js';
import { testNames } from '../../../../../../../editor/test/support/rule-vocabulary.js';
import { ruleLinks, usedThings } from '../../../../../../src/entries/editor/stages/rules/opened/links.js';

/** The fixture with r4 switching r2 on and off, showing it and waiting for it, and r3 left out of the
 *  game. */
function linked(): ScriptDocument {
  const base = rulesScript();
  return ScriptSchema.parse({
    ...base,
    folders: base.folders.map((folder) => ({
      ...folder,
      rules: folder.rules.map((rule) => {
        if (rule.id === 'r3') return { ...rule, skip: true };
        if (rule.id !== 'r4') return rule;
        return {
          ...rule,
          actions: [
            ...rule.actions,
            { op: 'DeactivateMission', rule: 'r2' },
            { op: 'SetVisible', rule: 'r2', visible: true },
            { op: 'ActivateMission', rule: 'r2' },
          ],
          conditions: [...rule.conditions, { op: 'IfMissionIsActive', rule: 'r2' }],
        };
      }),
    })),
  });
}

describe("the opened rule's links", () => {
  it('lists the rules that switch it on or off, show it or wait for it, each once and in run order', () => {
    const script = linked();
    const links = ruleLinks(scriptIndex({ script }), 'r2');
    expect(Object.fromEntries(links)).toEqual({
      on: [
        { rule: 'r1', skipped: false },
        { rule: 'r4', skipped: false },
      ],
      off: [
        { rule: 'r3', skipped: true },
        { rule: 'r4', skipped: false },
      ],
      shown: [{ rule: 'r4', skipped: false }],
      waits: [{ rule: 'r4', skipped: false }],
    });
  });

  it('leaves out its own lines', () => {
    const script = rulesScript();
    expect(ruleLinks(scriptIndex({ script }), 'r5').size).toBe(0);
  });

  it('names the places and groups it uses in the order of its lines', () => {
    const script = rulesScript();
    const things = usedThings(scriptIndex({ script }), testNames(), 'r2');
    expect(things.map((thing) => (thing.kind === 'place' ? thing.place.id : thing.group.id))).toEqual([
      'g1',
      'a1',
    ]);
  });
});
