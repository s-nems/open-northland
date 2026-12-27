import {
  compatibilityIssues,
  type LobbyCompatibility,
  type LobbySettings,
  type RoomSeatSetup,
  type RoomSettings,
  sameCompatibility,
  sameLobbySettings,
  sameWorldSettings,
} from '@open-northland/net-protocol';
import type { Deliver, Member, Refusal } from '../member.js';
import { type SeatChange, SeatTable } from './seats.js';
import { LobbyTransfers } from './transfers.js';

/** What the room plays and how its members stand towards it: the settings, and the seats and files of
 *  the chosen map, which a map change replaces whole. */
export class Lobby {
  settings: RoomSettings;
  seats: SeatTable;
  transfers: LobbyTransfers;
  /** The map changes so far; see `RoomView.mapRevision`. */
  mapRevision = 0;

  constructor(
    settings: RoomSettings,
    seats: readonly RoomSeatSetup[],
    private readonly members: ReadonlyMap<string, Member>,
    readonly creator: () => Member | null,
    private readonly deliver: Deliver,
    /** Show the members where the room stands. */
    readonly changed: () => void,
  ) {
    this.settings = settings;
    this.seats = new SeatTable(seats);
    this.transfers = this.openTransfers();
  }

  changeMap(member: Member, settings: RoomSettings, seats: readonly RoomSeatSetup[]): Refusal {
    if (member !== this.creator()) return { code: 'creatorOnly' };
    this.replaceMap(settings, seats);
    return null;
  }

  /** Take `settings` and `seats` as if the room had been created with them, for the people already in it.
   *  Naming the same map again is a change like any other: its files may differ, which only the members'
   *  new reports can say. */
  replaceMap(settings: RoomSettings, seats: readonly RoomSeatSetup[]): void {
    const before = this.seats;
    this.settings = settings;
    this.mapRevision++;
    this.seats = new SeatTable(seats);
    this.seats.seatFrom(before);
    this.transfers = this.openTransfers();
    for (const member of this.members.values()) {
      member.compatibility = null;
      member.ready = false;
    }
    this.changed();
  }

  /** Take the settings and seats a ranked room settled on for the map it already plays: the members'
   *  reports, made for this map, stand. */
  settle(settings: RoomSettings, seats: readonly RoomSeatSetup[]): void {
    this.settings = settings;
    this.seats = new SeatTable(seats);
  }

  /** Readiness is the member's own: only its own report or seat change, or a map change, withdraws it. A
   *  report made before the last map change says nothing about the map now chosen and is ignored; its
   *  sender makes another once it sees the change. */
  setCompatibility(member: Member, compatibility: LobbyCompatibility | null, mapRevision: number): Refusal {
    if (mapRevision !== this.mapRevision) return null;
    if (sameCompatibility(member.compatibility, compatibility)) return null;
    member.compatibility = compatibility;
    member.ready = false;
    this.changed();
    return null;
  }

  setSettings(member: Member, settings: LobbySettings): Refusal {
    if (member !== this.creator()) return { code: 'creatorOnly' };
    const before = this.settings;
    if (
      before.initialSave !== undefined &&
      (before.seed !== settings.seed || !sameWorldSettings(before, settings))
    ) {
      return { code: 'savedRulesFixed' };
    }
    if (sameLobbySettings(before, settings)) return null;
    this.settings = {
      ...settings,
      world: before.world,
      ...(before.initialSave === undefined ? {} : { initialSave: before.initialSave }),
      ...(before.mapOrigin === undefined ? {} : { mapOrigin: before.mapOrigin }),
      ...(before.catalogMap === undefined ? {} : { catalogMap: before.catalogMap }),
      ...(before.mapVersion === undefined ? {} : { mapVersion: before.mapVersion }),
    };
    this.changed();
    return null;
  }

  claimSeat(member: Member, player: number | null): Refusal {
    if (member.seat === player) return null;
    if (player === null) this.seats.standUp(member);
    else {
      const refusal = this.seats.claim(member, player);
      if (refusal !== null) return refusal;
    }
    this.changed();
    return null;
  }

  /** The creator moves a member to a seat or to the observers; whoever sat there takes the member's
   *  place. Both keep their readiness while they stay seated. */
  moveMember(member: Member, nick: string, player: number | null): Refusal {
    if (member !== this.creator()) return { code: 'creatorOnly' };
    const moved = [...this.members.values()].find((other) => other.nick === nick);
    if (moved === undefined) return { code: 'notMember', nick };
    if (moved.seat === player) return null;
    if (player === null) this.seats.standUp(moved);
    else {
      const refusal = this.seats.move(moved, player);
      if (refusal !== null) return refusal;
    }
    this.changed();
    return null;
  }

  /** The creator sets up any seat; a seated member may choose only its own seat's colour and tribe. */
  setSeat(member: Member, player: number, change: SeatChange): Refusal {
    const ownLook = member.seat === player && change.mode === undefined && change.difficulty === undefined;
    if (member !== this.creator() && !ownLook) return { code: 'creatorOnly' };
    if (
      this.settings.initialSave !== undefined &&
      (change.color !== undefined || change.tribe !== undefined || change.difficulty !== undefined)
    )
      return { code: 'savedSeatsFixed' };
    if (this.settings.initialSave !== undefined && change.mode === 'absent')
      return { code: 'savedSeatsFixed' };
    const before = this.seats.views().find((seat) => seat.player === player);
    const refusal = this.seats.setUp(player, change);
    if (refusal !== null) return refusal;
    const after = this.seats.views().find((seat) => seat.player === player);
    if (
      before?.mode === after?.mode &&
      before?.color === after?.color &&
      before?.tribe === after?.tribe &&
      before?.difficulty === after?.difficulty
    )
      return null;
    this.changed();
    return null;
  }

  setReady(member: Member, ready: boolean): Refusal {
    if (member.seat === null) return { code: 'seatRequired' };
    if (ready) {
      const refusal = this.compatibilityRefusal();
      if (refusal !== null) return refusal;
    }
    if (member.ready === ready) return null;
    member.ready = ready;
    this.changed();
    return null;
  }

  startRefusal(): Refusal {
    const compatibility = this.compatibilityRefusal();
    if (compatibility !== null) return compatibility;
    for (const member of this.members.values()) {
      if (member.seat === null) continue;
      if (!member.ready) return { code: 'memberNotReady', nick: member.nick };
    }
    return null;
  }

  private openTransfers(): LobbyTransfers {
    return new LobbyTransfers(this.settings, this.mapRevision, this.members, this.creator, this.deliver);
  }

  private compatibilityRefusal(): Refusal {
    const creator = this.creator();
    if (creator === null) return { code: 'noCreator' };
    const issue = compatibilityIssues([...this.members.values()], creator.nick, this.settings.initialSave)[0];
    if (issue === undefined) return null;
    return { code: 'incompatible', ...issue };
  }
}
