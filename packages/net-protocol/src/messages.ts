import type {
  ComputerDifficulty,
  GameSession,
  InitialSaveIdentity,
  MapOptionChoices,
  SeatMode,
  SessionRules,
  SessionWorld,
} from '@open-northland/lockstep';
import type { SyncDomain } from '@open-northland/sim';
import type { LobbyCompatibility } from './compatibility.js';
import type {
  DuelEnd,
  RankedChange,
  RankedMapChoice,
  RankedReason,
  RankedResultState,
  RankedRoomSummary,
  RankedRoomView,
  RankedSeat,
} from './ranked.js';
import type { RelayReason } from './reasons.js';

export type RoomState = 'lobby' | 'running';

/** Where the creator's map came from, when the room lets members fetch it; absent turns map delivery off. */
export type RoomMapOrigin = 'mod' | 'user' | 'catalog';

/** A map the creator installed from the map catalogue, so a member without it can fetch the same
 *  conversion from the catalogue's server before asking the creator for it. */
export interface CatalogMapAnnouncement {
  readonly entryId: string;
  readonly mapId: string;
  /** The map's `mapRulesFingerprint`, as the catalogue lists the conversion. */
  readonly fingerprint: string;
  /** The content version the map was converted for. */
  readonly irVersion: number;
}

/** The author's version of the creator's copy of the map, as its meta names it. Shown beside the
 *  title, never compared: the fingerprint is what decides a copy plays the room's map. */
export interface RoomMapVersion {
  readonly label: string;
  /** The creator's copy was changed since the label was given. */
  readonly changed: boolean;
}

/** What the creator decides for the whole room. */
export interface RoomSettings {
  readonly initialSave?: InitialSaveIdentity;
  readonly mapOrigin?: RoomMapOrigin;
  /** Present exactly when `mapOrigin` is `catalog`, naming the room's map. */
  readonly catalogMap?: CatalogMapAnnouncement;
  /** Absent for a map its author gave no version. */
  readonly mapVersion?: RoomMapVersion;
  readonly kickedSeatMode?: DepartedSeatMode;
  readonly name: string;
  readonly world: SessionWorld;
  readonly seed: number;
  readonly rules: SessionRules;
  /** What the creator picked of the map's own options; absent for a map without any. */
  readonly options?: MapOptionChoices;
  readonly speed: number;
}

/** The settings that say which map or save the room plays. Only `createRoom` and `changeMap` set them;
 *  `setSettings` must not carry them. */
export type RoomMapField = 'world' | 'initialSave' | 'mapOrigin' | 'catalogMap' | 'mapVersion';

export type LobbySettings = Omit<RoomSettings, RoomMapField>;

/** What an unclaimed seat does; `human` is never chosen, it is what a claimed seat becomes. */
export type VacantSeatMode = Exclude<SeatMode, 'human'>;

/** Departure can hand control to full AI or leave it idle; map-script setup and entity removal
 *  belong to the lobby, before the world starts. */
export type DepartedSeatMode = Exclude<VacantSeatMode, 'absent' | 'map-ai'>;

/** Why a member left a started game's seat: a passed kick vote, its own leave, or a boot that stood
 *  still too long before the clock ran. */
export type DepartureCause = 'vote' | 'left' | 'loadingTimedOut';

export interface RoomSeatSetup {
  readonly player: number;
  readonly mode: VacantSeatMode;
  /** Whether a person may occupy this seat, independently of its vacant mode. */
  readonly claimable: boolean;
  /** The vacant modes the map offers this seat, `mode` among them. Map AI is the sole offer of
   *  its reserved seat; claimable seats offer only computer, idle or absent. */
  readonly offers: readonly VacantSeatMode[];
  readonly color: number;
  /** The tribe the map's roster names for the seat; a seat without one, such as a scene's, offers no
   *  tribe choice. */
  readonly authoredTribe?: number;
  /** The tribe the seat starts as when it is not `authoredTribe`: a saved world's choice. */
  readonly tribe?: number;
  /** Present on a seat the lobby may hand to the computer at a level: the level it starts at. */
  readonly difficulty?: ComputerDifficulty;
}

