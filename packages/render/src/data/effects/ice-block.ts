import { clamp01 } from '../math.js';
import { type IceCrack, type IceCrystal, type IceFacet, type IcePainting, paintIce } from './ice-crystal.js';
import { frac } from './random.js';

/**
 * The block of ice round a body frozen solid and the pieces it breaks into, an Open Northland addition.
 * A few procedural blocks serve every body, stretched to the one they hold: a cut block with spikes
 * grown out of its foot and its top. Extents in world px at zoom 1 and times in sim ticks, all tuned
 * by eye.
 */

export const ICE_FRAME_W = 96;
export const ICE_FRAME_H = 128;
/** The blocks in the atlas, side by side. */
export const ICE_BLOCK_VARIANTS = 3;
const RGBA = 4;
const BLOCK_SEEDS = [0x51ce, 0x2b7f3, 0x90d15] as const;
const TURN = Math.PI * 2;

/** The block proper: its centre and half extents in shares of the frame, and its cuts. */
const BLOCK_CENTRE_Y = 0.55;
const BLOCK_HALF_W = 0.36;
const BLOCK_HALF_H = 0.43;
const BLOCK_CUTS = 9;
const BLOCK_CAP = 9;
/** A cut facing the ground gives way to the flat foot the block stands on. */
const FOOT_FACING = 0.75;
const FOOT_Y = 0.985;
const FOOT_SLOPE = 2.4;
/** A spike at the foot stands prouder than the block, so its cut faces show against it; one grown out
 *  of the block lies under its front face and shows only past its outline. */
const FOOT_SPIKE_CAP = BLOCK_CAP + 2;
const GROWN_SPIKE_CAP = BLOCK_CAP - 2;
const FRAME_MARGIN_PX = 3;
const BLOCK_RIME = 0.3;

function cut(angle: number, reach: number, slope: number): IceFacet {
  return { nx: Math.cos(angle), ny: Math.sin(angle), reach, slope };
}

interface SpikeShape {
  readonly rootX: number;
  readonly rootY: number;
  /** Radians off upright, positive to the right. */
  readonly lean: number;
  readonly length: number;
  readonly halfWidth: number;
  /** The frame row the spike stands on, or undefined for one grown out of the block. */
  readonly floorY?: number;
  /** How much steeper than a common spike's its long faces climb. */
  readonly steep?: number;
}

/** A tapering spike: two long faces meeting at its tip, a slanted cut off that tip, and its foot. */
function spike(shape: SpikeShape, seed: number, key: number): IceCrystal {
  const up = shape.lean - Math.PI / 2;
  const taper = Math.atan2(shape.halfWidth, shape.length);
  const reach = shape.halfWidth * Math.cos(taper);
  const side = Math.PI / 2 - taper;
  const steep = shape.steep ?? 1;
  const facets = [
    cut(up + side, reach, steep * (0.8 + frac(seed, key) * 0.9)),
    cut(up - side, reach, steep * (0.8 + frac(seed, key + 1) * 0.9)),
    cut(up + (frac(seed, key + 2) - 0.5) * 1.5, shape.length * 0.8, 1.5),
    shape.floorY === undefined
      ? cut(up + Math.PI, 2, FOOT_SLOPE)
      : cut(Math.PI / 2, shape.floorY - shape.rootY, FOOT_SLOPE),
  ];
  const cap = shape.floorY === undefined ? GROWN_SPIKE_CAP : FOOT_SPIKE_CAP;
  return { cx: shape.rootX, cy: shape.rootY, cap, facets };
}

/** A spike at the block's foot, `side` -1 left or 1 right, leaning out no further than the frame. */
function footSpike(side: number, seed: number, key: number): IceCrystal {
  const fromEdge = ICE_FRAME_W * (0.17 + frac(seed, key) * 0.06);
  const length = ICE_FRAME_H * (0.18 + frac(seed, key + 1) * 0.3);
  const halfWidth = Math.min(ICE_FRAME_W * (0.08 + frac(seed, key + 2) * 0.04), fromEdge - FRAME_MARGIN_PX);
  const lean = Math.min(0.15 + frac(seed, key + 3) * 0.3, Math.asin((fromEdge - FRAME_MARGIN_PX) / length));
  const rootX = side < 0 ? fromEdge : ICE_FRAME_W - fromEdge;
  const floorY = ICE_FRAME_H * FOOT_Y;
  return spike({ rootX, rootY: floorY - 4, lean: side * lean, length, halfWidth, floorY }, seed, key + 4);
}

const FRONT_SPIKE_STEEP = 2;

