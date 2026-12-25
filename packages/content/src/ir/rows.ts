import type {
  BloodColor,
  BuildingChimneyPoint,
  BuildingHolyFirePoint,
  BuildingLandscapeOverlay,
  BuildingLook,
  BuildingSet,
  CustomItemIcon,
  EquipClass,
  GfxInHouseProgram,
  GfxPattern,
  GfxPatternPointType,
  GfxPatternTransition,
  JobPlays,
  LandscapeAttachArea,
  LandscapeBlockArea,
  ParticleGfx,
  Provenance,
  SoundBank,
  TerrainPattern,
  TrianglePatternType,
  TribeKind,
  VehicleGraphics,
} from '@open-northland/data';

/** One decoded `[bobseq]` sequence: a named frame range in its imagelib's bob pool. */
export interface BobSeqRow {
  readonly name: string;
  readonly start: number;
  readonly length: number;
}

/** One `[gfxanimatomic]` row - an atomic action's directional body animation: `(tribe, job, action)` →
 *  the `bodySeq` bobseq plus the per-facing frame lists a bare bobseq range cannot encode. */
export interface GfxAnimAtomicRow {
  readonly tribe: number;
  readonly job: number;
  readonly action: number;
  /** Absent on a record naming no sequence: its lists then hold bob ids of the tribe's body set. */
  readonly bodySeq?: string;
  readonly headSeq?: string;
  /** Per-facing ordered lists of local frame indices into the `bodySeq` pool, or bob ids when the row
   *  names no sequence (outer length = directions). */
  readonly dirFrames: readonly (readonly number[])[];
  /** `gfxanimmode` - `1` marks a body's looping base wait; `0` is a one-shot motion. */
  readonly mode?: number;
  /** `logicinhouseatomicsubid` - the sub-clip slot an in-house program plays this record from. */
  readonly subId?: number;
}

/** One `[gfxwalkatomic]` row - the loaded-gait table: `(tribe, job, goodType)` → the `bodySeq` bobseq a
 *  hauler plays carrying that good. */
export interface GfxWalkAtomicRow {
  readonly tribe: number;
  readonly job: number;
  readonly goodType: number;
  readonly bodySeq: string;
  readonly headSeq?: string;
  /** Per-facing `gfxwalkframelist` lists of local frame indices into the `bodySeq` pool. */
  readonly dirFrames?: readonly (readonly number[])[];
  /** `logicwalkspeed` - the gait's authored speed rating. */
  readonly walkSpeed?: number;
}

/** One `[jobbasegraphics]` row - the bob sets a `(tribe, job)` human draws. */
export interface JobGraphicsRow {
  readonly tribe: number;
  readonly job: number;
  readonly body: string;
  readonly shadowBody?: string;
  readonly heads: readonly string[];
  readonly bodyPalette?: string;
  readonly headPalette?: string;
  /** `gfxpaletterandom`: the recipes one of which each human of the record rolls. */
  readonly randomPalettes: readonly string[];
}

/** One good, narrowed to the typeId→slug join the graphics lanes need. */
export interface IrGoodRow {
  readonly typeId: number;
  readonly id: string;
  /** `landscapetype` - the `[landscapetype]` a unit of this good is when it lies on the ground. */
  readonly landscapeType?: number;
  /** The equip classification, where the decoded row carries one. */
  readonly equip?: EquipClass;
  /** Base good whose world art a compiled map item reuses. */
  readonly artBase?: string;
  /** Ground graphic a compiled map item replaces its base good's with. */
  readonly groundArt?: CustomItemIcon;
}

/** A `[GfxHouse]` row's source layer: `base` marks a record only the base house table defines. */
type HouseRowSource = Pick<Provenance, 'layer'>;

/** One `[GfxHouse]` `LogicType`→`GfxBobId` row. */
export interface BuildingBobRow {
  readonly tribeId: number;
  readonly typeId: number;
  readonly level: number;
  readonly bmd: string;
  /** The shadow bob set (`GfxBobLibs` second value) - its silhouettes parallel the body's bob ids. */
  readonly shadowBmd?: string;
  readonly paletteName: string;
  readonly bobId: number;
  readonly editName?: string;
  readonly source?: HouseRowSource;
}

