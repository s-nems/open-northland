import { type ContentNameSpace, currentName } from '@open-northland/data';
import {
  type ActionKind,
  blankGoal,
  blankResult,
  type ConditionKind,
  goalSentence,
  type RuleVocabulary,
  referentIn,
  resultSentence,
  type SentenceContext,
} from '@open-northland/editor/rules';
import {
  ActionLine,
  CONDITION_MODIFIERS,
  ConditionLine,
  GOAL_FIELDS,
  ignoredFields,
  LINE_TARGETS,
  type LineField,
  type LineValue,
  type MapContentNames,
  NAMED_FORMS,
  RESULT_FIELDS,
  storedIn,
  type TextId,
  untaggedKind,
} from '@open-northland/map-format';
import { fieldNote } from '../catalogue/lines.js';
import { optionalFields, templateContext } from '../catalogue/template.js';
import { VALUE_TEXTS } from '../catalogue/values.js';
import type { DisplayedContent } from '../ports/index.js';
import { playedFile } from '../script/index.js';
import { nearestWords } from '../words/index.js';
import { type Batch, isGroupKind, type Resolved } from './batch.js';
import { nearestNames, whoNameProblem } from './content-names.js';
import { isRecord } from './envelope.js';
import { fileProblem } from './files.js';
import { type JsonPath, type Problem, problem, sent } from './problems.js';
import { TEXT_SHORTCUT } from './rule-value.js';
import { inlineText, type TextHome, type TextWrite } from './texts.js';

export type LineList = 'conditions' | 'actions';
type TypedLine = ConditionLine | ActionLine;

const LISTS = {
  conditions: { fields: GOAL_FIELDS, schema: ConditionLine, noun: 'a condition' },
  actions: { fields: RESULT_FIELDS, schema: ActionLine, noun: 'an action' },
} as const;
const OTHER: Readonly<Record<LineList, LineList>> = { conditions: 'actions', actions: 'conditions' };

const fieldsOf = (list: LineList, kind: string): readonly LineField[] | undefined =>
  (LISTS[list].fields as Readonly<Record<string, readonly LineField[] | undefined>>)[kind];

/** The field of the seat whose tribe an unwritten tribe beside it takes. */
const SEAT_FIELD = 'seat';
/** The word each seat value type takes beside the seats the map lists, empty for none. */
const SEAT_FORMS: { readonly [V in LineValue]?: string } = {
  seat: '',
  wildSeat: '"wild"',
  everySeat: '"every"',
  countedSeat: '"own" or "enemies"',
};
/** The tribe field that names an animal species, which a refusal offers the nearest of. */
const SPECIES_FIELD = 'species';
/** The names of the pack each content field takes, and the name space they are renamed in. */
const CONTENT: {
  readonly [V in LineValue]?: {
    readonly names: (names: MapContentNames) => readonly string[];
    readonly space: ContentNameSpace;
    /** The kind the game's own English names are read under, where it names them. */
    readonly shown?: DisplayedContent;
  };
} = {
  tribe: { names: (names) => names.tribes, space: 'tribes', shown: 'tribe' },
  vehicleType: { names: (names) => names.vehicles, space: 'vehicles', shown: 'vehicleType' },
  good: { names: (names) => names.goods, space: 'goods', shown: 'good' },
  houseType: { names: (names) => names.buildings, space: 'buildings', shown: 'houseType' },
  building: { names: (names) => names.buildings, space: 'buildings', shown: 'houseType' },
  landscape: { names: (names) => names.landscape, space: 'landscape' },
};

/** The place kinds each place field takes. */
const PLACE_KINDS: { readonly [V in LineValue]?: string | readonly string[] } = {
  point: 'point',
  pointOrClear: 'point',
  pointOrAnywhere: 'point',
  area: 'area',
  areaOrWholeMap: 'area',
  square: 'square',
  route: 'route',
  pointOrRoute: ['point', 'route'],
};

/** The kinds of group a field takes: those a field of several kinds lists, or its target's one; none
 *  for a field that takes no group. */
function groupKindsOf(field: LineField): readonly string[] | undefined {
  if (field.groups !== undefined) return field.groups;
  const target = LINE_TARGETS[field.value];
  return target !== undefined && isGroupKind(target) ? [target] : undefined;
}

/** What a field a line leaves out holds, by name: its neutral value, or null for the tribe beside a
 *  seat, which takes that seat's tribe. */
type Omitted = ReadonlyMap<string, unknown>;
const omittedByVocabulary = new WeakMap<RuleVocabulary, Map<string, Omitted>>();

