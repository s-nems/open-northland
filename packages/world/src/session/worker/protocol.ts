import type { ContentSet, MapAiSeat } from '@open-northland/data';
import type { DiagEntry } from '@open-northland/platform/log';
import type {
  AssistantArmingIntent,
  AssistantArmorOrder,
  AssistantCounterValues,
  AssistantGrantGroup,
  CommandEnvelope,
  ConstructionPlot,
  DiplomacyState,
  ExportSaveOptions,
  FogMaskAnswer,
  FogMode,
  MatchOutcome,
  MatchRank,
  MatchRulesView,
  MissionScript,
  MissionStatus,
  ScriptLandscapeType,
  SimEvent,
  SnapshotDelta,
} from '@open-northland/sim';
import type { SessionHost, TickDiagnostics } from '../host.js';
import type { ReplayCaptureOptions } from '../save-files/replay.js';

/**
 * The messages between the runtime and the worker that owns the sim. Everything crossing is plain
 * structured-cloneable data; a request carries an id its reply names. Only the worker's `ticks`
 * messages count against the runtime's bound, and the runtime acknowledges them as it delivers them.
 */

/** How the worker runs the session it builds. */
export interface WorkerSessionOptions {
  readonly speed: number;
  readonly paused: boolean;
  /** The seat whose fog masks the worker posts from the start; the runtime asks for more seat groups
   *  as it reads them. Null posts none until then. */
  readonly fogSeat: number | null;
  /** Take the diag cadence's state hashes and invariant checks (`diagCadenceAt`). */
  readonly diagnostics: boolean;
  /** Stop the clock on the tick a sub-mission transition fires or a film starts
   *  (`stopsClockForHandover`), where the single-player frame loop would have stopped stepping, so the
   *  sheet captures that tick and nothing runs under the film. */
  readonly pauseOnSubMission: boolean;
}

/** The async `SessionHost` reads the runtime sends by name and the worker answers by calling the same
 *  member on the host over its sim; `hashState`, `run` and `settled` carry the worker's tick and have
 *  their own calls. */
export const HOST_REQUESTS = [
  'placementProbe',
  'shipWaterProbe',
  'formationSlots',
  'signpostProbe',
  'signpostReach',
  'palisadeProbe',
  'roadSiteProbe',
  'palisadeGateProbe',
  'palisadeGateSites',
  'ownPalisadeNodes',
  'mooringProbe',
  'unlockStatus',
  'buildTribes',
  'canChooseJob',
  'hasEarnedGood',
  'equipPickList',
  'equipPicksForSelection',
  'standsTo',
  'computerApprentices',
  'computerIntel',
  'canUnloadPeople',
  'workStatus',
  'constructionSupply',
  'papers',
  'diplomacyLocked',
  'goodsTradedWith',
  'openTributes',
  'shownButtons',
  'openQuestions',
  'tradeOffersOf',
  'tradeOffersAt',
  'traderView',
  'tradeHousesAttachableBy',
  'tradeShipsPinnableBy',
  'vehiclesAttachableBy',
  'missionBriefingHistory',
  'missionBriefingPage',
  'missionHuman',
  'missionCentre',
  'missionPresentation',
  'infoLines',
  'matchGoalProgress',
  'playerLedger',
  'playerHistory',
  'playerDeathLog',
  'playerCombat',
  'playerScore',
  'playerBuildings',
  'landscapeEdits',
  'exportSave',
  'commandLog',
] as const satisfies readonly (keyof SessionHost)[];

export type HostRequestName = (typeof HOST_REQUESTS)[number];
export type HostRequests = Pick<SessionHost, HostRequestName>;

export function isHostRequest(name: string): name is HostRequestName {
  return (HOST_REQUESTS as readonly string[]).includes(name);
}

export type WorkerCall =
  | { readonly method: 'host'; readonly name: HostRequestName; readonly args: readonly unknown[] }
  | { readonly method: 'hashState' }
  | { readonly method: 'run'; readonly ticks: number }
  | { readonly method: 'settle' }
  | { readonly method: 'captureSave'; readonly options: ExportSaveOptions }
  | { readonly method: 'captureSaveFile'; readonly options: ExportSaveOptions }
  | { readonly method: 'captureReplay'; readonly options: ReplayCaptureOptions }
  | { readonly method: 'profileRows' }
  /** The worker's own diag ring, as it stands. */
  | { readonly method: 'diagLog' }
  /** Throw an uncaught error on the worker, for the `crash-worker` drill. */
  | { readonly method: 'crashDrill' };

