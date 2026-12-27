import type { ActionLine, ConditionLine } from '@open-northland/map-format';
import {
  type ActionKind,
  type ConditionKind,
  type Figure,
  GOAL_ROWS,
  type Neutral,
  RESULT_ROWS,
} from './catalogue.js';
import type { SentenceNames } from './sentences/values.js';

type TypedLine = ConditionLine | ActionLine;

/** A catalogue row as a line of any opcode reads it; a row is only ever read with a line of its own opcode. */
export interface RowView {
  readonly counted?: string;
  readonly optional?: Readonly<Record<string, Neutral>>;
  readonly readings?: {
    readonly names: readonly string[];
    pick(line: TypedLine, names: SentenceNames): string;
  };
  readonly figures?: Readonly<Record<string, (line: TypedLine) => Figure>>;
  readonly fromOne?: readonly string[];
  readonly computerSeat?: true;
}

export const goalRow = (kind: ConditionKind) => GOAL_ROWS[kind] as RowView;
export const resultRow = (kind: ActionKind) => RESULT_ROWS[kind] as RowView;
