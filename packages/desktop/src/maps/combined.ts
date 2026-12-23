import { authorMapsCache, authorMapsRoot, installedMapsRoot, ownTrashRoot } from '../paths.js';
import { type MapDisk, nodeMapDisk } from './disk.js';
import { type AuthorMapCommit, type AuthorMapStore, createAuthorMapStore } from './folders/store.js';
import { parseInstalledMapId } from './installed.js';
import { object } from './manifest.js';
import { createDesktopMapStore, MAX_COMMIT_MAPS } from './store.js';
import { cleanOwnTrash, createRemovalTrash } from './trash.js';
import { createDesktopVersionStore } from './versions.js';

type InstalledStore = ReturnType<typeof createDesktopMapStore>;

/** Whether a write from the page is of an author's map; the store it goes to checks the rest. */
const isAuthorWrite = (item: unknown): boolean => object(object(item).record).source === 'editor';

const isEmptyChange = (raw: unknown): boolean => {
  const { drop, put, expected } = object(raw);
  return Array.isArray(drop) && drop.length === 0 && put === undefined && expected === undefined;
};

/**
 * The one map store the page sees: the author's maps in their folders, every map the game installed
 * or converted in the installed store. A removal goes to both, each passing over a map it does not
 * hold; a commit that writes both stores is two steps, the author's maps first.
 */
export function combinedMapStore(installed: InstalledStore, authors: AuthorMapStore) {
  const holder = async (rawId: unknown) =>
    (await authors.holds(parseInstalledMapId(rawId))) ? authors : installed;
  return {
    folder: installed.folder,
    unreadableCopies: installed.unreadableCopies,
    readSource: installed.readSource,
    list: async () => [...(await installed.list()), ...(await authors.list())],
    readFile: async (rawId: unknown, rawSuffix: unknown) => (await holder(rawId)).readFile(rawId, rawSuffix),
    readMap: async (rawId: unknown, rawPart?: unknown) => (await holder(rawId)).readMap(rawId, rawPart),
    commit: async (
      rawDrop: unknown,
      rawPut: unknown,
      rawSources: unknown = { drop: [] },
    ): Promise<AuthorMapCommit> => {
      if (!Array.isArray(rawDrop) || !Array.isArray(rawPut) || rawDrop.length > MAX_COMMIT_MAPS)
        throw new Error('Invalid map commit');
      const drop = rawDrop.map(parseInstalledMapId);
      const others = rawPut.filter((item) => !isAuthorWrite(item));
      const outcome = await authors.commit(
        drop,
        rawPut.filter((item) => isAuthorWrite(item)),
      );
      if (outcome !== 'committed') return outcome;
      if (drop.length === 0 && others.length === 0 && isEmptyChange(rawSources)) return 'committed';
      return installed.commit(drop, others, rawSources);
    },
  };
}

export type DesktopMapStore = ReturnType<typeof combinedMapStore>;

/** The map stores of the profile in `userData`: what the page sees, the versions, and the author's
 *  maps' own store, which the shell asks to show and rename folders. A map removed from the list uses
 *  only the system's trash; the page keeps it in the app's bin when that refuses it. A map out of the
 *  bin or a version falls back to the profile's own trash, whose old entries a cleanup at start
 *  removes. */
export function createShellMapStores(
  userData: string,
  trash: (path: string) => Promise<void>,
  disk: MapDisk = nodeMapDisk,
) {
  const ownTrash = ownTrashRoot(userData);
  void cleanOwnTrash(ownTrash, Date.now(), disk);
  const removal = createRemovalTrash(ownTrash, trash, disk);
  const authors = createAuthorMapStore(
    authorMapsRoot(userData),
    authorMapsCache(userData),
    (path, fromBin) => (fromBin ? removal.systemOrOwn(path) : removal.fromList(path)),
    disk,
  );
  return {
    authors,
    maps: combinedMapStore(createDesktopMapStore(installedMapsRoot(userData), disk), authors),
    versions: createDesktopVersionStore(authors, (path) => removal.systemOrOwn(path), disk),
  };
}
