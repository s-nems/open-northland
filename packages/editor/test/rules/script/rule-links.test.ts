import { type ScriptDocument, ScriptDocument as ScriptSchema } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { scriptIndex } from '../../../src/rules/index.js';
import { ruleLinks, shownBy, usedThings } from '../../../src/rules/script/rule-links.js';
import { rulesScript } from '../../fixtures/rules.js';
import { testNames } from '../../support/rule-vocabulary.js';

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
            { kind: 'switchOffRule', rule: 'r2' },
            { kind: 'setRuleVisible', rule: 'r2', visible: true },
            { kind: 'switchOnRule', rule: 'r2' },
          ],
          conditions: [...rule.conditions, { kind: 'ruleActive', rule: 'r2' }],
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

  it('lists a rule that hides it from the objectives as no link', () => {
    const base = rulesScript();
    const hide = { kind: 'setRuleVisible', rule: 'r2', visible: false };
    const script = ScriptSchema.parse({
      ...base,
      folders: base.folders.map((folder) => ({
        ...folder,
        rules: folder.rules.map((rule) =>
          rule.id === 'r4' ? { ...rule, actions: [...rule.actions, hide] } : rule,
        ),
      })),
    });
    const index = scriptIndex({ script });
    expect(ruleLinks(index, 'r2').has('shown')).toBe(false);
    expect(shownBy(index, 'r2')).toEqual([]);
    expect(shownBy(scriptIndex({ script: linked() }), 'r2')).toEqual(['r4']);
  });

  it('leaves out its own lines', () => {
    const script = rulesScript();
    expect(ruleLinks(scriptIndex({ script }), 'r5').size).toBe(0);
  });

  it('names the places and groups it uses in the order of its lines', () => {
    const script = rulesScript();
    const things = usedThings(scriptIndex({ script }), testNames(), 'r2');
    expect(things.map((thing) => (thing.kind === 'place' ? thing.place.id : thing.group.id))).toEqual([
      'gp200',
      'a1',
    ]);
  });
});
