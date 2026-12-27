import { TICKS_PER_SECOND, type WireFrame } from '@open-northland/net-protocol';
import type { Referee } from '../game/referee.js';
import { type Deliver, isSilent, isSynced, type Member, type Refusal } from '../member.js';
import { BYTES_PER_KIB, type RelayLog } from '../relay-log.js';
import { type CachedSnapshot, CatchUpStore, HISTORY_REFRESH_AGE_MS, type HistoryRoom } from './catch-up.js';

/** Cadence of the cached snapshot's refresh from the best-connected client. */
export const SNAPSHOT_REFRESH_MS = HISTORY_REFRESH_AGE_MS;
/** A snapshot request unanswered this long is repeated, to the next eligible donor. */
export const SNAPSHOT_RETRY_MS = 10_000;
/** The longest an asked donor's upload may keep arriving before the request moves on: a large map's
 *  snapshot over a weak uplink outlasts the retry window, and asking the next donor then wastes it. */
export const SNAPSHOT_UPLOAD_MAX_MS = 60_000;
/** Seconds of play at normal speed a returning member replays rather than hold the room for a fresh
 *  snapshot. At the 25 to 40 ms a developed map's tick costs, that is 3 to 5 s of replay, about what a
 *  donor's export and upload hold the room for. */
const RETURN_REPLAY_SECONDS = 10;
export const RETURN_SNAPSHOT_MAX_TICKS = RETURN_REPLAY_SECONDS * TICKS_PER_SECOND;

type RoomRules = Pick<Referee, 'sharesHistory' | 'waitsForReturns'>;
const ANY_ROOM: RoomRules = { sharesHistory: false, waitsForReturns: false };

/** A player who has to run ticks again that it had run, for want of a fresh copy. */
interface Replay {
  /** The last tick it had run. */
  readonly from: number;
  /** It has said since it last connected where it stands, or that it has no world, so a copy may reach it. */
  heard: boolean;
}

/**
 * The room's cached snapshot, the frames since it, and the members waiting to be brought back to
 * the present: an out-of-sync member waits for a fresh snapshot, a returning one takes the cache.
 */
export class Resync {
  private readonly catchUp: CatchUpStore;
  /** The cache's author was found out of sync. A drop forgets held digests, so its cached tick may
   *  never have been judged: the bytes wait for a replacement while a member in sync can send one. */
  private snapshotInvalid = false;
  /** Connected members only: a dropped one leaves, and asks again with `loaded` on its return. */
  private readonly awaiting = new Set<Member>();
  /** Returning members waiting for a snapshot fresher than the cache, and since when: each takes the
   *  cache, or builds its own world while there is none, when nothing arrives within the retry window or
   *  no donor is left to send one. */
  private readonly freshSince = new Map<Member, number>();
  /** Where the clock waits for returning members: those back in a world so old that a fresh snapshot,
   *  though late, still spares the room a wait. It stays wanted until one comes or they have caught up. */
  private readonly replaying = new Map<Member, Replay>();
  /** The ticks of the snapshots each member was sent, by token. */
  private readonly sentTicks = new Map<string, Set<number>>();
  private requestedAt: number | null = null;
  private askedDonor: string | null = null;
  private lastRefreshAt: number;
  private refreshing = false;
  /** How long the clock has stood, by which the history does not age. */
  private stoodMs = 0;
  private readonly triedDonors = new Set<string>();
  /** Everybody asked since the cache last answered a request, with the tick each had acknowledged when it was
   *  first asked; a late answer still counts. */
  private readonly askedDonors = new Map<string, number>();
  /** The first request since the cache last answered one, the requests and the unusable uploads
   *  since, and the donors logged as unanswered, for the log. */
  private roundAt: number | null = null;
  private roundAsks = 0;
  private roundRefusals = 0;
  private readonly roundUnanswered = new Set<string>();

