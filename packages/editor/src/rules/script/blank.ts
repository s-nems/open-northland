import {
  type ActionLine,
  type ConditionLine,
  GOAL_FIELDS,
  LINE_CHOICES,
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

/** What a field the sentence reads in its words starts at: a flag on, a closed choice its first value.
 *  The sentence shows no gap for one, so the author could not see it unfilled. Undefined for any other. */
function startInWords({ value }: LineField): unknown {
  if (value === 'flag') return true;
  return (LINE_CHOICES as Readonly<Partial<Record<string, readonly string[]>>>)[value]?.[0];
}

/** A new line of `kind`: required fields unfilled but those its row or the sentence's words start,
 *  optional ones at rest (a seat's tribe waits for the seat), and a field the line may leave out left
 *  out, a defaulted one reading as its default. */
function blankFields(kind: string, fields: readonly LineField[], { optional, starts }: Neutrals) {
  const stored = fields.filter((field) => field.optional !== true && !('default' in field));
  const values = stored.map((field) => {
    const { name } = field;
    const start = optional?.[name] ?? starts?.[name] ?? startInWords(field);
    return [name, start === undefined || start === SEAT_TRIBE ? null : start] as const;
  });
  return { kind: kind, ...Object.fromEntries(values) };
}

// Every field the opcode always stores is present, so the record is that opcode's line.
export const blankGoal = (kind: ConditionKind): ConditionLine =>
  blankFields(kind, GOAL_FIELDS[kind], goalRows[kind]) as unknown as ConditionLine;
export const blankResult = (kind: ActionKind): ActionLine =>
  blankFields(kind, RESULT_FIELDS[kind], resultRows[kind]) as unknown as ActionLine;
