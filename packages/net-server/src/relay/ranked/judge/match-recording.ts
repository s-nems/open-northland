import { type RecordingStart, RecordingWriter } from '@open-northland/net-protocol';
import { faultFields, type RelayLog } from '../../relay-log.js';

/** A match's recording, from its first line on. A host that fails to take a line costs the match its
 *  recording, never the game; it gets no other line, since the gap makes the rest worthless. */
export class MatchRecording {
  readonly lines: RecordingWriter;
  private failed = false;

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

  /** Whether the host took every line so far. */
  get whole(): boolean {
    return !this.failed;
  }
}
