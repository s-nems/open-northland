import { type RecordedEvidence, type RecordingStart, RecordingWriter } from '@open-northland/net-protocol';
import { faultFields, type RelayLog } from '../../relay-log.js';

/** The most lines of one kind about one player: a client can cause them for the asking. */
const MAX_EVIDENCE_LINES = 32;

/** A match's recording, from its first line on. A host that fails to take a line costs the match its
 *  recording, never the game; it gets no other line, since the gap makes the rest worthless. */
export class MatchRecording {
  readonly lines: RecordingWriter;
  private failed = false;
  /** Evidence past the limit was left out. */
  private abridged = false;
  private readonly evidenceLines = new Map<string, number>();

  constructor(record: (line: string) => void, start: RecordingStart, log: RelayLog) {
    this.lines = new RecordingWriter((line) => {
      if (this.failed) return;
      try {
        record(line);
      } catch (err) {
        this.failed = true;
        log('recording fault', faultFields(err));
      }
    }, start);
  }

  /** What the relay saw of a disagreement, which is about the player in `seat`. */
  evidence(seat: number, seen: RecordedEvidence): void {
    const key = `${seen.kind} ${seat}`;
    const written = this.evidenceLines.get(key) ?? 0;
    if (written >= MAX_EVIDENCE_LINES) {
      this.abridged = true;
      return;
    }
    this.evidenceLines.set(key, written + 1);
    this.lines.evidence(seen);
  }

  /** Whether every line so far is in it. A re-run is not told of one that is missing, and would settle the match
   *  without it. */
  get whole(): boolean {
    return !this.failed && !this.abridged;
  }
}
