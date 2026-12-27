import {
  type BlobUpload,
  type ClientMessage,
  DESCRIPTOR_WORLD,
  type DepartedSeatMode,
  type DepartureCause,
  type GovernedClock,
  type PlayerWireEnvelope,
  type ServerMessage,
  SYNC_DOMAINS,
  type WaitReason,
  type WireDigest,
} from '@open-northland/net-protocol';
import type { SyncDomain } from '@open-northland/sim';
import { broadcast, type Deliver, isSilent, isSynced, type Member, type Refusal } from '../member.js';
import { BYTES_PER_KIB, type RelayLog } from '../relay-log.js';
import { blobMessage, relayBlob } from '../snapshots/blob-relay.js';
import type { CachedSnapshot } from '../snapshots/catch-up.js';
import { Resync } from '../snapshots/resync.js';
import { framesIn, GOVERN_RELEASE_MS, governedSpeed, loadSpeedLimit } from '../timing/governor.js';
import { Pacing } from '../timing/pacing.js';
import { RoomClock } from '../timing/room-clock.js';
import { CasualReferee } from './casual-referee.js';
import { ClockLog } from './clock-log.js';
import { Departures } from './departures.js';
import type { KickOutcome, PassedKick } from './kick-vote.js';
import type { LoadedWorld, Officiate, Referee } from './referee.js';
import { SaveOrders } from './save-orders.js';
import { SyncLedger, type Verdict } from './sync-ledger.js';
import type { Waited } from './waiting.js';

type Loaded = Extract<ClientMessage, { kind: 'loaded' }>;

/**
 * A room after its start: the clock, every client's acknowledged tick and digest, who the clock waits
 * for, and the way back to the present for a client that fell out. Its referee settles what the players
 * may do to it and how it ends.
 */
export class Game {
  private readonly clock: RoomClock;
  private readonly referee: Referee;
  private readonly ledger = new SyncLedger();
  private readonly pacing = new Pacing();
  private readonly resync: Resync;
  private readonly orders: SaveOrders;
  /** The tick the first built world reported; every other world of the room must stand there too. */
  private builtTick: number | null = null;
  private readonly initialSaveTick: number | null;
  private readonly departures: Departures;
  private readonly clockLog: ClockLog;
  /** Who last set the requested speed, for the log. */
  private speedBy: string | null = null;
  /** The clients were last told that the clock is paused. */
  private pauseTold = false;
  /** Players the running clock waited for, until their worlds are back in the present. Under a strict referee
   *  alone. */
  private readonly returning = new Set<Member>();
  /** Everybody has loaded, and the clock waits for the referee's word alone. */
  private startDue = false;

  constructor(
    speed: number,
    private readonly members: ReadonlyMap<string, Member>,
    private readonly deliver: Deliver,
    now: number,
    initialSave: CachedSnapshot | null,
    private readonly log: RelayLog,
    /** The room's response reserve: the frames each client holds back before it applies one. */
    private readonly reserveTicks: () => number,
    officiate: Officiate = (table) => new CasualReferee(table),
  ) {
    this.initialSaveTick = initialSave?.tick ?? null;
    this.clock = new RoomClock(speed);
    this.referee = officiate({
      members,
      clock: this.clock,
      deliver,
      log,
      waitedNow: (member, at) => this.waitReason(member, at) !== null,
      wantsCopyFor: (member) => this.resync.wantsCopyFor(member),
    });
    this.departures = new Departures(this.clock);
    this.clockLog = new ClockLog(members, log, now);
    this.resync = new Resync(
      members,
      deliver,
      now,
      log,
      (member, snapshot) => this.referee.copyGiven?.(member, snapshot),
      this.referee.strict,
    );
    this.orders = new SaveOrders(this.clock, this.resync, () => this.builtTick, deliver);
    if (initialSave !== null) {
      this.builtTick = initialSave.tick;
      this.clock.startAt(initialSave.tick);
      this.resync.take(initialSave.from, initialSave.tick, initialSave.bytes, now);
    }
  }

