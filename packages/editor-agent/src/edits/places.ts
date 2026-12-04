import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import { scopeOf } from '@open-northland/editor/model';
import { addPlace, PLACE_SIZE, type PlaceKind, placeSize, setPlaceSpot } from '@open-northland/editor/rules';
import type { AreaId, Place, PointId, SquareId } from '@open-northland/map-format';
import { z } from 'zod';
import { type Node, NodeArg, nodeOf } from '../reads/args.js';
import { qualifiedId } from '../session/index.js';
import { placeNote } from '../spots/index.js';
import type { Batch } from './batch.js';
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
const PREFIXES: Readonly<Record<PlaceKind, string>> = { point: 'p', area: 'a', square: 'sq' };
const RANGE_TEXTS: Readonly<Record<PlaceKind, string>> = {
  point: '',
  area: 'hexes from the node the area reaches, 0 or more',
  square: 'hexes from the node to each side of the square, 0 or more',
};
const NODE_TEXT = 'a node "hx,hy" of the map, as find_spots and the reads print it';
const Size = z.number().int().min(PLACE_SIZE.min).max(PLACE_SIZE.max);

const keysOf = (kind: PlaceKind): readonly string[] =>
  kind === 'point' ? [NODE, LABEL] : [NODE, RANGE, LABEL];
const keyHint =
  (kind: PlaceKind) =>
  (key: string): string =>
    key === 'kind'
      ? `The op's type is the place's kind; a place keeps its kind. `
      : key === RANGE
        ? `A ${kind} has no range. `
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

/** What a place's value writes: its node, its size and its label, each checked where written. */
interface PlaceWrite {
  readonly node?: Node;
  readonly range?: number;
  readonly label: LabelWrite;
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
  const label = labelOf(value, path, !creating);
  if (!label.ok) problems.push(...label.problems);
  if (problems.length > 0 || !label.ok) return { ok: false, problems };
  return {
    ok: true,
    write: {
      ...(node === undefined ? {} : { node }),
      ...(range === undefined ? {} : { range }),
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
      const { node, range = 0, label } = checked.write;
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
      const { node, range, label } = checked.write;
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
          const same = draft.script === before;
          if (!same) noteGround(batch, draft, kind, id, node ?? place, range ?? placeSize(place));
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
        ...(row.label === undefined ? {} : { [LABEL]: row.label }),
      };
    },
    describe(row) {
      if (!isPlace(row)) return kind;
      const range = row.kind === 'point' ? '' : ` range ${row.range}`;
      return `${kind}${labelText(row.label)} at ${row.hx},${row.hy}${range}`;
    },
    create: placeCreate(kind),
    patch: placePatch(kind),
  });
}

/** Points, areas and squares: made at a node of the map, moved, resized and renamed by patch. */
export const POINT_HANDLER = placeHandler('point');
export const AREA_HANDLER = placeHandler('area');
export const SQUARE_HANDLER = placeHandler('square');
