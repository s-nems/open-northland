/// <reference types="vite/client" />

import type { GameSession, SessionDriver } from '@open-northland/lockstep';
import { decodeSnapshot } from '@open-northland/net-client';
import { diag } from '@open-northland/platform/log';
import {
  cloneEvents,
  MS_PER_TICK,
  type SimEvent,
  type Simulation,
  SnapshotDeltaStream,
  serializeSaveGame,
  TICKS_PER_SECOND,
} from '@open-northland/sim';
import { diagCadenceAt } from '../../diag/session.js';
import { profiledInstrument, SystemProfile } from '../../diag/system-profile.js';
import type { BuiltWorld } from '../../game/world/setup.js';
import { stopsClockForHandover } from '../handover-stop.js';
import type { SessionHost } from '../host.js';
import { inlineSessionHost } from '../inline-host.js';
import { compressSaveText, type SaveFile, saveFileOfDetached } from '../save-files/codec.js';
import { type ReplayCaptureFile, replayDocumentTextOf } from '../save-files/replay.js';
import { changedFacts, WorldFactsReader } from './facts.js';
import { FogGroups } from './fog-posts.js';
import type { SessionPort } from './port.js';
import {
  type FogUpdate,
  type FromWorker,
  isHostRequest,
  type SystemSpan,
  type TickBatch,
  type TickRecord,
  type ToWorker,
  type WorkerCall,
  type WorkerSessionOptions,
  type WorldFacts,
  wireError,
} from './protocol.js';
import { TickOutbox } from './tick-outbox.js';

/** Stepping outside the session clock, which only a session that is its own authority can do. */
export interface OffClockRun {
  /** Step the next tick, paused or not, with the commands the session holds for it. */
  step(): void;
}

/** What a world builder hands the worker: the world, the driver that clocks it, and `run` where the
 *  session may step outside that clock. */
export interface HostedBuild<E> extends BuiltWorld<E> {
  readonly driver: SessionDriver;
  readonly run?: OffClockRun;
  /** Another authority runs the clock. The driver may step nothing while it waits for that
   *  authority's frames, and its session then polls at {@link IDLE_POLL_TICKS} until `wake`; a runtime
   *  that stopped drawing does not stop the session, which holds the ticks for its return. The driver
   *  skips none of the authority's frames, so time the clock writes off is not counted as dropped. */
  readonly awaitsFrames?: boolean;
  /** Where a driver that reports its own load learns the tick costs its `advance` does not see. */
  readonly costs?: TickCostSink;
  /** How many times its speed the driver plays at on its next advance, as a relayed client slower
   *  while the room is governed and faster while it drains held frames; 1 when unset. The clock wakes
   *  and feeds by it. The lead grows with a faster pace while the runtime draws at least every
   *  {@link MAX_LEAD_FRAME_MS}, so a backlog drains at the driver's pace, and keeps to the speed
   *  otherwise: what a slower runtime takes in per frame then holds the clock back. */
  readonly timeScale?: () => number;
  /** Whether the driver trails another authority's clock by more than that authority's lag, as after
   *  a join or a reconnect: the ticks it steps meanwhile are past, and leave out what shows only the
   *  moment it happens. */
  readonly trailing?: () => boolean;
  /** Where a replay capture reads this session's start; absent, the session keeps no replay. */
  readonly replaySource?: ReplaySource;
  /** What a playback checks at its recording's last tick; absent, the session steps nothing
   *  recorded. */
  readonly replayEnd?: ReplayEnd;
}

/** The last tick a playback runs and the state hash its recording took there. */
export interface ReplayEnd {
  readonly endTick: number;
  readonly stateHash: string;
}

/** The tick costs a session's driver cannot measure itself. */
export interface TickCostSink {
  /** Worker time spent on stepped ticks outside the driver's `advance`: taking and posting a batch. */
  charge(ms: number): void;
  /** The wall time a tick costs the runtime, per frame that delivered `ticks`: the frame interval over
   *  the most ticks one frame takes in on average. */
  drawn(ms: number, ticks: number): void;
}