  get endedTick(): number | null {
    return this.referee.result?.tick ?? null;
  }

  get endedMessage(): Extract<ServerMessage, { kind: 'ended' }> | null {
    const { result } = this.referee;
    return result === null ? null : { kind: 'ended', ...result };
  }

  saveOrders(member: Member, request: Extract<ClientMessage, { kind: 'saveOrders' }>): Refusal {
    return this.orders.capture(member, request);
  }

  finish(member: Member, report: Extract<ClientMessage, { kind: 'finish' }>): Refusal {
    return this.referee.finish(member, report);
  }

  get bufferSpeed(): number | null {
    return this.clock.running && !this.clock.held ? (this.clock.governed?.speed ?? this.clock.speed) : null;
  }

  get running(): boolean {
    return this.clock.running;
  }

  /** The clock has yet to run its first tick, and still may. */
  get starting(): boolean {
    return !this.clock.running && !this.referee.over;
  }

  /** A world has loaded, so the tick the game starts from is fixed. */
  get worldBuilt(): boolean {
    return this.builtTick !== null;
  }

  /** The tick a chat line received now is stamped with: the clock's next one, null before it runs. */
  get chatTick(): number | null {
    return this.clock.running ? this.clock.nextTick : null;
  }

  /** Ticks the member's acknowledgements trail the clock; 0 while the relay does not follow its world
   *  and before the clock runs. */
  behindTicks(member: Member): number {
    if (!this.clock.running || !isSynced(member)) return 0;
    return Math.max(0, this.clock.tick - member.ackedTick);
  }

  /** The tick from which on a client holding no world gets a snapshot, the cached one's or the first of
   *  the game while a fresh one can be had; null when it has to build the world itself. */
  snapshotTick(now: number): number | null {
    const { builtTick, clock, resync } = this;
    if (resync.snapshot !== null) return resync.snapshot.tick;
    return builtTick !== null && resync.asksFresh(clock.tick - builtTick, now) ? builtTick : null;
  }

  clockMessage(by: string | null): Extract<ServerMessage, { kind: 'clock' }> {
    return {
      kind: 'clock',
      tick: this.clock.nextTick,
      speed: this.clock.speed,
      paused: this.referee.pausedBy !== null,
      by,
      governed: this.clock.governed,
    };
  }

  /** The clock now and over the interval since the last call, for the room status line. A figure with
   *  nothing to report is left out. */
  statusFields(now: number): Record<string, unknown> {
    const totals = this.clockLog.takeTotals(now);
    const { governed } = this.clock;
    const { pausedBy } = this.referee;
    const waited = this.clockLog.waited;
    const holdMs = this.clockLog.holdMs;
    return {
      tick: this.clock.tick,
      speed: this.clock.speed,
      ...(this.speedBy === null ? {} : { speedBy: this.speedBy }),
      ...(pausedBy === null ? {} : { paused: true, pausedBy }),
      ...(governed === null ? {} : { governed }),
      ...(waited.length === 0 ? {} : { waitingFor: waited.map(({ nick, reason }) => ({ nick, reason })) }),
      // How long the hold still open has lasted; it gets its `held` line when it ends.
      ...(holdMs === null ? {} : { waitingMs: Math.round(holdMs) }),
      ...(totals.heldMs === 0 ? {} : { holds: totals.holds, heldMs: Math.round(totals.heldMs) }),
      ...(totals.governedMs === 0
        ? {}
        : { governedMs: Math.round(totals.governedMs), minSpeed: totals.minSpeed }),
      ...(totals.pausedMs === 0 ? {} : { pausedMs: Math.round(totals.pausedMs) }),
      ...this.resync.pendingFields(now),
      historyKib: Math.round(this.resync.historyBytes / BYTES_PER_KIB),
    };
  }

