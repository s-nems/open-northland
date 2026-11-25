import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { MapConversionView, mapConversionViewPath } from '@open-northland/data/map-format';
import type { Log } from '../catalog/thumbnails.js';
import { errorMessage } from '../log.js';
import { isMissing } from '../store.js';
import type { ArchiveConverter } from './worker-converter.js';

/** The map conversion view of IR version `irVersion`, which the deployment copies from the content
 *  build into the data directory at the same path. Throws when it is absent or no view. */
export async function readConversionView(dataDir: string, irVersion: number): Promise<MapConversionView> {
  const path = join(dataDir, mapConversionViewPath(irVersion));
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (error) {
    if (isMissing(error))
      throw new Error(`no map conversion view at ${path}; copy it from the content build of IR ${irVersion}`);
    throw error;
  }
  return MapConversionView.parse(JSON.parse(text));
}

/**
 * The converter `converterOf` makes over the view of IR `irVersion` in `dataDir`, or null without a
 * readable view: the reason is logged once here, and the service then converts nothing while the rest
 * of the API serves.
 */
export async function viewConverter(
  dataDir: string,
  irVersion: number,
  converterOf: (view: MapConversionView) => ArchiveConverter,
  log: Log,
): Promise<ArchiveConverter | null> {
  try {
    return converterOf(await readConversionView(dataDir, irVersion));
  } catch (error) {
    log('map conversions refused', { error: errorMessage(error) });
    return null;
  }
}
