import { basename } from 'node:path';
import {
  type BuildingType,
  type ContentSet,
  emptySoundBank,
  type GoodType,
  IR_VERSION,
  type LandscapeGfx,
  type LandscapeGroup,
  type LandscapeType,
  PERSONAL_NAMES,
  parseContentSet,
  type VehicleType,
} from '@open-northland/data';
import {
  extractAnimalCalls,
  extractHumanVoices,
  extractLandscapeGfx,
  extractLandscapeGroups,
  extractPaletteIndex,
  extractParticles,
  extractPatternPointTypes,
  extractPatterns,
  extractPatternTransitions,
  extractSounds,
  extractTrianglePatternTypes,
} from '@open-northland/formats/ini';
import type { SourceRoots } from '../../roots.js';
import { writeJsonFile } from '../content-tree.js';
import { decodeMapTree } from '../maps/index.js';
import { addAttackAlerts } from './attack-alerts.js';
import { applyBuildingGraphicsOverlays } from './building-overlays.js';
import { fillBuildingRecipes, pairVehicleGoods } from './building-recipes.js';
import { loadBuildingSets } from './building-sets.js';
import { loadCifTable, loadIniTable } from './cif-tables.js';
import { buildGatheringPipeline } from './gathering-pipeline.js';
import { loadHumanPalettes } from './human-palettes.js';
import { correctJobExperience } from './job-experience.js';
import { loadJobGraphics } from './job-graphics.js';
import { resolveLandscapeGroups } from './landscape-groups.js';
import { loadNightLights } from './night-lights.js';
import { withPersonLanes } from './people.js';
import { withoutUnpermittedJobs } from './permitted-jobs.js';
import { resolveIniSources } from './sources.js';
import { extractIniTables } from './tables.js';
import { buildTerrainPatterns } from './terrain-patterns.js';
import { buildVehicleGraphics, loadVehicleGraphicsBindings } from './vehicle-graphics.js';
import { loadVertexPalette } from './vertex-palette.js';

/** The palette `editname` index the vehicle player-colour families are read from. */
const PALETTES_INI = 'Data/engine2d/inis/palettes/palettes.ini';

export { type IniSource, resolveIniSources } from './sources.js';