  constructor(
    private readonly members: ReadonlyMap<string, Member>,
    private readonly deliver: Deliver,
    now: number,
    private readonly log: RelayLog = () => undefined,
    /** A member was handed the snapshot. */
    private readonly served: (member: Member, snapshot: CachedSnapshot) => void = () => undefined,
    private readonly rules: RoomRules = ANY_ROOM,
  ) {
    let players = 0;
    if (rules.sharesHistory) for (const member of members.values()) if (member.seat !== null) players++;
    this.catchUp = new CatchUpStore(players);
    this.lastRefreshAt = now;
  }

  get snapshot(): CachedSnapshot | null {
    return this.catchUp.snapshot;
  }

  get historyBytes(): number {
    return this.catchUp.bytes;
  }

  /** Space for the orders of the player in `seat`. */
  roomFor(seat: number): HistoryRoom {
    return this.catchUp.roomFor(seat);
  }

  record(frame: WireFrame, now: number): boolean {
    return this.catchUp.record(frame, now - this.stoodMs);
  }

  /** The clock stands for `ms`. Where it waits for returning members, a donor who sends nothing could end the
   *  room by the age of a history that grows no longer. */
  stand(ms: number): void {
    if (this.rules.waitsForReturns) this.stoodMs += ms;
  }

  framesAfter(tick: number): readonly WireFrame[] | null {
    return this.catchUp.framesAfter(tick);
  }

  /** Every player's own world stands at `tick` or later. */
  release(tick: number): void {
    this.catchUp.release(tick);
  }

  /** Start the refresh cadence from the clock's start. */
  restartCadence(now: number): void {
    this.lastRefreshAt = now;
  }

  /** Queue `member` for the next snapshot a client in sync sends; one request at a time serves every
   *  member queued meanwhile, and an unanswered one is repeated on its retry cadence. */
  queue(member: Member, now: number): void {
    if (member.outOfSync !== null && this.catchUp.snapshot?.from === member.nick) this.snapshotInvalid = true;
    this.awaiting.add(member);
    this.releaseUnfitDonor();
    if (this.retryDue(now)) this.request(now);
  }

  /** The relay owes the member a snapshot. */
  awaits(member: Member): boolean {
    return this.awaiting.has(member);
  }

  /** The relay asks for another client's world for the member, and none has come. */
  wantsCopyFor(member: Member): boolean {
    return this.awaiting.has(member) || this.replaying.get(member)?.heard === true;
  }

  /** A snapshot at `tick` answers a request to the member. Its world stood at the first one's tick already, so
   *  an older one is no copy of it, and would only make whoever gets it run the ticks since again. */
  answers(member: Member, tick: number): boolean {
    const askedAt = this.askedDonors.get(member.token);
    return askedAt !== undefined && tick >= askedAt;
  }

  /** The member was sent the snapshot at `tick`. */
  sent(member: Member, tick: number): boolean {
    return this.sentTicks.get(member.token)?.has(tick) === true;
  }

  /** The member is silent for the copy of its world that somebody waits for: its export runs on the thread
   *  that answers pings. */
  exports(member: Member, now: number): boolean {
    return (
      this.askedDonor === member.token &&
      this.requestedAt !== null &&
      now - this.requestedAt < SNAPSHOT_RETRY_MS &&
      this.isAwaited()
    );
  }

  /** The member goes on in a world of its own that stands at its acknowledged tick, after one that had got
   *  to `reached`. */
  returned(member: Member, reached: number): void {
    if (!this.rules.waitsForReturns) return;
    const from = this.furthest(member, reached);
    const cached = this.catchUp.snapshot?.tick ?? Number.NEGATIVE_INFINITY;
    const isFar = from - member.ackedTick > RETURN_SNAPSHOT_MAX_TICKS;
    if (isFar && from - cached > RETURN_SNAPSHOT_MAX_TICKS) this.replaying.set(member, { from, heard: true });
    else this.replaying.delete(member);
  }

  /** The last tick any world of the member ran since it fell behind, `reached` by the newest. */
  private furthest(member: Member, reached: number): number {
    return Math.max(reached, this.replaying.get(member)?.from ?? 0);
  }

  /** The member is back in the present, or out of the room. */
  caughtUp(member: Member): void {
    this.replaying.delete(member);
  }

