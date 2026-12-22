import type { NightOpening } from '@open-northland/data';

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

/** Openings near enough to light the same piece of wall: one picture of them and of the wall round them. */
export interface OpeningGroup {
  readonly openings: readonly BodyOpening[];
  readonly bounds: OpeningBounds;
}

/** What a body's light falls round beside its own walls: the ground before a doorway, the air round a
 *  fire, a lamp or a glow. */
export type SourceKind = 'doorway' | 'flame' | 'lantern' | 'glow';

export interface BodySource {
  readonly kind: SourceKind;
  /** Its centre, body px from the draw anchor. */
  readonly x: number;
  readonly y: number;
  /** Half the longer side of what it surrounds, px: the light reaches its kind's radius past it. */
  readonly spread: number;
  readonly strength: number;
  /** In place of its kind's colour. */
  readonly colour?: number;
}

/** Where one drawn body shines at night. */
export interface BodyLights {
  readonly openings: readonly BodyOpening[];
  readonly groups: readonly OpeningGroup[];
  readonly sources: readonly BodySource[];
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

/** How far the light of an opening reaches over the wall round it, body px. */
export const WALL_REACH = 28;

const HEX = 16;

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

/** `openings` in groups whose wall light never overlaps another's. */
function grouped(openings: readonly BodyOpening[]): OpeningGroup[] {
  const groups: { openings: BodyOpening[]; bounds: OpeningBounds }[] = [];
  for (const opening of openings) {
    let joined = { openings: [opening], bounds: opening.bounds };
    for (let i = groups.length - 1; i >= 0; i--) {
      const group = groups[i];
      if (group === undefined || gapBetween(group.bounds, joined.bounds) > WALL_REACH * 2) continue;
      joined = {
        openings: [...group.openings, ...joined.openings],
        bounds: union(group.bounds, joined.bounds),
      };
      groups.splice(i, 1);
      // The grown bounds may reach a group already passed.
      i = groups.length;
    }
    groups.push(joined);
  }
  return groups;
}

function sourceOf({ kind, bounds, strength = 1, colour }: BodyOpening): BodySource | null {
  const { left, top, width, height } = bounds;
  const x = left + width / 2;
  const y = top + height / 2;
  const spread = Math.max(width, height) / 2;
  switch (kind) {
    case 'window':
      return null;
    case 'door':
      return { kind: 'doorway', x, y: top + height, spread: width / 2, strength };
    case 'fire':
      return { kind: 'flame', x, y, spread, strength };
    case 'lantern':
      return { kind: 'lantern', x, y, spread, strength };
    case 'glow':
      return { kind: 'glow', x, y, spread, strength, colour: Number.parseInt(colour?.slice(1) ?? '', HEX) };
  }
}

export function bodyLights(openings: readonly NightOpening[]): BodyLights {
  const bounded = openings.map((opening) => ({ ...opening, bounds: boundsOf(opening.outline) }));
  return {
    openings: bounded,
    // A glow lights its body from outside, so its own picture shows whatever frame it plays.
    groups: grouped(bounded.filter(({ kind }) => kind !== 'glow')),
    sources: bounded.map(sourceOf).filter((source) => source !== null),
    livedIn: bounded.some(({ kind }) => kind === 'window' || kind === 'door'),
  };
}
