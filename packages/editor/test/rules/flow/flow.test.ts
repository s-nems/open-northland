import { type ScriptDocument, ScriptDocument as ScriptSchema } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { HUB_LINKS, outOfPlay, ruleFlow, scriptIndex } from '../../../src/rules/index.js';
import { rulesScript } from '../../fixtures/rules.js';

interface RuleShape {
  readonly active?: true;
  readonly skip?: true;
  readonly label?: string;
  readonly conditions?: readonly object[];
  readonly actions?: readonly object[];
}

/** A script of the fixture's places and things whose rules are `rules`, in run order by id. */
function scriptOf(rules: Readonly<Record<string, RuleShape>>): ScriptDocument {
  return ScriptSchema.parse({
    ...rulesScript(),
    folders: [
      {
        id: 'f1',
        rules: Object.entries(rules).map(([id, shape]) => ({
          id,
          require: 'all',
          conditions: [],
          actions: [],
          ...shape,
        })),
      },
    ],
  });
}

const on = (rule: string) => ({ kind: 'switchOnRule', rule });
const off = (rule: string) => ({ kind: 'switchOffRule', rule });

function flowOf(script: ScriptDocument) {
  return ruleFlow(scriptIndex({ script }));
}

const linksOf = (script: ScriptDocument) =>
  flowOf(script).links.map((link) => `${link.from}>${link.to} ${link.kind}`);

