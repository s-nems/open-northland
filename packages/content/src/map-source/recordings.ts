import type { MapRecordingLoader } from '@open-northland/audio';
import { diag } from '@open-northland/platform/log';
import type { ContentFetch } from '../url.js';
import { assetFileSuffix, type MapFileSource, mapFilePath } from './files.js';

/** The bytes of the map's recording `asset` read through `files`, or null when it is missing or
 *  unreadable; `use` names what reads it in the log. */
export async function loadRecording(
  mapId: string,
  asset: string,
  files: ContentFetch,
  use: string,
): Promise<Uint8Array | null> {
  const path = mapFilePath(mapId, assetFileSuffix({ id: asset, type: 'audio/ogg' }));
  try {
    const response = await files(path);
    if (response.ok) return new Uint8Array(await response.arrayBuffer());
    diag.warn('content', `${use} missing`, { path, status: response.status });
    return null;
  } catch (error) {
    diag.warn('content', `${use} unreadable`, { path, error: String(error) });
    return null;
  }
}

/** Reads the map's recordings its music and rules play from its `files`; null without files. */
export function mapRecordingLoader(files: MapFileSource | null): MapRecordingLoader | null {
  if (files === null) return null;
  return (asset) => loadRecording(files.mapId, asset, files.fetch, 'map recording');
}
