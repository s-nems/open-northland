import { clamp } from '../../math.js';
import { ONE } from '../../projection/index.js';
import { readNumField } from '../../snapshot/index.js';
import type { StaticDrawFields } from '../draw-item.js';
import { readStockpile } from './stockpile-readers.js';
import { readVehicleStaticFields } from './vehicle-readers.js';

function readBuildingType(components: Readonly<Record<string, unknown>>): number | undefined {
  return readNumField(components, 'Building', 'buildingType');
}

function readBuildingLevel(components: Readonly<Record<string, unknown>>): number | undefined {
  return readNumField(components, 'Building', 'level');
}

/** What the building art tables key a house on: the tribe whose skins draw it and, where it stands as a
 *  house record of its own, that record. */
export interface BuildingArtKey {
  readonly tribe: number;
  readonly record?: string | undefined;
}

/** The art key of a `Building.look`, which the content's looks answer; undefined for a look it lacks. */
export type BuildingArtOf = (look: number) => BuildingArtKey | undefined;

/** The building art reads a house through this reader alone: its look's art key, or undefined for a
 *  snapshot entity without a look or a renderer given no {@link BuildingArtOf}. */
export function readBuildingArt(
  components: Readonly<Record<string, unknown>>,
  artOf: BuildingArtOf | undefined,
): BuildingArtKey | undefined {
  const look = readNumField(components, 'Building', 'look');
  return look === undefined ? undefined : artOf?.(look);
}

function readPalisadeGfxIndex(components: Readonly<Record<string, unknown>>): number | undefined {
  return readNumField(components, 'Palisade', 'gfxIndex');
}

function isFinishedGate(components: Readonly<Record<string, unknown>>): boolean {
  const palisade = components.Palisade as { gate?: unknown } | undefined;
  return palisade?.gate !== undefined && palisade.gate !== null && !('UnderConstruction' in components);
}

/** Whether a builder has claimed an unfinished wall segment, which puts up its work flag. */
export function readPalisadeClaimed(components: Readonly<Record<string, unknown>>): boolean {
  const palisade = components.Palisade as { reservation?: unknown } | undefined;
  return palisade?.reservation !== undefined && palisade.reservation !== null;
}

export function readRoadSiteClaimed(components: Readonly<Record<string, unknown>>): boolean {
  const site = components.RoadSite as { reservation?: unknown } | undefined;
  return site?.reservation !== undefined && site.reservation !== null;
}

/**
 * A wall post's visible source-state percentage. Wall art is a durability ladder: finished damaged
 * posts descend with Health, while an unfinished site also cannot appear further along than its build
 * progress. `undefined` means the full-height, full-health frame.
 */
export function readPalisadeStatePct(components: Readonly<Record<string, unknown>>): number | undefined {
  const palisade = components.Palisade as { built?: unknown } | undefined;
  const builtPct =
    palisade !== undefined &&
    typeof palisade.built === 'number' &&
    Number.isFinite(palisade.built) &&
    palisade.built < ONE
      ? clamp(Math.floor((palisade.built * 100) / ONE), 0, 99)
      : undefined;
  const health = components.Health as { hitpoints?: unknown; max?: unknown } | undefined;
  const hpPct =
    health !== undefined &&
    typeof health.hitpoints === 'number' &&
    typeof health.max === 'number' &&
    Number.isFinite(health.hitpoints) &&
    Number.isFinite(health.max) &&
    health.max > 0 &&
    health.hitpoints < health.max
      ? clamp(Math.floor((health.hitpoints * 100) / health.max), 0, 99)
      : undefined;
  if (builtPct === undefined) return hpPct;
  if (hpPct === undefined) return builtPct;
  return Math.min(builtPct, hpPct);
}

/**
 * An under-construction building's progress as a whole percent (0..99), or `undefined` when it is
 * finished, unreadable, or upgrading - an upgrade reads {@link readUpgradePct} instead, so the old-tier
 * body keeps drawing under the upgrade overlay rather than the from-scratch stages.
 */
export function readBuiltPct(components: Readonly<Record<string, unknown>>): number | undefined {
  if ('Upgrading' in components) return undefined;
  return risingPct(components);
}

