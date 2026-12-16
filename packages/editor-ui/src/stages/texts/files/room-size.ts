import type { EnvelopeMeasure, EnvelopeWriter } from '@open-northland/content/transfer/index';
import type { AssetId } from '@open-northland/data';
import { decodedTerrainOf, type MapModel } from '@open-northland/editor/model';
import { assetKindOf, encodeTerrain, type MapAssetFile } from '@open-northland/map-format';
import { diag } from '@open-northland/platform/log';

/** How the measure of what a room sends stands: under way before the first one ends, failed before
 *  any ended, or the bytes of the last one: the documents and every file but the films. */
export type RoomSizeState =
  | { readonly kind: 'measuring' }
  | { readonly kind: 'failed' }
  | { readonly kind: 'measured'; readonly bytes: number };

/** What a room would send a joining player for the map as it stands. */
export interface RoomSize {
  /** The last measure; asks for a new one when the map changed since. */
  current(): RoomSizeState;
  /** The first file but a film that the map lists and whose bytes the editor lacks: the room then
   *  sends the documents alone, and that is what is measured. */
  missing(): AssetId | null;
  /** The films the room leaves behind for want of room as the last measure found them, in the order
   *  the map lists them; null until a measure ended. A film the editor lacks is a missing file. The
   *  films' check asks after every edit, so this measures again only once the map's files changed: an
   *  edit to the documents alone keeps the last measure until „Pliki” asks for the current one. */
  leftBehind(): readonly AssetId[] | null;
  /** `measured` hears each new measure, until the returned call. */
  listen(measured: () => void): () => void;
  dispose(): void;
}

/**
 * What the room envelope of `model`'s main map and its files would hold, as the room measures it: the
 * compressed bytes of the documents and every file but the films (the bar „Pokój”), and the films that
 * do not fit beside them (the films' check in a room). It is measured again once asked after a
 * change, and the last measure stays meanwhile.
 */
export function createRoomSize(model: MapModel, room: Pick<EnvelopeWriter, 'measure' | 'dispose'>): RoomSize {
  let state: RoomSizeState = { kind: 'measuring' };
  let behind: readonly AssetId[] | null = null;
  /** The generation of the map the last measure took, and its files. */
  let measuredAt: number | null = null;
  let measuredAssets: MapModel['meta']['assets'] | null = null;
  let measuring = false;
  let disposed = false;
  const listeners = new Set<() => void>();
  const missing = (): AssetId | null =>
    model.meta.assets.find(
      (asset) => assetKindOf(asset.type) !== 'film' && model.assetFiles.get(asset.id) === undefined,
    )?.id ?? null;

  async function measure(generation: number): Promise<void> {
    measuring = true;
    const { main, meta } = model;
    measuredAssets = meta.assets;
    // The measure leaves out what a room would: every file for a missing one, a missing film alone.
    const files = new Map<string, MapAssetFile>();
    for (const asset of meta.assets) {
      const file = model.assetFiles.get(asset.id);
      if (file !== undefined) files.set(asset.id, file);
    }
    let found: EnvelopeMeasure | null = null;
    try {
      const documents = {
        map: encodeTerrain(decodedTerrainOf(main.terrain)),
        script: main.script,
        texts: main.texts,
        briefing: main.briefing,
        meta,
      };
      found = await room.measure(meta.header.map, documents, meta.assets, files);
    } catch (error) {
      diag.warn('content', 'room size not measured', { error: String(error) });
    }
    if (found !== null) {
      state = { kind: 'measured', bytes: found.bytes };
      behind = found.filmsLeftOut.filter((id) => model.assetFiles.get(id) !== undefined);
    } else if (state.kind === 'measuring') state = { kind: 'failed' };
    measuredAt = generation;
    measuring = false;
    if (disposed) return;
    for (const listener of [...listeners]) listener();
  }

  const current = (): RoomSizeState => {
    const generation = model.generation;
    if (!disposed && measuredAt !== generation && !measuring) void measure(generation);
    return state;
  };
  return {
    current,
    missing,
    leftBehind() {
      if (model.meta.assets !== measuredAssets) current();
      return behind;
    },
    listen(measured) {
      listeners.add(measured);
      return () => listeners.delete(measured);
    },
    dispose() {
      disposed = true;
      listeners.clear();
      room.dispose();
    },
  };
}
