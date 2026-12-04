import { HOUSE_BEHAVIOUR, UNTAGGED_GROUP_NUMBER } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { Building, hasHouseBehaviour, ownerOf, Person, Vehicle } from '../../../src/components/index.js';
import type { Entity } from '../../../src/ecs/world.js';
import type { Simulation } from '../../../src/index.js';
import {
  type MissionKind,
  missionGroupGone,
  missionIdOf,
  missionMembers,
} from '../../../src/systems/missions/targets.js';
import { createVehicle } from '../../../src/systems/vehicles/index.js';
import { placing } from '../../fixtures/buildings.js';
import { ctxOf } from '../../fixtures/context.js';
import {
  firingSim,
  goalSim,
  HUT_LARGE,
  holds,
  houseContent,
  LOAD_PASS,
  POINT,
  spawn,
  VIKING,
  WOLF,
} from './support.js';

/** Id 0 of every kind of unit a script names by group, and the four kinds' separate number spaces. */

const OWNER = 2;
const OTHER = 3;
const GROUP = 5;
const HANDCART = 1;
const WOODCUTTER = 1;
const CARPENTER = 2;
/** The four cells the fixtures stand their units on, apart so no placement pushes another. */
const SPOTS = [0, 4, 8, 12].map((dx) => ({ hx: POINT.hx + dx, hy: POINT.hy }));

function at(index: number): { hx: number; hy: number } {
  const spot = SPOTS[index];
  if (spot === undefined) throw new Error(`no spot ${index}`);
  return spot;
}

function house(sim: Simulation, spot: number, owner: number, missionId?: number): void {
  const { hx, hy } = at(spot);
  sim.enqueueSetup({
    kind: 'placeBuilding',
    ...placing(sim.content, HUT_LARGE, VIKING),
    x: hx,
    y: hy,
    owner,
    ...(missionId !== undefined ? { missionId } : {}),
  });
}

function animal(sim: Simulation, spot: number, missionId?: number): void {
  const { hx, hy } = at(spot);
  sim.enqueueSetup({
    kind: 'spawnAnimalHerd',
    tribe: WOLF,
    x: hx,
    y: hy,
    count: 1,
    ...(missionId !== undefined ? { missionId } : {}),
  });
}

function cart(sim: Simulation, spot: number, owner: number, missionId?: number): Entity {
  const { hx, hy } = at(spot);
  const e = createVehicle(sim.world, ctxOf(sim), {
    vehicleType: HANDCART,
    x: hx,
    y: hy,
    tribe: VIKING,
    owner,
    ...(missionId !== undefined ? { missionId } : {}),
  });
  if (e === null) throw new Error('vehicle type not in the fixture');
  return e;
}

/** The ids the members of `kind` that id 0 names carry, and their owners, ascending by entity. */
function untagged(sim: Simulation, kind: MissionKind): { ids: number[]; owners: (number | undefined)[] } {
  const members = missionMembers(sim.world, kind, UNTAGGED_GROUP_NUMBER);
  return {
    ids: members.map((e) => missionIdOf(sim.world, e)),
    owners: members.map((e) => ownerOf(sim.world, e)),
  };
}

describe('a group of 0', () => {
  it('names every person never given a group, of every player', () => {
    const sim = goalSim({ opcode: 'CheckHumanJob', humanId: UNTAGGED_GROUP_NUMBER, job: CARPENTER });
    spawn(sim, { player: OWNER, job: WOODCUTTER, at: at(0) });
    spawn(sim, { player: OWNER, job: CARPENTER, at: at(1), missionId: GROUP });
    spawn(sim, { player: OTHER, job: CARPENTER, at: at(2) });
    sim.run(LOAD_PASS);
    expect(untagged(sim, 'human')).toEqual({ ids: [0, 0], owners: [OWNER, OTHER] });
    expect(holds(sim)).toBe(true); // the other player's carpenter counts
  });

  it('names every vehicle never given a group, of every player', () => {
    const sim = goalSim({ opcode: 'VehiclesDied', vehicleId: UNTAGGED_GROUP_NUMBER });
    cart(sim, 0, OWNER, GROUP);
    const loose = cart(sim, 1, OTHER);
    sim.run(LOAD_PASS);
    expect(untagged(sim, 'vehicle')).toEqual({ ids: [0], owners: [OTHER] });
    expect(holds(sim)).toBe(false);
    expect(missionGroupGone(sim.world, 'vehicle', GROUP)).toBe(false);
    sim.world.destroy(loose);
    expect(missionGroupGone(sim.world, 'vehicle', UNTAGGED_GROUP_NUMBER)).toBe(true);
  });

  it('names every building never given a group, of every player', () => {
    const sim = firingSim(
      [{ opcode: 'SetHouseBehaviourFlag', objectId: UNTAGGED_GROUP_NUMBER, index: 0, flag: true }],
      houseContent(),
    );
    house(sim, 0, OWNER);
    house(sim, 1, OTHER);
    house(sim, 2, OWNER, GROUP);
    sim.run(LOAD_PASS);
    const flagged = [...sim.world.query(Building)].map((e) => ({
      id: missionIdOf(sim.world, e),
      indestructible: hasHouseBehaviour(sim.world, e, HOUSE_BEHAVIOUR.INDESTRUCTIBLE),
    }));
    expect(flagged).toEqual([
      { id: 0, indestructible: true },
      { id: 0, indestructible: true },
      { id: GROUP, indestructible: false },
    ]);
  });

  it('names every animal never given a group, in a number space of its own', () => {
    const sim = firingSim([{ opcode: 'RemoveAnimals', objectId: GROUP }], houseContent());
    animal(sim, 0);
    animal(sim, 1, GROUP);
    house(sim, 2, OWNER, GROUP);
    sim.run(LOAD_PASS);
    // The building of the animals' number stands: the two kinds number apart.
    expect(missionMembers(sim.world, 'house', GROUP)).toHaveLength(1);
    expect(missionGroupGone(sim.world, 'animal', GROUP)).toBe(true);
    expect(untagged(sim, 'animal')).toEqual({ ids: [0], owners: [undefined] });
    expect(missionMembers(sim.world, 'human', UNTAGGED_GROUP_NUMBER)).toEqual([]);
    expect(sim.world.count(Person) + sim.world.count(Vehicle)).toBe(0);
  });
});