export type WorldBuilder<B, E> = (boot: B, options: WorkerSessionOptions) => HostedBuild<E>;

/** Where a replay capture reads the session's start: the world identity it was assembled from, the
 *  tick the build stands at, and the save it restored, if any. Set by the world builder; a session
 *  without one keeps no replay, for its input is not its own command log. */
export interface ReplaySource {
  readonly descriptor: GameSession;
  readonly fromTick: number;
  /** The restore save as plain text, for a world the boot stood up itself. */
  readonly initialSaveText: string | null;
  /** The relay snapshot as the compressed bytes it arrived in, for a restored relayed world; the
   *  capture decodes it, so a serialization of it is never held for the session. */
  readonly initialSaveSnapshot?: string | null;
  /** The fingerprint the room knew its map by; null for a session no room played. */
  readonly roomMapFingerprint: string | null;
}

/** The runtime's frames a worker may step past the delivered tick: a batch posted on one
 *  frame's acknowledgement is drawn on the next, so the worker steps one frame ahead of the batch in
 *  flight. */
const LEAD_FRAMES = 2;

/** Wall time on top of the lead's frames, so a frame late by a garbage collection costs no ticks. */
const LEAD_GRACE_MS = 50;

/** The longest frame the lead grows with. Past it the clock slows with the frame rate, as the inline
 *  driver's per-frame step cap slows it. */
const MAX_LEAD_FRAME_MS = 250;

/** Whole ticks on top of the lead's time: the batch in flight holds at least one, and a slow speed's
 *  lead of under two would stop the clock behind it until the next delivery. */
const LEAD_SPARE_TICKS = 1;

/** The frame interval a worker assumes until the runtime reports its first. */
export const ASSUMED_FRAME_MS = 1000 / 60;

/** The ticks a worker may step past the runtime's delivered tick, at a session speed and the
 *  runtime's last frame interval. */
export function leadTickLimit(speed: number, frameMs: number): number {
  const leadMs = LEAD_FRAMES * Math.min(frameMs, MAX_LEAD_FRAME_MS) + LEAD_GRACE_MS;
  return Math.ceil((leadMs / 1000) * TICKS_PER_SECOND * speed) + LEAD_SPARE_TICKS;
}

/** The runtime's frames a batch may wait undelivered before the runtime counts as not drawing: a slow
 *  display still delivers within them and paces the clock, a hidden page delivers nothing. */
const STOPPED_AFTER_FRAMES = 4;

/** The least wait before a runtime counts as not drawing: long enough that a busy frame is no stop,
 *  short enough that a hidden page falls well inside the relay's second of lag. */
const MIN_STOPPED_AFTER_MS = 500;

/** Events that only sound or animate the moment they happen. A runtime that was not drawing gets the
 *  ticks it missed without them, rather than hearing and seeing all of them at once on its return. */
const MOMENTARY_EVENTS: ReadonlySet<SimEvent['kind']> = new Set([
  'atomicSound',
  'missionSound',
  'missionMusicOnce',
  'combatSwing',
  'projectileLaunched',
  'projectileMissed',
  'arrowBlocked',
  'groundBurst',
  'draughtDrunk',
]);

const outlastsMoment = (event: SimEvent): boolean => !MOMENTARY_EVENTS.has(event.kind);

/** Events that show a rule's moment: a film, and a briefing page opening by itself. A tick stepped
 *  behind the room carries neither, so a member who joins or returns is not shown the room's past; the
 *  page stays in the book's history, which the world holds. */
const ROOM_MOMENT_EVENTS: ReadonlySet<SimEvent['kind']> = new Set(['missionFilm', 'missionCutscene']);

const outlastsRoomMoment = (event: SimEvent): boolean => !ROOM_MOMENT_EVENTS.has(event.kind);

/** A waiting driver's poll period, in tick periods at the session speed. A frame's arrival wakes the
 *  session at once, so this only bounds how often a driver that holds no frame is asked again. */
export const IDLE_POLL_TICKS = 0.5;

/** Ticks `run` steps between yields, so heartbeats and deliveries are answered during a long run. */
const RUN_SLICE_TICKS = 10;