export interface RoomSeatView {
  readonly player: number;
  readonly mode: SeatMode;
  readonly claimable: boolean;
  readonly offers: readonly VacantSeatMode[];
  readonly color: number;
  /** Present together: the map's tribe for the seat and the one it plays. */
  readonly authoredTribe?: number;
  readonly tribe?: number;
  /** Present on a seat that takes a level: how hard it plays while the computer has it. */
  readonly difficulty?: ComputerDifficulty;
  readonly nick: string | null;
  readonly ready: boolean;
}

/** A flag a player picked to show beside their nick: two capital letters, an ISO 3166-1 region
 *  (`PL`) or another code a flag set draws (`EU`). Wherever a flag may stand, its absence is none. */
export type PlayerFlag = string;

/** A player's flag as a message carries it: the field is left out for no flag. */
export function withFlag(flag: PlayerFlag | undefined): { readonly flag?: PlayerFlag } {
  return flag === undefined ? {} : { flag };
}

export interface RoomMemberView {
  readonly nick: string;
  readonly flag?: PlayerFlag;
  readonly seat: number | null;
  readonly connected: boolean;
  readonly compatibility: LobbyCompatibility | null;
  /** The load the member's last acknowledgement reported; null before its first. */
  readonly load: ClientLoad | null;
  /** Boot progress in whole percent, with 100 once the world has loaded; null before its first report. */
  readonly loading: number | null;
  /** The relay's smoothed round trip to the member in milliseconds; null while it is disconnected. */
  readonly roundTripMs: number | null;
  /** The member's assigned input delay in ticks; null while it is disconnected. */
  readonly delayTicks: number | null;
  /** Ticks the member's acknowledgements trail the clock; 0 before the clock runs, after the match
   *  ended, and while the relay does not follow its world (loading, gone, out of sync). */
  readonly behindTicks: number;
}

export interface RoomView {
  readonly id: string;
  readonly state: RoomState;
  readonly creator: string;
  readonly settings: RoomSettings;
  /** How many times `changeMap` replaced what the room plays, 0 as created. A report and a map upload
   *  name the revision they were made for, so the relay drops one that a map change overtook. */
  readonly mapRevision: number;
  /** Whether joining asks a password; the password itself never leaves the relay. */
  readonly locked: boolean;
  readonly seats: readonly RoomSeatView[];
  readonly members: readonly RoomMemberView[];
  /** Present on a ranked room. */
  readonly ranked?: RankedRoomView;
}

export interface RoomSummary {
  readonly id: string;
  readonly name: string;
  readonly state: RoomState;
  /** The nicks of the members connected now; a room nobody is connected to waits for them to return. */
  readonly members: readonly string[];
  readonly seats: number;
  readonly world: SessionWorld;
  /** Whether joining asks a password. */
  readonly locked: boolean;
  /** Wall milliseconds the clock had run when the relay sent the summary; null before it runs. */
  readonly playedMs: number | null;
  /** Present on a ranked room. */
  readonly ranked?: RankedRoomSummary;
}

/** A ranked room of another official relay: which relay, and the address to join it at. */
export interface RemoteRoom {
  readonly relay: string;
  readonly url: string;
  readonly room: RoomSummary;
}

/** Someone connected to the relay by the nick they introduced themselves with; `room` is the id of
 *  the room they are in, null outside one. */
export interface OnlinePlayer {
  readonly nick: string;
  readonly flag?: PlayerFlag;
  readonly room: string | null;
  /** The room's name where `rooms` leaves the room out: its ranked match is decided, and its players may
   *  still agree on another. */
  readonly roomName?: string;
}

/** Someone the relay saw recently who is no longer connected: `at` is when, in Unix epoch ms. */
export interface RecentPlayer {
  readonly nick: string;
  readonly at: number;
}

/** Something said in a chat; `at` is the wall clock of the relay that took it, in Unix epoch
 *  milliseconds. */
interface SaidLine {
  readonly from: string;
  /** The speaker's flag when they said the line. */
  readonly flag?: PlayerFlag;
  readonly text: string;
  readonly at: number;
}

