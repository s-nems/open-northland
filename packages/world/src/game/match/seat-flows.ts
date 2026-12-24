import {
  hexDistanceBetween,
  isCivilizationTribe,
  type LoweredMapScript,
  type MissionPoint,
  type MissionResult,
  UNTAGGED_GROUP_NUMBER,
} from '@open-northland/data';
import type { GameSession } from '@open-northland/lockstep';

/** A seat the session plays as another civilization: the people the map authored for it and the chosen one. */
export interface SeatChange {
  readonly seat: number;
  readonly authored: number;
  readonly chosen: number;
}

/** The roster and script lines that decide which seats play another civilization and what reaches them. */
export type SeatScript = Pick<LoweredMapScript, 'players' | 'missions'>;

export type FlowKind = 'human' | 'house' | 'vehicle';

/** A placed or spawned thing, located the way the script's handover lines address it. */
export interface FlowingThing {
  readonly owner: number | undefined;
  readonly missionId?: number | undefined;
  readonly at?: MissionPoint | undefined;
}

/** The things of `player` an area line hands on: within `range` of `point`, or all of them for no point. */
interface AreaFlow {
  readonly player: number;
  readonly kinds: readonly FlowKind[];
  readonly point: MissionPoint | null;
  readonly range: number;
  readonly change: SeatChange;
}

/**
 * Everything the script will hand a re-tribed seat, read off the script before the world is built:
 * the seats it hands over whole, the mission ids its by-id lines hand, and the areas whose contents
 * it hands. Whatever reaches the seat by a line the script may never run (a diplomacy choice) counts.
 */
export interface SeatFlows {
  /** The session's re-tribed seats. */
  readonly changes: ReadonlyMap<number, SeatChange>;
  /** Owners all of whose things reach a re-tribed seat: the seat itself and the seats handed to it whole. */
  readonly seats: ReadonlyMap<number, SeatChange>;
  /** Per id, the seats it is handed to, in line order. */
  readonly ids: Readonly<Record<FlowKind, ReadonlyMap<number, readonly SeatChange[]>>>;
  readonly areas: readonly AreaFlow[];
  /** Seats another person plays, whose things move only when a handover delivers them. A computer, map-AI
   *  or idle seat may hold the seat's people staged for it. Read from the session as it starts or
   *  resumes: a seat saved as a person's and resumed as a computer's stages from then on, which changes
   *  later spawns, never what the save already holds. */
  readonly played: ReadonlySet<number>;
}

/**
 * The seats the session plays as another civilization than the map's roster row names. A monster seat
 * has no civilization to trade, so it keeps its own tribe whatever the session carries.
 */
export function sessionSeatChanges(
  session: Pick<GameSession, 'seats'>,
  script: Pick<LoweredMapScript, 'players'>,
  tribes?: readonly { readonly typeId?: number | undefined; readonly kind?: string | undefined }[],
): ReadonlyMap<number, SeatChange> {
  const changes = new Map<number, SeatChange>();
  for (const seat of session.seats) {
    if (seat.tribe === undefined || !isCivilizationTribe(seat.tribe, tribes)) continue;
    const authored = script.players.find((row) => row.player === seat.player)?.tribeId;
    if (authored === undefined || !isCivilizationTribe(authored, tribes) || authored === seat.tribe) continue;
    changes.set(seat.player, { seat: seat.player, authored, chosen: seat.tribe });
  }
  return changes;
}

/** The flows as they are gathered, before {@link seatFlows} hands them out read-only. */
interface FlowBuilder {
  readonly changes: ReadonlyMap<number, SeatChange>;
  readonly seats: Map<number, SeatChange>;
  readonly ids: Record<FlowKind, Map<number, readonly SeatChange[]>>;
  readonly areas: AreaFlow[];
  readonly played: ReadonlySet<number>;
}

export function seatFlows(
  session: Pick<GameSession, 'seats'>,
  script: SeatScript,
  tribes?: readonly { readonly typeId?: number | undefined; readonly kind?: string | undefined }[],
): SeatFlows {
  const changes = sessionSeatChanges(session, script, tribes);
  const played = new Set(session.seats.filter((seat) => seat.mode === 'human').map((seat) => seat.player));
  const flows: FlowBuilder = {
    changes,
    seats: new Map(changes),
    ids: { human: new Map(), house: new Map(), vehicle: new Map() },
    areas: [],
    played,
  };
  if (changes.size === 0) return flows;
  const lines = script.missions.flatMap((mission) => mission.results);
  handWholeSeats(flows, lines);
  handIds(flows, lines);
  handAreas(flows, lines);
  return flows;
}

/** A seat the session does not play, whose things may all be staged for a re-tribed seat. */
function staging(flows: FlowBuilder, player: number): boolean {
  return !flows.played.has(player) && !flows.seats.has(player);
}

/** `ChangePlayerPlayerId`, followed through chains of seats handed on. */
function handWholeSeats(flows: FlowBuilder, lines: readonly MissionResult[]): void {
  let grew = true;
  while (grew) {
    grew = false;
    for (const op of lines) {
      if (op.opcode !== 'ChangePlayerPlayerId') continue;
      const change = flows.seats.get(op.otherPlayer);
      if (change === undefined || !staging(flows, op.player)) continue;
      flows.seats.set(op.player, change);
      grew = true;
    }
  }
}

