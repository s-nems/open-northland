import type { GateMode } from '../../components/palisade.js';
import type { Paper } from '../../components/players/papers.js';
import type { Entity } from '../../ecs/world.js';

/** Commands that place or remove world fixtures, stores, resources, and loose goods. Coordinates are
 *  half-cell nodes. */
export type PlacementCommand =
  | PlaceBuildingCommand
  | PlaceResourceCommand
  | PlacePalisadeCommand
  | DropGoodCommand
  | UpgradeBuildingCommand
  | CancelUpgradeCommand
  | DemolishCommand
  | DemolishSignpostCommand
  | DemolishPalisadeCommand
  | ConvertPalisadeGateCommand
  | SetPalisadeGateCommand
  | SetPalisadeGateModeCommand
  | PlaceRoadSiteCommand
  | CancelRoadSiteCommand;

/** The placements a player seat may issue for itself; the rest are world edits only trusted setup or
 *  the admin channel may make. */
export type PlayerPlacementCommand =
  | PlayerPlaceBuildingCommand
  | PlacePalisadeCommand
  | UpgradeBuildingCommand
  | CancelUpgradeCommand
  | DemolishCommand
  | DemolishSignpostCommand
  | DemolishPalisadeCommand
  | ConvertPalisadeGateCommand
  | SetPalisadeGateCommand
  | SetPalisadeGateModeCommand
  | PlaceRoadSiteCommand
  | CancelRoadSiteCommand;

/** Place one data-described wall segment at a half-cell node. `gfxIndex` selects the map catalog row,
 * which must carry `ScriptLandscapeType.wall`; seat envelopes own the segment and start it unfinished. */
export interface PlacePalisadeCommand {
  readonly kind: 'placePalisade';
  readonly gfxIndex: number;
  readonly x: number;
  readonly y: number;
  readonly tribe: number;
  readonly owner?: number;
  /** Trusted map setup may place an already-standing neutral or owned wall. */
  readonly underConstruction?: boolean;
  /** Trusted authored-map durability in hitpoints; ignored for a construction site. */
  readonly hitpoints?: number;
  /** Trusted: the authored map placement this wall stands for, so a script removing it razes the wall. */
  readonly landscapeId?: number;
  readonly force?: boolean;
  /** Stand where a building only keeps room for its upgrade; that upgrade razes the segment. */
  readonly overUpgradeGround?: boolean;
  /** Map AI only: the blocker and wall stamps the site may stand over, node by node, where the map
   *  stood the seat's wall. */
  readonly waivedGround?: readonly PalisadeGroundWaiver[];
}

/** On one body node of a wall site, how many blocker and other wall stamps the site may stand over. */
export interface PalisadeGroundWaiver {
  readonly x: number;
  readonly y: number;
  readonly obstacle: number;
  readonly walls: number;
}

/** Order a road on one half-cell node: a site a builder lays with the road's stone. Seat envelopes own
 *  the site. */
export interface PlaceRoadSiteCommand {
  readonly kind: 'placeRoadSite';
  readonly x: number;
  readonly y: number;
  readonly tribe: number;
  readonly owner?: number;
  /** Trusted setup only: skip the ground and blocker test, never the one-site-per-node rule. */
  readonly force?: boolean;
  /** Run where a building only keeps room for its upgrade; that upgrade lifts the road. */
  readonly overUpgradeGround?: boolean;
  /** Trusted only: lay the road at once instead of ordering a site. */
  readonly laid?: boolean;
}

/** Withdraw a road site not yet laid; any stone already delivered drops beside it. */
export interface CancelRoadSiteCommand {
  readonly kind: 'cancelRoadSite';
  readonly roadSite: Entity;
}

export interface DemolishPalisadeCommand {
  readonly kind: 'demolishPalisade';
  readonly palisade: Entity;
}

export interface SetPalisadeGateModeCommand {
  readonly kind: 'setPalisadeGateMode';
  readonly palisade: Entity;
  readonly mode: GateMode;
}

export interface SetPalisadeGateCommand {
  readonly kind: 'setPalisadeGate';
  readonly palisade: Entity;
  readonly open: boolean;
}

/** Cut a completed closed gate into the centre of a qualifying five-wall span, clearing its two
 * neighbours and leaving the outer pair standing. */
export interface ConvertPalisadeGateCommand {
  readonly kind: 'convertPalisadeGate';
  readonly palisade: Entity;
  readonly gfxIndex: number;
}

/**
 * Place a {@link Building} standing as `look`, a row of `content.buildingLooks` that names its type, at
 * (x,y), fully built (`built = ONE`) unless `underConstruction` is set. A look the content has no row for
 * places nothing. A type with an empty `construction` cost (the headquarters) finishes on its first
 * construction tick. A vehicle house placed fully built stands as its vehicle instead.
 */
interface PlaceBuildingFields {
  readonly kind: 'placeBuilding';
  readonly look: number;
  readonly x: number;
  readonly y: number;
  /** Seat placements default to true; only trusted origins may request false. */
  readonly underConstruction?: boolean;
  /** The player that owns this building (a slot in `[0, MAX_PLAYERS)`; stamps an `Owner`). An explicit
   *  out-of-range value rejects the command. A seat's order builds for its own seat: an omitted owner
   *  is filled with the seat as the order is queued, and one naming another seat places nothing. A
   *  trusted origin omits it for a neutral building. */
  readonly owner?: number;
  /**
   * Spend one of the owner's placing papers on this placement: the building stands finished at once,
   * and a `placeStockedHouse` paper also fills each slot of a good it consumes to capacity. The paper
   * must be a placing kind the owner holds, and a house paper must name the look's type; otherwise
   * nothing is placed and nothing is spent. A house paper bypasses the tech gate, as the original's
   * paper window lists the named house whether or not the tribe has unlocked it, and any paper bypasses
   * the contested-ground rule.
   */
  readonly paper?: Paper;
}