/** The blank line of `kind`, a key of `list`'s own field table, and its sentence. */
function blankOf(list: LineList, kind: string, context: SentenceContext) {
  if (list === 'conditions') {
    const blank = blankGoal(kind as ConditionKind);
    return { blank, sentence: goalSentence(blank, context) };
  }
  const blank = blankResult(kind as ActionKind);
  return { blank, sentence: resultSentence(blank, context) };
}

/**
 * The fields a line of `kind` may leave out, as the catalogue's signature marks them `name?`: a field
 * its template shows in an optional part or the format gives a default, holding the blank line's value.
 */
function omittedFields(batch: Batch, list: LineList, kind: string, fields: readonly LineField[]): Omitted {
  const { vocabulary } = batch.ports.words;
  const known = omittedByVocabulary.get(vocabulary) ?? new Map<string, Omitted>();
  omittedByVocabulary.set(vocabulary, known);
  const key = `${list} ${kind}`;
  const held = known.get(key);
  if (held !== undefined) return held;
  const { blank, sentence } = blankOf(
    list,
    kind,
    templateContext(vocabulary, batch.ports.content.checkSeconds, batch.ports.content.people),
  );
  const optional = optionalFields(sentence);
  const omitted: Omitted = new Map(
    fields
      .filter((field) => optional.has(field.name) || 'default' in field)
      .map((field) => [field.name, storedIn(blank, field)]),
  );
  known.set(key, omitted);
  return omitted;
}

/** `seat, tribe?, job`: a kind's fields, those a line may leave out marked. */
const signature = (fields: readonly LineField[], omitted: Omitted): string =>
  fields.map(({ name }) => (omitted.has(name) ? `${name}?` : name)).join(', ');

const takesText = (field: LineField): string => {
  const takes = `${field.name} takes ${VALUE_TEXTS[field.value]}`;
  return LINE_TARGETS[field.value] === 'text' ? `${takes}; ${TEXT_SHORTCUT}` : takes;
};

/** A line as written, before its kind is known to be one of the list's. */
export interface LineWrite {
  readonly raw: unknown;
  readonly path: JsonPath;
  readonly list: LineList;
  /** The stored line the written one replaces, whose unfilled fields may stay unfilled. */
  readonly previous?: TypedLine | undefined;
  /** Where `previous` stands in the stored rule, whose text an inline text may write over. */
  readonly home?: TextHome | undefined;
  /** The fields the agent wrote, where `raw` lays them over `previous` (set_fields); else `raw`. */
  readonly written?: Readonly<Record<string, unknown>>;
}

/** The modifier that turns a condition round. */
const NOT_KEY = 'not';

export type LineCheck =
  | { readonly line: TypedLine; readonly problems: readonly []; readonly texts: readonly TextWrite[] }
  | { readonly line: null; readonly problems: readonly Problem[] };

/** Why `kind` is not a kind of `list`: the list it belongs to, or the nearest kinds. */
function kindProblem(kind: unknown, list: LineList, path: JsonPath): Problem {
  const at = [...path, 'kind'];
  if (typeof kind !== 'string') {
    const code = kind === undefined ? 'missingField' : 'invalidValue';
    const message = `got ${sent(kind)}. A line is {"kind": ..., fields}; search_catalogue in "${list}" lists the kinds.`;
    return problem(at, code, message);
  }
  const other = OTHER[list];
  if (fieldsOf(other, kind) !== undefined) {
    return problem(
      at,
      'unknownKind',
      `got "${kind}", which is ${LISTS[other].noun}; write it under ${other}.`,
    );
  }
  const kinds = Object.keys(LISTS[list].fields);
  return problem(
    at,
    'unknownKind',
    `got "${kind}". Nearest ${list}: ${nearestWords(kind, kinds).join(', ')}.`,
  );
}

/** The value of `field` in a line being checked, as `storedIn` reads a stored one: the format's
 *  default where it is left out. */
function valueIn(line: Readonly<Record<string, unknown>>, field: LineField): unknown {
  const value = line[field.name];
  return value === undefined ? (field.default ?? null) : value;
}

/** `0 (viking), 1 (viking), 2 (frank)`: the seats the scope's script lists, with their tribes. */
const seatsText = (batch: Batch): string =>
  batch.documents.script.seats.map(({ seat, tribe }) => `${seat} (${tribe})`).join(', ');

/** Why seat field `field` names a seat the scope's script does not list. */
function seatProblem(field: LineField, value: unknown, path: JsonPath, batch: Batch): Problem | null {
  const forms = SEAT_FORMS[field.value];
  if (forms === undefined || typeof value !== 'number') return null;
  if (batch.documents.script.seats.some((entry) => entry.seat === value)) return null;
  const or = forms === '' ? '' : `; or ${forms}`;
  const message = `got ${value}, a seat this map does not list. Its seats: ${seatsText(batch)}${or}.`;
  return problem(path, 'unknownSeat', message);
}

