import { randomBytes } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isMapFileSuffix, MAP_DOCUMENT_SUFFIXES } from '@open-northland/map-format';
import type { MapDisk } from '../disk.js';
import { presentEntry } from '../disk.js';
import { ForeignFolder, mapFileName, soleMapId } from './folder.js';

/** The journal of a save under way in a map's folder: which staged files become which, and which go. */
export const JOURNAL = '.saving.json';
/** A staged file's name, the journal's own before it takes its name among them: hidden, short, and
 *  named by the journal rather than by its target. */
const STAGED = /^\.saving-[0-9a-f]{12}$/;
const STAGE_ID_BYTES = 6;
/** Bounds the one read of a journal, which names at most a map's files: far above any. */
const MAX_JOURNAL_BYTES = 4 * 1024 * 1024;

interface Journal {
  /** `[staged, target]` file names. */
  readonly renames: readonly (readonly [string, string])[];
  readonly removes: readonly string[];
}

const stagedName = (): string => `.saving-${randomBytes(STAGE_ID_BYTES).toString('hex')}`;

/** Whether `name` is a file of map `mapId`: its id and a map file suffix, all a save writes or deletes. */
const isMapFile = (mapId: string, name: unknown): name is string =>
  typeof name === 'string' && name.startsWith(mapId) && isMapFileSuffix(name.slice(mapId.length));

/** The journal `text` holds for map `mapId`, or null for one that names anything else. */
function parseJournal(text: string, mapId: string): Journal | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof raw !== 'object' || raw === null) return null;
  const { renames, removes } = raw as Record<string, unknown>;
  if (!Array.isArray(renames) || !Array.isArray(removes)) return null;
  if (!removes.every((name: unknown) => isMapFile(mapId, name))) return null;
  const pairs = renames.flatMap((pair: unknown): (readonly [string, string])[] =>
    Array.isArray(pair) &&
    pair.length === 2 &&
    typeof pair[0] === 'string' &&
    STAGED.test(pair[0]) &&
    isMapFile(mapId, pair[1])
      ? [[pair[0], pair[1]]]
      : [],
  );
  return pairs.length === renames.length ? { renames: pairs, removes } : null;
}

/** The journal of `folder` for map `mapId`: null for none; throws `ForeignFolder` for one no save of
 *  this build wrote, which a save places whole in one rename. */
async function readJournal(folder: string, mapId: string): Promise<Journal | null> {
  const entry = await presentEntry(join(folder, JOURNAL));
  if (entry === null) return null;
  const journal =
    entry.isFile() && entry.size <= MAX_JOURNAL_BYTES
      ? parseJournal(await readFile(join(folder, JOURNAL), 'utf8'), mapId)
      : null;
  if (journal === null) throw new ForeignFolder({ reason: 'journal' });
  return journal;
}

/**
 * Finishes a save of map `mapId` a crash interrupted in its `folder`: with a journal, every staged file
 * it names still there takes its target's place and the files it names go; without one no file was
 * replaced yet, so the staged files go. The journal goes last. Only regular files are deleted, and
 * only the map's own and the save's staged ones. A journal this build did not write throws
 * `ForeignFolder` and the folder is left as it lies.
 */
export async function rollForward(disk: MapDisk, folder: string, mapId: string): Promise<void> {
  const journal = await readJournal(folder, mapId);
  const staged = (await readdir(folder)).filter((name) => STAGED.test(name));
  if (journal === null && staged.length === 0) return;
  if (journal !== null) await finish(disk, folder, journal, new Set(staged));
  const renamed = new Set(journal?.renames.map(([from]) => from));
  for (const name of staged) if (!renamed.has(name)) await disk.removeFile(join(folder, name));
  if (journal !== null) await disk.removeFile(join(folder, JOURNAL));
  await disk.flushFolder(folder);
}

/** Finishes a save interrupted in the map folder `folder`, one that holds a single map's meta document;
 *  any other folder is no map's and is left as it lies. */
export async function finishSave(disk: MapDisk, folder: string): Promise<void> {
  const mapId = await soleMapId(folder);
  if (mapId !== null) await rollForward(disk, folder, mapId);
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
  for (const name of journal.removes) await disk.removeFile(join(folder, name));
  await disk.flushFolder(folder);
}

/**
 * Writes `writes` into the folder of map `mapId` by file name and deletes `removes`, so that a crash at
 * any step leaves the old files or, once rolled forward, the new ones: each file is staged under a
 * hidden name and flushed, then the journal naming the targets takes its name in one rename, then the
 * renames and deletions run, the meta document first, then the journal goes. A failure before the
 * journal leaves the folder as it was and rejects; one after it rolls forward at once, and rejects only
 * when that fails too, the journal kept for the next read of the folder. Every name must be one of the
 * map's files.
 */
export async function writeLooseFiles(
  disk: MapDisk,
  folder: string,
  mapId: string,
  writes: ReadonlyMap<string, Uint8Array>,
  removes: readonly string[],
): Promise<void> {
  if ([...writes.keys(), ...removes].some((name) => !isMapFile(mapId, name)))
    throw new Error("A save names a file that is not the map's");
  if (writes.size === 0 && removes.length === 0) return;
  await rollForward(disk, folder, mapId);
  // With the meta document first, a crash in the renames leaves a folder that reads as the map's.
  const meta = mapFileName(mapId, MAP_DOCUMENT_SUFFIXES.meta);
  const ordered = [...writes].sort(([a], [b]) => Number(b === meta) - Number(a === meta));
  const renames: (readonly [string, string])[] = [];
  const journalStage = stagedName();
  let placed = false;
  let journaled = false;
  try {
    for (const [name, bytes] of ordered) {
      const staged = stagedName();
      renames.push([staged, name]);
      await disk.create(join(folder, staged), bytes);
    }
    await disk.create(join(folder, journalStage), JSON.stringify({ renames, removes }));
    // The staged names are on the device before the journal that renames them.
    await disk.flushFolder(folder);
    await disk.rename(join(folder, journalStage), join(folder, JOURNAL));
    placed = true;
    await disk.flushFolder(folder);
    journaled = true;
    await finish(disk, folder, { renames, removes }, new Set(renames.map(([from]) => from)));
    await disk.removeFile(join(folder, JOURNAL));
  } catch (error) {
    // Past the journal the save goes through, now or at the next read of the folder.
    if (journaled) return rollForward(disk, folder, mapId);
    await Promise.allSettled([
      ...(placed ? [disk.removeFile(join(folder, JOURNAL))] : []),
      ...[journalStage, ...renames.map(([from]) => from)].map((name) => disk.removeFile(join(folder, name))),
    ]);
    throw error;
  }
  // The save is whole: a failed flush of the journal's removal leaves it to the file system.
  await disk.flushFolder(folder).catch(() => undefined);
}

/** Takes away the files `names` and the save's own staged files and journal from `folder`, a folder a
 *  first write made and failed in; every other entry stays. */
export async function discardWrite(disk: MapDisk, folder: string, names: Iterable<string>): Promise<void> {
  const own = (await readdir(folder)).filter((name) => STAGED.test(name) || name === JOURNAL);
  for (const name of [...names, ...own]) await disk.removeFile(join(folder, name));
}
