import { type EnvelopeWriter, MAX_MAP_TRANSFER_BYTES } from '@open-northland/content/transfer/index';
import type { AssetId } from '@open-northland/data';
import { decodedTerrainOf, type MapModel } from '@open-northland/editor/model';
import { type Asset, assetKindOf, encodeTerrain, type MapAssetFile } from '@open-northland/map-format';
import { diag } from '@open-northland/platform/log';

/** How the measure of what a room sends stands: under way before the first one ends, failed before
 *  any ended, or the bytes of the last one. */
export type RoomSizeState =
  | { readonly kind: 'measuring' }
  | { readonly kind: 'failed' }
  | { readonly kind: 'measured'; readonly bytes: number };

/** What a room would send a joining player for the map as it stands. */
export interface RoomSize {
  /** The last measure of the documents and every file but the films; asks for a new one when the
   *  map changed since. */
  current(): RoomSizeState;
  /** The first file but a film that the map lists and whose bytes the editor lacks: the room then
   *  sends the documents alone, and that is what is measured. */
  missing(): AssetId | null;
  /** The films a room leaves behind beside the last measure, in the order the map lists them; null
   *  until a measure ended. */
  leftBehind(): readonly AssetId[] | null;
  /** `measured` hears each new measure, until the returned call. */
  listen(measured: () => void): () => void;
  dispose(): void;
}

/**
 * The films a room leaves behind, a stand-in for the room's own rule until the room states it: each
 * film, in the order the map lists them, travels while its stored bytes fit the relay limit beside
 * the compressed documents and other files (`base`) and the films before it that travel. A film whose
 * bytes the editor lacks stays behind.
 */
export function filmsLeftBehind(
  base: number,
  films: readonly Pick<Asset, 'id' | 'bytes'>[],
  held: (id: AssetId) => boolean,
  limit: number = MAX_MAP_TRANSFER_BYTES,
): AssetId[] {
  let sent = base;
  const behind: AssetId[] = [];
  for (const film of films) {
    if (held(film.id) && sent + film.bytes <= limit) sent += film.bytes;
    else behind.push(film.id);
  }
  return behind;
}

/**
 * The compressed size of the room envelope of `model`'s main map and every file it lists but its
 * films (the bar „Pokój” and the films' check in a room). It is measured again once asked after a
 * change, and the last measure stays meanwhile.
 */
export function createRoomSize(model: MapModel, room: Pick<EnvelopeWriter, 'measure' | 'dispose'>): RoomSize {
  let state: RoomSizeState = { kind: 'measuring' };
  /** The generation of the map the last measure took. */
  let measuredAt: number | null = null;
  let measuring = false;
  let disposed = false;
  const listeners = new Set<() => void>();
  const others = (): Asset[] => model.meta.assets.filter((asset) => assetKindOf(asset.type) !== 'film');
  const missing = (): AssetId | null =>
    others().find((asset) => model.assetFiles.get(asset.id) === undefined)?.id ?? null;

  async function measure(generation: number): Promise<void> {
    measuring = true;
    const { main, meta } = model;
    const files = new Map<string, MapAssetFile>();
    if (missing() === null)
      for (const asset of others()) {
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
      bytes = (await room.measure(meta.header.map, documents, meta.assets, files))?.bytes ?? null;
    } catch (error) {
      diag.warn('content', 'room size not measured', { error: String(error) });
    }
    if (bytes !== null) state = { kind: 'measured', bytes };
    else if (state.kind === 'measuring') state = { kind: 'failed' };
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
      const now = current();
      if (now.kind !== 'measured') return null;
      const films = model.meta.assets.filter((asset) => assetKindOf(asset.type) === 'film');
      return filmsLeftBehind(now.bytes, films, (id) => model.assetFiles.get(id) !== undefined);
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
