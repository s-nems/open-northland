import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { type FileHandle, mkdir, open, readdir, rename, rm, stat, statfs } from 'node:fs/promises';
import { join } from 'node:path';
import { type Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { constants, createGunzip, createGzip } from 'node:zlib';
import { MAX_OFFICIAL_RECORDING_BYTES } from '@open-northland/net-protocol';
import { BodyTooLargeError } from '../../http/body.js';
import { codeOf, errorMessage, type Log } from '../../log.js';
import { isMissing } from '../../store.js';
import type { Match, Matches, Recording } from '../matches.js';

const GIB = 1024 * 1024 * 1024;
/** Left free on the disk, which other parts of the server may write to as well. */
const DISK_RESERVE_BYTES = GIB;
/** Uploads written beside each other; a relay sends its recordings one by one. */
const MOST_AT_ONCE = 4;
/** A relay that stopped sending gives its place back. */
const SILENCE_MS = 30_000;
const OWNER_ONLY = 0o600;
const OWNER_ONLY_DIR = 0o700;
const TEMPORARY_DIR = '.tmp';
/** Of a match id and this a recording's file name is made. */
const EXTENSION = '.jsonl.gz';
/** Disk full, over a quota. */
const NO_ROOM = ['ENOSPC', 'EDQUOT'];

/** The disk has no room for a recording. */
export class DiskFullError extends Error {}
/** Too many uploads, or another one of the same match. */
export class RecordingBusyError extends Error {}
/** The bytes that came are not the ones announced. */
export class DamagedUploadError extends Error {}

export interface RecordingStoreOptions {
  readonly dir: string;
  /** Past this many bytes the oldest recordings nobody needs any more go; null keeps all. */
  readonly maxBytes: number | null;
  readonly matches: Matches;
  readonly log: Log;
  readonly diskReserveBytes?: number;
  readonly silenceMs?: number;
}

/**
 * The relays' recordings, one gzip file a match, as they came: they are the evidence a match is judged by.
 * Only the words of a deleted account are taken out later. The database knows which are whole, so a file it
 * does not name is never served, and `StrayRecordings` has it deleted.
 */
export class RecordingStore {
  private readonly writing = new Set<string>();
  private overLimit = false;

  constructor(private readonly options: RecordingStoreOptions) {}

  /** Makes the directory and clears what an upload cut short left. */
  async open(): Promise<void> {
    const temporary = join(this.options.dir, TEMPORARY_DIR);
    await rm(temporary, { recursive: true, force: true });
    await mkdir(temporary, { recursive: true, mode: OWNER_ONLY_DIR });
  }

  /** Streams an upload of `sha256` to its place and notes it on the match. A match that has one keeps it. */
  async take(match: Match, upload: Readable, sha256: string): Promise<void> {
    const { dir, matches, diskReserveBytes = DISK_RESERVE_BYTES } = this.options;
    if (this.writing.size >= MOST_AT_ONCE || this.writing.has(match.id)) throw new RecordingBusyError();
    this.writing.add(match.id);
    const temporary = join(dir, TEMPORARY_DIR, fileOf(match.id));
    try {
      const { bavail, bsize } = await statfs(dir);
      if (bavail * bsize < diskReserveBytes) throw new DiskFullError();
      const recording = await this.receive(upload, temporary);
      if (recording.sha256 !== sha256) throw new DamagedUploadError();
      if (matches.byId(match.id)?.recording !== null) return;
      await rename(temporary, join(dir, fileOf(match.id)));
      matches.attachRecording(match.id, recording);
    } catch (error) {
      throw NO_ROOM.includes(codeOf(error)) ? new DiskFullError() : error;
    } finally {
      // The place is free only once the file is gone, or it would take the next upload's along.
      await rm(temporary, { force: true }).finally(() => this.writing.delete(match.id));
    }
    await this.prune();
  }

  pathOf(match: Match): string | null {
    return recordingPath(this.options.dir, match);
  }

  /** The match's recording as stored, null when it has none. The caller closes the handle. */
  async read(match: Match): Promise<FileHandle | null> {
    const { id } = match;
    const path = this.pathOf(match);
    if (path === null) return null;
    try {
      return await open(path);
    } catch (error) {
      if (!isMissing(error)) throw error;
      this.options.log('recording missing', { match: id });
      return null;
    }
  }

  /** Puts the recording of the match, passed through `lines`, in the old one's place; null when the file is
   *  gone. Whoever reads the old one meanwhile reads it to its end. */
  async rewrite(match: Match, lines: Transform): Promise<Recording | null> {
    const file = await this.read(match);
    if (file === null) return null;
    const temporary = join(this.options.dir, TEMPORARY_DIR, `${fileOf(match.id)}.new`);
    try {
      const { counted, recording } = counting();
      await pipeline(
        file.createReadStream({ autoClose: false }),
        createGunzip({ finishFlush: constants.Z_SYNC_FLUSH }),
        lines,
        createGzip(),
        counted,
        createWriteStream(temporary, { mode: OWNER_ONLY, flush: true }),
      );
      // Dropped meanwhile to keep the limit: it must not come back.
      if (this.options.matches.byId(match.id)?.recording == null) return null;
      await rename(temporary, join(this.options.dir, fileOf(match.id)));
      return recording();
    } finally {
      await file.close();
      await rm(temporary, { force: true });
    }
  }

  /** Deletes the oldest recordings of decided matches while all together pass the operator's limit. */
  async prune(): Promise<void> {
    const { maxBytes, matches, log } = this.options;
    if (maxBytes === null) return;
    while (matches.recordingTotals().bytes > maxBytes) {
      const id = matches.oldestSpareRecording();
      if (id === null) {
        if (!this.overLimit) log('recordings over their limit', { maxBytes });
        this.overLimit = true;
        return;
      }
      log('recording dropped', { match: id });
      await this.drop(id);
    }
    this.overLimit = false;
  }

  /** Deletes the recording of the match for good. */
  async drop(id: string): Promise<void> {
    const { dir, matches, log } = this.options;
    // Forgotten first: a stop in between leaves a file too many, never a promise of one that is gone.
    matches.forgetRecording(id);
    try {
      await rm(join(dir, fileOf(id)), { force: true });
    } catch (error) {
      log('recording not deleted', { match: id, error: errorMessage(error) });
    }
  }

  /** Deletes the recordings written before `cutoff` that no match names. */
  async dropStrays(cutoff: number): Promise<void> {
    const { dir, matches, log } = this.options;
    // An empty database is more likely a wrong one than one that forgot every recording.
    if (matches.recordingTotals().count === 0) return;
    for (const name of await readdir(dir)) {
      if (!name.endsWith(EXTENSION)) continue;
      const id = name.slice(0, -EXTENSION.length);
      const written = await writtenAt(join(dir, name));
      if (written === null || written >= cutoff) continue;
      if (this.writing.has(id) || matches.byId(id)?.recording != null) continue;
      // Held like an upload, so that one of the same match waits until the old file is gone.
      this.writing.add(id);
      log('recording dropped: no match names it', { match: id });
      await this.drop(id).finally(() => this.writing.delete(id));
    }
  }

  /** The bytes left on the disk before uploads are refused. */
  async room(): Promise<number> {
    const { dir, diskReserveBytes = DISK_RESERVE_BYTES } = this.options;
    const { bavail, bsize } = await statfs(dir);
    return Math.max(0, bavail * bsize - diskReserveBytes);
  }

  private async receive(upload: Readable, path: string): Promise<Recording> {
    const silence = new AbortController();
    const timer = setTimeout(() => silence.abort(), this.options.silenceMs ?? SILENCE_MS);
    const { counted, recording } = counting((bytes) => {
      timer.refresh();
      if (bytes > MAX_OFFICIAL_RECORDING_BYTES) throw new BodyTooLargeError('recording too large');
    });
    try {
      const file = createWriteStream(path, { mode: OWNER_ONLY, flush: true });
      await pipeline(upload, counted, file, { signal: silence.signal });
    } finally {
      clearTimeout(timer);
    }
    return recording();
  }
}

/** A stream that passes a file on and knows its size and hash once it ended. `each` hears the bytes so far
 *  and breaks the stream by throwing. */
function counting(each: (bytes: number) => void = () => undefined): {
  readonly counted: Transform;
  readonly recording: () => Recording;
} {
  const hash = createHash('sha256');
  let bytes = 0;
  const counted = new Transform({
    transform(chunk: Buffer, _, done) {
      bytes += chunk.length;
      hash.update(chunk);
      try {
        each(bytes);
        done(null, chunk);
      } catch (error) {
        done(error instanceof Error ? error : new Error(String(error)));
      }
    },
  });
  return { counted, recording: () => ({ sha256: hash.digest('hex'), bytes }) };
}

/** Where the match's recording lies in the directory of them; null when it has none. */
export function recordingPath(dir: string, { id, recording }: Match): string | null {
  return recording === null ? null : join(dir, fileOf(id));
}

/** A match id is URL-safe text from a relay's signed request, so it is a safe name too. */
function fileOf(id: string): string {
  return `${id}${EXTENSION}`;
}

/** Null for a file that is gone. */
async function writtenAt(path: string): Promise<number | null> {
  try {
    return (await stat(path)).mtimeMs;
  } catch (error) {
    if (!isMissing(error)) throw error;
    return null;
  }
}
