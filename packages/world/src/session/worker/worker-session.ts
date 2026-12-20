import type { SessionDriver } from '@open-northland/lockstep';
import { type DiagEntry, diag, relayWorkerLog } from '@open-northland/platform/log';
import {
  type AssistantArmorOrder,
  components,
  type EntitySnapshot,
  type ExportSaveOptions,
  FOG_MODE,
  type FogView,
  fogViewOfMask,
  type MatchRulesView,
  type SaveGame,
  type SimEvent,
  SnapshotMirror,
} from '@open-northland/sim';
import { diagCadenceAt } from '../../diag/session.js';
import {
  HEARTBEAT_INTERVAL_MS,
  type StallReports,
  StallWatch,
  WORKER_STALL_TIMEOUT_MS,
} from '../../diag/stall-watch.js';
import type { SystemProfileRow } from '../../diag/system-profile.js';
import type { OffThreadTickCost, SessionHost, StateHash, SystemSpanSink, TickDiagnostics } from '../host.js';
import type { SaveFile } from '../save-files/codec.js';
import type { ReplayCaptureFile, ReplayCaptureOptions } from '../save-files/replay.js';
import { MirrorTruthWatch } from './mirror-truth-watch.js';
import type { SessionPort } from './port.js';
import {
  type AssistantFacts,
  errorFromWire,
  type FogUpdate,
  type FromWorker,
  fogGroupKey,
  type HostRequestName,
  type HostRequests,
  type TickBatch,
  type ToWorker,
  type WorkerCall,
  type WorkerReady,
  type WorkerSessionOptions,
  type WorldFacts,
} from './protocol.js';
import { ArrivalAlpha } from './render-alpha.js';

/** The runtime's side of a session whose sim runs in a worker. */
export interface WorkerSession<E> {
  readonly host: SessionHost;
  readonly driver: SessionDriver;
  /** What the world's builder handed over beside the sim. */
  readonly extras: E;
  readonly matchRules: MatchRulesView;
  readonly seed: number;
  readonly boot: WorkerBootCost;
  /** What the ticks the driver's last `advance` delivered cost. */
  offThreadTickCost(): OffThreadTickCost;
  /** The driver's capture as file bytes, serialized and compressed on the worker. */
  captureSaveFile(options: ExportSaveOptions): Promise<SaveFile>;
  /** The session's replay as file bytes, assembled and compressed on the worker; null while no tick has
   *  run since the session's start, and rejects when the session keeps no replay. */
  captureReplayFile(options: ReplayCaptureOptions): Promise<ReplayCaptureFile | null>;
  /** The worker's own diag ring as it stands; never settles once the session is disposed. */
  workerLog(): Promise<readonly DiagEntry[]>;
  /** Make the worker throw an uncaught error, as the `crash-worker` drill asks. */
  crashDrill(): void;
  /** Stop the worker; answers still pending never land, save captures fail. Idempotent. */
  dispose(): void;
}

/** Milliseconds of the boot handover. */
export interface WorkerBootCost {
  /** This thread's structured clone of the boot message. */
  readonly postMs: number;
  /** The worker's world build. */
  readonly buildMs: number;
  /** This thread's deserialization of the ready message, the world's first delta included. */
  readonly readyReceiveMs: number;
  /** From the post to the first delta applied. */
  readonly totalMs: number;
}

/** What a session tells the app of its worker: a silence, and an error the worker raised. */
export interface WorkerReports extends StallReports {
  /** The worker posted an uncaught error or rejection, or a tick threw there. A `fatal` fault's error
   *  is the one the session then fails with. */
  faulted(error: Error, source: string | undefined, fatal: boolean): void;
  /** A playback diverged from its recording at its last tick; absent, the mismatch stays in the log. */
  replayMismatch?(mismatch: {
    readonly tick: number;
    readonly expected: string;
    readonly actual: string;
  }): void;
}

export interface WorkerSessionTimings {
  readonly heartbeatMs?: number;
  readonly stallTimeoutMs?: number;
}

type Queued =
  | {
      readonly kind: 'ticks';
      readonly batch: TickBatch;
      readonly receiveMs: number;
      readonly arrivedMs: number;
    }
  | { readonly kind: 'fog'; readonly updates: readonly FogUpdate[] };