describe('the flow of rules', () => {
  it('lays rules in columns by the shortest switching path, the rest after them', () => {
    const script = scriptOf({
      r1: { active: true, actions: [on('r3'), on('r2')] },
      r2: { actions: [on('r4')], conditions: [{ kind: 'ruleHolds', rule: 'r9' }] },
      r3: { actions: [on('r4')] },
      r4: { actions: [on('r1')] },
      r5: {},
      r6: { skip: true, actions: [on('r5')] },
      r7: {},
      r8: { actions: [on('r7')], conditions: [{ kind: 'ruleHolds', rule: 'r10' }] },
      r9: {},
      r10: {},
    });
    const flow = flowOf(script);
    // r9 has no actions and r2, in play, asks after it: it is judged from the start.
    expect(flow.steps).toEqual([['r1', 'r9'], ['r2', 'r3'], ['r4']]);
    expect(flow.never).toEqual(['r5', 'r6', 'r7', 'r8', 'r10']);
    expect(flow.cards.get('r9')).toMatchObject({ column: 0, entry: 'asked' });
    expect(flow.cards.get('r4')).toMatchObject({ column: 2, entry: 'switched' });
    expect(flow.cards.get('r7')).toMatchObject({ column: flow.steps.length, entry: 'never' });

    const index = scriptIndex({ script });
    const rules = script.folders.flatMap((folder) => folder.rules);
    const neverInPlay = rules.filter((rule) => outOfPlay(index, rule)).map((rule) => rule.id);
    // r7 and r10 come into play only through r8, which never does.
    expect(neverInPlay).toEqual(['r5', 'r6', 'r8']);
  });

  it('brings into play a rule whose actions another runs, and what those actions switch on', () => {
    const flow = flowOf(
      scriptOf({
        r1: { active: true, actions: [{ kind: 'runRuleActions', rule: 'r2' }] },
        r2: { conditions: [{ kind: 'never' }], actions: [on('r3')] },
        r3: {},
      }),
    );
    expect(flow.steps).toEqual([['r1'], ['r2'], ['r3']]);
    expect(flow.never).toEqual([]);
  });

  it('links two rules once per kind, cause to effect, and marks the ones that run back', () => {
    const flow = flowOf(
      scriptOf({
        r1: {
          active: true,
          actions: [
            on('r2'),
            off('r3'),
            { kind: 'setRuleVisible', rule: 'r3', visible: true },
            { kind: 'openTribute', tribute: 'tr1', from: 0, to: 1, text: 't1' },
            on('r1'),
            off('r1'),
          ],
        },
        r2: {
          conditions: [
            { kind: 'ruleLastHeld', rule: 'r1' },
            { kind: 'ruleActive', rule: 'r1' },
            { kind: 'tributePaid', tribute: 'tr1' },
          ],
          actions: [on('r1'), on('r1')],
        },
        r3: { skip: true, actions: [off('r3')] },
      }),
    );
    const links = flow.links.map(({ from, to, kind, back, skipped }) => ({ from, to, kind, back, skipped }));
    expect(links).toHaveLength(6);
    expect(links).toEqual(
      expect.arrayContaining([
        { from: 'r1', to: 'r2', kind: 'on', back: false, skipped: false },
        { from: 'r1', to: 'r3', kind: 'off', back: false, skipped: false },
        { from: 'r1', to: 'r3', kind: 'shown', back: false, skipped: false },
        { from: 'r1', to: 'r2', kind: 'waits', back: false, skipped: false },
        { from: 'r1', to: 'r2', kind: 'tribute', back: false, skipped: false },
        { from: 'r2', to: 'r1', kind: 'on', back: true, skipped: false },
      ]),
    );
    expect(flow.cards.get('r1')).toMatchObject({ switchesItselfOn: true, switchesItselfOff: true });
    expect(flow.cards.get('r3')).toMatchObject({
      switchesItselfOn: false,
      switchesItselfOff: true,
      skip: true,
    });
  });

  it('marks a link a rule the game leaves out holds, which brings no rule into play', () => {
    const flow = flowOf(
      scriptOf({
        r1: { active: true, actions: [on('r2')] },
        r2: { skip: true, actions: [on('r3')] },
        r3: {},
      }),
    );
    expect(flow.links.map(({ from, to, skipped }) => ({ from, to, skipped }))).toEqual([
      { from: 'r1', to: 'r2', skipped: false },
      { from: 'r2', to: 'r3', skipped: true },
    ]);
    expect(flow.never).toEqual(['r3']);
  });

  it('draws no link for a line that hides a rule from the mission objectives', () => {
    const shows = (visible: boolean) => ({ kind: 'setRuleVisible', rule: 'r2', visible });
    expect(linksOf(scriptOf({ r1: { active: true, actions: [shows(false)] }, r2: {} }))).toEqual([]);
    expect(linksOf(scriptOf({ r1: { active: true, actions: [shows(false), shows(true)] }, r2: {} }))).toEqual(
      ['r1>r2 shown'],
    );
  });

  it('leaves out a divider between rules, but not a rule labelled like one that a line names', () => {
    const divider = { label: '----- Wave -----', conditions: [{ kind: 'never' }] };
    const flow = flowOf(
      scriptOf({
        r1: { active: true, actions: [on('r3')] },
        r2: divider,
        r3: {},
        r4: divider,
        r5: { actions: [on('r4')] },
      }),
    );
    expect(flow.steps).toEqual([['r1'], ['r3']]);
    expect(flow.never).toEqual(['r4', 'r5']);
    expect(flow.cards.has('r2')).toBe(false);
  });

  it(`bundles a kind of links into or out of a rule past ${HUB_LINKS}`, () => {
    /** r1 switches on `count` rules, each of which switches the last one on. */
    const fan = (count: number) => {
      const middle = Array.from({ length: count }, (_, at) => `r${at + 2}`);
      const last = `r${count + 2}`;
      return flowOf(
        scriptOf({
          r1: { active: true, actions: middle.map(on) },
          ...Object.fromEntries(middle.map((id) => [id, { actions: [on(last)] }])),
          [last]: {},
        }),
      );
    };
    const atThreshold = fan(HUB_LINKS);
    expect(atThreshold.links.some((link) => link.bundledAtFrom || link.bundledAtTo)).toBe(false);
    expect([...atThreshold.cards.values()].every((card) => card.hubs.length === 0)).toBe(true);

    const past = fan(HUB_LINKS + 1);
    const last = `r${HUB_LINKS + 3}`;
    expect(past.links.every((link) => link.bundledAtFrom === (link.from === 'r1'))).toBe(true);
    expect(past.links.every((link) => link.bundledAtTo === (link.to === last))).toBe(true);
    expect(past.cards.get('r1')?.hubs).toEqual([{ kind: 'on', direction: 'out', count: HUB_LINKS + 1 }]);
    expect(past.cards.get(last)?.hubs).toEqual([{ kind: 'on', direction: 'in', count: HUB_LINKS + 1 }]);
  });

  it(`links a tribute's openers to its payers only up to ${HUB_LINKS} pairs`, () => {
    /** `openers` rules open tribute tr1 and `payers` other rules wait for its payment. */
    const tribute = (openers: number, payers: number) => {
      const opens = Array.from({ length: openers }, (_, at) => `r${at + 1}`);
      const pays = Array.from({ length: payers }, (_, at) => `r${openers + at + 1}`);
      return flowOf(
        scriptOf({
          ...Object.fromEntries(
            opens.map((id) => [
              id,
              {
                active: true,
                actions: [{ kind: 'openTribute', tribute: 'tr1', from: 0, to: 1, text: 't1' }],
              },
            ]),
          ),
          ...Object.fromEntries(
            pays.map((id) => [id, { active: true, conditions: [{ kind: 'tributePaid', tribute: 'tr1' }] }]),
          ),
        }),
      );
    };
    const paired = tribute(2, HUB_LINKS / 2);
    expect(paired.links.filter((link) => link.kind === 'tribute')).toHaveLength(HUB_LINKS);
    expect([...paired.cards.values()].every((card) => card.tributes.length === 0)).toBe(true);

    const past = tribute(3, 3);
    expect(past.links.some((link) => link.kind === 'tribute')).toBe(false);
    expect(past.cards.get('r1')?.tributes).toEqual([{ tribute: 'tr1', role: 'opens' }]);
    expect(past.cards.get('r6')?.tributes).toEqual([{ tribute: 'tr1', role: 'paid' }]);
  });

  it('counts against that cut-off only the pairs of two rules', () => {
    // Each rule opens tribute tr1 and waits for its payment: a rule paired with itself links nothing.
    const rules = 3;
    expect(rules * rules > HUB_LINKS && rules * (rules - 1) <= HUB_LINKS).toBe(true);
    const both = {
      active: true,
      actions: [{ kind: 'openTribute', tribute: 'tr1', from: 0, to: 1, text: 't1' }],
      conditions: [{ kind: 'tributePaid', tribute: 'tr1' }],
    } as const;
    const ids = Array.from({ length: rules }, (_, at) => `r${at + 1}`);
    const flow = flowOf(scriptOf(Object.fromEntries(ids.map((id) => [id, both]))));
    expect(flow.links.filter((link) => link.kind === 'tribute')).toHaveLength(rules * (rules - 1));
    expect([...flow.cards.values()].every((card) => card.tributes.length === 0)).toBe(true);
  });

  it('lays a rule only a computer plan switches on in the first step, its own switches after it', () => {
    const base = scriptOf({ r1: { active: true }, r2: { actions: [on('r3')] }, r3: {}, r4: {} });
    const script = ScriptSchema.parse({
      ...base,
      computer: base.computer.map((seat) => ({
        ...seat,
        tasks: [...seat.tasks, { kind: 'switchOnRule', condition: 'always', rule: 'r2' }],
      })),
    });
    const flow = flowOf(script);
    expect(flow.steps).toEqual([['r1'], ['r2'], ['r3']]);
    expect(flow.never).toEqual(['r4']);
    expect(flow.cards.get('r2')).toMatchObject({ column: 1, entry: 'plan', planSwitchers: [1] });
    expect(flow.cards.get('r3')).toMatchObject({ entry: 'switched', planSwitchers: [] });
  });

  it('keeps an empty first column while no rule is on at the start, and none for an empty script', () => {
    const flow = flowOf(scriptOf({ r1: { actions: [on('r2')] }, r2: {} }));
    expect(flow.steps).toEqual([[]]);
    expect(flow.never).toEqual(['r1', 'r2']);
    expect(flow.cards.get('r1')).toMatchObject({ column: 1, entry: 'never' });
    expect(flowOf(scriptOf({})).steps).toEqual([]);
  });

  it('prints the seats, places and groups a rule names and its goal, repeat and skip', () => {
    const flow = flowOf(rulesScript());
    expect(flow.cards.get('r2')).toMatchObject({ seats: [0, 1], places: ['a1'], groups: ['gp200'] });
    expect(flow.cards.get('r3')).toMatchObject({
      places: ['p1'],
      groups: ['gp200'],
      repeat: true,
      skip: false,
    });
    expect(flow.cards.get('r4')).toMatchObject({ seats: [0], visible: true, objective: 't1', repeat: false });
  });

  it('is built once per script, of the script its index reads, and anew after an edit', () => {
    const scope = { script: scriptOf({ r1: { active: true, actions: [on('r2')] }, r2: {} }) };
    const index = scriptIndex(scope);
    const first = ruleFlow(index);
    expect(ruleFlow(index)).toBe(first);

    const before = scope.script;
    scope.script = scriptOf({ r1: { active: true }, r2: {} });
    expect(ruleFlow(index).never).toEqual(['r2']);
    expect(ruleFlow(scriptIndex({ script: before }))).toBe(first);
  });
});
