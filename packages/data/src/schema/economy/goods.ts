import { z } from 'zod';
import { EquipClass } from '../actors/equipment.js';
import { AtomicId, Provenance, TypeId } from '../record.js';

/**
 * Atomic ids that act on a good, keyed by role (`goodtypes` `atomicFor*`). The good is the atomic's
 * object: `harvest` takes it from the map, `plant`/`cultivate` grow it, `produce` makes it.
 */
export const GoodAtomics = z.strictObject({
  harvest: AtomicId.optional(),
  cultivate: AtomicId.optional(),
  plant: AtomicId.optional(),
  produce: AtomicId.optional(),
});
export type GoodAtomics = z.infer<typeof GoodAtomics>;

/**
 * A good paired with a positive per-cycle quantity. Every source encodes these as a flat id list where a
 * repeated id is the amount (`… 1 1 14 14 …` = 2×good1 + 2×good14), collapsed here in first-seen order.
 */
export const GoodQuantity = z.strictObject({
  goodType: TypeId,
  amount: z.number().int().positive(),
});
export type GoodQuantity = z.infer<typeof GoodQuantity>;

export const ProductionInput = GoodQuantity;
export type ProductionInput = GoodQuantity;

/**
 * The `[goodtype]` boolean flags. Not exclusive: a produced good can also be a recipe input.
 */
export const GoodClassification = z.strictObject({
  /** `isProducedOnMapFlag` - a raw good gathered from the map. */
  producedOnMap: z.boolean().default(false),
  /** `isProducedInHouseFlag` - a good produced in a workplace. */
  producedInHouse: z.boolean().default(false),
  /** `isInputGoodFlag` - consumable as an input by some production recipe. */
  inputGood: z.boolean().default(false),
});
export type GoodClassification = z.infer<typeof GoodClassification>;

/**
 * A raw good's three-stage gathering chain from the `[goodtype]` `landscapeTo*` fields: the
 * {@link LandscapeType} states a cell passes through, `tree(4) → trunk(6) → wood(7)`. An absent stage
 * means the source omits that lane (honey has no {@link harvest}).
 */
export const GoodGathering = z.strictObject({
  /** `landscapeToHarvest` - the source landscape a settler works (a `tree`/`rock`/`mine`). */
  harvest: TypeId.optional(),
  /** `landscapeToPickup` - the intermediate the harvested cell becomes (a `trunk`/`ore`). */
  pickup: TypeId.optional(),
  /** `landscapeToStore` - the finished good resting on the ground before it is stocked. */
  store: TypeId.optional(),
  /** `isBioLandscapeFlag` - living/growing landscapes (trees, herb) vs mined (stone, ore). */
  bioLandscape: z.boolean().default(false),
  /**
   * Observed calibration - units a standing node drops whole as its ground trunk once felled; `> 0` marks
   * a fell-whole good (wood), `0` (the extractor default) a unit-by-unit gather. The strokes that fell it
   * come from the trade's experience track, not from here.
   */
  yieldPerNode: z.number().int().nonnegative().default(0),
  /**
   * Observed calibration - fallback units a mined deposit holds for a spawn with no `[GfxLandscape]`
   * record behind it. No readable per-good field pins it: `landscapetypes.ini` `maximumValency` is a
   * per-cell valency, not the per-record `[GfxLandscape]` `LogicMaximumValency` that sizes a decoded
   * map's placements. `> 0` marks a mined good; `0` (the extractor default) means not mined.
   */
  depositSize: z.number().int().nonnegative().default(0),
  /**
   * Discrete fill states a mined deposit steps down through as it empties: the harvest `[GfxLandscape]`
   * record's own state count, which the extractor does not yet join, so `0` leaves it to the spawn site.
   */
  depositLevels: z.number().int().nonnegative().default(0),
});
export type GoodGathering = z.infer<typeof GoodGathering>;

/**
 * A field-farmed good's sow, water and reap parameters (wheat), distinct from {@link GoodGathering}.
 * The original wires the loop's vocabulary in readable data (`goodtypes.ini` wheat
 * `atomicForPlanting 34`/`atomicForCultivating 35`/`atomicForHarvesting 29`, `landscapetypes.ini`
 * 27/28/29 = growing/harvested/pile) but not its field area, so every number except {@link stages} is a
 * calibration constant.
 */
export const GoodFarming = z.strictObject({
  /** Growth stages a sown field passes before ripe. Extracted, not observed: `landscapetypes.ini` wheat
   *  (growing) `maximumValency 5`, matching the `[GfxLandscape]` record's 5 growth frames. */
  stages: z.number().int().positive(),
  /** Units a ripe field drops (as a ground sheaf) when reaped. */
  yieldPerField: z.number().int().positive(),
  /** How far from the work centre (the farm, or its sower's flag) fields are sown and tended, in half-cell
   *  nodes. */
  fieldRadius: z.number().int().positive(),
  /** Fields one plot keeps standing at once, whatever its crew size. */
  maxFields: z.number().int().positive(),
});
export type GoodFarming = z.infer<typeof GoodFarming>;