interface PendingCall {
  resolve(answer: { readonly value: unknown; readonly tick: number }): void;
  reject(error: Error): void;
  /** Rejected rather than dropped on dispose: a save flow that must end in an outcome. */
  readonly endsOnDispose: boolean;
}

/** Why a save capture still pending when the session was disposed failed. */
export const DISPOSED_SESSION_MESSAGE = 'The session ended before it answered';

interface TickWaiter {
  readonly tick: number;
  resolve(): void;
}

const NO_EVENTS: readonly SimEvent[] = [];

/** What a session needs of its port once the caller routes the worker's messages to it. */
export type SessionOutlet = Pick<SessionPort, 'post' | 'close'>;

/** A session the worker is about to build, over a port whose listener the caller owns. */
export interface WorkerSessionOpening<E> {
  /** The worker's messages for this session, routed here from before {@link postBoot} on. */
  receive(message: FromWorker<E>, receiveMs: number): void;
  /** The worker failed: `ready` rejects, or the running session's next `advance` throws. */
  fail(error: Error): void;
  /** Post the message that makes the worker build the world; the boot's cost counts from here. */
  postBoot(message: unknown): void;
  /** Resolves once the worker posts `ready`; rejects when it cannot build the world. */
  readonly ready: Promise<WorkerSession<E>>;
}

/**
 * The runtime's side of one session served on `port`. The driver's `advance` delivers what the worker
 * stepped: it applies every queued batch to the mirror and runs the per-tick callback once per tick
 * record the batch carries, with that tick's events behind `tickEvents()`, then acknowledges the
 * batches with the frame's interval, which sets how far past the drawn tick the worker may step.
 */
export function sessionOverPort<E>(
  port: SessionOutlet,
  options: WorkerSessionOptions,
  reports: WorkerReports,
  timings: WorkerSessionTimings = {},
): WorkerSessionOpening<E> {
  let client: WorkerClient<E> | null = null;
  let settle: { resolve(session: WorkerSession<E>): void; reject(error: Error): void } | null = null;
  const ready = new Promise<WorkerSession<E>>((resolve, reject) => {
    settle = { resolve, reject };
  });
  let startMs = 0;
  let postMs = 0;
  const refuse = (error: Error): void => {
    port.close();
    settle?.reject(error);
    settle = null;
  };
  return {
    ready,
    postBoot: (message) => {
      startMs = performance.now();
      port.post(message);
      postMs = performance.now() - startMs;
    },
    fail: (error) => {
      if (client !== null) client.fail(error);
      else refuse(error);
    },
    receive: (message, receiveMs) => {
      if (message.kind === 'fault') {
        const error = errorFromWire(message.fault.error);
        reports.faulted(error, message.fault.source, message.fault.fatal);
        if (!message.fault.fatal) return;
        if (client !== null) client.fail(error);
        else refuse(error);
        return;
      }
      if (client !== null) {
        client.receive(message, receiveMs);
        return;
      }
      if (message.kind === 'bootFailed') {
        relayWorkerLog(message.log);
        refuse(errorFromWire(message.error));
      } else if (message.kind === 'ready') {
        relayWorkerLog(message.ready.log);
        client = new WorkerClient(port, message.ready, options, reports, timings);
        const bootCost = {
          postMs,
          buildMs: message.ready.buildMs,
          readyReceiveMs: receiveMs,
          totalMs: performance.now() - startMs,
        };
        settle?.resolve(client.session(bootCost));
        settle = null;
      }
    },
  };
}

/** Boot a session in the worker behind `port`, the port's only session, and resolve once its world
 *  stands; see {@link sessionOverPort}. */
export function startWorkerSession<B, E>(
  port: SessionPort,
  boot: B,
  options: WorkerSessionOptions,
  reports: WorkerReports,
  timings: WorkerSessionTimings = {},
): Promise<WorkerSession<E>> {
  const opening = sessionOverPort<E>(port, options, reports, timings);
  port.listenFailure((error) => opening.fail(error));
  port.listen((data, receiveMs) => opening.receive(data as FromWorker<E>, receiveMs));
  const message: ToWorker<B> = { kind: 'boot', boot, options };
  opening.postBoot(message);
  return opening.ready;
}

