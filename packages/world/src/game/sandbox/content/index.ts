import { SANDBOX_SPECIES } from '@open-northland/content/catalog/creatures';
import { WHEAT_WORK_REPEATS } from '@open-northland/content/catalog/farming';
import { HUNTER_GENERAL_XP_TRACK } from '@open-northland/content/catalog/hunting';
import { GOOD_WHEAT, JOB_FARMER_SLOT } from '@open-northland/content/catalog/ids/index';
import { JOB_COLLECTOR } from '@open-northland/content/catalog/jobs';
import type { GoodRef } from '@open-northland/content/settler-gfx/index';
import { type ContentSet, IR_VERSION, PERSONAL_NAMES, parseContentSet } from '@open-northland/data';
import { buildSandboxBuildings } from '../building-set.js';
import { sandboxArmor, sandboxWeapons } from '../combat.js';
import {
  sandboxGatheringPipeline,
  sandboxLandscape,
  sandboxLandscapeGfx,
  type TerrainTypeIds,
} from '../landscape.js';
import { buildSandboxAnimals } from './catalog/animals.js';
import { buildSandboxAtomicAnimations } from './catalog/atomic-animations.js';
import { buildSandboxBuildingLooks, withoutLookValues } from './catalog/building-looks.js';
import { buildSandboxGoods } from './catalog/goods.js';
import { buildSandboxJobs } from './catalog/jobs.js';
import { buildSandboxTribes } from './catalog/tribes.js';
import { buildSandboxVehicles } from './catalog/vehicles.js';
import type { SandboxContentExtras, WorldContentOptions } from './types.js';

export type { SandboxContentExtras, WorldContentOptions } from './types.js';

/**
 * Source basis: extracted `humanjobexperiencetypes.ini` type 46, rebound to the sandbox's farm slot job.
 * `experienceFactor` is 0 rather than the extracted 100 so training cannot shift the flat grain rate
 * `farm-pacing.test.ts` calibrates; real content indexes the extracted row instead.
 */
const FARMER_WHEAT_XP_TRACK = {
  typeId: 46,
  id: 'farmer_wheat',
  name: 'farmer wheat',
  jobType: JOB_FARMER_SLOT,
  goodTypes: [GOOD_WHEAT],
  experienceFactor: 0,
  baseRepeatCounter: WHEAT_WORK_REPEATS,
} as const;

/**
 * Source basis: extracted `humanjobexperiencetypes.ini` type 2. It carries no `baserepeatcounter`, so a
 * novice collector's stroke-counted gathers (felling, mining) cost the default ten strokes per unit.
 */
const COLLECTOR_GENERAL_XP_TRACK = {
  typeId: 2,
  id: 'collector_general',
  name: 'collector general',
  jobType: JOB_COLLECTOR,
  experienceFactor: 100,
} as const;

/** The goods rows are built loosely typed; the vehicle holds key on their `typeId`. */
function hasTypeId(row: object): row is { readonly typeId: number } {
  return typeof (row as { typeId?: unknown }).typeId === 'number';
}

export function sandboxContent(map?: TerrainTypeIds, extras: SandboxContentExtras = {}): ContentSet {
  const buildings = buildSandboxBuildings(extras);
  const jobs = buildSandboxJobs(extras);
  const tribes = buildSandboxTribes(extras);
  const goods = buildSandboxGoods();
  const buildingRows = [...buildings.values()].sort((a, b) => a.typeId - b.typeId);
  const looks = buildSandboxBuildingLooks(buildingRows, [...tribes.values()]);
  return parseContentSet({
    manifest: { version: IR_VERSION, generatedFrom: { data: 'opennorthland-global-sandbox' }, locale: 'eng' },
    goods,
    vehicles: buildSandboxVehicles(goods.filter(hasTypeId), [...jobs.keys()]),
    jobs: [...jobs.values()],
    buildings: buildingRows.map(withoutLookValues),
    buildingSets: looks.buildingSets,
    buildingLooks: looks.buildingLooks,
    buildingBobs: looks.buildingBobs,
    landscape: sandboxLandscape(map),
    landscapeGfx: sandboxLandscapeGfx(),
    gatheringPipeline: sandboxGatheringPipeline(),
    weapons: sandboxWeapons(),
    armor: sandboxArmor(),
    tribes: [...tribes.values()].map((tribe) => {
      const buildingSet = looks.setOfTribe.get(tribe.typeId);
      return buildingSet === undefined ? tribe : { ...tribe, buildingSet };
    }),
    species: SANDBOX_SPECIES,
    personalNames: PERSONAL_NAMES.filter((pool) => tribes.has(pool.tribe)),
    animals: buildSandboxAnimals(),
    jobExperience: [COLLECTOR_GENERAL_XP_TRACK, HUNTER_GENERAL_XP_TRACK, FARMER_WHEAT_XP_TRACK],
    atomicAnimations: buildSandboxAtomicAnimations(),
  });
}

/** A real-content override wins whole: it already ships footprints, so the footprint overlay applies
 *  only to the sandbox catalog. */
export function resolveWorldContent(
  map: TerrainTypeIds | undefined,
  options: WorldContentOptions,
  extras?: SandboxContentExtras,
): ContentSet {
  return (
    options.content ??
    sandboxContent(map, {
      ...extras,
      ...(options.footprints !== undefined ? { buildingFootprints: options.footprints } : {}),
    })
  );
}

export function sandboxGoods(): readonly GoodRef[] {
  return sandboxContent().goods.map((good) => ({ typeId: good.typeId, id: good.id }));
}
