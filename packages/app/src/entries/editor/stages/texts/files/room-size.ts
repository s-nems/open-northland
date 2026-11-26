import { encodeTerrain, type MapAssetFile } from '@open-northland/data/map-format';
import { decodedTerrainOf, type MapModel } from '@open-northland/editor/model';
import { mapEnvelopeBytes } from '../../../../../content/transfer/index.js';
import { diag } from '../../../../../diag/log.js';

/** What a room would send a joining player for the map as it stands: the bytes of its gzip. */
export interface RoomSize {
  /** The last measure, null before the first ends; asks for a new one when the map changed since. */
  current(): number | null;
  dispose(): void;
}

/**
 * The compressed size of the room envelope of `model`'s main map and the files it lists (UI.md
 * „Pliki”, the bar „Pokój”), measured again after a change once asked, off the documents and files
 * the editor holds; `measured` hears each new measure. A listed file whose bytes the editor lacks
 * travels in no envelope and is not counted.
 */
export function createRoomSize(model: MapModel, measured: () => void): RoomSize {
  let bytes: number | null = null;
  /** The generation the last measure took, and the one a measure under way takes. */
  let measuredAt: number | null = null;
  let measuring: number | null = null;
  let disposed = false;

  async function measure(generation: number): Promise<void> {
    measuring = generation;
    const { main, meta } = model;
    const files = new Map<string, MapAssetFile>();
    for (const asset of meta.assets) {
      const file = model.assetFiles.get(asset.id);
      if (file !== undefined) files.set(asset.id, file);
    }
    const documents = {
      map: encodeTerrain(decodedTerrainOf(main.terrain)),
      script: main.script,
      strings: main.strings,
      briefing: main.briefing,
      meta,
    };
    try {
      bytes = await mapEnvelopeBytes(meta.identity.id, documents, files);
    } catch (error) {
      diag.warn('content', 'room size not measured', { error: String(error) });
    }
    measuredAt = generation;
    measuring = null;
    if (!disposed) measured();
  }

  return {
    current() {
      const generation = model.generation;
      if (!disposed && measuredAt !== generation && measuring === null) void measure(generation);
      return bytes;
    },
    dispose() {
      disposed = true;
    },
  };
}
