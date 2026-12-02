import type { AssetId } from '@open-northland/data';
import { encodeTerrain, type MapAssetFile } from '@open-northland/data/map-format';
import { decodedTerrainOf, type MapModel } from '@open-northland/editor/model';
import type { EnvelopeWriter } from '../../../../content/transfer/index.js';
import { diag } from '../../../../diag/log.js';

/** How the measure of what a room sends stands: under way before the first one ends, failed before
 *  any ended, or the bytes of the last one. */
export type RoomSizeState =
  | { readonly kind: 'measuring' }
  | { readonly kind: 'failed' }
  | { readonly kind: 'measured'; readonly bytes: number };

/** What a room would send a joining player for the map as it stands. */
export interface RoomSize {
  /** The last measure; asks for a new one when the map changed since. */
  current(): RoomSizeState;
  /** The first file the map lists whose bytes the editor lacks: the room then sends the documents
   *  alone, and that is what is measured. */
  missing(): AssetId | null;
  dispose(): void;
}

/**
 * The compressed size of the room envelope of `model`'s main map and the files it lists (the bar „Pokój”),
 * off the documents and files the editor holds. It is measured again once asked after a change and the last
 * measure stays meanwhile; `measured` hears each new one. When a listed file's bytes are missing the room
 * sends no file, and the documents alone are measured.
 */
export function createRoomSize(
  model: MapModel,
  room: Pick<EnvelopeWriter, 'measure' | 'dispose'>,
  measured: () => void,
): RoomSize {
  let state: RoomSizeState = { kind: 'measuring' };
  /** The generation of the map the last measure took. */
  let measuredAt: number | null = null;
  let measuring = false;
  let disposed = false;
  const missing = (): AssetId | null =>
    model.meta.assets.find((asset) => model.assetFiles.get(asset.id) === undefined)?.id ?? null;

  async function measure(generation: number): Promise<void> {
    measuring = true;
    const { main, meta } = model;
    const files = new Map<string, MapAssetFile>();
    if (missing() === null)
      for (const asset of meta.assets) {
        const file = model.assetFiles.get(asset.id);
        if (file !== undefined) files.set(asset.id, file);
      }
    let bytes: number | null = null;
    try {
      const documents = {
        map: encodeTerrain(decodedTerrainOf(main.terrain)),
        script: main.script,
        texts: main.texts,
        briefing: main.briefing,
        meta,
      };
      bytes = await room.measure(meta.header.map, documents, files);
    } catch (error) {
      diag.warn('content', 'room size not measured', { error: String(error) });
    }
    if (bytes !== null) state = { kind: 'measured', bytes };
    else if (state.kind === 'measuring') state = { kind: 'failed' };
    measuredAt = generation;
    measuring = false;
    if (!disposed) measured();
  }

  return {
    current() {
      const generation = model.generation;
      if (!disposed && measuredAt !== generation && !measuring) void measure(generation);
      return state;
    },
    missing,
    dispose() {
      disposed = true;
      room.dispose();
    },
  };
}
