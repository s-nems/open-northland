import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import { scopeOf } from '@open-northland/editor/model';
import {
  addPlace,
  PLACE_SIZE,
  type PlaceKind,
  placeSize,
  setPlaceFollows,
  setPlaceSpot,
} from '@open-northland/editor/rules';
import type { AreaId, GroupId, Place, PointId, SquareId } from '@open-northland/map-format';
import { z } from 'zod';
import { type Node, NodeArg, nodeOf } from '../reads/args.js';
import { qualifiedId } from '../session/index.js';
import { placeNote } from '../spots/index.js';
import { type Batch, GROUP_KINDS } from './batch.js';
import { unknownKeys } from './envelope.js';
import type { Draft, EntityHandler, OpHandler, Validation } from './handler.js';
import { type JsonPath, type Problem, problem, sent } from './problems.js';
import {
  claimLabel,
  kinOf,
  LABEL,
  type LabelWrite,
  labelOf,
  labelText,
  recordThing,
  roomProblem,
  rowOf,
  type ThingRow,
  thingHandler,
  valuePath,
} from './things.js';

const NODE = 'node';
const RANGE = 'range';
const FOLLOWS = 'follows';
const FOLLOWS_TEXT = 'a group id or the $name of a group this batch creates, or null for a place that stays';
const PREFIXES: Readonly<Record<PlaceKind, string>> = { point: 'p', area: 'a', square: 'sq' };
const RANGE_TEXTS: Readonly<Record<PlaceKind, string>> = {
  point: '',
  area: 'hexes from the node the area reaches, 0 or more',
  square: 'hexes from the node to each side of the square, 0 or more',
};
const NODE_TEXT = 'a node "hx,hy" of the map, as find_spots and the reads print it';
const Size = z.number().int().min(PLACE_SIZE.min).max(PLACE_SIZE.max);

const KEYS: Readonly<Record<PlaceKind, readonly string[]>> = {
  point: [NODE, FOLLOWS, LABEL],
  area: [NODE, RANGE, FOLLOWS, LABEL],
  square: [NODE, RANGE, LABEL],
};
const keysOf = (kind: PlaceKind): readonly string[] => KEYS[kind];
const keyHint =
  (kind: PlaceKind) =>
  (key: string): string =>
    key === 'kind'
      ? `The op's type is the place's kind; a place keeps its kind. `
      : key === RANGE
        ? `A ${kind} has no range. `
        : key === FOLLOWS
          ? `A ${kind} follows no group. `
          : '';

const refused = (...problems: readonly Problem[]): Validation => ({ ok: false, problems });

/** Notes a place written at `node` that stands where nobody may, when the host gives the ground. */
function noteGround(
  batch: Batch,
  draft: Draft,
  kind: PlaceKind,
  id: string,
  node: Node,
  range: number,
): void {
  if (batch.placing === null) return;
  const note = placeNote(batch.placing.fit(), qualifiedId(batch.map, batch.scope, id), kind, node, range);
  if (note !== null) draft.notes.push(note);
}

/** The node `written` names on the map of the batch's scope, or why it names none there. */
export function nodeIn(written: unknown, path: JsonPath, batch: Batch): Node | Problem {
  const parsed = NodeArg.safeParse(written);
  if (!parsed.success)
    return problem(path, 'invalidValue', `got ${sent(written)}. ${NODE} takes ${NODE_TEXT}.`);
  const node = nodeOf(parsed.data);
  const { width, height } = scopeOf(batch.map, batch.scope).terrain;
  const nodeWidth = width * HALF_CELLS_PER_CELL;
  const nodeHeight = height * HALF_CELLS_PER_CELL;
  if (node.hx >= 0 && node.hy >= 0 && node.hx < nodeWidth && node.hy < nodeHeight) return node;
  const message = `got ${sent(written)}. The map's nodes run hx 0-${nodeWidth - 1}, hy 0-${nodeHeight - 1}.`;
  return problem(path, 'offMap', message);
}

/** What a place's value writes: its node, its size, the group it follows, null for none, and its label,
 *  each checked where written. */
interface PlaceWrite {
  readonly follows?: GroupId | null;
  readonly node?: Node;
  readonly range?: number;
  readonly label: LabelWrite;
}

/** The group `written` names, null for none, or why it names no group of the scope. */
function followsIn(written: unknown, path: JsonPath, batch: Batch): GroupId | null | Problem {
  if (written === null) return null;
  if (typeof written !== 'string')
    return problem(path, 'invalidValue', `got ${sent(written)}. ${FOLLOWS} takes ${FOLLOWS_TEXT}.`);
  const named = batch.resolve(written, 'group', path);
  if (!named.ok) return named.problem;
  // A group the scope holds once the batch is applied has a group id.
  return batch.missing(named.id, 'group', path, GROUP_KINDS) ?? (named.id as GroupId);
}

/** Lets place `id` follow `follows` in the draft, as its value wrote it. */
function follow(draft: Draft, id: string, follows: GroupId | null | undefined): void {
  if (follows !== undefined)
    draft.script = setPlaceFollows(draft.script, id as PointId | AreaId, follows).script;
}

