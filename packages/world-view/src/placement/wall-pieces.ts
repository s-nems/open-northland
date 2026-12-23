import { joinedAnchor, nodeOfWallJointOrigin, type WallJoint, wallJointOrigin } from '@open-northland/data';
import { TILE_HALF_H, TILE_HALF_W } from '@open-northland/render';

/** A piece the wall tool can hold: one record of the kit, a gate as its closed state. */
export interface KitPiece {
  readonly gfxIndex: number;
  readonly joints: readonly WallJoint[];
  readonly shape: 'straight' | 'corner' | 'gate';
}

/** A piece standing or ordered on the map, by its anchor node. */
export interface LaidPiece {
  readonly col: number;
  readonly row: number;
  readonly joints: readonly WallJoint[];
}

/** An end of a laid piece no other piece continues, at its place in joint units. */
export interface OpenJoint {
  readonly piece: LaidPiece;
  readonly joint: WallJoint;
  readonly q: number;
  readonly r: number;
}

/** One piece of a plan, by its kit index and anchor node. */
export interface PlannedPiece {
  readonly index: number;
  readonly piece: KitPiece;
  readonly col: number;
  readonly row: number;
}

/**
 * Where the held piece would be laid: on its own at the cursor, or meeting `joint`. Where the held piece
 * would end beside another open end of the wall without meeting it, `closing` lists the pieces that run
 * from `joint` into that end instead, the first in this plan's own fields.
 */
export interface PiecePlan extends PlannedPiece {
  readonly joint: OpenJoint | null;
  readonly closing?: readonly PlannedPiece[];
}

/** Joint units per half-cell node along a row, and per map row down: a joint counts quarter nodes and
 *  half rows of the half-cell lattice, which has two rows to a map row. */
export const JOINT_UNITS = 4;
/** World px of one joint unit along a row and down. */
const Q_PX = TILE_HALF_W / JOINT_UNITS;
const R_PX = TILE_HALF_H / JOINT_UNITS;

/**
 * How far from the cursor, in world px (screen px at full zoom), an open end still takes the held piece.
 * A little over the longest piece (about 195 px), so the cursor may rest anywhere over the place the next piece
 * will take, and the piece after a laid one hangs on its far end while the cursor still rests on the click.
 */
export const JOINT_SNAP_PX = 220;

/** How near, in world px, the held piece's far end may come to another open end before the tool closes
 *  the wall into that end instead. Two corners shift a line 166 px off the straight pieces' steps, so a
 *  ring with one such shift leaves its last end that far from its first. */
export const CLOSE_PX = 180;

/** The longest run of pieces the tool lays to close a wall in one click. Two corners shift a line by
 *  less than a piece, so closing a ring with an odd shift takes a second shift and a piece or two. */
export const MAX_CLOSING_PIECES = 5;

/** How near, in world px, the anchors of two pieces that do not join may stand: closer, their pictures
 *  cross. Tuned by eye against the kit, whose joined anchors stand at least 70 px apart. */
const CROWDED_PX = 50;

const jointKey = (q: number, r: number, joint: WallJoint, toward: 1 | -1): string =>
  `${q},${r},${joint.line},${toward}`;

/** The ends of `laid` no other laid piece continues. */
export function openJoints(laid: readonly LaidPiece[]): OpenJoint[] {
  const all: OpenJoint[] = [];
  const taken = new Set<string>();
  for (const piece of laid) {
    const origin = wallJointOrigin(piece.col, piece.row);
    for (const joint of piece.joints) {
      const q = origin.q + joint.q;
      const r = origin.r + joint.r;
      all.push({ piece, joint, q, r });
      taken.add(jointKey(q, r, joint, joint.toward));
    }
  }
  return all.filter(({ q, r, joint }) => !taken.has(jointKey(q, r, joint, joint.toward === 1 ? -1 : 1)));
}

/** The open end nearest the cursor node on screen within {@link JOINT_SNAP_PX}; the first of equals. */
export function nearestOpenJoint(open: readonly OpenJoint[], col: number, row: number): OpenJoint | null {
  const cursor = wallJointOrigin(col, row);
  let best: OpenJoint | null = null;
  let bestSq = JOINT_SNAP_PX * JOINT_SNAP_PX;
  for (const candidate of open) {
    const dx = (candidate.q - cursor.q) * Q_PX;
    const dy = (candidate.r - cursor.r) * R_PX;
    const sq = dx * dx + dy * dy;
    if (sq < bestSq) {
      best = candidate;
      bestSq = sq;
    }
  }
  return best;
}

