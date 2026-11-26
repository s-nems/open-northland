import {
  type ScriptDocument,
  type Seat,
  type SignalId,
  storedIn,
  type TributeId,
} from '@open-northland/data/map-format';
import type { ScriptIndex } from '@open-northland/editor/rules';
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
  readonly label: string | undefined;
  /** The condition holds from the start. */
  readonly raised: boolean;
}

/** The conditions of the computer seats that wait for the signal at `slot`, in seat order. */
export function signalWaits(script: ScriptDocument, slot: number): readonly SignalWait[] {
  return script.computer.flatMap(({ seat, conditions }) =>
    conditions.flatMap((condition) =>
      condition.kind === 'onExternal' && condition.slot === slot
        ? [{ seat, label: condition.label, raised: condition.raised }]
        : [],
    ),
  );
}
