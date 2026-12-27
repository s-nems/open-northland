import type {
  RecordedCopy,
  RecordedReport,
  Recording,
  SeatDigest,
  WireDigest,
} from '@open-northland/net-protocol';
import { SYNC_DOMAINS } from '@open-northland/net-protocol';
import { type Simulation, saveFingerprint } from '@open-northland/sim';
import type { RecordedEnding } from '@open-northland/world/session/recording/run';
import type { SeatStanding } from '../report.js';

/** One player's game, by what it told of itself. */
class SeatWords {
  private wrong = 0;
  private astraySince: number | null = null;
  private misledAt: number | null = null;
  private unusedCopy: number | null = null;
  fault: SeatStanding['fault'] = null;

  constructor(private readonly seat: number) {}

  get standing(): SeatStanding {
    const { seat, wrong, astraySince, misledAt, unusedCopy, fault } = this;
    return { seat, wrong, astraySince, misledAt, unusedCopy, fault };
  }

  /** It was sent a copy of the opponent's world. */
  send(of: number): void {
    this.unusedCopy = of;
  }

  /** A world of its stands after it was sent the copy of `of`. `truth` is whether that copy was this world, by
   *  its own word, and null without one. For a copy of its own earlier world nobody else is to blame. */
  goOn(of: number, truth: boolean | null, isOwn: boolean): void {
    this.unusedCopy = null;
    if (truth === false && !isOwn) this.misledAt ??= of;
    this.tellWhole(of, truth);
  }

  /** It told of its world on `tick`; `truth` is null for a tick this world did not reach. */
  tell(tick: number, truth: boolean | null): void {
    if (truth !== false) return;
    this.wrong++;
    if (this.misledAt === null) this.astraySince ??= tick;
  }

  /** The same of its whole state, while a digest covers what one tick changed: the truth shows it back in
   *  this world. What a false copy cost it by then stays. */
  tellWhole(tick: number, truth: boolean | null): void {
    this.tell(tick, truth);
    if (truth === true) this.astraySince = null;
  }
}

/**
 * Holds what the players' games told the relay against this world. The relay only saw that two games did
 * not agree and had one go on in the other's copy; here it shows which of them was not in the match's world.
 */
export class CrossCheck {
  /** This world's word on the ticks the recording's evidence is about; null for a tick not reached. */
  private readonly digests = new Map<number, WireDigest | null>();
  private readonly hashes = new Map<number, string | null>();
  private readonly fingerprints = new Map<number, string | null>();

  constructor(private readonly recording: Recording) {
    for (const entry of recording.entries) {
      if (entry.kind === 'divergence') this.digests.set(entry.of, null);
      if (entry.kind === 'report') this.hashes.set(entry.of, null);
      if (entry.kind === 'copy' && entry.fingerprint !== undefined) this.fingerprints.set(entry.of, null);
    }
  }

  /** Reads the world before its first tick and after each: a digest covers what one tick changed, so it is
   *  switched on for the ticks in question alone. */
  watch(sim: Simulation): void {
    const digest = sim.syncDigest();
    if (digest !== null && this.digests.has(digest.tick)) this.digests.set(digest.tick, digest.domains);
    if (this.hashes.has(sim.tick)) this.hashes.set(sim.tick, sim.hashState());
    if (this.fingerprints.has(sim.tick)) this.fingerprints.set(sim.tick, saveFingerprint(sim));
    sim.setSyncDigest(this.digests.has(sim.tick + 1));
  }

  /** How each player stands at the recording's end, in the order things happened. */
  standings(ending: RecordedEnding | null): readonly SeatStanding[] {
    const seats = new Map(this.recording.header.players.map(({ seat }) => [seat, new SeatWords(seat)]));
    for (const entry of this.recording.entries) {
      switch (entry.kind) {
        case 'divergence':
          for (const side of [entry.reference, entry.other]) {
            seats.get(side.seat)?.tell(entry.of, this.isOwn(side, entry.of));
          }
          break;
        case 'copy': {
          const isOwn = entry.from === entry.to;
          if (entry.state === 'run') seats.get(entry.to)?.goOn(entry.of, this.isSound(entry), isOwn);
          else if (!isOwn) seats.get(entry.to)?.send(entry.of);
          break;
        }
        case 'report':
          seats.get(entry.seat)?.tellWhole(entry.of, this.isTrue(entry, ending));
          break;
        case 'fault': {
          const seat = seats.get(entry.seat);
          if (seat !== undefined) seat.fault = { what: entry.what, tick: entry.of };
          break;
        }
        default:
      }
    }
    return [...seats.values()].map(({ standing }) => standing);
  }

  /** Null for a tick this world did not reach, here and below. */
  private isOwn({ digest }: SeatDigest, tick: number): boolean | null {
    const own = this.digests.get(tick) ?? null;
    return own === null ? null : SYNC_DOMAINS.every((domain) => own[domain] === digest[domain]);
  }

  private isSound({ of, fingerprint }: RecordedCopy): boolean | null {
    const own = this.fingerprints.get(of) ?? null;
    return own === null || fingerprint === undefined ? null : own === fingerprint;
  }

  private isTrue({ of, hash, winner, by }: RecordedReport, ending: RecordedEnding | null): boolean | null {
    const own = this.hashes.get(of) ?? null;
    if (own === null) return null;
    return own === hash && ending?.tick === of && ending.winner === winner && ending.cause === by;
  }
}
