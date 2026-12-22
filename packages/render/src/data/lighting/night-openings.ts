import type { NightOpening } from '@open-northland/data';
import { clamp01 } from '../math.js';

/** An axis-aligned rectangle of whole body px from the bob's draw anchor, +y down. */
export interface OpeningBounds {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface BodyOpening extends NightOpening {
  readonly bounds: OpeningBounds;
}

/** What a body's light falls round: its windows and doorways, a fire of its own, a hung lantern. */
export type HaloKind = 'window' | 'flame' | 'lantern';

/** Light round one opening, or round neighbours that light the same piece of wall. */
export interface BodyHalo {
  readonly kind: HaloKind;
  /** Its centre, body px from the draw anchor. */
  readonly x: number;
  readonly y: number;
  /** Half the longer side of what it surrounds, px: the light reaches its kind's radius past it. */
  readonly spread: number;
}

/** Where one drawn body shines at night. */
export interface BodyLights {
  readonly openings: readonly BodyOpening[];
  readonly halos: readonly BodyHalo[];
  /** Whether a lit room shows through a window or a doorway, so the walls glow and light spills at the
   *  foot; false for a bare torch. */
  readonly livedIn: boolean;
}

/** The lights of the body `bob` of atlas `layer`; a dark body has no entry. An absent `layer` is the
 *  building kind's default atlas. */
export type NightLightLookup = (layer: string | undefined, bob: number) => BodyLights | undefined;

/** Where a vehicle of `vehicleType` turned to `facing` carries its lantern, `[x, y]` px from its draw
 *  anchor; undefined for one that carries none. */
export type VehicleLanternLookup = (vehicleType: number, facing: number) => readonly number[] | undefined;

/** Openings whose edges lie this near share one halo, so a row of windows is one light on its wall. */
const HALO_JOIN_PX = 14;

const HALO_KIND: Readonly<Record<NightOpening['kind'], HaloKind>> = {
  window: 'window',
  door: 'window',
  fire: 'flame',
  lantern: 'lantern',
};

function boundsOf(outline: readonly number[]): OpeningBounds {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (let i = 0; i < outline.length; i += 2) {
    const x = outline[i] ?? 0;
    const y = outline[i + 1] ?? 0;
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  return { left, top, width: right - left, height: bottom - top };
}

function gapBetween(a: OpeningBounds, b: OpeningBounds): number {
  const across = Math.max(a.left - (b.left + b.width), b.left - (a.left + a.width));
  const down = Math.max(a.top - (b.top + b.height), b.top - (a.top + a.height));
  return Math.max(across, down);
}

function union(a: OpeningBounds, b: OpeningBounds): OpeningBounds {
  const left = Math.min(a.left, b.left);
  const top = Math.min(a.top, b.top);
  return {
    left,
    top,
    width: Math.max(a.left + a.width, b.left + b.width) - left,
    height: Math.max(a.top + a.height, b.top + b.height) - top,
  };
}

/** The halos round `openings`: a window or doorway joins a near one's, any other opening keeps its own. */
function halosRound(openings: readonly BodyOpening[]): BodyHalo[] {
  const groups: { kind: HaloKind; bounds: OpeningBounds }[] = [];
  for (const { kind: opening, bounds } of openings) {
    const kind = HALO_KIND[opening];
    let joined = { kind, bounds };
    if (kind === 'window') {
      for (let i = groups.length - 1; i >= 0; i--) {
        const group = groups[i];
        if (group?.kind !== kind || gapBetween(group.bounds, joined.bounds) > HALO_JOIN_PX) continue;
        joined = { kind, bounds: union(group.bounds, joined.bounds) };
        groups.splice(i, 1);
      }
    }
    groups.push(joined);
  }
  return groups.map(({ kind, bounds }) => ({
    kind,
    x: bounds.left + bounds.width / 2,
    y: bounds.top + bounds.height / 2,
    spread: Math.max(bounds.width, bounds.height) / 2,
  }));
}

export function bodyLights(openings: readonly NightOpening[]): BodyLights {
  const bounded = openings.map((opening) => ({ ...opening, bounds: boundsOf(opening.outline) }));
  const halos = halosRound(bounded);
  return { openings: bounded, halos, livedIn: halos.some(({ kind }) => kind === 'window') };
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
const GLASS_CURVE = 0.6;

interface OpeningLook {
  /** Where the light is weakest, then where it is strongest. */
  readonly dim: readonly [number, number, number];
  readonly bright: readonly [number, number, number];
  /** Opacity over the drawn px where the light is weakest and where it is strongest. */
  readonly dimAlpha: number;
  readonly brightAlpha: number;
  /** The light lies on the floor inside and fades upward, whatever is drawn there. */
  readonly fromFloor?: true;
}

/** The lamplight in an opening, tuned by eye. A window's bars keep most of their drawn colour before the
 *  lit glass; a doorway shows the lit room behind it; a fire glows by how bright it is drawn. */
const OPENING_LOOKS: Readonly<Record<NightOpening['kind'], OpeningLook>> = {
  window: { dim: [228, 132, 46], bright: [255, 226, 148], dimAlpha: 0.3, brightAlpha: 1 },
  door: { dim: [176, 86, 28], bright: [255, 204, 116], dimAlpha: 0.5, brightAlpha: 0.9, fromFloor: true },
  fire: { dim: [206, 64, 14], bright: [255, 196, 92], dimAlpha: 0.7, brightAlpha: 1 },
  lantern: { dim: [255, 176, 84], bright: [255, 232, 168], dimAlpha: 0.9, brightAlpha: 1 },
};

/** A body's own drawn px: straight-alpha RGBA, `left`, `top` the first one's place from the draw anchor. */
export interface BodyPixels {
  readonly rgba: Uint8Array | Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
  readonly left: number;
  readonly top: number;
}

/**
 * The lamplight drawn over `opening`, as straight-alpha RGBA the size of its bounds grown by `pad` clear px
 * a side: only on the body's own px inside the outline, by how the body is drawn there, so the glass
 * shines and the bars across it stay.
 */
export function paintOpening(
  body: BodyPixels,
  opening: BodyOpening,
  pad: number,
): Uint8ClampedArray<ArrayBuffer> {
  const { bounds, outline, kind, panes } = opening;
  const width = bounds.width + pad * 2;
  const out = new Uint8ClampedArray(width * (bounds.height + pad * 2) * RGBA);
  const lumas = new Float32Array(bounds.width * bounds.height).fill(-1);
  const sorted: number[] = [];
  for (let y = 0; y < bounds.height; y++) {
    const row = bounds.top + y - body.top;
    if (row < 0 || row >= body.height) continue;
    for (let x = 0; x < bounds.width; x++) {
      const column = bounds.left + x - body.left;
      if (column < 0 || column >= body.width) continue;
      const i = (row * body.width + column) * RGBA;
      if ((body.rgba[i + RGB] ?? 0) === 0) continue;
      if (!encloses(outline, bounds.left + x + 0.5, bounds.top + y + 0.5)) continue;
      const luma =
        (LUMA_R * (body.rgba[i] ?? 0) + LUMA_G * (body.rgba[i + 1] ?? 0) + LUMA_B * (body.rgba[i + 2] ?? 0)) /
        CHANNEL_MAX;
      lumas[y * bounds.width + x] = luma;
      sorted.push(luma);
    }
  }
  sorted.sort((a, b) => a - b);
  const low = sorted[Math.floor(sorted.length * DARKEST_SHARE)] ?? 0;
  const high = sorted[Math.floor(sorted.length * BRIGHTEST_SHARE)] ?? 1;
  const look = OPENING_LOOKS[kind];
  for (let y = 0; y < bounds.height; y++) {
    for (let x = 0; x < bounds.width; x++) {
      const luma = lumas[y * bounds.width + x] ?? -1;
      if (luma < 0) continue;
      // An opening drawn in one tone is all glass.
      let share = high > low ? clamp01((luma - low) / (high - low)) : 1;
      if (panes === 'dark' && high > low) share = 1 - share;
      share **= GLASS_CURVE;
      if (look.fromFloor) share = (y + 1) / bounds.height;
      const o = ((y + pad) * width + x + pad) * RGBA;
      for (let c = 0; c < RGB; c++) {
        out[o + c] = (look.dim[c] ?? 0) + ((look.bright[c] ?? 0) - (look.dim[c] ?? 0)) * share;
      }
      out[o + RGB] = (look.dimAlpha + (look.brightAlpha - look.dimAlpha) * share) * CHANNEL_MAX;
    }
  }
  return out;
}
