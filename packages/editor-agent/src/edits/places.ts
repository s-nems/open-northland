import { HALF_CELLS_PER_CELL, Seat } from '@open-northland/data';
import { scopeOf } from '@open-northland/editor/model';
import {
  addPlace,
  PLACE_SIZE,
  placeSize,
  setPlaceFollows,
  setPlaceSpot,
  setRouteNodes,
  setSeatNode,
} from '@open-northland/editor/rules';
import {
  type AreaId,
  type GroupId,
  isPointOrArea,
  type NodePlace,
  type PointId,
  ROUTE_NODES_MAX,
  ROUTE_NODES_MIN,
  type Route,
  type RouteId,
  type SquareId,
} from '@open-northland/map-format';
import { z } from 'zod';
import { type Node, NodeArg, nodeOf } from '../reads/args.js';
import { perSeatText, routeNodesText } from '../reads/thing-rows.js';
import { qualifiedId } from '../session/index.js';
import { placeNote, routeNodeNote } from '../spots/index.js';
import { type Batch, GROUP_KINDS } from './batch.js';
import { unknownKeys } from './envelope.js';
import type { Draft, EntityHandler, OpHandler, Validation } from './handler.js';
import { type JsonPath, type Problem, problem, sent } from './problems.js';
import {
  claimLabel,
  isPerSeat,
  kinOf,
  LABEL,
  type LabelWrite,
  labelOf,
  labelText,
  PER_SEAT,
  perSeatOf,
  recordThing,
  roomProblem,
  rowOf,
  type ThingRow,
  thingHandler,
  valuePath,
  writePerSeat,
} from './things.js';

/** A place that stands on one node: a point, an area or a square. */
type NodeKind = NodePlace['kind'];

const NODE = 'node';
const NODES = 'nodes';
const RANGE = 'range';
const FOLLOWS = 'follows';
const FOLLOWS_TEXT = 'a group id or the $name of a group this batch creates, or null for a place that stays';
const SEAT_NODES = 'seatNodes';
const SEAT_NODES_TEXT =
  'the nodes the place of some seats stands on, each seat once: [{"seat": 1, "node": "hx,hy"}]; [] or null for none, every seat\'s place on node';
const SEAT_NODES_ALONE = `${SEAT_NODES} stand only beside ${PER_SEAT} true: write "${PER_SEAT}": true with them.`;
const SeatNodeArg = z.strictObject({ seat: Seat, node: z.unknown() });
const PREFIXES: Readonly<Record<NodeKind, string>> = { point: 'p', area: 'a', square: 'sq' };
const ROUTE_PREFIX = 'rt';
const RANGE_TEXTS: Readonly<Record<NodeKind, string>> = {
  point: '',
  area: 'hexes from the node the area reaches, 0 or more',
  square: 'hexes from the node to each side of the square, 0 or more',
};
const NODE_TEXT = 'a node "hx,hy" of the map, as find_spots and the reads print it';
const NODES_TEXT = `a list of ${ROUTE_NODES_MIN} to ${ROUTE_NODES_MAX} nodes "hx,hy" of the map in walking order, as find_spots and the reads print them`;
const Size = z.number().int().min(PLACE_SIZE.min).max(PLACE_SIZE.max);

const KEYS: Readonly<Record<NodeKind | 'route', readonly string[]>> = {
  point: [NODE, FOLLOWS, PER_SEAT, SEAT_NODES, LABEL],
  area: [NODE, RANGE, FOLLOWS, PER_SEAT, SEAT_NODES, LABEL],
  square: [NODE, RANGE, LABEL],
  route: [NODES, LABEL],
};
const keysOf = (kind: NodeKind | 'route'): readonly string[] => KEYS[kind];
const keyHint =
  (kind: NodeKind | 'route') =>
  (key: string): string =>
    key === 'kind'
      ? `The op's type is the place's kind; a place keeps its kind. `
      : key === RANGE
        ? `A ${kind} has no range. `
        : key === FOLLOWS
          ? `A ${kind} follows no group. `
          : key === PER_SEAT || key === SEAT_NODES
            ? `A ${kind} is one place for every seat. `
            : key === NODE && kind === 'route'
              ? `A route leads through ${NODES}, a list in walking order. `
              : key === NODES
                ? `A ${kind} stands on one ${NODE}. `
                : '';

