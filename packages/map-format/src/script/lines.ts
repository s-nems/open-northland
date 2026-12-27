import {
  MISSION_GOALS,
  MISSION_RESULTS,
  type MissionGoalName,
  type MissionResultName,
  RESULTS_NOT_RUN,
  type ResultNotRun,
} from '@open-northland/data';
import { z } from 'zod';
import {
  ADDED_FIELDS,
  HITPOINT_QUANTITIES,
  KIND_NAMES,
  LINE_OVERRIDES,
  LINE_PICKS,
  OWN_GOAL_FIELDS,
  OWN_RESULT_FIELDS,
  SHARED_RESULT_KINDS,
} from './line-fields.js';
import {
  type LineField,
  type LinePick,
  lineTable,
  type OwnLines,
  readsPlaces,
  type SharedLines,
  sameValue,
  type TypedLines,
  type WithModifiers,
} from './line-table.js';
import {
  HEALTH_SHARE_MAX_PCT,
  HITPOINT_PERCENT_MIN,
  type HitpointUnit,
  LINE_VALUES,
  type LineValue,
} from './line-values.js';
import { NUMBER_SOURCE_FIELDS, type NumberSource, numberSourceOf } from './numbers.js';

const PERCENT_UNIT: HitpointUnit = 'percent';
/** What the reader says of a hit point quantity in percent outside its bounds. */
const PERCENT_REFUSAL = `counts in percent from ${HITPOINT_PERCENT_MIN} to ${HEALTH_SHARE_MAX_PCT}`;
/** What the reader says of a random time whose fewest seconds pass its most. */
const MIN_SECONDS_REFUSAL = 'is more than the seconds the time draws up to';
/** What refuses a field the line's opcode does not read. */
const IGNORED_REFUSAL = 'is not read by the opcode this line runs as';
/** The field value of a time condition. */
const TIME: LineValue = 'seconds';

/** The format's own parts. */
interface FormatParts {
  readonly overrides: typeof LINE_OVERRIDES;
  readonly names: typeof KIND_NAMES;
  readonly added: typeof ADDED_FIELDS;
  readonly picks: typeof LINE_PICKS;
}

/** A condition of a rule; `not` holds where its kind's answer fails and fails where it holds. */
export type ConditionLine = WithModifiers<
  TypedLines<typeof MISSION_GOALS, FormatParts> | OwnLines<typeof OWN_GOAL_FIELDS, FormatParts>
>;
/** An action of a rule. */
export type ActionLine =
  | TypedLines<typeof MISSION_RESULTS, FormatParts, ResultNotRun>
  | OwnLines<typeof OWN_RESULT_FIELDS, FormatParts>
  | SharedLines<typeof SHARED_RESULT_KINDS, FormatParts>;

const NOT_RUN: ReadonlySet<string> = new Set(RESULTS_NOT_RUN);
const PARTS = { overrides: LINE_OVERRIDES, names: KIND_NAMES, added: ADDED_FIELDS, picks: LINE_PICKS };

const GOALS = lineTable<ConditionLine['kind'], MissionGoalName>(MISSION_GOALS, {
  ...PARTS,
  own: OWN_GOAL_FIELDS,
});
const RESULTS = lineTable<ActionLine['kind'], MissionResultName>(
  MISSION_RESULTS.filter(([name]) => !NOT_RUN.has(name)),
  { ...PARTS, own: OWN_RESULT_FIELDS, shared: SHARED_RESULT_KINDS },
);
/** The stored fields of every condition, by kind. */
export const GOAL_FIELDS = GOALS.fields;
/** The stored fields of every action, ours among them, by kind. */
export const RESULT_FIELDS = RESULTS.fields;
/** The goals and results each kind runs as, in the order {@link linePick} tries them: for a kind the
 *  original has, by the name its script spells the line by. */
