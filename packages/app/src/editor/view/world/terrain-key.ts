import {
  type EditorTerrain,
  type LanePatch,
  TERRAIN_LANES,
  type TerrainLane,
} from '@open-northland/editor/model';

/** Elements per side of the tiles a lane is hashed in, so a patch rehashes only the tiles it touches. */
const TILE_SIDE = 32;
/** Multipliers and rotations of the two independent 32-bit hashes the key is made of. */
const MIX_A = 0x9e3779b1;
const MIX_B = 0x85ebca6b;
const SEED_B = 0xc2b2ae35;
const ROTATE_A = 13;
const ROTATE_B = 17;
const WORD_BITS = 32;
/** The final mix that spreads a 32-bit hash's bits over the whole word. */
const FINAL_MIX = 0x7feb352d;
const FINAL_SHIFT = 15;

const LANE_INDEX = new Map(Object.keys(TERRAIN_LANES).map((lane, at) => [lane as TerrainLane, at]));

const rotate = (word: number, by: number): number => (word << by) | (word >>> (WORD_BITS - by));

function finalMix(word: number): number {
  const mixed = Math.imul(word ^ (word >>> FINAL_SHIFT), FINAL_MIX);
  return mixed ^ (mixed >>> FINAL_SHIFT);
}

/** One tile's two hashes, seeded by its lane and its place, so equal values elsewhere hash apart. */
type TileHash = readonly [number, number];

function hashTile(values: ArrayLike<number>, stride: number, laneIndex: number, tile: number): TileHash {
  const rows = Math.ceil(values.length / stride);
  const tilesAcross = Math.ceil(stride / TILE_SIDE);
  const minX = (tile % tilesAcross) * TILE_SIDE;
  const minY = Math.floor(tile / tilesAcross) * TILE_SIDE;
  const maxX = Math.min(stride, minX + TILE_SIDE);
  const maxY = Math.min(rows, minY + TILE_SIDE);
  let a = Math.imul(laneIndex + 1, MIX_A) ^ tile;
  let b = Math.imul(tile + 1, MIX_B) ^ laneIndex ^ SEED_B;
  for (let y = minY; y < maxY; y++) {
    for (let at = y * stride + minX; at < y * stride + maxX; at++) {
      const value = values[at] ?? 0;
      a = Math.imul(rotate(a ^ value, ROTATE_A), MIX_A);
      b = Math.imul(rotate(b + value, ROTATE_B), MIX_B);
    }
  }
  return [finalMix(a), finalMix(b)];
}

/** The tiles a patch's box touches, by their index in the lane's row-major tile grid. */
function tilesOf({ stride, minX, maxX, minY, maxY }: LanePatch): number[] {
  const tilesAcross = Math.ceil(stride / TILE_SIDE);
  const tiles: number[] = [];
  for (let ty = Math.floor(minY / TILE_SIDE); ty <= Math.floor(maxY / TILE_SIDE); ty++)
    for (let tx = Math.floor(minX / TILE_SIDE); tx <= Math.floor(maxX / TILE_SIDE); tx++)
      tiles.push(ty * tilesAcross + tx);
  return tiles;
}

/**
 * The key of a terrain's lanes, which follows the patches written into them at the cost of the tiles a
 * patch touches: equal for two states of equal lanes. It sums, over every tile a patch reached, the
 * tile's hash now less its hash as the key began, so an untouched tile costs nothing.
 */
export interface TerrainKey {
  /** Notes the tiles `patch` touches as they stand, before it is written. */
  before(patch: LanePatch): void;
  /** Rehashes the tiles `patch` touched, once it is written. */
  after(patch: LanePatch): void;
  /** The key of the lanes as they stand. */
  value(): string;
}

export function createTerrainKey(terrain: EditorTerrain): TerrainKey {
  /** Each touched tile's hash as the key began and now, by lane and tile. */
  const tiles = new Map<TerrainLane, Map<number, { readonly began: TileHash; now: TileHash }>>();
  let sumA = 0;
  let sumB = 0;
  const hashed = (patch: LanePatch, tile: number): TileHash =>
    hashTile(terrain.lanes[patch.lane], patch.stride, LANE_INDEX.get(patch.lane) ?? 0, tile);
  return {
    before(patch) {
      let lane = tiles.get(patch.lane);
      if (lane === undefined) {
        lane = new Map();
        tiles.set(patch.lane, lane);
      }
      for (const tile of tilesOf(patch)) {
        if (lane.has(tile)) continue;
        const began = hashed(patch, tile);
        lane.set(tile, { began, now: began });
      }
    },
    after(patch) {
      const lane = tiles.get(patch.lane);
      for (const tile of tilesOf(patch)) {
        const held = lane?.get(tile);
        if (held === undefined) throw new Error('a terrain key rehashes only the tiles it noted first');
        const now = hashed(patch, tile);
        sumA = (sumA - held.now[0] + now[0]) | 0;
        sumB = (sumB - held.now[1] + now[1]) | 0;
        held.now = now;
      }
    },
    value: () => `${sumA >>> 0}:${sumB >>> 0}`,
  };
}