/**
 * An upgrading building's progress as a whole percent (0..99), or `undefined` when it is not
 * mid-upgrade. Mutually exclusive with {@link readBuiltPct} by construction.
 */
export function readUpgradePct(components: Readonly<Record<string, unknown>>): number | undefined {
  if (!('Upgrading' in components)) return undefined;
  return risingPct(components);
}

/** The type an upgrading building rises into, or `undefined` when it is not mid-upgrade. */
export function readUpgradeTypeId(components: Readonly<Record<string, unknown>>): number | undefined {
  const upgrading = components.Upgrading as { target?: unknown } | undefined;
  return typeof upgrading?.target === 'number' ? upgrading.target : undefined;
}

/** The shared read behind the two above: `Building.built`, a fixed-point fraction of ONE, floored to a
 *  0..99 percent so a nearly-done site never reads as finished. `undefined` once `built >= ONE`. */
function risingPct(components: Readonly<Record<string, unknown>>): number | undefined {
  const b = components.Building as { built?: unknown } | undefined;
  if (b === undefined || typeof b.built !== 'number' || !Number.isFinite(b.built) || b.built >= ONE) {
    return undefined;
  }
  return clamp(Math.floor((b.built * 100) / ONE), 0, 99);
}

/** Damage relative to the built pool, so an unharmed foundation stays pristine. An upgrade keeps
 * its standing health pool while its new tier rises. */
export function readHpFraction(components: Readonly<Record<string, unknown>>): number | undefined {
  const h = components.Health as { hitpoints?: unknown; max?: unknown } | undefined;
  if (
    h === undefined ||
    typeof h.hitpoints !== 'number' ||
    typeof h.max !== 'number' ||
    !Number.isFinite(h.hitpoints) ||
    !Number.isFinite(h.max) ||
    h.max <= 0
  )
    return undefined;
  const built = readNumField(components, 'Building', 'built');
  const ceiling =
    built !== undefined && Number.isFinite(built) && built < ONE && !('Upgrading' in components)
      ? Math.max(1, Math.floor((h.max * Math.max(0, built)) / ONE))
      : h.max;
  return h.hitpoints >= ceiling ? undefined : clamp(h.hitpoints / ceiling, 0, 1);
}

/**
 * Whether a building is mid production cycle. The `Production` component exists exactly while a cycle
 * runs, so its presence is the whole signal - its `elapsed`/`duration` counters stay sim-internal.
 */
export function readProducing(components: Readonly<Record<string, unknown>>): boolean {
  return 'Production' in components;
}

function readResourceGood(components: Readonly<Record<string, unknown>>): number | undefined {
  return readNumField(components, 'Resource', 'goodType');
}

/**
 * A resource node's render-variant tag: `Resource.gfxIndex`, the exact `[GfxLandscape]` record a decoded
 * map spawned it from ("pine 02", not the good's representative "yew 01"). An opaque app-numbered index
 * the sim never interprets; `undefined` for an admin- or scene-spawned node.
 */
function readResourceGfxIndex(components: Readonly<Record<string, unknown>>): number | undefined {
  return readNumField(components, 'Resource', 'gfxIndex');
}

/**
 * The visual fill level of a mined deposit: an integer in `[1, levels]`, `levels` when full and `0` for
 * an exhausted or mis-stamped deposit. Rounding up keeps a barely-drained deposit on its full frame and
 * shows the dregs only on the last unit. Level `k` draws mine gfx state `k`, authored fullest at the top.
 */
export function depositVisualLevel(remaining: number, initial: number, levels: number): number {
  if (remaining <= 0 || initial <= 0 || levels <= 0) return 0;
  return clamp(Math.ceil((remaining * levels) / initial), 1, levels);
}

/**
 * A mined node's, crop's or growing tree's visual ladder - the current `level` and the `levels`
 * denominator it is out of, returned together so the two can never drift - or `undefined` for a plain
 * node. A sown `Crop` and a growing tree use their growth stage as the level directly: stage `k` draws gfx
 * state `k` (the wheat record's 5 states are authored smallest-at-1 to ripe-at-5, a tree's sapling-at-1
 * to full-at-3).
 */
