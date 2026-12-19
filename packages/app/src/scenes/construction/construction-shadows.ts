import { grassTerrain, VIKING } from '@open-northland/content/catalog/buildings';
import { EGYPTIAN, SARACEN } from '@open-northland/content/catalog/civilizations';
import {
  BUILDING_ARMORY,
  BUILDING_BAKERY,
  BUILDING_HOME_00,
  BUILDING_WELL,
} from '@open-northland/content/catalog/ids/index';
import {
  components,
  constructionBillForType,
  type Fixed,
  fx,
  ONE,
  type Simulation,
} from '@open-northland/sim';
import { HUMAN_PLAYER } from '@open-northland/world/game/rules';
import { placeBuiltSandboxBuilding, placeSandboxSite } from '@open-northland/world/game/sandbox/index';
import type { SceneDefinition } from '../types.js';

/**
 * Rows of building sites held at rising progress, each ending in the finished building: a stage's
 * shadow grows with the stage and gives way to the finished silhouette in the same tone. The egyptian
 * armory and the saracen bakery repeat their stage line in the source, which darkens the ground only
 * once. The saracen home shares its bob set's colouring with the headquarters a menu shows.
 */

const ROWS = [
  { tribe: VIKING, type: BUILDING_WELL },
  { tribe: VIKING, type: BUILDING_HOME_00 },
  { tribe: EGYPTIAN, type: BUILDING_ARMORY },
  { tribe: SARACEN, type: BUILDING_BAKERY },
  { tribe: SARACEN, type: BUILDING_HOME_00 },
] as const;
/** The progress each held site stands at, left to right; the finished building follows. */
const HELD_PCT = [20, 45, 70, 95] as const;
const PERCENT = 100;
const COLUMN_STEP = 9;
const ROW_STEP = 8;
const MARGIN = 5;
const MAP_W = MARGIN * 2 + COLUMN_STEP * HELD_PCT.length;
const MAP_H = MARGIN * 2 + ROW_STEP * (ROWS.length - 1);
const RUN_TICKS = 60;

const { Building, Health, Stockpile, UnderConstruction } = components;

const heldBuilt = (pct: number): Fixed => fx.fromFloat(pct / PERCENT);

function build(sim: Simulation): void {
  ROWS.forEach(({ tribe, type }, row) => {
    const y = MARGIN + row * ROW_STEP;
    HELD_PCT.forEach((pct, column) => {
      const site = placeSandboxSite(sim, type, MARGIN + column * COLUMN_STEP, y, HUMAN_PLAYER, { tribe });
      // Delivered and raised with no crew, so the site holds its stage undamaged.
      const building = sim.world.mut(site, Building);
      building.built = heldBuilt(pct);
      sim.world.mut(site, UnderConstruction).labor = building.built;
      const health = sim.world.mut(site, Health);
      health.hitpoints = Math.trunc((building.built * health.max) / ONE);
      const stock = sim.world.mut(site, Stockpile).amounts;
      for (const line of constructionBillForType(sim.content.buildings, building.buildingType))
        stock.set(line.goodType, line.amount);
    });
    placeBuiltSandboxBuilding(sim, type, MARGIN + HELD_PCT.length * COLUMN_STEP, y, HUMAN_PLAYER, { tribe });
  });
}

function heldSites(sim: Simulation): Fixed[] {
  return [...sim.world.query(Building, UnderConstruction)].map((e) => sim.world.get(e, Building).built);
}

export const constructionShadowsScene: SceneDefinition = {
  id: 'construction-shadows',
  seed: 3,
  terrain: grassTerrain(MAP_W, MAP_H),
  build,
  graphicTribes: [VIKING, EGYPTIAN, SARACEN],
  runTicks: RUN_TICKS,
  initialZoom: 0.8,
  checks: [
    {
      label: 'every site still stands at the progress it was held at',
      predicate: (sim) => {
        const built = heldSites(sim).sort((a, b) => a - b);
        const held = ROWS.flatMap(() => HELD_PCT.map(heldBuilt)).sort((a, b) => a - b);
        return built.length === held.length && built.every((value, i) => value === held[i]);
      },
    },
  ],
};
