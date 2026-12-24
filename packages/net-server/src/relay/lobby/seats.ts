import type { ComputerDifficulty, SessionSeat } from '@open-northland/lockstep';
import type {
  DepartedSeatMode,
  RoomSeatSetup,
  RoomSeatView,
  VacantSeatMode,
} from '@open-northland/net-protocol';
import type { Member, Refusal } from '../member.js';

interface Seat {
  readonly player: number;
  /** What the seat is while nobody sits in it. */
  vacantMode: VacantSeatMode;
  readonly claimable: boolean;
  readonly offers: readonly VacantSeatMode[];
  color: number;
  /** The map's tribe for the seat and the one it plays; absent on a seat that offers no choice. */
  readonly tribes?: { readonly authored: number; current: number };
  /** How hard the computer plays the seat; absent on a seat that takes no level. */
  difficulty?: ComputerDifficulty;
  member: Member | null;
}

export interface SeatChange {
  readonly mode?: VacantSeatMode;
  readonly color?: number;
  readonly tribe?: number;
  readonly difficulty?: ComputerDifficulty;
}

/** The seats of the map the room plays, in ascending order: who sits where, and what a vacant seat does. */
export class SeatTable {
  private readonly seats: readonly Seat[];

  constructor(setups: readonly RoomSeatSetup[]) {
    this.seats = setups.map((seat) => ({
      player: seat.player,
      vacantMode: seat.mode,
      offers: seat.offers,
      claimable: seat.claimable,
      color: seat.color,
      ...(seat.authoredTribe === undefined
        ? {}
        : { tribes: { authored: seat.authoredTribe, current: seat.tribe ?? seat.authoredTribe } }),
      ...(seat.difficulty === undefined ? {} : { difficulty: seat.difficulty }),
      member: null,
    }));
  }

  /** Seat the members of `before`, the table this one replaces: each in the seat of the same number when
   *  it is claimable here, then the others in the lowest free claimable seats, in the order they sat.
   *  Whoever finds no seat observes. */
  seatFrom(before: SeatTable): void {
    const displaced: Member[] = [];
    for (const { player, member } of before.seats) {
      if (member === null) continue;
      before.standUp(member);
      if (this.claim(member, player) !== null) displaced.push(member);
    }
    for (const seat of this.seats) {
      if (!seat.claimable || seat.member !== null) continue;
      const next = displaced.shift();
      if (next === undefined) return;
      this.claim(next, seat.player);
    }
  }

  get count(): number {
    return this.seats.length;
  }

  /** Idle departures never enable AI, even when the lobby only offered a computer seat. */
  departedModeOf(player: number, fallout: DepartedSeatMode | undefined): DepartedSeatMode | null {
    const seat = this.at(player);
    if (seat === null) return null;
    if (fallout === 'idle' || (fallout !== undefined && seat.offers.includes(fallout))) return fallout;
    return seat.vacantMode === 'computer' ? 'computer' : 'idle';
  }

  /** A departure's handover, which stands whatever the lobby offered. */
  vacate(player: number, mode: DepartedSeatMode): void {
    const seat = this.at(player);
    if (seat !== null) seat.vacantMode = mode;
  }

  claim(member: Member, player: number): Refusal {
    const seat = this.at(player);
    if (seat === null) return { code: 'noSeat', player };
    if (!seat.claimable) return { code: 'seatNotClaimable', player };
    if (seat.member !== null && seat.member !== member)
      return { code: 'seatTaken', player, nick: seat.member.nick };
    this.standUp(member);
    seat.member = member;
    member.seat = player;
    return null;
  }

  /** Seat a member, swapping it with the seat's occupant; readiness travels with each of them. */
  move(member: Member, player: number): Refusal {
    const seat = this.at(player);
    if (seat === null) return { code: 'noSeat', player };
    if (!seat.claimable) return { code: 'seatNotClaimable', player };
    const occupant = seat.member;
    const from = member.seat === null ? null : this.at(member.seat);
    if (occupant !== null) {
      if (from === null) this.standUp(occupant);
      else {
        from.member = occupant;
        occupant.seat = from.player;
      }
    } else if (from !== null) from.member = null;
    seat.member = member;
    member.seat = player;
    return null;
  }

  standUp(member: Member): void {
    if (member.seat === null) return;
    const seat = this.at(member.seat);
    if (seat !== null) seat.member = null;
    member.seat = null;
    member.ready = false;
  }

  /** Change a seat's lobby setting; the mode of a taken seat is its occupant's, not the creator's. */
  setUp(player: number, change: SeatChange): Refusal {
    const seat = this.at(player);
    if (seat === null) return { code: 'noSeat', player };
    if (change.tribe !== undefined && seat.tribes === undefined)
      return { code: 'seatTribeUnavailable', player };
    if (change.difficulty !== undefined && seat.difficulty === undefined)
      return { code: 'seatDifficultyUnavailable', player };
    // A map may author one colour on two seats; a pick only refuses a colour another seat wears.
    if (change.color !== undefined && change.color !== seat.color) {
      const wearer = this.seats.find((other) => other !== seat && other.color === change.color);
      if (wearer !== undefined) return { code: 'colorTaken', player, wearer: wearer.player };
    }
    if (change.mode !== undefined) {
      if (seat.member !== null) return { code: 'seatTaken', player, nick: seat.member.nick };
      if (!seat.offers.includes(change.mode))
        return { code: 'seatModeUnavailable', player, mode: change.mode };
      seat.vacantMode = change.mode;
    }
    if (change.color !== undefined) seat.color = change.color;
    if (change.tribe !== undefined && seat.tribes !== undefined) seat.tribes.current = change.tribe;
    if (change.difficulty !== undefined) seat.difficulty = change.difficulty;
    return null;
  }

  /** The roster as a session descriptor carries it: every claimed seat `human`. */
  sessionSeats(): readonly SessionSeat[] {
    return this.seats.map((seat) => this.sessionSeat(seat));
  }

  views(): readonly RoomSeatView[] {
    return this.seats.map((seat) => ({
      ...this.sessionSeat(seat),
      offers: seat.offers,
      claimable: seat.claimable,
      ...(seat.tribes === undefined
        ? {}
        : { authoredTribe: seat.tribes.authored, tribe: seat.tribes.current }),
      ...(seat.difficulty === undefined ? {} : { difficulty: seat.difficulty }),
      nick: seat.member?.nick ?? null,
      ready: seat.member?.ready ?? false,
    }));
  }

  private at(player: number): Seat | null {
    return this.seats.find((seat) => seat.player === player) ?? null;
  }

  /** A seat's tribe reaches the descriptor only as a change from the map's, its level only while the
   *  computer plays it. */
  private sessionSeat(seat: Seat): SessionSeat {
    const tribes = seat.tribes;
    const mode = seat.member === null ? seat.vacantMode : 'human';
    return {
      player: seat.player,
      mode,
      color: seat.color,
      ...(tribes === undefined || tribes.current === tribes.authored ? {} : { tribe: tribes.current }),
      ...((mode !== 'computer' && mode !== 'map-ai') || seat.difficulty === undefined
        ? {}
        : { difficulty: seat.difficulty }),
    };
  }
}
