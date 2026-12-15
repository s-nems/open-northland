import { PathFollow, PathRoute, stopX, stopY } from '../../components/index.js';
import { type Fixed, fx } from '../../core/fixed.js';
import type { Entity, World } from '../../ecs/world.js';
import { type HalfCellNode, insideNodeCore, nodeHxOfPosition, nodeHyOfPosition } from '../../nav/halfcell.js';
import type { NodeId } from '../../nav/terrain/index.js';

/** The ends of a column step, two node rows straight up or down (`pathfinding/straight-steps.ts`): route
 *  stops on a lattice `width` nodes wide. */
export interface ColumnStep {
  readonly width: number;
  readonly from: NodeId;
  readonly to: NodeId;
}

/** The column step {@link readColumnStep} found, valid until its next call. */
const step = { width: 0, from: 0 as NodeId, to: 0 as NodeId };

/** The column step `e` walks now, or undefined on any other leg. Shared and overwritten by the next read
 *  of a mover's node. */
export function liveColumnStep(world: World, e: Entity): Readonly<ColumnStep> | undefined {
  return readColumnStep(world, e) ? step : undefined;
}

/** Whether `e` walks a column step now, its ends written into {@link step}. */
function readColumnStep(world: World, e: Entity): boolean {
  const follow = world.tryGet(e, PathFollow);
  if (follow === undefined) return false;
  const route = world.tryGet(e, PathRoute);
  if (route === undefined) return false;
  return holdColumnStep(route.width, route.nodes[follow.index - 1], route.nodes[follow.index]);
}

/** Whether the leg from stop `from` to stop `to` is a column step, its ends written into {@link step}: the
 *  same column two rows apart. */
function holdColumnStep(width: number, from: NodeId | undefined, to: NodeId | undefined): boolean {
  if (from === undefined || to === undefined || Math.abs(to - from) !== 2 * width) return false;
  step.width = width;
  step.from = from;
  step.to = to;
  return true;
}

/** {@link moverNode}'s result, reused so a per-mover read allocates nothing. */
const read = { hx: 0, hy: 0 };

/**
 * Slots of the last position each mover's node was located at, indexed by entity id modulo their count.
 * The node is a pure function of the position, so a slot answers whenever its position matches, whoever
 * wrote it: a mover read by several indexes in one tick locates once. Authored: a power of two above a
 * late game's walkers.
 */
const NODE_MEMO_SLOTS = 1 << 14;
const NODE_MEMO_MASK = NODE_MEMO_SLOTS - 1;
const memoX = new Float64Array(NODE_MEMO_SLOTS).fill(Number.NaN);
const memoY = new Float64Array(NODE_MEMO_SLOTS);
const memoHx = new Int32Array(NODE_MEMO_SLOTS);
const memoHy = new Int32Array(NODE_MEMO_SLOTS);

/**
 * The half-cell node mover `e` at `p` occupies. On a live column step it is the step's start until the
 * skipped row and its destination past it, whatever push or helm holds the body off the step's line, so a
 * walker never reads a node it passes between. Elsewhere it is {@link nodeHxOfPosition}'s node. Original
 * behavior: a mover's node is its step's start or destination, never another node. The result is shared
 * and overwritten by the next call.
 */
export function moverNode(
  world: World,
  e: Entity,
  p: { readonly x: Fixed; readonly y: Fixed },
): Readonly<HalfCellNode> {
  return locatedMoverNode(e, p, readColumnStep(world, e));
}

/**
 * {@link moverNode} of `e` at `p`, given node `(hx, hy)` that `e` read lately: that node without locating
 * while `e` walks no column step and `p` lies in its core ({@link insideNodeCore}), as an in-node step near
 * the node's centre does. The result is shared like {@link moverNode}'s.
 */
export function moverNodeNear(
  world: World,
  e: Entity,
  p: { readonly x: Fixed; readonly y: Fixed },
  hx: number,
  hy: number,
): Readonly<HalfCellNode> {
  const onColumnStep = readColumnStep(world, e);
  if (!onColumnStep && insideNodeCore(p.x, p.y, hx, hy)) {
    read.hx = hx;
    read.hy = hy;
    return read;
  }
  return locatedMoverNode(e, p, onColumnStep);
}

/**
 * Whether a mover walking the leg from stop `from` to stop `to` (its route's stops before and at its follow
 * index, undefined where it has none, on a lattice `width` nodes wide) reads one {@link moverNode} at `a`
 * and at `b`, read off those stops instead of its components and with no per-entity memo.
 */
export function sameMoverNodeOnLeg(
  a: { readonly x: Fixed; readonly y: Fixed },
  b: { readonly x: Fixed; readonly y: Fixed },
  width: number,
  from: NodeId | undefined,
  to: NodeId | undefined,
): boolean {
  if (holdColumnStep(width, from, to)) return columnStepStopAt(step, a.y) === columnStepStopAt(step, b.y);
  const hx = nodeHxOfPosition(a.x, a.y);
  const hy = nodeHyOfPosition(a.x, a.y);
  return (
    insideNodeCore(b.x, b.y, hx, hy) ||
    (nodeHxOfPosition(b.x, b.y) === hx && nodeHyOfPosition(b.x, b.y) === hy)
  );
}

/** {@link moverNode} after {@link readColumnStep}, its stops in {@link step} when `onColumnStep`. */
function locatedMoverNode(
  e: Entity,
  p: { readonly x: Fixed; readonly y: Fixed },
  onColumnStep: boolean,
): Readonly<HalfCellNode> {
  let x = p.x;
  let y = p.y;
  if (onColumnStep) {
    const stop = columnStepStopAt(step, p.y);
    x = stopX(step.width, stop);
    y = stopY(step.width, stop);
  }
  const slot = e & NODE_MEMO_MASK;
  if (memoX[slot] !== x || memoY[slot] !== y) {
    memoX[slot] = x;
    memoY[slot] = y;
    memoHx[slot] = nodeHxOfPosition(x, y);
    memoHy[slot] = nodeHyOfPosition(x, y);
  }
  read.hx = memoHx[slot] ?? 0;
  read.hy = memoHy[slot] ?? 0;
  return read;
}

/** The stop column step `column` reads at row `y`: its start until the skipped row, its destination past
 *  it. */
export function columnStepStopAt(column: Readonly<ColumnStep>, y: Fixed): NodeId {
  const { width, from, to } = column;
  return Math.abs(fx.sub(y, stopY(width, to))) < Math.abs(fx.sub(y, stopY(width, from))) ? to : from;
}
