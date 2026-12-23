import { VEHICLE_HANDCART, VEHICLE_OXCART } from '@open-northland/content/catalog/ids/index';
import { playerSwatchHex } from '@open-northland/content/catalog/roster';
import { messages } from '@open-northland/i18n';
import type { Entity, Simulation, VehicleView } from '@open-northland/sim';
import { HUMAN_PLAYER } from '@open-northland/world/game/rules';
import { fixedViewerSeat } from '@open-northland/world/game/viewer-seat';
import { describe, expect, it } from 'vitest';
import { type VehicleHoverContext, vehicleHoverModel } from '../../../src/hud/hover-card/vehicle.js';
import { tradeDomesticScene } from '../../../src/scenes/economy/trade-domestic.js';
import { createSceneSim } from '../../../src/scenes/index.js';
import { vehiclesScene } from '../../../src/scenes/vehicles/vehicles.js';
import { ctxOf } from '../../support/sandbox.js';

/** Another seat than the viewer's. */
const OTHER_PLAYER = HUMAN_PLAYER + 1;

/** The scene `ticks` in, read by `viewer` at war with everyone, the trader seam wired. */
function world(
  scene: typeof vehiclesScene,
  ticks = 1,
  viewer = HUMAN_PLAYER,
): { sim: Simulation; ctx: VehicleHoverContext } {
  const sim = createSceneSim(scene);
  for (let i = 0; i < ticks; i++) sim.step();
  return {
    sim,
    ctx: {
      ...ctxOf(sim),
      viewer: fixedViewerSeat(viewer),
      diplomacyStance: () => 'enemy',
      traderView: (entity) => sim.traderView(entity as Entity),
    },
  };
}

function ownVehicle(sim: Simulation, type: number): VehicleView {
  const view = sim.vehiclesOf(HUMAN_PLAYER).find((v) => v.vehicleType === type);
  if (view === undefined) throw new Error(`no own vehicle of type ${type}`);
  return view;
}

const panel = () => messages().hud.vehiclePanel;

describe('vehicle hover card model', () => {
  it("names another seat's owner and commander, and keeps its hold and route to itself", () => {
    const { sim, ctx } = world(vehiclesScene, 1, OTHER_PLAYER);
    const oxcart = ownVehicle(sim, VEHICLE_OXCART);
    const handcart = ownVehicle(sim, VEHICLE_HANDCART);

    const loaded = vehicleHoverModel(sim.snapshot(), oxcart.entity, ctx);
    const crewed = vehicleHoverModel(sim.snapshot(), handcart.entity, ctx);

    expect(loaded?.owner).toEqual({
      player: HUMAN_PLAYER,
      stance: 'enemy',
      colour: playerSwatchHex(HUMAN_PLAYER),
    });
    expect(loaded?.rows).toEqual([]);
    expect(crewed?.facts.map((fact) => fact.label)).toEqual([panel().roles.cart]);
  });

  it("keeps another seat's trader route to itself", () => {
    const { sim, ctx } = world(tradeDomesticScene, 2, OTHER_PLAYER);
    const cart = ownVehicle(sim, VEHICLE_HANDCART);

    const labels = vehicleHoverModel(sim.snapshot(), cart.entity, ctx)?.facts.map((fact) => fact.label);

    expect(labels).toEqual([panel().roles.cart]);
  });
});