  /** The member no longer waits, and a donor that dropped cannot answer: the next poll asks another
   *  instead of waiting out the retry. */
  forget(member: Member): void {
    this.awaiting.delete(member);
    this.freshSince.delete(member);
    this.triedDonors.delete(member.token);
    this.askedDonors.delete(member.token);
    const replay = this.replaying.get(member);
    if (replay !== undefined) replay.heard = false;
    if (this.askedDonor === member.token) {
      this.askedDonor = null;
      this.requestedAt = null;
    }
  }

  /** Whether a member returning without a world is better served by a fresh snapshot than by `ticks` of
   *  replay, and a donor can send one. */
  asksFresh(ticks: number, now: number): boolean {
    return ticks > RETURN_SNAPSHOT_MAX_TICKS && this.donors(now).length > 0;
  }

  /** Bring a member that holds no world to the present: from the cache, or from a fresh snapshot when it
   *  would replay too much, from `startTick` where nothing is cached. False when there is neither: it has
   *  to build the world itself. Members returning together share the one request. */
  serveReturning(member: Member, startTick: number, clockTick: number, now: number): boolean {
    const cached = this.catchUp.snapshot;
    if (this.asksFresh(clockTick - (cached?.tick ?? startTick), now)) {
      if (!this.freshSince.has(member)) this.freshSince.set(member, now);
      this.queue(member, now);
      return true;
    }
    if (cached === null) {
      const replay = this.replaying.get(member);
      if (replay !== undefined) replay.heard = true;
      return false;
    }
    this.serve(member, cached, now);
    return true;
  }

  /** Hand `member` the snapshot, or queue it while a held-back cache can still be replaced. */
  serve(member: Member, snapshot: CachedSnapshot, now: number): void {
    // Reusing a discarded generation would make its in-flight reports and uploads current again.
    if (
      (member.outOfSync !== null && snapshot.tick <= member.world) ||
      (this.snapshotInvalid && this.anySynced())
    ) {
      this.queue(member, now);
      return;
    }
    this.deliverCache(member, snapshot);
  }

  /** Send the snapshot and every frame since; `member` stands at the snapshot's tick from here. */
  private deliverCache(member: Member, snapshot: CachedSnapshot): void {
    const reached = member.ackedTick;
    this.deliver(member, {
      kind: 'blob',
      type: 'snapshot',
      from: snapshot.from,
      tick: snapshot.tick,
      bytes: snapshot.bytes,
    });
    for (const frame of this.catchUp.framesAfter(snapshot.tick) ?? []) {
      this.deliver(member, { kind: 'frame', ...frame });
    }
    member.ackedTick = snapshot.tick;
    member.world = snapshot.tick;
    member.outOfSync = null;
    member.loaded = true;
    member.restoring = true;
    this.awaiting.delete(member);
    this.freshSince.delete(member);
    const sent = this.sentTicks.get(member.token) ?? new Set();
    this.sentTicks.set(member.token, sent.add(snapshot.tick));
    this.returned(member, reached);
    this.served(member, snapshot);
  }

  /** Take a snapshot at `tick`; true when it is newer than the cached one. Then whoever waits gets it, as
   *  nobody can hold a world of a later one. */
  take(from: string, tick: number, bytes: string, now: number): boolean {
    const cached = this.catchUp.snapshot;
    const newer = this.catchUp.cache({ tick, from, bytes }, this.snapshotInvalid);
    const answered = newer || (this.catchUp.bytes === 0 && this.catchUp.snapshot?.tick === tick);
    const round = { at: this.roundAt, asks: this.roundAsks, refusals: this.roundRefusals };
    if (answered) {
      this.lastRefreshAt = now;
      this.refreshing = false;
      this.resetRequests();
    }
    const newest = this.catchUp.snapshot;
    // Only an upload at the cached tick vouches for it; an older one leaves an invalidated cache held.
    if (newest?.tick === tick) this.snapshotInvalid = false;
    const waited = [...this.awaiting];
    if (newest !== null) {
      // A late upload no newer than the cache does not end a wait for a fresher one.
      for (const member of waited) {
        if (newer) this.deliverCache(member, newest);
        else if (!this.freshSince.has(member)) this.serve(member, newest, now);
      }
      if (newer) this.bringForward(newest);
    }
    if (!answered && newest === cached) {
      this.refused(from, tick, 'stale');
      return newer;
    }
    const served = waited.filter((member) => !this.awaiting.has(member)).map((member) => member.nick);
    this.log('snapshot', {
      from,
      tick,
      kib: Math.round(bytes.length / BYTES_PER_KIB),
      // From the first request: the donor's export and upload, after any donor that did not answer.
      ...(round.at === null ? {} : { askedMs: Math.round(now - round.at) }),
      ...(round.asks > 1 ? { asks: round.asks } : {}),
      ...(round.refusals === 0 ? {} : { refused: round.refusals }),
      ...(served.length === 0 ? {} : { served }),
    });
    return newer;
  }