/** One `[GfxHouse]` `GfxBobConstructionLayer` row. */
export interface ConstructionLayerRow {
  readonly tribeId: number;
  readonly typeId: number;
  readonly level: number;
  readonly upgrade: boolean;
  readonly stackIdx: number;
  readonly bmd: string;
  readonly paletteName: string;
  readonly bobId: number;
  /** The stage's shadow, a bob of the body's own `.bmd` (not of its shadow set). */
  readonly shadowBobId?: number;
  readonly fromPct: number;
  readonly toPct: number;
  readonly editName?: string;
  readonly source?: HouseRowSource;
}

/** One `[GfxHouse]` `Gfxdoorbobid` row: `bobId` is the open door drawn over that level's finished body. */
export type BuildingDoorRow = BuildingBobRow;

/** One `[GfxHouse]` type-4 `GfxOverlay` row - a finished building's animated state overlay (the mill
 *  rotor, the mason hut's work): `state` 0 = the idle still frame, `state` 1 = the working frames. */
export interface BuildingOverlayRow {
  readonly tribeId: number;
  readonly typeId: number;
  readonly level: number;
  readonly state: number;
  readonly x: number;
  readonly y: number;
  readonly step: number;
  readonly frames: readonly number[];
  readonly bmd: string;
  readonly paletteName: string;
  readonly editName?: string;
  readonly source?: HouseRowSource;
}

/** One `[GfxHouse]` `GfxFlagPoint` row - where the original plants the building's sign chain.
 *  Approximation: `x`/`y` read as screen px from the building bob's draw anchor, +y down. */
export interface BuildingFlagPointRow {
  readonly tribeId: number;
  readonly typeId: number;
  readonly level: number;
  readonly x: number;
  readonly y: number;
  readonly editName?: string;
  readonly source?: HouseRowSource;
}

/** One `[GfxLandscape]` state's frame list. */
export interface LandscapeGfxFramesRow {
  readonly state: number;
  readonly bobIds: readonly number[];
}

/** One `[GfxLandscape]` record - a placed decor/resource object's atlas binding, joined to a
 *  `[landscapetype]` by `logicType` and to a map placement by `editName`. */
export interface LandscapeGfxRow {
  readonly index: number;
  readonly editName?: string;
  /** `EditGroups` - the editor palette folders the record sits in. */
  readonly editGroups?: readonly string[];
  readonly logicType: number;
  /** `LogicMaximumValency` - the record's harvest capacity in units, which sizes a spawned mineral
   *  deposit. Not the authored `frames` count. */
  readonly maxValency?: number;
  readonly bmd?: string;
  readonly shadowBmd?: string;
  readonly paletteName?: string;
  readonly frames?: readonly LandscapeGfxFramesRow[];
  /** `GfxStatic` - a still object (no per-frame playback). */
  readonly isStatic?: boolean;
  /** `GfxLoopAnimation` - the state's frame list loops continuously (waves, fire, smoke). */
  readonly loopAnimation?: boolean;
  /** `GfxUserFXMatrix` - the bobs are a ground-lift field drawn by `loadGroundWaves`, not a sprite. */
  readonly userFxMatrix?: boolean;
  /** Repeated `LogicWalkBlockArea` lines - a non-empty footprint marks a depth-sorted (non-decor) object. */
  readonly walkBlockAreas?: readonly Readonly<LandscapeBlockArea>[];
  /** Repeated `LogicBuildBlockArea` lines - the object's build-exclusion ring. */
  readonly buildBlockAreas?: readonly Readonly<LandscapeBlockArea>[];
  /** Repeated `LogicAdditionalAttachPointArea` lines, `[dx, dy, run]`. */
  readonly attachAreas?: readonly Readonly<LandscapeAttachArea>[];
  /** `GfxTransition 11` - the {@link index} this record becomes when felled, picked, cut or opened
   *  (a tree's falling stage). */
  readonly cutTarget?: number;
  /** `GfxTransition 13` - the {@link index} this record becomes when its timed stage ends (a falling
   *  tree's trunk, a skeleton's bones). */
  readonly stageEndTarget?: number;
}

/** One resolved gathering-pipeline stage (a landscape type + the `landscapeGfx` records that place it). */
export interface GatheringStageRow {
  readonly landscapeType: number;
  readonly gfxIndices: readonly number[];
}

/** One good's resolved good→landscape→gfx join (`buildGatheringPipeline`), keyed by `goodId`. */
export interface GatheringPipelineRow {
  readonly goodType: number;
  readonly goodId: string;
  readonly harvestAtomic?: number;
  readonly bioLandscape?: boolean;
  readonly harvest?: GatheringStageRow;
  readonly pickup?: GatheringStageRow;
  readonly store?: GatheringStageRow;
}