function placeWrite(
  kind: PlaceKind,
  value: Readonly<Record<string, unknown>>,
  path: JsonPath,
  batch: Batch,
  creating: boolean,
): { readonly ok: true; readonly write: PlaceWrite } | { readonly ok: false; readonly problems: Problem[] } {
  const problems = unknownKeys(value, keysOf(kind), path, keyHint(kind));
  let node: Node | undefined;
  let range: number | undefined;
  if (value[NODE] !== undefined) {
    const found = nodeIn(value[NODE], [...path, NODE], batch);
    if ('code' in found) problems.push(found);
    else node = found;
  } else if (creating)
    problems.push(problem([...path, NODE], 'missingField', `${NODE} is needed: ${NODE_TEXT}.`));
  if (kind !== 'point' && value[RANGE] !== undefined) {
    const size = Size.safeParse(value[RANGE]);
    if (size.success) range = size.data;
    else
      problems.push(
        problem(
          [...path, RANGE],
          'invalidValue',
          `got ${sent(value[RANGE])}. ${RANGE} takes ${RANGE_TEXTS[kind]}.`,
        ),
      );
  } else if (kind !== 'point' && creating) {
    problems.push(problem([...path, RANGE], 'missingField', `${RANGE} is needed: ${RANGE_TEXTS[kind]}.`));
  }
  let follows: GroupId | null | undefined;
  if (kind !== 'square' && value[FOLLOWS] !== undefined) {
    const found = followsIn(value[FOLLOWS], [...path, FOLLOWS], batch);
    if (found !== null && typeof found === 'object') problems.push(found);
    else follows = found;
  }
  const label = labelOf(value, path, !creating);
  if (!label.ok) problems.push(...label.problems);
  if (problems.length > 0 || !label.ok) return { ok: false, problems };
  return {
    ok: true,
    write: {
      ...(node === undefined ? {} : { node }),
      ...(range === undefined ? {} : { range }),
      ...(follows === undefined ? {} : { follows }),
      label: label.write,
    },
  };
}

function placeCreate(kind: PlaceKind): OpHandler<'create'> {
  return {
    validate(op, id, batch) {
      const path = valuePath(op.index);
      const checked = placeWrite(kind, op.value ?? {}, path, batch, true);
      if (!checked.ok) return checked;
      const room = roomProblem(batch, kind, op.index);
      if (room !== null) return refused(room);
      const { node, range = 0, follows, label } = checked.write;
      if (node === undefined) throw new Error('apply_edits: a checked new place has a node');
      claimLabel(batch, { type: kind, kin: kinOf(kind) }, id, label, op.index);
      const spot =
        kind === 'point' ? { kind, hx: node.hx, hy: node.hy } : { kind, hx: node.hx, hy: node.hy, range };
      return {
        ok: true,
        apply(draft) {
          const edit = addPlace(draft.script, spot, undefined);
          if (edit.id !== id) throw new Error(`apply_edits: place ${id} came out as ${edit.id}`);
          draft.script = edit.script;
          follow(draft, id, follows);
          recordThing(draft, edit.parts, { type: kind, id, change: 'created' });
          noteGround(batch, draft, kind, id, node, range);
        },
      };
    },
  };
}

function placePatch(kind: PlaceKind): OpHandler<'patch'> {
  return {
    validate(op, id, batch) {
      const path = valuePath(op.index);
      const checked = placeWrite(kind, op.value, path, batch, false);
      if (!checked.ok) return checked;
      if (Object.keys(op.value).length === 0) {
        return refused(
          problem(path, 'missingField', `A patch of a ${kind} writes ${keysOf(kind).join(', ')}.`),
        );
      }
      const { node, range, follows, label } = checked.write;
      claimLabel(batch, { type: kind, kin: kinOf(kind) }, id, label, op.index);
      // A place of a place type carries that type's id.
      const placeId = id as PointId | AreaId | SquareId;
      return {
        ok: true,
        apply(draft) {
          const before = draft.script;
          const place = rowOf(before, kind, id);
          if (place === undefined || !('hx' in place)) throw new Error(`apply_edits: no ${kind} ${id}`);
          const moved =
            node === undefined && range === undefined
              ? before
              : setPlaceSpot(before, placeId, {
                  hx: node?.hx ?? place.hx,
                  hy: node?.hy ?? place.hy,
                  size: range ?? placeSize(place),
                }).script;
          draft.script = moved;
          const spotted = moved !== before;
          follow(draft, id, follows);
          const same = draft.script === before;
          if (spotted) noteGround(batch, draft, kind, id, node ?? place, range ?? placeSize(place));
          recordThing(draft, same ? [] : ['rules'], {
            type: kind,
            id,
            change: same ? 'unchanged' : 'patched',
          });
        },
      };
    },
  };
}

const isPlace = (row: ThingRow): row is Place => 'hx' in row && 'kind' in row;

function placeHandler(kind: PlaceKind): EntityHandler {
  return thingHandler({
    type: kind,
    target: 'place',
    ids: { prefix: PREFIXES[kind] },
    named: () => ({ target: 'place', kind }),
    view(row) {
      if (!isPlace(row)) return {};
      return {
        [NODE]: `${row.hx},${row.hy}`,
        ...(row.kind === 'point' ? {} : { [RANGE]: row.range }),
        ...(row.kind === 'square' || row.follows === undefined ? {} : { [FOLLOWS]: row.follows }),
        ...(row.label === undefined ? {} : { [LABEL]: row.label }),
      };
    },
    describe(row) {
      if (!isPlace(row)) return kind;
      const range = row.kind === 'point' ? '' : ` range ${row.range}`;
      const follows = row.kind === 'square' || row.follows === undefined ? '' : ` following ${row.follows}`;
      return `${kind}${labelText(row.label)} at ${row.hx},${row.hy}${range}${follows}`;
    },
    create: placeCreate(kind),
    patch: placePatch(kind),
  });
}

/** Points, areas and squares: made at a node of the map, moved, resized and renamed by patch. */
export const POINT_HANDLER = placeHandler('point');
export const AREA_HANDLER = placeHandler('area');
export const SQUARE_HANDLER = placeHandler('square');
