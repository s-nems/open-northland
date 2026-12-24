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
  type RankedMapChoice,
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

/** What a ranked room asks of whoever joins it, beside the password. */
export interface RankedEntry {
  /** Proves the player's account, once. */
  readonly ticket: string;
  readonly nations: readonly number[];
}

export class RelayLobby {
  readonly token: string;
  /** The flag this client says `hello` with; none when absent. */
  readonly flag: PlayerFlag | undefined;
  protected readonly state: RelayState;
  protected send: (message: ClientMessage) => void = () => {
    throw new Error(`${this.nick} is not attached to a network`);
  };

  /** The nick the player had before the ranked room, which calls everybody by their accounts' names. */
  private nickOutside: string;

  /** `nick` is what the player asks to be called, until the relay's `welcome` says what it is. `now` is
   *  the clock of the times in `ranked`, default `performance.now`. */
  constructor(token: string, nick: string, flag?: PlayerFlag, now?: () => number) {
    this.token = token;
    this.flag = flag;
    this.nickOutside = nick;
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
      nick: this.room?.ranked === undefined ? this.nick : this.nickOutside,
      ...withFlag(this.flag),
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

  /** `ranked` is for a ranked room, which refuses a join without it. */
  joinRoom(roomId: string, password?: string, ranked?: RankedEntry): void {
    if (ranked !== undefined) this.nickOutside = this.nick;
    this.send({ kind: 'joinRoom', roomId, ...(password === undefined ? {} : { password }), ...ranked });
  }

  createRankedRoom(room: RankedCreation): void {
    this.nickOutside = this.nick;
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

  setReady(ready: boolean): void {
    this.send({ kind: 'setReady', ready });
  }

  start(): void {
    this.send({ kind: 'start' });
  }

  /** The nations the relay may draw this player's from, while the ranked room is open. */
  setNations(nations: readonly number[]): void {
    this.send({ kind: 'setNations', nations });
  }

  /** The creator's, while the ranked room is open. */
  setRankedMap(choice: RankedMapChoice): void {
    this.send({ kind: 'setRankedMap', choice });
  }

  /** The maps this player strikes, none included; final once sent. */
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

  /** Ask for another match with the same opponent, on a ticket got after this one. */
  askRematch(ticket: string): void {
    this.send({ kind: 'rematch', yes: true, ticket });
  }

  withdrawRematch(): void {
    this.send({ kind: 'rematch', yes: false });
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

  /** Outside a room: `ticket` proves to an official relay that the nick is the name of this player's account. */
  proveAccount(ticket: string): void {
    this.send({ kind: 'proveAccount', ticket });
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