  /** The replaying members go on from the late copy instead, where it still spares them more than a return
   *  replays. The others are past needing one. */
  private bringForward(snapshot: CachedSnapshot): void {
    for (const [member, { heard }] of [...this.replaying]) {
      if (!heard) continue;
      const helps = !member.loaded || snapshot.tick - member.ackedTick > RETURN_SNAPSHOT_MAX_TICKS;
      if (helps) this.deliverCache(member, snapshot);
      else this.replaying.delete(member);
    }
  }

  /** Somebody waits for a snapshot, or would go on from one. */
  private isAwaited(): boolean {
    if (this.awaiting.size > 0) return true;
    for (const { heard } of this.replaying.values()) if (heard) return true;
    return false;
  }

  /** The round of requests still unanswered, for the room status: how long since its first request,
   *  and how many it took so far. */
  pendingFields(now: number): Record<string, unknown> {
    if (this.roundAt === null) return {};
    return { snapshotPending: { askedMs: Math.round(now - this.roundAt), asks: this.roundAsks } };
  }

  /** An upload the cache cannot use. The first of a round gets a line; the rest, which a client could
   *  send one per message, are counted on the round's `snapshot` line. */
  refused(from: string, tick: number, reason: string): void {
    if (this.roundRefusals++ === 0) this.log('snapshot refused', { from, tick, reason });
  }

  /** Unanswered refreshes retry even when no member is currently waiting for resync. */
  advance(now: number): Refusal {
    const played = now - this.stoodMs;
    if (this.catchUp.expired(played)) return { code: 'historyAge' };
    this.releaseUnfitDonor();
    this.fallBack(now);
    const refreshDue = this.catchUp.needsRefresh(played) || now - this.lastRefreshAt >= SNAPSHOT_REFRESH_MS;
    if (refreshDue && !this.refreshing) {
      this.refreshing = true;
      this.lastRefreshAt = now;
    }
    if ((this.isAwaited() || this.refreshing) && this.retryDue(now)) this.request(now);
    return null;
  }

  /** The asked donor whose answer is still arriving, heard and within `SNAPSHOT_UPLOAD_MAX_MS` of
   *  the request; null when none. Its acknowledgements wait behind the upload on the same link. */
  uploadingDonor(now: number): Member | null {
    if (this.askedDonor === null || this.requestedAt === null) return null;
    const donor = this.members.get(this.askedDonor);
    if (donor === undefined || donor.receivingBytes === 0 || isSilent(donor, now)) return null;
    return now - this.requestedAt < SNAPSHOT_UPLOAD_MAX_MS ? donor : null;
  }

  /** No request is out, or the one out had its retry window and is not still arriving. */
  private retryDue(now: number): boolean {
    if (this.requestedAt === null) return true;
    return now - this.requestedAt >= SNAPSHOT_RETRY_MS && this.uploadingDonor(now) === null;
  }

