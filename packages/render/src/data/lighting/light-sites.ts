import { frac } from '../effects/random.js';
import { smoothstep } from '../math.js';
import type { BodyLights, BodySource, SourceKind } from './night-openings.js';

/** What casts light at night: a lit building's foot on the ground, the doorways, fires and lamps on its
 *  body, and the open fires and the torches of the map. */
export type LightKind = 'building' | 'fire' | 'torch' | SourceKind;

/** One light this frame, at a lifted world point (px before the camera). */
export interface LightSite {
  readonly kind: LightKind;
  /** Seeds a light's flicker and when it comes on: an entity id, or the object's position. */
  readonly seed: number;
  readonly x: number;
  readonly y: number;
  /** Half the size of what the light surrounds, world px, which its radius adds to. */
  readonly spread: number;
  /** Its share of its kind's strength. */
  readonly strength: number;
  /** In place of its kind's colour. */
  readonly colour: number | undefined;
}

export interface LightLook {
  /** How far the light reaches past what it surrounds, world px at zoom 1. */
  readonly radius: number;
  /** Whether the light lies on the ground, flattened as the floor is, rather than on an upright wall. */
  readonly lies: boolean;
  /** A merging pool lights to its colour at {@link strength} and overlaps take the brighter, so a
   *  street stays one warm light; otherwise the pool adds {@link strength} of its colour over the
   *  others, up to the light map's daylight clamp. */
  readonly merges: boolean;
  /** At the pool's centre at a full night. */
  readonly strength: number;
  readonly colour: number;
  /** Share of the strength the flicker can take away; 0 holds steady. */
  readonly flicker: number;
  /** The visible flame over the pool, drawn above the darkness: its radius past what the light surrounds,
   *  and its strength, 0 for none. */
  readonly flareRadius: number;
  readonly flareStrength: number;
  /** How it comes on: with the `night`, at its own point of the dusk (`staggered`), or as its site's own
   *  strength says (`given`). */
  readonly comesOn: 'night' | 'staggered' | 'given';
}

/** Tuned by eye. A lit house spills a low warm light round its foot and more before an open door; a fire
 *  casts a bright flickering light with a visible flame. */
export const LIGHT_LOOKS: Readonly<Record<LightKind, LightLook>> = {
  building: {
    merges: true,
    lies: true,
    radius: 120,
    strength: 0.6,
    colour: 0xffd9a0,
    flicker: 0.12,
    flareRadius: 0,
    flareStrength: 0,
    comesOn: 'staggered',
  },
  doorway: {
    merges: false,
    lies: true,
    radius: 52,
    strength: 0.42,
    colour: 0xffb868,
    flicker: 0.1,
    flareRadius: 0,
    flareStrength: 0,
    comesOn: 'given',
  },
  flame: {
    merges: false,
    lies: false,
    radius: 80,
    strength: 0.4,
    colour: 0xff9a48,
    flicker: 0.25,
    flareRadius: 26,
    flareStrength: 0.3,
    comesOn: 'given',
  },
  lantern: {
    merges: false,
    lies: false,
    radius: 60,
    strength: 0.3,
    colour: 0xffc070,
    flicker: 0.08,
    flareRadius: 9,
    flareStrength: 0.8,
    comesOn: 'night',
  },
  glow: {
    merges: false,
    lies: false,
    radius: 60,
    strength: 0.55,
    colour: 0xffffff,
    flicker: 0.2,
    flareRadius: 16,
    flareStrength: 0.22,
    comesOn: 'night',
  },
  // The ground under a torch; its flames are a `flame` of their own.
  torch: {
    merges: false,
    lies: true,
    radius: 150,
    strength: 0.42,
    colour: 0xffa050,
    flicker: 0.2,
    flareRadius: 0,
    flareStrength: 0,
    comesOn: 'given',
  },
  fire: {
    merges: false,
    lies: true,
    radius: 240,
    strength: 0.42,
    colour: 0xff9a48,
    flicker: 0.25,
    flareRadius: 60,
    flareStrength: 0.4,
    comesOn: 'night',
  },
};

/**
 * How much of the night a light-bearer's own figure keeps lit, tuned by eye: a settler or vehicle shows
 * part of its daylight colours, a house its lower walls more, fading toward the roof. Shares of the lit
 * mask, scaled by the night and, for a house, by {@link lightOn}: its walls hold steady while its pool
 * flickers, so a flicker repacks no quads.
 */
export const BEARER_GLOW = 0.65;
export const HOUSE_GLOW = 0.3;
/** Approximation tuned by eye: a house's light comes on once the night passes a level drawn per house
 *  below this, and takes {@link LIGHT_UP_RAMP} of the night's level to reach full. */
const LIGHT_UP_SPREAD = 0.5;
const LIGHT_UP_RAMP = 0.3;

