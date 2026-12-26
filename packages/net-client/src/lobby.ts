import {
  type BlobUpload,
  type ChatLine,
  type ClientMessage,
  type HallChatLine,
  type LobbyCompatibility,
  type LobbySettings,
  type OnlinePlayer,
  type PlayerFlag,
  PROTOCOL_VERSION,
  type RankedRules,
  type RecentPlayer,
  type RemoteRoom,
  type RoomSeatSetup,
  type RoomSettings,
  type RoomSummary,
  type RoomView,
  type SignalNode,
  withFlag,
} from '@open-northland/net-protocol';
import type { RankedSession } from './ranked/session.js';
import { RelayState } from './relay-state.js';

type SeatChange = Omit<Extract<ClientMessage, { kind: 'setSeat' }>, 'kind' | 'player'>;

type RankedCreation = Omit<Extract<ClientMessage, { kind: 'createRankedRoom' }>, 'kind'>;
type RankedSetup = Omit<Extract<ClientMessage, { kind: 'rankedSetup' }>, 'kind'>;

/** Who a client is to the relay. */
export interface ClientIdentity {
  readonly token: string;
  readonly nick: string;
  /** The flag shown beside the nick; none when absent. */
  readonly flag?: PlayerFlag;
  /** Proves the player's account to an official relay. It is good once, and the token is enough after it; every
   *  `hello` has it all the same, since the first may be lost with its link. */
  readonly ticket?: string;
}

export class RelayLobby {
  readonly token: string;
  /** The flag this client says `hello` with; none when absent. */
  readonly flag: PlayerFlag | undefined;
  protected readonly state: RelayState;
  protected send: (message: ClientMessage) => void = () => {
    throw new Error(`${this.nick} is not attached to a network`);
  };

  private readonly ticket: string | undefined;

  /** `nick` is what the player asks to be called, until the relay's `welcome` says what it is. `now` is
   *  the clock of the times in `ranked`, default `performance.now`. */
  constructor({ token, nick, flag, ticket }: ClientIdentity, now?: () => number) {
    this.token = token;
    this.flag = flag;
    this.ticket = ticket;
    this.state = new RelayState(nick, now);
  }

  get nick(): string {
    return this.state.nick;
  }

  get welcomed(): boolean {
    return this.state.welcomed;
  }

  /** The host's link to the relay dropped and is being opened again. */
  linkLost(): void {
    this.state.linkLost();
  }

  get rooms(): readonly RoomSummary[] {
    return this.state.rooms;
  }

  get remoteRooms(): readonly RemoteRoom[] {
    return this.state.remoteRooms;
  }

  get offersRanked(): boolean {
    return this.state.offersRanked;
  }

  get ranked(): RankedSession {
    return this.state.ranked;
  }

  get room(): RoomView | null {
    return this.state.room;
  }

  get chat(): readonly ChatLine[] {
    return this.state.chat;
  }

  get online(): readonly OnlinePlayer[] {
    return this.state.online;
  }

  get recent(): readonly RecentPlayer[] {
    return this.state.recent;
  }

  get hallChat(): readonly HallChatLine[] {
    return this.state.hallChat;
  }

  get relayBuild(): string | null {
    return this.state.relayBuild;
  }

  get officialRelay(): string | null {
    return this.state.officialRelay;
  }

  attach(send: (message: ClientMessage) => void): void {
    this.send = send;
  }

  hello(): void {
    this.send({
      kind: 'hello',
      protocol: PROTOCOL_VERSION,
      token: this.token,
      nick: this.nick,
      ...withFlag(this.flag),
      ...(this.ticket === undefined ? {} : { ticket: this.ticket }),
    });
  }

  listRooms(): void {
    this.send({ kind: 'listRooms' });
  }

  /** `password` locks the room: every later join must name it. */
  createRoom(settings: RoomSettings, seats: readonly RoomSeatSetup[], password?: string): void {
    this.send({ kind: 'createRoom', settings, seats, ...(password === undefined ? {} : { password }) });
  }

  /** The creator's, in the lobby: play another map or save in the room this client is in. */
  changeMap(settings: RoomSettings, seats: readonly RoomSeatSetup[]): void {
    this.send({ kind: 'changeMap', settings, seats });
  }

