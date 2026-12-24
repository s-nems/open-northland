import type { BobAtlasManifest, BobAtlasStem } from '@open-northland/data';

/** Authored ground marker in frame-local source pixels, independent of image padding. */
export interface SelectionEllipse {
  readonly cx: number;
  readonly cy: number;
  readonly rx: number;
  readonly ry: number;
}

export interface AtlasFrame {
  /** Pixel rect of the frame inside the atlas sheet (top-left origin). */
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** Source draw offset, added to the sprite's feet-anchor screen position. */
  readonly offsetX: number;
  readonly offsetY: number;
  readonly selectionEllipse?: SelectionEllipse;
  /** Radians the paletted mesh turns the frame clockwise about its bottom-centre, a head about its neck. */
  readonly tilt?: number;
}

export interface SpriteAtlas {
  readonly width: number;
  readonly height: number;
  readonly frames: ReadonlyMap<number, AtlasFrame>;
}

/** A missing frame and a 0x0 frame (an empty bob) are both absent. */
export function lookupFrame(atlas: SpriteAtlas, id: number): AtlasFrame | null {
  const frame = atlas.frames.get(id);
  return frame === undefined || frame.width === 0 || frame.height === 0 ? null : frame;
}

/** Takes one frame of an atlas being read: its bob, its place in the sheet and its draw offset. */
type AddAtlasFrame = (
  bobId: number,
  x: number,
  y: number,
  width: number,
  height: number,
  offsetX: number,
  offsetY: number,
) => void;

/** The atlas of the frames `read` hands over. */
export function readSpriteAtlas(
  width: number,
  height: number,
  read: (add: AddAtlasFrame) => void,
): SpriteAtlas {
  const frames = new Map<number, AtlasFrame>();
  const reach = new ExtentUnion();
  read((bobId, x, y, frameWidth, frameHeight, offsetX, offsetY) => {
    frames.set(bobId, { x, y, width: frameWidth, height: frameHeight, offsetX, offsetY });
    if (frameWidth > 0 && frameHeight > 0) reach.add(offsetX, offsetY, frameWidth, frameHeight);
  });
  const atlas = { width, height, frames };
  // Measured here, where the frames are read anyway: walked later, a sheet's many atlases cost a pass.
  atlasExtents.set(atlas, reach.extent([]));
  return atlas;
}

export function indexAtlasFrames(
  width: number,
  height: number,
  manifestFrames: readonly {
    readonly bobId: number;
    readonly rect: {
      readonly x: number;
      readonly y: number;
      readonly width: number;
      readonly height: number;
    };
    readonly offsetX: number;
    readonly offsetY: number;
  }[],
): SpriteAtlas {
  return readSpriteAtlas(width, height, (add) => {
    for (const { bobId, rect, offsetX, offsetY } of manifestFrames) {
      add(bobId, rect.x, rect.y, rect.width, rect.height, offsetX, offsetY);
    }
  });
}

/** How far an atlas's upright drawn frames reach from their anchor at scale 1, and its tilted ones,
 *  which turn about their own pivot. */
export interface AtlasExtent {
  /** Whether any upright frame draws, so the extent bounds something. */
  readonly drawn: boolean;
  readonly up: number;
  readonly down: number;
  readonly left: number;
  readonly right: number;
  readonly tilted: readonly AtlasFrame[];
}

class ExtentUnion {
  private up = Number.NEGATIVE_INFINITY;
  private down = Number.NEGATIVE_INFINITY;
  private left = Number.NEGATIVE_INFINITY;
  private right = Number.NEGATIVE_INFINITY;

  add(offsetX: number, offsetY: number, width: number, height: number): void {
    this.up = Math.max(this.up, -offsetY);
    this.down = Math.max(this.down, offsetY + height);
    this.left = Math.max(this.left, -offsetX);
    this.right = Math.max(this.right, offsetX + width);
  }

  extent(tilted: readonly AtlasFrame[]): AtlasExtent {
    const { up, down, left, right } = this;
    return { drawn: up !== Number.NEGATIVE_INFINITY, up, down, left, right, tilted };
  }
}

/** Atlases never change once built, so each is measured once. */
const atlasExtents = new WeakMap<SpriteAtlas, AtlasExtent>();

/** The extent of `atlas`'s drawn frames, measured once. */
export function atlasExtentOf(atlas: SpriteAtlas): AtlasExtent {
  const kept = atlasExtents.get(atlas);
  if (kept !== undefined) return kept;
  const reach = new ExtentUnion();
  const tilted: AtlasFrame[] = [];
  for (const frame of atlas.frames.values()) {
    if (frame.width <= 0 || frame.height <= 0) continue;
    if (frame.tilt !== undefined) tilted.push(frame);
    else reach.add(frame.offsetX, frame.offsetY, frame.width, frame.height);
  }
  const extent = reach.extent(tilted);
  atlasExtents.set(atlas, extent);
  return extent;
}

/**
 * How a paletted sheet is stored, as the atlas document names it: `index-coverage-png` is an 8-bit
 * grey + alpha PNG (colour type 4), the palette index in grey and the coverage in alpha. The app decodes
 * it in JavaScript: a browser image decode premultiplies a covered pixel's index away, and some
 * browsers alter canvas reads.
 */
export type AtlasImageEncoding = NonNullable<BobAtlasStem['imageEncoding']>;

/** One stem's manifest, decoded from `bobs/atlases.json`. Image names are file names under `bobs/`;
 *  stems with byte-identical sheets name the same file. */
export type AtlasManifest = BobAtlasManifest;

/**
 * CPU-side copy of a build-time sheet: row-major 0-255 per-pixel thresholds at atlas
 * coordinates, where a pixel appears once construction progress reaches its threshold. Values at
 * transparent atlas pixels are meaningless.
 */
export interface BuildTimeSheet {
  readonly width: number;
  readonly height: number;
  /** The sheet's R channel, `width * height` bytes. */
  readonly values: Uint8Array;
}

const timedFrames = new WeakMap<BuildTimeSheet, WeakMap<AtlasFrame, boolean>>();

/**
 * Whether a frame's region of the time sheet holds any nonzero threshold. Some mod sheets are zero
 * under every pixel of a construction stage, which carries no reveal order and would draw the whole
 * stage at 0% progress, so such a frame reveals as if it had no time data.
 */
export function frameHasBuildTimes(times: BuildTimeSheet, frame: AtlasFrame): boolean {
  let byFrame = timedFrames.get(times);
  if (byFrame === undefined) {
    byFrame = new WeakMap();
    timedFrames.set(times, byFrame);
  }
  let timed = byFrame.get(frame);
  if (timed === undefined) {
    timed = false;
    for (let y = frame.y; y < frame.y + frame.height && !timed; y++) {
      const row = y * times.width;
      for (let x = frame.x; x < frame.x + frame.width; x++) {
        if ((times.values[row + x] ?? 0) !== 0) {
          timed = true;
          break;
        }
      }
    }
    byFrame.set(frame, timed);
  }
  return timed;
}
