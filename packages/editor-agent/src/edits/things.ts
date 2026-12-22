import { MISSION_BUTTONS, MISSION_QUESTIONS } from '@open-northland/data';
import type { ModelPart } from '@open-northland/editor/model';
import {
  type AnyCounter,
  deleteFromScript,
  type ScriptThing,
  setPerSeat,
  setThingLabel,
} from '@open-northland/editor/rules';
import {
  type Button,
  type Group,
  MAX_LIST_ENTRIES,
  MAX_LONG_LIST_ENTRIES,
  type Place,
  type Question,
  type ScriptDocument,
  type TextId,
} from '@open-northland/map-format';
import { etagOf } from '../script/index.js';
import type { Batch } from './batch.js';
import { unknownKeys } from './envelope.js';
import type { Draft, EntityHandler, OpHandler, RefTarget, Touch, TouchChange } from './handler.js';
import { type JsonPath, type Problem, problem, sent } from './problems.js';
import { labelProblem } from './rule-value.js';
import { inUseProblem, lineRulesOf, removeNamingLines, scriptUsers, type User } from './users.js';

/** The things of a script that rules name, each its own entity type. */
export type ThingType =
  | 'point'
  | 'area'
  | 'square'
  | 'route'
  | 'group'
  | 'signal'
  | 'tribute'
  | 'counter'
  | 'button'
  | 'question';
type Signal = ScriptDocument['signals'][number];
type Tribute = ScriptDocument['tributes'][number];
export type ThingRow = Place | Group | Signal | Tribute | AnyCounter | Button | Question;

export function rowsOf(script: ScriptDocument, type: ThingType): readonly ThingRow[] {
  switch (type) {
    case 'point':
    case 'area':
    case 'square':
    case 'route':
      return script.places.filter((place) => place.kind === type);
    case 'group':
      return script.groups;
    case 'signal':
      return script.signals;
    case 'tribute':
      return script.tributes;
    case 'counter':
      return [...(script.counters ?? []), ...(script.sharedCounters ?? [])];
    case 'button':
      return script.buttons ?? [];
    case 'question':
      return script.questions ?? [];
  }
}

export const rowOf = (script: ScriptDocument, type: ThingType, id: string): ThingRow | undefined =>
  rowsOf(script, type).find((row) => row.id === id);

export const valuePath = (index: number, ...keys: readonly string[]): JsonPath => [
  'ops',
  index,
  'value',
  ...keys,
];

export const LABEL = 'label';
const LABEL_TEXT = 'the author\'s name for it, a string; "" for none';

export const PER_SEAT = 'perSeat';
const PER_SEAT_TEXT =
  "true for one of it for every seat, which a rule with seats names as its run's own; false for one for all";

/** The perSeat `value` writes, checked: undefined where it leaves it. */
export function perSeatOf(
  value: Readonly<Record<string, unknown>>,
  path: JsonPath,
):
  | { readonly ok: true; readonly perSeat: boolean | undefined }
  | { readonly ok: false; readonly problem: Problem } {
  const written = value[PER_SEAT];
  if (written === undefined || typeof written === 'boolean') return { ok: true, perSeat: written };
  const message = `got ${sent(written)}. ${PER_SEAT} takes ${PER_SEAT_TEXT}.`;
  return { ok: false, problem: problem([...path, PER_SEAT], 'invalidValue', message) };
}

/** Whether a stored thing is one for every seat. */
export const isPerSeat = (row: ThingRow | undefined): boolean =>
  row !== undefined && 'perSeat' in row && row.perSeat === true;

/** Makes thing `id` one for every seat or one for all in the draft, as its value wrote it. */
export function writePerSeat(draft: Draft, id: string, perSeat: boolean | undefined): void {
  if (perSeat !== undefined) draft.script = setPerSeat(draft.script, id, perSeat).script;
}

/** What a field naming a text of the map takes. */
export const TEXT_ID = 'a text id or the $name of a text the batch creates';

/** The text `value` names at `key`, resolved; undefined where it names none, null for a text a patch
 *  takes away where `clears` lets it. */
