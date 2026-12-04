import {
  type ActionLine,
  type ConditionLine,
  GOAL_FIELDS,
  type LineField,
  RESULT_FIELDS,
} from '@open-northland/map-format';
import {
  type ActionKind,
  type ConditionKind,
  GOAL_ROWS,
  type Neutral,
  RESULT_ROWS,
  type RuleCategory,
  SEAT_TRIBE,
} from '../catalogue.js';

/** A catalogue row of any opcode, as far as its neutral and starting values go. */
interface Neutrals {
  readonly category: RuleCategory;
  readonly optional?: Readonly<Record<string, Neutral>>;
  readonly starts?: Readonly<Record<string, unknown>>;
}
const goalRows: Readonly<Record<ConditionKind, Neutrals>> = GOAL_ROWS;
const resultRows: Readonly<Record<ActionKind, Neutrals>> = RESULT_ROWS;

/** A new line of `kind`: required fields unfilled but those its row starts, optional ones at rest (a
 *  seat's tribe waits for the seat), a field the format gives a default left out, reading as it. */
function blankFields(kind: string, fields: readonly LineField[], { optional, starts }: Neutrals) {
  const values = fields
    .filter((field) => !('default' in field))
    .map(({ name }) => {
      const neutral = optional?.[name];
      const start = neutral === undefined ? starts?.[name] : neutral;
      return [name, start === undefined || start === SEAT_TRIBE ? null : start] as const;
    });
  return { kind: kind, ...Object.fromEntries(values) };
}

// Every field of the opcode is present, so the record is that opcode's line.
export const blankGoal = (kind: ConditionKind): ConditionLine =>
  blankFields(kind, GOAL_FIELDS[kind], goalRows[kind]) as unknown as ConditionLine;
export const blankResult = (kind: ActionKind): ActionLine =>
  blankFields(kind, RESULT_FIELDS[kind], resultRows[kind]) as unknown as ActionLine;