/** One line of the hall's chat, which everyone outside a room shares, on all the official relays alike. */
export interface HallChatLine extends Omit<SaidLine, 'from'> {
  /** The nick the speaker had; null for the name of an account that has been deleted. */
  readonly from: string | null;
  /** The official relay the line was said on, such as `eu`; absent on a line said on this one. */
  readonly relay?: string;
}

/** A seat envelope as the wire carries it. The relay reads the authority half and stamps `player`; the
 *  command is the sim's contract, which every receiving client validates before applying. */
export interface PlayerWireEnvelope {
  readonly v: number;
  readonly origin: 'player';
  readonly player: number;
  readonly command: { readonly kind: string };
}

/** The one trusted command the relay itself issues: the seat a kick vote handed to the AI. A frame
 *  carrying any other trusted command is refused by every client. */
export interface RelayWireEnvelope {
  readonly v: number;
  readonly origin: 'admin';
  readonly command: {
    readonly kind: 'setAiControl';
    readonly player: number;
    readonly enabled: true;
    readonly computerEnabled: true;
    readonly mapAiEnabled: true;
  };
}

export type WireEnvelope = PlayerWireEnvelope | RelayWireEnvelope;

export interface WireCommand {
  readonly envelope: WireEnvelope;
  readonly sequence: number;
}

export interface WireFrame {
  readonly tick: number;
  readonly commands: readonly WireCommand[];
}

/** A tick's sync digest as the wire carries it: the sim's `SyncDigest.domains`. */
export type WireDigest = Readonly<Record<SyncDomain, number>>;

/** A client's own load, reported with every acknowledgement: `tickMs` is the smoothed wall time one
 *  tick costs it in milliseconds, its sim's or its display's, whichever is more; `buffered` the frames
 *  it holds received and not yet run. */
export interface ClientLoad {
  readonly tickMs: number;
  readonly buffered: number;
}

/** Why the clock holds for a member. A slow member paces the clock instead, and is waited for as
 *  `slow` only once it has stayed slow for the relay's bound. */
export type WaitReason = 'gone' | 'silent' | 'loading' | 'resync' | 'slow';

/** What bounds a governed speed: `load` when the member's reported tick cost does, `lag` when the
 *  catch-up share of the requested speed does (a member that reports it could keep up, yet trails). */
export type GovernorCause = 'load' | 'lag';

/** The speed the relay runs the clock at for a slow member, never above the requested one, and the
 *  member it paces the room for. */
export interface GovernedClock {
  readonly nick: string;
  readonly speed: number;
  readonly cause: GovernorCause;
}

/** One line of a room's chat as the relay logged it: `tick` is the clock's next tick then, null before it
 *  started. */
export interface ChatLine extends SaidLine {
  readonly tick: number | null;
}

/** A spot on the map as a signal names it: a half-cell node of the sim's lattice. */
export interface SignalNode {
  readonly hx: number;
  readonly hy: number;
}

export interface WaitedMember {
  readonly nick: string;
  readonly reason: WaitReason;
  /** The clock does not stand for the member, a `slow` one of a ranked match, but goes on at a crawl. */
  readonly crawls?: true;
  /** Counts down to when a vote to kick this member may open. */
  readonly voteAfterMs: number;
}

/**
 * A client's world generation: 0 for a world built from the descriptor, otherwise the tick of the
 * snapshot it was restored from. An acknowledgement from another generation is stale and ignored.
 */
export const DESCRIPTOR_WORLD = 0;

/** What a blob holds; the relay reads the type and the tick, never the bytes. */
export type BlobType = 'snapshot' | 'save' | 'map' | 'initialSave';

export type BlobUpload = {
  readonly to: string | null;
  readonly tick: number | null;
  readonly bytes: string;
} & (
  | { readonly type: 'snapshot'; readonly world: number }
  /** `mapRevision` is the `RoomView.mapRevision` whose map the text holds. */
  | { readonly type: 'map'; readonly mapRevision: number }
  | { readonly type: Exclude<BlobType, 'snapshot' | 'map'> }
);

