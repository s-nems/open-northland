import {
  type AuthoredJoinRows,
  type BuildingFootprint,
  type BuildingLookRows,
  buildingLooks,
  type LoweredMapScript,
  type MapAiSeat,
  type Membership,
  sameFootprintCells,
} from '@open-northland/data';
import type { GameSession } from '@open-northland/lockstep';
import type {
  MissionGoalOp,
  MissionHouseRef,
  MissionResultOp,
  MissionScript,
  MissionSeatTribe,
} from '@open-northland/sim';
import type { AuthoredPlacement } from '../world/authored-placements.js';
import type { MapScriptWorld } from '../world/build.js';
import { mapScriptWorld } from '../world/mission-script.js';
import {
  type FlowingThing,
  type FlowKind,
  flowOf,
  handedFlow,
  type SeatChange,
  type SeatFlows,
  type SeatScript,
  seatFlows,
} from './seat-flows.js';

/** A placed or spawned person as the remap reads him: his membership, and whether he is a hero. */
export interface SeatedPerson {
  readonly membership: Membership;
  readonly hero: boolean;
}

/** The person a lowered row, line or task makes: pinned where it says so, a hero where it names one. */
export const seatedPerson = (pinned: true | undefined, hero: unknown): SeatedPerson => ({
  membership: pinned === true ? 'pinned' : 'seat',
  hero: hero !== undefined,
});

/**
 * The tribe a thing takes once the lobby changed its seat's civilization (`docs/formats/MISSIONS.md`,
 * "Seats played as another civilization"). A person of his seat's people follows his own seat's choice;
 * one pinned to a named people keeps it. Whatever else reaches a re-tribed seat - a seat handed to it
 * whole, a handed id or area, a spawn for any of these - takes the chosen people when it is of the
 * seat's authored people, a pinned person included; a thing of another people stays that people, as do
 * a hero (Bjarni stays a viking), a monster, an animal, a house of a type the chosen civilization's set
 * has no look of and a house of a set every nation shares (walls, wonders).
 */
export interface SeatTribeRemap {
  readonly changed: boolean;
  /** A seat-wide row or line naming a people: a permission, an unlock, an AI task. */
  tribe(owner: number | undefined, tribe: number): number;
  /** A person's tribe, by his membership; a hero's never moves. */
  human(thing: FlowingThing, person: SeatedPerson, tribe: number): number;
  vehicle(thing: FlowingThing, tribe: number): number;
  /** The look a house of `look` takes: the chosen nation's default look for its type. */
  building(thing: FlowingThing, look: number): number;
  /** The re-tribed seats, for the handover safety net the mission script carries. */
  readonly seatTribes: readonly MissionSeatTribe[];
}

export const MAP_TRIBES: SeatTribeRemap = {
  changed: false,
  tribe: (_owner, tribe) => tribe,
  human: (_thing, _person, tribe) => tribe,
  vehicle: (_thing, tribe) => tribe,
  building: (_thing, look) => look,
  seatTribes: [],
};

/** A look row with the footprint a handed house's conversion compares. */
type SeatLookRow = NonNullable<BuildingLookRows['buildingLooks']>[number] & {
  readonly footprint?: BuildingFootprint | undefined;
};

/** The content rows the remap reads: the building looks. */
export type SeatTribeRows = Pick<BuildingLookRows, 'buildings' | 'buildingSets'> & {
  readonly tribes?: readonly {
    readonly typeId?: number | undefined;
    readonly kind?: string | undefined;
    readonly buildingSet?: string | undefined;
  }[];
  readonly buildingLooks?: readonly SeatLookRow[];
};

/** Whether two footprints stand on the same cells, two absent ones included. */
function sameCells(a: BuildingFootprint | undefined, b: BuildingFootprint | undefined): boolean {
  return a === undefined || b === undefined ? a === b : sameFootprintCells(a, b);
}

