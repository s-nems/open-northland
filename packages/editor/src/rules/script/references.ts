import {
  type ActionLine,
  type ConditionLine,
  type FieldHolder,
  GOAL_FIELDS,
  ignoredFields,
  LINE_TARGETS,
  type LineField,
  NAMED_FORMS,
  NUMBER_SOURCE_FIELDS,
  type NumberSource,
  numberSourceOf,
  RESULT_FIELDS,
  type Rule,
  SEAT_VALUES,
  storedIn,
} from '@open-northland/map-format';

/** What a script names: a rule, place, group, tribute, signal, text, page or sub-map by its id, or a
 *  seat by its number. */
export type Referent = string | number;

type TypedLine = ConditionLine | ActionLine;
/** The fields of the source `value` is; none for another value. */
const sourceFields = (source: NumberSource | undefined): readonly LineField[] =>
  source === undefined ? [] : NUMBER_SOURCE_FIELDS[source.kind];

/** A typed line of a rule, where it stands and its stored fields. */
interface RuleLine {
  readonly list: 'conditions' | 'actions';
  readonly index: number;
  readonly line: TypedLine;
  readonly fields: readonly LineField[];
}

/** Calls `visit` with each line of `rule`, its conditions first. */
export function forEachTypedLine(rule: Rule, visit: (line: RuleLine) => void): void {
  for (const [index, line] of rule.conditions.entries()) {
    visit({ list: 'conditions', index, line, fields: GOAL_FIELDS[line.kind] });
  }
  for (const [index, line] of rule.actions.entries()) {
    visit({ list: 'actions', index, line, fields: RESULT_FIELDS[line.kind] });
  }
}

/** Whether a typed line of `rule` holds a field the author has not filled, which the game refuses until
 *  it is (the format's empty field): what an opened rule's „Uzupełnij” names and „Do uzupełnienia”
 *  lists. */
export function hasEmptyField(rule: Rule): boolean {
  let empty = false;
  forEachTypedLine(rule, ({ line, fields }) => {
    empty ||= fields.some((field) => unfilled(storedIn(line, field)));
  });
  return empty;
}

/** Whether a field holding `value` waits for the author: empty, or a source with an empty field. */
function unfilled(value: unknown): boolean {
  const source = numberSourceOf(value);
  if (source === undefined) return value === null;
  return sourceFields(source).some((field) => unfilled(storedIn(source, field)));
}

/** What `value` names in `field`; undefined for a field that names nothing or several things, a
 *  named form such as `'none'`, a separate map's numbers or an unfilled field. */
export function referentIn(field: LineField, value: unknown): Referent | undefined {
  if (SEAT_VALUES.has(field.value)) return typeof value === 'number' ? value : undefined;
  if (LINE_TARGETS[field.value] === undefined || typeof value !== 'string' || NAMED_FORMS.has(value)) {
    return undefined;
  }
  return value;
}

/** Everything `value` names in `field`, in its order: each id of a list, else what
 *  {@link referentIn} names, if anything; of a source, what its fields name. */
export function referentsIn(field: LineField, value: unknown): readonly Referent[] {
  const source = numberSourceOf(value);
  if (source !== undefined)
    return sourceFields(source).flatMap((inner) => referentsIn(inner, storedIn(source, inner)));
  if (LINE_TARGETS[field.value] !== undefined && Array.isArray(value))
    return value.filter((id): id is string => typeof id === 'string');
  const referent = referentIn(field, value);
  return referent === undefined ? [] : [referent];
}

/**
 * `line` with each referent `replace` answers for holding that answer: another referent, or null for
 * none. A field of one referent then holds null, unfilled, also inside a source; a list leaves the referent out, and holds
 * null once it lists none, and a field the line's opcode no longer reads is left out, as the ends of a
 * march whose route went. The same line when `replace` answers for none.
 */
export function replaceReferents<Line extends FieldHolder>(
  line: Line,
  fields: readonly LineField[],
  replace: (referent: Referent) => Referent | null | undefined,
): Line {
  let replaced: Record<string, unknown> | undefined;
  for (const field of fields) {
    const value = storedIn(line, field);
    const source = numberSourceOf(value);
    if (source !== undefined) {
      const changed = replaceReferents(source, sourceFields(source), replace);
      if (changed !== source) replaced = { ...(replaced ?? line), [field.name]: changed };
      continue;
    }
    const answer = Array.isArray(value)
      ? replacedList(field, value, replace)
      : replacedOne(field, value, replace);
    if (answer === undefined) continue;
    replaced ??= { ...line };
    replaced[field.name] = answer;
  }
  if (replaced === undefined) return line;
  // Each answer takes the place of a referent of its field's kind; a source is no line, and ignores none.
  for (const name of ignoredFields(replaced as TypedLine)) delete replaced[name];
  return replaced as Line;
}

function replacedOne(
  field: LineField,
  value: unknown,
  replace: (referent: Referent) => Referent | null | undefined,
): Referent | null | undefined {
  const referent = referentIn(field, value);
  return referent === undefined ? undefined : replace(referent);
}

/** `list` with each referent `replace` answers for replaced or left out, null once none is left;
 *  undefined when `replace` answers for none. */
function replacedList(
  field: LineField,
  list: readonly unknown[],
  replace: (referent: Referent) => Referent | null | undefined,
): readonly Referent[] | null | undefined {
  if (LINE_TARGETS[field.value] === undefined) return undefined;
  let changed = false;
  const kept: Referent[] = [];
  for (const id of list) {
    const answer = typeof id === 'string' ? replace(id) : undefined;
    if (answer !== undefined) changed = true;
    if (answer === undefined) kept.push(id as Referent);
    else if (answer !== null && !kept.includes(answer)) kept.push(answer);
  }
  if (!changed) return undefined;
  return kept.length === 0 ? null : kept;
}

/** Whether `b` is a typed line of the opcode of `a`, whose fields are `fields`, holding the same value
 *  in every field. */
export function sameLine(a: TypedLine, b: ConditionLine | ActionLine, fields: readonly LineField[]): boolean {
  return b.kind === a.kind && fields.every(({ name }) => sameValue(storedIn(a, name), storedIn(b, name)));
}

/** Whether `rule` is `written` in everything the game reads; names do not count. */
export function sameRule(written: Rule, rule: Rule): boolean {
  const { conditions, actions } = rule;
  return (
    written.active === rule.active &&
    written.visible === rule.visible &&
    written.require === rule.require &&
    rule.objective === undefined &&
    rule.repeat === undefined &&
    rule.skip === undefined &&
    written.conditions.length === conditions.length &&
    written.conditions.every((line, at) => {
      const other = conditions[at];
      return other !== undefined && sameLine(line, other, GOAL_FIELDS[line.kind]);
    }) &&
    written.actions.length === actions.length &&
    written.actions.every((line, at) => {
      const other = actions[at];
      return other !== undefined && sameLine(line, other, RESULT_FIELDS[line.kind]);
    })
  );
}

/** A field holds a number, text, boolean or null, a separate map's pair of numbers, or the parts of a
 *  figure. */
function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  const entries = Object.entries(a);
  return (
    entries.length === Object.keys(b).length &&
    entries.every(([key, value]) => sameValue(value, (b as Readonly<Record<string, unknown>>)[key]))
  );
}
