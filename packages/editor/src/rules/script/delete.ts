import type { Seat, SubMapId } from '@open-northland/data';
import {
  type ActionLine,
  type AreaId,
  type ButtonId,
  type ComputerSeat,
  type ConditionLine,
  type CounterRef,
  computerReferences,
  type FolderId,
  GOAL_FIELDS,
  type GroupId,
  type LineField,
  PATROL_POINTS_MIN,
  type PageId,
  type PointId,
  type QuestionId,
  RESULT_FIELDS,
  type Rule,
  type RuleId,
  type ScriptDocument,
  type SignalId,
  type SquareId,
  storedIn,
  type TributeId,
} from '@open-northland/map-format';
import type { ModelPart } from '../../model/index.js';
import { withoutSignalWaits } from '../../players/plan/rows.js';
import { NO_GROUP } from '../catalogue.js';
import { type RuleStep, ruleStep, type ScriptEdit } from './edit.js';
import { type Referent, referentsIn, replaceReferents } from './references.js';
import { folderAt, removedAt, rewritten } from './rules.js';

/** What becomes of the lines that name a deleted thing: they stay with that field empty, which the
 *  game refuses until the author fills it, or they go. */
export type DeletedLines = 'clear' | 'remove';

/** A thing of the script that lines name and that can be deleted on its own. */
export type ScriptThing =
  | PointId
  | AreaId
  | SquareId
  | GroupId
  | TributeId
  | SignalId
  | CounterRef
  | ButtonId
  | QuestionId;

/** Deleted rules, and the rules the deletion left without a condition. */
type DeletedRules = ScriptEdit & {
  /** Rules whose every condition named a deleted rule and went with it: under „wszystkie warunki
   *  naraz” such a rule now fires as soon as it is on, under „którykolwiek” never. */
  readonly withoutConditions: readonly RuleId[];
};

/**
 * The script without rules `ids`. The lines of other rules that name one of them are emptied or go,
 * as `lines` says; no other rule's id or place in the order changes.
 */
export function deleteRules(
  script: ScriptDocument,
  ids: readonly RuleId[],
  lines: DeletedLines,
): DeletedRules {
  const gone: ReadonlySet<string> = new Set(ids);
  const folders = rewritten(script.folders, (folder) => {
    const rules = rewritten(folder.rules, (rule) => (gone.has(rule.id) ? null : rule));
    return rules === folder.rules ? folder : { ...folder, rules };
  });
  const deleted = script.folders.flatMap((folder) => folder.rules).filter((rule) => gone.has(rule.id));
  if (deleted.length !== gone.size) throw new Error(`rules: the script lacks a rule of ${ids.join(', ')}`);
  const cleared = clearReferences({ ...script, folders }, gone, lines);
  const before = new Map(folders.flatMap((folder) => folder.rules).map((rule) => [rule.id, rule]));
  const withoutConditions = cleared.script.folders
    .flatMap((folder) => folder.rules)
    .filter((rule) => rule.conditions.length === 0 && (before.get(rule.id)?.conditions.length ?? 0) > 0)
    .map((rule) => rule.id);
  return { base: script, ...cleared, step: ruleStep('deleteRules', { count: gone.size }), withoutConditions };
}

/**
 * The script without folder `id` and its rules, the lines of other rules that name them emptied. The
 * only folder of a script stays, empty and unnamed, since a script holds at least one.
 */
export function deleteFolder(script: ScriptDocument, id: FolderId): ScriptDocument {
  const at = folderAt(script, id);
  const rules = script.folders[at]?.rules ?? [];
  const { script: without } = deleteRules(
    script,
    rules.map((rule) => rule.id),
    'clear',
  );
  const folders = without.folders.length > 1 ? removedAt(without.folders, at) : [{ id, rules: [] }];
  return { ...without, folders };
}

