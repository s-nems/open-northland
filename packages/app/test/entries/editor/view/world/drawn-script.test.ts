import { type ResultLine, type Rule, ScriptDocument } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { rulesScript } from '../../../../../../editor/test/fixtures/rules.js';
import { drawnScript, drawsSameWorld } from '../../../../../src/entries/editor/view/world/drawn-script.js';

describe('the script the editor’s world draws', () => {
  it('skips each rule with an empty field and leaves out what names an emptied place in a computer plan', () => {
    const script = rulesScript();
    const [seat] = script.computer;
    if (seat === undefined) throw new Error('the fixture holds a computer plan');
    const [defend, creatures] = seat.tasks;
    // As a crop leaves the plan whose soldiers' post and defended area it cut off.
    const emptied = ScriptDocument.parse({
      ...script,
      computer: [{ ...seat, defaultPosition: null, tasks: [{ ...defend, area: null }, creatures] }],
    });
    const drawn = drawnScript(emptied);
    const skipped = drawn.folders.flatMap((folder) =>
      folder.rules.flatMap((rule) => (rule.skip === true ? [rule.id] : [])),
    );
    expect(skipped).toEqual(['r5']);
    expect(drawn.folders[0]).toBe(emptied.folders[0]);
    const { defaultPosition: _, ...postless } = seat;
    expect(drawn.computer).toEqual([{ ...postless, tasks: [creatures] }]);
    expect(ScriptDocument.safeParse(drawn).success).toBe(true);
  });

  it('answers the very script when nothing in it is empty', () => {
    const script = rulesScript();
    const filled = { ...script, folders: script.folders.slice(0, 1) };
    expect(drawnScript(filled)).toBe(filled);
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
  const tint = { op: 'SetVertexColor', area: 'a1', tint: 53 } as const;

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
    expect(drawsSameWorld({ ...script, goals: [] }, script)).toBe(false);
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
          ? { ...rule, actions: rule.actions.map((line) => (line === tint ? { ...tint, tint: 54 } : line)) }
          : rule,
      ),
    );
    expect(drawsSameWorld(tinted, retinted)).toBe(false);
    const raw: ResultLine = { op: 'raw', tokens: ['SetVertexColorOnLand', '10', '12', '5', '53'] };
    expect(
      drawsSameWorld(
        script,
        withFirstRules(script, (rules) => rules.map((rule) => ({ ...rule, actions: [raw] }))),
      ),
    ).toBe(false);
  });

  it('draws the same world for a weather in a rule the world skips until its empty field is filled', () => {
    // r5 sends someone nowhere, so the world skips it with its weather; filled, the weather lights the scene.
    const [, second] = script.folders;
    if (second === undefined) throw new Error('the fixture holds two folders');
    const fill = (point: `p${number}` | null): ScriptDocument => ({
      ...script,
      folders: [
        script.folders[0] ?? second,
        {
          ...second,
          rules: second.rules.map((rule) =>
            rule.id === 'r5'
              ? {
                  ...rule,
                  actions: rule.actions.map((line) => (line.op === 'SendHuman' ? { ...line, point } : line)),
                }
              : rule,
          ),
        },
      ],
    });
    expect(drawsSameWorld(script, fill(null))).toBe(true);
    expect(drawsSameWorld(script, fill('p1'))).toBe(false);
  });
});
