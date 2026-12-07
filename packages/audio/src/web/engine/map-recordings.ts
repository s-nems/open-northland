import type { RecordingDecoder } from './recording-decoder.js';
import { decodedBytes } from './sample-cache.js';

/** Reads the encoded bytes of one of the map's recordings by asset id; null when the map lacks it. */
export type MapRecordingLoader = (asset: string) => Promise<Uint8Array | null>;

/** Decoded bytes the rule recordings keep for replay: a dozen short effects, or one long recording,
 *  whose 6 MiB of stereo music decodes to about 200 MB and so is never kept. Approximation. */
export const MAP_RECORDING_BUDGET_BYTES = 64 * 1024 * 1024;

/**
 * The recordings of the map being played, decoded on first play. A sound a rule plays again reuses its
 * buffer while the budget holds it; the least recently played goes first. A recording that fails to
 * load or decode is remembered as silent and never fetched again.
 */
export class MapRecordings {
  private loader: MapRecordingLoader | null = null;
  /** Loads still running and decoded buffers; only a decoded one has a size and counts. */
  private readonly kept = new Map<string, Promise<AudioBuffer | null>>();
  private readonly sizes = new Map<string, number>();
  private held = 0;

  constructor(
    private readonly decoder: Pick<RecordingDecoder, 'decode'>,
    private readonly budgetBytes = MAP_RECORDING_BUDGET_BYTES,
  ) {}

  /** Read the recordings of another map, or of none. */
  setLoader(loader: MapRecordingLoader | null): void {
    this.loader = loader;
    this.kept.clear();
    this.sizes.clear();
    this.held = 0;
  }

  /** `asset` decoded, kept for the next play while the budget allows. */
  buffer(asset: string): Promise<AudioBuffer | null> {
    const kept = this.kept.get(asset);
    if (kept !== undefined) {
      // Played again: it becomes the most recent.
      this.kept.delete(asset);
      this.kept.set(asset, kept);
      return kept;
    }
    const loading: Promise<AudioBuffer | null> = this.decodeOnce(asset).then((buffer) => {
      // Dropped meanwhile, by another map or the budget: the buffer serves this play only.
      if (this.kept.get(asset) === loading) this.keep(asset, buffer);
      return buffer;
    });
    this.kept.set(asset, loading);
    return loading;
  }

  /** `asset` decoded without keeping it: the music player keeps the tracks it plays itself. */
  async decodeOnce(asset: string): Promise<AudioBuffer | null> {
    const bytes = await this.loader?.(asset).catch(() => null);
    return bytes === null || bytes === undefined ? null : this.decoder.decode(bytes);
  }

  private keep(asset: string, buffer: AudioBuffer | null): void {
    const size = buffer === null ? 0 : decodedBytes(buffer);
    if (size > this.budgetBytes) {
      this.kept.delete(asset);
      return;
    }
    this.sizes.set(asset, size);
    this.held += size;
    for (const [oldest] of this.kept) {
      if (this.held <= this.budgetBytes) break;
      const size = this.sizes.get(oldest);
      if (oldest === asset || size === undefined) continue;
      this.held -= size;
      this.sizes.delete(oldest);
      this.kept.delete(oldest);
    }
  }
}
