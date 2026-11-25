import {
  GOAL_FIELDS,
  type LineField,
  RESULT_FIELDS,
  type TypedGoal,
  type TypedResult,
} from '@open-northland/data/map-format';
import {
  GOAL_ROWS,
  type GoalOp,
  type Neutral,
  RESULT_ROWS,
  type ResultOp,
  type RuleCategory,
  SEAT_TRIBE,
} from '../catalogue.js';

/** A catalogue row of any opcode, as far as its neutral values go. */
interface Neutrals {
  readonly category: RuleCategory;
  readonly optional?: Readonly<Record<string, Neutral>>;
}
const goalRows: Readonly<Record<GoalOp, Neutrals>> = GOAL_ROWS;
const resultRows: Readonly<Record<ResultOp, Neutrals>> = RESULT_ROWS;

/** A new line of `op`: required fields unfilled, optional ones at rest (a seat's tribe waits for the
 *  seat). */
function blankFields(op: string, fields: readonly LineField[], { optional }: Neutrals) {
  const values = fields.map(({ name }) => {
    const neutral = optional?.[name];
    return [name, neutral === undefined || neutral === SEAT_TRIBE ? null : neutral] as const;
  });
  return { op, ...Object.fromEntries(values) };
}

// Every field of the opcode is present, so the record is that opcode's line.
export const blankGoal = (op: GoalOp): TypedGoal =>
  blankFields(op, GOAL_FIELDS[op], goalRows[op]) as unknown as TypedGoal;
export const blankResult = (op: ResultOp): TypedResult =>
  blankFields(op, RESULT_FIELDS[op], resultRows[op]) as unknown as TypedResult;
