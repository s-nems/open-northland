import { setHidden, setTip, write } from '../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import type { MapSaver } from '../../save/saver.js';
import type { OpenMapVersions } from '../../versions/open-map.js';
import { versionsButtonText } from '../../versions/panel-view.js';

/** The top bar's versions button beside the map's name: the working copy's version, „1.0 + zmiany”
 *  once it changed, or „Wersje” before one was named; hidden while the library holds no copy of the
 *  map. It follows every save and edit. */
export function followVersionsButton(
  control: HTMLButtonElement,
  label: HTMLElement,
  words: EditorMessages['versions'],
  versions: OpenMapVersions,
  saver: Pick<MapSaver, 'stored'>,
): () => void {
  const show = (): void => {
    const text = versionsButtonText(versions.working().version, words);
    write(label, text.label);
    setTip(control, text.tip);
    setHidden(control, !saver.stored);
  };
  show();
  return versions.listen(show);
}