const NO_EVENTS: readonly SimEvent[] = [];

const yieldToMessages = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** Run `task` as a task of its own, behind the messages already received. A zero-delay timer would do
 *  the same, but browsers delay a chain of them by 4 ms each, which a sim stepping on at once pays per
 *  tick. Returns the cancel. */
function nextTask(task: () => void): () => void {
  let live = true;
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => {
    port1.close();
    if (live) task();
  };
  port2.postMessage(null);
  return () => {
    live = false;
  };
}

/** What a replaced session's pending answers reject with. */
export const REPLACED_SESSION_MESSAGE = 'the served world was replaced by a newly booted one';

/** What a `run` on a session whose tick threw rejects with: its world holds the failed tick's writes. */
export const BROKEN_SESSION_MESSAGE = 'the served world stopped at a tick that threw';

/** Serve sessions on `port`: build a world from each `boot` message and run it, a later boot replacing
 *  the session served until then. */
export function serveSession<B, E>(port: SessionPort, build: WorldBuilder<B, E>): void {
  let session: ServedSession<E> | null = null;
  const post = (message: FromWorker<E>, transfer?: readonly ArrayBuffer[]): void =>
    port.post(message, transfer);
  port.listen((data) => {
    const message = data as ToWorker<B>;
    if (message.kind === 'ping') {
      post({ kind: 'pong' });
      return;
    }
    if (message.kind === 'boot') {
      session?.replace();
      session = null;
      const startMs = performance.now();
      try {
        const built = build(message.boot, message.options);
        session = new ServedSession(post, built, message.options, performance.now() - startMs);
      } catch (err) {
        post({ kind: 'bootFailed', error: wireError(err), log: diag.entries() });
      }
      return;
    }
    session?.receive(message);
  });
}

export type Post<E> = (message: FromWorker<E>, transfer?: readonly ArrayBuffer[]) => void;

/** The worker's side of a running session: its sim, driver, clock and the batches it owes the runtime. */
export class ServedSession<E> {
  private readonly sim: Simulation;
  private readonly driver: SessionDriver;
  private readonly offClock: OffClockRun | undefined;
  private readonly awaitsFrames: boolean;
  private readonly costs: TickCostSink | undefined;
  private readonly timeScale: (() => number) | undefined;
  private readonly trailing: (() => boolean) | undefined;
  private readonly replaySource: ReplaySource | undefined;
  private readonly replayEnd: ReplayEnd | undefined;
  private replayHashChecked = false;
  private deltas: SnapshotDeltaStream;
  /** Answers the request-shaped reads as the inline host does, over this thread's sim. */
  private readonly answers: SessionHost;
  private readonly options: WorkerSessionOptions;
  private readonly outbox: TickOutbox;
  /** The runtime's last reported frame interval. */
  private frameMs = ASSUMED_FRAME_MS;
  /** Wall time the clock owes the driver and has not fed it yet. */
  private owedMs = 0;
  /** Session time the clock wrote off because the sim could not keep up with it. */
  private droppedMs = 0;
  /** The calls being answered; a replacement rejects them. */
  private readonly answering = new Set<number>();
  private readonly facts: WorldFactsReader;
  private lastFacts: WorldFacts;
  private readonly fogGroups: FogGroups;
  /** Cancels the pending wakeup; null while none is pending. */
  private cancelWakeup: (() => void) | null = null;
  /** The pending wakeup is a waiting driver's poll, which `wake` cuts short. */
  private polling = false;
  /** The pending wakeup is the moment an undelivered batch makes the runtime count as stopped, which a
   *  delivery cuts short. */
  private holdingForDisplay = false;
  /** Every tick stepped, for telling an advance that stepped none. */
  private steppedTicks = 0;
  /** The last tick the outbox holds a record of: a failure names the tick after it. */
  private recordedTick: number;
  /** Advances in a row that stepped no tick. */
  private idleAdvances = 0;
  private lastLoopMs = performance.now();
  private stepStartMs = 0;
  private started = false;
  private running = false;
  private broken = false;
  /** A later boot replaced this session: it steps and posts no more. */
  private replaced = false;
  private profile: SystemProfile | null = null;
  private spans: SystemSpan[] | null = null;

