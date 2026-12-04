import {
  type AuthoredJoinRows,
  type BuildingFootprint,
  type BuildingLookRows,
  buildingLooks,
  type LoweredMapScript,
  type MapAiSeat,
  sameFootprintCells,
} from '@open-northland/data';
import type { GameSession } from '@open-northland/lockstep';
import {
  type MissionGoalOp,
  type MissionHouseRef,
  type MissionResultOp,
  type MissionScript,
  type MissionSeatTribe,
  systems,
} from '@open-northland/sim';
import type { AuthoredPlacement } from '../world/authored-placements.js';
import type { MapScriptWorld } from '../world/build.js';
import { mapScriptWorld } from '../world/mission-script.js';
import {
  type FlowingThing,
  type FlowKind,
  flowOf,
  type SeatChange,
  type SeatFlows,
  type SeatScript,
  seatFlows,
} from './seat-flows.js';

/**
 * The tribe a thing takes once the lobby changed its seat's civilization (`docs/formats/MISSIONS.md`,
 * "Seats played as another civilization"). Whatever reaches a re-tribed seat - its own placements,
 * a seat handed to it whole, a handed id or area, a spawn for any of these - takes the chosen people
 * when it is of the seat's authored people; a thing of another people stays that people, as do a hero
 * (Bjarni stays a viking), a monster, an animal, a building type the chosen civilization has no
 * graphics for and a house of a set every nation shares (walls, wonders).
 */
export interface SeatTribeRemap {
  readonly changed: boolean;
  /** A seat-wide row or line naming a people: a permission, an unlock, an AI task. */
  tribe(owner: number | undefined, tribe: number): number;
  /** A settler's tribe by its job typeId; an unresolved job counts as no hero. */
  human(thing: FlowingThing, job: number | undefined, tribe: number): number;
  vehicle(thing: FlowingThing, tribe: number): number;
  /** The look a house of `look` takes: the chosen nation's default look for its type. */
  building(thing: FlowingThing, look: number): number;
  /** The re-tribed seats, for the handover safety net the mission script carries. */
  readonly seatTribes: readonly MissionSeatTribe[];
}

export const MAP_TRIBES: SeatTribeRemap = {
  changed: false,
  tribe: (_owner, tribe) => tribe,
  human: (_thing, _job, tribe) => tribe,
  vehicle: (_thing, tribe) => tribe,
  building: (_thing, look) => look,
  seatTribes: [],
};

/** A look row with the footprint a handed house's conversion compares. */
type SeatLookRow = NonNullable<BuildingLookRows['buildingLooks']>[number] & {
  readonly footprint?: BuildingFootprint | undefined;
};

/** The content rows the remap reads: the drawn house types, the hero jobs and the building looks. */
export type SeatTribeRows = Pick<AuthoredJoinRows, 'buildingBobs' | 'jobs'> &
  Pick<BuildingLookRows, 'buildings' | 'buildingSets' | 'tribes'> & {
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
  const drawn = new Map<number, Set<number>>();
  for (const bob of rows.buildingBobs ?? []) {
    if (bob.typeId === undefined || bob.tribeId === undefined) continue;
    const types = drawn.get(bob.tribeId) ?? new Set<number>();
    types.add(bob.typeId);
    drawn.set(bob.tribeId, types);
  }
  const heroJobs = new Set<number>();
  for (const job of rows.jobs ?? []) {
    if (job.typeId !== undefined && job.id !== undefined && systems.isHeroJobRow({ id: job.id })) {
      heroJobs.add(job.typeId);
    }
  }
  const moved = (change: SeatChange | undefined, current: number): number =>
    change !== undefined && current === change.authored ? change.chosen : current;
  const reached = (kind: FlowKind, thing: FlowingThing, current: number): number =>
    flowOf(flows, kind, thing, current)?.chosen ?? current;
  return {
    changed: true,
    tribe: (owner, current) => moved(owner === undefined ? undefined : flows.seats.get(owner), current),
    human: (thing, job, current) =>
      job !== undefined && heroJobs.has(job) ? current : reached('human', thing, current),
    vehicle: (thing, current) => reached('vehicle', thing, current),
    building: (thing, look) => {
      const row = lookRows[look];
      const nation = row === undefined ? undefined : nationOfSet.get(row.set);
      if (row === undefined || nation === undefined) return look;
      const change = flowOf(flows, 'house', thing, nation);
      if (change === undefined || drawn.get(change.chosen)?.has(row.typeId) !== true) return look;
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
      drawnBuildings: [...(drawn.get(change.chosen) ?? [])].sort((a, b) => a - b),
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

/** A spawn line's thing: its seat, its id and its point. */
function spawned(player: number, missionId: number, at: FlowingThing['at']): FlowingThing {
  return { owner: player, missionId, at };
}

/** A resolved spawn line takes the tribe its thing will end with; any other line naming a player and a
 *  tribe or a house follows its seat. */
function seatedResult(op: MissionResultOp, remap: SeatTribeRemap): MissionResultOp {
  switch (op.opcode) {
    case 'SetHuman':
    case 'SetHumanX': {
      const tribe = remap.human(spawned(op.player, op.humanId, op.point), op.job, op.tribe);
      return tribe === op.tribe ? op : { ...op, tribe };
    }
    case 'SetVehicle': {
      const tribe = remap.vehicle(spawned(op.player, op.vehicleId, op.point), op.tribe);
      return tribe === op.tribe ? op : { ...op, tribe };
    }
    case 'SetHouse': {
      const house = op.houseName;
      const look = remap.building(spawned(op.player, op.objectId, op.point), house.look);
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
              task.job,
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
      const tribe = remap.human(thing, p.jobType, p.tribe);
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
  const remap = seatTribeRemap(seatFlows(session, script), rows);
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
