import { describe, expect, it } from 'vitest';
import {
  Building,
  Evicted,
  JobAssignment,
  ownerOf,
  Residence,
  Resting,
  Settler,
  Sheltering,
} from '../../../../src/components/index.js';
import type { Entity } from '../../../../src/ecs/world.js';
import type { Simulation } from '../../../../src/index.js';
import { standsAtPost } from '../../../../src/systems/conflict/tower-post.js';
import type { MissionResultOp } from '../../../../src/systems/missions/index.js';
import { aiContent } from '../../../fixtures/ai-content.js';
import { placing } from '../../../fixtures/buildings.js';
import { grassNodeMap } from '../../../fixtures/terrain.js';
import { firingMission, runLoadPass, scriptedSim, VIKING } from '../support.js';

const OLD_SEAT = 2;
const NEW_SEAT = 3;
const HANDED_ID = 5;
const HQ_TYPE = 1;
const HOME_TYPE = 2;
const TOWER_TYPE = 15;
const BOWMAN = 40;
const CIVILIAN = 6;
/** Long enough for a posted archer to walk the few nodes to his tower and step inside. */
const WALK_IN_TICKS = 200;
const TOWER_AT = { x: 32, y: 32 };
const HOME_AT = { x: 20, y: 20 };
const HQ_AT = { x: 44, y: 20 };

function handingSim(results: readonly MissionResultOp[]): Simulation {
  return scriptedSim([firingMission(results)], aiContent(), grassNodeMap(64, 64));
}

function place(
  sim: Simulation,
  buildingType: number,
  at: { x: number; y: number },
  missionId?: number,
): Entity {
  const before = new Set(sim.world.query(Building));
  sim.enqueueSetup({
    kind: 'placeBuilding',
    ...placing(sim.content, buildingType, VIKING),
    x: at.x,
    y: at.y,
    owner: OLD_SEAT,
    ...(missionId === undefined ? {} : { missionId }),
  });
  sim.step();
  const placed = [...sim.world.query(Building)].find((e) => !before.has(e));
  if (placed === undefined) throw new Error(`setup: building ${buildingType} was refused`);
  return placed;
}

function spawnPerson(
  sim: Simulation,
  jobType: number,
  at: { x: number; y: number },
  {
    workplace,
    owner = OLD_SEAT,
    missionId,
  }: { workplace?: { x: number; y: number }; owner?: number; missionId?: number } = {},
): Entity {
  const before = new Set(sim.world.query(Settler));
  sim.enqueueSetup({
    kind: 'spawnSettler',
    jobType,
    tribe: VIKING,
    x: at.x,
    y: at.y,
    owner,
    ...(workplace === undefined ? {} : { workplace }),
    ...(missionId === undefined ? {} : { missionId }),
  });
  sim.step();
  const spawned = [...sim.world.query(Settler)].find((e) => !before.has(e));
  if (spawned === undefined) throw new Error('setup: settler was refused');
  return spawned;
}

describe('ChangeHousesPlayerId', () => {
  it('stands a garrison down from a tower handed to another player', () => {
    const sim = handingSim([{ opcode: 'ChangeHousesPlayerId', objectId: HANDED_ID, player: NEW_SEAT }]);
    const tower = place(sim, TOWER_TYPE, TOWER_AT, HANDED_ID);
    const archer = spawnPerson(
      sim,
      BOWMAN,
      { x: TOWER_AT.x - 4, y: TOWER_AT.y - 6 },
      { workplace: TOWER_AT },
    );
    sim.run(WALK_IN_TICKS);
    if (standsAtPost(sim.world, archer) !== tower) throw new Error('setup: tower not manned');

    runLoadPass(sim);

    expect(ownerOf(sim.world, tower)).toBe(NEW_SEAT);
    expect(standsAtPost(sim.world, archer)).toBeNull();
    expect(sim.world.has(archer, JobAssignment)).toBe(false);
    expect(sim.world.has(archer, Resting)).toBe(false);
  });

  it("releases the old side's workers, family, sheltering civilians and visitors, and keeps the new side's", () => {
    const sim = handingSim([{ opcode: 'ChangeHousesPlayerId', objectId: HANDED_ID, player: NEW_SEAT }]);
    const home = place(sim, HOME_TYPE, HOME_AT, HANDED_ID);
    const hq = place(sim, HQ_TYPE, HQ_AT, HANDED_ID);
    const resident = spawnPerson(sim, CIVILIAN, HOME_AT);
    const worker = spawnPerson(sim, CIVILIAN, HQ_AT);
    const sheltering = spawnPerson(sim, CIVILIAN, HQ_AT);
    const ally = spawnPerson(sim, CIVILIAN, HOME_AT, { owner: NEW_SEAT });
    // Bound and indoors as the drives leave them, before the script's first pass.
    const { world } = sim;
    world.add(resident, Residence, { home, since: 0 });
    world.add(resident, Resting, { at: home });
    world.add(worker, JobAssignment, { workplace: hq });
    world.add(worker, Resting, { at: hq });
    world.add(sheltering, Sheltering, { shelter: hq });
    world.add(sheltering, Resting, { at: hq });
    world.add(ally, Residence, { home, since: 0 });
    world.add(ally, Resting, { at: home });

    runLoadPass(sim);

    for (const e of [resident, worker, sheltering]) {
      expect(world.has(e, Resting)).toBe(false);
      expect(world.has(e, Residence)).toBe(false);
      expect(world.has(e, JobAssignment)).toBe(false);
      expect(world.has(e, Sheltering)).toBe(false);
    }
    // The old seat's assistant re-houses the family.
    expect(world.has(resident, Evicted)).toBe(true);
    expect(world.get(ally, Residence).home).toBe(home);
    expect(world.get(ally, Resting).at).toBe(home);
  });

  it('keeps the people a later line of the pass hands along with their buildings', () => {
    const sim = handingSim([
      { opcode: 'ChangeHousesPlayerId', objectId: HANDED_ID, player: NEW_SEAT },
      { opcode: 'ChangePlayerPlayerId', player: OLD_SEAT, otherPlayer: NEW_SEAT },
    ]);
    const home = place(sim, HOME_TYPE, HOME_AT, HANDED_ID);
    const resident = spawnPerson(sim, CIVILIAN, HOME_AT);
    sim.world.add(resident, Residence, { home, since: 0 });
    sim.world.add(resident, Resting, { at: home });

    runLoadPass(sim);

    expect(ownerOf(sim.world, resident)).toBe(NEW_SEAT);
    expect(sim.world.get(resident, Residence).home).toBe(home);
  });
});

describe('ChangeHumanPlayerId', () => {
  it("turns a civilian under cover out of its old player's shelter", () => {
    const sim = handingSim([{ opcode: 'ChangeHumanPlayerId', humanId: HANDED_ID, player: NEW_SEAT }]);
    const hq = place(sim, HQ_TYPE, HQ_AT);
    const civilian = spawnPerson(sim, CIVILIAN, HQ_AT, { missionId: HANDED_ID });
    sim.enqueueSetup({ kind: 'setDefenceMode', building: hq, enabled: true });
    sim.run(WALK_IN_TICKS);
    if (sim.world.tryGet(civilian, Resting)?.at !== hq) throw new Error('setup: civilian not under cover');

    runLoadPass(sim);

    expect(ownerOf(sim.world, civilian)).toBe(NEW_SEAT);
    expect(sim.world.has(civilian, Sheltering)).toBe(false);
    expect(sim.world.has(civilian, Resting)).toBe(false);
  });
});