export const HomeQualityEffect = z.enum(['cooking', 'lodging', 'piety']);
export type HomeQualityEffect = z.infer<typeof HomeQualityEffect>;

/** What every household good states, whatever it serves. */
const homeQualityDelivery = {
  /** Quality points credited when one carried unit reaches the home. */
  deliveryValue: z.number().int().positive(),
  /** Zero-based home upgrade level required to request and use this good. */
  minimumHomeLevel: z.number().int().nonnegative(),
};

/** Quality points the piece an extra family lives on loses to each of that family's activities. */
export const LodgingWear = z.strictObject({
  /** The couple beginning to make a child in the home. */
  child: z.number().int().positive(),
  /** A member starting a sleep in the home. */
  sleep: z.number().int().positive(),
  /** A member starting a meal off the home's own larder. */
  meal: z.number().int().positive(),
});
export type LodgingWear = z.infer<typeof LodgingWear>;

/**
 * A durable good delivered to a family's home and used there. Cooking and piety spend one `useCost` per
 * matching action. Lodging houses extra families, one delivered unit to a family: the home keeps one spare
 * unit per `furnishedFamilies` of its building type, and each extra family wears the unit it lives on.
 */
export const HomeQuality = z.discriminatedUnion('effect', [
  z.strictObject({
    effect: z.enum(['cooking', 'piety']),
    ...homeQualityDelivery,
    /** Maximum quality points retained by one home. */
    capacity: z.number().int().positive(),
    /** A home requests another unit while its stored quality is below this value. */
    fetchBelow: z.number().int().nonnegative(),
    /** Quality points spent by one matching household action. */
    useCost: z.number().int().positive(),
  }),
  z.strictObject({
    effect: z.literal('lodging'),
    ...homeQualityDelivery,
    wear: LodgingWear,
  }),
]);
export type HomeQuality = z.infer<typeof HomeQuality>;
export type HomeQualityUse = HomeQuality;

export const GoodType = z.strictObject({
  typeId: TypeId,
  id: z.string(), // human-readable slug, e.g. "wood"
  name: z.string().optional(),
  weight: z.number().default(0),
  atomics: GoodAtomics.default({}),
  /**
   * `landscapetype` - the {@link LandscapeType} representing this good as a placed object on the map.
   * Present on every good: a gathered good's equals its {@link GoodGathering.store} stage (`wood`=7), a
   * produced good's is a distinct dropped-good type, and a good with no map form (vehicle/animal token)
   * carries the `void` type (1).
   */
  landscapeType: TypeId.optional(),
  /** The map-gathering pipeline when this is a raw map-gathered good; omitted for a produced good. */
  gathering: GoodGathering.optional(),
  /** Field-cultivation parameters when this good is field-farmed (wheat); such a good also carries the
   *  plant/cultivate/harvest {@link atomics}. */
  farming: GoodFarming.optional(),
  /** Household use calibrated from the original; absent for ordinary wares. */
  homeQuality: HomeQuality.optional(),
  /** Input goods and per-cycle amounts consumed to produce this good (`goodtypes`
   *  `productionInputGoods`); empty for a raw good. */
  productionInputs: z.array(ProductionInput).default([]),
  classification: GoodClassification.prefault({}),
  /** Present only on equippable goods (original ids 30-55: shoes, tools, armour, weapons, mead, potions,
   *  amulets); omitted for economy goods. */
  equip: EquipClass.optional(),
  /** For a compiled map item: the base good whose world pile and carried art it reuses when it has
   *  no art of its own. Presentation only; the sim never reads it. */
  artBase: z.string().min(1).max(64).optional(),
  /**
   * The `vehicle`-kind house a workshop opens when its product is this good (59 handcart .. 63 catapult
   * to houses 42..46). Its presence marks a vehicle good: never stocked, built on a yard instead. The
   * pairing follows the shared `VEHICLE_*` suffix of the `GOOD_TYPE_` and `HOUSE_TYPE_` defines in
   * `logicdefines.inc`; the original's own join is unconfirmed.
   */
  vehicleHouse: TypeId.optional(),
  source: Provenance.optional(),
});
export type GoodType = z.infer<typeof GoodType>;

/**
 * Whether a good is grown on the map rather than gathered or manufactured indoors. The signal is the
 * three cultivation atomics present together (`atomicForPlanting`/`Cultivating`/`Harvesting`), which
 * wheat, herb, and mushroom carry.
 */
export function hasFieldFarmAtomics(good: GoodType): boolean {
  const { plant, cultivate, harvest } = good.atomics;
  return plant !== undefined && cultivate !== undefined && harvest !== undefined;
}