/** A short spike before the block's foot, over the body's shins. */
function frontSpike(seed: number, key: number): IceCrystal {
  const floorY = ICE_FRAME_H * FOOT_Y;
  return spike(
    {
      rootX: ICE_FRAME_W * (0.34 + frac(seed, key) * 0.32),
      rootY: floorY - 4,
      lean: (frac(seed, key + 1) - 0.5) * 0.7,
      length: ICE_FRAME_H * (0.13 + frac(seed, key + 2) * 0.09),
      halfWidth: ICE_FRAME_W * (0.07 + frac(seed, key + 3) * 0.04),
      floorY,
      steep: FRONT_SPIKE_STEEP,
    },
    seed,
    key + 4,
  );
}

const CRACK_STEPS = 4;
const CRACKS = 2;
/** Random draws one crack or spike takes; keys of the next start after them. */
const KEY_STRIDE = 20;

/** One fracture wandering through the block, forking once. */
function crack(seed: number, key: number): IceCrack[] {
  const cracks: IceCrack[] = [];
  let x = ICE_FRAME_W * (0.3 + frac(seed, key) * 0.4);
  let y = ICE_FRAME_H * (0.3 + frac(seed, key + 1) * 0.4);
  let heading = frac(seed, key + 2) * TURN;
  for (let step = 0; step < CRACK_STEPS; step++) {
    const stepKey = key + 3 + step * 3;
    heading += (frac(seed, stepKey) - 0.5) * 0.9;
    const length = 8 + frac(seed, stepKey + 1) * 9;
    const bx = x + Math.cos(heading) * length;
    const by = y + Math.sin(heading) * length;
    cracks.push({ ax: x, ay: y, bx, by });
    if (step === 1) {
      const fork = heading + (frac(seed, stepKey + 2) < 0.5 ? -1 : 1) * 0.9;
      cracks.push({
        ax: x,
        ay: y,
        bx: x + Math.cos(fork) * length * 0.7,
        by: y + Math.sin(fork) * length * 0.7,
      });
    }
    x = bx;
    y = by;
  }
  return cracks;
}

function blockPainting(variant: number): IcePainting {
  const seed = BLOCK_SEEDS[variant] ?? 0;
  const cx = ICE_FRAME_W / 2;
  const cy = ICE_FRAME_H * BLOCK_CENTRE_Y;
  const facets: IceFacet[] = [cut(Math.PI / 2, ICE_FRAME_H * FOOT_Y - cy, FOOT_SLOPE)];
  for (let k = 0; k < BLOCK_CUTS; k++) {
    const angle = ((k + 0.5 + (frac(seed, k * 3) - 0.5) * 0.6) / BLOCK_CUTS) * TURN;
    if (Math.sin(angle) > FOOT_FACING) continue;
    const reach = Math.hypot(
      ICE_FRAME_W * BLOCK_HALF_W * Math.cos(angle),
      ICE_FRAME_H * BLOCK_HALF_H * Math.sin(angle),
    );
    facets.push(cut(angle, reach * (0.86 + frac(seed, k * 3 + 1) * 0.16), 0.5 + frac(seed, k * 3 + 2) * 1.2));
  }
  let key = BLOCK_CUTS * 3;
  const next = (): number => {
    key += KEY_STRIDE;
    return key;
  };
  const crown = next();
  const shoulder = next();
  const crystals: IceCrystal[] = [
    { cx, cy, cap: BLOCK_CAP, facets },
    footSpike(-1, seed, next()),
    footSpike(1, seed, next()),
    frontSpike(seed, next()),
    spike(
      {
        rootX: ICE_FRAME_W * (0.36 + frac(seed, crown) * 0.1),
        rootY: ICE_FRAME_H * 0.38,
        lean: (frac(seed, crown + 1) - 0.5) * 0.4,
        length: ICE_FRAME_H * (0.31 + frac(seed, crown + 2) * 0.04),
        halfWidth: ICE_FRAME_W * (0.17 + frac(seed, crown + 3) * 0.06),
      },
      seed,
      crown + 4,
    ),
    spike(
      {
        rootX: ICE_FRAME_W * (0.58 + frac(seed, shoulder) * 0.1),
        rootY: ICE_FRAME_H * 0.4,
        lean: 0.1 + frac(seed, shoulder + 1) * 0.25,
        length: ICE_FRAME_H * (0.22 + frac(seed, shoulder + 2) * 0.08),
        halfWidth: ICE_FRAME_W * (0.14 + frac(seed, shoulder + 3) * 0.05),
      },
      seed,
      shoulder + 4,
    ),
  ];
  const cracks: IceCrack[] = [];
  for (let i = 0; i < CRACKS; i++) cracks.push(...crack(seed, next()));
  return { crystals, cracks, rime: BLOCK_RIME, seed };
}