/** Flicker rates in cycles per game second, one drawn per light within `[min, min + spread]`, plus a
 *  faster wave at {@link JITTER_RATE} times that, mixed in at {@link JITTER_SHARE}. */
const FLICKER_HZ_MIN = 1.2;
const FLICKER_HZ_SPREAD = 1;
const JITTER_RATE = 2.7;
const JITTER_SHARE = 0.35;
const PHASE_DRAW = 0;
const RATE_DRAW = 1;
const LIGHT_UP_DRAW = 2;
const TAU = 2 * Math.PI;

/** A light's share of its strength at `gameSeconds`: 1 for a steady one, so a pause holds it and every
 *  seat sees the same. */
export function lightFlicker(look: LightLook, seed: number, gameSeconds: number): number {
  if (look.flicker === 0) return 1;
  const phase = frac(seed, PHASE_DRAW);
  const t = gameSeconds * (FLICKER_HZ_MIN + FLICKER_HZ_SPREAD * frac(seed, RATE_DRAW)) + phase;
  const wave =
    (1 - JITTER_SHARE) * Math.sin(TAU * t) + JITTER_SHARE * Math.sin(TAU * (t * JITTER_RATE + phase));
  return 1 - look.flicker * (0.5 + 0.5 * wave);
}

/** How far a light is on under a night `level` (0 day, 1 full night), as its look's `comesOn` says. */
export function lightOn(kind: LightKind, seed: number, level: number): number {
  if (level <= 0) return 0;
  switch (LIGHT_LOOKS[kind].comesOn) {
    case 'night':
      return level;
    case 'staggered':
      return litUp(seed, level);
    case 'given':
      return 1;
  }
}

/** How far a lamp lit at its own point of the dusk is on under a night `level`; `room` tells the lamps of
 *  one house apart. */
export function litUp(seed: number, level: number, room = 0): number {
  if (level <= 0) return 0;
  const from = LIGHT_UP_SPREAD * frac(seed, LIGHT_UP_DRAW + room);
  return smoothstep(from, from + LIGHT_UP_RAMP, level);
}

/** A light's share of its strength under a night `level`: {@link lightOn}, flickering by its look. */
export function lightShare(kind: LightKind, seed: number, level: number, gameSeconds: number): number {
  const on = lightOn(kind, seed, level);
  return on === 0 ? 0 : on * lightFlicker(LIGHT_LOOKS[kind], seed, gameSeconds);
}

/** Tells the flames of one body apart, so its torches do not flicker as one. */
const FLAME_SEED_STEP = 0x9e37;

/** The seed of the flame that is source `index` of a body seeded `seed`. */
export function flameSeed(seed: number, index: number): number {
  return seed + index * FLAME_SEED_STEP;
}

/** The share of a source's kind's strength it casts under a night `level`: a doorway, a fire or a torch comes
 *  on with the picture it shines from. */
export function roomStrength({ kind, strength, room }: BodySource, seed: number, level: number): number {
  return LIGHT_LOOKS[kind].comesOn === 'given' ? strength * litUp(seed, level, room) : strength;
}

/** A frame's lights over grow-only records, so refilling it allocates per new light, not per frame. */
export class LightSiteList {
  private readonly list: LightSite[] = [];
  private readonly records: { -readonly [K in keyof LightSite]: LightSite[K] }[] = [];

  /** Valid until the next {@link clear}. */
  get sites(): readonly LightSite[] {
    return this.list;
  }

  clear(): void {
    this.list.length = 0;
  }

  /** What the body standing at `(x, y)` casts beside its own walls under a night `level`, drawn at `scale`,
   *  as far as `fade` leaves its lamps burning. */
  pushBody(
    { sources }: BodyLights,
    seed: number,
    level: number,
    x: number,
    y: number,
    scale: number,
    fade = 1,
  ): void {
    sources.forEach((source, i) => {
      const { kind, spread, colour } = source;
      const strength = roomStrength(source, seed, level) * fade;
      if (strength === 0) return;
      const at = kind === 'flame' ? flameSeed(seed, i) : seed;
      this.push(kind, at, x + source.x * scale, y + source.y * scale, spread * scale, strength, colour);
    });
  }

  push(
    kind: LightKind,
    seed: number,
    x: number,
    y: number,
    spread = 0,
    strength = 1,
    colour: number | undefined = undefined,
  ): void {
    let record = this.records[this.list.length];
    if (record === undefined) {
      record = { kind, seed, x, y, spread, strength, colour };
      this.records.push(record);
    }
    record.kind = kind;
    record.seed = seed;
    record.x = x;
    record.y = y;
    record.spread = spread;
    record.strength = strength;
    record.colour = colour;
    this.list.push(record);
  }
}