  /** The room is being dropped, and the clock stops for good: a match still undecided ends so, and a hold
   *  or governed run still open ends at `now`. */
  close(now: number): void {
    this.referee.close?.();
    this.clockLog.observe(null, now);
  }

  /** A client's world stands at `tick`, or at nothing: hand it what follows, or the snapshot first. */
  loaded(member: Member, world: Loaded, now: number): Refusal {
    if (member.loaded) return this.copyRuns(member, world);
    this.referee.worldDropped?.(member);
    let refusal: Refusal;
    if (world.tick === null) refusal = this.serveSnapshot(member, now);
    else if (member.outOfSync !== null) refusal = { code: 'worldOutOfSync' };
    else if (this.clock.running) refusal = this.catchUp(member, world, now);
    else refusal = this.admitBeforeStart(member, world);
    if (refusal !== null) return refusal;
    const started = this.startClockWhenLoaded(now);
    this.settle(now);
    const told = this.updateWaiting(now) || started;
    this.referee.welcome(member, told, now);
    return null;
  }

  /** The client runs the world of the snapshot it was sent. Word of a world that another snapshot has replaced
   *  since comes late and is ignored. */
  private copyRuns(member: Member, world: Loaded): Refusal {
    if (!member.restoring || world.tick === null) return { code: 'alreadyLoaded' };
    if (world.world !== member.world) return null;
    member.restoring = false;
    this.referee.stands?.(member, world);
    return null;
  }

  /** An acknowledgement from a world generation other than the one the relay served is still in
   *  flight from before a resync, and says nothing. */
  ack(member: Member, tick: number, digest: WireDigest, world: number, now: number): Refusal {
    // A client that comes back after a decided match loads no world, and still runs out the frames it held.
    if (!member.loaded) return this.referee.over ? null : { code: 'notLoaded' };
    if (member.outOfSync !== null || world !== member.world) return null;
    if (tick !== member.ackedTick + 1) return { code: 'ackOutOfOrder', expected: member.ackedTick + 1 };
    if (tick > this.clock.tick) return { code: 'tickNotEmitted', tick };
    member.ackedTick = tick;
    // Worlds run out the frames they hold after a decided match, and nothing is compared any more.
    if (this.referee.over) return null;
    const report = {
      token: member.token,
      nick: member.nick,
      connectedSince: member.connectedSince,
      joinOrder: member.joinOrder,
      digest,
      ...(member.seat === null ? { observer: true } : {}),
    };
    const late = this.ledger.report(tick, report);
    if (late !== null) this.apply(late, now);
    this.settle(now);
    return null;
  }

  submit(member: Member, envelope: PlayerWireEnvelope, fromTick: number): Refusal {
    if (this.builtTick === null) return { code: 'noWorldYet' };
    if (member.seat === null) return { code: 'seatRequired' };
    if (this.referee.orderRefusal !== null) return this.referee.orderRefusal;
    // A client names its own seat as a rule, and the envelope it sent has been measured.
    const stamped = envelope.player === member.seat ? envelope : { ...envelope, player: member.seat };
    const outcome = this.clock.schedule(
      member.token,
      stamped,
      fromTick,
      member.delayTicks,
      this.resync.roomFor(member.seat),
    );
    return 'refused' in outcome ? { code: 'commandBudget' } : null;
  }

  setClock(member: Member, speed: number | undefined, paused: boolean | undefined): Refusal {
    if (member.seat === null) return { code: 'seatRequired' };
    const refusal = paused === undefined ? null : this.referee.setPaused(member, paused);
    if (refusal !== null) return refusal;
    if (speed !== undefined && speed !== this.clock.speed) this.speedBy = member.nick;
    if (speed !== undefined) this.clock.setSpeed(speed);
    this.governFor(this.pacedMembers());
    this.tellClock(member.nick);
    return null;
  }

  private tellClock(by: string | null): void {
    this.pauseTold = this.referee.pausedBy !== null;
    this.broadcast(this.clockMessage(by));
  }

