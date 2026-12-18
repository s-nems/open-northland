import { type RuleId, type ScriptDocument, ScriptDocument as ScriptSchema } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import {
  addFollowing,
  derivedLink,
  drawableKinds,
  drawLink,
  moveRule,
  namedEnd,
  orderDrop,
  removableLink,
  removeLink,
  retargetLink,
  ruleFlow,
  scriptIndex,
  startDrop,
} from '../../../src/rules/index.js';
import { rulesScript } from '../../fixtures/rules.js';

interface RuleShape {
  readonly active?: true;
  readonly repeat?: true;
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

const blankRule = (id: string) => ({ id, require: 'all', conditions: [], actions: [] });
const on = (rule: string) => ({ kind: 'switchOnRule', rule });
const shows = (rule: string, visible: boolean) => ({ kind: 'setRuleVisible', rule, visible });
const waitsFor = (rule: string) => ({ kind: 'ruleLastHeld', rule });
const MINUTE_SECONDS = 60;
/** A repeating rule's pause, as the editor writes it last. */
const pause = { kind: 'timePassed', seconds: MINUTE_SECONDS };
/** The largest rule id a script may hold. */
const LAST_RULE = 'r999999999';
const divider: RuleShape = { label: '----- Wave -----', conditions: [{ kind: 'never' }] };
const flowOf = (script: ScriptDocument) => ruleFlow(scriptIndex({ script }));
const linksOf = (script: ScriptDocument) =>
  flowOf(script).links.map((link) => `${link.from}>${link.to} ${link.kind}`);

describe('editing the flow', () => {
  it('draws each kind of link as the line the flow then derives, a wait running back to its source', () => {
    const script = scriptOf({ r1: { active: true }, r2: {} });
    for (const kind of ['on', 'off', 'shown', 'waits'] as const) {
      const drawn = drawLink(script, 'r1', 'r2', kind).script;
      const link = derivedLink('r1', 'r2', kind);
      expect(linksOf(drawn)).toEqual([`${link.from}>${link.to} ${kind}`]);
    }
    expect(derivedLink('r1', 'r2', 'waits')).toEqual({ from: 'r2', to: 'r1', kind: 'waits' });
  });

  it('offers only the kinds not drawn yet, and to the rule itself only switching itself on or off', () => {
    const script = scriptOf({
      r1: { active: true, actions: [on('r2'), on('r1')], conditions: [{ kind: 'ruleHolds', rule: 'r2' }] },
      r2: {},
    });
    const index = scriptIndex({ script });
    expect(drawableKinds(index, 'r1', 'r2')).toEqual(['runs', 'off', 'shown']);
    expect(drawableKinds(index, 'r1', 'r1')).toEqual(['off']);
    expect(drawableKinds(index, 'r2', 'r1')).toEqual(['on', 'runs', 'off', 'shown', 'waits']);
    expect(drawableKinds(index, 'r1', 'r9')).toEqual([]);
  });

  it("takes out every line behind a link in one step, a wait from the waiting rule's conditions", () => {
    const script = scriptOf({
      r1: { active: true, actions: [on('r2'), { kind: 'winMatch', seat: 0 }, on('r2')] },
      r2: { conditions: [{ kind: 'always' }, { kind: 'ruleLastHeld', rule: 'r1' }] },
    });
    const index = scriptIndex({ script });
    const [switched, waited] = flowOf(script).links;
    if (switched === undefined || waited === undefined) throw new Error('the script links r1 and r2');
    expect(removableLink(switched) && removableLink(waited)).toBe(true);

    const unswitched = removeLink(script, index, { from: 'r1', to: 'r2', kind: 'on' });
    expect(unswitched.step.key).toBe('rules.steps.deleteLink');
    expect(unswitched.script.folders[0]?.rules[0]?.actions).toEqual([{ kind: 'winMatch', seat: 0 }]);
    const unwaited = removeLink(script, index, { from: 'r1', to: 'r2', kind: 'waits' });
    expect(unwaited.step.key).toBe('rules.steps.deleteLink');
    expect(unwaited.script.folders[0]?.rules[1]?.conditions).toEqual([{ kind: 'always' }]);
    // A link no line holds any more changes nothing.
    expect(removeLink(script, index, { from: 'r2', to: 'r1', kind: 'off' }).script).toBe(script);
  });

  it('takes a rule out of a line that draws among rules, and the line once it draws among no other', () => {
    const draws = (rules: readonly string[]) => ({ kind: 'switchOnRandomRules', rules, count: 1 });
    const script = scriptOf({ r1: { active: true, actions: [draws(['r2', 'r3'])] }, r2: {}, r3: {} });
    const index = scriptIndex({ script });
    const once = removeLink(script, index, { from: 'r1', to: 'r2', kind: 'on' }).script;
    expect(once.folders[0]?.rules[0]?.actions).toEqual([draws(['r3'])]);
    const twice = removeLink(once, scriptIndex({ script: once }), {
      from: 'r1',
      to: 'r3',
      kind: 'on',
    }).script;
    expect(twice.folders[0]?.rules[0]?.actions).toEqual([]);
  });

  it('keeps tributes and bundled links from being taken out at their arrows', () => {
    const script = scriptOf({ r1: { active: true, actions: [on('r2')] }, r2: { actions: [on('r1')] } });
    const { links } = flowOf(script);
    const forward = links.find((link) => link.from === 'r1');
    const back = links.find((link) => link.from === 'r2');
    if (forward === undefined || back === undefined) throw new Error('r1 and r2 switch each other on');
    expect(removableLink(forward)).toBe(true);
    // A back link is taken out where it draws as an arc; as a stub pair it has no arrow to pick.
    expect(removableLink(back)).toBe(true);
    expect(removableLink({ ...forward, kind: 'tribute' })).toBe(false);
    expect(removableLink({ ...forward, bundledAtTo: true })).toBe(false);
  });

  it('adds a rule after the one it follows, off at the start and switched on by it, in one step', () => {
    const script = scriptOf({ r1: { active: true }, r2: {} });
    const made = addFollowing(script, scriptIndex({ script }), 'r1');
    expect(made.rule).toBe('r3');
    expect(made.step.key).toBe('rules.steps.newRule');
    const rules = made.script.folders[0]?.rules ?? [];
    expect(rules.map((rule) => rule.id)).toEqual(['r1', 'r3', 'r2']);
    expect(rules[1]?.active).toBeUndefined();
    expect(rules[0]?.actions).toEqual([on('r3')]);
    expect(flowOf(made.script).cards.get('r3')).toMatchObject({ column: 1, entry: 'switched' });

    const full = scriptOf({ r1: { active: true }, [LAST_RULE]: {} });
    expect(addFollowing(full, scriptIndex({ script: full }), 'r1')).toMatchObject({
      script: full,
      rule: null,
      refused: 'noFreeId',
    });
  });

  it('neither links nor follows a divider between rules, which a line would turn into an ordinary rule', () => {
    const script = scriptOf({ r1: { active: true, actions: [on('r3')] }, r2: divider, r3: {} });
    const index = scriptIndex({ script });
    expect(drawableKinds(index, 'r1', 'r2')).toEqual([]);
    expect(drawableKinds(index, 'r2', 'r1')).toEqual([]);
    expect(retargetLink(script, index, { from: 'r1', to: 'r3', kind: 'on' }, 'r2').kind).toBe('refused');
    expect(() => addFollowing(script, index, 'r2')).toThrow();
  });

  it('reads a line that hides a rule as no link: a show link is drawn beside it and taken out or moved alone', () => {
    const hidden = scriptOf({ r1: { active: true, actions: [shows('r2', false)] }, r2: {} });
    expect(drawableKinds(scriptIndex({ script: hidden }), 'r1', 'r2')).toEqual([
      'on',
      'runs',
      'off',
      'shown',
      'waits',
    ]);

    const script = scriptOf({
      r1: { active: true, actions: [shows('r2', false), shows('r2', true)] },
      r2: {},
      r3: {},
    });
    const index = scriptIndex({ script });
    expect(drawableKinds(index, 'r1', 'r2')).toEqual(['on', 'runs', 'off', 'waits']);
    const shown = { from: 'r1', to: 'r2', kind: 'shown' } as const;
    expect(removeLink(script, index, shown).script.folders[0]?.rules[0]?.actions).toEqual([
      shows('r2', false),
    ]);
    const moved = retargetLink(script, index, shown, 'r3');
    if (moved.kind !== 'edit') throw new Error('r1 may show r3');
    expect(moved.edit.script.folders[0]?.rules[0]?.actions).toEqual([shows('r2', false), shows('r3', true)]);
  });

  it('draws a wait into a repeating rule before its pause, which stays last', () => {
    const script = scriptOf({
      r1: { active: true },
      r2: { repeat: true, conditions: [{ kind: 'always' }, pause] },
    });
    const drawn = drawLink(script, 'r2', 'r1', 'waits');
    expect(drawn.script.folders[0]?.rules[1]?.conditions).toEqual([
      { kind: 'always' },
      waitsFor('r1'),
      pause,
    ]);
    expect(drawn.pause).toBeNull();
  });

  it("takes a repeating rule's wait out as its form deletes the line: the pause alone paces it", () => {
    const script = scriptOf({
      r1: { active: true },
      r2: { repeat: true, conditions: [waitsFor('r1'), pause] },
    });
    const unwaited = removeLink(script, scriptIndex({ script }), { from: 'r1', to: 'r2', kind: 'waits' });
    expect(unwaited.script.folders[0]?.rules[1]?.conditions).toEqual([pause]);
    expect(unwaited.pause).toBeNull();
  });

  it('switches a rule on at the start only where a drop changes it', () => {
    const flow = flowOf(scriptOf({ r1: { active: true, actions: [on('r2')] }, r2: {} }));
    const started = flow.cards.get('r1');
    const switched = flow.cards.get('r2');
    if (started === undefined || switched === undefined) throw new Error('both rules have cards');
    expect(startDrop(started, true)).toBeNull();
    expect(startDrop(started, false)).toBe(false);
    expect(startDrop(switched, true)).toBe(true);
    expect(startDrop(switched, false)).toBeNull();
  });

  it('hooks a link onto another rule by renaming the rule its lines name, in place and in one step', () => {
    const script = scriptOf({
      r1: { active: true, actions: [on('r2'), { kind: 'winMatch', seat: 0 }] },
      r2: { conditions: [{ kind: 'always' }, { kind: 'ruleLastHeld', rule: 'r1' }] },
      r3: { actions: [on('r1')] },
    });
    const index = scriptIndex({ script });
    const switched = { from: 'r1', to: 'r2', kind: 'on' } as const;
    const moved = retargetLink(script, index, switched, 'r3');
    if (moved.kind !== 'edit') throw new Error('r1 may switch r3 on');
    expect(moved.edit.step.key).toBe('rules.steps.moveLink');
    expect(moved.edit.script.folders[0]?.rules[0]?.actions).toEqual([
      on('r3'),
      { kind: 'winMatch', seat: 0 },
    ]);
    expect(moved.link).toEqual({ from: 'r1', to: 'r3', kind: 'on' });

    // A wait's lines stand in the waiting rule and name the rule at the arrow's tail, which moves.
    const waited = { from: 'r1', to: 'r2', kind: 'waits' } as const;
    expect(namedEnd(waited)).toBe('from');
    const rewaited = retargetLink(script, index, waited, 'r3');
    if (rewaited.kind !== 'edit') throw new Error('r2 may wait for r3');
    expect(rewaited.edit.script.folders[0]?.rules[1]?.conditions).toEqual([
      { kind: 'always' },
      { kind: 'ruleLastHeld', rule: 'r3' },
    ]);
    expect(rewaited.link).toEqual({ from: 'r3', to: 'r2', kind: 'waits' });

    // On the rule it names already nothing happens; a link the holder has already, or may not draw, is refused.
    expect(retargetLink(script, index, switched, 'r2').kind).toBe('same');
    const twice = scriptOf({ r1: { active: true, actions: [on('r2'), on('r3')] }, r2: {}, r3: {} });
    expect(retargetLink(twice, scriptIndex({ script: twice }), switched, 'r3').kind).toBe('refused');
    expect(retargetLink(script, index, waited, 'r2').kind).toBe('refused');
    expect(retargetLink(script, index, { ...switched, kind: 'shown' }, 'r3').kind).toBe('refused');
  });

  it('hooks a switch onto its own holder as a mark on its card, but never a wait', () => {
    const script = scriptOf({
      r1: { active: true, actions: [on('r2')] },
      r2: { conditions: [waitsFor('r1')] },
    });
    const index = scriptIndex({ script });
    const moved = retargetLink(script, index, { from: 'r1', to: 'r2', kind: 'on' }, 'r1');
    if (moved.kind !== 'edit') throw new Error('r1 may switch itself on');
    expect(moved.link).toEqual({ from: 'r1', to: 'r1', kind: 'on' });
    const flow = flowOf(moved.edit.script);
    expect(flow.cards.get('r1')?.switchesItselfOn).toBe(true);
    expect(flow.links.map((link) => `${link.from}>${link.to} ${link.kind}`)).toEqual(['r1>r2 waits']);
    // r2 holds the wait for r1; a rule may not wait for itself.
    expect(retargetLink(script, index, { from: 'r1', to: 'r2', kind: 'waits' }, 'r2').kind).toBe('refused');
  });

  it('drops a card in its column just before the card below the line, within its folder only', () => {
    const script = ScriptSchema.parse({
      ...scriptOf({}),
      folders: [
        { id: 'f1', rules: ['r1', 'r2', 'r3', 'r4'].map(blankRule) },
        { id: 'f2', rules: [blankRule('r5')] },
      ],
    });
    const [first, second] = script.folders;
    if (first === undefined || second === undefined) throw new Error('two folders');
    // The column holds r1, r2, r4 and r5: r3 stands in another column.
    const column: readonly RuleId[] = ['r1', 'r2', 'r4', 'r5'];
    const order = (id: RuleId, line: number) => {
      const drop = orderDrop(first, id, column, line);
      return drop.kind === 'move'
        ? moveRule(script, id, drop.to).script.folders.flatMap((folder) =>
            folder.rules.map((rule) => rule.id),
          )
        : drop.kind;
    };
    expect(order('r2', 0)).toEqual(['r2', 'r1', 'r3', 'r4', 'r5']);
    // Below the folder's last card in the column the rule follows it, before the next folder's.
    expect(order('r2', 3)).toEqual(['r1', 'r3', 'r4', 'r2', 'r5']);
    // Just before the card below the line, past r3 of another column.
    expect(order('r1', 2)).toEqual(['r2', 'r3', 'r1', 'r4', 'r5']);
    expect(order('r2', 1)).toBe('none');
    expect(order('r2', 2)).toBe('none');
    // Between two cards of the other folder, or past the column's end there, the drop is refused.
    expect(orderDrop(first, 'r2', column, 4).kind).toBe('refused');
    expect(orderDrop(second, 'r5', column, 0).kind).toBe('refused');
    expect(orderDrop(second, 'r5', ['r5'], 0).kind).toBe('none');
  });
});
