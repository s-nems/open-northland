import { createHash } from 'node:crypto';
import {
  type BlobUpload,
  type RoomSettings,
  TRANSFER_REQUEST_COOLDOWN_MS,
} from '@open-northland/net-protocol';
import { broadcast, type Deliver, type Member, type Refusal } from '../member.js';
import { type BlobMessage, blobMessage, relayBlob } from '../snapshots/blob-relay.js';
import type { CachedSnapshot } from '../snapshots/catch-up.js';

/** The map text the creator last delivered or deposited, kept for the room's life so the relay can
 *  serve it again. Every request is answered with the one message object, which the host encodes once. */
interface KeptMap {
  readonly message: BlobMessage;
  readonly uploader: Member;
  /** The map fingerprint the creator's compatibility report named when it sent the text. */
  readonly fingerprint: string | null;
}

/** How long the creator has to start sending the copy it was asked for before the next member who asks
 *  asks it again: a creator that dropped the request, or whose write failed, is not waited for longer.
 *  A relay design value, about the worst case of a creator writing a map at the cap. */
export const MAP_ASK_LAPSE_MS = 30_000;

/** The `mapRequest` the relay has handed the creator while it holds no copy of its map, and the
 *  members waiting for that copy. It counts while the creator, its reported map and the room's world
 *  are the ones it was made for; the creator is asked again only once the member it was asked for has
 *  left, or the ask lapsed with nothing arriving from the creator. */
interface MapAsk {
  readonly creator: Member;
  readonly fingerprint: string | null;
  readonly world: string;
  askedFor: Member;
  askedAt: number;
  readonly waiting: Set<Member>;
}

export class LobbyTransfers {
  private snapshot: CachedSnapshot | null = null;
  private kept: KeptMap | null = null;
  private ask: MapAsk | null = null;
  private started = false;
  private readonly mapRequests = new WeakMap<Member, number>();
  private readonly saveRequests = new WeakMap<Member, number>();

  constructor(
    private readonly settings: () => RoomSettings,
    private readonly members: ReadonlyMap<string, Member>,
    private readonly creator: () => Member | null,
    private readonly deliver: Deliver,
  ) {}

  get initialSave(): CachedSnapshot | null {
    return this.snapshot;
  }

  /** Drops the kept map, cached initial save and pending ask when the room replaces its world. */
  reset(): void {
    this.snapshot = null;
    this.kept = null;
    this.ask = null;
  }

  /** The room's snapshot retention takes the initial save over; the map kept for the creator's current
   *  copy stays the room's map. */
  start(): void {
    this.snapshot = null;
    this.kept = this.keptMap();
    this.ask = null;
    this.started = true;
  }

  readyRefusal(): Refusal {
    return this.settings().initialSave !== undefined && this.snapshot === null
      ? { code: 'initialSaveMissing' }
      : null;
  }

  upload(member: Member, upload: BlobUpload): Refusal {
    if (upload.type !== 'map' && upload.type !== 'initialSave') return { code: 'gameNotStarted' };
    if (member !== this.creator()) return { code: 'creatorOnly' };
    if (upload.type === 'map') {
      if (this.settings().mapOrigin === undefined) return { code: 'mapDeliveryOff' };
      if (upload.tick !== null) return { code: 'mapUploadHasTick' };
      const message = blobMessage(member, upload);
      // A map the creator addresses to itself is a deposit: kept for later requests, sent to nobody.
      const refusal =
        upload.to === member.nick
          ? null
          : relayBlob(this.members.values(), this.deliver, member, upload.to, message);
      if (refusal === null) {
        this.kept = {
          message,
          uploader: member,
          fingerprint: member.compatibility?.map ?? null,
        };
        this.serveWaiting(upload.to);
      }
      return refusal;
    }
    const identity = this.settings().initialSave;
    if (identity === undefined) return { code: 'notFromSave' };
    if (upload.to !== null) return { code: 'initialSaveForEveryone' };
    if (upload.tick !== identity.tick) return { code: 'initialSaveTickMismatch' };
    if (createHash('sha256').update(upload.bytes).digest('hex') !== identity.fingerprint) {
      return { code: 'initialSaveFingerprintMismatch' };
    }
    this.snapshot = { tick: identity.tick, from: member.nick, bytes: upload.bytes };
    broadcast(this.members.values(), this.deliver, {
      kind: 'blob',
      type: 'initialSave',
      from: member.nick,
      tick: identity.tick,
      bytes: upload.bytes,
    });
    return null;
  }

