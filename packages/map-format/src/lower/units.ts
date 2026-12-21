import {
  ATTACH_ROLE,
  CATAPULT_FIGHT_TRACK,
  figureMembership,
  NAMED_SEAT_PLAYER,
  PERSONAL_FIGHT_TRACK,
  peopleOnSeat,
  type TerrainEntities,
} from '@open-northland/data';
import { idNumber } from '../ids.js';
import { FIRST_BUILDING_STAGE } from '../script/building.js';
import {
  CATAPULT_TRACK,
  type Family,
  FIGHT_TRACK,
  type Group,
  type SeatTribe,
  type Unit,
} from '../script/document.js';
import { ANIMAL_TRAITS, namesMask, PERSON_TRAITS } from '../script/masks.js';
import type { LoweredFigure, LoweringNames } from './names.js';
import { byId, named, ScriptNotLowered } from './refusal.js';

type UnitKind = Unit['kind'];
type Entities = { -readonly [Lane in keyof TerrainEntities]: TerrainEntities[Lane] };

/** The track each engine-owned experience name lowers to. */
const ENGINE_TRACK_NUMBERS: ReadonlyMap<string, number> = new Map([
  [FIGHT_TRACK, PERSONAL_FIGHT_TRACK],
  [CATAPULT_TRACK, CATAPULT_FIGHT_TRACK],
]);

/** What a lowered person row's `tribe` and `role` both hold for a man of no people. */
export const NO_PEOPLE_NAME = 'none';

/** Whether a lowered person row of `tribe` and `role` places a man of no people. */
export function ofNoPeople(tribe: string, role: string): boolean {
  return tribe === NO_PEOPLE_NAME && role === NO_PEOPLE_NAME;
}

/** The script player of an animal's seat: `wild` is player 20, whom the game gives no owner. */
function playerOf(seat: number | 'wild'): number {
  return seat === 'wild' ? NAMED_SEAT_PLAYER : seat;
}

/**
 * A document's units and families as the authored placements the world build joins: each kind in
 * stored order, a person as his tribe and profession's job with a soldier's weapon in his hands and a
 * civilian's stage and a woman's sex beside it, pinned to his people where he is not of his seat's, a
 * monster as its species and the species' tribe, a vehicle
 * without a tribe as one of its seat's people, a building's stage written out, a unit's group as its
 * mission object id, and every unit another names as the node it stands on. Throws `ScriptNotLowered`
 * for an id that names nothing or a unit of the wrong kind, for a unit of no people on a seat the
 * roster lacks, and for a figure, a building's look or an experience track the content lacks.
 */
