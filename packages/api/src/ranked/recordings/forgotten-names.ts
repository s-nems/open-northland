import { codeOf, errorMessage, type Log } from '../../log.js';
import type { ForgettableRecording } from '../matches.js';
import type { QuietWorker } from '../quiet-work.js';
import type { Ranked } from '../ranked.js';
import { RecordingLines, UnreadableRecordingError, viewWithout } from './recording-lines.js';
import type { RecordingStore } from './recording-store.js';

const DAY_MS = 86_400_000;
/** How long the recordings keep what a deleted account said, for the operator to look into a report. The
 *  public never sees it. */
export const WORDS_KEPT_MS = 30 * DAY_MS;

/** How the codes of zlib's errors begin. */
const GZIP_ERROR = 'Z_';

export interface ForgottenNamesOptions {
  readonly ranked: Ranked;
  readonly recordings: Pick<RecordingStore, 'rewrite' | 'drop'>;
  readonly log: Log;
}

/** Takes the names and the words of accounts deleted long enough ago out of the stored recordings, one a
 *  piece, at night. A match in review keeps its evidence whole until it is decided. A recording that does not
 *  read, so that nobody can take them out, goes whole. */
export class ForgottenNames implements QuietWorker {
  /** Recordings the disk did not let change; the server tries them again after its next start. */
  private readonly failed = new Set<string>();

  constructor(private readonly options: ForgottenNamesOptions) {}

  next(night: boolean): (() => Promise<void>) | null {
    if (!night) return null;
    const { ranked } = this.options;
    const cutoff = ranked.now() - WORDS_KEPT_MS;
    const due = ranked.matches.recordingToForget(cutoff, this.failed);
    return due === null ? null : () => this.forget(due, cutoff);
  }

  private async forget({ id, gone }: ForgettableRecording, cutoff: number): Promise<void> {
    const { ranked, recordings, log } = this.options;
    const match = ranked.matches.byId(id);
    if (match === null) throw new Error(`the match ${id} is gone`);
    try {
      const written = await recordings.rewrite(match, new RecordingLines(id, viewWithout(gone)));
      if (written === null) {
        log('recording dropped: its file is gone', { match: id });
        await recordings.drop(id);
        return;
      }
      ranked.matches.recordingForgot(id, written, cutoff);
      log('recording forgot deleted accounts', { match: id });
    } catch (error) {
      if (!isUnreadable(error)) {
        this.failed.add(id);
        log('recording not changed', { match: id, error: errorMessage(error) });
        return;
      }
      log('recording dropped: a deleted account cannot be taken out of it', {
        match: id,
        error: errorMessage(error),
      });
      await recordings.drop(id);
    }
  }
}

/** Whether what the file holds is to blame, and not the disk. */
function isUnreadable(error: unknown): boolean {
  return error instanceof UnreadableRecordingError || codeOf(error).startsWith(GZIP_ERROR);
}