/** The id `value` names in a reference field, its $name or scope resolved, each entry of a list in its
 *  turn; the value itself elsewhere. */
function resolvedField(
  field: LineField,
  value: unknown,
  path: JsonPath,
  batch: Batch,
): { readonly value: unknown } | { readonly problems: readonly Problem[] } {
  const target = LINE_TARGETS[field.value];
  if (target === undefined) return { value };
  const one = (entry: unknown, at: JsonPath): Resolved | null =>
    typeof entry !== 'string' || NAMED_FORMS.has(entry) ? null : batch.resolve(entry, target, at);
  if (!Array.isArray(value)) {
    const resolved = one(value, path);
    if (resolved === null) return { value };
    return resolved.ok ? { value: resolved.id } : { problems: [resolved.problem] };
  }
  const entries = value.map((entry: unknown, at) => ({ entry, resolved: one(entry, [...path, at]) }));
  const problems = entries.flatMap(({ resolved }) => (resolved?.ok === false ? [resolved.problem] : []));
  if (problems.length > 0) return { problems };
  return { value: entries.map(({ entry, resolved }) => (resolved?.ok === true ? resolved.id : entry)) };
}

/** The line that lays a closed chest, whose graphic is one of the pack's chests, and the line that lays
 *  any other object. */
const CHEST_LINE = 'placeChest';
const OBJECT_LINE = 'placeObject';

/** Why the object a line lays is not of the kind its line takes: a placeChest graphic that is no closed
 *  chest, a placeObject graphic that is one. The game plays the second and only warns of it; the
 *  agent refuses it, as the editor offers no closed chest for placeObject. */
function laidObjectProblem(kind: unknown, value: string, path: JsonPath, chests: readonly string[]) {
  const chest = chests.includes(value);
  if (kind === CHEST_LINE && !chest) {
    const hint =
      chests.length === 0
        ? 'The data pack has no chest.'
        : `Chests: ${nearestWords(value, chests).join(', ')}.`;
    return problem(path, 'contentNames.notChest', `got "${value}", no closed chest. ${hint}`);
  }
  if (kind === OBJECT_LINE && chest)
    return problem(
      path,
      'chestNeedsContents',
      `got "${value}", a closed chest: lay it with placeChest, which names what it holds.`,
    );
  return null;
}

/** Why a content name of `field` is not one the pack has, or not of the kind its line takes. */
function contentProblem(
  field: LineField,
  line: Readonly<Record<string, unknown>>,
  path: JsonPath,
  batch: Batch,
): Problem | null {
  const value = valueIn(line, field);
  const content = CONTENT[field.value];
  if (content === undefined || typeof value !== 'string') return null;
  const { names } = batch.ports.content;
  if (field.value === 'landscape' && names.landscape.includes(value))
    return laidObjectProblem(line.kind, value, path, names.chests);
  if (content.names(names).includes(value)) return null;
  const pool = field.name === SPECIES_FIELD ? names.species : content.names(names);
  const renamed = currentName(names.aliases, content.space, value);
  const hint = nearestNames(
    batch.ports.content,
    content.shown,
    value,
    pool,
    renamed === value ? undefined : renamed,
  );
  return problem(path, 'contentNames.missing', `got "${value}". ${hint}`);
}

/** Why the film or the recording a field plays is no file of the map of that kind. */
function playedFileProblem(
  field: LineField,
  line: Readonly<Record<string, unknown>>,
  path: JsonPath,
  batch: Batch,
): Problem | null {
  const file = playedFile(field, valueIn(line, field));
  if (file === undefined) return null;
  return fileProblem(file.id, file.kind, file.kind === 'film' ? path : [...path, 'recording'], batch);
}

/** Why field `field` of a line of `kind` holds `value` where the line, as its other fields stand, does not
 *  read it: a march to a point reads neither end of a route. */
function unreadProblem(kind: string, field: LineField, value: unknown, path: JsonPath): Problem {
  const note = fieldNote(kind, field.name);
  const why = note === undefined ? '' : ` ${field.name}: ${note}`;
  const message = `got ${sent(value)}, which this ${kind} line does not read.${why} Leave ${field.name} out or write ${JSON.stringify(field.default)}.`;
  return problem(path, 'invalidValue', message);
}

/** The fields holding a figure or an identity, whose parts name content. */
const WHO_VALUES: ReadonlySet<LineValue> = new Set(['figure', 'identity']);