export function lowerUnits(
  units: readonly Unit[],
  families: readonly Family[],
  unitGroup: (id: string, seat: number | string, where: string) => Group,
  names: Pick<LoweringNames, 'experienceTrack' | 'building' | 'figure'>,
  seatTribe: SeatTribe,
): TerrainEntities {
  const placed = byId(units, 'units');
  const node = <Kind extends UnitKind>(id: string, kind: Kind, where: string) => {
    const unit = named(placed, id, where);
    if (unit.kind !== kind) throw new ScriptNotLowered('danglingReference', `${where} (${id})`);
    return { hx: unit.hx, hy: unit.hy };
  };
  const missionId = (
    { group, seat }: { group?: string | undefined; seat: number | string },
    where: string,
  ) => (group === undefined ? {} : { missionId: idNumber(unitGroup(group, seat, where).id) });
  const goods = (stock: readonly { readonly good: string; readonly amount: number }[] | undefined) =>
    stock === undefined ? {} : { goods: stock.map(({ good, amount }) => ({ name: good, count: amount })) };

  const entities: Entities = {
    buildings: [],
    humans: [],
    animals: [],
    vehicles: [],
    guides: [],
    familyLinks: [],
  };
  for (const [index, unit] of units.entries()) {
    const where = `units.${index}`;
    const { hx, hy } = unit;
    switch (unit.kind) {
      case 'building': {
        const { houseType, set, variant, stage = FIRST_BUILDING_STAGE } = unit;
        const identity = { houseType, set, ...(variant === undefined ? {} : { variant }), stage };
        names.building(identity, where);
        entities.buildings.push({
          ...identity,
          player: unit.seat,
          hx,
          hy,
          ...missionId(unit, `${where}.group`),
          ...goods(unit.stock),
          ...(unit.conditionPct === undefined ? {} : { conditionPct: unit.conditionPct }),
          ...(unit.hitpoints === undefined ? {} : { hitpoints: unit.hitpoints }),
          ...(unit.noUpgrade === undefined ? {} : { noUpgrade: unit.noUpgrade }),
          ...(unit.noStockLimit === undefined ? {} : { noStockLimit: unit.noStockLimit }),
        });
        break;
      }
      case 'vehicle': {
        const tribe = peopleOnSeat(unit.tribe, seatTribe(unit.seat));
        if (tribe === undefined) throw new ScriptNotLowered('danglingReference', `${where}.seat`);
        entities.vehicles.push({
          tribe,
          type: unit.vehicleType,
          player: unit.seat,
          hx,
          hy,
          ...missionId(unit, `${where}.group`),
          ...goods(unit.stock),
        });
        break;
      }
      case 'monster': {
        const played = names.figure({ species: unit.species }, seatTribe(unit.seat), where);
        entities.humans.push({
          tribe: played.tribe,
          species: unit.species,
          ...(figureMembership(unit) === 'pinned' ? { pinned: true } : {}),
          player: unit.seat,
          hx,
          hy,
          ...missionId(unit, `${where}.group`),
          ...(unit.behavior === undefined ? {} : { behaviourFlags: namesMask(PERSON_TRAITS, unit.behavior) }),
          ...(unit.hitpoints === undefined ? {} : { hitpoints: unit.hitpoints }),
          ...(unit.scalePct === undefined ? {} : { scalePct: unit.scalePct }),
          ...(unit.frostBlows === true ? { frostBlows: true as const } : {}),
        });
        break;
      }
      case 'person': {
        const { crews } = unit;
        // A soldier holds his weapon beside his profession's job; anyone else's weapon is no part of him.
        const { weapon, ...held } = unit.equipment ?? {};
        const played: LoweredFigure =
          unit.noPeople === true
            ? { tribe: NO_PEOPLE_NAME, job: NO_PEOPLE_NAME }
            : names.figure(
                {
                  tribe: unit.tribe,
                  profession: unit.profession,
                  hero: unit.hero,
                  stage: unit.stage,
                  sex: unit.sex,
                  weapon,
                },
                seatTribe(unit.seat),
                where,
              );
        const attach = (['home', 'work'] as const).flatMap((role) => {
          const id = unit[role];
          return id === undefined
            ? []
            : [{ ...node(id, 'building', `${where}.${role}`), role: ATTACH_ROLE[role] }];
        });
        entities.humans.push({
          tribe: played.tribe,
          role: played.job,
          ...(played.stage === undefined ? {} : { stage: played.stage }),
          ...(played.female === true ? { female: true } : {}),
          ...(played.hero === undefined ? {} : { hero: played.hero }),
          ...(figureMembership(unit) === 'pinned' ? { pinned: true } : {}),
          player: unit.seat,
          hx,
          hy,
          ...missionId(unit, `${where}.group`),
          ...(unit.behavior === undefined ? {} : { behaviourFlags: namesMask(PERSON_TRAITS, unit.behavior) }),
          ...(unit.gathers === undefined ? {} : { producedGood: unit.gathers }),
          ...(attach.length === 0 ? {} : { attach }),
          ...(crews === undefined
            ? {}
            : {
                boardVehicleAt: {
                  ...node(crews.vehicle, 'vehicle', `${where}.crews.vehicle`),
                  inside: crews.inside === true,
                },
              }),
          ...(unit.experience === undefined
            ? {}
            : {
                experience: unit.experience.map(({ track, amount }, at) => ({
                  track:
                    ENGINE_TRACK_NUMBERS.get(track) ??
                    names.experienceTrack(track, `${where}.experience.${at}.track`),
                  amount,
                })),
              }),
          ...(played.weapon === undefined && Object.keys(held).length === 0
            ? {}
            : { equipment: { ...(played.weapon === undefined ? {} : { weapon: played.weapon }), ...held } }),
          ...(unit.hitpoints === undefined ? {} : { hitpoints: unit.hitpoints }),
          ...(unit.scalePct === undefined ? {} : { scalePct: unit.scalePct }),
          ...(unit.frostBlows === true ? { frostBlows: true as const } : {}),
        });
        break;
      }
      case 'animal':
        entities.animals.push({
          species: unit.species,
          player: playerOf(unit.seat),
          hx,
          hy,
          ...missionId(unit, `${where}.group`),
          ...(unit.behavior === undefined ? {} : { behaviour: namesMask(ANIMAL_TRAITS, unit.behavior) }),
          ...(unit.holdsPlace === true ? { holdsPlace: true as const } : {}),
        });
        break;
      case 'signpost':
        entities.guides.push({ player: unit.seat, hx, hy });
        break;
    }
  }
  for (const [index, family] of families.entries()) {
    const where = `families.${index}`;
    entities.familyLinks.push(
      family.kind === 'couple'
        ? {
            kind: 'marry',
            woman: node(family.woman, 'person', `${where}.woman`),
            man: node(family.man, 'person', `${where}.man`),
          }
        : {
            kind: 'childOfWoman',
            child: node(family.child, 'person', `${where}.child`),
            woman: node(family.mother, 'person', `${where}.mother`),
          },
    );
  }
  return entities;
}
