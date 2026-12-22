import { z } from 'zod';
import { AnimalType } from '../actors/animals.js';
import { ArmorType, WeaponType } from '../actors/equipment.js';
import { HeroType, SpeciesType } from '../actors/people.js';
import { PersonalNamePool } from '../actors/personal-names.js';
import { AtomicAnimation, TribeType } from '../actors/tribes.js';
import { VehicleType } from '../actors/vehicles.js';
import { emptySoundBank, SoundBank } from '../audio/sound.js';
import { BuildingLook, BuildingSet } from '../economy/building-sets.js';
import { BuildingType } from '../economy/buildings.js';
import { GoodType } from '../economy/goods.js';
import { HumanJobExperienceType, JobType } from '../economy/jobs.js';
import { GfxAnimAtomic } from '../graphics/atomic-anims.js';
import { BobSequenceSet } from '../graphics/bob-sequences.js';
import {
  BuildingBob,
  BuildingChimneyPoint,
  BuildingConstructionLayer,
  BuildingDoor,
  BuildingFlagPoint,
  BuildingHolyFirePoint,
  BuildingLandscapeOverlay,
  BuildingOverlay,
} from '../graphics/building-bobs.js';
import { emptyHumanPalettes, HumanPalettes } from '../graphics/human-palettes.js';
import { GfxInHouseProgram } from '../graphics/inhouse-anims.js';
import { JobGraphics } from '../graphics/job-graphics.js';
import { NightLights, VehicleLantern } from '../graphics/night-lights.js';
import { ParticleGfx } from '../graphics/particles.js';
import { VehicleGraphics } from '../graphics/vehicle-graphics.js';
import { GfxWalkAtomic } from '../graphics/walk-anims.js';
import { LandscapeGroup } from '../landscape/groups.js';
import { LandscapeGfx, LandscapeType } from '../landscape/objects.js';
import { GatheringPipeline, TerrainPattern } from '../landscape/resolved.js';
import {
  GfxPattern,
  GfxPatternPointType,
  GfxPatternTransition,
  TrianglePatternType,
} from '../landscape/terrain.js';
import { VertexPalette } from '../landscape/vertex-palette.js';
import { MapInfo } from '../maps/info.js';
import { IR_VERSION } from './ir-version.js';

// The version constant lives on the schema-free `./ir-version` subpath, so a caller that only compares
// content versions does not pull the zod graph in.
export { IR_VERSION };

/** Top-level manifest written to content/ir.json. */
export const IrManifest = z.strictObject({
  version: z.literal(IR_VERSION, {
    error: (issue) =>
      `IR version mismatch: content reports ${String(issue.input)}, this build reads ${IR_VERSION}.`,
  }),
  /** Local provenance of the conversion: the data tree it read. */
  generatedFrom: z.strictObject({ data: z.string() }),
  locale: z.enum(['pol', 'eng', 'ger', 'rus']).default('eng'),
});
export type IrManifest = z.infer<typeof IrManifest>;

