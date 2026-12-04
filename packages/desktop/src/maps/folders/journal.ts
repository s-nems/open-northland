import { randomBytes } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { MapDisk } from '../disk.js';
import { presentEntry } from '../disk.js';

/** The journal of a save under way in a map's folder: which staged files become which, and which go. */
export const JOURNAL = '.saving.json';
/** A staged file's name: hidden, short, and named by the journal rather than by its target. */
const STAGED = /^\.saving-[0-9a-f]{12}$/;
const STAGE_ID_BYTES = 6;
/** Bounds the one read of a journal, which names at most a map's files: far above any. */
const MAX_JOURNAL_BYTES = 4 * 1024 * 1024;

interface Journal {
  /** `[staged, target]` file names. */
  readonly renames: readonly (readonly [string, string])[];
  readonly removes: readonly string[];
}

/** A file name that stays in its folder and is no hidden file: what a journal may name as a target. */
const isPlainName = (name: unknown): name is string =>
  typeof name === 'string' &&
  name !== '' &&
  !name.startsWith('.') &&
  !/[/\\\0]/.test(name) &&
  name.length <= MAX_JOURNAL_BYTES;

/** The journal `text` holds, or null for one a crash cut short or anybody else wrote. */
function parseJournal(text: string): Journal | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof raw !== 'object' || raw === null) return null;
  const { renames, removes } = raw as Record<string, unknown>;
  if (!Array.isArray(renames) || !Array.isArray(removes) || !removes.every(isPlainName)) return null;
  const pairs = renames.flatMap((pair: unknown): (readonly [string, string])[] =>
    Array.isArray(pair) && pair.length === 2 && STAGED.test(String(pair[0])) && isPlainName(pair[1])
      ? [[String(pair[0]), pair[1]]]
      : [],
  );
  return pairs.length === renames.length ? { renames: pairs, removes } : null;
}

/** The journal file of `folder`: null for none, `broken` for one no save of this build left whole. */
async function readJournal(folder: string): Promise<Journal | 'broken' | null> {
  const entry = await presentEntry(join(folder, JOURNAL));
  if (entry === null) return null;
  if (!entry.isFile() || entry.size > MAX_JOURNAL_BYTES) return 'broken';
  return parseJournal(await readFile(join(folder, JOURNAL), 'utf8')) ?? 'broken';
}

/**
 * Finishes a save a crash interrupted in `folder`: with a whole journal, every staged file it names
 * still there takes its target's place and the files it names go; without one no file was replaced
 * yet, so the staged files go. The journal goes last.
 */
export async function rollForward(disk: MapDisk, folder: string): Promise<void> {
  const staged = (await readdir(folder)).filter((name) => STAGED.test(name));
  const journal = await readJournal(folder);
  if (journal === null && staged.length === 0) return;
  const renamed = new Set(
    journal === null || journal === 'broken' ? [] : journal.renames.map(([from]) => from),
  );
  if (journal !== null && journal !== 'broken') await finish(disk, folder, journal, new Set(staged));
  for (const name of staged) if (!renamed.has(name)) await disk.remove(join(folder, name));
  // A journal of another shape is a hidden file of somebody else's: only a file is taken away.
  if (journal !== null && (await presentEntry(join(folder, JOURNAL)))?.isFile() === true)
    await disk.remove(join(folder, JOURNAL));
  await disk.flushFolder(folder);
}

/** The renames and removals of `journal`; a staged file no longer in `present` was renamed already. */
async function finish(
  disk: MapDisk,
  folder: string,
  journal: Journal,
  present: ReadonlySet<string>,
): Promise<void> {
  for (const [from, to] of journal.renames)
    if (present.has(from)) await disk.rename(join(folder, from), join(folder, to));
  for (const name of journal.removes) await disk.remove(join(folder, name));
  await disk.flushFolder(folder);
}

/**
 * Writes `writes` into `folder` by file name and deletes `removes`, so that a crash at any step leaves
 * the old files or, once rolled forward, the new ones: each file is staged under a hidden name and
 * flushed, then the journal naming the targets, then the renames and deletions, then the journal goes.
 * A failure before the journal leaves the folder as it was and rejects; one after it rolls forward at
 * once, and rejects only when that fails too, the journal kept for the next read of the folder.
 */
export async function writeLooseFiles(
  disk: MapDisk,
  folder: string,
  writes: ReadonlyMap<string, Uint8Array>,
  removes: readonly string[],
): Promise<void> {
  if (writes.size === 0 && removes.length === 0) return;
  await rollForward(disk, folder);
  const renames: (readonly [string, string])[] = [];
  let journaled = false;
  try {
    for (const [name, bytes] of writes) {
      const staged = `.saving-${randomBytes(STAGE_ID_BYTES).toString('hex')}`;
      renames.push([staged, name]);
      await disk.create(join(folder, staged), bytes);
    }
    // The staged names are on the device before the journal that renames them.
    await disk.flushFolder(folder);
    await disk.create(join(folder, JOURNAL), JSON.stringify({ renames, removes }));
    await disk.flushFolder(folder);
    journaled = true;
    await finish(disk, folder, { renames, removes }, new Set(renames.map(([from]) => from)));
    await disk.remove(join(folder, JOURNAL));
  } catch (error) {
    // Past the journal the save goes through, now or at the next read of the folder.
    if (journaled) return rollForward(disk, folder);
    await Promise.allSettled([
      disk.remove(join(folder, JOURNAL)),
      ...renames.map(([from]) => disk.remove(join(folder, from))),
    ]);
    throw error;
  }
  // The save is whole: a failed flush of the journal's removal leaves it to the file system.
  await disk.flushFolder(folder).catch(() => undefined);
}
