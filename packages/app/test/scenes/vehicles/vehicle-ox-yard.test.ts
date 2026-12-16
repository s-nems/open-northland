import { VEHICLE_CART_NO_OX, VEHICLE_OXCART } from '@open-northland/content/catalog/ids/index';
import { components } from '@open-northland/sim';
import { expect, it } from 'vitest';
import { createSceneSim } from '../../../src/scenes/runtime.js';
import { vehicleOxYardScene } from '../../../src/scenes/vehicles/vehicle-ox-yard.js';
import { sceneAcceptance } from '../scene-case.js';

sceneAcceptance(vehicleOxYardScene, import.meta.url);

it('launches bare carts and transforms one only after its farm animal walks to it', () => {
  const sim = createSceneSim(vehicleOxYardScene);
  const { DraughtAnimal, Livestock, Position, Vehicle } = components;
  const launches: number[] = [];
  let walkingTicks = 0;
  let transformed = false;
  for (let tick = 0; tick < vehicleOxYardScene.runTicks; tick++) {
    sim.step();
    for (const event of sim.events.current()) {
      if (event.kind === 'vehicleCreated') launches.push(event.vehicleType);
    }
    for (const animal of sim.world.query(DraughtAnimal, Position)) {
      const cart = sim.world.get(animal, DraughtAnimal).vehicle;
      expect(sim.world.get(cart, Vehicle).vehicleType).toBe(VEHICLE_CART_NO_OX);
      expect([...sim.world.query(Livestock)]).toHaveLength(5);
      walkingTicks++;
    }
    if (sim.vehiclesOf(0).some((v) => v.vehicleType === VEHICLE_OXCART)) {
      expect(walkingTicks).toBeGreaterThan(1);
      expect([...sim.world.query(Livestock)]).toHaveLength(4);
      transformed = true;
      break;
    }
  }
  expect(transformed).toBe(true);
  expect(launches.length).toBeGreaterThan(0);
  expect(launches.every((type) => type === VEHICLE_CART_NO_OX)).toBe(true);
});

it('continues building new carts when no cows exist', () => {
  const sim = createSceneSim(vehicleOxYardScene);
  for (const animal of [...sim.world.query(components.Livestock)]) sim.world.destroy(animal);
  sim.run(vehicleOxYardScene.runTicks);
  const carts = sim.vehiclesOf(0);
  expect(carts.length).toBeGreaterThanOrEqual(3);
  expect(carts.every((v) => v.vehicleType === VEHICLE_CART_NO_OX && v.task === 'waitsForAnimal')).toBe(true);
  expect(carts.every((v) => !v.harnessed)).toBe(true);
});
