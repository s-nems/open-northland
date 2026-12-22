import { mapAssetsProblem } from '@open-northland/content/map-source/asset-check';
import {
  type CheckedStage,
  checkedStage,
  InstalledMapChangedError,
  inBin,
  MapStorageFullError,
} from '@open-northland/content/map-source/installed';
import type { AssetId } from '@open-northland/data';
import { restoredIdentity, type SaveStamp, saveMap } from '@open-northland/editor/io';
import { editableMeta, openMapModel, readEditorDocument } from '@open-northland/editor/model';
import {
  assetOfSuffix,
  editorDocumentSuffix,
  type FormatStep,
  MAP_DOCUMENT_SUFFIXES,
  MAP_FORMAT_VERSION,
  type MapAssetFile,
  type MapFileSuffix,
  MetaDocument,
  storedMapOf,
  validateMap,
  versionEnvelope,
} from '@open-northland/map-format';
import type { VersionKind } from '@open-northland/map-import/map-versions';
import { type MapZipRefusal, readMapZip } from '@open-northland/map-import/map-zip';
import type { ImportInto } from '../library/zip.js';
import { editorRecord, savedFiles } from '../save/record.js';
import { makeVersion } from './make.js';
import type { VersionPut } from './store.js';

const BEFORE_RESTORE: VersionKind = { kind: 'auto', reason: 'beforeRestore' };

/**
 * Why a version was not restored; the stored map is as it was:
 * - `removed`: the library holds the map no more, or holds it in the bin;
 * - `missing`: the map holds no version of that name;
 * - `zip`, `unreadable`, `assets`, `language`: the version's zip does not read as the map, as an
 *   import of it would refuse it;
 * - `newer`: the version is in a map format later than this build's;
 * - `notKept`: the map as it is stored could not be kept as a version first;
 * - `changed`: the map was saved meanwhile; `full` and `failed`: the store refused the write.
 */
export type RestoreFailure =
  | { readonly kind: 'removed' | 'missing' | 'assets' | 'changed' }
  | { readonly kind: 'zip'; readonly refusal: MapZipRefusal }
  | { readonly kind: 'unreadable'; readonly stage: CheckedStage }
  | { readonly kind: 'language'; readonly language: string }
  | { readonly kind: 'newer'; readonly format: number }
  | { readonly kind: 'notKept'; readonly put: Exclude<VersionPut, { readonly kind: 'made' }> }
  | { readonly kind: 'full'; readonly where: 'browser' | 'disk'; readonly needs: number }
  | { readonly kind: 'failed'; readonly message: string };

/** A restore refused, with what the author is told. */
export class RestoreRefused extends Error {
  constructor(readonly failure: RestoreFailure) {
    super(`The version was not restored (${failure.kind})`);
  }
}

const refuse = (failure: RestoreFailure): never => {
  throw new RestoreRefused(failure);
};

/** What a restore puts back: version `name` of map `mapId`, the save stamped `stamp`, its record at
 *  store revision `storeRevision`. */
export interface RestoreOrder {
  readonly mapId: string;
  readonly name: string;
  readonly stamp: SaveStamp;
  readonly storeRevision: string;
}

/**
 * Puts the documents and assets of a version back as the map's working copy, under the same id and
 * at the identity `restoredIdentity` gives. The version reads as an import reads a map's zip, an
 * older format lifted by `steps`. Before the write the map as it is stored is kept as an automatic
 * version, whose name it answers; a restore that cannot keep it writes nothing.
 */
export async function restoreVersion(
  into: ImportInto,
  order: RestoreOrder,
  now: number,
  steps?: readonly FormatStep[],
): Promise<string> {
  const { store, versions, fullOf } = into.save;
  const record = (await store.list()).find((item) => item.mapId === order.mapId && item.source === 'editor');
  if (record === undefined || inBin(record)) return refuse({ kind: 'removed' });
  const zip = await versions.read(order.mapId, order.name);
  if (zip === null) return refuse({ kind: 'missing' });
  const read = await readMapZip(zip);
  if (!read.ok) return refuse({ kind: 'zip', refusal: read.refusal });
  if (read.mapId !== order.mapId) return refuse({ kind: 'zip', refusal: 'damaged' });
  const format = versionEnvelope(read.texts.get(MAP_DOCUMENT_SUFFIXES.meta) ?? '')?.format;
  if (format !== undefined && format > MAP_FORMAT_VERSION) return refuse({ kind: 'newer', format });
  const checked = validateMap(
    { copy: 'whole', ...storedMapOf(read.texts), assets: read.assets },
    into.names,
    steps,
  );
  const { map } = checked;
  if (map === null)
    return refuse(
      checked.ok ? { kind: 'zip', refusal: 'damaged' } : { kind: 'unreadable', stage: checkedStage(checked) },
    );
  if (!editableMeta(map.meta)) return refuse({ kind: 'language', language: map.meta.language });
  const held = new Map<AssetId, MapAssetFile>();
  for (const { id } of map.meta.assets) {
    const file = read.assets.get(id);
    if (file !== undefined) held.set(id, file);
  }
  if (mapAssetsProblem(map.meta.assets, held) !== null) return refuse({ kind: 'assets' });

  const current = await store.servedFiles(record);
  const currentMeta = current.get(MAP_DOCUMENT_SUFFIXES.meta);
  if (currentMeta === undefined) throw new Error('The stored map has no meta document');
  const kept = await makeVersion(versions, order.mapId, current, BEFORE_RESTORE, now);
  if (kept.kind !== 'made') return refuse({ kind: 'notKept', put: kept });

  const { identity } = MetaDocument.parse(JSON.parse(new TextDecoder().decode(currentMeta)));
  const editorText = read.texts.get(editorDocumentSuffix(null));
  const editor = editorText === undefined ? null : readEditorDocument(editorText);
  const model = openMapModel(
    {
      ...map,
      meta: { ...map.meta, identity: restoredIdentity(identity, map.meta.identity, order.stamp) },
      ...(editor?.kind === 'read' ? { editor: editor.document } : {}),
    },
    held,
  );
  const save = await saveMap(model, [], null, {
    stamp: order.stamp,
    assetFile: (id) => held.get(id),
    content: into.content,
  });
  if (save === null) throw new Error('a restore wrote no document');
  const files = savedFiles(save, editor?.kind === 'dropped' ? editorText : undefined);
  const sizes = new Map<MapFileSuffix, number>(
    [...files].map(([suffix, bytes]) => [suffix, bytes.byteLength]),
  );
  const restored = editorRecord(model, save, sizes, order.storeRevision, now, {
    names: into.names,
    release: order.stamp.release,
  });
  // An asset's file is named by its bytes: one the store holds stays as it is.
  const written = new Map(
    [...files].filter(([suffix]) => assetOfSuffix(suffix) === null || !record.suffixes.includes(suffix)),
  );
  try {
    await store.update(restored, written, record.revision);
  } catch (error) {
    if (error instanceof InstalledMapChangedError) return refuse({ kind: 'changed' });
    if (error instanceof MapStorageFullError)
      return refuse({ kind: 'full', where: fullOf, needs: restored.size });
    throw error;
  }
  return kept.version.name;
}
