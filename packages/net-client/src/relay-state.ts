import type { GameSession } from '@open-northland/lockstep';
import {
  AUTO_INITIAL_BUFFER_TICKS,
  type ChatLine,
  type HallChatLine,
  MAX_CHAT_HISTORY_LINES,
  MAX_HALL_CHAT_LINES,
  type OnlinePlayer,
  type RecentPlayer,
  type RemoteRoom,
  type ResponsivenessState,
  type RoomSummary,
  type RoomView,
  type ServerMessage,
  type WaitedMember,
  withFlag,
} from '@open-northland/net-protocol';
import {
  clockRan,
  NO_RANKED_SESSION,
  outsideRoom,
  type RankedSession,
  rankedAfter,
  unlinked,
} from './ranked/session.js';

export type ClockState = Extract<ServerMessage, { kind: 'clock' }>;

const INITIAL_RESPONSIVENESS: ResponsivenessState = {
  mode: 'auto',
  bufferTicks: AUTO_INITIAL_BUFFER_TICKS,
  by: null,
};

/** What the relay's messages say about one client's lobby and session. The client and any mirror of it
 *  apply the same messages in the same order and reach the same state. */
export class RelayState {
  nick: string;
  welcomed = false;
  /** The relay's build as its last `welcome` named it; null when it named none. */
  relayBuild: string | null = null;
  /** The official relay this one says it is, as its last `welcome` had it. */
  officialRelay: string | null = null;
  rooms: readonly RoomSummary[] = [];
  /** The ranked rooms of the other official relays. */
  remoteRooms: readonly RemoteRoom[] = [];
  /** The relay takes ranked rooms, as it last said. */
  offersRanked = false;
  /** Who is connected to the relay and who left it recently, as its last `presence` said. */
  online: readonly OnlinePlayer[] = [];
  recent: readonly RecentPlayer[] = [];
  /** The relay's own chat, oldest first, as heard outside a room. A new array per change. */
  hallChat: readonly HallChatLine[] = [];
  room: RoomView | null = null;
  session: GameSession | null = null;
  /** The relay's last word on the clock. */
  clockState: ClockState | null = null;
  responsiveness: ResponsivenessState = { ...INITIAL_RESPONSIVENESS };
  /** The relay's last word on who the room waits for. */
  waitingFor: readonly WaitedMember[] = [];
  delayTicks: number | null = null;
  /** The relay's smoothed round trip to this client, from its last ping. */
  roundTripMs: number | null = null;
  /** The room's chat, oldest first: the relay's history on entering, then each line as it is said. A
   *  new array per change. */
  chat: readonly ChatLine[] = [];
  /** Set by a desync notice: the next world comes from a snapshot, whatever `start` offers. The client
   *  also clears it when it adopts a world. */
  outOfSync = false;
  /** A new object per change. */
  ranked: RankedSession = NO_RANKED_SESSION;

  constructor(
    nick: string,
    /** Monotonic milliseconds, the clock of the times in `ranked`. */
    private readonly now: () => number = () => performance.now(),
  ) {
    this.nick = nick;
  }

  /** The link dropped: not welcomed until the relay says so again, which then repeats whom the match
   *  waits for. */
  linkLost(): void {
    this.welcomed = false;
    this.ranked = unlinked(this.ranked, this.now);
  }

  apply(message: ServerMessage): void {
    this.follow(message);
    this.ranked = rankedAfter(this.ranked, message, this.nick, this.now);
    if (message.kind === 'frame' && this.isNews(message.tick))
      this.ranked = clockRan(this.ranked, this.waitingFor.length > 0);
  }

  /** The clock ran `tick` just now: it stood before that one when the relay last spoke of it. The ticks the
   *  match waits for this client to catch up on may be later ones and yet old. The clock also runs past
   *  another one whose match is over. */
  private isNews(tick: number): boolean {
    const { clockState, waitingFor } = this;
    return (
      clockState !== null &&
      !clockState.paused &&
      tick >= clockState.tick &&
      waitingFor.every(({ nick, crawls }) => crawls === true || nick !== this.nick)
    );
  }

  private follow(message: ServerMessage): void {
    switch (message.kind) {
      case 'welcome':
        this.nick = message.nick;
        this.welcomed = true;
        this.relayBuild = message.build ?? null;
        this.officialRelay = message.relay ?? null;
        this.offersRanked = message.ranked === true;
        break;
      case 'rooms':
        this.rooms = message.rooms;
        this.remoteRooms = message.remote ?? [];
        this.offersRanked = message.ranked === true;
        break;
      case 'presence':
        this.online = message.online;
        this.recent = message.recent;
        break;
      case 'hallChatHistory':
        this.hallChat = (message.replaces ? message.lines : [...this.hallChat, ...message.lines]).slice(
          -MAX_HALL_CHAT_LINES,
        );
        break;
      case 'hallChat': {
        const line: HallChatLine = {
          from: message.from,
          ...withFlag(message.flag),
          text: message.text,
          at: message.at,
          ...(message.relay === undefined ? {} : { relay: message.relay }),
        };
        this.hallChat = [...this.hallChat.slice(1 - MAX_HALL_CHAT_LINES), line];
        break;
      }
      case 'room':
        // The two of a ranked match go on in another room without a `left`.
        if (this.room !== null && this.room.id !== message.room.id) this.leaveRoom();
        this.room = message.room;
        if (this.session !== null) {
          const self = message.room.members.find((member) => member.nick === this.nick);
          if (self !== undefined) this.session = { ...this.session, localSeat: self.seat ?? 'observer' };
        }
        break;
      case 'left':
        this.leaveRoom();
        break;
      case 'start':
        this.session = message.session;
        break;
      case 'responsiveness':
        this.responsiveness = message;
        break;
      case 'clock':
        this.clockState = message;
        break;
      case 'delay':
        this.delayTicks = message.ticks;
        break;
      case 'waiting':
        this.waitingFor = message.for;
        break;
      case 'desync':
        this.outOfSync = true;
        break;
      case 'ping':
        this.roundTripMs = message.roundTripMs;
        break;
      case 'chatHistory':
        this.chat = message.lines;
        break;
      case 'chat': {
        const { from, flag, text, at, tick } = message;
        const line: ChatLine = { from, ...withFlag(flag), text, at, tick };
        // The newest lines up to the relay's own cap, this one included.
        this.chat = [...this.chat.slice(1 - MAX_CHAT_HISTORY_LINES), line];
        break;
      }
      case 'saveOrders':
      case 'frame':
      case 'mapRequest':
      case 'kickVote':
      case 'kicked':
      case 'ended':
      case 'error':
      case 'snapshotRequest':
      case 'disputed':
      case 'blob':
      case 'rejected':
      case 'signal':
      case 'rankedStart':
      case 'countdown':
      case 'absence':
      case 'rankedDecided':
      case 'rankedResult':
        break;
      default:
        assertNever(message);
    }
  }

  private leaveRoom(): void {
    this.room = null;
    this.session = null;
    this.clockState = null;
    this.responsiveness = { ...INITIAL_RESPONSIVENESS };
    this.waitingFor = [];
    this.delayTicks = null;
    this.chat = [];
    this.outOfSync = false;
    this.ranked = outsideRoom(this.ranked);
  }
}

function assertNever(value: never): never {
  throw new Error(`unreachable: ${JSON.stringify(value)}`);
}
