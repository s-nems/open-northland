import type { NightOpening } from '@open-northland/data';
import { frac } from '../effects/random.js';
import { clamp01, lerp } from '../math.js';
import { type BodyOpening, type OpeningGroup, WALL_REACH } from './night-openings.js';

/** Rec. 601 luma weights. */
const LUMA_R = 0.299;
const LUMA_G = 0.587;
const LUMA_B = 0.114;
const CHANNEL_MAX = 255;
const RGBA = 4;
const RGB = 3;
/** The shares of an opening's px whose luma count as its darkest and its brightest: past a stray px. */
const DARKEST_SHARE = 0.1;
const BRIGHTEST_SHARE = 0.9;
/** Below 1 it lifts the glass between the darkest and the brightest px, so a pane shines evenly. */
const GLASS_CURVE = 0.45;
/** Share of an opening's light lost at its edge: the lamp stands behind its middle. */
const EDGE_LOSS = 0.15;
/** Share of the light no opening of a body keeps the same: its rooms are not lit alike. */
const ROOM_SPREAD = 0.15;
/** Share of a doorway's light that lies on the floor inside, the rest following what is drawn there. */
const FLOOR_SHARE = 0.5;

type Colour = readonly [number, number, number];

interface OpeningLook {
  /** Where the light is weakest, then where it is strongest. */
  readonly dim: Colour;
  readonly bright: Colour;
  /** Opacity over the drawn px where the light is weakest and where it is strongest. */
  readonly dimAlpha: number;
  readonly brightAlpha: number;
  /** What its light tints the wall round it, and how strongly it lights the px right beside it. */
  readonly wall: Colour;
  readonly wallAlpha: number;
}

/** The lamplight in an opening, tuned by eye. A window's bars keep most of their drawn colour before the
 *  lit glass; a doorway shows the room lit from its floor; a fire glows by how bright it is drawn. */
const OPENING_LOOKS: Readonly<Record<Exclude<NightOpening['kind'], 'glow'>, OpeningLook>> = {
  window: {
    dim: [230, 128, 24],
    bright: [255, 236, 142],
    dimAlpha: 0.35,
    brightAlpha: 1,
    wall: [255, 188, 84],
    wallAlpha: 0.95,
  },
  door: {
    dim: [184, 88, 4],
    bright: [255, 212, 92],
    dimAlpha: 0.7,
    brightAlpha: 0.97,
    wall: [255, 182, 78],
    wallAlpha: 0.9,
  },
  fire: {
    dim: [196, 52, 8],
    bright: [255, 206, 98],
    dimAlpha: 0.6,
    brightAlpha: 1,
    wall: [255, 140, 56],
    wallAlpha: 1,
  },
  lantern: {
    dim: [255, 170, 76],
    bright: [255, 236, 176],
    dimAlpha: 0.9,
    brightAlpha: 1,
    wall: [255, 184, 100],
    wallAlpha: 0.95,
  },
};
/** What a lamp turns toward as it dims: thinned alone, its light would mix with the dark behind it to grey. */
const EMBER: Colour = [255, 140, 20];
/** Below 1 a dim opening keeps more of its opacity than of its brightness. */
const DIM_CURVE = 0.8;
/** Share of the wall's own colour that turns to its light's right beside an opening. */
const WALL_TINT = 0.3;

/** A body's own drawn px: straight-alpha RGBA, `left`, `top` the first one's place from the draw anchor. */
export interface BodyPixels {
  readonly rgba: Uint8Array | Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
  readonly left: number;
  readonly top: number;
}

/** The picture of a group: straight-alpha RGBA, `left`, `top` its first px's place from the draw anchor. */
export interface OpeningPicture extends BodyPixels {
  readonly rgba: Uint8ClampedArray<ArrayBuffer>;
}

