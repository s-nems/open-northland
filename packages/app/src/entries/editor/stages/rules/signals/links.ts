import {
  type ScriptDocument,
  type Seat,
  type SignalId,
  storedIn,
  type TributeId,
} from '@open-northland/data/map-format';
import type { ScriptIndex, SentenceNames } from '@open-northland/editor/rules';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, type PluralForms, pluralForm } from '../../../../../i18n/index.js';
import { type LineUse, lineOf, type ThingLine } from '../things/lines.js';

/** What a rule's line does with a tribute: opens it, asks a good of it, waits for it to be paid, or
 *  withdraws it. */
export type TributeRole = 'opens' | 'goods' | 'paid' | 'withdraws';
export const TRIBUTE_ROLES: readonly TributeRole[] = ['opens', 'goods', 'paid', 'withdraws'];
/** What a rule's line does with a signal: sends it to a seat's computer, or withdraws it. */
export type SignalRole = 'sends' | 'withdraws';
export const SIGNAL_ROLES: readonly SignalRole[] = ['sends', 'withdraws'];

const TRIBUTE_OPS: Readonly<Record<string, TributeRole>> = {
  CreateTribute: 'opens',
  AddTributeGoods: 'goods',
  PayTribute: 'paid',
  ClearTribute: 'withdraws',
};
const SEND_OP = 'SetExternalFlag';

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
    const role = TRIBUTE_OPS[use.op];
    if (role === undefined) continue;
    listUnder(lines, role, use);
  }
  return lines;
}

/** Goods a tribute's title names at most, an editor design value; „+2” counts the rest. */
const TITLE_GOODS = 3;

/**
 * What tribute `id` asks, as the title of a tribute without a name: „20 × Drewno, 5 × Złoto”, each
 * good once with the amount its first line asks, in run order; null while no line asks a good of it.
 */
export function tributeAsks(
  index: ScriptIndex,
  id: TributeId,
  names: SentenceNames,
  words: AskWords,
): string | null {
  const asked = new Map<string, number>();
  for (const line of tributeLines(index, id).get('goods') ?? []) {
    const action = index.rule(line.rule)?.rule.actions[line.index];
    if (action?.op !== 'AddTributeGoods' || action.good === null || action.amount === null) continue;
    if (asked.has(action.good)) continue;
    asked.set(action.good, action.amount);
  }
  if (asked.size === 0) return null;
  const goods = [...asked].map(([good, amount]) =>
    formatMessage(words.asks, { amount, good: names.content('good', good) }),
  );
  const title = goods.slice(0, TITLE_GOODS).join(words.list);
  const rest = goods.length - TITLE_GOODS;
  return rest > 0
    ? `${title} ${formatMessage(pluralForm(rest, words.more, bcp47Tag()), { count: rest })}`
    : title;
}

/** The words of a tribute's title: one good asked, the joiner of two and the count of the rest. */
export interface AskWords {
  readonly asks: string;
  readonly list: string;
  readonly more: PluralForms;
}

/** The words of a tribute's title in the editor's catalogue. */
export const askWords = (words: EditorMessages['rules']): AskWords => ({
  asks: words.signals.asks,
  list: words.vocabulary.values.list,
  more: words.signals.asksMore,
});

/** The lines that send or withdraw signal `id`, and the seats the lines that send it name. */
export interface SignalLines {
  readonly lines: ReadonlyMap<SignalRole, readonly ThingLine[]>;
  readonly sentTo: ReadonlySet<Seat>;
}

export function signalLines(index: ScriptIndex, id: SignalId): SignalLines {
  const lines = new Map<SignalRole, ThingLine[]>();
  const sentTo = new Set<Seat>();
  for (const use of index.usesOf(id)) {
    if (use.where !== 'line' || use.op !== SEND_OP) continue;
    const line = index.rule(use.rule)?.rule.actions[use.index];
    if (line === undefined || line.op === 'raw') continue;
    // An unfilled flag reads as sending, as the sentence reads it.
    const role: SignalRole = storedIn(line, 'flag') === false ? 'withdraws' : 'sends';
    listUnder(lines, role, use);
    const seat = storedIn(line, 'player');
    if (role === 'sends' && typeof seat === 'number' && !use.skipped) sentTo.add(seat);
  }
  return { lines, sentTo };
}

/** A condition of a computer seat's plan that waits for a signal: it listens at the signal's slot. */
export interface SignalWait {
  readonly seat: Seat;
  /** The condition's place in its plan's list. */
  readonly index: number;
  readonly label: string | undefined;
  /** The condition holds from the start. */
  readonly raised: boolean;
}

/** The conditions of the computer seats that wait for the signal at `slot`, in seat order. */
export function signalWaits(script: ScriptDocument, slot: number): readonly SignalWait[] {
  return script.computer.flatMap(({ seat, conditions }) =>
    conditions.flatMap((condition, index) =>
      condition.kind === 'onExternal' && condition.slot === slot
        ? [{ seat, index, label: condition.label, raised: condition.raised }]
        : [],
    ),
  );
}
