import { describe, expect, it } from 'vitest';
import { deleteFromScript, deleteRules } from '../../../src/rules/script/delete.js';
import { ruleOf } from '../../../src/rules/script/rules.js';
import { rulesScript } from '../../fixtures/rules.js';
import { canonicalScript } from '../../support/canonical-script.js';

const order = (script: ReturnType<typeof rulesScript>) =>
  script.folders.flatMap((folder) => folder.rules.map((rule) => rule.id));

describe('deleting from the script', () => {
  it('deletes rules and empties the fields of the lines that name them, moving no other rule', () => {
    const edit = deleteRules(rulesScript(), ['r2'], 'clear');
    expect(order(edit.script)).toEqual(['r1', 'r3', 'r4', 'r5']);
    expect(ruleOf(edit.script, 'r1').actions[2]).toEqual({ op: 'ActivateMission', rule: null });
    expect(ruleOf(edit.script, 'r3').actions[1]).toEqual({ op: 'DeactivateMission', rule: null });
    expect(edit.step).toEqual({ key: 'rules.steps.deleteRules', params: { count: 1 } });
    expect(edit.parts).toEqual(['rules']);
    expect(canonicalScript(edit.script)).toStrictEqual(edit.script);
  });

  it('deletes rules with the lines that name them when the author asks', () => {
    const edit = deleteRules(rulesScript(), ['r2', 'r4'], 'remove');
    expect(order(edit.script)).toEqual(['r1', 'r3', 'r5']);
    expect(ruleOf(edit.script, 'r1').actions.map((line) => line.op)).toEqual(['PlayCutscene', 'ExploreArea']);
    expect(ruleOf(edit.script, 'r3').actions.map((line) => line.op)).toEqual(['SendHuman']);
    expect(ruleOf(edit.script, 'r5')).toEqual(ruleOf(rulesScript(), 'r5'));
    expect(() => deleteRules(rulesScript(), ['r2', 'r9'], 'clear')).toThrow('lacks a rule');
  });

  it('deletes a place and empties every line and computer field that names it', () => {
    const edit = deleteFromScript(rulesScript(), 'p1');
    expect(edit.script.places.map((place) => place.id)).toEqual(['a1', 'a2', 'sq1']);
    expect(ruleOf(edit.script, 'r3').actions[0]).toEqual({ op: 'SendHuman', people: 'g1', point: null });
    expect(edit.script.computer[0]?.tasks[1]).toMatchObject({ kind: 'createCreatures', point: null });
    expect(edit.step.key).toBe('rules.steps.deletePlace');
    expect(edit.parts).toEqual(['rules', 'seats']);
    const area = deleteFromScript(rulesScript(), 'a2');
    expect(area.script.computer[0]).toMatchObject({ defaultPosition: null, tasks: [{ area: null }, {}] });
    expect(canonicalScript(area.script)).toStrictEqual(area.script);
  });

  it('deletes a group, takes its units and created creatures out of it and empties its lines', () => {
    const edit = deleteFromScript(rulesScript(), 'g1');
    expect(edit.script.groups.map((group) => group.id)).toEqual(['g2']);
    expect(ruleOf(edit.script, 'r2').conditions[0]).toEqual({
      op: 'FindPosByHumans',
      people: null,
      area: 'a1',
    });
    expect(edit.script.units.map((unit) => 'group' in unit && unit.group)).toEqual([false, 'g2', false]);
    expect('group' in (edit.script.computer[0]?.tasks[1] ?? {})).toBe(false);
    expect(edit.parts).toEqual(['rules', 'units', 'seats']);
    expect(canonicalScript(edit.script)).toStrictEqual(edit.script);
  });

  it('deletes a tribute or a signal and empties the lines that name it', () => {
    const tribute = deleteFromScript(rulesScript(), 'tr1');
    expect(ruleOf(tribute.script, 'r2').actions[0]).toMatchObject({ tribute: null });
    expect(tribute.step.key).toBe('rules.steps.deleteTribute');
    const signal = deleteFromScript(rulesScript(), 'sg1');
    expect(ruleOf(signal.script, 'r2').actions[1]).toMatchObject({ signal: null });
    expect(signal.script.signals).toEqual([]);
    expect(() => deleteFromScript(rulesScript(), 'g9')).toThrow('no place, group, tribute or signal g9');
  });
});