export const GOAL_PICKS = GOALS.picks;
export const RESULT_PICKS = RESULTS.picks;
/** The kind each goal and result is stored as: what search finds a kind by. */
export const GOAL_KINDS = GOALS.kinds;
export const RESULT_KINDS = RESULTS.kinds;
/** The pick each goal and result is imported as: the importer's key. */
export const GOAL_IMPORTS = GOALS.imports;
export const RESULT_IMPORTS = RESULTS.imports;

type Line = Readonly<Record<string, unknown>>;

/** What a line of a list may carry beside its kind's fields, by name; each optional. */
type LineModifiers = Readonly<Record<string, z.ZodOptional>>;

/**
 * The schema of the lines of one list: every kind a strict object of its fields, a field `null` while
 * unfilled, after its kind the list's `modifiers`. A field with a default may be absent, and a parsed
 * line leaves out a field that holds its default, so a line written before the field and one written
 * with the default are one text. An optional field holds its value or is absent, and a field the
 * line's opcode does not read holds its default or is refused.
 */
export function lineSchema(
  fields: Readonly<Record<string, readonly LineField[]>>,
  picks: Readonly<Record<string, readonly LinePick[]>>,
  modifiers: LineModifiers = {},
) {
  const shapes = Object.entries(fields).map(([kind, list]) =>
    withinPercent(
      kind,
      list,
      withinSpan(
        list,
        withoutIgnored(
          list,
          picks[kind] ?? [],
          z.strictObject({
            kind: z.literal(kind),
            ...modifiers,
            ...Object.fromEntries(
              list.map((field) => {
                if (field.optional === true) return [field.name, LINE_VALUES[field.value].optional()];
                const value = LINE_VALUES[field.value].nullable();
                return [field.name, 'default' in field ? value.optional() : value];
              }),
            ),
          }),
        ),
      ),
    ),
  );
  const [first, ...others] = shapes;
  if (first === undefined) throw new Error('a list of lines has no kind');
  const lines = z.discriminatedUnion('kind', [first, ...others]);
  const defaulted = Object.values(fields).some((list) => list.some((field) => 'default' in field));
  if (!defaulted) return lines;
  const modifierNames = Object.keys(modifiers);
  return lines.transform((line: Line): Line => {
    const kept = (fields[String(line.kind)] ?? []).filter((field) => {
      const stored = line[field.name];
      if (field.optional === true) return stored !== undefined;
      if (!('default' in field)) return true;
      return stored !== undefined && !sameValue(stored, field.default);
    });
    const carried = modifierNames.filter((name) => line[name] !== undefined);
    return {
      kind: line.kind,
      ...Object.fromEntries(carried.map((name) => [name, line[name]])),
      ...Object.fromEntries(kept.map((field) => [field.name, line[field.name]])),
    };
  });
}

/** The opcodes of `picks` that may run `line`, by what the line alone tells: the kinds of group, which
 *  only the document tells, rule none out, and a place still unfilled is of no kind. */
function runningOf<Pick extends LinePick>(picks: readonly Pick[], line: Line): Pick[] {
  return picks.filter(
    (pick) =>
      Object.entries(pick.values).every(([name, value]) => sameValue(line[name] ?? null, value)) &&
      readsPlaces(pick, line),
  );
}

/** The fields of `line` no opcode of `picks` that may run it reads, of those an opcode ignores. While
 *  none may run it, as before its place is chosen, a field only the opcodes of one kind of place read
 *  waits for a place of that kind. */
function ignoredOf(picks: readonly LinePick[], line: Line): string[] {
  const running = runningOf(picks, line);
  const ignorable = [...new Set(picks.flatMap((pick) => pick.ignores ?? []))];
  const ignores = (pick: LinePick, name: string): boolean => pick.ignores?.includes(name) === true;
  if (running.length > 0) return ignorable.filter((name) => running.every((pick) => ignores(pick, name)));
  return ignorable.filter((name) => {
    const [first, ...others] = picks.filter((pick) => !ignores(pick, name));
    return others.every((pick) => sameValue(pick.placeKinds, first?.placeKinds));
  });
}

