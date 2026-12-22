import { MAP_FORMAT_VERSION, type MapFileSuffix } from '@open-northland/map-format';
import type { VersionKind } from '@open-northland/map-import/map-versions';
import { diag } from '@open-northland/platform/log';
import { mapFormatZip } from '../library/format-zip.js';
import { type MapVersionStore, prunedVersions, type VersionPut } from './store.js';

/**
 * Makes a version of map `mapId` from `files`, every file as its store serves it: the zip its export
 * writes, stored as `kind` at `madeAt`; then removes the automatic versions `prunedVersions` names.
 * A prune that fails leaves them for the next one. The caller decides what a failed write means.
 */
export async function makeVersion(
  versions: MapVersionStore,
  mapId: string,
  files: ReadonlyMap<MapFileSuffix, Uint8Array>,
  kind: VersionKind,
  madeAt: number,
): Promise<VersionPut> {
  const made = await versions.put(mapId, kind, mapFormatZip(mapId, files), madeAt);
  if (made.kind !== 'made' || kind.kind === 'manual') return made;
  try {
    for (const version of prunedVersions(await versions.list(mapId), MAP_FORMAT_VERSION)) {
      // A clock set back dates the version just made before the others: it is still the copy asked for.
      if (version.name === made.version.name) continue;
      if ((await versions.remove(mapId, version.name)) === 'failed')
        diag.warn('content', 'an automatic version was not pruned', { mapId, name: version.name });
    }
  } catch (error) {
    diag.warn('content', 'automatic versions were not pruned', { mapId, error: String(error) });
  }
  return made;
}
