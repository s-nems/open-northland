import {
  GOAL_FIELDS,
  type GoalLine,
  LINE_TARGETS,
  type LineField,
  NAMED_FORMS,
  RESULT_FIELDS,
  type ResultLine,
  type Rule,
  SEAT_VALUES,
  storedIn,
  type TypedGoal,
  type TypedResult,
} from '@open-northland/data/map-format';

/** What a script names: a rule, place, group, tribute, signal, text, page or sub-map by its id, or a
 *  seat by its number. */
export type Referent = string | number;

type TypedLine = TypedGoal | TypedResult;

/** A typed line of a rule, where it stands and its stored fields. */
export interface RuleLine {
  readonly list: 'conditions' | 'actions';
  readonly index: number;
  readonly line: TypedLine;
  readonly fields: readonly LineField[];
}

/** Calls `visit` with each typed line of `rule`, its conditions first; a raw line names nothing. */
export function forEachTypedLine(rule: Rule, visit: (line: RuleLine) => void): void {
  for (const [index, line] of rule.conditions.entries()) {
    if (line.op !== 'raw') visit({ list: 'conditions', index, line, fields: GOAL_FIELDS[line.op] });
  }
  for (const [index, line] of rule.actions.entries()) {
    if (line.op !== 'raw') visit({ list: 'actions', index, line, fields: RESULT_FIELDS[line.op] });
  }
}

/** Whether a typed line of `rule` holds a field the author has not filled, which the game refuses until
 *  it is (the format's empty field): what an opened rule's „Uzupełnij” names and „Do uzupełnienia”
 *  lists. */
export function hasEmptyField(rule: Rule): boolean {
  let empty = false;
  forEachTypedLine(rule, ({ line, fields }) => {
    empty ||= fields.some((field) => storedIn(line, field.name) === null);
  });
  return empty;
}

/** What `value` names in `field`; undefined for a field that names nothing, a named form such as
 *  `'untagged'`, a separate map's numbers or an unfilled field. */
export function referentIn(field: LineField, value: unknown): Referent | undefined {
  if (SEAT_VALUES.has(field.value)) return typeof value === 'number' ? value : undefined;
  if (LINE_TARGETS[field.value] === undefined || typeof value !== 'string' || NAMED_FORMS.has(value)) {
    return undefined;
  }
  return value;
}

/**
 * `line` with each field whose referent `replace` answers for holding that answer: another referent,
 * or null for an unfilled field. The same line when `replace` answers for none.
 */
export function replaceReferents<Line extends TypedLine>(
  line: Line,
  fields: readonly LineField[],
  replace: (referent: Referent) => Referent | null | undefined,
): Line {
  let replaced: Record<string, unknown> | undefined;
  for (const field of fields) {
    const referent = referentIn(field, storedIn(line, field.name));
    const answer = referent === undefined ? undefined : replace(referent);
    if (answer === undefined) continue;
    replaced ??= { ...line };
    replaced[field.name] = answer;
  }
  // Each answer takes the place of a referent of its field's kind.
  return (replaced ?? line) as Line;
}

/** Whether `b` is a typed line of the opcode of `a`, whose fields are `fields`, holding the same value
 *  in every field. */
export function sameLine(a: TypedLine, b: GoalLine | ResultLine, fields: readonly LineField[]): boolean {
  return b.op === a.op && fields.every(({ name }) => sameValue(storedIn(a, name), storedIn(b, name)));
}

/** A field holds a number, text, boolean or null, or a separate map's pair of numbers. */
function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  const entries = Object.entries(a);
  return (
    entries.length === Object.keys(b).length &&
    entries.every(([key, value]) => sameValue(value, (b as Readonly<Record<string, unknown>>)[key]))
  );
}