/** The `placeBuilding` options only trusted authored setup may set. */
interface AuthoredPlaceBuildingFields {
  /** Skip the tech + ground-collision gates, for map-authored imports (a decoded map's `sethouse`
   *  records) and a script's house. Only an anchor or door on open water still refuses the house. */
  readonly force?: boolean;
  /** Skip only the tech gate; the ground rule still decides (the admin tools' finished building). */
  readonly ignoreTechnology?: boolean;
  /** Seed every stock slot of a fully-built placement to its capacity, the storage factor included.
   *  Ignored for an `underConstruction` site, whose hold accumulates delivered materials instead. */
  readonly fillStock?: boolean;
  /** Authored starting stock (a decoded map's `addgoods`): each entry adds `amount` × `good` on top of
   *  whatever `fillStock` put in the stockpile. Ignored for an `underConstruction`
   *  site, like `fillStock`. */
  readonly initialGoods?: readonly { readonly good: number; readonly amount: number }[];
  /** The {@link import('../../components/missions/mission.js').MissionObjectId} to stamp; omit for a house no
   *  mission addresses. */
  readonly missionId?: number;
  /** The look's stage the house stands at (a wonder's), a decoded map's or the top one of the admin tools'
   *  finished building: the house stands at its type's rung raised by the stage. A stage the look does not
   *  draw stands the rung. */
  readonly stage?: number;
  /** A map's condition for the house: the share of its hit points a finished one starts with, in
   *  percent; ignored for an `underConstruction` site. */
  readonly conditionPct?: number;
  /** A map's own pool for the house in place of its type's, before the building rule sizes it; ignored
   *  for a type that has no hit points. */
  readonly hitpoints?: number;
  /** A map's house that never rises to a higher tier: an `upgradeBuilding` of it is refused. */
  readonly noUpgrade?: boolean;
  /** A map's house with no stock ceiling for the goods its type takes. */
  readonly noStockLimit?: boolean;
}

/** A `placeBuilding` a seat issues: the authored-setup options are unrepresentable. */
export type PlayerPlaceBuildingCommand = PlaceBuildingFields & {
  readonly [K in keyof AuthoredPlaceBuildingFields]?: never;
};

/** A `placeBuilding` as the handler receives it, authored options included. */
export type PlaceBuildingCommand = PlaceBuildingFields & AuthoredPlaceBuildingFields;

/**
 * Place a resource node of `good` at (x,y) through the one mutation seam, so a node dropped while the
 * sim runs stays replay-faithful. The footprint is stamped from `good`'s content record; a `good` with
 * none is skipped.
 */
export interface PlaceResourceCommand {
  readonly landscapeId?: number;
  readonly kind: 'placeResource';
  readonly good: number;
  readonly x: number;
  readonly y: number;
  /** The node's starting yield (its {@link Resource.remaining}). */
  readonly remaining: number;
  /** The atomic a gatherer runs to harvest this node ({@link Resource.harvestAtomic}). */
  readonly harvestAtomic: number;
  /** A felled node (a tree) when true (stamps {@link Felling}). Mutually exclusive with `deposit`; omit
   *  both for a pluck-whole node (a mushroom). */
  readonly felling?: boolean;
  /** A mined deposit (stone/clay/iron/gold): its level ladder (stamps {@link MineDeposit},
   *  `initial` = `remaining`). Mutually exclusive with `felling`. */
  readonly deposit?: { readonly levels: number; readonly infinite?: boolean };
}

/**
 * Drop a loose pile of `amount` × `good` on the ground at (x,y), in the same shape a felled trunk
 * takes, so the existing pickup and delivery machinery hauls it off unchanged. Aimed at a building's
 * body, it lands on the nearest open ground. Skipped for a `good` absent from the content catalog or an
 * `amount <= 0`.
 */
export interface DropGoodCommand {
  readonly kind: 'dropGood';
  readonly good: number;
  readonly x: number;
  readonly y: number;
  readonly amount: number;
}

/**
 * Begin upgrading a built building into a higher tier of its chain: it re-opens as a construction site
 * at the raised tiers' own `construction` costs, keeping its occupants' job and residence bindings, and
 * completion adopts the target tier. Skipped for a building that is dead, still unbuilt, already a site
 * or held to its tier by its map, for a target not above it on its chain, or when a tier up to the
 * target is not tech-unlocked.
 */
export interface UpgradeBuildingCommand {
  readonly kind: 'upgradeBuilding';
  readonly building: Entity;
  /** The building type to raise it to; the next tier when omitted. */
  readonly target?: number;
}

/**
 * Abort an in-flight upgrade: the stashed inventory returns to the stockpile and the building stands
 * again at its previous level. Authored: construction materials already delivered into the site hold
 * are lost.
 */
export interface CancelUpgradeCommand {
  readonly kind: 'cancelUpgrade';
  readonly building: Entity;
}

export interface DemolishCommand {
  readonly kind: 'demolish';
  readonly building: Entity;
}

/** Tear down a standing signpost (the original's "Tear down this signpost" - miscwindow 273). Instant
 *  and free like erecting; skipped for a non-signpost target. */
export interface DemolishSignpostCommand {
  readonly kind: 'demolishSignpost';
  readonly signpost: Entity;
}
