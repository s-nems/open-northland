import { errorText } from '@open-northland/client-shell/diag/error-text';
import { holdRelayPlace, requestUpdateCheck } from '@open-northland/client-shell/update/watcher';
import type { GameSession } from '@open-northland/lockstep';
import type { DisputeRecord, TickDigest } from '@open-northland/net-client';
import type { ClosingCode, PlayerFlag, RelayReason, ServerMessage } from '@open-northland/net-protocol';
import { diag } from '@open-northland/platform/log';
import type { MapWorldPlacements } from '@open-northland/world/game/world/map-world-inputs';
import type { MapWorkerBoot } from '@open-northland/world/session/worker/map-world-boot';
import {
  type FromNetWorker,
  failureFromWire,
  type LinkReport,
  type LinkState,
  type RelayAnswer,
  type RelayAnswerFor,
  type RelayRequest,
  type RestoredHeader,
  type ToNetWorker,
} from '@open-northland/world/session/worker/net-protocol';
import { RelayClientMirror } from '@open-northland/world/session/worker/net-worker-client';
import { endpointPort, type SessionPort } from '@open-northland/world/session/worker/port';
import {
  errorFromWire,
  type WorkerSessionOptions,
  wireError,
} from '@open-northland/world/session/worker/protocol';
import type { WorkerReports, WorkerSession } from '@open-northland/world/session/worker/worker-session';
import { workerReports } from '../entries/map/worker-reports.js';
import { type RejoinOutcome, rejoinProbe } from './rejoin.js';
import { rejoinRefusalText } from './relay-reason.js';
import { RelayedWorlds, WorldNotAdoptedError } from './relayed-worlds.js';
import { holdSeat } from './seat-hold.js';
import { forgetStartedGame, keepStartedGame, type StartedGame } from './started-game.js';

const SERVER_RESTART: ClosingCode = 'serverRestart';
const REPLACED: ClosingCode = 'replaced';

/** The client failures that end a game; a command or snapshot dropped while the link is down is the
 *  link's notice to carry. */
const GAME_FAILURES = ['open', 'restore', 'result', 'message'] as const;

/** What ended the game: one of the worker client's steps, the worker itself, or the room refusing the
 *  client its seat back after a drop. */
export type FailureSource = (typeof GAME_FAILURES)[number] | 'worker' | 'room';

/** The worker's link report with `atMs`, the `performance.now()` it reached this thread: a report replayed
 *  later still dates the loss from then. */
export interface TimedLinkReport extends LinkReport {
  readonly atMs: number;
}

export type ConnectionEvent =
  | { readonly kind: 'message'; readonly message: ServerMessage }
  | ({ readonly kind: 'link' } & TimedLinkReport)
  | { readonly kind: 'failure'; readonly what: FailureSource; readonly error: unknown };

export type RelayedMapSession = WorkerSession<MapWorldPlacements>;

/** Hands the worker the inputs of a requested world; resolves once the worker serves it. */
export type RelayedWorldHosting = (
  boot: MapWorkerBoot,
  options: WorkerSessionOptions,
  initialSaveFingerprint?: string,
) => Promise<RelayedMapSession>;

/**
 * How the game entry answers the client's world requests: `open` answers `start`, `restore` a snapshot
 * the worker decoded. Each hosts a world through `host`, or returns without hosting to refuse.
 */
export interface NetWorldPort {
  open(session: GameSession, snapshotTick: number | null, host: RelayedWorldHosting): Promise<void>;
  restore(session: GameSession, header: RestoredHeader, host: RelayedWorldHosting): Promise<void>;
}

/** A world the worker's client adopted and serves. */
export interface HostedRelayedWorld {
  readonly worldId: number;
  readonly session: RelayedMapSession;
}

type WorldRequest = Extract<FromNetWorker<unknown>, { readonly kind: 'openWorld' | 'restoreWorld' }>;

/** What a request the worker will never answer rejects with. */
const CLOSED_MESSAGE = 'the relay connection closed before the network worker answered';

/** How long a leaving worker has to send its goodbye before it is terminated. */
const LEAVE_GRACE_MS = 2000;

const REFUSING_PORT: NetWorldPort = { open: async () => undefined, restore: async () => undefined };