class WorkerClient<E> {
  private readonly mirror = new SnapshotMirror();
  /** Present when the session takes diagnostics. */
  private readonly truth: MirrorTruthWatch | null;
  private readonly queue: Queued[] = [];
  private readonly calls = new Map<number, PendingCall>();
  private readonly waiters: TickWaiter[] = [];
  private readonly alpha: ArrivalAlpha;
  private readonly watch: StallWatch;
  private readonly heartbeat: ReturnType<typeof setInterval>;
  /** Adds to a worker clock reading to place it on this thread's clock. */
  private readonly workerClockOffsetMs: number;
  private nextCallId = 0;
  private tick: number;
  private events: readonly SimEvent[] = NO_EVENTS;
  private diagnostics: TickDiagnostics | null = null;
  private departed: readonly EntitySnapshot[] = [];
  private facts: WorldFacts;
  /** Every asked seat group's fog by its {@link fogGroupKey}, as last received; absent until the
   *  group's first answer lands. */
  private readonly fogs = new Map<string, FogView | null>();
  /** The seat groups the worker was asked to post, by key. */
  private readonly fogGroups = new Map<string, readonly number[]>();
  /** Each asked seat list's key by the list's identity, so a viewer asking with one array costs no join. */
  private readonly fogKeys = new WeakMap<readonly number[], string>();
  /** Each seat's one-seat group, so a seat's own fog is asked with one array. */
  private readonly seatGroups = new Map<number, readonly number[]>();
  private paused: boolean;
  private speed: number;
  private droppedTicks = 0;
  private lastCost: OffThreadTickCost = { simMs: 0, receiveMs: 0, batches: 0, leadTicks: 0 };
  /** The newest batch's {@link TickBatch.leadTicks}. */
  private leadTicks = 0;
  /** A tick error the worker posted, or its own failure; `advance` rethrows it. */
  private failure: Error | null = null;
  private started = false;
  private spans: SystemSpanSink | null = null;
  private disposed = false;

  constructor(
    private readonly port: SessionOutlet,
    private readonly ready: WorkerReady<E>,
    options: WorkerSessionOptions,
    private readonly reports: WorkerReports,
    timings: WorkerSessionTimings,
  ) {
    this.mirror.apply(ready.delta);
    this.truth = options.diagnostics ? new MirrorTruthWatch(this.mirror) : null;
    this.truth?.applied(ready.delta);
    this.tick = ready.delta.tick;
    this.facts = ready.facts;
    if (options.fogSeat !== null) {
      const key = fogGroupKey([options.fogSeat]);
      this.fogGroups.set(key, [options.fogSeat]);
      this.fogs.set(key, ready.fog === null ? null : fogViewOfMask(ready.fog));
    }
    this.paused = options.paused;
    this.speed = options.speed;
    this.alpha = new ArrivalAlpha(options.speed, options.paused);
    this.workerClockOffsetMs = ready.timeOrigin - performance.timeOrigin;
    const heartbeatMs = timings.heartbeatMs ?? HEARTBEAT_INTERVAL_MS;
    this.watch = new StallWatch(
      reports,
      timings.stallTimeoutMs ?? WORKER_STALL_TIMEOUT_MS,
      heartbeatMs,
      performance.now(),
    );
    this.heartbeat = setInterval(() => {
      this.post({ kind: 'ping' });
      this.watch.check(performance.now());
    }, heartbeatMs);
  }

  receive(message: FromWorker<E>, receiveMs: number): void {
    if (this.disposed) return;
    const nowMs = performance.now();
    this.watch.heard(nowMs);
    switch (message.kind) {
      case 'ticks':
        this.queue.push({ kind: 'ticks', batch: message.batch, receiveMs, arrivedMs: nowMs });
        return;
      case 'fog':
        this.queue.push({ kind: 'fog', updates: message.updates });
        return;
      case 'reply': {
        const call = this.calls.get(message.id);
        this.calls.delete(message.id);
        if (message.ok) call?.resolve({ value: message.value, tick: message.tick });
        else call?.reject(errorFromWire(message.error));
        return;
      }
      case 'tickError': {
        diag.error('session', `worker tick ${message.tick} threw; the view keeps an earlier whole tick`);
        const error = errorFromWire(message.error);
        this.reports.faulted(error, undefined, true);
        this.fail(error);
        return;
      }
      case 'replayMismatch':
        this.reports.replayMismatch?.(message);
        return;
      case 'ready':
      case 'bootFailed':
      case 'fault':
      case 'pong':
        return;
    }
  }