/** Extracts the `.ini` and `.cif` tables, resolves the cross-table joins, then validates the set. */
export async function buildIr(roots: SourceRoots): Promise<ContentSet> {
  const extracted = await extractIniTables(roots, await resolveIniSources(roots));
  const {
    jobs,
    jobExperience,
    tribes,
    vehicles,
    gfxAtomics,
    gfxWalkAtomics,
    gfxInHousePrograms,
    jobGraphics,
    jobChanges,
  } = withoutUnpermittedJobs({ ...extracted, ...(await loadJobGraphics(roots)) });
  const {
    goods,
    buildings,
    landscape,
    atomicAnimations,
    weapons,
    armor,
    animals,
    bobSequences,
    rawFrameAtomics,
    rawFrameGaits,
    buildingBobs,
    constructionLayers,
    buildingOverlays,
    buildingDoors,
    buildingLandscapeOverlays,
    buildingFlagPoints,
    buildingSoldierFlagPoints,
    buildingHolyFirePoints,
    buildingChimneyPoints,
    buildingGraphicsOverlays,
    houseRecords,
  } = extracted;
  const humanPalettes = await loadHumanPalettes(roots, jobGraphics, jobChanges, goods);
  const vertexPalette = await loadVertexPalette(roots);
  const vehicleGraphics = buildVehicleGraphics({
    bindings: await loadVehicleGraphicsBindings(roots),
    vehicles,
    bobSequences,
    gfxAtomics,
    gfxWalkAtomics,
    rawAtomics: rawFrameAtomics,
    rawGaits: rawFrameGaits,
    palettes: await loadIniTable(roots, PALETTES_INI, extractPaletteIndex, []),
  });
  const maps = await decodeMapTree(roots);
  const patternFile = 'Data/engine2d/inis/patterns/pattern.cif';
  const gfxPatterns = await loadCifTable(roots, patternFile, extractPatterns, []);
  const triangleFile = 'Data/logic/trianglepatterntypes.cif';
  const triangleTypes = await loadCifTable(roots, triangleFile, extractTrianglePatternTypes, []);
  const terrainPatterns = buildTerrainPatterns(landscape, gfxPatterns, triangleTypes, {
    file: patternFile,
    layer: 'base',
  });
  const transitionFile = 'Data/engine2d/inis/patterntransitions/transitions.cif';
  const { gfxPatternTransitions, gfxPatternPointTypes } = await loadCifTable(
    roots,
    transitionFile,
    (sections, src) => ({
      gfxPatternTransitions: extractPatternTransitions(sections, src),
      gfxPatternPointTypes: extractPatternPointTypes(sections, src),
    }),
    { gfxPatternTransitions: [], gfxPatternPointTypes: [] },
  );
  const landscapeFile = 'Data/engine2d/inis/landscapes/landscapes.cif';
  const landscapeGfx = await loadCifTable(roots, landscapeFile, extractLandscapeGfx, []);
  const gatheringPipeline = buildGatheringPipeline(goods, landscapeGfx);
  // The original editor's list, then the community editor's the pack may add, which the map editor
  // offers beside it.
  const groupsFile = 'Data/edit/randomgroups/random_groups_landscapes_edit_external.cif';
  const communityGroupsFile = 'rules/editor/landscape-groups.ini';
  const landscapeGroups = resolveLandscapeGroups(
    [
      ...(await loadCifTable(roots, groupsFile, extractLandscapeGroups, [])),
      ...(await loadIniTable(roots, communityGroupsFile, extractLandscapeGroups, [])),
    ],
    landscapeGfx,
  );
  const particleFile = 'Data/engine2d/inis/particel/particel.cif';
  const particles = await loadCifTable(roots, particleFile, extractParticles, []);
  const humanVoices = await loadCifTable(
    roots,
    'Data/engine2d/inis/humans/sounds.cif',
    extractHumanVoices,
    [],
  );
  const animalCalls = await loadIniTable(
    roots,
    'Data/engine2d/inis/animals/sounds.ini',
    extractAnimalCalls,
    [],
  );
  const soundFile = 'Data/engine2d/inis/soundfx/soundfx.cif';
  const soundBank = await loadCifTable(
    roots,
    soundFile,
    (sections) => extractSounds(sections, { humanVoices, animalCalls }),
    emptySoundBank(),
  );
  const sounds = await addAttackAlerts(roots, soundBank, tribes, animals);
  const buildingsWithCosts = applyBuildingGraphicsOverlays(buildings, buildingGraphicsOverlays);
  const frost = withEngineFrostAmulet({
    goods: pairVehicleGoods(goods, buildingsWithCosts),
    buildings: buildingsWithCosts,
    vehicles,
    landscape,
    landscapeGfx,
    landscapeGroups,
  });
  const buildingsWithRecipes = fillBuildingRecipes(frost.buildings, frost.goods, tribes);
  const correctedJobExperience = correctJobExperience(jobExperience, tribes);
  const {
    buildingSets,
    buildingLooks,
    tribes: tribesWithSets,
  } = await loadBuildingSets(roots, { buildings: buildingsWithRecipes, tribes, buildingBobs, houseRecords });
  const people = withPersonLanes({
    jobs,
    tribes: tribesWithSets,
    goods: frost.goods,
    weapons,
    animals,
    vehicles: frost.vehicles,
    buildings: buildingsWithRecipes,
  });
  return parseContentSet({
    manifest: { version: IR_VERSION, generatedFrom: { data: basename(roots.data) } },
    goods: frost.goods,
    jobs: people.jobs,
    jobExperience: correctedJobExperience,
    buildings: people.buildings,
    weapons,
    armor,
    animals,
    vehicles: frost.vehicles,
    landscape: frost.landscape,
    landscapeGfx: frost.landscapeGfx,
    landscapeGroups: frost.landscapeGroups,
    gatheringPipeline,
    gfxPatterns,
    gfxPatternTransitions,
    gfxPatternPointTypes,
    terrainPatterns,
    trianglePatternTypes: triangleTypes,
    bobSequences,
    jobGraphics,
    humanPalettes,
    vertexPalette,
    gfxAtomics,
    gfxWalkAtomics,
    gfxInHousePrograms,
    particles,
    vehicleGraphics,
    buildingBobs,
    constructionLayers,
    buildingOverlays,
    buildingDoors,
    buildingLandscapeOverlays,
    buildingFlagPoints,
    buildingSoldierFlagPoints,
    buildingHolyFirePoints,
    buildingChimneyPoints,
    nightLights: await loadNightLights(roots),
    buildingSets,
    buildingLooks,
    tribes: people.tribes,
    heroes: people.heroes,
    species: people.species,
    personalNames: PERSONAL_NAMES.filter((pool) => tribes.some((tribe) => tribe.typeId === pool.tribe)),
    atomicAnimations,
    maps,
    sounds,
  });
}

/**
 * Builds the validated IR and writes it to `<out>/ir.json`. The output tree is gitignored, so no
 * content decoded from the mod enters the repository.
 */
export async function writeIr(roots: SourceRoots, out: string): Promise<ContentSet> {
  const set = await buildIr(roots);
  await writeJsonFile(out, 'ir.json', set);
  return set;
}

const FROST_AMULET_ID = 'amulet_frost';
const FROST_AMULET_PCT = 150;
const FROST_AMULET_EDIT_NAME = 'amulett frost';
const FROST_AMULET_PALETTE = 'goods_amulet_frost';
const REFERENCE_AMULET_ID = 'amulet_speed';

