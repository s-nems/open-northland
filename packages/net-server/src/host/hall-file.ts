import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { rename, writeFile } from 'node:fs/promises';
import { type HallRecord, parseHallRecord } from '../relay/hall/record.js';
import { faultFields, type RelayLog } from '../relay/relay-log.js';

/** A change is written this long after it, so a busy chat costs one write per interval. */
export const HALL_SAVE_DELAY_MS = 10_000;

export interface HallFile {
  /** The record the file held at start, null for none or one that could not be read. */
  readonly initial: HallRecord | null;
  /** Something changed: write `read()` after `HALL_SAVE_DELAY_MS`. */
  changed(): void;
  /** Write once a save in flight has landed, as the host stops; nothing after it is written. */
  flush(): Promise<void>;
}

/** The hall kept in one JSON file, replaced whole through a temporary beside it. A file that does not
 *  read or parse is moved aside to `<path>.rejected` and the hall starts empty. */
export function hallFile(path: string, read: () => HallRecord, log: RelayLog): HallFile {
  const temporary = `${path}.tmp`;
  let flushed = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let writing: Promise<void> | null = null;
  let again = false;

  const write = (): void => {
    timer = null;
    if (writing !== null) {
      again = true;
      return;
    }
    writing = writeFile(temporary, JSON.stringify(read()))
      .then(() => rename(temporary, path))
      .catch((err: unknown) => log('hall save failed', { path, ...faultFields(err) }))
      .finally(() => {
        writing = null;
        if (again && !flushed) {
          again = false;
          write();
        }
      });
  };

  return {
    initial: readInitial(path, log),
    changed(): void {
      if (!flushed) timer ??= setTimeout(write, HALL_SAVE_DELAY_MS);
    },
    async flush(): Promise<void> {
      if (timer !== null) clearTimeout(timer);
      timer = null;
      flushed = true;
      await writing;
      try {
        writeFileSync(temporary, JSON.stringify(read()));
        renameSync(temporary, path);
      } catch (err) {
        log('hall save failed', { path, ...faultFields(err) });
      }
    },
  };
}

/** The first save replaces the file at `path`, so one that did not give its record goes aside first. */
function readInitial(path: string, log: RelayLog): HallRecord | null {
  try {
    const record = parseHallRecord(JSON.parse(readFileSync(path, 'utf8')));
    log('hall loaded', { path, lines: record.chat.length, seen: record.seen.length });
    return record;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    log('hall rejected', { path, ...faultFields(err) });
    try {
      renameSync(path, `${path}.rejected`);
    } catch (moveErr) {
      log('hall load failed', { path, ...faultFields(moveErr) });
    }
    return null;
  }
}