const pxSq = (dq: number, dr: number): number => {
  const dx = dq * Q_PX;
  const dy = dr * R_PX;
  return dx * dx + dy * dy;
};

/** An end a run of pieces leaves open, in joint units. */
interface RunEnd {
  readonly q: number;
  readonly r: number;
  readonly line: WallJoint['line'];
  readonly toward: 1 | -1;
}

/** Each kit piece that meets `end`, at its anchor, with the end it leaves open: gates left out, or only
 *  the piece `only` when given, a gate included. */
function stepsFrom(
  kit: readonly KitPiece[],
  end: RunEnd,
  only?: number,
): { placed: PlannedPiece; next: RunEnd }[] {
  const steps: { placed: PlannedPiece; next: RunEnd }[] = [];
  kit.forEach((piece, index) => {
    if (only === undefined ? piece.shape === 'gate' : index !== only) return;
    for (const own of piece.joints) {
      if (own.line !== end.line || own.toward === end.toward) continue;
      const node = nodeOfWallJointOrigin(end.q - own.q, end.r - own.r);
      if (node === undefined) continue;
      const origin = wallJointOrigin(node.hx, node.hy);
      for (const other of piece.joints) {
        if (other === own) continue;
        steps.push({
          placed: { index, piece, col: node.hx, row: node.hy },
          next: { q: origin.q + other.q, r: origin.r + other.r, line: other.line, toward: other.toward },
        });
      }
    }
  });
  return steps;
}

/**
 * The shortest run of kit pieces, gates left out after its first, from open end `from` into open end `to`,
 * none crowding a laid piece or another of the run; with `lead`, a run that starts with that piece. Null
 * when none of {@link MAX_CLOSING_PIECES} or fewer does.
 */
export function closingRun(
  kit: readonly KitPiece[],
  laid: readonly LaidPiece[],
  from: OpenJoint,
  to: OpenJoint,
  lead?: number,
): PlannedPiece[] | null {
  // Only a piece within a run's reach of `from` can crowd one of the run.
  const reachSq = (MAX_CLOSING_PIECES * JOINT_SNAP_PX + CROWDED_PX) ** 2;
  const anchors: { q: number; r: number }[] = [];
  for (const piece of laid) {
    const at = wallJointOrigin(piece.col, piece.row);
    if (pxSq(at.q - from.q, at.r - from.r) < reachSq) anchors.push(at);
  }
  const crowds = (placed: PlannedPiece, run: readonly PlannedPiece[]): boolean => {
    const at = wallJointOrigin(placed.col, placed.row);
    const near = (other: { q: number; r: number }) => pxSq(other.q - at.q, other.r - at.r) < CROWDED_PX ** 2;
    return anchors.some(near) || run.some((piece) => near(wallJointOrigin(piece.col, piece.row)));
  };
  const closes = (end: RunEnd): boolean =>
    end.q === to.q && end.r === to.r && end.line === to.joint.line && end.toward !== to.joint.toward;
  let runs: { end: RunEnd; run: PlannedPiece[] }[] = [
    { end: { q: from.q, r: from.r, line: from.joint.line, toward: from.joint.toward }, run: [] },
  ];
  const seen = new Set<string>();
  for (let length = 1; length <= MAX_CLOSING_PIECES; length++) {
    const longer: typeof runs = [];
    for (const { end, run } of runs) {
      for (const { placed, next } of stepsFrom(kit, end, length === 1 ? lead : undefined)) {
        if (crowds(placed, run)) continue;
        const extended = [...run, placed];
        if (closes(next)) return extended;
        const key = `${next.q},${next.r},${next.line},${next.toward}`;
        if (seen.has(key)) continue;
        seen.add(key);
        longer.push({ end: next, run: extended });
      }
    }
    runs = longer;
  }
  return null;
}

/** The kit pieces that continue the wall from `joint`, in kit order, as indexes into `kit`. */
export function fittingPieces(kit: readonly KitPiece[], joint: WallJoint): number[] {
  return kit.flatMap((piece, index) =>
    piece.joints.some((own) => own.line === joint.line && own.toward !== joint.toward) ? [index] : [],
  );
}