  requestInitialSave(member: Member, now: number): Refusal {
    if (this.settings().initialSave === undefined) return { code: 'notFromSave' };
    const snapshot = this.snapshot;
    if (snapshot === null) return this.readyRefusal();
    if (this.tooSoon(this.saveRequests, member, now)) return { code: 'retryTooSoon' };
    this.deliver(member, {
      kind: 'blob',
      type: 'initialSave',
      from: snapshot.from,
      tick: snapshot.tick,
      bytes: snapshot.bytes,
    });
    return null;
  }

  private tooSoon(requests: WeakMap<Member, number>, member: Member, now: number): boolean {
    const last = requests.get(member);
    if (last !== undefined && now - last < TRANSFER_REQUEST_COOLDOWN_MS) return true;
    requests.set(member, now);
    return false;
  }

  /** Served from the kept text when the relay holds it. In the lobby otherwise the creator is asked once
   *  and the member waits for the copy the creator sends, as every later asker does, so the creator
   *  never owes more than one upload of the map. A member still reading a large message is not sent
   *  the map again before it has read that one. */
  requestMap(member: Member, now: number): Refusal {
    if (this.settings().mapOrigin === undefined) return { code: 'mapDeliveryOff' };
    const kept = this.keptMap();
    const creator = this.creator();
    if (kept === null) {
      if (this.started) return { code: 'mapNotKept' };
      if (creator === null || !creator.connected) return { code: 'mapProviderAway' };
      if (creator === member) return { code: 'creatorHasMap' };
    } else if (member.downloading) {
      return { code: 'retryTooSoon' };
    }
    if (this.tooSoon(this.mapRequests, member, now)) return { code: 'retryTooSoon' };
    if (kept !== null) {
      this.deliver(member, kept.message);
    } else if (creator !== null) {
      this.waitForCopy(creator, member, now);
    }
    return null;
  }

  /** `member` waits for the creator's copy, and the creator is asked for it unless an ask stands. */
  private waitForCopy(creator: Member, member: Member, now: number): void {
    const ask = this.currentAsk();
    if (ask === null) {
      this.ask = {
        creator,
        fingerprint: creator.compatibility?.map ?? null,
        world: JSON.stringify(this.settings().world),
        askedFor: member,
        askedAt: now,
        waiting: new Set([member]),
      };
    } else {
      for (const waiting of ask.waiting) if (!this.present(waiting)) ask.waiting.delete(waiting);
      ask.waiting.add(member);
      const lapsed = now - ask.askedAt >= MAP_ASK_LAPSE_MS && creator.receivingBytes === 0;
      if (this.present(ask.askedFor) && !lapsed) return;
      ask.askedFor = member;
      ask.askedAt = now;
    }
    this.deliver(creator, { kind: 'mapRequest', from: member.nick });
  }

  /** The ask that still counts, dropping one made for another creator, map or world. */
  private currentAsk(): MapAsk | null {
    const ask = this.ask;
    const creator = this.creator();
    if (
      ask !== null &&
      (ask.creator !== creator ||
        ask.fingerprint !== (creator.compatibility?.map ?? null) ||
        ask.world !== JSON.stringify(this.settings().world))
    )
      this.ask = null;
    return this.ask;
  }

  /** Every member still waiting for the creator's copy gets the copy it just sent, but the one it was
   *  sent to. */
  private serveWaiting(sentTo: string | null): void {
    const ask = this.currentAsk();
    const kept = this.kept;
    this.ask = null;
    if (ask === null || kept === null) return;
    for (const member of ask.waiting)
      if (member.nick !== sentTo && member !== kept.uploader && this.present(member))
        this.deliver(member, kept.message);
  }

  private present(member: Member): boolean {
    return member.connected && this.members.get(member.token) === member;
  }

  /** The room's world stands until its creator replaces it; in the lobby its creator may also change or
   *  report another copy of the map, and the text counts only while it is the creator's current one. */
  private keptMap(): KeptMap | null {
    const kept = this.kept;
    if (kept === null || this.started) return kept;
    const creator = this.creator();
    return kept.uploader === creator && kept.fingerprint === (creator.compatibility?.map ?? null)
      ? kept
      : null;
  }
}