  private request(now: number): void {
    const cached = this.catchUp.snapshot;
    if (this.snapshotInvalid && cached !== null && !this.anySynced()) {
      // Nobody can replace the invalidated cache: returning members take it, then answer for the
      // diverged ones.
      for (const member of this.awaiting) {
        if (member.outOfSync === null) this.deliverCache(member, cached);
      }
    }
    const eligible = this.donors(now);
    if (eligible.length === 0) return;
    if (eligible.every((member) => this.triedDonors.has(member.token))) this.triedDonors.clear();
    let donor: Member | null = null;
    for (const member of eligible) {
      if (!this.triedDonors.has(member.token) && (donor === null || member.roundTripMs < donor.roundTripMs)) {
        donor = member;
      }
    }
    if (donor === null) return;
    // A donor still asked when the next is sent nothing in the retry window, or its upload outlasted
    // `SNAPSHOT_UPLOAD_MAX_MS`. Each donor gets one line a round; the round's `snapshot` counts the asks.
    const unanswered = this.askedDonor === null ? undefined : this.members.get(this.askedDonor);
    if (
      unanswered !== undefined &&
      this.requestedAt !== null &&
      !this.roundUnanswered.has(unanswered.token)
    ) {
      this.roundUnanswered.add(unanswered.token);
      this.log('snapshot unanswered', {
        donor: unanswered.nick,
        askedMs: Math.round(now - this.requestedAt),
        ...(unanswered.receivingBytes === 0
          ? {}
          : { receivingKib: Math.round(unanswered.receivingBytes / BYTES_PER_KIB) }),
      });
    }
    this.requestedAt = now;
    this.askedDonor = donor.token;
    this.triedDonors.add(donor.token);
    if (!this.askedDonors.has(donor.token)) this.askedDonors.set(donor.token, donor.ackedTick);
    this.roundAt ??= now;
    this.roundAsks++;
    this.deliver(donor, { kind: 'snapshotRequest' });
  }

  /** While any seated player remains, only seated players donate. */
  private donors(now: number): Member[] {
    const members = [...this.members.values()];
    const hasPlayers = members.some((member) => member.seat !== null);
    return members.filter(
      (member) =>
        canDonate(member, now) && !this.replaying.has(member) && (!hasPlayers || member.seat !== null),
    );
  }

  /** A returning member that waited a retry window for a fresh snapshot, none of it arriving yet, or has
   *  no donor left to send one, takes the cache. Without one the relay still holds every frame, and tells
   *  the member to build its world from the start. */
  private fallBack(now: number): void {
    if (this.freshSince.size === 0) return;
    const cached = this.catchUp.snapshot;
    const stranded = this.askedDonor === null && this.donors(now).length === 0;
    const arriving = this.uploadingDonor(now) !== null;
    for (const [member, since] of this.freshSince) {
      if (!stranded && (arriving || now - since < SNAPSHOT_RETRY_MS)) continue;
      this.freshSince.delete(member);
      if (cached !== null) {
        this.serve(member, cached, now);
        continue;
      }
      this.awaiting.delete(member);
      if (this.rules.waitsForReturns)
        this.replaying.set(member, { from: this.furthest(member, member.ackedTick), heard: true });
      this.deliver(member, { kind: 'rejected', of: 'loaded', reason: { code: 'noSnapshot' } });
    }
  }

  /** A donor that dropped or diverged after the request will not answer it: the request goes on to
   *  the next donor now instead of after the retry. Silence alone does not: the export runs on the
   *  donor's own thread and keeps it silent while it lasts, so asking the next donor then would stall
   *  each member in turn. */
  private releaseUnfitDonor(): void {
    if (this.askedDonor === null) return;
    const donor = this.members.get(this.askedDonor);
    if (donor !== undefined && isSynced(donor)) return;
    this.askedDonor = null;
    this.requestedAt = null;
  }

  private anySynced(): boolean {
    for (const member of this.members.values()) if (isSynced(member)) return true;
    return false;
  }

  private resetRequests(): void {
    this.requestedAt = null;
    this.askedDonor = null;
    this.triedDonors.clear();
    this.askedDonors.clear();
    this.roundAt = null;
    this.roundAsks = 0;
    this.roundRefusals = 0;
    this.roundUnanswered.clear();
  }
}

/** In sync, heard and in a world of its own: a silent member's round trip is stale, and it may not answer at
 *  all; one still restoring a snapshot has nothing to send. */
function canDonate(member: Member, now: number): boolean {
  return isSynced(member) && !member.restoring && !isSilent(member, now);
}