/**
 * The script without the place, group, tribute, signal, counter, button or question `id`. Every field that
 * names it is emptied: a line's or a computer seat's field holds null, which the game refuses until the author
 * fills it, a unit or a created creature leaves the group, and a goal text prints no counter. A computer
 * condition that waits for a signal goes with it, as removing it from the plan goes.
 */
export function deleteFromScript(script: ScriptDocument, id: ScriptThing): ScriptEdit {
  const keep = <Row extends { readonly id: string }>(rows: Row[]) => {
    const kept = rows.filter((row) => row.id !== id);
    return kept.length === rows.length ? rows : kept;
  };
  const without: ScriptDocument = withoutListed(
    {
      ...script,
      places: keep(script.places),
      groups: keep(script.groups),
      tributes: keep(script.tributes),
      signals: keep(script.signals),
    },
    OPTIONAL_LISTS,
    id,
  );
  const step = [...DELETED, ...OPTIONAL_DELETED].find(([list]) => without[list] !== script[list])?.[1];
  if (step === undefined)
    throw new Error(
      `rules: the script has no place, group, tribute, signal, counter, button or question ${id}`,
    );
  const computer =
    step === 'deleteSignal'
      ? rewritten(without.computer, (seat) => withoutSignalWaits(seat, id as SignalId))
      : without.computer;
  const cleared = clearReferences({ ...without, computer }, new Set([id]), 'clear');
  const parts: readonly ModelPart[] =
    computer === without.computer || cleared.parts.includes('seats')
      ? cleared.parts
      : [...cleared.parts, 'seats'];
  return { base: script, script: cleared.script, parts, step: ruleStep(step) };
}

/**
 * The script without the places `ids`, all at once: every field that names one is emptied as
 * {@link deleteFromScript} empties it for one place. The same script when it holds none of them.
 */
export function withoutPlaces(
  script: ScriptDocument,
  ids: ReadonlySet<PointId | AreaId | SquareId>,
): Pick<ScriptEdit, 'script' | 'parts'> {
  const places = script.places.filter((place) => !ids.has(place.id));
  if (places.length === script.places.length) return { script, parts: [] };
  return clearReferences({ ...script, places }, ids, 'clear');
}

/** The lists of a script the format holds only while they list something, and those of counters. */
type OptionalList = 'counters' | 'sharedCounters' | 'buttons' | 'questions';
const COUNTER_LISTS = ['counters', 'sharedCounters'] as const satisfies readonly OptionalList[];
const OPTIONAL_LISTS = [...COUNTER_LISTS, 'buttons', 'questions'] as const satisfies readonly OptionalList[];

/** The script without row `id` in its `lists`, which the format never holds empty: a list left empty
 *  goes. The fields that name the row stay; the same script when no list holds it. */
function withoutListed(script: ScriptDocument, lists: readonly OptionalList[], id: string): ScriptDocument {
  let next = script;
  for (const list of lists) {
    const { [list]: rows, ...rest } = next;
    const kept = rows?.filter((row) => row.id !== id);
    if (rows === undefined || kept === undefined || kept.length === rows.length) continue;
    // The rows left are of the list they came from.
    next = (kept.length === 0 ? rest : { ...next, [list]: kept }) as ScriptDocument;
  }
  return next;
}

/** The script without counter `id` in its lists; the fields that name it stay. */
export const withoutCounter = (script: ScriptDocument, id: string): ScriptDocument =>
  withoutListed(script, COUNTER_LISTS, id);

const DELETED: readonly (readonly ['places' | 'groups' | 'tributes' | 'signals', RuleStep])[] = [
  ['places', 'deletePlace'],
  ['groups', 'deleteGroup'],
  ['tributes', 'deleteTribute'],
  ['signals', 'deleteSignal'],
];
const OPTIONAL_DELETED: readonly (readonly [OptionalList, RuleStep])[] = [
  ['counters', 'deleteCounter'],
  ['sharedCounters', 'deleteCounter'],
  ['buttons', 'deleteButton'],
  ['questions', 'deleteQuestion'],
];