function networkWorkerPort(): SessionPort {
  const worker = new Worker(new URL('../entries/relay/net-worker.ts', import.meta.url), { type: 'module' });
  return endpointPort(worker, () => worker.terminate());
}

/** One relay connection, run by a network worker from construction until `dispose`. */
export class NetworkConnection {
  readonly client: RelayClientMirror;
  private readonly port: SessionPort;
  private readonly listeners = new Set<(event: ConnectionEvent) => void>();
  private readonly worlds: RelayedWorlds<MapWorldPlacements>;
  private readonly reports: WorkerReports = workerReports('net-worker');
  private readonly rejoin: (message: ServerMessage) => RejoinOutcome;
  /** The requests the worker has not answered yet; they reject once it never will. */
  private readonly answers = new Map<
    number,
    { resolve(value: RelayAnswer): void; reject(error: Error): void }
  >();
  private nextRequestId = 0;
  private worldPort: Promise<NetWorldPort>;
  private resolveWorldPort: (port: NetWorldPort) => void = () => undefined;
  private onWorld: (world: HostedRelayedWorld) => void = () => undefined;
  private link: LinkState | null = null;
  private lastLink: TimedLinkReport | null = null;
  private disposed = false;
  private workerError: Error | null = null;
  private readonly releasePlace: () => void;
  /** Whether the player holds a seat in a game under way; undefined until the relay showed it. */
  private seated: boolean | undefined;
  /** Lets go of that seat, which this page holds against the other pages of the browser. */
  private releaseSeat: () => void = () => undefined;
  private leaveTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    readonly url: string,
    /** The token, nick and flag this connection says `hello` with; another connection on the token is
     *  this client. */
    readonly identity: { readonly token: string; readonly nick: string; readonly flag?: PlayerFlag },
    openPort: () => SessionPort = networkWorkerPort,
  ) {
    this.worldPort = this.nextWorldPort();
    this.port = openPort();
    this.worlds = new RelayedWorlds((message) => this.port.post(message), this.reports);
    this.client = new RelayClientMirror(identity.nick, (message) => this.post(message));
    this.rejoin = rejoinProbe(this.client);
    // A room is a relayed game to the update notice even while the menu shows it.
    this.releasePlace = holdRelayPlace(() => this.client.room !== null);
    this.port.listen((data, receiveMs) => this.receive(data as FromNetWorker<MapWorldPlacements>, receiveMs));
    this.port.listenFailure((error) => this.workerFailed(error));
    this.post({ kind: 'connect', url, ...identity });
  }

  /** Whether the relay link is up: what this client sends still goes out, a quiet link included. */
  get connected(): boolean {
    return !this.disposed && this.workerError === null && (this.link === 'ok' || this.link === 'quiet');
  }

  /** The link's last report, for a screen that subscribes after the fact. */
  get linkState(): TimedLinkReport | null {
    return this.lastLink;
  }

  subscribe(listener: (event: ConnectionEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  bindWorld(port: NetWorldPort, onWorld: (world: HostedRelayedWorld) => void): void {
    if (this.disposed || this.workerError !== null) return;
    this.onWorld = onWorld;
    this.resolveWorldPort(port);
  }

  /** The game bound last is over while its connection goes on: the next world waits for the next game. */
  releaseWorld(): void {
    if (this.disposed || this.workerError !== null) return;
    this.onWorld = () => undefined;
    this.worldPort = this.nextWorldPort();
  }

  /** The runtime has shown the world numbered `worldId`: the worker's client may report it loaded. */
  worldShown(worldId: number): void {
    if (this.disposed) return;
    this.post({ kind: 'shown', worldId });
  }

  /** The digests the client acknowledged last, oldest first. */
  async digests(): Promise<readonly TickDigest[]> {
    return this.request({ method: 'digests' });
  }

  /** The relay's last desync verdict the client took part in, with the fold inputs of that tick. */
  async dispute(): Promise<DisputeRecord | null> {
    return this.request({ method: 'dispute' });
  }

  /** `leave` sends the explicit leave that gives a seat in a started game up; without it the link
   *  just closes and the relay keeps the seat for a reconnect. */
  dispose(leave = true): void {
    if (this.disposed) return;
    this.disposed = true;
    this.releasePlace();
    this.listeners.clear();
    this.client.apply({ kind: 'left' });
    if (leave && this.seated === true) this.followSeat();
    this.releaseSeat();
    this.onWorld = () => undefined;
    this.resolveWorldPort(REFUSING_PORT);
    this.worlds.close();
    this.rejectAnswers(new Error(CLOSED_MESSAGE));
    if (this.workerError !== null) return;
    this.leaveTimer = setTimeout(() => this.stopWorker(new Error(CLOSED_MESSAGE)), LEAVE_GRACE_MS);
    this.post({ kind: 'leave', leave });
  }

  /** The link dropped: the relay welcomes this client anew once it is back, and a lobby room is left,
   *  as its `left` would have; the worker's client did the same on its retry. True when a room was left. */
  private dropped(): boolean {
    const left = this.client.room?.state === 'lobby';
    this.client.reset(left);
    return left;
  }

  /** Keeps where the player's game is as long as it goes on with them. */
  private followSeat(): void {
    const { room, officialRelay } = this.client;
    const { token } = this.identity;
    const game: StartedGame = { relay: this.url, token };
    const before = this.seated;
    this.seated = room !== null && room.state !== 'lobby' && room.ranked?.phase !== 'decided';
    if (this.seated) {
      // With every word of the room, so that a long game does not grow old. A server of one's own is gone to by
      // its address.
      if (officialRelay !== null) keepStartedGame(game);
      if (before !== true) this.releaseSeat = holdSeat(token);
    } else if (before !== false) {
      forgetStartedGame(game);
      this.releaseSeat();
    }
  }

  private nextWorldPort(): Promise<NetWorldPort> {
    return new Promise((resolve) => {
      this.resolveWorldPort = resolve;
    });
  }

  private post(message: ToNetWorker<MapWorkerBoot>): void {
    if (this.workerError === null) this.port.post(message);
  }

  private receive(message: FromNetWorker<MapWorldPlacements>, receiveMs: number): void {
    if (message.kind === 'closed') {
      this.stopWorker(new Error(CLOSED_MESSAGE));
      return;
    }
    if (this.disposed || this.workerError !== null) return;
    switch (message.kind) {
      case 'fault': {
        const error = errorFromWire(message.fault.error);
        this.reports.faulted(error, message.fault.source, message.fault.fatal);
        if (message.fault.fatal) this.workerFailed(error);
        return;
      }
      case 'message': {
        const relayed = message.message;
        this.client.apply(relayed);
        // The hall's list comes to a player whom the relay put back into no room.
        if (relayed.kind === 'room' || relayed.kind === 'left' || relayed.kind === 'rooms') this.followSeat();
        const outcome = this.rejoin(relayed);
        if (outcome === 'consumed') return;
        if (outcome !== 'passed') this.roomLost(outcome.refused);
        else this.emit({ kind: 'message', message: relayed });
        return;
      }
      case 'facts':
        this.client.follow(message.facts);
        return;
      case 'link': {
        const { kind: _kind, ...heard } = message;
        const report: TimedLinkReport = { ...heard, atMs: performance.now() };
        this.link = report.state;
        this.lastLink = report;
        // The mirror forgets the room before anyone hears of the drop; the synthetic `left` follows the
        // link event so a screen that ends on the drop never sees the room end for another reason.
        const left = report.state === 'reconnecting' && this.dropped();
        if (report.state === 'closed' && report.reason === REPLACED) {
          // The game goes on with the seat elsewhere, whose it is to keep now.
          this.seated = false;
          this.releaseSeat();
        }
        this.emit({ kind: 'link', ...report });
        // A relay restarts for a release, so the page itself may be outdated now.
        if (message.state === 'closed' && message.reason === SERVER_RESTART)
          requestUpdateCheck('relayRestart');
        if (left) this.emit({ kind: 'message', message: { kind: 'left' } });
        return;
      }
      case 'openWorld':
      case 'restoreWorld':
        void this.answerWorld(message);
        return;
      case 'unadopted':
        this.worlds.unadopted(message.requestId);
        return;
      case 'failure': {
        const error = failureFromWire(message.error);
        diag.warn('net', `${message.what} failed`, { error: errorText(error) });
        const what = GAME_FAILURES.find((failure) => failure === message.what);
        if (what !== undefined) this.emit({ kind: 'failure', what, error });
        return;
      }
      case 'warning':
        diag.warn('net', message.message);
        return;
      case 'answer': {
        const pending = this.answers.get(message.id);
        this.answers.delete(message.id);
        if (message.ok) pending?.resolve(message.value);
        else pending?.reject(failureFromWire(message.error));
        return;
      }
      default:
        this.worlds.route(message, receiveMs);
    }
  }

  /** The room went on, or ended, without this client while its link was down: the game ends on the
   *  refusal, and the room is left as the relay's own `left` would have left it. */
  private roomLost(reason: RelayReason): void {
    const ranked = this.client.room?.ranked !== undefined;
    this.emit({ kind: 'failure', what: 'room', error: new Error(rejoinRefusalText(reason, ranked)) });
    this.client.apply({ kind: 'left' });
    this.followSeat();
    this.emit({ kind: 'message', message: { kind: 'left' } });
  }

  private async answerWorld(request: WorldRequest): Promise<void> {
    const port = await this.worldPort;
    if (this.disposed || this.workerError !== null) return;
    const { requestId } = request;
    const hosted: { world: Promise<HostedRelayedWorld> | null } = { world: null };
    const host: RelayedWorldHosting = (boot, options, initialSaveFingerprint) => {
      if (hosted.world !== null) throw new Error('a world request is hosted once');
      const answer = {
        boot,
        options,
        ...(initialSaveFingerprint === undefined ? {} : { initialSaveFingerprint }),
      };
      const message: ToNetWorker<MapWorkerBoot> = { kind: 'worldInputs', requestId, world: answer };
      const world = this.worlds.host(requestId, message, options).then((session) => {
        // The worker posts the adopted world's facts before its session's `ready`.
        const worldId = this.client.worldId;
        if (worldId === null) throw new WorldNotAdoptedError();
        return { worldId, session };
      });
      hosted.world = world;
      return world.then(({ session }) => session);
    };
    try {
      if (request.kind === 'openWorld') await port.open(request.session, request.snapshotTick, host);
      else await port.restore(request.session, request.header, host);
      if (hosted.world === null) {
        this.post({ kind: 'worldInputs', requestId, world: null });
        return;
      }
      const world = await hosted.world;
      if (!this.disposed && this.workerError === null) this.onWorld(world);
    } catch (error) {
      // Before its inputs cross, the worker's client reports the failure as its own; after, the
      // worker built the world and only this side knows it cannot be shown.
      if (hosted.world === null) this.post({ kind: 'worldFailed', requestId, error: wireError(error) });
      else if (!(error instanceof WorldNotAdoptedError)) {
        diag.warn('net', 'world failed', { error: errorText(error) });
        this.emit({ kind: 'failure', what: request.kind === 'openWorld' ? 'open' : 'restore', error });
      }
    }
  }

  /** The worker answers each method with its own shape; the wire union is narrowed here, once. */
  private request<R extends RelayRequest>(request: R): Promise<RelayAnswerFor<R>> {
    if (this.disposed) return Promise.reject(new Error(CLOSED_MESSAGE));
    if (this.workerError !== null) return Promise.reject(this.workerError);
    const id = this.nextRequestId++;
    return new Promise((resolve, reject) => {
      this.answers.set(id, { resolve: (value) => resolve(value as RelayAnswerFor<R>), reject });
      this.post({ kind: 'request', id, request });
    });
  }

  private rejectAnswers(error: Error): void {
    for (const pending of this.answers.values()) pending.reject(error);
    this.answers.clear();
  }

  private workerFailed(error: Error): void {
    if (this.workerError !== null) return;
    this.stopWorker(error);
    this.emit({ kind: 'failure', what: 'worker', error });
  }

  private stopWorker(error: Error): void {
    if (this.workerError !== null) return;
    this.workerError = error;
    this.link = 'closed';
    if (this.lastLink?.state !== 'closed') this.lastLink = { state: 'closed', atMs: performance.now() };
    if (this.leaveTimer !== null) clearTimeout(this.leaveTimer);
    this.leaveTimer = null;
    this.releasePlace();
    this.releaseSeat();
    this.resolveWorldPort(REFUSING_PORT);
    this.worlds.fail(error);
    this.rejectAnswers(error);
    this.port.close();
  }

  private emit(event: ConnectionEvent): void {
    if (!this.disposed) for (const listener of this.listeners) listener(event);
  }
}
