import type { TerrainEntities } from '../../schema/maps/entities.js';
import { NAMED_SEAT_PLAYER } from '../ids.js';
import type { Family, Group, Unit } from '../script.js';
import type { LoweringNames } from './names.js';
import { byId, named, ScriptNotLowered } from './refusal.js';

type UnitKind = Unit['kind'];
type Entities = { -readonly [Lane in keyof TerrainEntities]: TerrainEntities[Lane] };

/** The `attachtohouse` slot column of a lowered attachment, which nothing reads. */
const UNREAD_ATTACH_SLOT = 0;

/** The script player of a unit's seat: `wild` is player 20, whom the game gives no owner. */
function playerOf(seat: number | 'wild'): number {
  return seat === 'wild' ? NAMED_SEAT_PLAYER : seat;
}

/**
 * A document's units and families as the authored placements the world build joins: each kind in
 * stored order, names as stored, a unit's group as its mission object id, and every unit another
 * names as the node it stands on. Throws `ScriptNotLowered` for an id that names nothing or a unit of
 * the wrong kind, and for an experience track the content lacks.
 */
export function lowerUnits(
  units: readonly Unit[],
  families: readonly Family[],
  groups: ReadonlyMap<string, Group>,
  names: Pick<LoweringNames, 'experienceTrack'>,
): TerrainEntities {
  const placed = byId(units, 'units');
  const node = <Kind extends UnitKind>(id: string, kind: Kind, where: string) => {
    const unit = named(placed, id, where);
    if (unit.kind !== kind) throw new ScriptNotLowered('danglingReference', `${where} (${id})`);
    return { hx: unit.hx, hy: unit.hy };
  };
  const missionId = (group: string | undefined, where: string) =>
    group === undefined ? {} : { missionId: named(groups, group, where).number };
  const goods = (stock: readonly { readonly good: string; readonly count: number }[] | undefined) =>
    stock === undefined ? {} : { goods: stock.map(({ good, count }) => ({ name: good, count })) };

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
      case 'building':
        entities.buildings.push({
          name: unit.house,
          level: unit.level,
          player: playerOf(unit.seat),
          hx,
          hy,
          ...missionId(unit.group, `${where}.group`),
          ...goods(unit.stock),
          ...(unit.conditionPct === undefined ? {} : { conditionPct: unit.conditionPct }),
        });
        break;
      case 'vehicle':
        entities.vehicles.push({
          tribe: unit.tribe,
          type: unit.vehicle,
          player: unit.seat,
          hx,
          hy,
          ...missionId(unit.group, `${where}.group`),
          ...goods(unit.stock),
        });
        break;
      case 'person': {
        const { crews } = unit;
        entities.humans.push({
          tribe: unit.tribe,
          role: unit.job,
          player: playerOf(unit.seat),
          hx,
          hy,
          ...missionId(unit.group, `${where}.group`),
          ...(unit.behaviour === undefined ? {} : { behaviourFlags: unit.behaviour }),
          ...(unit.gathers === undefined ? {} : { producedGood: unit.gathers }),
          ...(unit.attachedTo === undefined
            ? {}
            : {
                attach: unit.attachedTo.map((id, at) => ({
                  ...node(id, 'building', `${where}.attachedTo.${at}`),
                  slot: UNREAD_ATTACH_SLOT,
                })),
              }),
          ...(crews === undefined
            ? {}
            : {
                boardVehicleAt: {
                  ...node(crews.vehicle, 'vehicle', `${where}.crews.vehicle`),
                  inside: crews.inside,
                },
              }),
          ...(unit.experience === undefined
            ? {}
            : {
                experience: unit.experience.map(({ track, amount }, at) => ({
                  track:
                    typeof track === 'number'
                      ? track
                      : names.experienceTrack(track, `${where}.experience.${at}.track`),
                  amount,
                })),
              }),
          ...(unit.equipment === undefined ? {} : { equipment: unit.equipment }),
          ...(unit.hitpoints === undefined ? {} : { hitpoints: unit.hitpoints }),
          ...(unit.scalePct === undefined ? {} : { scalePct: unit.scalePct }),
        });
        break;
      }
      case 'animal':
        entities.animals.push({
          species: unit.species,
          player: playerOf(unit.seat),
          hx,
          hy,
          ...missionId(unit.group, `${where}.group`),
          ...(unit.behaviour === undefined ? {} : { behaviour: unit.behaviour }),
        });
        break;
      case 'signpost':
        entities.guides.push({ player: unit.seat, hx, hy });
        break;
    }
  }
  for (const [index, family] of families.entries()) {
    const where = `families.${index}`;
    const woman = node(family.woman, 'person', `${where}.woman`);
    entities.familyLinks.push(
      family.kind === 'marry'
        ? { kind: 'marry', woman, man: node(family.man, 'person', `${where}.man`) }
        : { kind: 'childOfWoman', child: node(family.child, 'person', `${where}.child`), woman },
    );
  }
  return entities;
}
