import type { GoalLine, Rule } from '@open-northland/data/map-format';
import { goalSentence, resultSentence, type TimeReading } from './line.js';
import type { Sentence, SentencePart } from './sentence.js';
import { fill, parseTemplate } from './template.js';
import { duration, type SentenceContext } from './values.js';

/** What the sentence of a rule needs to know about the rest of the script. */
export interface RuleSituation {
  /** An action of another rule switches this one on. */
  readonly switchedOnByOthers: boolean;
}

/** Conditions read as one list that must all hold: `all`, or a single condition under `any` or `half`. */
function allMustHold(rule: Rule): boolean {
  return rule.require === 'all' || (rule.conditions.length === 1 && rule.require !== 'none');
}

/**
 * The role of each `TimeGone` condition, by index (FORMAT.md "Interval and pause"). In a repeating
 * rule a last `TimeGone` that is not its only condition is the pause, else its first `TimeGone` is the
 * interval; a rule on at start that nothing switches on again counts its time from the start. Pause
 * and interval hold only where every condition must hold.
 */
export function timeReadings(rule: Rule, situation: RuleSituation): readonly (TimeReading | undefined)[] {
  const { conditions } = rule;
  const repeats = rule.repeat === true;
  const last = conditions.length - 1;
  const pauseAt = repeats && last > 0 && conditions[last]?.op === 'TimeGone' ? last : undefined;
  const intervalAt = repeats && pauseAt === undefined ? conditions.findIndex(isTime) : undefined;
  const fromStart = !repeats && rule.active && !situation.switchedOnByOthers;
  const plain = allMustHold(rule);
  return conditions.map((line, index) => {
    if (line.op !== 'TimeGone') return undefined;
    if (index === pauseAt) return plain ? 'pause' : undefined;
    if (index === intervalAt) return plain ? 'every' : undefined;
    return fromStart ? 'afterStart' : undefined;
  });
}

const isTime = (line: GoalLine) => line.op === 'TimeGone';
const hasTime = (rule: Rule) =>
  rule.conditions.some((line) => line.op === 'TimeGone' || line.op === 'RandomTimeGone');

interface Listed {
  readonly line: GoalLine;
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

/** The seconds slot of a lifted `TimeGone`, kept as that condition's line. */
function timePart({ line, index }: Listed, context: SentenceContext): Sentence {
  const seconds = line.op === 'TimeGone' ? line.seconds : null;
  const text = seconds === null ? null : duration(seconds, context);
  return [{ kind: 'line', list: 'conditions', index, parts: [{ kind: 'slot', field: 'seconds', text }] }];
}

/** `template` with its `{name}` placeholders replaced by sentences. */
function compose(template: string, parts: Readonly<Record<string, Sentence>>): Sentence {
  return parseTemplate(template).flatMap((token): readonly SentencePart[] => {
    if (token.kind === 'text') return [{ kind: 'text', text: token.text }];
    const part = parts[token.name];
    if (part === undefined || token.kind === 'optional') throw new Error(`"${template}" names ${token.name}`);
    return part;
  });
}

/**
 * The whole rule as one sentence (RULES.md "Sentence grammar"): the lead its conditions and state
 * call for, the actions joined in their order, then how often it fires.
 */
export function ruleSentence(rule: Rule, situation: RuleSituation, context: SentenceContext): Sentence {
  const { vocabulary } = context;
  const templates = vocabulary.rule;
  if (rule.actions.length === 0) return [{ kind: 'text', text: templates.empty }];
  const ending = endingOf(rule, context);
  const actions = joined(
    rule.actions.map((line, index) => [
      { kind: 'line', list: 'actions', index, parts: resultSentence(line, context) },
    ]),
    vocabulary.joiners.next,
  );
  const holds = rule.conditions.some((line) => line.op === 'True');
  // `any` of no conditions, or `none` beside one that always holds, can never be met.
  if ((rule.require === 'any' && rule.conditions.length === 0) || (rule.require === 'none' && holds)) {
    // A rule that never fires has no ending to tell.
    return compose(templates.never, { actions });
  }
  if (rule.require === 'any' && holds)
    return compose(openingWithout(rule, situation, context), { actions, ending });
  const readings = timeReadings(rule, situation);
  const plain = allMustHold(rule);
  // A condition that always holds changes nothing when every condition must hold.
  let listed: readonly Listed[] = rule.conditions
    .map((line, index) => ({ line, index, reading: readings[index] }))
    .filter(({ line }) => !(plain && line.op === 'True'));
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

/** The opening of a rule nothing holds back: at the start, or as soon as something switches it on. A
 *  repeating one fires at every check, not only at the start. */
function openingWithout(rule: Rule, situation: RuleSituation, context: SentenceContext): string {
  const { atStart, onSwitch } = context.vocabulary.rule;
  return rule.active && !situation.switchedOnByOthers && rule.repeat !== true ? atStart : onSwitch;
}

/** Once, or repeating; a time paces the repeats only where every condition must hold. */
function endingOf(rule: Rule, context: SentenceContext): Sentence {
  const { endings } = context.vocabulary;
  if (rule.repeat !== true) return [{ kind: 'text', text: endings.once }];
  if (allMustHold(rule) && hasTime(rule)) return [{ kind: 'text', text: endings.repeat }];
  const time = duration(context.checkSeconds, context);
  return [{ kind: 'text', text: fill(endings.repeatUnpaced, { time }) }];
}