  session(boot: WorkerBootCost): WorkerSession<E> {
    return {
      host: this.host(),
      driver: this.driver(),
      extras: this.ready.extras,
      matchRules: this.ready.matchRules,
      seed: this.ready.seed,
      boot,
      offThreadTickCost: () => this.lastCost,
      captureSaveFile: (options) =>
        this.call({ method: 'captureSaveFile', options }, true).then(({ value }) => value as SaveFile),
      captureReplayFile: (options) =>
        this.call({ method: 'captureReplay', options }, true).then(
          ({ value }) => value as ReplayCaptureFile | null,
        ),
      workerLog: () => this.call({ method: 'diagLog' }).then(({ value }) => value as readonly DiagEntry[]),
      crashDrill: () => void this.call({ method: 'crashDrill' }).catch(() => undefined),
      dispose: () => this.dispose(),
    };
  }

  /** The worker cannot go on: the next frame's `advance` throws, where the crash capture sees it, and
   *  every pending ask ends now, so a boot awaiting one does not wait forever. */
  fail(error: Error): void {
    this.failure ??= error;
    this.release(error);
  }

  private post(message: ToWorker<unknown>): void {
    if (!this.disposed) this.port.post(message);
  }

  /** Deliver the queued batches; see {@link sessionOverPort}. Then rethrows a failure: a tick error
   *  after the ticks before it, where the inline driver's step would have thrown. */
  private advance(frameMs: number, onTick?: () => void): number {
    if (!this.started) {
      this.started = true;
      this.post({ kind: 'start' });
    }
    let delivered = 0;
    let simMs = 0;
    let receiveMs = 0;
    const departed: EntitySnapshot[] = [];
    // The worker keeps one batch in flight, spanning every tick it stepped meanwhile.
    for (let item = this.queue.shift(); item !== undefined; item = this.queue.shift()) {
      if (item.kind === 'fog') {
        this.setFog(item.updates);
        continue;
      }
      const { batch } = item;
      const applyStartMs = performance.now();
      this.mirror.apply(batch.delta);
      departed.push(...this.mirror.departed);
      if (Object.keys(batch.facts).length > 0) this.facts = { ...this.facts, ...batch.facts };
      this.setFog(batch.fog);
      this.droppedTicks = batch.droppedTicks;
      receiveMs += item.receiveMs + (performance.now() - applyStartMs);
      // Outside the receive figure, which reads the runtime's own cost of taking a batch in.
      this.truth?.applied(batch.delta);
      if (batch.spans !== null) this.emitSpans(batch.spans);
      this.leadTicks = batch.leadTicks;
      for (const record of batch.ticks) {
        this.tick = record.tick;
        this.events = record.events;
        this.diagnostics = record.diagnostics;
        simMs += record.simMs;
        onTick?.();
      }
      if (
        this.truth !== null &&
        batch.ticks.some((record) => diagCadenceAt(record.tick)?.invariants === true)
      ) {
        this.truth.checkIndexes(batch.delta.tick);
      }
      this.alpha.arrived(item.arrivedMs);
      delivered++;
    }
    this.tick = this.mirror.tick ?? this.tick;
    this.lastCost = { simMs, receiveMs, batches: delivered, leadTicks: this.leadTicks };
    if (delivered > 0) {
      this.departed = departed;
      this.post({ kind: 'delivered', messages: delivered, frameMs });
      this.settleWaiters();
    }
    if (this.failure !== null) throw this.failure;
    return this.alpha.at(performance.now());
  }

  private seatFog(player: number): FogView | null {
    let group = this.seatGroups.get(player);
    if (group === undefined) {
      group = [player];
      this.seatGroups.set(player, group);
    }
    return this.fogOf(group);
  }

  /** The group's fog as last received; null also while its first answer is on the way, after which
   *  the worker posts the group whenever it changes. */
  private fogOf(players: readonly number[]): FogView | null {
    let key = this.fogKeys.get(players);
    if (key === undefined) {
      key = fogGroupKey(players);
      this.fogKeys.set(players, key);
    }
    const view = this.fogs.get(key);
    if (view !== undefined) return view;
    if (!this.fogGroups.has(key)) {
      this.fogGroups.set(key, [...players]);
      this.post({ kind: 'fogGroups', groups: [...this.fogGroups.values()] });
    }
    return null;
  }

