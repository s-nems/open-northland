import type { Rule, ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { marchChain, mergeMarchChain } from '../../../src/rules/script/march-chain.js';
import { rulesScript } from '../../fixtures/rules.js';

const GROUP = 'gp200';

const rule = (id: Rule['id'], conditions: Rule['conditions'], actions: Rule['actions']): Rule => ({
  id,
  active: true,
  require: 'all',
  conditions,
  actions,
});

/**
 * A wave that walks beach, village, far valley: the head sends it and switches the second rule on, which
 * waits for the group in the village's area; the third march shares its rule with another action.
 */
function chained(): ScriptDocument {
  const script = rulesScript();
  return {
    ...script,
    places: [
      ...script.places,
      { id: 'p2', kind: 'point', hx: 20, hy: 22 },
      { id: 'p3', kind: 'point', hx: 30, hy: 32 },
    ],
    folders: [
      {
        id: 'f1',
        rules: [
          rule(
            'r1',
            [],
            [
              { kind: 'sendGroup', group: GROUP, destination: 'p1' },
              { kind: 'switchOnRule', rule: 'r2' },
            ],
          ),
          rule(
            'r2',
            [{ kind: 'groupInArea', group: GROUP, area: 'a1' }],
            [{ kind: 'sendGroup', group: GROUP, destination: 'p2' }],
          ),
          rule(
            'r3',
            [],
            [
              { kind: 'sendGroup', group: GROUP, destination: 'p3' },
              { kind: 'switchOnRule', rule: 'r1' },
            ],
          ),
        ],
      },
    ],
  };
}

describe('a chain of marches', () => {
  it('finds the later marches of the same group, and none from a line that is not the first', () => {
    expect(marchChain(chained(), 'r1', 0)).toEqual({
      group: GROUP,
      peaceful: false,
      steps: [
        { rule: 'r1', line: 0, point: 'p1', alone: false, waits: false },
        { rule: 'r2', line: 0, point: 'p2', alone: true, waits: true },
        { rule: 'r3', line: 0, point: 'p3', alone: false, waits: false },
      ],
    });
    expect(marchChain(chained(), 'r1', 1)).toBeNull();
    expect(marchChain(chained(), 'r3', 0)).toBeNull();
  });

  it('chains the marches of a group of vehicles too, and takes a march along a route for no step', () => {
    const base = chained();
    const carts = 'gv60';
    const sent = (destination: 'p1' | 'p2' | 'rt9') =>
      ({ kind: 'sendGroup', group: carts, destination }) as const;
    const script: ScriptDocument = {
      ...base,
      groups: [...base.groups, { id: carts, kind: 'vehicles' }],
      folders: [{ id: 'f1', rules: [rule('r1', [], [sent('p1'), sent('rt9'), sent('p2')])] }],
    };
    const chain = marchChain(script, 'r1', 0);
    expect(chain?.steps.map((step) => [step.line, step.point])).toEqual([
      [0, 'p1'],
      [2, 'p2'],
    ]);
    expect(marchChain(script, 'r1', 1)).toBeNull();
    if (chain === null) throw new Error('the fixture holds a chain');
    const merged = mergeMarchChain(script, chain, [0, 1], undefined);
    expect(merged.script.folders[0]?.rules[0]?.actions).toEqual([
      { kind: 'sendGroup', group: carts, destination: merged.route },
      sent('rt9'),
    ]);
  });

  it('merges the chain into one march along a new route and drops the rules it emptied', () => {
    const script = chained();
    const chain = marchChain(script, 'r1', 0);
    if (chain === null) throw new Error('the fixture holds a chain');
    const merged = mergeMarchChain(script, chain, [0, 1, 2], 'Szlak');
    expect(merged.refused).toBeNull();
    expect(merged.removed).toEqual(['r2']);
    expect(merged.script.places.at(-1)).toEqual({
      id: 'rt1',
      kind: 'route',
      label: 'Szlak',
      nodes: [
        { hx: 10, hy: 12 },
        { hx: 20, hy: 22 },
        { hx: 30, hy: 32 },
      ],
    });
    const rules = merged.script.folders.flatMap((folder) => folder.rules);
    expect(rules.map((each) => [each.id, each.actions])).toEqual([
      // The line that switched the dropped rule on went with it.
      ['r1', [{ kind: 'sendGroup', group: GROUP, destination: 'rt1' }]],
      ['r3', [{ kind: 'switchOnRule', rule: 'r1' }]],
    ]);
  });

  it('chains only the marches that go as peacefully as the first, and merges them into a peaceful march', () => {
    const base = chained();
    const sent = (destination: 'p1' | 'p2' | 'p3', peaceful: boolean) =>
      ({ kind: 'sendGroup', group: GROUP, destination, ...(peaceful ? { peaceful: true } : {}) }) as const;
    const script: ScriptDocument = {
      ...base,
      folders: [
        { id: 'f1', rules: [rule('r1', [], [sent('p1', true), sent('p2', false), sent('p3', true)])] },
      ],
    };
    const calm = marchChain(script, 'r1', 0);
    expect([calm?.peaceful, calm?.steps.map((step) => step.point)]).toEqual([true, ['p1', 'p3']]);
    // An attacking march chains the attacking ones alone: one is no chain.
    expect(marchChain(script, 'r1', 1)).toBeNull();
    if (calm === null) throw new Error('the fixture holds a chain');
    const merged = mergeMarchChain(script, calm, [0, 1], undefined);
    expect(merged.script.folders[0]?.rules[0]?.actions).toEqual([
      { kind: 'sendGroup', group: GROUP, destination: merged.route, peaceful: true },
      sent('p2', false),
    ]);
  });

  it('drops a rule the merge left empty in turn, and names a rule that waits for nothing now', () => {
    const base = chained();
    const script: ScriptDocument = {
      ...base,
      folders: [
        {
          id: 'f1',
          rules: [
            rule(
              'r1',
              [],
              [
                { kind: 'sendGroup', group: GROUP, destination: 'p1' },
                { kind: 'switchOnRule', rule: 'r2' },
              ],
            ),
            rule(
              'r2',
              [{ kind: 'groupInArea', group: GROUP, area: 'a1' }],
              [
                { kind: 'sendGroup', group: GROUP, destination: 'p2' },
                { kind: 'switchOnRule', rule: 'r3' },
              ],
            ),
            rule('r3', [], [{ kind: 'sendGroup', group: GROUP, destination: 'p3' }]),
            rule('r4', [{ kind: 'ruleHolds', rule: 'r3' }], [{ kind: 'switchOnRule', rule: 'r4' }]),
          ],
        },
      ],
    };
    const chain = marchChain(script, 'r1', 0);
    if (chain === null) throw new Error('the fixture holds a chain');
    const merged = mergeMarchChain(script, chain, [0, 1, 2], undefined);
    expect([...merged.removed].sort()).toEqual(['r2', 'r3']);
    expect(merged.unconditioned).toEqual(['r4']);
    expect(merged.script.folders[0]?.rules.map((each) => each.id)).toEqual(['r1', 'r4']);
  });

  it('leaves a march the author took off the list where it was, and refuses a way of one node', () => {
    const script = chained();
    const chain = marchChain(script, 'r1', 0);
    if (chain === null) throw new Error('the fixture holds a chain');
    const merged = mergeMarchChain(script, chain, [0, 2], undefined);
    expect(merged.removed).toEqual([]);
    expect(merged.script.folders[0]?.rules[1]?.actions).toEqual([
      { kind: 'sendGroup', group: GROUP, destination: 'p2' },
    ]);
    const alone = mergeMarchChain(script, chain, [0], undefined);
    expect(alone.refused).toBe('routeShort');
    expect(alone.script).toBe(script);
  });
});