const refused = (...problems: readonly Problem[]): Validation => ({ ok: false, problems });

/** Notes a place written at `node` that stands where nobody may, when the host gives the ground; `seat`
 *  names the seat a node of a place each seat has one of is for. */
function noteGround(
  batch: Batch,
  draft: Draft,
  kind: NodeKind,
  id: string,
  node: Node,
  range: number,
  seat?: Seat,
): void {
  if (batch.placing === null) return;
  const name = qualifiedId(batch.map, batch.scope, id);
  const named = seat === undefined ? name : `${name} of seat ${seat}`;
  const note = placeNote(batch.placing.fit(), named, kind, node, range);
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

/** The node the place of one seat stands on, in a place each seat has one of. */
interface SeatNodeWrite {
  readonly seat: Seat;
  readonly node: Node;
}

/** What a place's value writes: its node, its size, the group it follows, null for none, whether each
 *  seat has one, the whole list of its seats' own nodes, and its label, each checked where written. */
interface PlaceWrite {
  readonly follows?: GroupId | null;
  readonly node?: Node;
  readonly range?: number;
  readonly perSeat?: boolean;
  readonly seatNodes?: readonly SeatNodeWrite[];
  readonly label: LabelWrite;
}

/** The seats' own nodes `written` lists, each seat once and each node on the map; null lists none. */
function seatNodesIn(
  written: unknown,
  path: JsonPath,
  batch: Batch,
):
  | { readonly ok: true; readonly nodes: readonly SeatNodeWrite[] }
  | { readonly ok: false; readonly problems: Problem[] } {
  if (written === null) return { ok: true, nodes: [] };
  if (!Array.isArray(written)) {
    const message = `got ${sent(written)}. ${SEAT_NODES} takes ${SEAT_NODES_TEXT}.`;
    return { ok: false, problems: [problem(path, 'invalidValue', message)] };
  }
  const nodes: SeatNodeWrite[] = [];
  const problems: Problem[] = [];
  for (const [at, entry] of written.entries()) {
    const where = [...path, at];
    const parsed = SeatNodeArg.safeParse(entry);
    if (!parsed.success) {
      const message = `got ${sent(entry)}. ${SEAT_NODES} takes ${SEAT_NODES_TEXT}.`;
      problems.push(problem(where, 'invalidValue', message));
      continue;
    }
    const { seat } = parsed.data;
    const node = nodeIn(parsed.data.node, [...where, NODE], batch);
    if ('code' in node) problems.push(node);
    else if (nodes.some((each) => each.seat === seat))
      problems.push(problem(where, 'invalidValue', `got seat ${seat} again: list each seat once.`));
    else nodes.push({ seat, node });
  }
  return problems.length > 0 ? { ok: false, problems } : { ok: true, nodes };
}

/** Writes in the draft what `write` gives place `id` of its seats: perSeat, then the whole list of its
 *  seats' own nodes. The seats whose node changed, which a ground note may be about. */
function writeSeats(draft: Draft, id: string, write: PlaceWrite): readonly SeatNodeWrite[] {
  writePerSeat(draft, id, write.perSeat);
  const { seatNodes } = write;
  if (seatNodes === undefined) return [];
  const place = draft.script.places.find((each) => each.id === id);
  if (place === undefined || !isPointOrArea(place)) return [];
  const held = place.seatNodes ?? [];
  const set = (seat: Seat, node: Node | null) => {
    draft.script = setSeatNode(draft.script, place.id, seat, node).script;
  };
  for (const { seat } of held) if (!seatNodes.some((each) => each.seat === seat)) set(seat, null);
  for (const { seat, node } of seatNodes) set(seat, node);
  return seatNodes.filter(
    ({ seat, node }) =>
      !held.some((each) => each.seat === seat && each.hx === node.hx && each.hy === node.hy),
  );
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

/** The place `value` writes, every key checked; `perSeatHeld` says whether the place a patch writes over
 *  is one for every seat. */
function placeWrite(
  kind: NodeKind,
  value: Readonly<Record<string, unknown>>,
  path: JsonPath,
  batch: Batch,
  creating: boolean,
  perSeatHeld: boolean,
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
  let perSeat: boolean | undefined;
  let seatNodes: readonly SeatNodeWrite[] | undefined;
  if (kind !== 'square') {
    const flag = perSeatOf(value, path);
    if (flag.ok) perSeat = flag.perSeat;
    else problems.push(flag.problem);
    if (value[SEAT_NODES] !== undefined) {
      const at = [...path, SEAT_NODES];
      const found = seatNodesIn(value[SEAT_NODES], at, batch);
      if (!found.ok) problems.push(...found.problems);
      else if (found.nodes.length > 0 && !(perSeat ?? perSeatHeld))
        problems.push(problem(at, 'invalidValue', SEAT_NODES_ALONE));
      else seatNodes = found.nodes;
    }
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
      ...(perSeat === undefined ? {} : { perSeat }),
      ...(seatNodes === undefined ? {} : { seatNodes }),
      label: label.write,
    },
  };
}

function placeCreate(kind: NodeKind): OpHandler<'create'> {
  return {
    validate(op, id, batch) {
      const path = valuePath(op.index);
      const checked = placeWrite(kind, op.value ?? {}, path, batch, true, false);
      if (!checked.ok) return checked;
      const room = roomProblem(batch, kind, op.index);
      if (room !== null) return refused(room);
      const { write } = checked;
      const { node, range = 0, follows, label } = write;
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
          const seats = writeSeats(draft, id, write);
          recordThing(draft, edit.parts, { type: kind, id, change: 'created' });
          noteGround(batch, draft, kind, id, node, range);
          for (const each of seats) noteGround(batch, draft, kind, id, each.node, range, each.seat);
        },
      };
    },
  };
}

