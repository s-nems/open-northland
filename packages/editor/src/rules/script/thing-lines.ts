import type { Seat } from '@open-northland/data';
import {
  type ButtonId,
  type CounterRef,
  type QuestionId,
  type RuleId,
  type ScriptDocument,
  type SignalId,
  storedIn,
  type TributeId,
} from '@open-northland/map-format';
import type { ScriptIndex, Use } from './used-by.js';

/** A line of a rule that names a place, a group, a tribute, a signal, a counter, a button or a question,
 *  and whether the game leaves its rule out. */
export interface ThingLine {
  readonly rule: RuleId;
  readonly list: 'conditions' | 'actions';
  readonly index: number;
  readonly skipped: boolean;
}

export type LineUse = Extract<Use, { readonly where: 'line' }>;

/** A field of a computer seat's plan that names a thing: the seat, and where the field lies in its plan. */
export interface PlanUse {
  readonly seat: Seat;
  readonly path: readonly (string | number)[];
}

export function lineOf(use: LineUse): ThingLine {
  return { rule: use.rule, list: use.list, index: use.index, skipped: use.skipped };
}

/** The rules that name `id` in their lines or their goal text. */
export function namingRules(index: ScriptIndex, id: string): ReadonlySet<RuleId> {
  const rules = new Set<RuleId>();
  for (const use of index.usesOf(id)) if ('rule' in use) rules.add(use.rule);
  return rules;
}

/** How many rules name `id` in their lines or their goal text, each once. */
export const rulesNaming = (index: ScriptIndex, id: string): number => namingRules(index, id).size;

/** The seats whose computer plan names `id`, each once, in seat order. */
export function computerUsers(index: ScriptIndex, id: string): readonly Seat[] {
  return [...new Set(index.usesOf(id).flatMap((use) => (use.where === 'computer' ? [use.seat] : [])))];
}

/** The first field of each seat's plan that names `id`, in seat order. */
export function planUses(index: ScriptIndex, id: string): readonly PlanUse[] {
  const first = new Map<Seat, PlanUse>();
  for (const use of index.usesOf(id))
    if (use.where === 'computer' && !first.has(use.seat))
      first.set(use.seat, { seat: use.seat, path: use.path });
  return [...first.values()];
}

/** What a rule's line does with a tribute: opens it, asks a good of it, waits for it to be paid, or
 *  withdraws it. */
export type TributeRole = 'opens' | 'goods' | 'paid' | 'withdraws';
export const TRIBUTE_ROLES: readonly TributeRole[] = ['opens', 'goods', 'paid', 'withdraws'];
/** What a rule's line does with a signal: sends it to a seat's computer, or withdraws it. */
export type SignalRole = 'sends' | 'withdraws';
export const SIGNAL_ROLES: readonly SignalRole[] = ['sends', 'withdraws'];

const TRIBUTE_OPS: Readonly<Record<string, TributeRole>> = {
  openTribute: 'opens',
  addTributeGoods: 'goods',
  tributePaid: 'paid',
  withdrawTribute: 'withdraws',
};
const SEND_OP = 'setSignal';

/** Lists line `use` under `role` of `lines`. */
function listUnder<Role>(lines: Map<Role, ThingLine[]>, role: Role, use: LineUse): void {
  const line = lineOf(use);
  const listed = lines.get(role);
  if (listed === undefined) lines.set(role, [line]);
  else listed.push(line);
}

/** The lines that name tribute `id`, by what they do with it, in run order. */
export function tributeLines(
  index: ScriptIndex,
  id: TributeId,
): ReadonlyMap<TributeRole, readonly ThingLine[]> {
  const lines = new Map<TributeRole, ThingLine[]>();
  for (const use of index.usesOf(id)) {
    if (use.where !== 'line') continue;
    const role = TRIBUTE_OPS[use.kind];
    if (role === undefined) continue;
    listUnder(lines, role, use);
  }
  return lines;
}

/** What a rule's line does with a button: shows it to a seat, refuses or takes again that seat's press,
 *  hides it, or waits for a seat to press it. Locking shows nothing: a seat sees only what it is shown. */
export type ButtonRole = 'shows' | 'locks' | 'unlocks' | 'hides' | 'pressed';
export const BUTTON_ROLES: readonly ButtonRole[] = ['shows', 'locks', 'unlocks', 'hides', 'pressed'];

const BUTTON_OPS: Readonly<Record<string, ButtonRole>> = {
  showButton: 'shows',
  lockButton: 'locks',
  unlockButton: 'unlocks',
  hideButton: 'hides',
  buttonPressed: 'pressed',
};

/** The lines that name button `id`, by what they do with it, in run order. */
export function buttonLines(index: ScriptIndex, id: ButtonId): ReadonlyMap<ButtonRole, readonly ThingLine[]> {
  const lines = new Map<ButtonRole, ThingLine[]>();
  for (const use of index.usesOf(id)) {
    if (use.where !== 'line') continue;
    const role = BUTTON_OPS[use.kind];
    if (role !== undefined) listUnder(lines, role, use);
  }
  return lines;
}

