import type { RecordedReport, Recording, SeatDigest, WireDigest } from '@open-northland/net-protocol';
import { SYNC_DOMAINS } from '@open-northland/net-protocol';
import type { Simulation } from '@open-northland/sim';
import type { RecordedEnding } from '@open-northland/world/session/recording/run';
import type { SeatStanding } from '../report.js';

/**
 * One player's game, by what it told and the copies of the opponent's world it was sent. A copy is as good
 * as its sender, whom the relay cannot check: a player who was right until one and is wrong since may have
 * been sent a false one.
 */
class SeatWords {
  private wrong = 0;
  private astraySince: number | null = null;
  private misledAt: number | null = null;
  private differedOn: number | null = null;
  /** It was wrong where no copy explains it, so none does from then on. */
  private atFault = false;
  /** The last copy of the opponent's world it was sent. */
  private copy: { readonly of: number; readonly sound: boolean; ran: boolean } | null = null;
  fault: SeatStanding['fault'] = null;

  constructor(private readonly seat: number) {}

  get standing(): SeatStanding {
    const { seat, wrong, astraySince, misledAt, differedOn, copy, fault } = this;
    const unusedCopy = copy === null || copy.ran ? null : copy.of;
    return { seat, wrong, astraySince, misledAt, differedOn, unusedCopy, fault };
  }

  /** Whether a copy of its world is one of this world, as far as is known. */
  get isSound(): boolean {
    return this.astraySince === null && this.misledAt === null;
  }

  send(of: number, sound: boolean): void {
    this.copy = { of, sound, ran: false };
  }

  /** Its world goes on from the last copy it was sent. That brings it back into this one, unless the sender
   *  is not there itself or a copy of its may have been false before. */
  goOn(): void {
    const { copy } = this;
    if (copy === null || copy.ran) return;
    copy.ran = true;
    if (!copy.sound) this.misledAt ??= copy.of;
    else {
      this.astraySince = null;
      if (this.differedOn === null) this.misledAt = null;
    }
  }

  /** It told of its world on `tick`; `truth` is null for a tick this world did not reach. The relay listens
   *  to no world older than the copy it sent, so the word shows the copy to run before the relay's own line. */
  tell(tick: number, truth: boolean | null): void {
    this.goOn();
    if (truth === null) return;
    if (truth) {
      // The copy was sound after all. It is no way back for one who gave a false one: a game that lies about
      // its world can tell the truth at any time.
      if (this.differedOn === null) this.misledAt = null;
      return;
    }
    this.wrong++;
    const misledAt = this.misledAt ?? (this.atFault ? null : (this.copy?.of ?? null));
    if (misledAt === null) {
      this.atFault = true;
      this.astraySince ??= tick;
    } else {
      this.misledAt = misledAt;
      this.differedOn ??= tick;
    }
  }

  /** Its report shows the whole state, while a digest covers what one tick changed. */
  report(tick: number, truth: boolean | null): void {
    this.tell(tick, truth);
    if (truth !== true) return;
    this.astraySince = this.misledAt = this.differedOn = null;
    this.copy = null;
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

  constructor(private readonly recording: Recording) {
    for (const entry of recording.entries) {
      if (entry.kind === 'divergence') this.digests.set(entry.of, null);
      if (entry.kind === 'report') this.hashes.set(entry.of, null);
    }
  }

  /** Reads the world before its first tick and after each: a digest covers what one tick changed, so it is
   *  switched on for the ticks in question alone. */
  watch(sim: Simulation): void {
    const digest = sim.syncDigest();
    if (digest !== null && this.digests.has(digest.tick)) this.digests.set(digest.tick, digest.domains);
    if (this.hashes.has(sim.tick)) this.hashes.set(sim.tick, sim.hashState());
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
          const from = seats.get(entry.from);
          const to = seats.get(entry.to);
          // Its own earlier world is no way back.
          if (from === undefined || to === undefined || from === to) break;
          if (entry.state === 'sent') to.send(entry.of, from.isSound);
          else to.goOn();
          break;
        }
        case 'report':
          seats.get(entry.seat)?.report(entry.of, this.isTrue(entry, ending));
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

  private isTrue({ of, hash, winner, by }: RecordedReport, ending: RecordedEnding | null): boolean | null {
    const own = this.hashes.get(of) ?? null;
    if (own === null) return null;
    return own === hash && ending?.tick === of && ending.winner === winner && ending.cause === by;
  }
}
