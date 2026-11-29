import { type ScriptNames, scriptNames } from '@open-northland/map-import';
import { loadMapConversionView } from '../../../../../content/local-import/view.js';

let loading: Promise<ScriptNames | null> | null = null;

/** The content names a raw line the author edits is read with, loaded once a session; null where the
 *  content offers none, and the line then stays raw. */
export function rawLineNames(): Promise<ScriptNames | null> {
  loading ??= loadMapConversionView().then(
    (view) => scriptNames(view.joins),
    () => null,
  );
  return loading;
}
