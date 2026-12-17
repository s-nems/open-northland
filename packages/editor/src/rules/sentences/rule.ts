import { type ConditionLine, holdsTime, type Rule } from '@open-northland/map-format';
import { dividerTitle } from '../script/divider.js';
import { EQUIPMENT_FIELD, isPeopleLine, NO_OWN_GROUPS } from '../script/people.js';
import { repeatTimes } from '../script/repeat.js';
import { type ActionRow, actionRows } from '../script/shortcuts.js';
import type { RuleSituation } from '../script/used-by.js';
import {
  goalSentence,
  negatedGoalSentence,
  resultSentence,
  shortcutSentence,
  type TimeReading,
} from './line.js';
import { compose, type Sentence, type SentencePart } from './sentence.js';
import { fill, parseTemplate, type Token } from './template.js';
import { duration, type SentenceContext, seatText } from './values.js';

/** Conditions read as one list that must all hold: `all`, or a single condition under `any` or `half`. */
function allMustHold(rule: Rule): boolean {
  return rule.require === 'all' || (rule.conditions.length === 1 && rule.require !== 'none');
}

/**
 * The role of each `timePassed` condition, by index: the pause and the interval of a repeating rule
 * ({@link repeatTimes}) hold only where every condition must hold; a rule on at start that nothing
 * switches on again counts its time from the start.
 */
export function timeReadings(rule: Rule, situation: RuleSituation): readonly (TimeReading | undefined)[] {
  const { pause, interval } = repeatTimes(rule);
  const fromStart = rule.repeat !== true && rule.active && !situation.switchedOnAgain;
  const plain = allMustHold(rule);
  return rule.conditions.map((line, index) => {
    if (line.kind !== 'timePassed' || line.not === true) return undefined;
    if (index === pause) return plain ? 'pause' : undefined;
    if (index === interval) return plain ? 'every' : undefined;
    return fromStart ? 'afterStart' : undefined;
  });
}

interface Listed {
  readonly line: ConditionLine;
  readonly index: number;
  readonly reading: TimeReading | undefined;
}

function joined(parts: readonly Sentence[], joiner: string): Sentence {
  return parts.flatMap((part, at) => (at === 0 ? part : [{ kind: 'text', text: joiner } as const, ...part]));
}

function conditionParts(listed: readonly Listed[], joiner: string, context: SentenceContext): Sentence {
  return joined(
    listed.map(({ line, index, reading }) => [
      { kind: 'line', list: 'conditions', index, parts: goalSentence(line, context, reading) },
    ]),
    joiner,
  );
}

/** The seconds slot of a lifted `timePassed`, kept as that condition's line. */
function timePart({ line, index }: Listed, context: SentenceContext): Sentence {
  const seconds = line.kind === 'timePassed' ? line.seconds : null;
  const text = seconds === null ? null : duration(seconds, context);
  return [{ kind: 'line', list: 'conditions', index, parts: [{ kind: 'slot', field: 'seconds', text }] }];
}

/**
 * The whole rule as one sentence: the lead its conditions and state call for, the actions joined in
 * their order, then how often it fires. A rule for each seat names its seats first.
 */
export function ruleSentence(rule: Rule, situation: RuleSituation, context: SentenceContext): Sentence {
  const sentence = onceSentence(rule, situation, context);
  if (rule.seats === undefined) return sentence;
  const { rule: templates, values } = context.vocabulary;
  const seats = rule.seats.map((seat) => seatText(seat, context)).join(values.list);
  return [{ kind: 'text', text: `${fill(templates.forSeats, { seats })} ` }, ...sentence];
}

