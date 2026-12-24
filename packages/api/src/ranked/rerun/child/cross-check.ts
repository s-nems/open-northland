import type { RecordedReport, Recording, SeatDigest, WireDigest } from '@open-northland/net-protocol';
import { SYNC_DOMAINS } from '@open-northland/net-protocol';
import type { Simulation } from '@open-northland/sim';
import type { RecordedEnding } from '@open-northland/world/session/recording/run';
import type { SeatStanding } from '../report.js';

type Standing = { -readonly [Key in keyof SeatStanding]: SeatStanding[Key] };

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
    const standings = new Map<number, Standing>(
      this.recording.header.players.map(({ seat }) => [
        seat,
        { seat, wrong: 0, astraySince: null, misledAt: null, fault: null },
      ]),
    );
    const goAstray = (seat: number, tick: number): void => {
      const standing = standings.get(seat);
      // One who plays in the opponent's world tells of that one.
      if (standing === undefined || standing.misledAt !== null) return;
      standing.wrong++;
      standing.astraySince ??= tick;
    };
    for (const entry of this.recording.entries) {
      switch (entry.kind) {
        case 'divergence':
          for (const side of [entry.reference, entry.other]) {
            const truth = this.isOwn(side, entry.of);
            if (truth === false) goAstray(side.seat, entry.of);
            const standing = standings.get(side.seat);
            // It shows that the copy was sound after all. It is no way back for one who gave a false one: a
            // game that lies about its world can tell the truth at any time.
            if (truth === true && standing !== undefined) standing.misledAt = null;
          }
          break;
        case 'copy': {
          const from = standings.get(entry.from);
          const to = standings.get(entry.to);
          if (entry.state !== 'run' || from === undefined || to === undefined || from === to) break;
          if (from.astraySince !== null) to.misledAt ??= entry.of;
          else if (from.misledAt === null) Object.assign(to, { astraySince: null, misledAt: null });
          break;
        }
        case 'report': {
          const truth = this.isTrue(entry, ending);
          if (truth === false) goAstray(entry.seat, entry.of);
          const standing = standings.get(entry.seat);
          if (truth === true && standing !== undefined) {
            Object.assign(standing, { astraySince: null, misledAt: null });
          }
          break;
        }
        case 'fault': {
          const standing = standings.get(entry.seat);
          if (standing !== undefined) standing.fault = { what: entry.what, tick: entry.of };
          break;
        }
        default:
      }
    }
    return [...standings.values()];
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