  kick(voter: Member, player: number, yes: boolean, now: number): KickOutcome {
    return this.referee.kick(voter, player, yes, now);
  }

  /** Count the kick votes again after a member dropped, returned or left; a vote that now passes is the
   *  room's to carry out. */
  recountKickVotes(now: number): PassedKick | null {
    return this.referee.recountKickVotes(now);
  }

  /** The seat's fallout on the clock: the AI takes it on the next tick, an idle seat just goes quiet.
   *  Returns the tick it takes effect on; null while no world is built, and under a strict referee. */
  kicked(target: Member, player: number, mode: DepartedSeatMode, cause: DepartureCause): number | null {
    if (this.referee.strict) return null;
    return this.departures.schedule({ nick: target.nick, player, mode, cause }, this.builtTick !== null);
  }

  /** A member leaving the room, kicked or not, holds no digest, donor role or snapshot wait. */
  forget(member: Member): void {
    this.referee.departed(member);
    this.ledger.forget(member.token);
    this.resync.forget(member);
    this.resync.caughtUp(member);
    this.pacing.forget(member.token);
    this.returning.delete(member);
  }

  /** A former player no longer contributes held digests to the remaining players. */
  observe(member: Member, now: number): void {
    this.referee.stoodUp?.(member);
    this.ledger.forget(member.token);
    this.pacing.forget(member.token);
    this.removed(now);
    this.updateWaiting(now);
  }

  /** The kicked member is out of the room: the rest may be complete now. */
  removed(now: number): void {
    this.startClockWhenLoaded(now);
    this.settle(now);
    this.referee.settle();
  }

  /** Snapshots refresh the recovery cache; manual saves are relayed as addressed. */
  blob(sender: Member, upload: BlobUpload, now: number): Refusal {
    if (upload.type === 'snapshot' && upload.world !== sender.world) return null;
    const relayed = (): Refusal =>
      relayBlob(this.members.values(), this.deliver, sender, upload.to, blobMessage(sender, upload));
    if (upload.type === 'map' || upload.tick === null) return relayed();
    const refusal = this.uploadRefusal(sender, upload.type, upload.tick);
    if (upload.type !== 'snapshot') return refusal ?? relayed();
    if (this.referee.strict && !this.resync.answers(sender, upload.tick)) {
      // Another donor may have answered meanwhile, so an honest client can be late with one.
      this.resync.refused(sender.nick, upload.tick, 'unasked');
      return null;
    }
    if (refusal !== null) {
      // The donor's export is wasted, and a refresh it answered still waits.
      this.resync.refused(sender.nick, upload.tick, refusal.code);
      return refusal;
    }
    if (this.resync.take(sender.nick, upload.tick, upload.bytes, now))
      this.ledger.pruneBefore(upload.tick + 1);
    return null;
  }

  /** A snapshot or save stamped with a tick comes from a world in sync, at a tick the clock emitted;
   *  while any seated player remains, a snapshot comes from one. */
  private uploadRefusal(sender: Member, type: BlobUpload['type'], tick: number): Refusal {
    if (!isSynced(sender)) return { code: 'snapshotUnsynced' };
    if (tick < 1 || tick > this.clock.tick) return { code: 'tickNotEmitted', tick };
    if (
      type === 'snapshot' &&
      sender.seat === null &&
      [...this.members.values()].some((member) => member.seat !== null)
    )
      return { code: 'seatRequired' };
    return null;
  }

  /** The member's connection dropped, returned or was replaced: it says where it stands again with
   *  `loaded`. Until then its reports do not count, it is neither expected to acknowledge nor waited
   *  for to start the clock, and it waits for no snapshot. */
  dropWorld(member: Member, now: number): void {
    this.referee.worldDropped?.(member);
    this.referee.linkBroke?.(member);
    this.ledger.forget(member.token);
    this.resync.forget(member);
    member.loaded = false;
    member.restoring = false;
    member.loading = null;
    this.startClockWhenLoaded(now);
    this.settle(now);
  }

