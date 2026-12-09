import { basename } from 'node:path';
import {
  type ContentSet,
  emptySoundBank,
  type GoodType,
  IR_VERSION,
  PERSONAL_NAMES,
  parseContentSet,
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
import { withPersonLanes } from './people.js';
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
  const {
    goods,
    jobs,
    jobExperience,
    buildings,
    landscape,
    tribes,
    atomicAnimations,
    weapons,
    armor,
    animals,
    vehicles,
    bobSequences,
    gfxAtomics,
    gfxWalkAtomics,
    gfxInHousePrograms,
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
  } = await extractIniTables(roots, await resolveIniSources(roots));
  const { jobGraphics, jobChanges } = await loadJobGraphics(roots);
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
  const pairedGoods = withEngineGoods(pairVehicleGoods(goods, buildingsWithCosts));
  const buildingsWithRecipes = fillBuildingRecipes(buildingsWithCosts, pairedGoods, tribes);
  const correctedJobExperience = correctJobExperience(jobExperience, tribes);
  const {
    buildingSets,
    buildingLooks,
    tribes: tribesWithSets,
  } = await loadBuildingSets(roots, { buildings: buildingsWithRecipes, tribes, buildingBobs, houseRecords });
  const people = withPersonLanes({
    jobs,
    tribes: tribesWithSets,
    goods: pairedGoods,
    weapons,
    animals,
    vehicles,
    buildings: buildingsWithRecipes,
  });
  return parseContentSet({
    manifest: { version: IR_VERSION, generatedFrom: { data: basename(roots.data) } },
    goods: pairedGoods,
    jobs: people.jobs,
    jobExperience: correctedJobExperience,
    buildings: people.buildings,
    weapons,
    armor,
    animals,
    vehicles,
    landscape,
    landscapeGfx,
    landscapeGroups,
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

/** Append Open Northland's own non-craftable goods when the source pack has amulets and omits them. */
function withEngineGoods(goods: readonly GoodType[]): GoodType[] {
  const hasAmulets = goods.some((g) => g.id === 'amulet_defense' || g.id === 'amulet_strength');
  if (!hasAmulets || goods.some((g) => g.id === FROST_AMULET_ID)) return [...goods];
  const nextTypeId = Math.max(...goods.map((g) => g.typeId)) + 1;
  return [
    ...goods,
    {
      typeId: nextTypeId,
      id: FROST_AMULET_ID,
      name: FROST_AMULET_ID,
      weight: 0,
      atomics: {},
      productionInputs: [],
      classification: { producedOnMap: false, producedInHouse: false, inputGood: false },
      equip: { category: 'misc', wears: false, frostOnHitPct: FROST_AMULET_PCT },
    },
  ];
}
