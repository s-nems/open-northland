import { createReadStream, createWriteStream, type WriteStream } from 'node:fs';
import { rename, rm } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { constants, createGunzip, createGzip } from 'node:zlib';
import { MAX_RECORDING_BYTES } from '@open-northland/net-protocol';

/** Text the disk may owe a recording: far more than a few seconds of play, far less than a full disk
 *  would pile up in memory. */
const MAX_UNWRITTEN_BYTES = 8 * 1024 * 1024;
const OWNER_ONLY = 0o600;

/**
 * One match's recording on its way to a gzip file. It takes lines at once and writes them when `flush`
 * says so; a process that dies loses what came after the last flush. The first thing to go wrong ends it:
 * `write` throws from then on, and the file is removed, since a recording with a gap proves nothing.
 */
export class RecordingFile {
  private readonly gzip = createGzip();
  private readonly file: WriteStream;
  private readonly closed: Promise<boolean>;
  private ended = false;
  private pending: string[] = [];
  private pendingBytes = 0;
  private textBytes = 0;
  private failure: Error | null = null;
  /** Closed before its match was over. */
  private cutShort = false;

  constructor(
    readonly path: string,
    /** Called once, when the recording is lost. */
    private readonly lost: (failure: Error) => void,
  ) {
    this.file = createWriteStream(path, { flags: 'wx', mode: OWNER_ONLY, flush: true });
    this.closed = pipeline(this.gzip, this.file).then(
      () => true,
      async (err: unknown) => {
        this.fail(err);
        await rm(path, { force: true }).catch(() => undefined);
        return false;
      },
    );
  }

  /** Bytes of the file so far. */
  get size(): number {
    return this.file.bytesWritten;
  }

  write(line: string): void {
    if (this.ended) throw new Error('the recording is closed');
    if (this.failure !== null) throw this.failure;
    const bytes = Buffer.byteLength(line);
    this.textBytes += bytes;
    this.pendingBytes += bytes;
    if (this.textBytes > MAX_RECORDING_BYTES)
      this.fail(new Error(`the recording outgrew ${MAX_RECORDING_BYTES} bytes`));
    else if (this.pendingBytes + this.gzip.writableLength > MAX_UNWRITTEN_BYTES)
      this.fail(new Error('the disk does not keep up with the recording'));
    if (this.failure !== null) throw this.failure;
    this.pending.push(line);
  }

  /** Send what was taken since the last time to the file, readable there without what follows it. */
  flush(): void {
    if (this.failure !== null || !this.compress()) return;
    this.gzip.flush(constants.Z_SYNC_FLUSH);
  }

  get cut(): boolean {
    return this.cutShort;
  }

  /** Close the file while its match goes on, with what it holds so far; `write` throws from then on. */
  cutOff(): void {
    if (this.ended) return;
    this.cutShort = true;
    void this.finish();
  }

  /** Close the file; false when any of what it took was lost. */
  finish(): Promise<boolean> {
    if (this.failure === null && !this.ended) {
      this.ended = true;
      this.compress();
      this.gzip.end();
    }
    return this.closed;
  }

  private compress(): boolean {
    if (this.pending.length === 0) return false;
    this.gzip.write(this.pending.join(''));
    this.pending = [];
    this.pendingBytes = 0;
    return true;
  }

  private fail(err: unknown): void {
    if (this.failure !== null) return;
    this.failure = err instanceof Error ? err : new Error(String(err));
    this.pending = [];
    this.gzip.destroy(this.failure);
    this.lost(this.failure);
  }
}

/** Make a whole gzip file of one whose relay died while writing it, up to its last flush. */
export async function mendRecording(path: string): Promise<void> {
  const mended = `${path}.tmp`;
  try {
    await pipeline(
      createReadStream(path),
      createGunzip({ finishFlush: constants.Z_SYNC_FLUSH }),
      createGzip(),
      createWriteStream(mended, { mode: OWNER_ONLY, flush: true }),
    );
    await rename(mended, path);
  } catch (err) {
    await rm(mended, { force: true }).catch(() => undefined);
    throw err;
  }
}
