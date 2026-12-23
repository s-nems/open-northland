import type { WorldTribes } from '@open-northland/content/catalog/civilizations';
import { contentJoins, type LoweredMapScript, type TerrainEntities } from '@open-northland/data';
import type { FlowingThing } from './match/seat-flows.js';
import {
  MAP_TRIBES,
  type SeatedPerson,
  type SeatTribeRemap,
  seatedPerson,
  spawned,
} from './match/seat-tribes.js';
import { PRIMARY_TRIBE } from './rules.js';
import { type AuthoredWorldRows, authoredHouses } from './world/authored-houses.js';

/** The looks of the map's authored buildings, as the session's seat choices move them. */
export function authoredLooks(
  entities: TerrainEntities | undefined,
  rows: AuthoredWorldRows,
  seatTribes: SeatTribeRemap = MAP_TRIBES,
): Set<number> {
  const houses = authoredHouses(rows);
  const looks = new Set<number>();
  for (const building of entities?.buildings ?? []) {
    const house = houses(building);
    const placed = { owner: building.player, missionId: building.missionId, at: building };
    const look = house === undefined ? undefined : seatTribes.building(placed, house.look);
    if (look !== undefined) looks.add(look);
  }
  return looks;
}

/**
 * The civilizations a world fields: the seats' roster tribes plus the nations of every authored building
 * and the tribes of every authored settler, including later mission reinforcements, as the session's
 * seat tribes restamp them. Each one costs its own atlas pages, so the loaders take this set rather than
 * every tribe the content describes.
 */
export function worldTribes(
  script: (Pick<LoweredMapScript, 'players'> & Partial<Pick<LoweredMapScript, 'missions' | 'ai'>>) | null,
  entities: TerrainEntities | undefined,
  rows: AuthoredWorldRows,
  seatTribes: SeatTribeRemap = MAP_TRIBES,
): WorldTribes {
  // The base is pinned even on a map that fields no viking: it backs every building type and character
  // look the other tribes do not skin, at the cost of its own pages on such a map.
  const tribes = new Set<number>([PRIMARY_TRIBE]);
  // An animal species draws through the wildlife lane rather than a people's bob sets.
  const species = new Set(
    (rows.animals ?? []).flatMap((a) => (a.tribeType === undefined ? [] : [a.tribeType])),
  );
  const monsterTribe = new Map(
    (rows.species ?? []).flatMap((row) =>
      row.typeId === undefined || row.tribe === undefined ? [] : [[row.typeId, row.tribe] as const],
    ),
  );
  const add = (tribe: number | undefined): void => {
    if (tribe !== undefined && tribe > 0 && !species.has(tribe)) tribes.add(tribe);
  };
  for (const seat of script?.players ?? []) add(seat.tribeId);
  // The same joins the placements themselves resolve through, so the art loaded and the tribe the sim
  // stamps can never disagree.
  const joins = contentJoins(rows);
  // A settler's tribe as the sim stamps it: its seat's people choice over the tribe it was made as.
  const settlerTribe = (thing: FlowingThing, tribe: number | undefined, person: SeatedPerson) =>
    tribe === undefined ? undefined : seatTribes.human(thing, person, tribe);
  for (const seat of script?.ai ?? []) {
    for (const task of seat.tasks) {
      if (task.kind !== 'createCreatures') continue;
      const raised = { owner: seat.player, missionId: task.missionId, at: { hx: task.x, hy: task.y } };
      add(settlerTribe(raised, task.tribe, seatedPerson(task.pinned, task.hero)));
    }
  }
  for (const mission of script?.missions ?? []) {
    for (const op of mission.results) {
      // A script-enabled house makes its nation a build nation of the seat, so its art must load too.
      if (op.opcode === 'EnableHouse') {
        const tribe = op.tribe.ref === 'id' ? op.tribe.id : joins.tribe(op.tribe.name);
        add(tribe === undefined ? undefined : seatTribes.tribe(op.player, tribe));
        continue;
      }
      if (op.opcode === 'TurnHumansIntoAnimals') {
        if (op.monster !== true) continue;
        const resolved =
          op.tribe.ref === 'id'
            ? op.tribe.id
            : (joins.monster(op.tribe.name) ?? joins.tribe(op.tribe.name) ?? joins.animal(op.tribe.name));
        add(resolved === undefined ? undefined : monsterTribe.get(resolved));
        continue;
      }
      if (op.opcode !== 'SetHuman' && op.opcode !== 'SetHumanX') continue;
      const tribe = op.tribe.ref === 'id' ? op.tribe.id : joins.tribe(op.tribe.name);
      add(settlerTribe(spawned(op, op.humanId), tribe, seatedPerson(op.pinned, op.hero)));
    }
  }
  for (const human of entities?.humans ?? []) {
    const placed = { owner: human.player, missionId: human.missionId, at: human };
    add(settlerTribe(placed, joins.tribe(human.tribe), seatedPerson(human.pinned, human.hero)));
  }
  // A house of a nation's set brings that nation's people, as a building it raises staffs them.
  const nationOf = new Map((rows.buildingSets ?? []).map((set) => [set.id, set.nation]));
  for (const look of authoredLooks(entities, rows, seatTribes)) {
    const set = rows.buildingLooks?.[look]?.set;
    add(set === undefined ? undefined : nationOf.get(set));
  }
  return [PRIMARY_TRIBE, ...[...tribes].filter((t) => t !== PRIMARY_TRIBE).sort((a, b) => a - b)];
}