/** The blocks' atlas as premultiplied RGBA, {@link ICE_BLOCK_VARIANTS} frames side by side. */
export function iceBlockAtlas(): Uint8Array {
  const stride = ICE_FRAME_W * ICE_BLOCK_VARIANTS;
  const atlas = new Uint8Array(stride * ICE_FRAME_H * RGBA);
  for (let variant = 0; variant < ICE_BLOCK_VARIANTS; variant++) {
    paintIce(atlas, stride, variant * ICE_FRAME_W, ICE_FRAME_W, ICE_FRAME_H, blockPainting(variant));
  }
  return atlas;
}

/** How much wider and taller than its body a block stands, and the ice added on top of that, world px. */
const BLOCK_BODY_SHARE = 1.2;
const BLOCK_MARGIN = 8;
/** A block's width in shares of its height: a weapon held out widens a body's bounds, and the block
 *  stays an upright crystal. */
const BLOCK_MIN_ASPECT = 0.76;
const BLOCK_MAX_ASPECT = 0.95;

export interface IceBlockSize {
  width: number;
  height: number;
}

/** The space a block takes round a body `bodyWidth` by `bodyHeight`, written to `out`. */
export function sizeIceBlock(out: IceBlockSize, bodyWidth: number, bodyHeight: number): void {
  out.height = bodyHeight * BLOCK_BODY_SHARE + BLOCK_MARGIN;
  const fitted = bodyWidth * BLOCK_BODY_SHARE + BLOCK_MARGIN;
  out.width = Math.min(Math.max(fitted, out.height * BLOCK_MIN_ASPECT), out.height * BLOCK_MAX_ASPECT);
}

/** Ticks the block takes to close over the body, and to melt off it before the thaw. */
const GROW_TICKS = 7;
const MELT_TICKS = 18;

export interface IceBlockPose {
  /** Shares of the block's full size, from the ground up. */
  scaleX: number;
  scaleY: number;
  alpha: number;
}

/** The block `age` ticks into a freeze of `duration` ticks, written to `out`. */
export function poseIceBlock(out: IceBlockPose, age: number, duration: number): void {
  const grown = clamp01(age / GROW_TICKS);
  const rise = 1 - (1 - grown) * (1 - grown);
  const left = clamp01((duration - age) / MELT_TICKS);
  out.scaleX = 0.75 + 0.25 * rise;
  out.scaleY = (0.3 + 0.7 * rise) * (0.82 + 0.18 * left);
  out.alpha = clamp01(grown * 2) * left;
}

/** The side of one frame of the piece strip in texels. */
export const ICE_SHARD_FRAME_PX = 32;
/** The cut pieces in the strip; the frame after them is the burst of ice dust. */
export const ICE_SHARD_FRAMES = 5;
export const ICE_DUST_FRAME = ICE_SHARD_FRAMES;
const STRIP_FRAMES = ICE_SHARD_FRAMES + 1;
const SHARD_SEED = 0x1ce5;
const SHARD_CAP = 5;
const DUST_ALPHA = 0.7;
const BYTE_MAX = 255;

/** A broken piece: a few cuts at uneven reaches round the frame's middle. */
function shardPainting(frame: number): IcePainting {
  const seed = SHARD_SEED + frame;
  const middle = ICE_SHARD_FRAME_PX / 2;
  const cuts = 5 + (frame % 3);
  const facets: IceFacet[] = [];
  for (let k = 0; k < cuts; k++) {
    const angle = ((k + frac(seed, k * 3) * 0.7) / cuts) * TURN;
    const reach = middle * (0.45 + frac(seed, k * 3 + 1) * 0.45);
    facets.push(cut(angle, reach, 0.7 + frac(seed, k * 3 + 2) * 1.1));
  }
  return { crystals: [{ cx: middle, cy: middle, cap: SHARD_CAP, facets }], cracks: [], rime: 0, seed };
}

/** The piece strip as premultiplied RGBA: {@link ICE_SHARD_FRAMES} pieces, then the dust. */
export function iceShardStrip(): Uint8Array {
  const side = ICE_SHARD_FRAME_PX;
  const stride = side * STRIP_FRAMES;
  const strip = new Uint8Array(stride * side * RGBA);
  for (let frame = 0; frame < ICE_SHARD_FRAMES; frame++) {
    paintIce(strip, stride, frame * side, side, side, shardPainting(frame));
  }
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const fromMiddle = Math.hypot(x + 0.5 - side / 2, y + 0.5 - side / 2) / (side / 2);
      const thin = clamp01(1 - fromMiddle);
      const value = Math.round(thin * thin * DUST_ALPHA * BYTE_MAX);
      strip.fill(
        value,
        (y * stride + ICE_DUST_FRAME * side + x) * RGBA,
        (y * stride + ICE_DUST_FRAME * side + x + 1) * RGBA,
      );
    }
  }
  return strip;
}