export function textOf(
  value: Readonly<Record<string, unknown>>,
  key: string,
  path: JsonPath,
  batch: Batch,
  clears: boolean,
): { readonly text: TextId | null | undefined; readonly problems: readonly Problem[] } {
  const written = value[key];
  const at = [...path, key];
  if (written === undefined) return { text: undefined, problems: [] };
  if (written === null && clears) return { text: null, problems: [] };
  if (typeof written !== 'string') {
    const none = clears ? '; null for none' : '';
    const message = `got ${sent(written)}. ${key} takes ${TEXT_ID}${none}.`;
    return { text: undefined, problems: [problem(at, 'invalidValue', message)] };
  }
  const named = batch.resolve(written, 'text', at);
  const gone = named.ok ? batch.missing(named.id, 'text', at) : named.problem;
  // A resolved text id names a text of the scope or of the batch.
  return { text: (named.ok ? named.id : written) as TextId, problems: gone === null ? [] : [gone] };
}

/** What a value does to a thing's label: leaves it, or writes it (undefined for none). */
export type LabelWrite =
  | { readonly written: false }
  | { readonly written: true; readonly label: string | undefined };

/** The label `value` writes, checked: a string of at most a label's length, "" for none; on a patch
 *  null clears it too. */
export function labelOf(
  value: Readonly<Record<string, unknown>>,
  path: JsonPath,
  patching: boolean,
): { readonly ok: true; readonly write: LabelWrite } | { readonly ok: false; readonly problems: Problem[] } {
  const label = value[LABEL];
  const at = [...path, LABEL];
  if (label === undefined) return { ok: true, write: { written: false } };
  if (label === null && patching) return { ok: true, write: { written: true, label: undefined } };
  if (label === null)
    return { ok: false, problems: [problem(at, 'nullValue', 'got null. Leave label out for none.')] };
  if (typeof label !== 'string')
    return {
      ok: false,
      problems: [problem(at, 'invalidValue', `got ${sent(label)}. label takes ${LABEL_TEXT}.`)],
    };
  const long = labelProblem(label, at);
  if (long !== null) return { ok: false, problems: [long] };
  return { ok: true, write: { written: true, label: label === '' ? undefined : label } };
}

/** The keys of `value` its thing does not take: unknown ones, and `assigned`, which the server
 *  assigns as the number of the new id (a group's number, a signal's or tribute's slot). */
export function keyProblems(
  value: Readonly<Record<string, unknown>>,
  takes: readonly string[],
  assigned: { readonly key: string; readonly noun: string },
  path: JsonPath,
  hint?: (key: string) => string,
): Problem[] {
  const { [assigned.key]: set, ...rest } = value;
  const problems = unknownKeys(rest, takes, path, hint);
  if (set === undefined) return problems;
  const message = `got key "${assigned.key}". The server assigns a ${assigned.noun}'s ${assigned.key}, the number its new id carries; the answer prints the id.`;
  return [...problems, problem([...path, assigned.key], 'serverAssigned', message)];
}

/** A label a create or patch of the batch writes, among the things whose labels differ (`kin`). */
interface Labelled {
  readonly type: ThingType;
  readonly kin: string;
  readonly id: string;
  readonly label: string | undefined;
}

/** The labels each batch writes, and how many new things of each list its creates add so far. */
const labelsOf = new WeakMap<Batch, Labelled[]>();
const createsOf = new WeakMap<Batch, Map<string, number>>();

/** The things whose labels the editor keeps apart, named as a refusal names them: places of one kind,
 *  groups of one kind (`people group`), every tribute, every signal, every counter, every button, every
 *  question. */
export const kinOf = (type: ThingType, kind?: string): string => (type === 'group' ? `${kind} group` : type);

const THING_TYPES: readonly ThingType[] = [
  'point',
  'area',
  'square',
  'route',
  'group',
  'signal',
  'tribute',
  'counter',
  'button',
  'question',
];

function storedKin(script: ScriptDocument, kin: string): readonly ThingRow[] {
  const type = THING_TYPES.find((each) => each === kin);
  if (type !== undefined) return rowsOf(script, type);
  return script.groups.filter((group) => kinOf('group', group.kind) === kin);
}

/**
 * Registers the label op `index` writes on thing `id` of `type`, which {@link labelStep} writes, and
 * checks it once every op validated: a label another thing of its kin holds once the batch is applied
 * is refused, as the editor's naming refuses it.
 */