  advance(elapsedMs: number, now: number): Refusal {
    const failure = this.referee.settle();
    if (failure !== null) return failure;
    if (this.referee.over) {
      // A decided match keeps no worlds alive: nobody is waited for and no snapshot is asked for.
      this.clock.hold(true);
      return null;
    }
    this.updateWaiting(now);
    if (this.startDue) this.startClockWhenLoaded(now);
    if (!this.clock.running) return null;
    if (this.clock.held) this.resync.stand(elapsedMs);
    const refusal = this.resync.advance(now);
    if (refusal !== null) return refusal;
    for (const frame of this.clock.advance(elapsedMs)) {
      if (!this.resync.record(frame, now)) return { code: 'historyBytes' };
      this.broadcast({ kind: 'frame', ...frame });
      this.referee.emitted?.(frame);
    }
    return null;
  }

  /** A world rebuilt from a snapshot starts with no lag on record; a refused request keeps it. */
  private serveSnapshot(member: Member, now: number): Refusal {
    // Nobody rebuilds a world of a decided match, and no donor is asked for one.
    if (this.referee.over) return null;
    if (this.resync.snapshot === null && member.outOfSync !== null) this.resync.queue(member, now);
    else if (!this.resync.serveReturning(member, this.builtTick ?? 0, this.clock.tick, now))
      return { code: 'noSnapshot' };
    this.ledger.forget(member.token);
    this.pacing.forget(member.token);
    return null;
  }

  /** The member can hold a world of the generation it names. Every world of the room begins as the same one, and
   *  another generation comes only with a copy the relay sent, from whose tick it goes on. The number is the
   *  client's own word: with a later one the relay would take every copy the client needs for an old one. */
  private isPossible(member: Member, { tick, world }: LoadedWorld): boolean {
    if (world === (this.initialSaveTick ?? DESCRIPTOR_WORLD)) return true;
    return world <= tick && this.resync.sent(member, world);
  }

  /** Every world of the room stands where the first built one did; the frames count on from there. */
  private admitBeforeStart(member: Member, world: LoadedWorld): Refusal {
    if (!this.isPossible(member, world)) {
      return this.initialSaveTick === null
        ? { code: 'worldOutOfSync' }
        : { code: 'initialSaveGeneration', generation: this.initialSaveTick };
    }
    if (this.builtTick === null) {
      this.builtTick = world.tick;
      this.clock.startAt(world.tick);
      this.departures.flush((message) => this.broadcast(message));
    } else if (world.tick !== this.builtTick) {
      this.referee.builtApart?.(member, world.tick);
      return { code: 'worldTickMismatch', tick: this.builtTick };
    }
    this.admit(member, world);
    return null;
  }

  /** Frames after the tick the world stands at, or the snapshot and the frames after that when the
   *  frames before the snapshot are gone. */
  private catchUp(member: Member, world: LoadedWorld, now: number): Refusal {
    if (this.builtTick !== null && world.tick < this.builtTick) {
      return { code: 'worldBeforeStart', tick: this.builtTick };
    }
    if (world.tick > this.clock.tick) return { code: 'tickNotEmitted', tick: world.tick };
    if (!this.isPossible(member, world)) return { code: 'worldOutOfSync' };
    const frames = this.resync.framesAfter(world.tick);
    if (frames === null) return this.serveSnapshot(member, now);
    const reached = member.ackedTick;
    this.admit(member, world);
    this.resync.returned(member, reached);
    for (const frame of frames) this.deliver(member, { kind: 'frame', ...frame });
    return null;
  }

  /** Digests held from the member's last world say nothing about the new one. */
  private admit(member: Member, world: LoadedWorld): void {
    this.ledger.forget(member.token);
    member.ackedTick = world.tick;
    member.world = world.world;
    member.loaded = true;
    this.referee.stands?.(member, world);
  }

