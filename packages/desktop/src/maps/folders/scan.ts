import { readdir } from 'node:fs/promises';
import { basename, join } from 'node:path';
import type { MapDocuments } from '@open-northland/map-format';
import { compareMapCopies, type MapCopyVerdict } from '@open-northland/map-import/map-compare';
import { mapZipVersion, VERSION_EXTENSION } from '@open-northland/map-import/map-versions';
import type { EntryProblem, MapsFolderProblem } from '@open-northland/map-import/maps-folder';
import { type MapDisk, presentEntry } from '../disk.js';
import { GENERATIONS, MANIFEST } from '../manifest.js';
import type { FolderEntry, MapsEntry } from './cache.js';
import { documentSuffixes, readMapOf } from './documents.js';
import {
  contentRevision,
  ForeignFolder,
  factsOf,
  filesOf,
  folderDigest,
  mapFilesIn,
  metaFactsOf,
  sameStats,
} from './folder.js';
import { finishSave, JOURNAL } from './journal.js';
import { folderNameBudget, namedFrom, VERSIONS_FOLDER } from './naming.js';
import { mapRecord, storedFilesOf } from './record.js';
import { type FoundEntry, readZipEntry, zipBytes, zipMapFiles } from './zip-entry.js';

/** Files a system puts into a folder it shows, passed over like hidden files; compared in lower case. */
const SYSTEM_FILES: ReadonlySet<string> = new Set(['desktop.ini', 'thumbs.db']);

/** What one scan leaves the next, so an entry that kept its sizes and times is not read again. */
export interface ScanMemory {
  /** The maps found by entry name: the last scan's, the cache's before the first. */
  known: ReadonlyMap<string, MapsEntry>;
  /** The entry name that held each map id, which keeps holding it against a second place. */
  holders: ReadonlyMap<string, string>;
  /** The problem of each entry by name, with what its files looked like when it was found. */
  readonly problems: Map<string, { readonly signature: string; readonly problem: EntryProblem }>;
  /** How a second place of a map stands to the one played, by the digests of the two. */
  readonly verdicts: Map<string, MapCopyVerdict | null>;
}

export const emptyScanMemory = (): ScanMemory => ({
  known: new Map(),
  holders: new Map(),
  problems: new Map(),
  verdicts: new Map(),
});

export interface Scanned {
  /** The one place played of each map id. */
  readonly maps: ReadonlyMap<string, MapsEntry>;
  /** Every map found, by entry name, the second places of a map among them. */
  readonly entries: ReadonlyMap<string, MapsEntry>;
  readonly problems: readonly MapsFolderProblem[];
}

const problem = (found: EntryProblem): FoundEntry => ({ kind: 'problem', problem: found });

/** What the names, sizes and times of a folder's files were, its versions and hidden files but a
 *  journal left out: unchanged, the folder holds what it held. */
async function folderSignature(path: string): Promise<string> {
  const lines: string[] = [];
  for (const name of (await readdir(path)).sort()) {
    if ((name.startsWith('.') && name !== JOURNAL) || name === VERSIONS_FOLDER) continue;
    const entry = await presentEntry(join(path, name));
    if (entry !== null) lines.push(`${name}\0${entry.isDirectory() ? 'dir' : entry.size}\0${entry.mtimeMs}`);
  }
  return lines.join('\n');
}

/** Finishes a save of the game's own in the folder at `path`; the problem of a map folder whose
 *  journal no save of this build wrote, null otherwise. */
async function settled(disk: MapDisk, path: string): Promise<EntryProblem | null> {
  try {
    await finishSave(disk, path);
    return null;
  } catch (error) {
    if (error instanceof ForeignFolder) return error.problem;
    throw error;
  }
}

/**
 * The folder `name` of `root` as a map, its journal finished: `cached` while its map files keep their
 * sizes and times, with only the changed files hashed again while the content is the same, else read
 * and checked whole. A folder renamed by hand keeps the record of the place `movedFrom` gives for its
 * map id while it holds the same files, a name its person gave.
 */
