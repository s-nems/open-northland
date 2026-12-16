import {
  conditionNames,
  GAP,
  type PlanNames,
  planConditionSentence,
  planTaskDeed,
  planTaskSentence,
  type SentenceContext,
  sentenceText,
} from '@open-northland/editor/rules';
import { messages } from '@open-northland/i18n';
import {
  type AiCondition,
  type ComputerSeat,
  type ConditionRef,
  conditionRef,
  idNumber,
  type ScriptDocument,
} from '@open-northland/map-format';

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

/** What leads a named line of a plan before its sentence, as the Players stage reads it. */
const NAME_LEAD = ': ';

/** How a task reads on a plan card: `line` what it does, led by its name, without when it runs, which
 *  its heading says; `sentence` the whole of it as the Players stage reads it. */
export interface TaskReading {
  readonly line: string;
  readonly sentence: string;
}

/** The lines of one computer seat's plan as a plan card reads them, in the sentences of the Players
 *  stage. */
export interface PlanReader {
  /** What condition `ref` tests; one that joins or waits for other conditions reads what they test in
   *  place of their names. Undefined for a condition the plan lacks. */
  condition(ref: ConditionRef): string | undefined;
  /** Task `at`; undefined for one the plan lacks. */
  task(at: number): TaskReading | undefined;
}

/** The reader of `plan`, a computer seat's plan of `script`, its names made once for every line. */
export function planReader(
  script: Pick<ScriptDocument, 'signals'>,
  plan: ComputerSeat,
  context: SentenceContext,
): PlanReader {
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
  return {
    condition: (ref) => (held.has(ref) ? joined.condition(ref) : undefined),
    task(at) {
      const task = plan.tasks[at];
      if (task === undefined) return undefined;
      const lead = task.label === undefined ? '' : `${task.label}${NAME_LEAD}`;
      return {
        line: lead + sentenceText(planTaskDeed(task, plan.seat, context, names), GAP),
        sentence: lead + sentenceText(planTaskSentence(task, plan.seat, context, names), GAP),
      };
    },
  };
}

/** `planReader` of each plan kept while the plan and its script's signals stay the same, so a card's
 *  lines read one plan's names once. */
export function keptPlanReaders(
  context: SentenceContext,
): (script: Pick<ScriptDocument, 'signals'>, plan: ComputerSeat) => PlanReader {
  const kept = new WeakMap<
    ComputerSeat,
    { readonly signals: ScriptDocument['signals']; readonly reader: PlanReader }
  >();
  return (script, plan) => {
    const known = kept.get(plan);
    if (known?.signals === script.signals) return known.reader;
    const reader = planReader(script, plan, context);
    kept.set(plan, { signals: script.signals, reader });
    return reader;
  };
}
