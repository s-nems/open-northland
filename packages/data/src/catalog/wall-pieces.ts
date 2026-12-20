/** The two ground lines a stone wall piece runs along: `h` falls to the east, `v` rises to the east. */
export type WallLine = 'h' | 'v';

/**
 * Where a wall piece ends and the next one joins it. `q` counts quarter nodes east of the piece's anchor
 * in the even-row frame and `r` half rows south of it, so a point between two nodes has whole coordinates.
 * `toward` is the way along `line` the wall runs on from here: 1 east, -1 west.
 */
export interface WallJoint {
  readonly q: number;
  readonly r: number;
  readonly line: WallLine;
  readonly toward: 1 | -1;
}

export type WallPieceShape = 'straight' | 'corner' | 'gate';

export interface WallPiece {
  /** The `EditName` of the piece's landscape record; a gate's is its closed state. */
  readonly name: string;
  readonly shape: WallPieceShape;
  readonly joints: readonly WallJoint[];
}

/**
 * One piece along each line, in quarter nodes and half rows. Measured on the data pack's maps: every pair
 * of neighbouring `basic_wall_h` records lies 5.5 nodes east and 3 rows south, every `basic_wall_v` pair
 * 3.5 nodes east and 5 rows north. A straight piece ends half a step either side of its anchor.
 */
const H_HALF = { q: 11, r: 3 } as const;
const V_HALF = { q: 7, r: -5 } as const;

const straight = (line: WallLine): WallJoint[] => {
  const half = line === 'h' ? H_HALF : V_HALF;
  return [
    { q: -half.q, r: -half.r, line, toward: -1 },
    { q: half.q, r: half.r, line, toward: 1 },
  ];
};

/**
 * The stone wall kit, in the order the build tool steps through it. Each corner's joints are measured on
 * the same maps as the offsets at which a `cross_wall` record meets the straight walls of both lines.
 */
export const STONE_WALL_PIECES: readonly WallPiece[] = [
  { name: 'stone_wall_h', shape: 'straight', joints: straight('h') },
  { name: 'stone_wall_v', shape: 'straight', joints: straight('v') },
  {
    name: 'stone_wall_corner_01',
    shape: 'corner',
    joints: [
      { q: -9, r: -1, line: 'h', toward: -1 },
      { q: 9, r: -3, line: 'v', toward: 1 },
    ],
  },
  {
    name: 'stone_wall_corner_02',
    shape: 'corner',
    joints: [
      { q: 7, r: 3, line: 'h', toward: 1 },
      { q: 3, r: -5, line: 'v', toward: 1 },
    ],
  },
  {
    name: 'stone_wall_corner_03',
    shape: 'corner',
    joints: [
      { q: 9, r: 1, line: 'h', toward: 1 },
      { q: -9, r: 3, line: 'v', toward: -1 },
    ],
  },
  {
    name: 'stone_wall_corner_04',
    shape: 'corner',
    joints: [
      { q: -7, r: -3, line: 'h', toward: -1 },
      { q: -3, r: 5, line: 'v', toward: -1 },
    ],
  },
  { name: 'stone_gate_h', shape: 'gate', joints: straight('h') },
  { name: 'stone_gate_v', shape: 'gate', joints: straight('v') },
];

/** A node's place in joint units: quarter nodes east, half rows south. Odd rows sit half a node east. */
export function wallJointOrigin(hx: number, hy: number): { q: number; r: number } {
  return { q: 4 * hx + 2 * (hy & 1), r: 2 * hy };
}

/** The node whose joint origin is `(q, r)`, or undefined when no node lies there. */
export function nodeOfWallJointOrigin(q: number, r: number): { hx: number; hy: number } | undefined {
  if ((r & 1) !== 0) return undefined;
  const hy = r / 2;
  const east = q - 2 * (hy & 1);
  return east % 4 === 0 ? { hx: east / 4, hy } : undefined;
}

/**
 * The anchor a piece with joint `own` takes to meet joint `other` of a piece anchored at `(hx, hy)`;
 * undefined when the two do not face each other or the meeting anchor is no node.
 */
export function joinedAnchor(
  hx: number,
  hy: number,
  other: WallJoint,
  own: WallJoint,
): { hx: number; hy: number } | undefined {
  if (other.line !== own.line || other.toward === own.toward) return undefined;
  const from = wallJointOrigin(hx, hy);
  return nodeOfWallJointOrigin(from.q + other.q - own.q, from.r + other.r - own.r);
}
