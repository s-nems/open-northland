import { mapStageRefusals, type ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { deleteFromScript, deleteRules } from '../../../src/rules/script/delete.js';
import { ruleOf, withRule } from '../../../src/rules/script/rules.js';
import { CONTENT_NAMES, openedFixture } from '../../fixtures/map.js';
import { rulesScript } from '../../fixtures/rules.js';
import { canonicalScript } from '../../support/canonical-script.js';

const order = (script: ReturnType<typeof rulesScript>) =>
  script.folders.flatMap((folder) => folder.rules.map((rule) => rule.id));

describe('deleting from the script', () => {
  it('deletes rules and empties the fields of the lines that name them, moving no other rule', () => {
    const edit = deleteRules(rulesScript(), ['r2'], 'clear');
    expect(order(edit.script)).toEqual(['r1', 'r3', 'r4', 'r5']);
    expect(ruleOf(edit.script, 'r1').actions[2]).toEqual({ kind: 'switchOnRule', rule: null });
    expect(ruleOf(edit.script, 'r3').actions[1]).toEqual({ kind: 'switchOffRule', rule: null });
    expect(edit.step).toEqual({ key: 'rules.steps.deleteRules', params: { count: 1 } });
    expect(edit.parts).toEqual(['rules']);
    expect(canonicalScript(edit.script)).toStrictEqual(edit.script);
  });

  it('deletes rules with the lines that name them when the author asks', () => {
    const edit = deleteRules(rulesScript(), ['r2', 'r4'], 'remove');
    expect(order(edit.script)).toEqual(['r1', 'r3', 'r5']);
    expect(ruleOf(edit.script, 'r1').actions.map((line) => line.kind)).toEqual(['showPage', 'revealArea']);
    expect(ruleOf(edit.script, 'r3').actions.map((line) => line.kind)).toEqual(['sendGroup']);
    expect(ruleOf(edit.script, 'r5')).toEqual(ruleOf(rulesScript(), 'r5'));
    expect(() => deleteRules(rulesScript(), ['r2', 'r9'], 'clear')).toThrow('lacks a rule');
  });

  it('lists the rules that lost their last condition with the lines that named a deleted rule', () => {
    const empty = withRule(rulesScript(), 'r1', (rule) => ({ ...rule, conditions: [] }));
    expect(deleteRules(empty, ['r3'], 'remove').withoutConditions).toEqual(['r4']);
    expect(deleteRules(rulesScript(), ['r3'], 'clear').withoutConditions).toEqual([]);
  });

  it('leaves a map the game refuses only for the fields it emptied, a draft to fill', () => {
    const { map } = openedFixture();
    const refusals = (script: ScriptDocument) =>
      mapStageRefusals({ ...map, main: { ...map.main, script } }, null, CONTENT_NAMES).filter(
        ({ stage }) => stage === 'identity' || stage === 'references',
      );
    const empty = (path: readonly (string | number)[]) => ({
      document: 'script',
      subMap: null,
      path,
      reason: 'references.emptyField',
      params: {},
    });
    // r5 sends its people to a point nobody chose yet.
    const unfilled = empty(['folders', 1, 'rules', 1, 'actions', 2, 'destination']);
    expect(refusals(rulesScript())).toEqual([{ stage: 'references', refusals: [unfilled], omitted: 0 }]);
    const cleared = refusals(deleteRules(rulesScript(), ['r2'], 'clear').script);
    expect(cleared).toEqual([
      {
        stage: 'references',
        refusals: [
          empty(['folders', 0, 'rules', 0, 'actions', 2, 'rule']),
          empty(['folders', 0, 'rules', 1, 'actions', 1, 'rule']),
          unfilled,
        ],
        omitted: 0,
      },
    ]);
    expect(refusals(deleteRules(rulesScript(), ['r2'], 'remove').script)).toEqual(refusals(rulesScript()));
    const place = refusals(deleteFromScript(rulesScript(), 'p1').script);
    expect(place[0]?.refusals.map(({ reason }) => reason)).toEqual(Array(3).fill('references.emptyField'));
  });

  it('deletes a place and empties every line and computer field that names it', () => {
    const edit = deleteFromScript(rulesScript(), 'p1');
    expect(edit.script.places.map((place) => place.id)).toEqual(['a1', 'a2', 'sq1']);
    expect(ruleOf(edit.script, 'r3').actions[0]).toEqual({
      kind: 'sendGroup',
      group: 'gp200',
      destination: null,
    });
    expect(edit.script.computer[0]?.tasks[1]).toMatchObject({ kind: 'spawnPeople', point: null });
    expect(edit.step.key).toBe('rules.steps.deletePlace');
    expect(edit.parts).toEqual(['rules', 'seats']);
    const area = deleteFromScript(rulesScript(), 'a2');
    expect(area.script.computer[0]).toMatchObject({ idleArea: null, tasks: [{ area: null }, {}] });
    expect(canonicalScript(area.script)).toStrictEqual(area.script);
  });

  it('deletes a route and empties the march along it and the patrol that walks it', () => {
    const script = rulesScript();
    const [plan] = script.computer;
    if (plan === undefined) throw new Error('fixture: no computer seat');
    const walked = withRule(
      {
        ...script,
        places: [
          ...script.places,
          {
            id: 'rt1',
            kind: 'route',
            nodes: [
              { hx: 2, hy: 2 },
              { hx: 8, hy: 6 },
            ],
          },
        ],
        computer: [
          {
            ...plan,
            tasks: [
              {
                kind: 'patrol',
                weight: 1,
                condition: 'always',
                soldiers: { min: 1 },
                route: 'rt1',
                orders: 'attack',
              },
            ],
          },
        ],
      },
      'r3',
      (rule) => ({
        ...rule,
        // The ends of the march go with its route: a line that names none reads neither.
        actions: [{ kind: 'sendGroup', group: 'gp200', destination: 'rt1', fromEnd: true, atEnd: 'loop' }],
      }),
    );
    const edit = deleteFromScript(walked, 'rt1');
    expect(edit.script.places.map((place) => place.id)).toEqual(['p1', 'a1', 'a2', 'sq1']);
    expect(ruleOf(edit.script, 'r3').actions[0]).toEqual({
      kind: 'sendGroup',
      group: 'gp200',
      destination: null,
    });
    expect(edit.script.computer[0]?.tasks[0]).toMatchObject({ kind: 'patrol', route: null });
    expect(edit.step.key).toBe('rules.steps.deletePlace');
  });

  it('deletes a group, takes its units and created creatures out of it and empties its lines', () => {
    const edit = deleteFromScript(rulesScript(), 'gp200');
    expect(edit.script.groups.map((group) => group.id)).toEqual(['gb300']);
    expect(ruleOf(edit.script, 'r2').conditions[0]).toEqual({
      kind: 'groupInArea',
      group: null,
      area: 'a1',
    });
    expect(edit.script.units.map((unit) => 'group' in unit && unit.group)).toEqual([false, 'gb300', false]);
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
    // The computer condition that waited for the signal goes with it, and its task waits for nothing.
    expect(signal.script.computer[0]?.conditions).toEqual([]);
    expect(signal.script.computer[0]?.tasks[0]).toMatchObject({ condition: null });
    expect(signal.parts).toContain('seats');
    expect(() => deleteFromScript(rulesScript(), 'gp9')).toThrow(
      'no place, group, tribute, signal, counter, button or question gp9',
    );
  });
});

describe('deleting what a counter or a list of rules names', () => {
  /** The fixture with counter ct1 that a rule adds to and prints in its goal text, and a rule that
   *  draws one of r2 and r4 to switch on. */
  function counted(): ScriptDocument {
    const script = { ...rulesScript(), counters: [{ id: 'ct1', start: 0 }] } satisfies ScriptDocument;
    return withRule(script, 'r1', (rule) => ({
      ...rule,
      objective: 't1',
      objectiveCounter: 'ct1',
      actions: [
        ...rule.actions,
        { kind: 'addToCounter', counter: 'ct1', amount: 1 },
        { kind: 'switchOnRandomRules', rules: ['r2', 'r4'], count: 1 },
      ],
    }));
  }

  it('empties what named a deleted counter, and its goal text prints none', () => {
    const edit = deleteFromScript(counted(), 'ct1');
    const rule = ruleOf(edit.script, 'r1');
    expect(rule.actions.at(-2)).toEqual({ kind: 'addToCounter', counter: null, amount: 1 });
    expect(rule.objectiveCounter).toBeUndefined();
    expect(edit.script.counters).toBeUndefined();
    expect(edit.step.key).toBe('rules.steps.deleteCounter');
  });

  it('empties the counter and the rule a computer plan names once they are deleted, either way of deleting', () => {
    const script = counted();
    const [plan] = script.computer;
    if (plan === undefined) throw new Error('fixture: no computer seat');
    const named: ScriptDocument = {
      ...script,
      computer: [
        {
          ...plan,
          conditions: [
            ...plan.conditions,
            { id: 'c9', kind: 'counterIs', counter: 'ct1', comparison: 'atLeast', value: 3 },
          ],
          tasks: [...plan.tasks, { kind: 'switchOnRule', condition: 'c9', rule: 'r2' }],
        },
      ],
    };
    const counter = deleteFromScript(named, 'ct1');
    expect(counter.script.computer[0]?.conditions.at(-1)).toMatchObject({ kind: 'counterIs', counter: null });
    expect(counter.parts).toContain('seats');
    for (const lines of ['clear', 'remove'] as const) {
      const rule = deleteRules(named, ['r2'], lines);
      expect(rule.script.computer[0]?.tasks.at(-1)).toEqual({
        kind: 'switchOnRule',
        condition: 'c9',
        rule: null,
      });
      expect(rule.parts).toContain('seats');
    }
  });

  it('takes a deleted rule out of a list that draws among rules, emptying it once none is left', () => {
    const one = deleteRules(counted(), ['r2'], 'clear').script;
    expect(ruleOf(one, 'r1').actions.at(-1)).toEqual({
      kind: 'switchOnRandomRules',
      rules: ['r4'],
      count: 1,
    });
    const both = deleteRules(counted(), ['r2', 'r4'], 'clear').script;
    expect(ruleOf(both, 'r1').actions.at(-1)).toEqual({ kind: 'switchOnRandomRules', rules: null, count: 1 });
  });

  it('keeps a list that draws among rules when the lines naming a deleted rule go, until none is left', () => {
    // r4 keeps its only way to be switched on.
    const one = deleteRules(counted(), ['r2'], 'remove').script;
    expect(ruleOf(one, 'r1').actions.at(-1)).toEqual({
      kind: 'switchOnRandomRules',
      rules: ['r4'],
      count: 1,
    });
    const both = deleteRules(counted(), ['r2', 'r4'], 'remove').script;
    expect(ruleOf(both, 'r1').actions.at(-1)).toEqual({ kind: 'addToCounter', counter: 'ct1', amount: 1 });
  });
});
