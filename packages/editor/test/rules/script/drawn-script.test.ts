import { type Rule, ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { drawnScript, drawsSameWorld } from '../../../src/rules/script/drawn-script.js';
import { rulesScript } from '../../fixtures/rules.js';

describe('the script the editor’s world draws', () => {
  it('skips each rule with an empty field and leaves out what names an emptied place in a computer plan', () => {
    const script = rulesScript();
    const [seat] = script.computer;
    if (seat === undefined) throw new Error('the fixture holds a computer plan');
    const [defend, creatures] = seat.tasks;
    // As a crop leaves the plan whose soldiers' post and defended area it cut off.
    const emptied = ScriptDocument.parse({
      ...script,
      computer: [{ ...seat, idleArea: null, tasks: [{ ...defend, area: null }, creatures] }],
    });
    const drawn = drawnScript(emptied);
    const skipped = drawn.folders.flatMap((folder) =>
      folder.rules.flatMap((rule) => (rule.skip === true ? [rule.id] : [])),
    );
    expect(skipped).toEqual(['r5']);
    expect(drawn.folders[0]).toBe(emptied.folders[0]);
    const { idleArea: _, ...postless } = seat;
    expect(drawn.computer).toEqual([{ ...postless, tasks: [creatures] }]);
    expect(ScriptDocument.safeParse(drawn).success).toBe(true);
  });
});

/** `script` with the rules of its first folder passed through `rules`. */
function withFirstRules(script: ScriptDocument, rules: (list: readonly Rule[]) => Rule[]): ScriptDocument {
  const [first, ...rest] = script.folders;
  if (first === undefined) throw new Error('the fixture holds a folder');
  return { ...script, folders: [{ ...first, rules: rules(first.rules) }, ...rest] };
}

describe('whether two scripts draw the same editor world', () => {
  const script = rulesScript();
  const tint = { kind: 'tintArea', area: 'a1', tint: '#675e57', landOnly: false } as const;

  it('draws the same world for a rule renamed, moved, added or emptied', () => {
    const renamed = withFirstRules(script, (rules) => rules.map((rule) => ({ ...rule, label: 'Nowa' })));
    expect(drawsSameWorld(script, renamed)).toBe(true);
    expect(
      drawsSameWorld(
        script,
        withFirstRules(script, (rules) => [...rules].reverse()),
      ),
    ).toBe(true);
    const [first] = script.folders[0]?.rules ?? [];
    if (first === undefined) throw new Error('the fixture holds a rule');
    const emptied = withFirstRules(script, (rules) => [{ ...first, id: 'r9', actions: [] }, ...rules]);
    expect(drawsSameWorld(script, emptied)).toBe(true);
  });

  it('draws another world for any change of the script but its rules', () => {
    const [unit] = script.units;
    if (unit === undefined) throw new Error('the fixture holds a unit');
    expect(drawsSameWorld(script, { ...script, units: [{ ...unit, hx: unit.hx + 2 }] })).toBe(false);
    expect(drawsSameWorld(script, { ...script, places: [...script.places] })).toBe(false);
    // A part one script holds and the other lacks.
    expect(drawsSameWorld({ ...script, victory: [] }, script)).toBe(false);
  });

  it('draws another world for a whole-map tint or a weather a lowered rule gains, loses or changes', () => {
    const tinted = withFirstRules(script, (rules) =>
      rules.map((rule, at) => (at === 0 ? { ...rule, actions: [...rule.actions, tint] } : rule)),
    );
    expect(drawsSameWorld(script, tinted)).toBe(false);
    expect(drawsSameWorld(tinted, script)).toBe(false);
    const retinted = withFirstRules(tinted, (rules) =>
      rules.map((rule, at) =>
        at === 0
          ? {
              ...rule,
              actions: rule.actions.map((line) => (line === tint ? { ...tint, tint: '#968a79' } : line)),
            }
          : rule,
      ),
    );
    expect(drawsSameWorld(tinted, retinted)).toBe(false);
  });
});
