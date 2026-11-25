import { IR_VERSION } from '@open-northland/data/ir-version';
import { MapConversionView, mapConversionViewPath } from '@open-northland/data/map-format';
import { fetchJsonOrNull } from '../net.js';
import { LocalImportError } from './client.js';

/** The content rows a local import lifts a map with: the file the content build wrote for this IR
 *  version, the one the catalogue API converts with. */
export async function loadMapConversionView(): Promise<MapConversionView> {
  const raw = await fetchJsonOrNull<unknown>(`/${mapConversionViewPath(IR_VERSION)}`);
  const view = MapConversionView.safeParse(raw);
  if (!view.success) throw new LocalImportError('worker-failed', 'Map conversion data is unavailable');
  return view.data;
}