/** Why a field naming a thing names none the scope holds once the batch is applied: its one referent, or
 *  each entry of its list. */
function referenceProblems(
  field: LineField,
  line: Readonly<Record<string, unknown>>,
  path: JsonPath,
  batch: Batch,
): readonly Problem[] {
  const target = LINE_TARGETS[field.value];
  const value = valueIn(line, field);
  const kinds = groupKindsOf(field);
  const untagged = untaggedKind(value);
  if (untagged !== undefined && kinds !== undefined && !kinds.includes(untagged)) {
    const message = `got "${String(value)}", the ${untagged} in no group; ${field.name} takes ${kinds.join(' or ')}: a group of that kind or its untagged form.`;
    return [problem(path, 'wrongKind', message)];
  }
  if (target === undefined) return [];
  const missing = (referent: unknown, at: JsonPath): Problem[] => {
    const found =
      typeof referent === 'string'
        ? batch.missing(referent, target, at, PLACE_KINDS[field.value] ?? kinds)
        : null;
    return found === null ? [] : [found];
  };
  if (Array.isArray(value)) return value.flatMap((entry: unknown, at) => missing(entry, [...path, at]));
  return missing(referentIn(field, value), path);
}

/** The text `previous`'s field `field` names, with where the line stands, for an inline text to write
 *  over. */
function heldText(field: LineField, kind: string, { previous, home }: LineWrite) {
  const held = previous?.kind === kind ? storedIn(previous, field) : undefined;
  // A text field holds a text id, or null while unfilled.
  return typeof held === 'string' && home !== undefined ? { id: held as TextId, home } : undefined;
}

/** Each unknown key of `written` whose nearest field name is a field `written` leaves out: the field it
 *  was likely meant for, `secs` for `seconds`. */
function misnamedFields(
  written: Readonly<Record<string, unknown>>,
  unknown: readonly string[],
  fields: readonly LineField[],
): ReadonlyMap<string, string> {
  const names = fields.map((field) => field.name);
  const meant = new Map<string, string>();
  for (const key of unknown) {
    const [nearest] = nearestWords(key, names, 1);
    if (nearest !== undefined && written[nearest] === undefined) meant.set(key, nearest);
  }
  return meant;
}

/**
 * A line as the agent wrote it, checked field by field: its kind one of the list's, every key a field of
 * the kind, an unwritten optional field at its neutral value (a tribe beside a seat at the seat's
 * tribe), no null but where `previous` leaves the field unfilled, every value of its field's type,
 * every seat one the map lists, every content name one of the pack's, every file it plays one of the
 * map's of its kind and every referent a thing of the scope once the batch is applied. A text field may
 * hold the words inline, which write a record ({@link inlineText}). A value `previous` already holds
 * stays, as the check list reports it, unless the line no longer reads its field. A field the line does
 * not read as its other fields stand holds its default. Every problem is reported: a field refused for
 * its form is not checked further, the others are.
 */