/** Whether the point lies inside the outline, by the even-odd rule. */
function encloses(outline: readonly number[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = outline.length - 2; i < outline.length; j = i, i += 2) {
    const xi = outline[i] ?? 0;
    const yi = outline[i + 1] ?? 0;
    const xj = outline[j] ?? 0;
    const yj = outline[j + 1] ?? 0;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function lookOf({ kind }: BodyOpening): OpeningLook {
  return OPENING_LOOKS[kind === 'glow' ? 'lantern' : kind];
}

/** How brightly the room behind an opening is lit: its marked share, varied by its place on the body. */
function lampOf({ strength = 1, bounds }: BodyOpening): number {
  return strength * (1 - ROOM_SPREAD * frac(bounds.left * CHANNEL_MAX + bounds.top, 0));
}

/**
 * The light of `group` over its body: the lamplight in each opening, by how the body is drawn there, so the
 * glass shines and the bars across it stay; and the wall within {@link WALL_REACH} in its daylight colour,
 * warmer and stronger the nearer an opening. Only the body's own px are drawn, so what stands behind it
 * stays dark. The picture ends where the light or the body does.
 */
export function paintOpenings(body: BodyPixels, group: OpeningGroup): OpeningPicture {
  const left = Math.max(body.left, group.bounds.left - WALL_REACH);
  const top = Math.max(body.top, group.bounds.top - WALL_REACH);
  const width = Math.max(
    1,
    Math.min(body.left + body.width, group.bounds.left + group.bounds.width + WALL_REACH) - left,
  );
  const height = Math.max(
    1,
    Math.min(body.top + body.height, group.bounds.top + group.bounds.height + WALL_REACH) - top,
  );
  const picture = { rgba: new Uint8ClampedArray(width * height * RGBA), width, height, left, top };
  const nearest = new Int16Array(width * height).fill(-1);
  group.openings.forEach((opening, index) => {
    paintLamplight(body, opening, picture, (i) => {
      nearest[i] = index;
    });
  });
  lightWall(body, group.openings, picture, nearest);
  return picture;
}

function paintLamplight(
  body: BodyPixels,
  opening: BodyOpening,
  { rgba: out, left, top, width, height }: OpeningPicture,
  covers: (i: number) => void,
): void {
  const { bounds, outline, kind, panes } = opening;
  const inside: { readonly i: number; readonly luma: number; readonly x: number; readonly y: number }[] = [];
  for (let y = 0; y < bounds.height; y++) {
    const row = bounds.top + y - top;
    if (row < 0 || row >= height) continue;
    for (let x = 0; x < bounds.width; x++) {
      const column = bounds.left + x - left;
      if (column < 0 || column >= width) continue;
      if (!encloses(outline, bounds.left + x + 0.5, bounds.top + y + 0.5)) continue;
      const at = bodyIndex(body, left + column, top + row);
      if ((body.rgba[at + RGB] ?? 0) === 0) continue;
      const luma =
        (LUMA_R * (body.rgba[at] ?? 0) +
          LUMA_G * (body.rgba[at + 1] ?? 0) +
          LUMA_B * (body.rgba[at + 2] ?? 0)) /
        CHANNEL_MAX;
      inside.push({ i: row * width + column, luma, x, y });
    }
  }
  const sorted = inside.map(({ luma }) => luma).sort((a, b) => a - b);
  const low = sorted[Math.floor(sorted.length * DARKEST_SHARE)] ?? 0;
  const high = sorted[Math.floor(sorted.length * BRIGHTEST_SHARE)] ?? 1;
  const look = lookOf(opening);
  const lamp = lampOf(opening);
  for (const { i, luma, x, y } of inside) {
    // An opening drawn in one tone is all glass.
    let share = high > low ? clamp01((luma - low) / (high - low)) : 1;
    if (panes === 'dark' && high > low) share = 1 - share;
    share **= GLASS_CURVE;
    if (kind === 'door') share = FLOOR_SHARE * ((y + 1) / bounds.height) + (1 - FLOOR_SHARE) * share;
    const across = (x + 0.5) / bounds.width - 0.5;
    const down = (y + 0.5) / bounds.height - 0.5;
    share *= 1 - EDGE_LOSS * Math.min(1, 2 * Math.hypot(across, down));
    for (let c = 0; c < RGB; c++) {
      const full = lerp(look.dim[c] ?? 0, look.bright[c] ?? 0, share);
      out[i * RGBA + c] = lerp(EMBER[c] ?? 0, full, lamp);
    }
    out[i * RGBA + RGB] = lerp(look.dimAlpha, look.brightAlpha, share) * lamp ** DIM_CURVE * CHANNEL_MAX;
    covers(i);
  }
}

/** Chamfer distances of a step along a row or a column and of a diagonal one, in thirds of a px. */
const STEP = 3;
const DIAGONAL = 4;

function lightWall(
  body: BodyPixels,
  openings: readonly BodyOpening[],
  { rgba: out, left, top, width, height }: OpeningPicture,
  nearest: Int16Array,
): void {
  const far = WALL_REACH * STEP;
  const distance = new Int16Array(nearest.length);
  for (let i = 0; i < nearest.length; i++) distance[i] = (nearest[i] ?? -1) < 0 ? far : 0;
  const relax = (i: number, x: number, y: number, dx: number, dy: number): void => {
    const nx = x + dx;
    const ny = y + dy;
    if (nx < 0 || nx >= width || ny < 0 || ny >= height) return;
    const from = ny * width + nx;
    const through = (distance[from] ?? far) + (dx !== 0 && dy !== 0 ? DIAGONAL : STEP);
    if (through >= (distance[i] ?? far)) return;
    distance[i] = through;
    nearest[i] = nearest[from] ?? -1;
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      relax(i, x, y, -1, 0);
      relax(i, x, y, -1, -1);
      relax(i, x, y, 0, -1);
      relax(i, x, y, 1, -1);
    }
  }
  for (let y = height - 1; y >= 0; y--) {
    for (let x = width - 1; x >= 0; x--) {
      const i = y * width + x;
      relax(i, x, y, 1, 0);
      relax(i, x, y, 1, 1);
      relax(i, x, y, 0, 1);
      relax(i, x, y, -1, 1);
    }
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const away = distance[i] ?? far;
      const opening = openings[nearest[i] ?? -1];
      if (away === 0 || away >= far || opening === undefined) continue;
      const at = bodyIndex(body, left + x, top + y);
      const drawn = body.rgba[at + RGB] ?? 0;
      if (drawn === 0) continue;
      const near = (1 - away / far) ** 2;
      const look = lookOf(opening);
      for (let c = 0; c < RGB; c++) {
        const own = body.rgba[at + c] ?? 0;
        out[i * RGBA + c] = lerp(own, look.wall[c] ?? 0, WALL_TINT * near);
      }
      out[i * RGBA + RGB] = look.wallAlpha * near * lampOf(opening) * drawn;
    }
  }
}

function bodyIndex(body: BodyPixels, x: number, y: number): number {
  return ((y - body.top) * body.width + (x - body.left)) * RGBA;
}