/** `shape`, the schema of the lines of fields `list` run by `picks`, refusing a field that holds
 *  another value than its default on a line whose opcodes ignore it ({@link ignoredOf}). */
function withoutIgnored<Shape extends z.ZodObject>(
  list: readonly LineField[],
  picks: readonly LinePick[],
  shape: Shape,
): Shape {
  const ignored = list.filter((field) => picks.some((pick) => pick.ignores?.includes(field.name) === true));
  let refined = shape;
  for (const field of ignored) {
    refined = refined.refine(
      (line: Line) => {
        const held = line[field.name];
        return (
          held === undefined || sameValue(held, field.default) || !ignoredOf(picks, line).includes(field.name)
        );
      },
      { message: IGNORED_REFUSAL, path: [field.name] },
    );
  }
  return refined;
}

/** `shape`, the schema of the lines of `kind`, refusing a hit point quantity in percent outside its
 *  bounds where the kind counts in a unit. Throws for a kind with a unit and no
 *  quantity in {@link HITPOINT_QUANTITIES}. */
function withinPercent<Shape extends z.ZodObject>(
  kind: string,
  list: readonly LineField[],
  shape: Shape,
): Shape {
  const unit = list.find((field) => field.value === 'hitpointUnit');
  if (unit === undefined) return shape;
  const quantity = HITPOINT_QUANTITIES[kind];
  if (quantity === undefined) throw new Error(`lines: ${kind} counts in a unit but names no quantity`);
  return shape.refine(
    (line: Line) => {
      const value = line[quantity];
      return (
        line[unit.name] !== PERCENT_UNIT ||
        typeof value !== 'number' ||
        (value >= HITPOINT_PERCENT_MIN && value <= HEALTH_SHARE_MAX_PCT)
      );
    },
    { message: PERCENT_REFUSAL, path: [quantity] },
  );
}

/** `shape`, refusing a line whose fewest seconds pass the seconds of its time; a time drawn from half
 *  its seconds has no fewest. */
function withinSpan<Shape extends z.ZodObject>(list: readonly LineField[], shape: Shape): Shape {
  const least = list.find((field) => field.value === 'minSeconds');
  const most = list.find((field) => field.value === TIME);
  if (least === undefined) return shape;
  if (most === undefined)
    throw new Error('lines: a fewest seconds stands without the seconds it draws up to');
  return shape.refine(
    (line: Line) => {
      const min = line[least.name];
      const max = line[most.name];
      return typeof min !== 'number' || typeof max !== 'number' || min <= max;
    },
    { message: MIN_SECONDS_REFUSAL, path: [least.name] },
  );
}

/** What a condition may carry beside its kind's fields: `not` turns its answer round. */
export const CONDITION_MODIFIERS = { not: z.literal(true).optional() } as const;

// The tables drive the shapes, so each built schema is asserted into the union its table describes.
export const ConditionLine = lineSchema(GOAL_FIELDS, GOAL_PICKS, CONDITION_MODIFIERS) as unknown as z.ZodType<
  ConditionLine,
  ConditionLine
>;
export const ActionLine = lineSchema(RESULT_FIELDS, RESULT_PICKS) as unknown as z.ZodType<
  ActionLine,
  ActionLine
>;

/** Whether a condition among `conditions` holds a time; a negated one waits for none. */
export function holdsTime(conditions: readonly ConditionLine[]): boolean {
  return conditions.some(
    (line) => line.not !== true && GOAL_FIELDS[line.kind].some((field) => field.value === TIME),
  );
}

/** Whether a condition among `conditions` waits for a seat's press of a button or answer to a question,
 *  which holds in the judging of that act alone ("Rule semantics" 38 and 39); a negated one waits for
 *  none. */
export function holdsPress(conditions: readonly ConditionLine[]): boolean {
  return conditions.some(
    (line) => (line.kind === 'buttonPressed' || line.kind === 'questionAnswered') && line.not !== true,
  );
}