  /** Every member the room cannot run without holds the clock, and so may the referee; a slow member
   *  paces it instead, until it has stayed slow long enough to hold it too. True when the clients were
   *  told a new waited set. */
  private updateWaiting(now: number): boolean {
    const waited: Waited[] = [];
    // The donor's acknowledgements queue behind its snapshot on the one link: its lag says nothing of
    // its pace until the upload ends, so its verdict stands still meanwhile.
    const uploading = this.resync.uploadingDonor(now);
    for (const member of this.members.values()) {
      const { figures } = member;
      figures.behindMaxTicks = Math.max(figures.behindMaxTicks, this.behindTicks(member));
      const absent = this.absentReason(member, now) !== null;
      if (!absent) this.resync.caughtUp(member);
      if (absent && this.clock.running && this.referee.strict) this.returning.add(member);
      else this.returning.delete(member);
      if (member !== uploading && !absent) {
        this.pacing.observe(
          member.token,
          this.backlogTicks(member),
          this.clock.speed,
          now,
          loadSpeedLimit(member),
        );
      } else {
        this.pacing.hold(member.token, now);
      }
      const reason = this.waitReason(member, now);
      if (reason !== null) waited.push({ token: member.token, nick: member.nick, reason });
    }
    const { told, held } = this.referee.follow(waited, now);
    this.clock.hold(held);
    const { clock } = this;
    const { pausedBy } = this.referee;
    // A referee may end a pause that no member would.
    const resumed = this.pauseTold && pausedBy === null;
    if ((this.governFor(this.pacedMembers()) || resumed) && clock.running) this.tellClock(null);
    this.clockLog.observe(
      clock.running
        ? {
            tick: clock.tick,
            speed: clock.speed,
            pausedBy,
            waited,
            governed: clock.governed,
          }
        : null,
      now,
    );
    return told;
  }

  /** Ticks the member trails beyond the frames a healthy client on its link still has in flight: the
   *  frames of one round trip at the speed they are emitted at, and the reserve it holds back. */
  private backlogTicks(member: Member): number {
    const inFlight = framesIn(member.roundTripMs, this.clock.governed?.speed ?? this.clock.speed);
    return this.clock.tick - member.ackedTick - inFlight - this.reserveTicks();
  }

  /** Pace the clock for members still catching up or limited by load. */
  private governFor(limited: readonly Member[]): boolean {
    const governed = governedSpeed(
      limited,
      this.clock.tick,
      this.clock.speed,
      this.clock.governed,
      this.pacing.isSlow,
    );
    if (sameGoverned(governed, this.clock.governed)) return false;
    this.clock.govern(governed);
    return true;
  }

  private pacedMembers(): Member[] {
    return [...this.members.values()].filter(
      (member) => member.seat !== null && this.pacing.governs(member.token),
    );
  }

  private waitReason(member: Member, now: number): WaitReason | null {
    if (member.seat === null) return null;
    return this.absentReason(member, now) ?? (this.pacing.waitsFor(member.token, now) ? 'slow' : null);
  }

  /** Why the room cannot run with a seated member at all: the relay does not follow its world. */
  private absentReason(member: Member, now: number): Exclude<WaitReason, 'slow'> | null {
    if (member.seat === null) return null;
    if (!member.connected) return 'gone';
    // A client that never asks for the copy it needs is loading: the relay owes it none.
    if (member.outOfSync !== null && this.resync.awaits(member)) return 'resync';
    // A loader that stopped answering is away, not loading: its last progress says nothing now.
    if (isSilent(member, now) && !(this.referee.strict && this.resync.exports(member, now))) return 'silent';
    return !member.loaded || this.comesBack(member) ? 'loading' : null;
  }