  /** `ticket` proves the player's account, once, to a ranked room, which refuses a join without it. */
  joinRoom(roomId: string, password?: string, ticket?: string): void {
    this.send({
      kind: 'joinRoom',
      roomId,
      ...(password === undefined ? {} : { password }),
      ...(ticket === undefined ? {} : { ticket }),
    });
  }

  createRankedRoom(room: RankedCreation): void {
    this.send({ kind: 'createRankedRoom', ...room });
  }

  leaveRoom(): void {
    this.send({ kind: 'leaveRoom' });
  }

  claimSeat(player: number | null): void {
    this.send({ kind: 'claimSeat', player });
  }

  moveMember(nick: string, player: number | null): void {
    this.send({ kind: 'moveMember', nick, player });
  }

  /** The creator's: remove the member and keep it out of the room. */
  banMember(nick: string): void {
    this.send({ kind: 'banMember', nick });
  }

  setSeat(player: number, change: SeatChange): void {
    this.send({ kind: 'setSeat', player, ...change });
  }

  setSettings(settings: LobbySettings): void {
    this.send({ kind: 'setSettings', settings });
  }

  requestInitialSave(): void {
    this.send({ kind: 'requestInitialSave' });
  }

  requestMap(): void {
    this.send({ kind: 'requestMap' });
  }

  /** `mapRevision` is the one of the room view the report was made for, not the newest known. */
  setCompatibility(compatibility: LobbyCompatibility | null, mapRevision: number): void {
    this.send({ kind: 'setCompatibility', compatibility, mapRevision });
  }

  /** In a ranked room `rulesRevision` is the one of the view the player was ready for, not the newest known. */
  setReady(ready: boolean, rulesRevision?: number): void {
    this.send({ kind: 'setReady', ready, ...(rulesRevision === undefined ? {} : { rulesRevision }) });
  }

  start(): void {
    this.send({ kind: 'start' });
  }

  /** The nations the relay may draw this player's from, while the ranked room is open. */
  setNations(nations: readonly number[]): void {
    this.send({ kind: 'setNations', nations });
  }

  /** The creator's, while the ranked room is open: only what changes, since the relay may know better of the
   *  rest. */
  setRankedRules(change: Partial<RankedRules>): void {
    this.send({ kind: 'setRankedRules', ...change });
  }

  /** The maps this player strikes, in place of those before, while the ranked room is open. */
  veto(maps: readonly string[]): void {
    this.send({ kind: 'veto', maps });
  }

  /** What this client reads from the ranked room's map, `mapRevision` being the one of the room view that
   *  named it. */
  sendRankedSetup(setup: RankedSetup): void {
    this.send({ kind: 'rankedSetup', ...setup });
  }

  resign(): void {
    this.send({ kind: 'resign' });
  }

  /** The two answers to an opponent whose absence is `claimable`. */
  claimWin(): void {
    this.send({ kind: 'claimWin' });
  }

  keepWaiting(): void {
    this.send({ kind: 'keepWaiting' });
  }

  setClock(change: { readonly speed?: number; readonly paused?: boolean }): void {
    this.send({ kind: 'clock', ...change });
  }

  say(text: string): void {
    this.send({ kind: 'chat', text });
  }

  /** Point the members in seats `to` at the half-cell node `at`. */
  signal(at: SignalNode, to: readonly number[]): void {
    this.send({ kind: 'signal', at, to });
  }

  /** A line for the relay's own chat, said outside a room. */
  sayInHall(text: string): void {
    this.send({ kind: 'hallChat', text });
  }

  /** How far this client's boot is, in whole percent, before its world reports `loaded`. */
  reportLoading(progress: number): void {
    this.send({ kind: 'loading', progress });
  }

  /** A yes towards kicking the member in seat `player`, or with `yes` false the withdrawal of one. */
  kick(player: number, yes: boolean): void {
    this.send({ kind: 'kick', player, yes });
  }

  sendBlob(upload: BlobUpload): void {
    this.send({ kind: 'blob', ...upload });
  }
}