export type ToWorker<B> =
  | { readonly kind: 'boot'; readonly boot: B; readonly options: WorkerSessionOptions }
  /** The runtime's frame loop advanced for the first time: the clock runs from here, as the inline
   *  driver's first advance starts it, so no tick is stepped while the view is still mounting. */
  | { readonly kind: 'start' }
  | { readonly kind: 'submit'; readonly envelope: CommandEnvelope }
  | { readonly kind: 'pause'; readonly paused: boolean }
  | { readonly kind: 'speed'; readonly speed: number }
  /** The runtime delivered this many more `ticks` messages, in a frame that followed the previous one
   *  by `frameMs`. */
  | { readonly kind: 'delivered'; readonly messages: number; readonly frameMs: number }
  /** Every seat group whose sight the worker posts from now on, each when it changes: one seat is its
   *  own fog, several their sight together. */
  | { readonly kind: 'fogGroups'; readonly groups: readonly (readonly number[])[] }
  | { readonly kind: 'instruments'; readonly profile: boolean; readonly spans: boolean }
  | { readonly kind: 'profileReset' }
  | { readonly kind: 'ping' }
  | { readonly kind: 'call'; readonly id: number; readonly call: WorkerCall };

/** An error as it crosses: an `Error` would lose its class, and some engines its stack. */
export interface WireError {
  readonly name: string;
  readonly message: string;
  readonly stack: string | undefined;
}

export function wireError(err: unknown): WireError {
  if (err instanceof Error) return { name: err.name, message: err.message, stack: err.stack };
  return { name: 'Error', message: String(err), stack: undefined };
}

/** The error the receiving side throws: the sender's message and stack under the sender's name. A
 *  sender without a stack gives none, rather than the receiver's frames, which a report would group by. */
export function errorFromWire(wire: WireError): Error {
  const error = new Error(wire.message);
  error.name = wire.name;
  error.stack = wire.stack ?? `${wire.name}: ${wire.message}`;
  return error;
}

/** An uncaught error or rejection in the worker's scope. An error is `fatal`: uncaught, it would have
 *  reached the runtime's `Worker` and ended the session there. */
export interface WorkerFault {
  readonly fatal: boolean;
  readonly error: WireError;
  /** `file:line:column` of an uncaught error. */
  readonly source?: string;
}

/** The per-frame reads that are no snapshot component, as the worker last posted them. */
export interface WorldFacts {
  /** The same array while no site changes, which the runtime keeps as its identity. */
  readonly constructionPlots: readonly ConstructionPlot[];
  readonly placementBlockerVersion: string;
  readonly shipWaterVersion: string;
  readonly signpostBlockerVersion: string;
  readonly signpostReachVersion: string;
  readonly palisadeLayoutVersion: string;
  readonly roadSitePlacementVersion: string;
  /** `MAX_PLAYERS` rows of `MAX_PLAYERS` directed stances, row `from`. */
  readonly stances: readonly DiplomacyState[];
  /** The same layout, row `viewer`. */
  readonly met: readonly boolean[];
  /** Indexed by player. */
  readonly assistants: readonly AssistantFacts[];
  readonly needsEnabled: boolean;
  readonly fogMode: FogMode;
  /** Indexed by player. */
  readonly matchOutcomes: readonly MatchOutcome[];
  /** Indexed by player. */
  readonly ordersRefused: readonly boolean[];
  readonly matchRanking: readonly MatchRank[];
  readonly missionStatus: readonly MissionStatus[];
}

export interface AssistantFacts {
  readonly counters: Readonly<AssistantCounterValues>;
  readonly grants: readonly number[];
  readonly weaponVetoes: readonly number[];
  readonly withheldGrants: Readonly<Record<AssistantGrantGroup, readonly number[]>>;
  readonly armorOrders: Readonly<Record<AssistantArmingIntent, AssistantArmorOrder>>;
  readonly weaponOrders: Readonly<Record<AssistantArmingIntent, readonly number[]>>;
  readonly postsGraduates: boolean;
  readonly movesFlags: boolean;
  readonly upgradesTools: boolean;
  readonly foundsFamilies: boolean;
}