/**
 * The script with every field that names briefing page `id` emptied, for a page that goes: the line
 * stays with that field empty, which the game refuses until the author fills it. The same script when
 * no field names the page.
 */
export function clearPage(script: ScriptDocument, id: PageId): Pick<ScriptEdit, 'script' | 'parts'> {
  return clearReferences(script, new Set([id]), 'clear');
}

/**
 * The script with every rule field that names seat `seat` emptied, for a seat that goes: the line stays
 * with that field empty, which the game refuses until the author fills it, and no rule runs for the
 * seat any more. The same script when nothing names the seat.
 */
export function clearSeat(script: ScriptDocument, seat: Seat): Pick<ScriptEdit, 'script' | 'parts'> {
  const cleared = clearReferences(script, new Set([seat]), 'clear');
  return { ...cleared, script: withoutSeatRuns(cleared.script, seat) };
}

/** The script without `seat` among the seats a rule runs for and the nodes of a place each seat has
 *  one of. A rule that ran for that seat alone runs once, and its lines keep what they name. */
function withoutSeatRuns(script: ScriptDocument, seat: Seat): ScriptDocument {
  const folders = rewritten(script.folders, (folder) => {
    const rules = rewritten(folder.rules, (rule) => {
      if (rule.seats?.includes(seat) !== true) return rule;
      const { seats, ...once } = rule;
      const left = seats.filter((each) => each !== seat);
      return left.length === 0 ? once : { ...once, seats: left };
    });
    return rules === folder.rules ? folder : { ...folder, rules };
  });
  const places = rewritten(script.places, (place) => {
    if (place.kind === 'square' || place.seatNodes?.some((node) => node.seat === seat) !== true) return place;
    const { seatNodes, ...rest } = place;
    const left = seatNodes.filter((node) => node.seat !== seat);
    return left.length === 0 ? rest : { ...rest, seatNodes: left };
  });
  return folders === script.folders && places === script.places ? script : { ...script, folders, places };
}

/**
 * The script with every rule field that names sub-map `id` emptied, for a sub-map that goes: the line
 * stays with that field empty, which the game refuses until the author fills it. The same script when
 * no field names the sub-map.
 */
export function clearSubMap(script: ScriptDocument, id: SubMapId): Pick<ScriptEdit, 'script' | 'parts'> {
  return clearReferences(script, new Set([id]), 'clear');
}

/** The script with every field that names counter `id` emptied, for a shared counter that goes: the lines
 *  stay with that field empty, and a goal text prints no counter. The same script when none names it. */
export function clearCounter(script: ScriptDocument, id: CounterRef): ScriptEdit {
  return {
    base: script,
    step: ruleStep('deleteCounter'),
    ...clearReferences(script, new Set([id]), 'clear'),
  };
}

/** The script with every field that names one of `gone` emptied, or its line gone, and the parts of
 *  the model that changed with it; the same script when nothing names them. */
function clearReferences(
  script: ScriptDocument,
  gone: ReadonlySet<Referent>,
  lines: DeletedLines,
): Pick<ScriptEdit, 'script' | 'parts'> {
  const parts = new Set<ModelPart>(['rules']);
  const folders = rewritten(script.folders, (folder) => {
    const rules = rewritten(folder.rules, (rule) => withoutReferences(rule, gone, lines));
    return rules === folder.rules ? folder : { ...folder, rules };
  });
  const units = rewritten(script.units, (unit) => {
    if (!('group' in unit) || unit.group === undefined || !gone.has(unit.group)) return unit;
    const { group: _, ...ungrouped } = unit;
    return ungrouped;
  });
  if (units !== script.units) parts.add('units');
  const places = rewritten(script.places, (place) => {
    if (place.kind === 'square' || !isGone(place.follows, gone)) return place;
    // A place whose group goes stands on its own node again.
    const { follows: _, ...standing } = place;
    return standing;
  });
  const computer = rewritten(script.computer, (seat) => withoutComputerReferences(seat, gone));
  if (computer !== script.computer) parts.add('seats');
  const same =
    folders === script.folders &&
    units === script.units &&
    places === script.places &&
    computer === script.computer;
  return { script: same ? script : { ...script, folders, units, places, computer }, parts: [...parts] };
}

