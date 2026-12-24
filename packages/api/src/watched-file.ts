import type { Stats } from 'node:fs';
import { type FileHandle, open, stat } from 'node:fs/promises';
import type { Validated } from '@open-northland/data';
import { errorMessage, type Log } from './log.js';
import { isMissing } from './store.js';

const MISSING = 'missing';

/** The change time also moves on a chmod or chown, so a permission fix is read again, and on a copy
 *  that keeps the size and the modification time. */
function identityOf(stats: Stats): string {
  return `${stats.dev}:${stats.ino}:${stats.size}:${stats.mtimeMs}:${stats.ctimeMs}`;
}

/** A path the server cannot even stat keeps one identity per error code, so it is logged once. */
function unreadable(error: unknown): string {
  return `unreadable:${error instanceof Error && 'code' in error ? String(error.code) : errorMessage(error)}`;
}

/** Why a file of `size` bytes is refused unread, or null when it may be read. */
function sizeProblem(size: number, maxBytes: number): string | null {
  return size > maxBytes ? `file is ${size} bytes, over the ${maxBytes}-byte cap` : null;
}

/** Judges a JSON file's bytes as the server and a command that checks the file both read them. */
export function parseJsonFile<T>(
  bytes: Uint8Array,
  maxBytes: number,
  validate: (raw: unknown) => Validated<T>,
): Validated<T> {
  const tooLarge = sizeProblem(bytes.length, maxBytes);
  if (tooLarge !== null) return { ok: false, reason: tooLarge };
  let raw: unknown;
  try {
    // The decoder drops the byte order mark some editors save a UTF-8 file with.
    raw = JSON.parse(new TextDecoder().decode(bytes));
  } catch (error) {
    return { ok: false, reason: `not JSON: ${errorMessage(error)}` };
  }
  return validate(raw);
}

export interface WatchedFileOptions<T> {
  readonly path: string;
  readonly maxBytes: number;
  readonly parse: (bytes: Uint8Array) => Validated<T>;
  /** What a missing file stands for. */
  readonly missing: T;
  /** The event logged when the file is refused. */
  readonly refused: string;
  readonly log: Log;
}

/**
 * A file the operator edits, read again whenever its identity (inode, size, modification and change
 * time) changes, so an edit or an atomic rename shows on the next request. An invalid or unreadable file
 * keeps the last good value and is logged once per identity. The value of a missing file does not come
 * back after it.
 */
export class WatchedFile<T> {
  private identity: string | null = null;
  /** The last good one. */
  private value: T;
  /** The reload in flight, which concurrent requests share. */
  private loading: Promise<T> | null = null;

  constructor(private readonly options: WatchedFileOptions<T>) {
    this.value = options.missing;
  }

  async current(): Promise<T> {
    if (this.loading !== null) return this.loading;
    const identity = await this.identityNow();
    if (identity === this.identity) return this.value;
    // Another request may have started the reload while this one waited for its stat.
    if (this.loading !== null) return this.loading;
    this.loading = this.reload(identity).finally(() => {
      this.loading = null;
    });
    return this.loading;
  }

  private async identityNow(): Promise<string> {
    try {
      return identityOf(await stat(this.options.path));
    } catch (error) {
      return isMissing(error) ? MISSING : unreadable(error);
    }
  }

  /** `statIdentity` is the identity the request saw, which a file that cannot be opened keeps. */
  private async reload(statIdentity: string): Promise<T> {
    const { path, maxBytes, parse, missing } = this.options;
    let handle: FileHandle;
    try {
      handle = await open(path);
    } catch (error) {
      if (!isMissing(error)) return this.refuse(statIdentity, errorMessage(error));
      return this.keep(MISSING, missing);
    }
    let identity = statIdentity;
    try {
      const stats = await handle.stat();
      identity = identityOf(stats);
      const tooLarge = sizeProblem(stats.size, maxBytes);
      const result =
        tooLarge === null ? parse(await handle.readFile()) : { ok: false as const, reason: tooLarge };
      return result.ok ? this.keep(identity, result.value) : this.refuse(identity, result.reason);
    } catch (error) {
      return this.refuse(identity, errorMessage(error));
    } finally {
      await handle.close();
    }
  }

  private keep(identity: string, value: T): T {
    this.identity = identity;
    this.value = value;
    return value;
  }

  private refuse(identity: string, reason: string): T {
    this.identity = identity;
    this.options.log(this.options.refused, { file: this.options.path, reason });
    return this.value;
  }
}