  /** The player is on the way back: its world is being built from a snapshot, or trails the standing clock by more
   *  than that of a player who keeps up. In a room with nobody else, a loaded player is back. */
  private comesBack(member: Member): boolean {
    if (!this.referee.strict || this.members.size < 2) return false;
    if (member.restoring) return true;
    const behind = this.clock.tick - member.ackedTick;
    return this.returning.has(member) && behind > framesIn(GOVERN_RELEASE_MS, this.clock.speed);
  }

  /** The clock starts once every seated player has loaded, a dropped one included, and the referee lets
   *  it: a game never starts without one of its players. True when it started and told the clients the
   *  waited set. */
  private startClockWhenLoaded(now: number): boolean {
    if (this.clock.running || this.builtTick === null) return false;
    for (const member of this.members.values()) {
      if (member.seat !== null && !member.loaded) return false;
    }
    this.startDue = !this.referee.mayStart;
    if (this.startDue) return false;
    this.clock.start();
    this.resync.restartCadence(now);
    this.tellClock(null);
    this.referee.clockStarted?.(now);
    return this.updateWaiting(now);
  }

  /** Judge every tick each client in sync has passed, and drop the references no client can still
   *  report against. */
  private settle(now: number): void {
    const synced = new Set<string>();
    let passed = Number.POSITIVE_INFINITY;
    let lowest = Number.POSITIVE_INFINITY;
    let furthestBehind = Number.POSITIVE_INFINITY;
    const hasPlayers = [...this.members.values()].some((member) => member.seat !== null);
    for (const member of this.members.values()) {
      if (member.seat !== null && member.outOfSync === null)
        furthestBehind = Math.min(furthestBehind, member.ackedTick);
      if (member.seat !== null || isSynced(member)) lowest = Math.min(lowest, member.ackedTick);
      if (!isSynced(member)) continue;
      synced.add(member.token);
      if (member.seat !== null || !hasPlayers) passed = Math.min(passed, member.ackedTick);
    }
    this.resync.release(furthestBehind);
    if (passed === Number.POSITIVE_INFINITY) return;
    for (const verdict of this.ledger.settle(passed, synced)) this.apply(verdict, now);
    this.ledger.pruneBefore(lowest + 1);
  }

  /** Notify each newly diverged member, then tell the reference whom it disagreed with, so both
   *  sides can keep that tick's digest inputs. */
  private apply(verdict: Verdict, now: number): void {
    const diverged: string[] = [];
    const disputedDomains = new Set<SyncDomain>();
    for (const { token, domains, digest } of verdict.outOfSync) {
      const member = this.members.get(token);
      if (member === undefined || member.outOfSync !== null) continue;
      const notice = {
        kind: 'desync',
        tick: verdict.tick,
        domains,
        reference: verdict.reference.nick,
      } as const;
      member.outOfSync = notice;
      this.referee.diverged(member, { tick: verdict.tick, digest, reference: verdict.reference });
      this.ledger.forget(token);
      this.pacing.forget(token);
      this.deliver(member, notice);
      this.resync.queue(member, now);
      diverged.push(member.nick);
      for (const domain of domains) disputedDomains.add(domain);
    }
    if (diverged.length > 0) {
      this.log('desync', {
        tick: verdict.tick,
        diverged,
        reference: verdict.reference.nick,
        domains: SYNC_DOMAINS.filter((domain) => disputedDomains.has(domain)),
      });
    }
    const reference = this.members.get(verdict.reference.token);
    if (diverged.length === 0 || reference === undefined || !reference.connected) return;
    this.deliver(reference, {
      kind: 'disputed',
      tick: verdict.tick,
      domains: SYNC_DOMAINS.filter((domain) => disputedDomains.has(domain)),
      diverged,
    });
  }

  private broadcast(message: ServerMessage): void {
    broadcast(this.members.values(), this.deliver, message);
  }
}

function sameGoverned(a: GovernedClock | null, b: GovernedClock | null): boolean {
  return (
    a === b || (a !== null && b !== null && a.nick === b.nick && a.speed === b.speed && a.cause === b.cause)
  );
}