export function seatTribeRemap(flows: SeatFlows, rows: SeatTribeRows): SeatTribeRemap {
  if (flows.changes.size === 0) return MAP_TRIBES;
  const looks = buildingLooks(rows);
  const lookRows = rows.buildingLooks ?? [];
  const nationOfSet = new Map(looks.sets.map((set) => [set.id, set.nation]));
  const moved = (change: SeatChange | undefined, current: number): number =>
    change !== undefined && current === change.authored ? change.chosen : current;
  const reached = (kind: FlowKind, thing: FlowingThing, current: number): number =>
    flowOf(flows, kind, thing, current)?.chosen ?? current;
  return {
    changed: true,
    tribe: (owner, current) => moved(owner === undefined ? undefined : flows.seats.get(owner), current),
    human: (thing, person, current) => {
      if (person.hero) return current;
      const own = thing.owner === undefined ? undefined : flows.changes.get(thing.owner);
      if (own !== undefined && person.membership === 'seat') return own.chosen;
      // The handover rule, which holds for a pinned person too: what the script hands a re-tribed seat
      // takes its chosen people when it is of the seat's authored people.
      return handedFlow(flows, 'human', thing, current)?.chosen ?? current;
    },
    vehicle: (thing, current) => reached('vehicle', thing, current),
    building: (thing, look) => {
      const row = lookRows[look];
      const nation = row === undefined ? undefined : nationOfSet.get(row.set);
      if (row === undefined || nation === undefined) return look;
      const change = flowOf(flows, 'house', thing, nation);
      if (change === undefined) return look;
      const set = looks.setOfTribe(change.chosen);
      const chosen = set === undefined ? undefined : looks.buildDefault(set, row.typeId);
      if (chosen === undefined) return look;
      // A house a handover delivers keeps its look when the two stand on different footprint cells, as
      // the handover net rules; the seat's own houses are placed fresh.
      const own = change.seat === thing.owner;
      return own || sameCells(row.footprint, lookRows[chosen.index]?.footprint) ? chosen.index : look;
    },
    seatTribes: [...flows.changes.values()].map((change) => ({
      player: change.seat,
      authored: change.authored,
      chosen: change.chosen,
    })),
  };
}

/** The roster as the session plays it: the chosen civilization on each changed seat's row, and on the row
 *  of a seat handed to it whole when that seat was authored as the same people, since what it raises
 *  reaches the changed seat too. */
function seatedRoster(
  players: LoweredMapScript['players'],
  remap: SeatTribeRemap,
): LoweredMapScript['players'] {
  if (!remap.changed) return players;
  return players.map((row) => {
    const tribeId = remap.tribe(row.player, row.tribeId);
    return tribeId === row.tribeId ? row : { ...row, tribeId };
  });
}

/** The session's own map script: the seated roster, and each changed seat's permission rows moved to
 *  its chosen civilization, since a row applies to one `(player, tribe)` pair. */
function seatedMapScript(
  script: LoweredMapScript,
  players: LoweredMapScript['players'],
  remap: SeatTribeRemap,
): LoweredMapScript {
  if (!remap.changed) return script;
  return {
    ...script,
    players,
    ...(script.permissions === undefined
      ? {}
      : {
          permissions: script.permissions.map((row) => ({
            ...row,
            tribe: remap.tribe(row.player, row.tribe),
          })),
        }),
  };
}

/** A spawn line's thing: its seat, its id and its point, none for a point that moves. */
export function spawned(
  op: Pick<Extract<MissionResultOp, { opcode: 'SetHuman' }>, 'player' | 'point' | 'at'>,
  missionId: number,
): FlowingThing {
  return { owner: op.player, missionId, at: op.at === undefined ? op.point : undefined };
}

/** A resolved spawn line takes the tribe its thing will end with; any other line naming a player and a
 *  tribe or a house follows its seat. */
function seatedResult(op: MissionResultOp, remap: SeatTribeRemap): MissionResultOp {
  switch (op.opcode) {
    case 'SetHuman':
    case 'SetHumanX': {
      const person = seatedPerson(op.pinned, op.hero);
      const tribe = remap.human(spawned(op, op.humanId), person, op.tribe);
      return tribe === op.tribe ? op : { ...op, tribe };
    }
    case 'SetVehicle': {
      const tribe = remap.vehicle(spawned(op, op.vehicleId), op.tribe);
      return tribe === op.tribe ? op : { ...op, tribe };
    }
    case 'SetHouse': {
      const house = op.houseName;
      const look = remap.building(spawned(op, op.objectId), house.look);
      return look === house.look ? op : { ...op, houseName: { ...house, look } };
    }
    default:
      return seatedLine(op, remap);
  }
}