export type ResponsivenessMode = 'auto' | 'responsive' | 'balanced' | 'smooth';

export interface ResponsivenessState {
  readonly mode: ResponsivenessMode;
  readonly bufferTicks: number;
  /** The member who last selected the mode; null for a room's default. */
  readonly by: string | null;
}

export type ClientMessage =
  | {
      readonly kind: 'hello';
      readonly protocol: number;
      readonly token: string;
      readonly nick: string;
      readonly flag?: PlayerFlag;
    }
  | { readonly kind: 'listRooms' }
  | { readonly kind: 'requestInitialSave' }
  | { readonly kind: 'requestMap' }
  /** `password`, when given, is what every later `joinRoom` must name; it is not part of the settings,
   *  since those go to every member. */
  | {
      readonly kind: 'createRoom';
      readonly settings: RoomSettings;
      readonly seats: readonly RoomSeatSetup[];
      readonly password?: string;
    }
  /** The creator's, in the lobby: play another map or save, as if the room had been created with these
   *  settings and seats. The people, the password and the chat stay. */
  | {
      readonly kind: 'changeMap';
      readonly settings: RoomSettings;
      readonly seats: readonly RoomSeatSetup[];
    }
  /** A ranked room for two accounts; `ticket` proves the sender's, and `nations` is what the relay may
   *  draw the sender's nation from. */
  | {
      readonly kind: 'createRankedRoom';
      readonly name: string;
      readonly choice: RankedMapChoice;
      readonly nations: readonly number[];
      readonly ticket: string;
      readonly password?: string;
    }
  /** A ranked room needs `ticket` and `nations`; another room ignores both. */
  | {
      readonly kind: 'joinRoom';
      readonly roomId: string;
      readonly password?: string;
      readonly ticket?: string;
      readonly nations?: readonly number[];
    }
  | { readonly kind: 'leaveRoom' }
  | { readonly kind: 'claimSeat'; readonly player: number | null }
  | {
      readonly kind: 'setSeat';
      readonly player: number;
      readonly mode?: VacantSeatMode;
      readonly color?: number;
      readonly tribe?: number;
      readonly difficulty?: ComputerDifficulty;
    }
  | { readonly kind: 'moveMember'; readonly nick: string; readonly player: number | null }
  /** The creator's, in the lobby: remove the member and keep it out of the room for the room's life. */
  | { readonly kind: 'banMember'; readonly nick: string }
  | { readonly kind: 'setReady'; readonly ready: boolean }
  /** `mapRevision` is the `RoomView.mapRevision` the report was made for. */
  | {
      readonly kind: 'setCompatibility';
      readonly compatibility: LobbyCompatibility | null;
      readonly mapRevision: number;
    }
  | { readonly kind: 'setSettings'; readonly settings: LobbySettings }
  | { readonly kind: 'start' }
  /** A ranked player's own nations, while the room is open. */
  | { readonly kind: 'setNations'; readonly nations: readonly number[] }
  /** The creator's, while a ranked room is open. */
  | { readonly kind: 'setRankedMap'; readonly choice: RankedMapChoice }
  /** The maps the sender strikes, none included; final once sent. */
  | { readonly kind: 'veto'; readonly maps: readonly string[] }
  /** What the sender's client read from the room's map: the settings of the view that named it, with
   *  what only the map says added, and the seats as authored. */
  | {
      readonly kind: 'rankedSetup';
      readonly mapRevision: number;
      readonly settings: RoomSettings;
      readonly seats: readonly RoomSeatSetup[];
    }
  | { readonly kind: 'resign' }
  /** The two answers to an `absence` that is `claimable`. */
  | { readonly kind: 'claimWin' }
  | { readonly kind: 'keepWaiting' }
  /** Another match between these two, after a decided one: a yes needs a `ticket` got since, as the last
   *  one is spent and carries the points from before the match. */
  | { readonly kind: 'rematch'; readonly yes: true; readonly ticket: string }
  | { readonly kind: 'rematch'; readonly yes: false }
  | { readonly kind: 'saveOrders'; readonly id: number; readonly tick: number; readonly world: number }
  /** The tick the client's world stands at and the world's generation, said again of one restored from a
   *  snapshot the relay sent; or a null tick for a client holding no world that needs a snapshot. */
  | { readonly kind: 'loaded'; readonly tick: number; readonly world: number }
  | { readonly kind: 'loaded'; readonly tick: null }
  /** How far the client's boot is before it reports `loaded`, in whole percent. */
  | { readonly kind: 'loading'; readonly progress: number }
  /** `duel` is how a duel ended; required in one. */
  | {
      readonly kind: 'finish';
      readonly tick: number;
      readonly hash: string;
      readonly world: number;
      readonly duel?: DuelEnd;
    }
  | {
      readonly kind: 'ack';
      readonly tick: number;
      readonly digest: WireDigest;
      readonly world: number;
      readonly load: ClientLoad;
    }
  | { readonly kind: 'command'; readonly envelope: PlayerWireEnvelope; readonly fromTick: number }
  | { readonly kind: 'clock'; readonly speed?: number; readonly paused?: boolean }
  | { readonly kind: 'responsiveness'; readonly mode: ResponsivenessMode }
  /** A yes towards kicking the member in seat `player`, or with `yes: false` the withdrawal of one. */
  | { readonly kind: 'kick'; readonly player: number; readonly yes: boolean }
  /** `to` names one member's nick, or null for everyone else in the room. `tick` is required for a
   *  snapshot or a save, since the relay serves the frames after it. */
  | ({ readonly kind: 'blob' } & BlobUpload)
  | { readonly kind: 'chat'; readonly text: string }
  /** A map signal for the members in the seats `to` names, the sender's allies as its world sees them;
   *  the relay delivers it to no one else. */
  | { readonly kind: 'signal'; readonly at: SignalNode; readonly to: readonly number[] }
  /** A line for the relay's own chat, said outside a room. */
  | { readonly kind: 'hallChat'; readonly text: string }
  /** Outside a room: `ticket` proves the sender's account, whose name it goes by as its nick. */
  | { readonly kind: 'proveAccount'; readonly ticket: string }
  | { readonly kind: 'pong'; readonly t: number };