export function claimLabel(
  batch: Batch,
  thing: { readonly type: ThingType; readonly kin: string },
  id: string,
  write: LabelWrite,
  index: number,
): void {
  if (!write.written) return;
  const { type, kin } = thing;
  const labels = labelsOf.get(batch) ?? [];
  labelsOf.set(batch, labels);
  labels.push({ type, kin, id, label: write.label });
  const { label } = write;
  if (label === undefined) return;
  batch.deferred.push(() => {
    const written = labels.filter((each) => each.kin === kin);
    const relabelled = new Set(written.map((each) => each.id));
    const holders = [
      ...storedKin(batch.documents.script, kin)
        .filter((row) => !batch.deleted.has(row.id) && !relabelled.has(row.id))
        .filter((row) => row.label === label)
        .map((row) => row.id),
      ...written.filter((each) => each.label === label).map((each) => each.id),
    ].filter((holder) => holder !== id);
    if (holders.length === 0) return [];
    const message = `got ${JSON.stringify(label)}, which ${holders.join(', ')} already has; each ${kin} has a label of its own.`;
    return [problem(valuePath(index, LABEL), 'labelTaken', message)];
  });
}

/** The list a new thing or folder joins, which a batch's creates may fill. */
type RoomList =
  | 'places'
  | 'groups'
  | 'signals'
  | 'tributes'
  | 'counters'
  | 'sharedCounters'
  | 'buttons'
  | 'questions'
  | 'folders';

/** What a create may add to a list. */
type RoomType = ThingType | 'sharedCounter' | 'folder';

const ROOM_LIST: Readonly<Record<RoomType, RoomList>> = {
  point: 'places',
  area: 'places',
  square: 'places',
  route: 'places',
  group: 'groups',
  signal: 'signals',
  tribute: 'tributes',
  counter: 'counters',
  sharedCounter: 'sharedCounters',
  button: 'buttons',
  question: 'questions',
  folder: 'folders',
};

/** The most entries each list a create may fill holds; a signal's or tribute's slots run out first,
 *  which the allocation of its id refuses. */
const ROOMS: Readonly<Record<RoomList, number>> = {
  places: MAX_LONG_LIST_ENTRIES,
  groups: MAX_LONG_LIST_ENTRIES,
  signals: MAX_LIST_ENTRIES,
  tributes: MAX_LIST_ENTRIES,
  counters: MAX_LIST_ENTRIES,
  sharedCounters: MAX_LIST_ENTRIES,
  buttons: MISSION_BUTTONS,
  questions: MISSION_QUESTIONS,
  folders: MAX_LIST_ENTRIES,
};

/** Why one more create of `type` does not fit: its list is full. Deletions of the same batch apply
 *  after its creates, so they free nothing for them. */
export function roomProblem(batch: Batch, type: RoomType, index: number): Problem | null {
  const list = ROOM_LIST[type];
  const counts = createsOf.get(batch) ?? new Map<string, number>();
  createsOf.set(batch, counts);
  const count = (counts.get(list) ?? 0) + 1;
  counts.set(list, count);
  const room = ROOMS[list];
  if (count <= room - (batch.documents.script[list] ?? []).length) return null;
  return problem(['ops', index], 'listFull', `The scope holds ${room} ${list}, as many as it takes.`);
}

/** Notes a thing's edit in the draft. */
export function recordThing(draft: Draft, parts: readonly ModelPart[], touch: Touch): void {
  for (const part of parts) draft.parts.add(part);
  draft.touched.push(touch);
}

/** Notes a patch of a thing whose script stood as `before`: unchanged where nothing of it moved, a label
 *  among them, which the label step writes and reports. */
export function recordPatched(draft: Draft, before: ScriptDocument, type: ThingType, id: string): void {
  const same = draft.script === before;
  recordThing(draft, same ? [] : ['rules'], { type, id, change: same ? 'unchanged' : 'patched' });
}

/**
 * The edit that writes the labels the batch's creates and patches give, once its things are created
 * and deleted: the labels that change are taken off first, then written, so a label passes from a
 * deleted or relabelled thing to another within one batch; null for a batch that writes none.
 */
export function labelStep(batch: Batch): ((draft: Draft) => void) | null {
  const labels = labelsOf.get(batch);
  if (labels === undefined) return null;
  return (draft) => {
    const changing = labels.filter(({ type, id, label }) => {
      const row = rowOf(draft.script, type, id);
      return row !== undefined && row.label !== label;
    });
    if (changing.length === 0) return;
    let script = draft.script;
    const write = (id: string, label: string) => {
      // A thing of a script type has an id of that type.
      const edit = setThingLabel(script, id as ScriptThing, label);
      if (edit.refused !== null) throw new Error(`apply_edits: the label of ${id} is taken`);
      script = edit.script;
      for (const part of edit.parts) draft.parts.add(part);
    };
    for (const { id } of changing) write(id, '');
    for (const { id, label } of changing) if (label !== undefined) write(id, label);
    draft.script = script;
    for (const { type, id } of changing) draft.touched.push({ type, id, change: 'patched' });
  };
}