async function readFolderEntry(
  root: string,
  name: string,
  cached: FolderEntry | undefined,
  movedFrom: (mapId: string) => FolderEntry | undefined,
): Promise<FoundEntry> {
  const path = join(root, name);
  let listed: Awaited<ReturnType<typeof mapFilesIn>>;
  try {
    listed = await mapFilesIn(path);
  } catch (error) {
    if (error instanceof ForeignFolder) return problem(error.problem);
    throw error;
  }
  const { mapId, stats } = listed;
  const same = cached?.record.mapId === mapId ? cached : undefined;
  if (same !== undefined && sameStats(same.files, stats)) return { kind: 'map', entry: { ...same, name } };
  const prior = same ?? movedFrom(mapId);
  const read = new Map<Parameters<typeof stats.get>[0], Uint8Array>();
  const files = await factsOf(path, mapId, stats, prior?.files, read);
  const digest = folderDigest(files);
  if (prior !== undefined && digest === folderDigest(prior.files))
    return { kind: 'map', entry: { ...prior, name, named: same?.named ?? false, files } };
  const unread = documentSuffixes(files.keys()).filter((suffix) => !read.has(suffix));
  const map = readMapOf(mapId, new Map([...read, ...(await filesOf(path, mapId, unread))]));
  if (map.kind === 'problem') return map;
  const record = mapRecord(mapId, contentRevision(digest), map.facts, storedFilesOf(files));
  const named = same?.named ?? namedFrom(name, map.facts.ownTitle, mapId, folderNameBudget(root, mapId));
  return { kind: 'map', entry: { kind: 'folder', name, named, record, files } };
}

/** The entry `name` of `root` read as a map, or why it is none; null for one gone since it was listed. */
async function readEntry(
  root: string,
  name: string,
  memory: ScanMemory,
  disk: MapDisk,
  present: ReadonlySet<string>,
): Promise<FoundEntry | null> {
  const path = join(root, name);
  const stat = await presentEntry(path);
  if (stat === null) return null;
  if (stat.isSymbolicLink()) return problem({ reason: 'link', file: null });
  const isZip = stat.isFile() && name.toLowerCase().endsWith(VERSION_EXTENSION);
  if (!stat.isDirectory() && !isZip) return problem({ reason: 'notMap' });
  const known = memory.known.get(name);
  const before = memory.problems.get(name);
  if (isZip) {
    if (before?.signature === fileSignature(stat)) return problem(before.problem);
    return readZipEntry(path, name, stat, known?.kind === 'zip' ? known : undefined);
  }
  const blocked = await settled(disk, path);
  if (blocked !== null) return problem(blocked);
  if (before !== undefined && (await folderSignature(path)) === before.signature)
    return problem(before.problem);
  const movedFrom = (mapId: string): FolderEntry | undefined =>
    [...memory.known.values()].find(
      (entry): entry is FolderEntry =>
        entry.kind === 'folder' && String(entry.record.mapId) === mapId && !present.has(entry.name),
    );
  return readFolderEntry(root, name, known?.kind === 'folder' ? known : undefined, movedFrom);
}

const fileSignature = (stat: { readonly size: number; readonly mtimeMs: number }): string =>
  `${stat.size}\0${stat.mtimeMs}`;

/** What an entry's sizes and times were when its problem was found. */
const signatureOf = async (root: string, name: string): Promise<string> => {
  const entry = await presentEntry(join(root, name));
  if (entry === null) return '';
  return entry.isDirectory() ? folderSignature(join(root, name)) : fileSignature(entry);
};

/** The digest that names what an entry holds. */
const digestOf = (entry: MapsEntry): string =>
  entry.kind === 'zip' ? entry.sha256 : folderDigest(entry.files);

/** `identity.revision` of the map an entry holds, 0 where it does not read. */
async function revisionOf(root: string, entry: MapsEntry): Promise<number> {
  const path = join(root, entry.name);
  try {
    if (entry.kind === 'folder') return (await metaFactsOf(path, String(entry.record.mapId))).revision;
    return (await mapZipVersion(await zipBytes(path)))?.revision ?? 0;
  } catch {
    return 0;
  }
}

/**
 * The place played of one map id among `places`: a folder before a zip, then the place that held it
 * at the last scan, then the higher `identity.revision`, then the first name in code-unit order. The
 * same disk gives the same choice, and a second copy appearing never takes the map from its holder.
 */
async function winnerOf(
  root: string,
  places: readonly MapsEntry[],
  holder: string | undefined,
): Promise<MapsEntry> {
  const folders = places.filter((entry) => entry.kind === 'folder');
  const pool = [...(folders.length > 0 ? folders : places)].sort((a, b) => (a.name < b.name ? -1 : 1));
  const held = pool.find((entry) => entry.name === holder);
  if (held !== undefined || pool.length === 1) return held ?? (pool[0] as MapsEntry);
  const revisions = await Promise.all(pool.map((entry) => revisionOf(root, entry)));
  const highest = Math.max(...revisions);
  return pool[revisions.indexOf(highest)] as MapsEntry;
}