/** The by-id handovers to a receiving seat, and the vehicle ids renumbered onto a handed one. */
function handIds(flows: FlowBuilder, lines: readonly MissionResult[]): void {
  const hand = (kind: FlowKind, id: number, to: number): void => {
    const change = flows.seats.get(to);
    // Id 0 hands every unit of the kind never given an id, of every seat, born in play included: nothing
    // can be staged for it ahead, so the handover itself decides.
    if (change === undefined || id === UNTAGGED_GROUP_NUMBER) return;
    const ids = flows.ids[kind];
    const seats = ids.get(id) ?? [];
    if (!seats.includes(change)) ids.set(id, [...seats, change]);
  };
  for (const op of lines) {
    if (op.opcode === 'ChangeHumanPlayerId') hand('human', op.humanId, op.player);
    else if (op.opcode === 'ChangeHousesPlayerId') hand('house', op.objectId, op.player);
    else if (op.opcode === 'ChangeVehiclesPlayerId') hand('vehicle', op.vehicleId, op.player);
  }
  const vehicles = flows.ids.vehicle;
  let grew = true;
  while (grew) {
    grew = false;
    for (const op of lines) {
      if (op.opcode !== 'ChangeMissionIdOfVehicles') continue;
      const handed = vehicles.get(op.index);
      if (handed === undefined || vehicles.has(op.vehicleId)) continue;
      vehicles.set(op.vehicleId, handed);
      grew = true;
    }
  }
}

/**
 * The area lines: a seat's things handed within an area, and a seat's things stamped with a handed id
 * within an area or anywhere. Read at the authored places, so a unit that walks into the area later
 * is left to the handover's own check.
 */
function handAreas(flows: FlowBuilder, lines: readonly MissionResult[]): void {
  const add = (
    player: number,
    kinds: readonly FlowKind[],
    point: MissionPoint | null,
    range: number,
    changes: readonly SeatChange[] | undefined,
  ): void => {
    if (flows.played.has(player)) return;
    for (const change of changes ?? []) flows.areas.push({ player, kinds, point, range, change });
  };
  const ALL: readonly FlowKind[] = ['human', 'house', 'vehicle'];
  for (const op of lines) {
    // An area that moves has no place before the game, so its handover decides for itself.
    if (op.at !== undefined) continue;
    switch (op.opcode) {
      case 'ChangePlayerIdInArea':
        add(op.player, ALL, op.point, op.range, seatsOf(flows.seats.get(op.otherPlayer)));
        break;
      case 'ChangeHumanObjectIdInArea':
      case 'ChangeMissionIdOfHumanInRange':
        add(op.player, ['human'], op.point, op.range, flows.ids.human.get(op.humanId));
        break;
      case 'ChangeMissionIdOfPlayer':
        add(op.player, ['human'], null, 0, flows.ids.human.get(op.humanId));
        break;
      case 'ChangeMissionIdOfVehiclesInRange':
        add(op.player, ['vehicle'], op.point, op.range, flows.ids.vehicle.get(op.vehicleId));
        break;
      // The continent is a property of the built terrain; every vehicle of the seat stands in for it.
      case 'ChangeMissionIdOfPlayersVehiclesOnContinent':
        add(op.player, ['vehicle'], null, 0, flows.ids.vehicle.get(op.vehicleId));
        break;
      default:
        break;
    }
  }
}

function seatsOf(change: SeatChange | undefined): readonly SeatChange[] {
  return change === undefined ? [] : [change];
}

/**
 * The re-tribed seat whose authored people `thing` (of `tribe`) is and reaches: its owner's own change,
 * else what the script hands it to ({@link handedFlow}). A computer seat's own people follow its own
 * choice, while a thing of another seat's people it holds follows the seat the script hands it to.
 */
export function flowOf(
  flows: SeatFlows,
  kind: FlowKind,
  thing: FlowingThing,
  tribe: number,
): SeatChange | undefined {
  const own = thing.owner === undefined ? undefined : flows.changes.get(thing.owner);
  return own?.authored === tribe ? own : handedFlow(flows, kind, thing, tribe);
}

/**
 * The re-tribed seat of authored people `tribe` the script hands `thing` to: through a seat its owner is
 * handed to whole, its mission id or an area, in that order; never its owner's own change. Another
 * person's seat stages nothing, so its things wait for the handover itself.
 */
export function handedFlow(
  flows: SeatFlows,
  kind: FlowKind,
  thing: FlowingThing,
  tribe: number,
): SeatChange | undefined {
  const { owner, missionId, at } = thing;
  if (owner === undefined) return undefined;
  const of = (change: SeatChange | undefined): SeatChange | undefined =>
    change?.authored === tribe ? change : undefined;
  const whole = flows.changes.has(owner) ? undefined : of(flows.seats.get(owner));
  if (whole !== undefined || flows.played.has(owner)) return whole;
  const byId = (missionId === undefined ? undefined : flows.ids[kind].get(missionId))?.find(
    (change) => change.authored === tribe,
  );
  if (byId !== undefined) return byId;
  for (const area of flows.areas) {
    if (area.player !== owner || !area.kinds.includes(kind) || area.change.authored !== tribe) continue;
    if (area.point === null) return area.change;
    if (at !== undefined && hexDistanceBetween(at.hx, at.hy, area.point.hx, area.point.hy) <= area.range)
      return area.change;
  }
  return undefined;
}