  private setFog(updates: readonly FogUpdate[]): void {
    for (const { group, fog } of updates) this.fogs.set(group, fog === null ? null : fogViewOfMask(fog));
  }

  private emitSpans(spans: TickBatch['spans']): void {
    const sink = this.spans;
    if (sink === null || spans === null) return;
    const offset = this.workerClockOffsetMs;
    for (const span of spans) sink(span.system, span.startMs + offset, span.endMs + offset);
  }

  private call(
    call: WorkerCall,
    endsOnDispose = false,
  ): Promise<{ readonly value: unknown; readonly tick: number }> {
    return new Promise((resolve, reject) => {
      if (this.disposed) {
        if (endsOnDispose) reject(new Error(DISPOSED_SESSION_MESSAGE));
        return;
      }
      const id = this.nextCallId++;
      this.calls.set(id, { resolve, reject, endsOnDispose });
      this.post({ kind: 'call', id, call });
    });
  }

  private ask<K extends HostRequestName>(
    name: K,
    args: Parameters<HostRequests[K]>,
  ): ReturnType<HostRequests[K]> {
    // The worker answers the same member over its sim, so the value is that member's answer.
    return this.call({ method: 'host', name, args }).then(({ value }) => value) as ReturnType<
      HostRequests[K]
    >;
  }

  /** Resolves once the ticks the worker stood at after `call` are delivered. After a failure none
   *  will be, so it rejects with that failure; the reads that need no delivery still answer. */
  private untilStepped(call: WorkerCall): Promise<void> {
    if (this.failure !== null) return Promise.reject(this.failure);
    return this.call(call).then(({ tick }) => this.untilDelivered(tick));
  }

  /** Resolves once the delivered tick reaches `tick`. */
  private untilDelivered(tick: number): Promise<void> {
    if (this.tick >= tick) return Promise.resolve();
    return new Promise((resolve) => this.waiters.push({ tick, resolve }));
  }

  private settleWaiters(): void {
    for (let i = this.waiters.length - 1; i >= 0; i--) {
      const waiter = this.waiters[i];
      if (waiter === undefined || waiter.tick > this.tick) continue;
      this.waiters.splice(i, 1);
      waiter.resolve();
    }
  }