  constructor(
    private readonly postToRuntime: Post<E>,
    built: HostedBuild<E>,
    options: WorkerSessionOptions,
    buildMs: number,
  ) {
    const { sim, driver } = built;
    this.sim = sim;
    this.options = options;
    this.driver = driver;
    this.offClock = built.run;
    this.awaitsFrames = built.awaitsFrames === true;
    this.costs = built.costs;
    this.timeScale = built.timeScale;
    this.trailing = built.trailing;
    this.replaySource = built.replaySource;
    this.replayEnd = built.replayEnd;
    this.outbox = new TickOutbox({
      take: (records, leadTicks) => this.takeBatch(records, leadTicks),
      post: (batch) => this.post({ kind: 'ticks', batch }, fogTransfer(batch.fog)),
      limit: () => this.leadLimit(),
      stoppedAfterMs: () => this.stopWaitMs(),
      // A fresh stream opens with a rebuild, which carries the world the dropped ticks left.
      droppedHeld: () => {
        this.deltas.close();
        this.deltas = this.openDeltas();
      },
    });
    this.answers = inlineSessionHost(sim, { snapshots: 'live' });
    this.deltas = this.openDeltas();
    this.fogGroups = new FogGroups(sim);
    if (options.fogSeat !== null) this.fogGroups.track([[options.fogSeat]]);
    this.recordedTick = sim.tick;
    this.facts = new WorldFactsReader(sim);
    this.lastFacts = this.facts.read();
    const delta = this.deltas.next();
    if (delta === null) throw new Error('a fresh delta stream opens with a rebuild');
    const fog = this.fogGroups.changes()[0]?.fog ?? null;
    this.post({
      kind: 'ready',
      ready: {
        delta,
        facts: this.lastFacts,
        fog,
        content: sim.content,
        mapFingerprint: sim.mapFingerprint,
        landscapeTypes: this.answers.landscapeTypes,
        missions: sim.missions,
        mapAiScript: sim.mapAiScript ?? [],
        matchRules: sim.matchRules(),
        seed: sim.seed,
        maxStepsPerFrame: this.driver.maxStepsPerFrame,
        timeOrigin: performance.timeOrigin,
        buildMs,
        // The build's warnings land in this thread's ring, which no diagnostics report reads.
        log: diag.entries(),
        extras: built.extras,
      },
    });
  }

  private openDeltas(): SnapshotDeltaStream {
    const { sim } = this;
    // Without the events: each tick's record carries its own, so the stream's clone would be dropped.
    return new SnapshotDeltaStream(
      {
        world: sim.world,
        get tick() {
          return sim.tick;
        },
        events: { current: () => NO_EVENTS },
      },
      { digest: this.options.diagnostics },
    );
  }

  /** Stop for good: the clock halts, pending answers reject, and nothing more is posted. */
  replace(): void {
    for (const id of this.answering) {
      this.post({
        kind: 'reply',
        id,
        tick: this.sim.tick,
        ok: false,
        error: wireError(new Error(REPLACED_SESSION_MESSAGE)),
      });
    }
    this.answering.clear();
    this.replaced = true;
    this.halt();
    this.deltas.close();
  }