function seatedLine<T extends object>(op: T, remap: SeatTribeRemap): T {
  if (!('player' in op) || typeof op.player !== 'number') return op;
  const owner = op.player;
  let seated = op;
  if ('tribe' in op && typeof op.tribe === 'number') {
    const tribe = remap.tribe(owner, op.tribe);
    if (tribe !== op.tribe) seated = { ...seated, tribe };
  }
  if ('houseName' in op && isHouseRef(op.houseName)) {
    const house = op.houseName;
    const look = remap.building({ owner }, house.look);
    if (look !== house.look) seated = { ...seated, houseName: { ...house, look } };
  }
  return seated;
}

function isHouseRef(value: unknown): value is MissionHouseRef {
  return (
    typeof value === 'object' &&
    value !== null &&
    'look' in value &&
    typeof value.look === 'number' &&
    'stage' in value &&
    typeof value.stage === 'number'
  );
}

export function seatedMissions(script: MissionScript, remap: SeatTribeRemap): MissionScript {
  if (!remap.changed) return script;
  return {
    ...script,
    missions: script.missions.map((mission) => ({
      ...mission,
      goals: mission.goals.map((op: MissionGoalOp) => seatedLine(op, remap)),
      results: mission.results.map((op) => seatedResult(op, remap)),
    })),
    seatTribes: remap.seatTribes,
  };
}

/** A seat's `[AIData]` tasks that raise settlers raise them of the seat's chosen civilization. */
function seatedAi(seats: readonly MapAiSeat[], remap: SeatTribeRemap): readonly MapAiSeat[] {
  return seats.map((seat) => ({
    ...seat,
    tasks: seat.tasks.map((task) =>
      task.kind === 'createCreatures'
        ? {
            ...task,
            tribe: remap.human(
              { owner: seat.player, missionId: task.missionId, at: { hx: task.x, hy: task.y } },
              seatedPerson(task.pinned, task.hero),
              task.tribe,
            ),
          }
        : task,
    ),
  }));
}

export function seatedScriptWorld(world: MapScriptWorld, remap: SeatTribeRemap): MapScriptWorld {
  if (!remap.changed) return world;
  return {
    ...world,
    ...(world.missions === undefined ? {} : { missions: seatedMissions(world.missions, remap) }),
    ...(world.ai === undefined ? {} : { ai: seatedAi(world.ai, remap) }),
  };
}

export function seatedPlacements(
  placements: readonly AuthoredPlacement[],
  remap: SeatTribeRemap,
): readonly AuthoredPlacement[] {
  if (!remap.changed) return placements;
  return placements.map((p): AuthoredPlacement => {
    if (p.kind !== 'building' && p.kind !== 'human' && p.kind !== 'vehicle') return p;
    const thing = { owner: p.owner, missionId: p.missionId, at: { hx: p.x, hy: p.y } };
    if (p.kind === 'building') {
      const look = remap.building(thing, p.look);
      return look === p.look ? p : { ...p, look };
    }
    if (p.kind === 'human') {
      const tribe = remap.human(thing, seatedPerson(p.pinned, p.hero), p.tribe);
      return tribe === p.tribe ? p : { ...p, tribe };
    }
    return { ...p, tribe: remap.vehicle(thing, p.tribe) };
  });
}

/** A session's seats as the world plays them: the seated roster and the remap its things take. */
export interface SessionSeating {
  readonly players: LoweredMapScript['players'];
  readonly remap: SeatTribeRemap;
}

export function sessionSeating(
  session: Pick<GameSession, 'seats'>,
  script: SeatScript | null,
  rows: SeatTribeRows,
): SessionSeating {
  if (script === null) return { players: [], remap: MAP_TRIBES };
  const remap = seatTribeRemap(seatFlows(session, script, rows.tribes), rows);
  return { players: seatedRoster(script.players, remap), remap };
}

/** What a session builds its map world from: the seated script, its resolved script world and the
 *  remap its authored placements take. */
export interface SessionMapScript {
  readonly script: LoweredMapScript | null;
  readonly world: MapScriptWorld;
  readonly remap: SeatTribeRemap;
}

export function sessionMapScript(
  session: Pick<GameSession, 'seats'>,
  script: LoweredMapScript | null,
  rows: (AuthoredJoinRows & SeatTribeRows) | null,
): SessionMapScript {
  const { players, remap } = sessionSeating(session, script, rows ?? {});
  const seated = script === null ? null : seatedMapScript(script, players, remap);
  return { script: seated, world: seatedScriptWorld(mapScriptWorld(seated, rows), remap), remap };
}