  /** A read still pending never lands: its asker belongs to the view being torn down, and a
   *  rejection there would read as a crash. A save capture fails instead, which its flow reports. */
  private dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.port.close();
    this.release(null);
  }

  /** Stop the heartbeat and drop the pending asks: with an `error` the calls reject with it and the
   *  waiters resolve, without one only the calls that end on dispose settle. */
  private release(error: Error | null): void {
    clearInterval(this.heartbeat);
    const calls = [...this.calls.values()];
    const waiters = this.waiters.splice(0);
    this.calls.clear();
    if (error === null) {
      for (const call of calls) if (call.endsOnDispose) call.reject(new Error(DISPOSED_SESSION_MESSAGE));
      return;
    }
    for (const call of calls) call.reject(error);
    for (const waiter of waiters) waiter.resolve();
  }

  private host(): SessionHost {
    const client = this;
    const ready = this.ready;
    const facts = (): WorldFacts => this.facts;
    return {
      content: ready.content,
      mapFingerprint: ready.mapFingerprint,
      landscapeTypes: ready.landscapeTypes,
      missions: ready.missions,
      mapAiScript: ready.mapAiScript,

      get tick() {
        return client.tick;
      },
      snapshot: () => this.mirror.snapshot(),
      departed: () => this.departed,
      fogView: (player) => this.seatFog(player),
      sharedFogView: (players) => this.fogOf(players),
      constructionPlots: () => facts().constructionPlots,
      placementBlockerVersion: () => facts().placementBlockerVersion,
      shipWaterVersion: () => facts().shipWaterVersion,
      signpostReachVersion: () => facts().signpostReachVersion,
      signpostReach: (...args) => this.ask('signpostReach', args),
      signpostBlockerVersion: () => facts().signpostBlockerVersion,
      palisadeLayoutVersion: () => facts().palisadeLayoutVersion,
      roadSitePlacementVersion: () => facts().roadSitePlacementVersion,
      diplomacyStance: (from, to) => {
        const at = seatIndex(from, to);
        return at === null ? UNSET_STANCE : (facts().stances[at] ?? UNSET_STANCE);
      },
      hasMetPlayer: (viewer, other) => {
        const at = seatIndex(viewer, other);
        // Outside the table the sim's own rule: a player knows itself, and fog off shows everyone.
        if (at === null) return viewer === other || facts().fogMode === FOG_MODE.OFF;
        return facts().met[at] ?? false;
      },
      assistantCounters: (player) => assistantFacts(facts(), player).counters,
      assistantGrants: (player) => assistantFacts(facts(), player).grants,
      assistantWeaponVetoes: (player) => assistantFacts(facts(), player).weaponVetoes,
      assistantWithheldGrants: (player) => assistantFacts(facts(), player).withheldGrants,
      assistantArmorOrder: (player, intent) => assistantFacts(facts(), player).armorOrders[intent],
      assistantWeaponOrder: (player, intent) => assistantFacts(facts(), player).weaponOrders[intent],
      assistantPostsGraduates: (player) => assistantFacts(facts(), player).postsGraduates,
      assistantMovesFlags: (player) => assistantFacts(facts(), player).movesFlags,
      assistantUpgradesTools: (player) => assistantFacts(facts(), player).upgradesTools,
      assistantFoundsFamilies: (player) => assistantFacts(facts(), player).foundsFamilies,
      needsEnabled: () => facts().needsEnabled,
      fogMode: () => facts().fogMode,
      matchOutcome: (player) => facts().matchOutcomes[player] ?? 'undecided',
      seatOrdersRefused: (seat) => facts().ordersRefused[seat] ?? false,
      matchRanking: () => facts().matchRanking,
      missionStatus: () => facts().missionStatus,

      tickEvents: () => this.events,
      tickDiagnostics: () =>
        this.diagnostics === null
          ? Promise.reject(new Error(`the session took no diagnostics at tick ${this.tick}`))
          : Promise.resolve(this.diagnostics),
      hashState: () => this.call({ method: 'hashState' }).then(({ value }) => value as StateHash),

      placementProbe: (...args) => this.ask('placementProbe', args),
      shipWaterProbe: (...args) => this.ask('shipWaterProbe', args),
      formationSlots: (...args) => this.ask('formationSlots', args),
      signpostProbe: (...args) => this.ask('signpostProbe', args),
      palisadeProbe: (...args) => this.ask('palisadeProbe', args),
      roadSiteProbe: (...args) => this.ask('roadSiteProbe', args),
      palisadeGateProbe: (...args) => this.ask('palisadeGateProbe', args),
      palisadeGateSites: (...args) => this.ask('palisadeGateSites', args),
      ownPalisadeNodes: (...args) => this.ask('ownPalisadeNodes', args),
      mooringProbe: (...args) => this.ask('mooringProbe', args),
      unlockStatus: (...args) => this.ask('unlockStatus', args),
      buildTribes: (...args) => this.ask('buildTribes', args),
      canChooseJob: (...args) => this.ask('canChooseJob', args),
      hasEarnedGood: (...args) => this.ask('hasEarnedGood', args),
      equipPickList: (...args) => this.ask('equipPickList', args),
      equipPicksForSelection: (...args) => this.ask('equipPicksForSelection', args),
      standsTo: (...args) => this.ask('standsTo', args),
      computerApprentices: (...args) => this.ask('computerApprentices', args),
      computerIntel: (...args) => this.ask('computerIntel', args),
      canUnloadPeople: (...args) => this.ask('canUnloadPeople', args),
      workStatus: (...args) => this.ask('workStatus', args),
      constructionSupply: (...args) => this.ask('constructionSupply', args),
      papers: (...args) => this.ask('papers', args),
      diplomacyLocked: (...args) => this.ask('diplomacyLocked', args),
      goodsTradedWith: (...args) => this.ask('goodsTradedWith', args),
      openTributes: (...args) => this.ask('openTributes', args),
      shownButtons: (...args) => this.ask('shownButtons', args),
      openQuestions: (...args) => this.ask('openQuestions', args),
      tradeOffersOf: (...args) => this.ask('tradeOffersOf', args),
      tradeOffersAt: (...args) => this.ask('tradeOffersAt', args),
      traderView: (...args) => this.ask('traderView', args),
      tradeHousesAttachableBy: (...args) => this.ask('tradeHousesAttachableBy', args),
      tradeShipsPinnableBy: (...args) => this.ask('tradeShipsPinnableBy', args),
      vehiclesAttachableBy: (...args) => this.ask('vehiclesAttachableBy', args),
      missionBriefingHistory: (...args) => this.ask('missionBriefingHistory', args),
      missionBriefingPage: (...args) => this.ask('missionBriefingPage', args),
      missionHuman: (...args) => this.ask('missionHuman', args),
      missionCentre: (...args) => this.ask('missionCentre', args),
      missionPresentation: (...args) => this.ask('missionPresentation', args),
      infoLines: (...args) => this.ask('infoLines', args),
      matchGoalProgress: (...args) => this.ask('matchGoalProgress', args),
      playerLedger: (...args) => this.ask('playerLedger', args),
      playerHistory: (...args) => this.ask('playerHistory', args),
      playerDeathLog: (...args) => this.ask('playerDeathLog', args),
      playerCombat: (...args) => this.ask('playerCombat', args),
      playerScore: (...args) => this.ask('playerScore', args),
      playerBuildings: (...args) => this.ask('playerBuildings', args),
      landscapeEdits: (...args) => this.ask('landscapeEdits', args),
      exportSave: (...args) => this.ask('exportSave', args),
      commandLog: (...args) => this.ask('commandLog', args),

      installInstruments: ({ profile, spans }) => {
        this.spans = spans;
        this.post({ kind: 'instruments', profile, spans: spans !== null });
        if (!profile) return null;
        return {
          rows: () =>
            this.call({ method: 'profileRows' }).then(({ value }) => value as readonly SystemProfileRow[]),
          reset: () => this.post({ kind: 'profileReset' }),
        };
      },
      run: (ticks) => this.untilStepped({ method: 'run', ticks }),
      settled: () => this.untilStepped({ method: 'settle' }),
    };
  }

  private driver(): SessionDriver {
    const client = this;
    return {
      get paused() {
        return client.paused;
      },
      get speed() {
        return client.speed;
      },
      get droppedTicks() {
        return client.droppedTicks;
      },
      maxStepsPerFrame: this.ready.maxStepsPerFrame,
      setPaused: (paused) => {
        if (paused === this.paused) return;
        this.paused = paused;
        this.alpha.setPaused(paused, performance.now());
        this.post({ kind: 'pause', paused });
      },
      setSpeed: (speed) => {
        if (!Number.isFinite(speed) || speed <= 0) {
          throw new Error(`session speed must be a positive number, got ${speed}`);
        }
        this.speed = speed;
        this.alpha.setSpeed(speed, performance.now());
        this.post({ kind: 'speed', speed });
      },
      advance: (elapsedMs, onTick) => this.advance(elapsedMs, onTick),
      submit: (envelope) => this.post({ kind: 'submit', envelope }),
      captureSave: (options: ExportSaveOptions = {}) =>
        this.call({ method: 'captureSave', options }).then(({ value }) => value as SaveGame),
    };
  }
}

/** A pair never set, or naming no seat, reads `enemy` in the sim. */
const UNSET_STANCE = 'enemy';

/** The seat pair's place in a facts table, or null for a pair outside it. */
function seatIndex(row: number, column: number): number | null {
  const seats = components.MAX_PLAYERS;
  const inTable = (seat: number) => Number.isInteger(seat) && seat >= 0 && seat < seats;
  return inTable(row) && inTable(column) ? row * seats + column : null;
}

/** Before the first facts land the weapon and armor goods are unknown: no gear line to show. */
const NO_ARMOR: AssistantArmorOrder = { order: [], off: [] };

function assistantFacts(facts: WorldFacts, player: number): AssistantFacts {
  return (
    facts.assistants[player] ?? {
      counters: components.defaultAssistantCounters(),
      grants: [],
      weaponVetoes: [],
      withheldGrants: { civilians: [], workers: [], soldiers: [] },
      weaponOrders: { trainSword: [], trainSpear: [], trainBow: [] },
      armorOrders: { trainSword: NO_ARMOR, trainSpear: NO_ARMOR, trainBow: NO_ARMOR },
      postsGraduates: false,
      movesFlags: false,
      upgradesTools: false,
      foundsFamilies: false,
    }
  );
}