  receive(message: ToWorker<unknown>): void {
    switch (message.kind) {
      case 'start':
        this.started = true;
        this.resume();
        return;
      case 'submit':
        this.driver.submit(message.envelope);
        return;
      case 'pause':
        this.driver.setPaused(message.paused);
        if (message.paused) this.halt();
        else this.resume();
        return;
      case 'speed':
        // Banks the time since the last step at the old pace before the new one applies. What a sim
        // behind its clock still owes is written off, so a slower clock replays none of the faster.
        this.halt();
        this.stepNow();
        this.writeOff(this.owedMs);
        this.driver.setSpeed(message.speed);
        this.resume();
        return;
      case 'delivered': {
        // A runtime back from not drawing (a hidden page) reports the whole gap as its frame. It counts
        // as long as the stop wait it outlasted, and as no sample of the display's tick cost; a display
        // that turned slow outlasts the growing wait a frame or two, then reports again.
        const stopWaitMs = this.stopWaitMs();
        const returned = stopWaitMs !== null && this.outbox.displayStopped();
        this.frameMs = returned ? Math.min(message.frameMs, stopWaitMs) : message.frameMs;
        const flushStartMs = performance.now();
        const ticks = this.outbox.delivered(message.messages);
        this.costs?.charge(performance.now() - flushStartMs);
        // The batch in flight and the ticks stepped behind it share one lead, so two frames take in one
        // lead's ticks between them.
        const leadMs = this.frameMs * LEAD_FRAMES;
        if (!returned) this.costs?.drawn(leadMs / this.leadLimit(), ticks);
        this.resume();
        return;
      }
      case 'fogGroups':
        this.fogGroups.track(message.groups);
        this.postFogChange();
        return;
      case 'instruments':
        this.instrument(message.profile, message.spans);
        return;
      case 'profileReset':
        this.profile?.reset();
        return;
      case 'call':
        void this.answer(message.id, message.call);
        return;
      case 'boot':
      case 'ping':
        return;
    }
  }

  /** What a waiting driver waited on may have arrived: a pending poll steps now. */
  wake(): void {
    if (this.cancelWakeup === null || !this.polling) return;
    this.halt();
    this.schedule(0);
  }

  private post(message: FromWorker<E>, transfer?: readonly ArrayBuffer[]): void {
    if (!this.replaced) this.postToRuntime(message, transfer);
  }

  private canStep(): boolean {
    return this.clockFree() && this.outbox.mayStep();
  }

  /** Whether the clock runs, the runtime's deliveries aside. */
  private clockFree(): boolean {
    return this.started && !this.driver.paused && !this.broken && !this.replaced && !this.running;
  }

  /** Restart the clock after a hold; the time held is not owed. */
  private resume(): void {
    if (this.holdingForDisplay) this.halt();
    if (this.cancelWakeup !== null) return;
    if (!this.canStep()) {
      this.holdForDisplay();
      return;
    }
    this.lastLoopMs = performance.now();
    this.schedule(0);
  }

  /** A clock held only by an undelivered batch steps on once the runtime counts as stopped. */
  private holdForDisplay(): void {
    const dueMs = this.outbox.stopDueMs();
    const nowMs = performance.now();
    if (this.cancelWakeup !== null || !this.clockFree() || dueMs === null || dueMs <= nowMs) return;
    const timer = setTimeout(() => {
      this.cancelWakeup = null;
      this.holdingForDisplay = false;
      this.resume();
    }, dueMs - nowMs);
    this.polling = false;
    this.holdingForDisplay = true;
    this.cancelWakeup = () => clearTimeout(timer);
  }

  private halt(): void {
    this.cancelWakeup?.();
    this.cancelWakeup = null;
    this.holdingForDisplay = false;
  }

  private schedule(delayMs: number, polling = false): void {
    this.polling = polling;
    const wake = (): void => {
      this.cancelWakeup = null;
      const before = this.steppedTicks;
      const alpha = this.stepNow();
      if (alpha === null || !this.canStep()) {
        this.holdForDisplay();
        return;
      }
      this.idleAdvances = this.steppedTicks === before ? this.idleAdvances + 1 : 0;
      const tickMs = this.tickMs();
      // A second advance in a row that stepped nothing is a driver waiting or paused, whose leftover
      // fraction says nothing of when to ask again; one alone may be a timer that fired a hair early.
      if (this.awaitsFrames && this.idleAdvances > 1) this.schedule(IDLE_POLL_TICKS * tickMs, true);
      // A sim behind its clock steps on once the messages that came meanwhile are answered.
      else if (this.owedMs > 0) this.schedule(0);
      // Aimed at the next tick's due time, which the timestep's leftover fraction gives, so a late
      // timer is made up by the next one rather than lost.
      else this.schedule((1 - alpha) * tickMs);
    };
    if (delayMs > 0) {
      const timer = setTimeout(wake, delayMs);
      this.cancelWakeup = () => clearTimeout(timer);
    } else {
      this.cancelWakeup = nextTask(wake);
    }
  }