/** Deletes a script thing: refused while rules, plans or `extra` users name it, unless the op removes
 *  the rule lines naming it, which go first, a whole action row at a time. */
function deleteThing(type: ThingType, extra?: (id: string, batch: Batch) => User[]): OpHandler<'delete'> {
  return {
    validate(op, id, batch) {
      const removeLines = op.uses === 'remove_lines';
      const path: JsonPath = ['ops', op.index, 'id'];
      batch.deferred.push(() => {
        const users = [...scriptUsers(id, batch), ...(extra?.(id, batch) ?? [])];
        return inUseProblem(id, users, removeLines, path);
      });
      const rules = lineRulesOf(id, batch);
      return {
        ok: true,
        apply(draft) {
          if (removeLines) removeNamingLines(draft, id, rules);
          const members =
            type === 'group'
              ? draft.script.units.filter((unit) => 'group' in unit && unit.group === id).length
              : 0;
          // A thing of a script type has an id of that type.
          const edit = deleteFromScript(draft.script, id as ScriptThing);
          draft.script = edit.script;
          recordThing(draft, edit.parts, { type, id, change: 'deleted' });
          if (members > 0) draft.notes.push(`${id}'s ${members} members left the group.`);
        },
      };
    },
  };
}

/** What a thing type is beside its ops: how its rows read to the agent. */
export interface ThingSpec {
  readonly type: ThingType;
  readonly target: RefTarget;
  /** How a create numbers its id: `prefix` past the largest id of the type, or as `newId` says. */
  readonly ids: { readonly prefix: string } | { readonly newId: EntityHandler['newId'] };
  readonly named?: EntityHandler['named'];
  readonly missing?: EntityHandler['missing'];
  /** The thing as a stale refusal prints it to retry with. */
  view(row: ThingRow): Readonly<Record<string, unknown>>;
  /** `area "Beach" at 3,2 range 4`: the thing as the result prints it after its id. */
  describe(row: ThingRow): string;
  readonly create: OpHandler<'create'>;
  readonly patch: OpHandler<'patch'>;
  /** What names the thing beside rules and plans. */
  users?(id: string, batch: Batch): User[];
}

const WHAT: Readonly<Partial<Record<TouchChange, string>>> = { created: 'new', patched: 'changed' };

/** The `newId` of a thing type whose spec numbers its ids as `ids` says. */
function newIdOf(ids: ThingSpec['ids'], type: ThingType): EntityHandler['newId'] {
  if ('newId' in ids) return ids.newId;
  const { prefix } = ids;
  return (_op, documents) => ({
    prefix,
    taken: () => rowsOf(documents.script, type).map((row) => row.id),
  });
}

/** The handler of a script thing type: ids, etags, the result's line and the delete op it shares. */
export function thingHandler(spec: ThingSpec): EntityHandler {
  const { type } = spec;
  return {
    target: spec.target,
    ...(spec.named === undefined ? {} : { named: spec.named }),
    ...(spec.missing === undefined ? {} : { missing: spec.missing }),
    newId: newIdOf(spec.ids, type),
    stored: (documents) => new Map(rowsOf(documents.script, type).map((row) => [row.id, row])),
    etag(documents, id) {
      const row = rowOf(documents.script, type, id);
      return row === undefined ? '' : etagOf(row);
    },
    current(documents, id) {
      const row = rowOf(documents.script, type, id);
      return row === undefined ? '' : JSON.stringify(spec.view(row));
    },
    summary(id, touches, draft, reading) {
      const row = rowOf(draft.script, type, id);
      if (row === undefined || touches.some((touch) => touch.change === 'deleted'))
        return `${reading.qualified(id)} deleted`;
      const what =
        touches.map((touch) => WHAT[touch.change]).find((word) => word !== undefined) ?? 'unchanged';
      return `${reading.qualified(id)} ${spec.describe(row)} | ${what} | etag ${etagOf(row)}`;
    },
    ops: { create: spec.create, patch: spec.patch, delete: deleteThing(type, spec.users) },
  };
}

/** ` "Beach"`, or nothing for an unnamed thing. */
export const labelText = (label: string | undefined): string =>
  label === undefined ? '' : ` ${JSON.stringify(label)}`;
