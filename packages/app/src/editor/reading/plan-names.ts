import {
  conditionNames,
  GAP,
  type PlanNames,
  planConditionSentence,
  type SentenceContext,
  sentenceText,
} from '@open-northland/editor/rules';
import {
  type AiCondition,
  type ComputerSeat,
  type ConditionRef,
  conditionRef,
  idNumber,
  type ScriptDocument,
} from '@open-northland/map-format';
import { messages } from '../../i18n/index.js';

/** How the sentences of `plan`, a computer seat's plan of `script`, name its conditions, the script's
 *  signals and the game's orders. */
export function planNames(
  script: Pick<ScriptDocument, 'signals'>,
  plan: ComputerSeat,
  context: Pick<SentenceContext, 'vocabulary'>,
): PlanNames {
  const { signals } = script;
  const hud = messages().hud;
  return {
    condition: conditionNames(plan, context),
    signal: (id) => {
      const signal = signals.find((each) => each.id === id);
      return signal === undefined ? undefined : { label: signal.label, number: idNumber(signal.id) };
    },
    orders: (orders) => hud[orders],
  };
}

/** What the condition `ref` names in `plan` tests, in the sentence the Players stage reads it with; one
 *  that joins or waits for other conditions reads what they test in place of their names. Undefined for
 *  a condition the plan lacks. */
export function conditionReading(
  script: Pick<ScriptDocument, 'signals'>,
  plan: ComputerSeat,
  ref: ConditionRef,
  context: SentenceContext,
): string | undefined {
  const names = planNames(script, plan, context);
  const held = new Map<ConditionRef, AiCondition>();
  for (const row of plan.conditions) {
    const at = conditionRef(row);
    if (!held.has(at)) held.set(at, row);
  }
  // A condition already being read names itself by number, which ends a loop of references.
  const reading = new Set<ConditionRef>();
  const joined: PlanNames = {
    ...names,
    condition(at) {
      const row = held.get(at);
      if (row === undefined || reading.has(at)) return names.condition(at);
      reading.add(at);
      const text = sentenceText(planConditionSentence(row, plan.seat, context, joined), GAP);
      reading.delete(at);
      return text;
    },
  };
  return held.has(ref) ? joined.condition(ref) : undefined;
}