/** One `[landscapetype]` row, narrowed to its typeId, logic name and layer. */
export interface LandscapeTypeRow {
  readonly typeId?: number;
  /** The `landscapetypes.ini` slug, the join key a rule names a landscape by. */
  readonly id?: string;
  readonly name?: string;
  /** `allowedoneverything` - the void type alone carries it; goods that never lie on the ground (livestock,
   *  vehicles, the chest) name it as their landscape. */
  readonly allowedOnEverything?: boolean;
  readonly allowedOnLand?: boolean;
  readonly allowedOnWater?: boolean;
  readonly playerIdAllowed?: boolean;
  readonly maxValency?: number;
  /** Raw source transition tuples; a wall's transition 9 carries its per-strike repair step. */
  readonly transitions?: readonly (readonly number[])[];
}

/**
 * The app's view of the served `content/ir.json`: the fetched JSON cast at the I/O boundary rather than
 * re-validated per boot, so every lane is typed optional. The pipeline writes the file through the
 * `@open-northland/data` zod schema.
 */
export interface ContentIr {
  readonly bobSequences?: readonly { imagelib: string; sequences?: BobSeqRow[] }[];
  readonly gfxAtomics?: readonly GfxAnimAtomicRow[];
  readonly gfxWalkAtomics?: readonly GfxWalkAtomicRow[];
  /** The `gfxanimmode 2` indoor choreography rows, one per `(tribe, job, action)`. */
  readonly gfxInHousePrograms?: readonly GfxInHouseProgram[];
  readonly goods?: readonly IrGoodRow[];
  readonly buildingBobs?: readonly BuildingBobRow[];
  /** The building sets a map names a building's look by, in pack order. */
  readonly buildingSets?: readonly BuildingSet[];
  /** Each look of a set: its house record and the record levels of its stages. */
  readonly buildingLooks?: readonly BuildingLook[];
  readonly constructionLayers?: readonly ConstructionLayerRow[];
  readonly buildingLandscapeOverlays?: readonly BuildingLandscapeOverlay[];
  readonly buildingOverlays?: readonly BuildingOverlayRow[];
  readonly buildingDoors?: readonly BuildingDoorRow[];
  readonly buildingFlagPoints?: readonly BuildingFlagPointRow[];
  /** `gfxsoldierflagpoint` - the mast a manned post flies its garrison flag from; observed only on the
   *  tower records. */
  readonly buildingSoldierFlagPoints?: readonly BuildingFlagPointRow[];
  readonly buildingHolyFirePoints?: readonly BuildingHolyFirePoint[];
  readonly buildingChimneyPoints?: readonly BuildingChimneyPoint[];
  readonly gatheringPipeline?: readonly GatheringPipelineRow[];
  readonly landscapeGfx?: readonly LandscapeGfxRow[];
  /** The `[landscapetype]` logic table - `LandscapeGfxRow.logicType` joins onto it. */
  readonly landscape?: readonly LandscapeTypeRow[];
  /** The approximated per-typeId ground binding (`buildTerrainPatterns`). */
  readonly terrainPatterns?: readonly TerrainPattern[];
  /** The full `[GfxPattern]` table (927 records in the shipped content) - the 1:1 per-triangle ground
   *  join for decoded maps. */
  readonly gfxPatterns?: readonly GfxPattern[];
  /** The `[transition]` ground-overlay table - a decoded map's `transitions.types` names join onto it. */
  readonly gfxPatternTransitions?: readonly GfxPatternTransition[];
  /** The ground kinds of `transitions.cif`, each naming the pattern edit group it covers, which rank the
   *  ground materials. */
  readonly gfxPatternPointTypes?: readonly GfxPatternPointType[];
  /** The per-logicType ground classes (`trianglepatterntypes.cif`) - the walk/build flags the map-collision
   *  join classes real ground by. */
  readonly trianglePatternTypes?: readonly TrianglePatternType[];
  /** The building type rows, with the prayer sites whose holy fire always burns. */
  readonly buildings?: readonly {
    typeId?: number;
    id?: string;
    kind?: string;
    prayerSite?: string;
    upgradeTarget?: number;
    vehicleType?: number;
    stock?: readonly { readonly goodType: number; readonly capacity: number; readonly input?: boolean }[];
    produces?: readonly number[];
    recipes?: readonly {
      readonly inputs: readonly { readonly goodType: number; readonly amount: number }[];
      readonly outputs: readonly { readonly goodType: number; readonly amount: number }[];
      readonly ticks?: number;
    }[];
    workers?: readonly { readonly jobType: number; readonly count: number; readonly weaponGood?: number }[];
  }[];
  /** The `weapontype` rows, narrowed to the keys a shot's drawn look joins by and the row and good a
   *  soldier's class is played by. */
  readonly weapons?: readonly {
    typeId?: number;
    tribeType?: number;
    goodType?: number;
    jobType?: number;
    id?: string;
  }[];
  /** `baseJob` is the `jobtypes.ini` parent a job's animation lookups fall back through; `plays` the
   *  profession, stage and sex the job draws. */
  readonly jobs?: readonly {
    typeId?: number;
    id?: string;
    name?: string;
    baseJob?: number;
    /** The atomics the job may run beyond its base job's, and those of its base job's it may not. */
    allowedAtomics?: readonly number[];
    forbiddenAtomics?: readonly number[];
    plays?: JobPlays;
  }[];
  /** The named heroes, with the job each is played as. */
  readonly heroes?: readonly { typeId?: number; id?: string; playedJob?: number; female?: true }[];
  /** The monster species, with the job each is played as. */
  readonly species?: readonly { typeId?: number; id?: string; playedJob?: number }[];
  /** The `vehicletype` rows, narrowed to the join keys a mission script names a vehicle by, and the type a
   *  vehicle becomes once its draught animal is harnessed. */
  readonly vehicles?: readonly {
    typeId?: number;
    id?: string;
    name?: string;
    /** The job of the vehicle's crew, which no person is placed as. */
    jobId?: number;
    passengerSlots?: number;
    transformVehicleType?: number;
  }[];
  /** `name` is a species join key too: a map's `setanimal` authors the display name (`evil hares`).
   *  `atomicBindings` is the tribe's `setatomic <job> <atomic> "<animation>"` table. */
  readonly tribes?: readonly {
    typeId?: number;
    id?: string;
    name?: string;
    buildingSet?: string;
    /** What the tribe is allowed: a people builds houses, a monster has the jobs of its forms alone. */
    permissions?: {
      readonly job: readonly number[];
      readonly house: readonly number[];
      readonly good?: readonly number[];
    };
    /** `jobEnables*` tech-graph edges, kept as raw rows for compiled map items. */
    jobEnables?: readonly { readonly kind: string; readonly jobType: number; readonly targetId: number }[];
    atomicBindings?: readonly { jobType: number; atomicId: number; animation: string }[];
    kind?: TribeKind;
    /** A monster tribe's forms, each the job it plays a species as. */
    monster?: { readonly forms: readonly { readonly jobType: number; readonly species: string }[] };
    /** Drawn in its own colours, never the player's. */
    ownSkin?: boolean;
    bloodColor?: BloodColor;
    bloodVolumePct?: number;
    noFootprints?: boolean;
  }[];
  /** The experience tracks, narrowed to the slug a placed settler's experience names one by. */
  readonly jobExperience?: readonly { typeId?: number; id?: string }[];
  /** The `atomicanimations.ini` clips, narrowed to the `length` in ticks each runs for. */
  readonly atomicAnimations?: readonly { name: string; length: number }[];
  /** The `[jobbasegraphics]` join: which bob sets each `(tribe, job)` human composes. */
  readonly jobGraphics?: readonly JobGraphicsRow[];
  /** The resolved per-`(tribe, vehicleType)` vehicle body, palettes and bob-id frame tables. */
  readonly vehicleGraphics?: readonly VehicleGraphics[];
  /** The `[particel]` sprites shots fly as, trail and raise where they land. */
  readonly particles?: readonly ParticleGfx[];
  /** The `animaltypes.ini` records, narrowed to tribe membership and to whether the record is a living
   *  creature (`hitpointsAdult` > 0) or a decorative swarm the sim never spawns; behaviour fields stay
   *  sim-side. */
  readonly animals?: readonly { tribeType?: number; hitpointsAdult?: number }[];
  /** The recipes, ramps and bases human palettes compose from; parsed with its schema where used. */
  readonly humanPalettes?: unknown;
  /** The `armortypes.ini` records - the worn-good → recolor-tier join. */
  readonly armor?: readonly { typeId?: number; goodType?: number }[];
  readonly sounds?: SoundBank;
}

/** The `[bobseq]` imagelib whose sequences drive the settler - the body bob set the head atlas shares ids with. */
export const BODY_IMAGELIB = 'cr_hum_body_00.bmd';