  /**
   * Feed the driver the time since the last step, at most a tick's worth at a time, so pause, speed and
   * the runtime's deliveries are answered between ticks. Null when the session cannot step now.
   */
  private stepNow(): number | null {
    if (!this.canStep()) return null;
    const nowMs = performance.now();
    const tickMs = this.tickMs();
    this.owedMs += nowMs - this.lastLoopMs;
    this.lastLoopMs = nowMs;
    // A sim slower than its clock owes more with each tick it steps: past a frame's cap of ticks the
    // rest is written off, and the clock slows to what the sim delivers.
    this.writeOff(this.owedMs - this.driver.maxStepsPerFrame * tickMs);
    const feedMs = Math.min(this.owedMs, tickMs);
    this.owedMs -= feedMs;
    this.stepStartMs = nowMs;
    const before = this.steppedTicks;
    try {
      const alpha = this.driver.advance(feedMs, this.stepped);
      // A driver that stepped nothing holds, as its timestep does, what it is owed while it waits.
      if (this.steppedTicks === before) this.owedMs = 0;
      return alpha;
    } catch (err) {
      this.fail(err);
      return null;
    }
  }

  /** The wall time the driver's next advance takes to earn a tick. */
  private tickMs(): number {
    return MS_PER_TICK / (this.driver.speed * this.scale());
  }

  private scale(): number {
    return this.timeScale?.() ?? 1;
  }

  /** How long a batch may wait undelivered before the runtime counts as not drawing. */
  private stopWaitMs(): number | null {
    return this.awaitsFrames ? Math.max(STOPPED_AFTER_FRAMES * this.frameMs, MIN_STOPPED_AFTER_MS) : null;
  }

  /** See {@link HostedBuild.timeScale} for when the lead grows with the driver's pace. */
  private leadLimit(): number {
    const scale = this.frameMs <= MAX_LEAD_FRAME_MS ? Math.max(1, this.scale()) : 1;
    return leadTickLimit(this.driver.speed * scale, this.frameMs);
  }

  /** Drop this much of the wall time owed, counted as dropped ticks unless another authority's
   *  frames still bring every tick. */
  private writeOff(ms: number): void {
    if (ms <= 0) return;
    if (!this.awaitsFrames) this.droppedMs += ms * this.driver.speed;
    this.owedMs -= ms;
  }

  /** After every step, the driver's or `run`'s: record the tick and post it if the runtime has room.
   *  Returns whether the tick stopped the session for the app to swap the world or play a film. */
  private readonly stepped = (): boolean => {
    this.steppedTicks++;
    const simMs = performance.now() - this.stepStartMs;
    const { sim } = this;
    const tick = sim.tick;
    const emitted = sim.events.current();
    const events = this.trailing?.() === true ? emitted.filter(outlastsRoomMoment) : emitted;
    const stops = this.options.pauseOnSubMission && events.some(stopsClockForHandover);
    if (stops) {
      this.driver.setPaused(true);
      this.halt();
    }
    const cadence = this.options.diagnostics ? diagCadenceAt(tick) : null;
    this.outbox.add({
      tick,
      // Posted now, the live list is cloned by the post; held back, it must outlive the next step.
      events: this.outbox.displayStopped()
        ? cloneEvents(events.filter(outlastsMoment))
        : this.outbox.postsNow()
          ? events
          : cloneEvents(events),
      simMs,
      diagnostics:
        cadence === null
          ? null
          : { hash: sim.hashState(), violations: cadence.invariants ? sim.checkInvariants() : null },
    });
    this.recordedTick = tick;
    this.stepStartMs = performance.now();
    // A playback's recording took its state hash at its last tick; the same state must reproduce it.
    if (!this.replayHashChecked && this.replayEnd !== undefined && tick === this.replayEnd.endTick) {
      this.replayHashChecked = true;
      const hash = sim.hashState();
      if (hash !== this.replayEnd.stateHash) {
        diag.error(
          'session',
          `replay mismatch at tick ${tick}: the recording took ${this.replayEnd.stateHash}, the playback stands at ${hash}`,
        );
        this.post({ kind: 'replayMismatch', tick, expected: this.replayEnd.stateHash, actual: hash });
      }
    }
    return stops;
  };