interface FrostAmuletTables {
  readonly goods: readonly GoodType[];
  readonly buildings: readonly BuildingType[];
  readonly vehicles: readonly VehicleType[];
  readonly landscape: readonly LandscapeType[];
  readonly landscapeGfx: readonly LandscapeGfx[];
  readonly landscapeGroups: readonly LandscapeGroup[];
}

/**
 * Append Open Northland's non-craftable `amulet_frost` when the source pack carries amulets and omits it:
 * the good row, storage slots in non-producing stores/barracks, vehicle cargo admission, and ground-pile
 * landscape/graphics/group entries so it can be stored, hauled, and placed in the editor.
 */
export function withEngineFrostAmulet(tables: FrostAmuletTables): {
  goods: GoodType[];
  buildings: BuildingType[];
  vehicles: VehicleType[];
  landscape: LandscapeType[];
  landscapeGfx: LandscapeGfx[];
  landscapeGroups: LandscapeGroup[];
} {
  const ref = tables.goods.find((g) => g.id === REFERENCE_AMULET_ID);
  if (ref === undefined || tables.goods.some((g) => g.id === FROST_AMULET_ID)) {
    return {
      goods: [...tables.goods],
      buildings: [...tables.buildings],
      vehicles: [...tables.vehicles],
      landscape: [...tables.landscape],
      landscapeGfx: [...tables.landscapeGfx],
      landscapeGroups: [...tables.landscapeGroups],
    };
  }
  const nextGoodType = Math.max(...tables.goods.map((g) => g.typeId)) + 1;
  const refLandscape =
    ref.landscapeType === undefined
      ? undefined
      : tables.landscape.find((l) => l.typeId === ref.landscapeType);
  const nextLandscapeType =
    refLandscape === undefined ? undefined : Math.max(...tables.landscape.map((l) => l.typeId)) + 1;
  const refGfx =
    ref.landscapeType === undefined
      ? undefined
      : tables.landscapeGfx.find((g) => g.logicType === ref.landscapeType);

  const frostGood: GoodType = {
    typeId: nextGoodType,
    id: FROST_AMULET_ID,
    name: FROST_AMULET_ID,
    weight: 0,
    atomics: {},
    ...(nextLandscapeType !== undefined ? { landscapeType: nextLandscapeType } : {}),
    productionInputs: [],
    classification: { producedOnMap: false, producedInHouse: false, inputGood: false },
    equip: { category: 'misc', wears: false, frostOnHitPct: FROST_AMULET_PCT },
  };

  const buildings = tables.buildings.map((building) => {
    if (building.produces.includes(ref.typeId)) return building;
    const refSlot = building.stock.find((slot) => slot.goodType === ref.typeId);
    if (refSlot === undefined || building.stock.some((slot) => slot.goodType === nextGoodType)) {
      return building;
    }
    return { ...building, stock: [...building.stock, { ...refSlot, goodType: nextGoodType }] };
  });

  const vehicles = tables.vehicles.map((vehicle) => {
    if (!vehicle.cargoGoods.includes(ref.typeId) || vehicle.cargoGoods.includes(nextGoodType)) return vehicle;
    return { ...vehicle, cargoGoods: [...vehicle.cargoGoods, nextGoodType] };
  });

  const landscape = [...tables.landscape];
  if (refLandscape !== undefined && nextLandscapeType !== undefined) {
    landscape.push({
      ...refLandscape,
      typeId: nextLandscapeType,
      id: FROST_AMULET_ID,
      name: FROST_AMULET_ID,
      transitions: refLandscape.transitions.map((row) =>
        row.map((value, index) => {
          if (index === 1 && value === refLandscape.typeId) return nextLandscapeType;
          if (index === 4 && value === ref.typeId) return nextGoodType;
          return value;
        }),
      ),
    });
  }

  const landscapeGfx = [...tables.landscapeGfx];
  if (refGfx !== undefined && nextLandscapeType !== undefined) {
    const nextIndex = Math.max(...tables.landscapeGfx.map((g) => g.index)) + 1;
    landscapeGfx.push({
      ...refGfx,
      index: nextIndex,
      editName: FROST_AMULET_EDIT_NAME,
      logicType: nextLandscapeType,
      paletteName: FROST_AMULET_PALETTE,
    });
  }

  const landscapeGroups = [...tables.landscapeGroups];
  const refGroup =
    refGfx === undefined ? undefined : tables.landscapeGroups.find((g) => g.name === refGfx.editName);
  if (refGroup !== undefined && !landscapeGroups.some((g) => g.name === FROST_AMULET_EDIT_NAME)) {
    landscapeGroups.push({
      ...refGroup,
      name: FROST_AMULET_EDIT_NAME,
      items: refGroup.items.map((item) => ({ ...item, graphic: FROST_AMULET_EDIT_NAME })),
    });
  }

  return {
    goods: [...tables.goods, frostGood],
    buildings,
    vehicles,
    landscape,
    landscapeGfx,
    landscapeGroups,
  };
}
