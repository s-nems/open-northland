import type { WaveLoop } from './wave-loop.js';

/**
 * A plain bob id draws from the kind's default atlas layer; a `{ layer, bob }` draws from that named
 * family atlas, which has its own frame-id space.
 */
export type LayeredBobRef = number | { readonly layer: string; readonly bob: number };

export type BuildingBobRef = LayeredBobRef;

export interface BuildingDraw {
  readonly bob: number;
  readonly layer?: string;
}

/**
 * One stage of a building look: its finished body in each palette skin, in its house record's palette
 * order, and the landscape overlay slots the stage's record level lists. Original behavior: a building
 * draws `skins[id % count]` by its creation-order id.
 */
export interface LookStageArt {
  readonly bodies: readonly BuildingBobRef[];
  readonly landscapeOverlays?: readonly BuildingLandscapeOverlayRef[];
}

/** How one building look draws: the art of the house record it stands as. A lane listed per palette skin
 *  draws the skin a building's id picks, as {@link LookStageArt.bodies} does. */
export interface LookArt {
  /** The `Building.level` of the look's first stage: its type's rung in its upgrade chain. */
  readonly level: number;
  /** The tribe of the `[GfxHouse]` record the look draws, whose vehicle a yard site of it rises as. */
  readonly tribe?: number;
  readonly stages: readonly LookStageArt[];
  /**
   * The `[GfxHouse]` `GfxBobConstructionLayer` from-scratch rows per skin, in the source's stacking (file)
   * order. Absent, a site keeps its finished-body draw at every progress.
   */
  readonly construction?: readonly (readonly ConstructionLayerRef[])[];
  /**
   * The `GfxBobConstructionLayer` `upgrade === 1` rows per skin, whose bobs are the body of the next tier
   * `typeId`: an upgrade to any other tier rises its target's construction stack around the old body.
   */
  readonly upgrade?: {
    readonly typeId: number;
    readonly skins: readonly (readonly ConstructionLayerRef[])[];
  };
  /** The `[GfxHouse]` type-4 `GfxOverlay` per skin. The original lists overlays only for the finished
   *  body, so a building under construction draws none. */
  readonly overlay?: readonly BuildingOverlayRef[];
  /** The look a house of this look stands as once upgraded, by the type of each tier above it. */
  readonly upgrades?: Readonly<Record<number, number>>;
}

/** The building binding: each look's art by its row in the content's `buildingLooks`. A look without art
 *  draws `default`. */
export interface BuildingLookBinding {
  readonly byLook: readonly (LookArt | undefined)[];
  readonly default: BuildingBobRef;
  /** The open-door bob of each finished body that has one (`Gfxdoorbobid`), keyed by the body's
   *  `bobKey` and drawn from the body's own layer. */
  readonly doorByBody?: Readonly<Record<string, number>>;
}

export interface BuildingOverlayRef {
  readonly layer?: string;
  /** The still frame drawn while not producing (source state 0). */
  readonly idle?: number;
  /** The spin-cycle frames drawn while producing (source state 1), in source order. */
  readonly working?: readonly number[];
  /** Sim ticks per spin frame (default 1). */
  readonly ticksPerFrame?: number;
}

/** One stage of a construction or upgrade stack. Each stack reads the window its own way: a
 *  construction stage draws from `fromPct` until covered, an upgrade stage only within `[fromPct,
 *  toPct]`. */
export interface ConstructionLayerRef {
  readonly bob: number;
  readonly layer?: string;
  /** The stage's shadow bob, on the stage's own page. */
  readonly shadowBob?: number;
  readonly fromPct: number;
  readonly toPct: number;
}

/** A node level whose record loops its frames (a tree, a field, a mine in the wind), played one frame
 *  per tick from a per-node phase, as the map-object layer plays the same record. */
export interface ResourceLoopRef {
  /** The family atlas, absent for the kind's default layer, as on a bare {@link LayeredBobRef}. */
  readonly layer?: string;
  readonly frames: WaveLoop<number>;
}