/** `rule` with the fields that name one of `gone` emptied, or their lines gone. A list that draws
 *  among several leaves the gone ones out either way, and its line goes only once none is left. */
function withoutReferences(rule: Rule, gone: ReadonlySet<Referent>, lines: DeletedLines): Rule {
  const empty = (referent: Referent) => (isGone(referent, gone) ? null : undefined);
  const rewrite = <Line extends ConditionLine | ActionLine>(line: Line, fields: readonly LineField[]) => {
    const kept = replaceReferents(line, fields, empty);
    if (lines === 'clear') return kept;
    const names = fields.some((field) => {
      const value = storedIn(line, field);
      if (Array.isArray(value)) return storedIn(kept, field) === null;
      return referentsIn(field, value).some((referent) => isGone(referent, gone));
    });
    return names ? null : kept;
  };
  const conditions = rewritten(rule.conditions, (line) => rewrite(line, GOAL_FIELDS[line.kind]));
  const actions = rewritten(rule.actions, (line) => rewrite(line, RESULT_FIELDS[line.kind]));
  const counted = rule.objectiveCounter !== undefined && gone.has(rule.objectiveCounter);
  if (conditions === rule.conditions && actions === rule.actions && !counted) return rule;
  const { objectiveCounter: _, ...uncounted } = rule;
  return { ...(counted ? uncounted : rule), conditions, actions };
}

const isGone = (referent: Referent | undefined, gone: ReadonlySet<Referent>): boolean =>
  referent !== undefined && gone.has(referent);

/** A computer seat with each place, counter or rule it names among `gone` emptied and a group among them
 *  put to none; a gone point leaves a patrol's round, which keeps an unfilled point while it walks
 *  through fewer than two. A condition waiting for a gone signal went before, with the signal
 *  (`withoutSignalWaits`). */
function withoutComputerReferences(seat: ComputerSeat, gone: ReadonlySet<Referent>): ComputerSeat {
  let next: unknown = withoutPatrolPoints(seat, gone);
  for (const reference of computerReferences(next as ComputerSeat)) {
    if (reference.names === 'condition' || reference.names === 'signal') continue;
    if (reference.value === null || !gone.has(reference.value)) continue;
    next = replacedAt(next, reference.path, reference.names === 'group' ? NO_GROUP : null);
  }
  // Only fields the format lets hold null or none changed.
  return next as ComputerSeat;
}

/** `seat` with every point among `gone` taken out of its patrols' rounds, each padded with unfilled
 *  points to the fewest a round holds. */
function withoutPatrolPoints(seat: ComputerSeat, gone: ReadonlySet<Referent>): ComputerSeat {
  const tasks = rewritten(seat.tasks, (task) => {
    if (task.kind !== 'patrol' || !task.points.some((point) => isGone(point ?? undefined, gone))) return task;
    const kept = task.points.filter((point) => !isGone(point ?? undefined, gone));
    while (kept.length < PATROL_POINTS_MIN) kept.push(null);
    return { ...task, points: kept };
  });
  return tasks === seat.tasks ? seat : { ...seat, tasks };
}

/** `root` with the value at `path` replaced; each object on the way is copied. */
export function replacedAt(root: unknown, path: readonly (string | number)[], value: unknown): unknown {
  const [key, ...rest] = path;
  if (key === undefined) return value;
  if (Array.isArray(root)) return root.map((item, at) => (at === key ? replacedAt(item, rest, value) : item));
  const record = root as Readonly<Record<string, unknown>>;
  return { ...record, [key]: replacedAt(record[key], rest, value) };
}