/** A fully-loaded, validated content set ready for the sim. */
export const ContentSet = z.strictObject({
  manifest: IrManifest,
  goods: z.array(GoodType),
  jobs: z.array(JobType),
  jobExperience: z.array(HumanJobExperienceType).default([]),
  buildings: z.array(BuildingType),
  weapons: z.array(WeaponType).default([]),
  armor: z.array(ArmorType).default([]),
  animals: z.array(AnimalType).default([]),
  vehicles: z.array(VehicleType).default([]),
  landscape: z.array(LandscapeType).default([]),
  landscapeGfx: z.array(LandscapeGfx).default([]),
  /** The map editor's groups of landscape graphics; the sim ignores them. */
  landscapeGroups: z.array(LandscapeGroup).default([]),
  /** The resolved good→landscape→gfx join, one record per map-gathered good. */
  gatheringPipeline: z.array(GatheringPipeline).default([]),
  gfxPatterns: z.array(GfxPattern).default([]),
  /** The `[transition]` overlay table (`transitions.cif`) a decoded map's `transitions.types` names
   *  join onto: the texture and six UV pairs per record. */
  gfxPatternTransitions: z.array(GfxPatternTransition).default([]),
  /** The `[pointtype]` terrain families of the same file, in file order: each family's pattern group. */
  gfxPatternPointTypes: z.array(GfxPatternPointType).default([]),
  terrainPatterns: z.array(TerrainPattern).default([]),
  /** The vertex colour table an original map's tints index; read only to convert maps and by the
   *  editor. */
  vertexPalette: VertexPalette.default([]),
  /** The per-logicType ground classes (`trianglepatterntypes.cif`): the walk/build/water flags the
   *  map-collision join classes real ground by. */
  trianglePatternTypes: z.array(TrianglePatternType).default([]),
  bobSequences: z.array(BobSequenceSet).default([]),
  /** `[jobbasegraphics]` `(tribe, job)` → body/head bob-set bindings. */
  jobGraphics: z.array(JobGraphics).default([]),
  /** The `randompalette.ini` recipes, ramps and base palettes human palettes compose from. */
  humanPalettes: HumanPalettes.default(emptyHumanPalettes),
  /** `[gfxanimatomic]` atomic-action → directional body-animation bindings. */
  gfxAtomics: z.array(GfxAnimAtomic).default([]),
  /** `[gfxwalkatomic]` good → loaded-gait bindings. */
  gfxWalkAtomics: z.array(GfxWalkAtomic).default([]),
  /** `[gfxanimatomic]` `gfxanimmode 2` records: the indoor choreography per `(tribe, job, action)`. */
  gfxInHousePrograms: z.array(GfxInHouseProgram).default([]),
  /** `[particel]` render-only sprites: shots in flight, their trails, impact smoke. */
  particles: z.array(ParticleGfx).default([]),
  /** The resolved per-`(tribe, vehicleType)` vehicle body, palettes and frame tables. */
  vehicleGraphics: z.array(VehicleGraphics).default([]),
  buildingBobs: z.array(BuildingBob).default([]),
  constructionLayers: z.array(BuildingConstructionLayer).default([]),
  /** `[GfxHouse]` `GfxOverlay` type-4 animated state overlays, such as the mill rotor. */
  buildingOverlays: z.array(BuildingOverlay).default([]),
  /** `[GfxHouse]` `Gfxdoorbobid` open-door bobs, one per level that has one. */
  buildingDoors: z.array(BuildingDoor).default([]),
  buildingLandscapeOverlays: z.array(BuildingLandscapeOverlay).default([]),
  /** `[GfxHouse]` `GfxFlagPoint` anchors: where a building's sign chain plants. */
  buildingFlagPoints: z.array(BuildingFlagPoint).default([]),
  /** `[GfxHouse]` `gfxsoldierflagpoint` anchors: where a manned post flies its garrison flag. */
  buildingSoldierFlagPoints: z.array(BuildingFlagPoint).default([]),
  /** `[GfxHouse]` `GfxHolyFirePoint` anchors, including repeated flames on one building tier. */
  buildingHolyFirePoints: z.array(BuildingHolyFirePoint).default([]),
  /** `[GfxChimneys]` anchors: the chimney openings of the building bodies. */
  buildingChimneyPoints: z.array(BuildingChimneyPoint).default([]),
  /** Where the drawn bodies shine at night (`docs/DATA-PACK.md`, "Night lights"), one row per body. */
  nightLights: z.array(NightLights).default([]),
  /** Where each lit vehicle type carries its lantern at night. */
  vehicleLanterns: z.array(VehicleLantern).default([]),
  /** The pack's building sets, in file order. */
  buildingSets: z.array(BuildingSet).default([]),
  /** Every look of every set, set by set in file order: the palette order. */
  buildingLooks: z.array(BuildingLook).default([]),
  tribes: z.array(TribeType).default([]),
  /** The named mission heroes, each with the job the pack plays him as. */
  heroes: z.array(HeroType).default([]),
  /** The monster species, each with the tribe and job the pack plays it as and its rules. */
  species: z.array(SpeciesType).default([]),
  personalNames: z.array(PersonalNamePool).default([]),
  atomicAnimations: z.array(AtomicAnimation).default([]),
  maps: z.array(MapInfo).default([]),
  /** Decoded sound bank and creature voice tables; the pure sim ignores them. */
  sounds: SoundBank.default(emptySoundBank),
});
export type ContentSet = z.infer<typeof ContentSet>;
