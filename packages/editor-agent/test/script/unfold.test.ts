import { NO_OWN_GROUPS } from '@open-northland/editor/rules';
import {
  type ActionLine,
  type ConditionLine,
  MAX_LIST_ENTRIES,
  type Rule,
  type ScriptDocument,
} from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { largeScript, rulesScript, thingsScript } from '../../../editor/test/fixtures/rules.js';
import { type AgentRepeat, foldRule } from '../../src/script/agent-rule.js';
import { type Unfolded, unfoldRule, type WrittenRule } from '../../src/script/unfold.js';

const time = (seconds: number | null): ConditionLine => ({ kind: 'timePassed', seconds });
const defeated: ConditionLine = { kind: 'seatDefeated', seat: 2 };
const held: ConditionLine = { kind: 'ruleLastHeld', rule: 'r1' };
const always: ConditionLine = { kind: 'always' };
const won: ActionLine = { kind: 'winMatch', seat: 0 };

const ruleWith = (conditions: ConditionLine[], extra: Partial<Rule> = {}): Rule => ({
  id: 'r7',
  require: 'all',
  conditions,
  actions: [won],
  ...extra,
});

const agentOf = (rule: Rule): WrittenRule => foldRule(rule, 'f1', NO_OWN_GROUPS).rule;
const rulesOf = (script: ScriptDocument): readonly Rule[] => script.folders.flatMap((folder) => folder.rules);

/** `rule` read by the agent and written back with `repeat` and `conditions`. */
const written = (rule: Rule, repeat: AgentRepeat, conditions: readonly ConditionLine[]): Unfolded =>
  unfoldRule({ ...agentOf(rule), repeat, conditions }, rule);

const stored = (answer: Unfolded): Rule => {
  if (!answer.ok) throw new Error(`refused: ${answer.refusal.message}`);
  return answer.rule;
};

/** Rules whose pace every reading of the agent's fold meets. */
const SHAPES: readonly Rule[] = [
  ruleWith([time(300), defeated], { repeat: true }),
  ruleWith([defeated, time(60)], { repeat: true }),
  ruleWith([time(30), defeated, time(60)], { repeat: true }),
  ruleWith([defeated, time(300), held], { repeat: true }),
  ruleWith([time(300), defeated, time(30), held], { repeat: true }),
  ruleWith([always, time(60)], { repeat: true }),
  ruleWith([time(60), defeated], { repeat: true, require: 'any' }),
  ruleWith([time(null), defeated], { repeat: true }),
  ruleWith([defeated], { repeat: true }),
  ruleWith([time(60)], { repeat: true, require: 'none' }),
  ruleWith([], { repeat: true, require: 'any' }),
];

describe('unfolding the agent rule', () => {
  it('stores every rule of the large script, every one repeating, and the shapes the fold meets as they were', () => {
    const repeated = rulesOf(largeScript()).map((rule): Rule => ({ ...rule, repeat: true }));
    const rules = [
      ...rulesOf(largeScript()),
      ...repeated,
      ...rulesOf(rulesScript()),
      ...rulesOf(thingsScript()),
      ...SHAPES,
    ];
    for (const rule of rules)
      expect(unfoldRule(agentOf(rule), rule)).toEqual({ ok: true, rule, readBack: null });
  });

  it('keeps the order of the conditions while the repeat stays', () => {
    const middle = ruleWith([defeated, time(300), held], { repeat: true });
    expect(stored(written(middle, true, [held, time(300), defeated])).conditions).toEqual([
      held,
      time(300),
      defeated,
    ]);
    const paused = ruleWith([time(30), defeated, time(60)], { repeat: true });
    expect(stored(written(paused, { pause: 90 }, [defeated, time(30)])).conditions).toEqual([
      defeated,
      time(30),
      time(90),
    ]);
  });

  it('places the interval first and the pause last', () => {
    const once = ruleWith([defeated, held]);
    expect(stored(written(once, { every: 120 }, [defeated, held]))).toEqual({
      ...once,
      conditions: [time(120), defeated, held],
      repeat: true,
    });
    expect(stored(written(once, { pause: 120 }, [defeated, held])).conditions).toEqual([
      defeated,
      held,
      time(120),
    ]);
    const paced = ruleWith([time(300), defeated], { repeat: true });
    expect(stored(written(paced, false, [defeated]))).toEqual({ ...ruleWith([defeated]) });
  });

  it('reads a pause with no other condition back as the interval', () => {
    const answer = written(ruleWith([defeated]), { pause: 45 }, []);
    expect(stored(answer).conditions).toEqual([time(45)]);
    expect(answer.ok && answer.readBack).toMatchObject({ code: 'pauseAlone', repeat: { every: 45 } });
  });

  it('gives a rule that comes to repeat without a time the default pause', () => {
    const once = ruleWith([defeated]);
    for (const previous of [once, null, ruleWith([time(300), defeated], { repeat: true })]) {
      const answer = unfoldRule({ ...agentOf(once), repeat: true }, previous);
      expect(stored(answer).conditions).toEqual([defeated, time(60)]);
      expect(answer.ok && answer.readBack).toMatchObject({ code: 'defaultPause', repeat: { pause: 60 } });
    }
    // Not where it repeated so already, nor where not every condition must hold.
    expect(written(ruleWith([defeated], { repeat: true }), true, [defeated, held])).toMatchObject({
      readBack: null,
      rule: { conditions: [defeated, held] },
    });
    expect(written(ruleWith([defeated, held], { require: 'any' }), true, [defeated, held])).toMatchObject({
      readBack: null,
      rule: { conditions: [defeated, held], repeat: true },
    });
  });

  it("says when repeat true reads the agent's own time as the interval or the pause", () => {
    const once = ruleWith([defeated]);
    const first = written(once, true, [time(30), defeated]);
    expect(stored(first).conditions).toEqual([time(30), defeated]);
    expect(first.ok && first.readBack).toMatchObject({ code: 'timeReadAsPacing', repeat: { every: 30 } });
    const last = written(once, true, [defeated, time(30)]);
    expect(last.ok && last.readBack).toMatchObject({ code: 'timeReadAsPacing', repeat: { pause: 30 } });
  });

  it('refuses a pace that would not read as written', () => {
    const either = ruleWith([defeated, held], { require: 'any' });
    expect(written(either, { every: 60 }, [defeated, held])).toMatchObject({
      ok: false,
      refusal: { code: 'pacingNeedsAll' },
    });
    expect(written(either, { pause: 60 }, [defeated, held])).toMatchObject({
      refusal: { code: 'pacingNeedsAll' },
    });
    expect(written(ruleWith([defeated]), { every: 300 }, [defeated, time(30)])).toMatchObject({
      refusal: { code: 'everyEndsOnTime' },
    });
    expect(written(ruleWith([defeated]), { every: 1.5 }, [defeated])).toMatchObject({
      refusal: { code: 'invalidSeconds' },
    });
    const full = Array.from({ length: MAX_LIST_ENTRIES }, () => defeated);
    expect(written(ruleWith([defeated]), { pause: 60 }, full)).toMatchObject({
      refusal: { code: 'conditionsFull' },
    });
    expect(written(ruleWith([defeated]), true, full)).toMatchObject({ refusal: { code: 'conditionsFull' } });
  });
});