/** The documents of the map an entry holds; null where they no longer read. */
async function documentsOf(root: string, entry: MapsEntry): Promise<MapDocuments | null> {
  const mapId = String(entry.record.mapId);
  const path = join(root, entry.name);
  const files =
    entry.kind === 'folder' ? await filesOf(path, mapId, documentSuffixes(entry.files.keys())) : null;
  const zip = files === null ? await zipMapFiles(await zipBytes(path)) : null;
  const read = files ?? (zip !== null && 'files' in zip ? zip.files : null);
  if (read === null) return null;
  const map = readMapOf(mapId, read);
  return map.kind === 'read' ? map.documents : null;
}

/** How the copy `loser` holds stands to the one `winner` holds; null where either does not read. */
async function verdictOf(
  root: string,
  loser: MapsEntry,
  winner: MapsEntry,
  memory: ScanMemory,
): Promise<MapCopyVerdict | null> {
  const key = `${digestOf(loser)} ${digestOf(winner)}`;
  if (memory.verdicts.has(key)) return memory.verdicts.get(key) ?? null;
  let verdict: MapCopyVerdict | null = null;
  try {
    const [incoming, held] = await Promise.all([documentsOf(root, loser), documentsOf(root, winner)]);
    if (incoming !== null && held !== null) verdict = compareMapCopies(incoming, held).verdict;
  } catch {
    verdict = null;
  }
  memory.verdicts.set(key, verdict);
  return verdict;
}

/** The names in the maps folder `root`, none while it is missing; the problem of a root that is a
 *  link or that the disk refuses to list, which only the maps folder's entries then share. */
async function rootNames(root: string): Promise<string[] | EntryProblem> {
  try {
    const entry = await presentEntry(root);
    if (entry === null) return [];
    if (entry.isSymbolicLink()) return { reason: 'link', file: null };
    if (!entry.isDirectory()) return { reason: 'notMap' };
    return await readdir(root);
  } catch {
    return { reason: 'unreadable' };
  }
}

/**
 * The top level of the maps folder `root`: each folder and each `.zip` read as a map, everything else
 * and what does not read listed as a problem. Hidden entries and the system's own files are passed
 * over, and nothing inside a map folder but its map files is read: `Versions/` never. An entry that
 * kept its sizes and times since `memory` saw it is not read again. Updates `memory` for the next
 * scan; writes only where a whole journal of the game's own save is finished.
 */
export async function scanMapsFolder(root: string, disk: MapDisk, memory: ScanMemory): Promise<Scanned> {
  const entries = new Map<string, MapsEntry>();
  const problems: MapsFolderProblem[] = [];
  const found = new Map<string, EntryProblem>();
  const listedRoot = await rootNames(root);
  if (!Array.isArray(listedRoot))
    return { maps: new Map(), entries, problems: [{ ...listedRoot, name: basename(root) }] };
  const names = listedRoot.sort();
  const present = new Set(names);
  const olderStore =
    present.has(MANIFEST) && (await presentEntry(join(root, MANIFEST)).catch(() => null))?.isFile();
  for (const name of names) {
    if (name.startsWith('.') || SYSTEM_FILES.has(name.toLowerCase())) continue;
    // An older build's installed store that could not be moved away (`store-move.ts`) is no map.
    if (olderStore && (name === MANIFEST || name === GENERATIONS)) continue;
    let read: FoundEntry | null;
    try {
      read = await readEntry(root, name, memory, disk, present);
    } catch {
      read = problem({ reason: 'unreadable' });
    }
    if (read === null) continue;
    if (read.kind === 'map') entries.set(name, read.entry);
    else found.set(name, read.problem);
  }
  const byId = new Map<string, MapsEntry[]>();
  for (const entry of entries.values()) {
    const mapId = String(entry.record.mapId);
    byId.set(mapId, [...(byId.get(mapId) ?? []), entry]);
  }
  const maps = new Map<string, MapsEntry>();
  for (const [mapId, places] of byId) {
    const winner = await winnerOf(root, places, memory.holders.get(mapId));
    maps.set(mapId, winner);
    for (const loser of places)
      if (loser !== winner)
        problems.push({
          name: loser.name,
          reason: 'sameMap',
          sameAs: winner.name,
          comparison: await verdictOf(root, loser, winner, memory),
        });
  }
  const remembered = new Map(memory.problems);
  memory.problems.clear();
  for (const [name, entryProblem] of found) {
    problems.push({ ...entryProblem, name });
    const before = remembered.get(name);
    // A refused read keeps its sizes and times once the permission changes: it is tried every scan.
    if (entryProblem.reason === 'unreadable') continue;
    const signature =
      before?.problem === entryProblem ? before.signature : await signatureOf(root, name).catch(() => '');
    if (signature !== '') memory.problems.set(name, { signature, problem: entryProblem });
  }
  memory.known = entries;
  memory.holders = new Map([...maps].map(([mapId, entry]) => [mapId, entry.name]));
  problems.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return { maps, entries, problems };
}