/** How {@link planPiece} places: `free` on the cursor's node whatever the ends; `close` into a near end,
 *  judged against the pieces `laid`. */
export interface PlanOptions {
  readonly free?: boolean;
  readonly close?: boolean;
  readonly laid?: readonly LaidPiece[];
}

/**
 * Where the piece held as `held` goes with the cursor on `(col, row)`. Near an open end it meets that
 * end: the held piece when it fits there, else the first that does, which is the straight piece of the
 * end's line. With `close`, when that piece would end beside another open end without meeting it, the plan
 * closes the wall into that end ({@link PiecePlan}). Away from every end, or `free`, it lies on the
 * cursor's node.
 */
export function planPiece(
  kit: readonly KitPiece[],
  held: number,
  open: readonly OpenJoint[],
  col: number,
  row: number,
  { free = false, close = true, laid = [] }: PlanOptions = {},
): PiecePlan | null {
  const own = kit[held];
  if (own === undefined) return null;
  const joint = free ? null : nearestOpenJoint(open, col, row);
  if (joint !== null) {
    const fits = fittingPieces(kit, joint.joint);
    const index = fits.includes(held) ? held : fits[0];
    const piece = index === undefined ? undefined : kit[index];
    const meets = piece?.joints.find((j) => j.line === joint.joint.line && j.toward !== joint.joint.toward);
    const anchor =
      meets === undefined ? undefined : joinedAnchor(joint.piece.col, joint.piece.row, joint.joint, meets);
    if (index !== undefined && piece !== undefined && anchor !== undefined && meets !== undefined) {
      const plan = { index, piece, col: anchor.hx, row: anchor.hy, joint };
      return (close ? closedInto(kit, laid, open, plan, meets) : undefined) ?? plan;
    }
  }
  return { index: held, piece: own, col, row, joint: null };
}

/**
 * `plan` turned to close the wall when its piece would end within {@link CLOSE_PX} of an open end of
 * another piece without meeting it: the run into that end; undefined when it ends clear of every such
 * end, meets one, or no short run closes it.
 */
function closedInto(
  kit: readonly KitPiece[],
  laid: readonly LaidPiece[],
  open: readonly OpenJoint[],
  plan: PiecePlan & { readonly joint: OpenJoint },
  meets: WallJoint,
): PiecePlan | undefined {
  const origin = wallJointOrigin(plan.col, plan.row);
  let nearest: OpenJoint | undefined;
  let nearestSq = CLOSE_PX * CLOSE_PX;
  for (const far of plan.piece.joints) {
    if (far === meets) continue;
    const q = origin.q + far.q;
    const r = origin.r + far.r;
    for (const end of open) {
      if (end.piece === plan.joint.piece) continue;
      if (end.q === q && end.r === r && end.joint.line === far.line && end.joint.toward !== far.toward)
        return undefined;
      const sq = pxSq(end.q - q, end.r - r);
      if (sq < nearestSq) {
        nearest = end;
        nearestSq = sq;
      }
    }
  }
  if (nearest === undefined) return undefined;
  // The held piece leads the run when one starting with it closes the wall.
  const run =
    closingRun(kit, laid, plan.joint, nearest, plan.index) ?? closingRun(kit, laid, plan.joint, nearest);
  const first = run?.[0];
  return run === null || first === undefined ? undefined : { ...first, joint: plan.joint, closing: run };
}

/** The piece the rotate key turns `current` into: the next that fits `joint`, or the next of the kit. */
export function nextPiece(kit: readonly KitPiece[], current: number, joint: WallJoint | null): number {
  const offered = joint === null ? kit.map((_, index) => index) : fittingPieces(kit, joint);
  if (offered.length === 0) return current;
  const at = offered.indexOf(current);
  return offered[(at + 1) % offered.length] ?? current;
}

/** The piece held after `placed` is laid: a wall runs straight on after a corner or a gate. */
export function pieceAfter(kit: readonly KitPiece[], placed: number): number {
  if (kit[placed]?.shape === 'straight') return placed;
  const straight = kit.findIndex((piece) => piece.shape === 'straight');
  return straight < 0 ? placed : straight;
}
