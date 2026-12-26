import type { MapVersionEntry, VersionKind } from '@open-northland/map-import/map-versions';

/** How a version's write ended: made, refused for want of room (the browser's quota or a full disk),
 *  or failed otherwise with the platform's reason. */
export type VersionPut =
  | { readonly kind: 'made'; readonly version: MapVersionEntry }
  | { readonly kind: 'full' }
  | { readonly kind: 'failed'; readonly message: string };

/** How a removal ended: gone (on desktop into the system's trash), or kept where it lay. */
export type VersionRemoval = 'removed' | 'failed';

/**
 * The versions of the author's maps, each the export zip of its map, kept by map id beside the map
 * store and outside what it serves. A map's versions leave only with the map itself.
 */
export interface MapVersionStore {
  /** The versions of `mapId`, the newest made first. */
  list(mapId: string): Promise<readonly MapVersionEntry[]>;
  /** Stores `zip`, the zip of map `mapId`, made at `madeAt` (ms since the epoch), under a name no other
   *  version of the map holds. Never rejects: a zip of no map or of another map `failed`. */
  put(mapId: string, kind: VersionKind, zip: Uint8Array, madeAt: number): Promise<VersionPut>;
  /** The zip of version `name`, byte for byte as stored; null for a name the map holds none of. */
  read(mapId: string, name: string): Promise<Uint8Array | null>;
  remove(mapId: string, name: string): Promise<VersionRemoval>;
}

/** How many automatic versions of a map stay beside the newest of each other format: a design value. */
export const KEPT_AUTO_VERSIONS = 5;

/** The bytes a map's automatic versions may hold together: a design value. Each version is a whole
 *  zip, so `KEPT_AUTO_VERSIONS` of a map with films (up to 64 MiB of films beside 24 MiB of other
 *  files) would hold over 400 MiB; this keeps two of them. A map without films, at most 24 MiB of
 *  pictures and recordings beside documents that compress to a few MiB, keeps all it kept before.
 *  The newest copy of each older map format stays outside it. One value serves both builds: a
 *  browser grants a site a share of its disk, and a version it has no room for is refused as `full`.
 */
export const AUTO_VERSIONS_BUDGET_BYTES = 256 * 1024 * 1024;

/** The newest made first; a tie by name, so the order never depends on how a store listed them. */
export function newestFirst(a: MapVersionEntry, b: MapVersionEntry): number {
  return b.madeAt - a.madeAt || (a.name < b.name ? 1 : a.name > b.name ? -1 : 0);
}

/** `made` and the other `versions` in the order they were made, the newest first. One dated after `made`
 *  was made before the clock was set back: it ranks among the others by its map's revision, which every
 *  save raises and only a file put in the map's place may lower. */
function inOrderMade(versions: readonly MapVersionEntry[], made: MapVersionEntry): MapVersionEntry[] {
  const others = versions.filter((version) => version.name !== made.name).sort(newestFirst);
  const ahead = others.filter((version) => version.madeAt > made.madeAt);
  const order = [made];
  for (const version of others.slice(ahead.length)) {
    while (ahead[0] !== undefined && (ahead[0].revision ?? 0) > (version.revision ?? 0))
      order.push(...ahead.splice(0, 1));
    order.push(version);
  }
  return [...order, ...ahead];
}

/**
 * The automatic versions a prune removes of `versions`, one map's, once `made` was made: all but the newest
 * `KEPT_AUTO_VERSIONS` and the newest one of each map format other than `currentFormat`, the only way
 * back from before a migration; of the newest, the oldest past `AUTO_VERSIONS_BUDGET_BYTES`, the newest
 * one always staying. The copy of an older format and a named version are never pruned for the budget
 * and count against none.
 */
export function prunedVersions(
  versions: readonly MapVersionEntry[],
  made: MapVersionEntry,
  currentFormat: number,
): readonly MapVersionEntry[] {
  const autos = inOrderMade(
    versions.filter((version) => version.kind === 'auto'),
    made,
  );
  const kept = new Set<MapVersionEntry>();
  const formats = new Set<number>();
  for (const version of autos) {
    if (version.mapFormat === currentFormat || formats.has(version.mapFormat)) continue;
    formats.add(version.mapFormat);
    kept.add(version);
  }
  let bytes = 0;
  for (const [at, version] of autos.slice(0, KEPT_AUTO_VERSIONS).entries()) {
    if (kept.has(version)) continue;
    bytes += version.size;
    if (at > 0 && bytes > AUTO_VERSIONS_BUDGET_BYTES) break;
    kept.add(version);
  }
  return autos.filter((version) => !kept.has(version));
}