/** What a rule's line does with a question: asks a seat it, takes it back from a seat unanswered, or
 *  waits for a seat's answer to it. */
export type QuestionRole = 'asks' | 'closes' | 'answered';
export const QUESTION_ROLES: readonly QuestionRole[] = ['asks', 'closes', 'answered'];

const QUESTION_OPS: Readonly<Record<string, QuestionRole>> = {
  askQuestion: 'asks',
  closeQuestion: 'closes',
  questionAnswered: 'answered',
};

/** The lines that name question `id`, by what they do with it, in run order. */
export function questionLines(
  index: ScriptIndex,
  id: QuestionId,
): ReadonlyMap<QuestionRole, readonly ThingLine[]> {
  const lines = new Map<QuestionRole, ThingLine[]>();
  for (const use of index.usesOf(id)) {
    if (use.where !== 'line') continue;
    const role = QUESTION_OPS[use.kind];
    if (role !== undefined) listUnder(lines, role, use);
  }
  return lines;
}

/** What a rule's line does with a counter: sets it, changes it by an amount, compares it, shows it, or
 *  reads a number of its own from it. */
export type CounterRole = 'sets' | 'changes' | 'compares' | 'shows' | 'reads';
export const COUNTER_ROLES: readonly CounterRole[] = ['sets', 'changes', 'compares', 'shows', 'reads'];
/** The field of a line about a counter that names it; any other field reads it as a number. */
const COUNTER_FIELD = 'counter';

const COUNTER_OPS: Readonly<Record<string, CounterRole>> = {
  setCounter: 'sets',
  addToCounter: 'changes',
  counterIs: 'compares',
  showInfoCounter: 'shows',
};

/** The lines that name counter `id`, by what they do with it, in run order; a goal text that prints
 *  it is no line and stands with the rule's other uses. */
export function counterLines(
  index: ScriptIndex,
  id: CounterRef,
): ReadonlyMap<CounterRole, readonly ThingLine[]> {
  const lines = new Map<CounterRole, ThingLine[]>();
  for (const use of index.usesOf(id)) {
    if (use.where !== 'line') continue;
    const role = use.field === COUNTER_FIELD ? COUNTER_OPS[use.kind] : 'reads';
    if (role !== undefined) listUnder(lines, role, use);
  }
  return lines;
}

/** A rule whose goal text names a thing, as a rule's `objectiveCounter` prints a counter, and whether
 *  the game leaves the rule out. */
export interface GoalUse {
  readonly rule: RuleId;
  readonly skipped: boolean;
}

/** The rules whose goal text names `id`, in run order. */
export function goalUses(index: ScriptIndex, id: string): readonly GoalUse[] {
  return index
    .usesOf(id)
    .flatMap((use) => (use.where === 'objective' ? [{ rule: use.rule, skipped: use.skipped }] : []));
}

/** The lines that send or withdraw signal `id`, and the seats the lines that send it name. */
export interface SignalLines {
  readonly lines: ReadonlyMap<SignalRole, readonly ThingLine[]>;
  readonly sentTo: ReadonlySet<Seat>;
}

export function signalLines(index: ScriptIndex, id: SignalId): SignalLines {
  const lines = new Map<SignalRole, ThingLine[]>();
  const sentTo = new Set<Seat>();
  for (const use of index.usesOf(id)) {
    if (use.where !== 'line' || use.kind !== SEND_OP) continue;
    const line = index.rule(use.rule)?.rule.actions[use.index];
    if (line === undefined) continue;
    // An unfilled field reads as sending, as the sentence reads it.
    const role: SignalRole = line.kind === SEND_OP && line.raised === false ? 'withdraws' : 'sends';
    listUnder(lines, role, use);
    const seat = storedIn(line, 'seat');
    if (role === 'sends' && typeof seat === 'number' && !use.skipped) sentTo.add(seat);
  }
  return { lines, sentTo };
}

/** A condition of a computer seat's plan that waits for a signal. */
export interface SignalWait {
  readonly seat: Seat;
  /** The condition's place in its plan's list. */
  readonly index: number;
  readonly label: string | undefined;
  /** The condition holds from the start. */
  readonly raisedAtStart: boolean;
}

/** The conditions of the computer seats that wait for signal `id`, in seat order. */
export function signalWaits(script: ScriptDocument, id: SignalId): readonly SignalWait[] {
  return script.computer.flatMap(({ seat, conditions }) =>
    conditions.flatMap((condition, index) =>
      condition.kind === 'signalRaised' && condition.signal === id
        ? [{ seat, index, label: condition.label, raisedAtStart: condition.raisedAtStart === true }]
        : [],
    ),
  );
}