/** One stepped tick as the worker saw it. */
export interface TickRecord {
  readonly tick: number;
  readonly events: readonly SimEvent[];
  /** The sim's stepping time for the tick, in the worker. */
  readonly simMs: number;
  /** Taken on the diag cadence when the session asked for diagnostics, else null. */
  readonly diagnostics: TickDiagnostics | null;
}

/** One system's interval, on the worker's clock. */
export interface SystemSpan {
  readonly system: string;
  readonly startMs: number;
  readonly endMs: number;
}

/** A fog change: one seat group's masks, or null for fog off. */
export interface FogUpdate {
  /** The group's {@link fogGroupKey}. */
  readonly group: string;
  readonly fog: FogMaskAnswer | null;
}

/** The key a seat group's fog crosses under. */
export function fogGroupKey(players: readonly number[]): string {
  return players.join(',');
}

/** The ticks the worker stepped since its last batch: one delta spanning them, and each tick's record
 *  in order, so no event is lost when the runtime fell behind. */
export interface TickBatch {
  readonly delta: SnapshotDelta;
  readonly ticks: readonly TickRecord[];
  /** Only the facts that changed since the previous batch. */
  readonly facts: Partial<WorldFacts>;
  /** The seat groups whose masks changed since the previous batch. */
  readonly fog: readonly FogUpdate[];
  /** The worker's fixed timestep's monotonic total. */
  readonly droppedTicks: number;
  /** Present while the runtime asked for per-system spans. */
  readonly spans: readonly SystemSpan[] | null;
  /** The most ticks the worker had stepped past the runtime's delivered tick at any of this batch's
   *  steps, counting the batch in flight as undelivered until the runtime says so. */
  readonly leadTicks: number;
}

/** What the runtime reads of the built world before its first frame. */
export interface WorkerReady<E> {
  readonly delta: SnapshotDelta;
  readonly facts: WorldFacts;
  /** The {@link WorkerSessionOptions.fogSeat}'s masks; null for fog off or no seat. */
  readonly fog: FogMaskAnswer | null;
  readonly content: ContentSet;
  readonly mapFingerprint: string | undefined;
  readonly landscapeTypes: readonly ScriptLandscapeType[];
  readonly missions: MissionScript | undefined;
  readonly mapAiScript: readonly MapAiSeat[];
  readonly matchRules: MatchRulesView;
  readonly seed: number;
  readonly maxStepsPerFrame: number;
  /** The worker clock's origin, which places its spans on the runtime's clock. */
  readonly timeOrigin: number;
  /** How long the worker took to build the world from its boot message. */
  readonly buildMs: number;
  /** What the worker logged while it built the world, for the runtime's own log. */
  readonly log: readonly DiagEntry[];
  /** What the world's builder hands the runtime beside the sim. */
  readonly extras: E;
}

export type FromWorker<E> =
  | { readonly kind: 'ready'; readonly ready: WorkerReady<E> }
  | { readonly kind: 'bootFailed'; readonly error: WireError; readonly log: readonly DiagEntry[] }
  | { readonly kind: 'ticks'; readonly batch: TickBatch }
  | { readonly kind: 'fog'; readonly updates: readonly FogUpdate[] }
  | {
      readonly kind: 'reply';
      readonly id: number;
      /** The worker's tick when it answered. */
      readonly tick: number;
      readonly ok: true;
      readonly value: unknown;
    }
  | {
      readonly kind: 'reply';
      readonly id: number;
      readonly tick: number;
      readonly ok: false;
      readonly error: WireError;
    }
  | {
      readonly kind: 'tickError';
      /** The tick that threw. The runtime keeps the last batch posted before it, which may end a few
       *  ticks earlier: the ticks no batch carried yet are dropped with the failing tick's writes. */
      readonly tick: number;
      readonly error: WireError;
    }
  | { readonly kind: 'fault'; readonly fault: WorkerFault }
  /** A playback reached its recording's last tick and its state hash diverged from the recorded one. */
  | {
      readonly kind: 'replayMismatch';
      readonly tick: number;
      readonly expected: string;
      readonly actual: string;
    }
  | { readonly kind: 'pong' };