/** A rule as the sentence of one run of it. */
function onceSentence(rule: Rule, situation: RuleSituation, context: SentenceContext): Sentence {
  const { vocabulary } = context;
  const templates = vocabulary.rule;
  if (rule.actions.length === 0) {
    const text = dividerTitle(rule, situation) === undefined ? templates.empty : templates.divider;
    return [{ kind: 'text', text }];
  }
  const ending = endingOf(rule, context);
  const actions = joined(
    actionRows(rule.actions, situation.ownGroups ?? NO_OWN_GROUPS).map((row) => [
      {
        kind: 'line',
        list: 'actions',
        index: row.index,
        parts: actionRowSentence(rule.actions, row, context),
      },
    ]),
    vocabulary.joiners.next,
  );
  const holds = rule.conditions.some((line) => line.kind === 'always');
  const fails = rule.conditions.some((line) => line.kind === 'never');
  // `any` of no conditions, `none` beside one that always holds, or every condition beside one that
  // never holds, can never be met.
  if (
    (rule.require === 'any' && rule.conditions.length === 0) ||
    (rule.require === 'none' && holds) ||
    (allMustHold(rule) && fails)
  ) {
    // A rule that never fires has no ending to tell.
    return compose(templates.never, { actions });
  }
  if (rule.require === 'any' && holds)
    return compose(openingWithout(rule, situation, context), { actions, ending });
  const readings = timeReadings(rule, situation);
  if (rule.require === 'none') return noneSentence(rule, readings, { actions, ending }, situation, context);
  const plain = allMustHold(rule);
  // A condition that always holds changes nothing when every condition must hold.
  let listed: readonly Listed[] = rule.conditions
    .map((line, index) => ({ line, index, reading: readings[index] }))
    .filter(({ line }) => !(plain && line.kind === 'always'));
  // Only a list that must hold whole can open on its time.
  let lead = plain
    ? listed.find(({ reading }) => reading === 'every' || reading === 'afterStart')
    : undefined;
  let pause = listed.find(({ reading }) => reading === 'pause');
  listed = listed.filter((item) => item !== lead && item !== pause);
  if (pause !== undefined && listed.length === 0) {
    // Nothing but the pause is left to wait for, so the pause is the interval.
    lead = { ...pause, reading: 'every' };
    pause = undefined;
  }
  if (lead !== undefined) {
    const time = timePart(lead, context);
    const every = lead.reading === 'every';
    if (listed.length === 0)
      return compose(every ? templates.every : templates.afterTime, { time, actions, ending });
    const conditions = conditionParts(listed, vocabulary.joiners.and, context);
    return compose(every ? templates.everyWhen : templates.afterTimeWhen, {
      time,
      conditions,
      actions,
      ending,
    });
  }
  if (listed.length === 0) return compose(openingWithout(rule, situation, context), { actions, ending });
  const { joiners } = vocabulary;
  const require = plain ? 'all' : rule.require;
  const joiner = require === 'all' ? joiners.and : require === 'any' ? joiners.or : joiners.list;
  let conditions = conditionParts(listed, joiner, context);
  if (pause !== undefined)
    conditions = compose(templates.pause, { conditions, time: timePart(pause, context) });
  return compose(templates[require], { conditions, actions, ending });
}

/**
 * A rule that fires while none of its conditions holds, where a condition that never holds counts for
 * nothing. One condition reads as failing in words of its own, or behind words that deny it; several
 * are listed under the words that none of them holds.
 */
function noneSentence(
  rule: Rule,
  readings: readonly (TimeReading | undefined)[],
  parts: { readonly actions: Sentence; readonly ending: Sentence },
  situation: RuleSituation,
  context: SentenceContext,
): Sentence {
  const templates = context.vocabulary.rule;
  const listed = rule.conditions
    .map((line, index) => ({ line, index, reading: readings[index] }))
    .filter(({ line }) => line.kind !== 'never');
  const [only] = listed;
  if (only === undefined) return compose(openingWithout(rule, situation, context), parts);
  if (listed.length > 1) {
    const conditions = conditionParts(listed, context.vocabulary.joiners.list, context);
    return compose(templates.none, { conditions, ...parts });
  }
  const negated = negatedGoalSentence(only.line, context, only.reading);
  if (negated === null)
    return compose(templates.notSo, { conditions: conditionParts([only], '', context), ...parts });
  const conditions: Sentence = [{ kind: 'line', list: 'conditions', index: only.index, parts: negated }];
  return compose(templates.all, { conditions, ...parts });
}