const FIELDS_OF_KIND: Readonly<Record<string, readonly LineField[] | undefined>> = (() => {
  const tables: readonly Readonly<Record<string, readonly LineField[]>>[] = [
    GOAL_FIELDS,
    RESULT_FIELDS,
    NUMBER_SOURCE_FIELDS,
  ];
  const all: Record<string, readonly LineField[]> = {};
  for (const [kind, fields] of tables.flatMap((table) => Object.entries(table))) {
    // A line or a source names its kind alone, so a kind of two tables would make its fields ambiguous.
    if (kind in all) throw new Error(`${kind} is a kind of two tables`);
    all[kind] = fields;
  }
  return all;
})();

const PICKS_OF_KIND: Readonly<Record<string, readonly LinePick[] | undefined>> = {
  ...GOAL_PICKS,
  ...RESULT_PICKS,
};

/** The results that may run action `line` ({@link runningOf}); every result of its kind while none
 *  may yet. */
export function resultsOf(line: ActionLine): readonly MissionResultName[] {
  const picks = RESULT_PICKS[line.kind];
  const running = runningOf(picks, line);
  return (running.length === 0 ? picks : running).map((pick) => pick.opcode);
}

/** The fields of `line` its opcode does not read, which a document leaves out: the ends of a march
 *  for a group sent to a point. */
export function ignoredFields(line: ConditionLine | ActionLine): readonly string[] {
  return ignoredOf(PICKS_OF_KIND[line.kind] ?? [], line);
}

/** What holds typed fields: a line of a rule, or a number source in one of its fields. */
export type FieldHolder = ConditionLine | ActionLine | NumberSource;

/** Between the name of a field that holds a source and the name of a field of that source: `value.area`
 *  is the area of the source in field `value`. */
const FIELD_PATH = '.';

/** The path `name` of a field of a source as the field that holds the source and the rest; null for the
 *  plain name of a field. */
export function fieldPath(name: string): readonly [holder: string, inner: string] | null {
  const at = name.indexOf(FIELD_PATH);
  return at < 0 ? null : [name.slice(0, at), name.slice(at + FIELD_PATH.length)];
}

/** The path of field `inner` of the source field `holder` holds. */
export const innerField = (holder: string, inner: string): string => `${holder}${FIELD_PATH}${inner}`;

/** The field of `line` named `name`, by a path the field of a source it holds; undefined for none. */
export function fieldOf(line: FieldHolder, name: string): LineField | undefined {
  const path = fieldPath(name);
  if (path === null) return FIELDS_OF_KIND[line.kind]?.find((each) => each.name === name);
  const source = numberSourceOf((line as Line)[path[0]]);
  return source === undefined ? undefined : fieldOf(source, path[1]);
}

/** `line` with its fields holding `values`, by a path a field of a source it holds. */
export function withFields(line: Line, values: Readonly<Record<string, unknown>>): Line {
  const next: Record<string, unknown> = { ...line };
  for (const [name, value] of Object.entries(values)) {
    const path = fieldPath(name);
    const source = path === null ? undefined : numberSourceOf(next[path[0]]);
    if (path === null) next[name] = value;
    else if (source !== undefined) next[path[0]] = withFields(source, { [path[1]]: value });
  }
  return next;
}

/**
 * What a line or a source holds in a field, given as the field or by its name or path: its value, its
 * default where the line leaves it out, or null while unfilled. Undefined for an optional field the line
 * leaves out and for a name the line's kind has no field of.
 */
export function storedIn(line: FieldHolder, field: LineField | string): unknown {
  const path = typeof field === 'string' ? fieldPath(field) : null;
  if (path !== null) {
    const source = numberSourceOf((line as Line)[path[0]]);
    return source === undefined ? undefined : storedIn(source, path[1]);
  }
  const stored: Line = line;
  const known = typeof field === 'string' ? fieldOf(line, field) : field;
  if (known === undefined) return undefined;
  const value = stored[known.name];
  if (value !== undefined || known.optional === true) return value;
  return known.default ?? null;
}