  /** The records as one batch, its delta taken now: a delta is taken only for ticks a batch carries,
   *  since one taken and not posted would leave the mirror a gap. */
  private takeBatch(ticks: TickRecord[], leadTicks: number): TickBatch {
    const last = ticks[ticks.length - 1];
    const delta = this.deltas.next();
    if (last === undefined || delta === null) throw new Error('a batch needs a stepped tick');
    const facts = this.facts.read();
    const changed = changedFacts(this.lastFacts, facts);
    this.lastFacts = facts;
    const spans = this.spans;
    if (spans !== null) this.spans = [];
    return {
      delta: { ...delta, events: last.events },
      ticks,
      facts: changed,
      fog: this.fogGroups.changes(),
      droppedTicks: this.driver.droppedTicks + Math.round(this.droppedMs / MS_PER_TICK),
      spans,
      leadTicks,
    };
  }

  private postFogChange(): void {
    const updates = this.fogGroups.changes();
    if (updates.length > 0) this.post({ kind: 'fog', updates }, fogTransfer(updates));
  }

  private instrument(profile: boolean, spans: boolean): void {
    this.profile = profile ? new SystemProfile() : null;
    this.spans = spans ? [] : null;
    const sink = spans
      ? (system: string, startMs: number, endMs: number): void => {
          this.spans?.push({ system, startMs, endMs });
        }
      : null;
    this.sim.setInstrument(profile || spans ? profiledInstrument(this.profile, sink) : null);
  }

  private async answer(id: number, call: WorkerCall): Promise<void> {
    this.answering.add(id);
    let value: unknown;
    try {
      value = await this.perform(call);
    } catch (err) {
      if (this.answering.delete(id)) this.replyFailed(id, err);
      return;
    }
    if (!this.answering.delete(id)) return;
    try {
      this.post({ kind: 'reply', id, tick: this.sim.tick, ok: true, value }, replyTransfer(call, value));
    } catch (err) {
      // An answer the port cannot clone still settles the runtime's ask.
      this.replyFailed(id, err);
    }
  }

  private replyFailed(id: number, err: unknown): void {
    this.post({ kind: 'reply', id, tick: this.sim.tick, ok: false, error: wireError(err) });
  }

  private async perform(call: WorkerCall): Promise<unknown> {
    switch (call.method) {
      case 'host': {
        if (!isHostRequest(call.name)) throw new Error(`no host read named ${String(call.name)}`);
        // The name is checked above; the arguments are what the runtime typed against the same member.
        const read = this.answers[call.name] as (...args: readonly unknown[]) => Promise<unknown>;
        return read(...call.args);
      }
      case 'hashState':
        return { tick: this.sim.tick, hash: this.sim.hashState() };
      case 'run': {
        if (this.offClock === undefined) {
          throw new Error('this session steps only on its clock: no `run` outside it');
        }
        await this.run(this.offClock, call.ticks);
        return null;
      }
      case 'settle':
        return null;
      case 'captureSave':
        // A save of the failed tick's writes would carry the fault into every later load.
        if (this.broken) throw new Error(BROKEN_SESSION_MESSAGE);
        return this.driver.captureSave(call.options);
      case 'captureSaveFile':
        if (this.broken) throw new Error(BROKEN_SESSION_MESSAGE);
        // Serialized and compressed here, so the runtime's thread receives a few transferred megabytes
        // instead of cloning the save's object graph and stringifying it; in slices, so the clock steps
        // on once the capture is taken.
        return saveFileOfDetached(await this.driver.captureSave(call.options), yieldToMessages);
      case 'captureReplay': {
        if (this.broken) throw new Error(BROKEN_SESSION_MESSAGE);
        if (this.replaySource === undefined) {
          throw new Error('this session keeps no replay: its input is not its own command log');
        }
        // Hash, tick and log are read together before the first await: the session keeps stepping
        // while a snapshot decodes or the text compresses.
        const source = this.replaySource;
        if (this.sim.tick === source.fromTick) return null;
        const stateHash = this.sim.hashState();
        const untilTick = this.sim.tick;
        const logText = this.sim.commands.logText();
        const snapshot = source.initialSaveSnapshot ?? null;
        const text = replayDocumentTextOf({
          savedAt: call.options.savedAt,
          startedAt: call.options.startedAt,
          irVersion: call.options.irVersion,
          identity: call.options.identity,
          mapFingerprint: this.sim.mapFingerprint ?? null,
          roomMapFingerprint: source.roomMapFingerprint,
          roomContentFingerprint: null,
          stateHash,
          descriptor: source.descriptor,
          players: call.options.players,
          chat: call.options.chat,
          untilTick,
          initialSaveText:
            snapshot === null ? source.initialSaveText : serializeSaveGame(await decodeSnapshot(snapshot)),
          logKind: 'applied',
          logText,
        });
        const bytes = await compressSaveText(text);
        return {
          bytes,
          mapId: worldIdOf(source.descriptor),
          seed: source.descriptor.seed,
          untilTick,
          savedAt: call.options.savedAt,
          startedAt: call.options.startedAt,
          identity: call.options.identity,
        };
      }
      case 'profileRows':
        return this.profile?.rows() ?? [];
      case 'diagLog':
        return diag.entries();
      case 'crashDrill':
        if (!import.meta.env.DEV) return null;
        setTimeout(() => {
          throw new Error('crash drill: the simulation worker failed on purpose');
        });
        return null;
    }
  }

