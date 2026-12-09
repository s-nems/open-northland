import {
  Building,
  JobAssignment,
  ownerOf,
  Residence,
  Resting,
  Sheltering,
} from '../../../components/index.js';
import type { Entity } from '../../../ecs/world.js';
import { releaseShelter } from '../../defence/system.js';
import { releaseEmployment } from '../../economy/jobs/binding.js';
import { residentsOf } from '../../family/households.js';
import { leaveHome } from '../../family/lodging.js';
import { releaseTowerPost } from '../../settlers/drives/tower-post.js';
import { stepOut } from '../../settlers/indoors.js';
import { wakeIdle } from '../../settlers/planner/idle-replan.js';
import { assignedWorkers } from '../../stores/assigned-workers.js';
import type { MissionPass } from '../pass.js';
import type { Handed } from './seat-tribes.js';

/** Note the buildings among `handed`, whose people {@link releaseForeignOccupants} sorts out after the pass. */
export function noteHandedHouses(pass: MissionPass, handed: readonly Handed[]): void {
  for (const { entity } of handed) {
    if (!pass.world.has(entity, Building)) continue;
    pass.handedHouses ??= new Set();
    pass.handedHouses.add(entity);
  }
}

/**
 * Release everyone a building the pass handed over still holds for another side: its workers and garrison,
 * the families living in it, the civilians sheltering in it and whoever is inside. Each is unbound and
 * stepped out; a person on the building's side stays. Sides are compared once all the pass's results have
 * run, so people handed along with their buildings, as `ChangePlayerPlayerId` hands them, keep their
 * bindings whatever the order of the lines. Authored rule: whether the original evicts is unverified.
 */
export function releaseForeignOccupants(pass: MissionPass): void {
  const houses = pass.handedHouses;
  if (houses === undefined) return;
  const { world } = pass;
  const held = new Map<Entity, Entity[]>();
  const hold = (house: Entity, e: Entity): void => {
    const people = held.get(house);
    if (people === undefined) held.set(house, [e]);
    else if (!people.includes(e)) people.push(e);
  };
  for (const house of houses) {
    for (const e of assignedWorkers(world, house)) hold(house, e);
    for (const e of residentsOf(world, house)) hold(house, e);
  }
  // One walk over each indoor store, whatever the number of houses handed.
  for (const e of world.query(Sheltering)) {
    const shelter = world.get(e, Sheltering).shelter;
    if (houses.has(shelter)) hold(shelter, e);
  }
  for (const e of world.query(Resting)) {
    const at = world.get(e, Resting).at;
    if (houses.has(at)) hold(at, e);
  }
  for (const house of [...held.keys()].sort((a, b) => a - b)) {
    if (!world.isAlive(house)) continue;
    const side = ownerOf(world, house);
    const people = held.get(house) ?? [];
    for (const e of people.sort((a, b) => a - b)) if (ownerOf(world, e) !== side) release(pass, house, e);
  }
}

function release(pass: MissionPass, house: Entity, e: Entity): void {
  const { world, ctx } = pass;
  if (world.tryGet(e, JobAssignment)?.workplace === house) {
    releaseTowerPost(world, ctx, e); // steps him off the tower while the binding it reads is still there
    releaseEmployment(world, ctx, e);
  }
  if (world.tryGet(e, Residence)?.home === house) leaveHome(world, e, house);
  if (world.tryGet(e, Sheltering)?.shelter === house) releaseShelter(world, e);
  if (world.tryGet(e, Resting)?.at === house) stepOut(world, e);
  wakeIdle(world, e);
}
