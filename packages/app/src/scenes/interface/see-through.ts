import { grassTerrain } from '@open-northland/content/catalog/buildings';
import { FRANK } from '@open-northland/content/catalog/civilizations';
import {
  BUILDING_HANDCART_YARD,
  BUILDING_HOME_04,
  BUILDING_JOINERY_03,
  BUILDING_WELL,
  VEHICLE_HANDCART,
} from '@open-northland/content/catalog/ids/index';
import { JOB_CARRIER } from '@open-northland/content/catalog/jobs';
import { components, constructionBillForType, fx, type Simulation } from '@open-northland/sim';
import { HUMAN_PLAYER } from '@open-northland/world/game/rules';
import {
  placeBuiltSandboxBuilding,
  placeSandboxSite,
  spawnSandboxSettler,
  spawnVehicleDirect,
} from '@open-northland/world/game/sandbox/index';
import type { SceneDefinition } from '../types.js';

const { Building, Stockpile, UnderConstruction, Vehicle } = components;

const MAP_W = 20;
const MAP_H = 18;
/** Part built, so the site shows both the cart's risen part and the rest. */
const YARD_BUILT = fx.fromFloat(0.6);
/** Each house hides what stands the given rows behind it. */
const SHOP = { x: 4, y: 11 } as const;
const YARD = { x: 4, y: 9 } as const;
const HOME = { x: 9, y: 11 } as const;
const WELL = { x: 9, y: 8 } as const;
const CART_HOUSE = { x: 14, y: 11 } as const;
const CART = { x: 14, y: 9 } as const;
const CARRIERS = [
  { x: 8, y: 15 },
  { x: 10, y: 15 },
] as const;

function build(sim: Simulation): void {
  const opts = { tribe: FRANK };
  const yard = placeSandboxSite(sim, BUILDING_HANDCART_YARD, YARD.x, YARD.y, HUMAN_PLAYER, opts);
  sim.world.mut(yard, Building).built = YARD_BUILT;
  sim.world.mut(yard, UnderConstruction).labor = YARD_BUILT;
  // Progress holds only over delivered material, so the site's bill lies in its hold.
  const hold = sim.world.mut(yard, Stockpile).amounts;
  for (const line of constructionBillForType(sim.content.buildings, BUILDING_HANDCART_YARD))
    hold.set(line.goodType, line.amount);
  placeBuiltSandboxBuilding(sim, BUILDING_JOINERY_03, SHOP.x, SHOP.y, HUMAN_PLAYER, opts);
  placeBuiltSandboxBuilding(sim, BUILDING_WELL, WELL.x, WELL.y, HUMAN_PLAYER, opts);
  placeBuiltSandboxBuilding(sim, BUILDING_HOME_04, HOME.x, HOME.y, HUMAN_PLAYER, opts);
  spawnVehicleDirect(sim, VEHICLE_HANDCART, CART.x, CART.y, opts);
  placeBuiltSandboxBuilding(sim, BUILDING_JOINERY_03, CART_HOUSE.x, CART_HOUSE.y, HUMAN_PLAYER, opts);
  for (const at of CARRIERS) spawnSandboxSettler(sim, JOB_CARRIER, at.x, at.y, HUMAN_PLAYER, opts);
}

/** Tall Frankish houses, each hiding something small behind it: an unfinished handcart, a well and a
 *  standing handcart. The browser view is the check that the see-through view reaches each of them with the
 *  pointer, and that an order's targets are outlined through the houses. */
export const seeThroughScene: SceneDefinition = {
  id: 'see-through',
  seed: 5,
  terrain: grassTerrain(MAP_W, MAP_H),
  build,
  graphicTribes: [FRANK],
  // Any zoom but 1 opens the view on the settlers.
  initialZoom: 1.2,
  runTicks: 1,
  checks: [
    {
      label: 'one handcart is being built and another stands ready',
      predicate: (sim) =>
        [...sim.world.query(Building, UnderConstruction)].length === 1 &&
        [...sim.world.query(Vehicle)].length === 1,
    },
  ],
};