/** A block breaks into a few chunks that slump where they stood and many splinters thrown clear. */
export const ICE_CHUNKS = 11;
export const ICE_SHARDS = 30;
/** Ticks a broken block's pieces stay drawn, and the tick they start melting away. */
export const ICE_SHATTER_TICKS = 54;
const SHARD_FADE_FROM = 36;
const SHARD_GRAVITY = 0.6;
/** The share of its landing speed a piece keeps for its one hop, and of its drift along the ground. */
const HOP_SPRING = 0.32;
const HOP_DRIFT = 0.4;
const SHARD_KEYS = 12;
/** The share of a piece's frame between its middle and the edge it lies on. */
const RESTS_ON = 0.3;

export interface IceShardPose {
  /** Offsets from the block's feet, world px. */
  x: number;
  y: number;
  rotation: number;
  /** Against the piece's frame at one texel per world px. */
  scale: number;
  alpha: number;
}

/** The strip frame shard `shard` of a block draws. */
export function iceShardFrame(shard: number, seed: number): number {
  return Math.floor(frac(seed, shard * SHARD_KEYS + 5) * ICE_SHARD_FRAMES);
}

/**
 * Piece `shard` of a block `width` by `height`, `age` ticks after it broke, written to `out`: each
 * leaves from a place of its own in the block, falls, hops once and lies where it lands. The first
 * {@link ICE_CHUNKS} are the block's bulk and barely leave it; the rest fly.
 */
export function poseIceShard(
  out: IceShardPose,
  shard: number,
  age: number,
  seed: number,
  width: number,
  height: number,
): void {
  const key = shard * SHARD_KEYS;
  const chunk = shard < ICE_CHUNKS;
  const startX = (frac(seed, key) - 0.5) * width * (chunk ? 0.7 : 0.9);
  const startY = -(0.08 + frac(seed, key + 1) * (chunk ? 0.75 : 0.88)) * height;
  const outwards = startX / (width / 2);
  const throwX = chunk ? 0.5 + frac(seed, key + 2) * 0.9 : 1.6 + frac(seed, key + 2) * 2.6;
  const vx = outwards * throwX + (frac(seed, key + 3) - 0.5) * (chunk ? 0.8 : 1.8);
  const vy = chunk ? -frac(seed, key + 4) * 1.2 : -(1.4 + frac(seed, key + 4) * 3.6);
  out.scale = chunk
    ? (width / ICE_SHARD_FRAME_PX) * (0.26 + frac(seed, key + 9) * 0.24)
    : (width / ICE_SHARD_FRAME_PX) * (0.07 + frac(seed, key + 9) * 0.1);
  // A piece comes to rest on its lower edge, the splinters scattered deeper round the heap.
  const ground = Math.max(
    startY,
    (frac(seed, key + 6) - 0.4) * (chunk ? 6 : 14) - out.scale * ICE_SHARD_FRAME_PX * RESTS_ON,
  );
  // The tick the piece meets the ground: the positive root of its fall.
  const fall = (-vy + Math.sqrt(vy * vy + 2 * SHARD_GRAVITY * (ground - startY))) / SHARD_GRAVITY;
  const hopSpeed = (vy + SHARD_GRAVITY * fall) * HOP_SPRING;
  const hop = (2 * hopSpeed) / SHARD_GRAVITY;
  const flown = Math.min(age, fall);
  const hopped = hop > 0 ? clamp01((age - fall) / hop) * hop : 0;
  out.x = startX + vx * (flown + hopped * HOP_DRIFT);
  out.y =
    age < fall
      ? startY + vy * age + (SHARD_GRAVITY * age * age) / 2
      : ground - hopSpeed * hopped + (SHARD_GRAVITY * hopped * hopped) / 2;
  const spin = (frac(seed, key + 8) - 0.5) * (chunk ? 0.35 : 1.1);
  out.rotation = frac(seed, key + 7) * TURN + spin * (flown + hopped * HOP_DRIFT);
  out.alpha = clamp01((ICE_SHATTER_TICKS - age) / (ICE_SHATTER_TICKS - SHARD_FADE_FROM));
}

/** Ticks the dust of a breaking block hangs. */
const DUST_TICKS = 9;

export interface IceDustPose {
  /** Against the block's width. */
  scale: number;
  alpha: number;
}

/** The dust `age` ticks after its block broke, written to `out`. */
export function poseIceDust(out: IceDustPose, age: number): void {
  const spent = clamp01(age / DUST_TICKS);
  out.scale = 1 + spent * 1.1;
  out.alpha = (1 - spent) * (1 - spent);
}
