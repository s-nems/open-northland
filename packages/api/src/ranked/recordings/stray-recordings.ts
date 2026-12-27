import type { QuietWorker } from '../quiet-work.js';
import type { Ranked } from '../ranked.js';
import { WORDS_KEPT_MS } from './forgotten-names.js';
import type { RecordingStore } from './recording-store.js';

/** Once a night, deletes the old recordings that no match names: what a deletion cut short left, and what came
 *  after the copy a database was put back from. Nobody else would take a deleted account out of them. */
export class StrayRecordings implements QuietWorker {
  private looked = false;

  constructor(
    private readonly ranked: Ranked,
    private readonly recordings: Pick<RecordingStore, 'dropStrays'>,
  ) {}

  next(night: boolean): (() => Promise<void>) | null {
    if (!night) this.looked = false;
    if (!night || this.looked) return null;
    return () => {
      this.looked = true;
      return this.recordings.dropStrays(this.ranked.now() - WORDS_KEPT_MS);
    };
  }
}
