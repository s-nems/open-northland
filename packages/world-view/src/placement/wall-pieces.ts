import { joinedAnchor, type WallJoint, wallJointOrigin } from '@open-northland/data';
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

/** Where the held piece would be laid: on its own at the cursor, or meeting `joint`. */
export interface PiecePlan {
  readonly index: number;
  readonly piece: KitPiece;
  readonly col: number;
  readonly row: number;
  readonly joint: OpenJoint | null;
}

/** Joint units per half-cell node along a row, and per map row down: a joint counts quarter nodes and
 *  half rows of the half-cell lattice, which has two rows to a map row. */
const JOINT_UNITS = 4;
/** World px of one joint unit along a row and down. */
const Q_PX = TILE_HALF_W / JOINT_UNITS;
const R_PX = TILE_HALF_H / JOINT_UNITS;

/**
 * How far from the cursor, in world px (screen px at full zoom), an open end still takes the held piece.
 * A little over the longest piece (187 px), so the cursor may rest anywhere over the place the next piece
 * will take, and the piece after a laid one hangs on its far end while the cursor still rests on the click.
 */
export const JOINT_SNAP_PX = 220;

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

/** The kit pieces that continue the wall from `joint`, in kit order, as indexes into `kit`. */
export function fittingPieces(kit: readonly KitPiece[], joint: WallJoint): number[] {
  return kit.flatMap((piece, index) =>
    piece.joints.some((own) => own.line === joint.line && own.toward !== joint.toward) ? [index] : [],
  );
}

/**
 * Where the piece held as `held` goes with the cursor on `(col, row)`. Near an open end it meets that
 * end: the held piece when it fits there, else the first that does, which is the straight piece of the
 * end's line. Away from every end, or with `free`, it lies on the cursor's node.
 */
export function planPiece(
  kit: readonly KitPiece[],
  held: number,
  open: readonly OpenJoint[],
  col: number,
  row: number,
  free = false,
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
    if (index !== undefined && piece !== undefined && anchor !== undefined) {
      return { index, piece, col: anchor.hx, row: anchor.hy, joint };
    }
  }
  return { index: held, piece: own, col, row, joint: null };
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