function readResourceLadder(
  components: Readonly<Record<string, unknown>>,
): { level: number; levels: number } | undefined {
  const crop = components.Crop as { stage?: unknown; stages?: unknown } | undefined;
  if (crop !== undefined && typeof crop.stage === 'number' && typeof crop.stages === 'number') {
    return { level: clamp(crop.stage, 1, crop.stages), levels: crop.stages };
  }
  const tree = components.TreeGrowth as { level?: unknown; levels?: unknown } | undefined;
  if (tree !== undefined && typeof tree.level === 'number' && typeof tree.levels === 'number') {
    return { level: clamp(tree.level, 1, tree.levels), levels: tree.levels };
  }
  const deposit = components.MineDeposit as { initial?: unknown; levels?: unknown } | undefined;
  const res = components.Resource as { remaining?: unknown } | undefined;
  if (deposit === undefined || typeof deposit.initial !== 'number' || typeof deposit.levels !== 'number') {
    return undefined;
  }
  if (res === undefined || typeof res.remaining !== 'number') return undefined;
  return {
    level: depositVisualLevel(res.remaining, deposit.initial, deposit.levels),
    levels: deposit.levels,
  };
}

/** A stump's `Stump.goodType` - the resource it is the remains of (a chopped tree → wood). */
function readStumpGood(components: Readonly<Record<string, unknown>>): number | undefined {
  return readNumField(components, 'Stump', 'goodType');
}

/** `BerryBush.stage` as the 1-based index into a bush binding's three-frame list (bare, flowering, ripe). */
const BERRY_STAGE_LEVEL: Readonly<Record<string, number>> = { bare: 1, flowering: 2, ripe: 3 };

/** A berry bush's growth draw level from `BerryBush.stage`, or `undefined` for an unknown or malformed
 *  stage, which draws the binding's default frame rather than a bogus level. */
export function readBerryBushLevel(components: Readonly<Record<string, unknown>>): number | undefined {
  const b = components.BerryBush as { stage?: unknown } | undefined;
  if (b === undefined || typeof b.stage !== 'string') return undefined;
  return BERRY_STAGE_LEVEL[b.stage] ?? undefined;
}

/** A berry bush's render variant: the fruited-bush `[GfxLandscape]` record it was spawned from
 *  (`BerryBush.gfxIndex`), or `undefined` for a scene- or synthetic bush with no variant tag. */
export function readBerryBushGfxIndex(components: Readonly<Record<string, unknown>>): number | undefined {
  return readNumField(components, 'BerryBush', 'gfxIndex');
}

/** A closed or opened chest's render variant, or `undefined` for a scene chest with no variant tag. */
function readChestGfxIndex(components: Readonly<Record<string, unknown>>): number | undefined {
  return readNumField(components, 'Chest', 'gfxIndex') ?? readNumField(components, 'OpenedChest', 'gfxIndex');
}

/** The switched-on `HouseLandscapeOverlays` slots as a bit mask. A snapshot carries the sim's slot Map
 *  as its plain `[slot, active]` entry list. */
function readLandscapeOverlayMask(components: Readonly<Record<string, unknown>>): number {
  const overlays = components.HouseLandscapeOverlays as
    | { slots?: readonly (readonly [number, boolean])[] }
    | undefined;
  let mask = 0;
  for (const [slot, active] of overlays?.slots ?? []) if (active) mask |= 1 << slot;
  return mask;
}

const STATIC_DRAW_KEYS = [
  'landscapeOverlayMask',
  'typeId',
  'hpFrac',
  'builtPct',
  'goodType',
  'fill',
  'level',
  'levels',
  'gfxIndex',
  'record',
  'tribe',
  'palisadePosts',
  'palisadeSite',
  'roadSite',
  'facing',
  'player',
] as const;
// A key missing from STATIC_DRAW_KEYS makes _UncopiedKey non-never and fails to compile here, so a new
// StaticDrawFields entry cannot be silently dropped by the hand copy below.
type _UncopiedKey = Exclude<keyof StaticDrawFields, (typeof STATIC_DRAW_KEYS)[number]>;
const _allKeysListed: [_UncopiedKey] extends [never] ? true : _UncopiedKey = true;
void _allKeysListed;