export type ClientMessageKind = ClientMessage['kind'];

export type ServerMessage =
  | ({ readonly kind: 'responsiveness' } & ResponsivenessState)
  | {
      readonly kind: 'saveOrders';
      readonly id: number;
      readonly tick: number;
      readonly frames: readonly WireFrame[];
    }
  | { readonly kind: 'ended'; readonly tick: number; readonly hash: string }
  /** `build` names the relay's build when its operator gave it one; `relay` is the short name of an official
   *  relay, which any relay can claim, so no ticket is asked for by it; `ranked` says the relay takes ranked
   *  rooms right now. */
  | {
      readonly kind: 'welcome';
      readonly protocol: number;
      readonly nick: string;
      readonly build?: string;
      readonly relay?: string;
      readonly ranked?: true;
    }
  /** Every room; pushed to a client outside a room when it arrives there and whenever the list changes.
   *  `remote` lists the ranked rooms of the other official relays, left out for none; `ranked` is
   *  `welcome`'s as it stands now. */
  | {
      readonly kind: 'rooms';
      readonly rooms: readonly RoomSummary[];
      readonly ranked?: true;
      readonly remote?: readonly RemoteRoom[];
    }
  /** Who is connected and who left recently, newest first; pushed like `rooms`. */
  | {
      readonly kind: 'presence';
      readonly online: readonly OnlinePlayer[];
      readonly recent: readonly RecentPlayer[];
    }
  | ({ readonly kind: 'hallChat' } & HallChatLine)
  /** The relay's chat, oldest first, as a client arrives outside a room: all it keeps when `replaces`,
   *  otherwise the lines said since the client last heard the hall, to append. */
  | { readonly kind: 'hallChatHistory'; readonly lines: readonly HallChatLine[]; readonly replaces: boolean }
  | { readonly kind: 'room'; readonly room: RoomView }
  | { readonly kind: 'left' }
  /** `snapshotTick` is the tick of the room's cached snapshot, or the game's first one while the relay can
   *  get a fresh snapshot: a client holding no world asks for it with `loaded { tick: null }`. Null means
   *  build the world from the descriptor, and so does a `noSnapshot` refusal of that `loaded`. */
  | { readonly kind: 'start'; readonly session: GameSession; readonly snapshotTick: number | null }
  /** What a ranked room drew, right before the `start` it belongs to. */
  | {
      readonly kind: 'rankedStart';
      readonly matchId: string;
      readonly mapId: string;
      readonly players: readonly RankedSeat[];
    }
  /** The clock starts, or runs on after a pause, in `ms`. */
  | { readonly kind: 'countdown'; readonly ms: number; readonly cause: 'start' | 'resume' }
  /** A ranked match waits for `nick`, whose allowance has `allowanceMs` left. Once it is spent the
   *  opponent may claim the win, and gets it unasked after `autoClaimMs`; null while it is not. An
   *  `early` absence began in the match's first minutes and ends it without a result instead. */
  | {
      readonly kind: 'absence';
      readonly nick: string;
      readonly allowanceMs: number;
      readonly claimable: boolean;
      readonly autoClaimMs: number | null;
      readonly early: boolean;
    }
  /** The match is over; `winner` is a nick, null for a match without a result. */
  | {
      readonly kind: 'rankedDecided';
      readonly winner: string | null;
      readonly reason: RankedReason;
      readonly matchId: string;
    }
  /** What became of the match's points; `changes` with `rated` alone. */
  | {
      readonly kind: 'rankedResult';
      readonly matchId: string;
      readonly state: RankedResultState;
      readonly changes?: readonly RankedChange[];
    }
  | {
      readonly kind: 'clock';
      readonly tick: number;
      /** The requested speed; the clock runs at `governed.speed` while that is set. */
      readonly speed: number;
      readonly paused: boolean;
      readonly by: string | null;
      readonly governed: GovernedClock | null;
    }
  | { readonly kind: 'frame'; readonly tick: number; readonly commands: readonly WireCommand[] }
  | { readonly kind: 'delay'; readonly ticks: number }
  /** An empty `for` ends the wait. */
  | { readonly kind: 'waiting'; readonly for: readonly WaitedMember[] }
  | {
      readonly kind: 'kickVote';
      readonly player: number;
      readonly nick: string;
      readonly yes: readonly string[];
      readonly needed: number;
    }
  | {
      readonly kind: 'kicked';
      readonly player: number;
      readonly nick: string;
      readonly mode: DepartedSeatMode;
      readonly cause: DepartureCause;
      readonly tick: number;
    }
  | {
      readonly kind: 'desync';
      readonly tick: number;
      readonly domains: readonly SyncDomain[];
      readonly reference: string;
    }
  /** To the reference member of a verdict: the nicks whose digest differed from its own at `tick`. */
  | {
      readonly kind: 'disputed';
      readonly tick: number;
      readonly domains: readonly SyncDomain[];
      readonly diverged: readonly string[];
    }
  | { readonly kind: 'snapshotRequest' }
  | { readonly kind: 'mapRequest'; readonly from: string }
  | {
      readonly kind: 'blob';
      readonly type: BlobType;
      readonly from: string;
      readonly tick: number | null;
      readonly bytes: string;
    }
  | ({ readonly kind: 'chat' } & ChatLine)
  /** A map signal from the member `from` in seat `seat`. Not logged: a member that was away misses it. */
  | { readonly kind: 'signal'; readonly from: string; readonly seat: number; readonly at: SignalNode }
  /** The room's chat so far, oldest first, sent to a member each time it enters or returns to the
   *  room, right after the room view. */
  | { readonly kind: 'chatHistory'; readonly lines: readonly ChatLine[] }
  /** `roundTripMs` is the smoothed round trip the relay measured for this client, for its own readout. */
  | { readonly kind: 'ping'; readonly t: number; readonly roundTripMs: number }
  | {
      readonly kind: 'rejected';
      readonly of: ClientMessageKind;
      readonly reason: RelayReason;
      readonly requestId?: number;
    }
  | { readonly kind: 'error'; readonly reason: RelayReason };