export function checkLine(write: LineWrite, batch: Batch): LineCheck {
  const { raw, path, list, previous } = write;
  if (!isRecord(raw)) {
    const message = `got ${sent(raw)}. A line is an object {"kind": ..., fields}.`;
    return { line: null, problems: [problem(path, 'invalidValue', message)] };
  }
  const { kind } = raw;
  const fields = typeof kind === 'string' ? fieldsOf(list, kind) : undefined;
  if (fields === undefined || typeof kind !== 'string') {
    return { line: null, problems: [kindProblem(kind, list, path)] };
  }
  const omitted = omittedFields(batch, list, kind, fields);
  const takes = signature(fields, omitted);
  // A condition may carry its modifiers beside its kind's fields.
  const modifiers: readonly string[] = list === 'conditions' ? Object.keys(CONDITION_MODIFIERS) : [];
  const unknown = Object.keys(raw).filter(
    (key) => key !== 'kind' && !modifiers.includes(key) && !fields.some((field) => field.name === key),
  );
  const meant = misnamedFields(write.written ?? raw, unknown, fields);
  const problems: Problem[] = unknown.map((key) => {
    const guess = meant.get(key);
    const hint = guess === undefined ? '' : ` Did you mean ${guess}?`;
    return problem([...path, key], 'unknownKey', `got key "${key}".${hint} ${kind} takes: ${takes}.`);
  });
  const guessed = new Set(meant.values());
  const reported = new Set<string>();
  const refuse = (field: LineField, found: Problem | null): void => {
    reported.add(field.name);
    if (found !== null) problems.push(found);
  };
  // A field an unknown key was meant for is reported once, by that key's row.
  const missing = (field: LineField): Problem | null =>
    guessed.has(field.name)
      ? null
      : problem(
          [...path, field.name],
          'missingField',
          `${kind} needs ${field.name}: ${VALUE_TEXTS[field.value]}. Its fields: ${takes}.`,
        );
  const filled: Record<string, unknown> = { kind };
  const texts: TextWrite[] = [];
  const seatTribes: LineField[] = [];
  for (const field of fields) {
    const at = [...path, field.name];
    const written = raw[field.name];
    if (LINE_TARGETS[field.value] === 'text' && isRecord(written)) {
      const inline = inlineText(written, at, batch, heldText(field, kind, write));
      if (inline.ok) {
        texts.push(inline.write);
        filled[field.name] = inline.write.id;
      } else for (const found of inline.problems) refuse(field, found);
    } else if (written === undefined) {
      const neutral = omitted.get(field.name);
      if (neutral === null) seatTribes.push(field);
      else if (neutral !== undefined) filled[field.name] = Array.isArray(neutral) ? [...neutral] : neutral;
      else if (field.optional !== true && !('default' in field)) refuse(field, missing(field));
    } else if (written === null) {
      filled[field.name] = null;
      const unfilled = previous?.kind === kind && storedIn(previous, field) === null;
      if (!unfilled) refuse(field, problem(at, 'nullValue', `got null. ${takesText(field)}.`));
    } else {
      const resolved = resolvedField(field, written, at, batch);
      if ('value' in resolved) filled[field.name] = resolved.value;
      else for (const found of resolved.problems) refuse(field, found);
    }
  }
  const held = (field: LineField): boolean =>
    previous?.kind === kind && storedIn(previous, field) === valueIn(filled, field);
  for (const field of fields) {
    if (reported.has(field.name) || held(field)) continue;
    const wrong = seatProblem(field, filled[field.name], [...path, field.name], batch);
    if (wrong !== null) refuse(field, wrong);
  }
  const seatField = fields.find((field) => field.name === SEAT_FIELD);
  const seatValue = seatField === undefined ? undefined : valueIn(filled, seatField);
  for (const field of seatTribes) {
    const seat = batch.documents.script.seats.find((entry) => entry.seat === seatValue);
    if (seat !== undefined) filled[field.name] = seat.tribe;
    // A refused seat, or one of no seat's form, gives no tribe; its own problem says what to write.
    else if (reported.has(SEAT_FIELD) || typeof seatValue !== 'number') reported.add(field.name);
    else refuse(field, missing(field));
  }
  // `not: true` turns the condition round; false or absent leaves it as its kind reads.
  if (modifiers.includes(NOT_KEY) && raw[NOT_KEY] !== undefined) {
    if (raw[NOT_KEY] === true) filled[NOT_KEY] = true;
    else if (raw[NOT_KEY] !== false)
      problems.push(
        problem([...path, NOT_KEY], 'invalidValue', `got ${sent(raw[NOT_KEY])}. not takes true or false.`),
      );
  }
  // The fields are the kind's own, so `filled` is a line of the list's table in shape.
  const unread = ignoredFields(filled as TypedLine);
  // A value only `previous` held goes once its line stops reading it, as the editor drops it.
  for (const name of unread) if ((write.written ?? raw)[name] === undefined) delete filled[name];
  const parsed = LISTS[list].schema.safeParse(filled);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const field = fields.find((each) => each.name === issue.path[0]);
      if (field === undefined || reported.has(field.name)) continue;
      const at = [...path, field.name];
      // The format's own refinement refuses a field the line does not read holding another value
      // than its default.
      refuse(
        field,
        issue.code === 'custom' && unread.includes(field.name)
          ? unreadProblem(kind, field, raw[field.name], at)
          : problem(at, 'invalidValue', `got ${sent(raw[field.name])}. ${takesText(field)}.`),
      );
    }
    if (problems.length === 0)
      problems.push(problem(path, 'invalidValue', `got ${sent(raw)}. ${kind} takes: ${takes}.`));
  }
  const inline = new Set<unknown>(texts.map((text) => text.id));
  for (const field of fields) {
    if (reported.has(field.name) || held(field) || inline.has(filled[field.name])) continue;
    const at = [...path, field.name];
    const content =
      contentProblem(field, filled, at, batch) ??
      (WHO_VALUES.has(field.value)
        ? whoNameProblem(valueIn(filled, field), at, batch.ports.content)
        : null) ??
      playedFileProblem(field, filled, at, batch);
    problems.push(...(content === null ? referenceProblems(field, filled, at, batch) : [content]));
  }
  if (!parsed.success || problems.length > 0) return { line: null, problems };
  return { line: parsed.data, problems: [], texts };
}