function placePatch(kind: NodeKind): OpHandler<'patch'> {
  return {
    validate(op, id, batch) {
      const path = valuePath(op.index);
      const held = isPerSeat(rowOf(batch.documents.script, kind, id));
      const checked = placeWrite(kind, op.value, path, batch, false, held);
      if (!checked.ok) return checked;
      if (Object.keys(op.value).length === 0) {
        return refused(
          problem(path, 'missingField', `A patch of a ${kind} writes ${keysOf(kind).join(', ')}.`),
        );
      }
      const { write } = checked;
      const { node, range, follows, label } = write;
      claimLabel(batch, { type: kind, kin: kinOf(kind) }, id, label, op.index);
      // A place of a place type carries that type's id.
      const placeId = id as PointId | AreaId | SquareId;
      return {
        ok: true,
        apply(draft) {
          const before = draft.script;
          const place = rowOf(before, kind, id);
          if (place === undefined || !isNodePlace(place)) throw new Error(`apply_edits: no ${kind} ${id}`);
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
          const seats = writeSeats(draft, id, write);
          const same = draft.script === before;
          const size = range ?? placeSize(place);
          if (spotted) noteGround(batch, draft, kind, id, node ?? place, size);
          for (const each of seats) noteGround(batch, draft, kind, id, each.node, size, each.seat);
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

const isNodePlace = (row: ThingRow): row is NodePlace => 'hx' in row && 'kind' in row;
const isRoute = (row: ThingRow): row is Route => 'kind' in row && row.kind === 'route';

function placeHandler(kind: NodeKind): EntityHandler {
  return thingHandler({
    type: kind,
    target: 'place',
    ids: { prefix: PREFIXES[kind] },
    named: () => ({ target: 'place', kind }),
    view(row) {
      if (!isNodePlace(row)) return {};
      return {
        [NODE]: `${row.hx},${row.hy}`,
        ...(row.kind === 'point' ? {} : { [RANGE]: row.range }),
        ...(row.kind === 'square' || row.follows === undefined ? {} : { [FOLLOWS]: row.follows }),
        ...(row.kind === 'square' || row.perSeat === undefined ? {} : { [PER_SEAT]: row.perSeat }),
        ...(row.kind === 'square' || row.seatNodes === undefined
          ? {}
          : { [SEAT_NODES]: row.seatNodes.map(({ seat, hx, hy }) => ({ seat, [NODE]: `${hx},${hy}` })) }),
        ...(row.label === undefined ? {} : { [LABEL]: row.label }),
      };
    },
    describe(row) {
      if (!isNodePlace(row)) return kind;
      const range = row.kind === 'point' ? '' : ` range ${row.range}`;
      const follows = row.kind === 'square' || row.follows === undefined ? '' : ` following ${row.follows}`;
      return `${kind}${labelText(row.label)} at ${row.hx},${row.hy}${range}${follows}${perSeatText(row)}`;
    },
    create: placeCreate(kind),
    patch: placePatch(kind),
  });
}

/** Points, areas and squares: made at a node of the map, moved, resized and renamed by patch; a point
 *  or an area made one for every seat, some seats' own on nodes of their own. */
export const POINT_HANDLER = placeHandler('point');
export const AREA_HANDLER = placeHandler('area');
export const SQUARE_HANDLER = placeHandler('square');

/** The nodes `written` lists for a route, each on the map and as many as a route takes; or why not. */
function routeNodesIn(
  written: unknown,
  path: JsonPath,
  batch: Batch,
):
  | { readonly ok: true; readonly nodes: readonly Node[] }
  | { readonly ok: false; readonly problems: Problem[] } {
  if (!Array.isArray(written)) {
    const message = `got ${sent(written)}. ${NODES} takes ${NODES_TEXT}.`;
    return { ok: false, problems: [problem(path, 'invalidValue', message)] };
  }
  const problems: Problem[] = [];
  if (written.length < ROUTE_NODES_MIN || written.length > ROUTE_NODES_MAX)
    problems.push(
      problem(path, 'invalidValue', `got ${written.length} nodes. ${NODES} takes ${NODES_TEXT}.`),
    );
  const nodes: Node[] = [];
  for (const [at, entry] of written.entries()) {
    const node = nodeIn(entry, [...path, at], batch);
    if ('code' in node) problems.push(node);
    else nodes.push(node);
  }
  return problems.length > 0 ? { ok: false, problems } : { ok: true, nodes };
}

/** What a route's value writes: the whole list of its nodes, and its label. */
interface RouteWrite {
  readonly nodes?: readonly Node[];
  readonly label: LabelWrite;
}

/** The route `value` writes, every key checked. */
function routeWrite(
  value: Readonly<Record<string, unknown>>,
  path: JsonPath,
  batch: Batch,
  creating: boolean,
): { readonly ok: true; readonly write: RouteWrite } | { readonly ok: false; readonly problems: Problem[] } {
  const problems = unknownKeys(value, keysOf('route'), path, keyHint('route'));
  let nodes: readonly Node[] | undefined;
  if (value[NODES] !== undefined) {
    const found = routeNodesIn(value[NODES], [...path, NODES], batch);
    if (found.ok) nodes = found.nodes;
    else problems.push(...found.problems);
  } else if (creating)
    problems.push(problem([...path, NODES], 'missingField', `${NODES} is needed: ${NODES_TEXT}.`));
  const label = labelOf(value, path, !creating);
  if (!label.ok) problems.push(...label.problems);
  if (problems.length > 0 || !label.ok) return { ok: false, problems };
  return { ok: true, write: { ...(nodes === undefined ? {} : { nodes }), label: label.write } };
}

/** Notes each of `nodes`, written as route `id`'s, that stands where nobody may, when the host gives the
 *  ground; `held` the nodes the route stood on before, which earn no note again. */
function noteRoute(
  batch: Batch,
  draft: Draft,
  id: string,
  nodes: readonly Node[],
  held: readonly Node[] = [],
): void {
  if (batch.placing === null) return;
  const name = qualifiedId(batch.map, batch.scope, id);
  const fit = batch.placing.fit();
  for (const [index, node] of nodes.entries()) {
    if (held.some((each) => each.hx === node.hx && each.hy === node.hy)) continue;
    const note = routeNodeNote(fit, name, index, node);
    if (note !== null) draft.notes.push(note);
  }
}

const sameNodes = (a: readonly Node[], b: readonly Node[]): boolean =>
  a.length === b.length && a.every((node, at) => node.hx === b[at]?.hx && node.hy === b[at]?.hy);

const routeCreate: OpHandler<'create'> = {
  validate(op, id, batch) {
    const path = valuePath(op.index);
    const checked = routeWrite(op.value ?? {}, path, batch, true);
    if (!checked.ok) return checked;
    const room = roomProblem(batch, 'route', op.index);
    if (room !== null) return refused(room);
    const { nodes, label } = checked.write;
    if (nodes === undefined) throw new Error('apply_edits: a checked new route has nodes');
    claimLabel(batch, { type: 'route', kin: kinOf('route') }, id, label, op.index);
    return {
      ok: true,
      apply(draft) {
        const route = { kind: 'route', nodes: nodes.map(({ hx, hy }) => ({ hx, hy })) } as const;
        const edit = addPlace(draft.script, route, undefined);
        if (edit.id !== id) throw new Error(`apply_edits: route ${id} came out as ${edit.id}`);
        draft.script = edit.script;
        recordThing(draft, edit.parts, { type: 'route', id, change: 'created' });
        noteRoute(batch, draft, id, nodes);
      },
    };
  },
};

const routePatch: OpHandler<'patch'> = {
  validate(op, id, batch) {
    const path = valuePath(op.index);
    const checked = routeWrite(op.value, path, batch, false);
    if (!checked.ok) return checked;
    if (Object.keys(op.value).length === 0)
      return refused(
        problem(path, 'missingField', `A patch of a route writes ${keysOf('route').join(', ')}.`),
      );
    const { nodes, label } = checked.write;
    claimLabel(batch, { type: 'route', kin: kinOf('route') }, id, label, op.index);
    // A place of type route carries a route id.
    const routeId = id as RouteId;
    return {
      ok: true,
      apply(draft) {
        const before = draft.script;
        const route = rowOf(before, 'route', id);
        if (route === undefined || !isRoute(route)) throw new Error(`apply_edits: no route ${id}`);
        if (nodes !== undefined && !sameNodes(nodes, route.nodes)) {
          const edit = setRouteNodes(before, routeId, nodes);
          if (edit.refused !== null)
            throw new Error(`apply_edits: route ${id} refused its nodes: ${edit.refused}`);
          draft.script = edit.script;
          noteRoute(batch, draft, id, nodes, route.nodes);
        }
        const same = draft.script === before;
        recordThing(draft, same ? [] : ['rules'], {
          type: 'route',
          id,
          change: same ? 'unchanged' : 'patched',
        });
      },
    };
  },
};

/** Routes: made through nodes of the map in walking order, redrawn whole and renamed by patch. */
export const ROUTE_HANDLER = thingHandler({
  type: 'route',
  target: 'place',
  ids: { prefix: ROUTE_PREFIX },
  named: () => ({ target: 'place', kind: 'route' }),
  view(row) {
    if (!isRoute(row)) return {};
    return {
      [NODES]: row.nodes.map(({ hx, hy }) => `${hx},${hy}`),
      ...(row.label === undefined ? {} : { [LABEL]: row.label }),
    };
  },
  describe(row) {
    if (!isRoute(row)) return 'route';
    return `route${labelText(row.label)} through ${routeNodesText(row.nodes)}`;
  },
  create: routeCreate,
  patch: routePatch,
});