/**
 * An action row as one action: its line, or the shortcut its two lines make, or a line that gives
 * people followed by its equipment part, which shows while the row has equipment. Where the shortcut
 * shows as a switch beside the row (`switchShown`), the row reads as its first line, so its words do
 * not repeat the switch's.
 */
export function actionRowSentence(
  actions: Rule['actions'],
  { index, count, shortcut }: ActionRow,
  context: SentenceContext,
  switchShown = false,
): Sentence {
  const line = actions[index];
  if (line === undefined) throw new RangeError(`rules: no action ${index}`);
  if (isPeopleLine(line)) {
    const goods = actions.slice(index + 1, index + count).flatMap((each) => {
      const good = each.kind === 'equipPeople' ? each.good : null;
      return good === null ? [] : [good];
    });
    return [...resultSentence(line, context), ...equipmentPart(goods, context)];
  }
  return count === 1 || shortcut === null || switchShown
    ? resultSentence(line, context)
    : shortcutSentence(shortcut, line, context);
}

/** The goods `goods` hand out as a sentence names them, in order, a good given more than once once
 *  with its count: „kolczuga, 2 × miód pitny”. */
function equipmentText(goods: readonly string[], context: SentenceContext): string {
  const counts = new Map<string, number>();
  for (const good of goods) counts.set(good, (counts.get(good) ?? 0) + 1);
  const { vocabulary, names } = context;
  return [...counts]
    .map(([good, amount]) => {
      const name = names.content('good', good);
      return amount === 1 ? name : fill(vocabulary.equipment.counted, { amount, good: name });
    })
    .join(vocabulary.values.list);
}

/** The equipment part after a line that gives people, shown while `goods` holds any. */
function equipmentPart(goods: readonly string[], context: SentenceContext): Sentence {
  const text = goods.length === 0 ? null : equipmentText(goods, context);
  const partOf = (token: Token): SentencePart => {
    switch (token.kind) {
      case 'text':
        return { kind: 'text', text: token.text };
      case 'slot':
        return { kind: 'slot', field: EQUIPMENT_FIELD, text };
      case 'optional':
        return {
          kind: 'optional',
          field: EQUIPMENT_FIELD,
          shown: text !== null,
          parts: token.tokens.map(partOf),
        };
    }
  };
  return parseTemplate(context.vocabulary.equipment.part).map(partOf);
}

/** Whether a rule nothing holds back fires at the start of the game rather than as soon as something
 *  switches it on. A repeating one fires at every check, not only at the start. */
export function firesAtStart(rule: Rule, situation: RuleSituation): boolean {
  return rule.active === true && !situation.switchedOnAgain && rule.repeat !== true;
}

/** The opening of a rule nothing holds back. */
function openingWithout(rule: Rule, situation: RuleSituation, context: SentenceContext): string {
  const { atStart, onSwitch } = context.vocabulary.rule;
  return firesAtStart(rule, situation) ? atStart : onSwitch;
}

/** Whether `rule` repeats with no time to pace it, so it fires at every check while its conditions
 *  hold: a time paces the repeats only where every condition must hold. */
export function repeatsUnpaced(rule: Rule): boolean {
  return rule.repeat === true && !(allMustHold(rule) && holdsTime(rule.conditions));
}

/** Once, or repeating. */
function endingOf(rule: Rule, context: SentenceContext): Sentence {
  const { endings } = context.vocabulary;
  if (rule.repeat !== true) return [{ kind: 'text', text: endings.once }];
  if (!repeatsUnpaced(rule)) return [{ kind: 'text', text: endings.repeat }];
  const time = duration(context.checkSeconds, context);
  return [{ kind: 'text', text: fill(endings.repeatUnpaced, { time }) }];
}