/** Copy the present {@link StaticDrawFields} of `source` onto `target` in place, leaving absent fields
 *  absent (exactOptionalPropertyTypes) so a fog ghost re-emits exactly what it captured. */
export function copyStaticFields(target: StaticDrawFields, source: StaticDrawFields): void {
  for (const key of STATIC_DRAW_KEYS) copyStaticField(target, source, key);
}

function copyStaticField<K extends keyof StaticDrawFields>(
  target: StaticDrawFields,
  source: StaticDrawFields,
  key: K,
): void {
  const value = source[key];
  if (value !== undefined) target[key] = value;
}

/**
 * Assign the {@link StaticDrawFields} a building / resource / stump / chest / goods heap / vehicle draws by onto
 * `target` in place - no intermediate object, so the per-frame scene build allocates nothing - omitting
 * absent facts. The one place that choice lives, so the live scene build and the fog-ghost capture
 * cannot drift apart.
 */
export function assignStaticFields(
  target: StaticDrawFields,
  kind: 'building' | 'palisade' | 'resource' | 'stump' | 'chest' | 'stockpile' | 'vehicle',
  components: Readonly<Record<string, unknown>>,
  buildingArt?: BuildingArtOf,
): void {
  switch (kind) {
    case 'vehicle':
      readVehicleStaticFields(target, components);
      return;
    case 'building': {
      target.landscapeOverlayMask = readLandscapeOverlayMask(components);
      const hpFrac = readHpFraction(components);
      if (hpFrac !== undefined) target.hpFrac = hpFrac;
      const typeId = readBuildingType(components);
      if (typeId !== undefined) target.typeId = typeId;
      const art = readBuildingArt(components, buildingArt);
      if (art !== undefined) {
        target.tribe = art.tribe;
        if (art.record !== undefined) target.record = art.record;
      }
      const level = readBuildingLevel(components);
      if (level !== undefined) target.level = level;
      const builtPct = readBuiltPct(components);
      if (builtPct !== undefined) target.builtPct = builtPct;
      // A ship yard site draws its ship in its owner's colour.
      const player = readNumField(components, 'Owner', 'player');
      if (player !== undefined) target.player = player;
      return;
    }
    case 'palisade': {
      const player = readNumField(components, 'Owner', 'player');
      if (player !== undefined) target.player = player;
      const gfxIndex = readPalisadeGfxIndex(components);
      if (gfxIndex !== undefined) target.gfxIndex = gfxIndex;
      // Gate art has one state at every health, so a hurt gate takes the building damage look where a
      // post descends its durability ladder instead.
      if (isFinishedGate(components)) {
        const hpFrac = readHpFraction(components);
        if (hpFrac !== undefined) target.hpFrac = hpFrac;
      }
      const builtPct = readPalisadeStatePct(components);
      if (builtPct !== undefined) target.builtPct = builtPct;
      return;
    }
    case 'resource': {
      const goodType = readResourceGood(components);
      if (goodType !== undefined) target.goodType = goodType;
      const ladder = readResourceLadder(components);
      if (ladder !== undefined) {
        target.level = ladder.level;
        target.levels = ladder.levels;
      }
      const gfxIndex = readResourceGfxIndex(components);
      if (gfxIndex !== undefined) target.gfxIndex = gfxIndex;
      return;
    }
    case 'stump': {
      const goodType = readStumpGood(components);
      if (goodType !== undefined) target.goodType = goodType;
      return;
    }
    case 'chest': {
      const gfxIndex = readChestGfxIndex(components);
      if (gfxIndex !== undefined) target.gfxIndex = gfxIndex;
      return;
    }
    case 'stockpile': {
      const player = readNumField(components, 'Owner', 'player');
      if (player !== undefined) target.player = player;
      const { goodType, fill } = readStockpile(components);
      if (goodType !== undefined) target.goodType = goodType;
      if (fill !== undefined) target.fill = fill;
      return;
    }
    default: {
      const _exhaustive: never = kind;
      void _exhaustive;
    }
  }
}
