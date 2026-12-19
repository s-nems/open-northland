import { type BuildingFootprint, sameFootprintCells as sameCellsOf } from '@open-northland/data';
import {
  Building,
  OwnPool,
  ownerOf,
  Person,
  Settler,
  setSettlerTribe,
  Vehicle,
} from '../../../components/index.js';
import { lookById, retribedLook } from '../../../core/content-index/looks.js';
import { contentIndex, levelOfStage, stageOfLevel } from '../../../core/content-index.js';
import type { Entity, World } from '../../../ecs/world.js';
import { resizeUnitHealth } from '../../lifecycle/unit-health.js';
import { ruledBuildingPool } from '../../match/strength-rules.js';
import { isHero } from '../../readviews/people/roles.js';
import type { MissionPass } from '../pass.js';
import type { MissionSeatTribe } from '../script.js';

/** A thing a handover gave away, with the owner it had before. */
export interface Handed {
  readonly entity: Entity;
  readonly from: number | undefined;
}

/** `entities` with their current owners, read before a handover restamps them. */
export function withOwners(world: World, entities: readonly Entity[]): readonly Handed[] {
  return entities.map((entity) => ({ entity, from: ownerOf(world, entity) }));
}

/**
 * The handover rule of a re-tribed seat, which the world build applies ahead to what it can see the
 * script will hand: a thing a handover just gave the seat that still carries the seat's authored people
 * takes the chosen people. It is a rule of its own, read off the thing's people alone: a person converts
 * whether he is of his seat's people or pinned to a named one, and keeps the membership he was made with.
 * A hero keeps his people, and so does a thing that came from another re-tribed seat carrying that
 * seat's choice. A thing the seat already held was not handed: a repeated handover
 * leaves it as the build or the handover that delivered it settled it. A house of the seat's authored
 * nation takes the look the chosen nation's set gives its type ({@link retribedLook}); it keeps its look
 * when that set has no look of the type or the two looks stand on different footprint cells, as the build
 * keeps it, so it is no correction. A house of a set every nation shares never moves. A converted house keeps its health
 * fraction of the chosen look's hit points, and its stage where the chosen look draws it, else stands at
 * its type's rung.
 */
export function retribeHanded(
  pass: MissionPass,
  mission: number,
  opcode: string,
  handed: readonly Handed[],
): void {
  const seats = pass.script.seatTribes;
  if (seats === undefined || seats.length === 0) return;
  let count = 0;
  for (const { entity, from } of handed) {
    if (!pass.world.isAlive(entity)) continue;
    const owner = ownerOf(pass.world, entity);
    if (owner === from) continue;
    const seat = seats.find((s) => s.player === owner);
    if (seat === undefined) continue;
    if (
      retribe(
        pass,
        entity,
        seat,
        seats.find((s) => s.player === from),
      )
    )
      count++;
  }
  if (count > 0) pass.ctx.events.emit({ kind: 'missionSeatTribeCorrected', mission, opcode, count });
}

/** Move `e` to the seat's chosen people when it is of the seat's authored people and not the giving
 *  seat's choice; whether it moved. */
function retribe(
  pass: MissionPass,
  e: Entity,
  seat: MissionSeatTribe,
  giver: MissionSeatTribe | undefined,
): boolean {
  const { world, ctx } = pass;
  const ours = (tribe: number): boolean => tribe === seat.authored && tribe !== giver?.chosen;
  const settler = world.tryGet(e, Settler);
  if (settler !== undefined) {
    if (!world.has(e, Person) || !ours(settler.tribe) || isHero(world, e)) return false;
    setSettlerTribe(world, e, seat.chosen);
    return true;
  }
  const vehicle = world.tryGet(e, Vehicle);
  if (vehicle !== undefined) {
    if (!ours(vehicle.tribe)) return false;
    world.mut(e, Vehicle).tribe = seat.chosen;
    return true;
  }
  const building = world.tryGet(e, Building);
  if (building === undefined) return false;
  const index = contentIndex(ctx.content);
  const tables = index.looks;
  const look = lookById(tables, building.look);
  // A house of a set every nation shares is no people's, so it never moves.
  if (look?.nation === undefined || !ours(look.nation)) return false;
  const chosen = retribedLook(tables, look, seat.chosen);
  if (chosen === undefined || !sameFootprintCells(look.footprint, chosen.footprint)) return false;
  const house = world.mut(e, Building);
  const stage = stageOfLevel(index, look, house.level);
  house.look = chosen.id;
  house.level = levelOfStage(index, chosen, stage);
  // A pool the map gave the house is its own, whatever its people.
  if (world.has(e, OwnPool)) return true;
  const previous = ruledBuildingPool(world, look.hitpoints);
  const next = ruledBuildingPool(world, chosen.hitpoints);
  if (previous !== undefined && next !== undefined) resizeUnitHealth(world, e, previous, next);
  return true;
}

/** Whether two footprints stand on the same cells, two absent ones included. */
function sameFootprintCells(a: BuildingFootprint | undefined, b: BuildingFootprint | undefined): boolean {
  return a === undefined || b === undefined ? a === b : sameCellsOf(a, b);
}