  /** Step outside the session clock, paused or not. A command submitted while the run yields applies
   *  at the tick the session gave it. The run ends early at a tick that stops the clock, so it never
   *  steps the world past a sub-mission hand-off. */
  private async run(offClock: OffClockRun, ticks: number): Promise<void> {
    if (this.broken) throw new Error(BROKEN_SESSION_MESSAGE);
    this.running = true;
    this.halt();
    try {
      for (let done = 0; done < ticks; ) {
        const slice = Math.min(RUN_SLICE_TICKS, ticks - done);
        for (let i = 0; i < slice; i++) {
          this.stepStartMs = performance.now();
          offClock.step();
          if (this.stepped()) return;
        }
        done += slice;
        if (done < ticks) await yieldToMessages();
        if (this.replaced) throw new Error(REPLACED_SESSION_MESSAGE);
      }
    } catch (err) {
      this.fail(err);
      throw err;
    } finally {
      this.running = false;
      this.resume();
    }
  }

  /** A tick threw: the world is past trusting, so the clock stops for good and the runtime rethrows. */
  private fail(err: unknown): void {
    // A replaced session's run ends by throwing; its world is no longer the runtime's.
    if (this.replaced) return;
    this.broken = true;
    this.halt();
    // A delta taken now would carry the failing tick's partial writes under its advanced tick, so the
    // ticks no batch carries yet are never posted: the runtime keeps the last whole tick it was sent.
    this.outbox.abandon();
    this.post({ kind: 'tickError', tick: this.recordedTick + 1, error: wireError(err) });
  }
}

/** A save file's or a recording's bytes move to the runtime rather than being copied; nothing here
 *  reads them again. */
function replyTransfer(call: WorkerCall, value: unknown): readonly ArrayBuffer[] {
  if (call.method === 'captureSaveFile') return [(value as SaveFile).bytes.buffer];
  if (call.method === 'captureReplay') {
    const file = value as ReplayCaptureFile | null;
    return file === null ? [] : [file.bytes.buffer];
  }
  return [];
}

/** The world a replay names in its capture, for the slot list; a scene world names nothing. */
function worldIdOf(descriptor: GameSession): string {
  return descriptor.world.kind === 'map' ? descriptor.world.mapId : '';
}

function fogTransfer(updates: readonly FogUpdate[]): readonly ArrayBuffer[] {
  const buffers: ArrayBuffer[] = [];
  for (const update of updates) {
    const buffer = update.fog?.mask?.buffer;
    if (buffer instanceof ArrayBuffer) buffers.push(buffer);
  }
  return buffers;
}