/** One level of a node's empty-to-full ladder: a still frame or a loop. */
export type ResourceLevelRef = LayeredBobRef | ResourceLoopRef;

/** Per-good bob binding for a `[GfxLandscape]` object family. */
export interface ResourceTypeBinding {
  /** Flat landscape records stay below roads and standing sprites after harvesting starts. */
  readonly flatByGood?: Readonly<Record<number, boolean>>;
  readonly flatByGfxIndex?: Readonly<Record<number, boolean>>;
  /** Node frames per `Resource.goodType`, ordered empty to full (`state 1` first). A `null` entry is a
   *  data-pinned invisible level: that level draws nothing, deliberately not the placeholder, which
   *  flags a missing binding instead. */
  readonly byGood: Readonly<Record<number, readonly (ResourceLevelRef | null)[]>>;
  /**
   * Node frames keyed by the exact `[GfxLandscape]` record index, in the same order as {@link byGood}.
   * Wins over the per-good entry so a decoded map keeps its species variety; an unbound variant falls
   * back per-good rather than borrowing a wrong frame.
   */
  readonly byGfxIndex?: Readonly<Record<number, readonly (ResourceLevelRef | null)[]>>;
  /** This binding's own representative frame, drawn for a good absent from {@link byGood}. */
  readonly default: LayeredBobRef;
}

/** The original wall-post records, keyed by exact `[GfxLandscape]` index. Each list runs from the
 *  shortest construction post to the completed full-height post. */
export interface PalisadeBinding {
  readonly byGfxIndex: Readonly<Record<number, readonly LayeredBobRef[]>>;
  /** The same frames from each team colour's `player_NN` bake, indexed by colour slot: the original draws
   *  an owned wall through its owner's palette. A missing slot or record falls back to {@link byGfxIndex}. */
  readonly byPlayer?: readonly (Readonly<Record<number, readonly LayeredBobRef[]>> | undefined)[];
  /** The source record order cycled by the two connection posts. */
  readonly variantOrder?: readonly number[];
  readonly default: LayeredBobRef;
}

/** Each frame's own offsets carry the pivot, so a board draws at the post's feet anchor. */
export interface SignpostBinding {
  readonly post: LayeredBobRef;
  /** Index = the scene collector's angle bucket. */
  readonly boards: readonly LayeredBobRef[];
  /**
   * The same frames from that player's baked `ls_guidepost.player_NN` atlas, indexed by owner slot: the
   * original draws a guidepost through the owner's full palette, and its graded edge alpha rules out
   * the characters' indexed LUT path. A missing slot falls back to this binding's own frames.
   */
  readonly byPlayer?: readonly (SignpostBinding | undefined)[];
}

/** The looping `[GfxLandscape]` effects the in-house programs stage beside their workers, each keyed by
 *  the record's `EditName` the program names, with its lowest state's whole frame list. */
export interface CraftFxBinding {
  readonly byName: Readonly<Record<string, CraftFxLoopRef>>;
}

export interface CraftFxLoopRef {
  readonly layer: string;
  /** Played one frame per tick, as the map-object layer plays a looping landscape record. */
  readonly frames: WaveLoop<number>;
}

export interface StockpileBinding {
  /** Heap frames per `goodType`, ordered fewest to most units. */
  readonly byGood: Readonly<Record<number, readonly LayeredBobRef[]>>;
  /** The delivery-flag wave loop drawn for a pile holding no goods, stepped at the shared flag cadence. */
  readonly flag: WaveLoop<LayeredBobRef>;
  /** Work flags indexed by session colour slot. */
  readonly flagsByPlayer?: Readonly<Record<number, WaveLoop<LayeredBobRef>>>;
  /** Fallback frame for a held pile whose good has no bound heap frames, drawn at any fill. */
  readonly default: LayeredBobRef;
}

export interface BuildingLandscapeOverlayRef {
  readonly slot: number;
  readonly layer: string;
  readonly frames: readonly number[];
  readonly x: number;
  readonly y: number;
  readonly animated: boolean;
}
