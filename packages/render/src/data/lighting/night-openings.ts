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
  /** The {@link BodyLights.groups} index of the picture it shines from, which comes on with it; 0 for none. */
  readonly room: number;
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

/** Where a vehicle of `vehicleType` and `tribe` turned to `facing` carries its lantern, `[x, y]` px from its
 *  draw anchor; undefined for one that carries none. */
export type VehicleLanternLookup = (
  vehicleType: number,
  tribe: number | undefined,
  facing: number,
) => readonly number[] | undefined;

/** How far the light of an opening reaches over the wall round it, body px. */
export const WALL_REACH = 28;

/** Fires, or the leaves of a doorway, this near cast one light: the embers of one hearth are not each a
 *  fire. */
const SOURCE_JOIN_PX = 12;
/** Joins nothing: glows side by side keep their own colours. */
const ALONE = Number.NEGATIVE_INFINITY;

const SOURCE_KINDS: readonly (readonly [NightOpening['kind'], SourceKind])[] = [
  ['door', 'doorway'],
  ['fire', 'flame'],
  ['lantern', 'lantern'],
  ['glow', 'glow'],
];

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

/** `openings` in groups, those whose edges lie within `gap` px of each other together. */
function grouped(openings: readonly BodyOpening[], gap: number): OpeningGroup[] {
  const groups: { openings: BodyOpening[]; bounds: OpeningBounds }[] = [];
  for (const opening of openings) {
    let joined = { openings: [opening], bounds: opening.bounds };
    for (let i = groups.length - 1; i >= 0; i--) {
      const group = groups[i];
      if (group === undefined || gapBetween(group.bounds, joined.bounds) > gap) continue;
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

/** What openings of one `kind` cast together, one source however many outlines trace it. */
function sourceOf(
  kind: SourceKind,
  { openings, bounds }: OpeningGroup,
  rooms: readonly OpeningGroup[],
): BodySource {
  const { left, top, width, height } = bounds;
  const strength = Math.max(...openings.map((opening) => opening.strength ?? 1));
  const [first] = openings;
  const colour = first?.colour;
  const room = rooms.findIndex((group) => group.openings.some((opening) => opening === first));
  return {
    kind,
    x: left + width / 2,
    y: kind === 'doorway' ? top + height : top + height / 2,
    spread: (kind === 'doorway' ? width : Math.max(width, height)) / 2,
    strength,
    room: Math.max(0, room),
    ...(colour === undefined ? {} : { colour: Number.parseInt(colour.slice(1), HEX) }),
  };
}

export function bodyLights(openings: readonly NightOpening[]): BodyLights {
  const bounded = openings.map((opening) => ({ ...opening, bounds: boundsOf(opening.outline) }));
  // A glow lights its body from outside, so its own picture shows whatever frame it plays.
  const groups = grouped(
    bounded.filter(({ kind }) => kind !== 'glow'),
    WALL_REACH * 2,
  );
  return {
    openings: bounded,
    groups,
    sources: SOURCE_KINDS.flatMap(([opening, source]) =>
      grouped(
        bounded.filter(({ kind }) => kind === opening),
        opening === 'glow' ? ALONE : SOURCE_JOIN_PX,
      ).map((group) => sourceOf(source, group, groups)),
    ),
    livedIn: bounded.some(({ kind }) => kind === 'window' || kind === 'door'),
  };
}
