import { currentLocale } from '@open-northland/i18n';
import { carriedParams, formatSearch } from '@open-northland/platform/url-params';
import { type NewMapRefusal, readNewMapRequest } from '../editor/address.js';
import { mountMapBootCard } from '../editor/boot-card.js';
import { NEW_MAP_GROUNDS, sideRefusalText } from '../editor/first-screen/request.js';
import { showEditorNotice } from '../editor/notice.js';
import { type EditorMessages, loadEditorMessages } from '../i18n/editor/index.js';
import { swapToEntry } from '../launch.js';
import { presentationPack } from '../presentation/pack.js';
import type { EntryRunner } from '../routes.js';
import '../editor/editor.css';
// After the editor's stylesheet, so a direct editor load links it ahead of the shared HUD stylesheet.
import { EDITOR_PARAM } from '@open-northland/world-view/address/editor-address';

/** The `?editor` entry, its words loaded with it, so the screen it replaces holds the frame for both:
 *  a map named by `?editor=<id>`, a new map `?new` asks for, or else the first screen. A map's loading
 *  card is up before the view's code loads, which it waits for. */
export async function loadEditor(): Promise<EntryRunner> {
  const words = await loadEditorMessages(currentLocale());
  return async (canvas, params) => {
    const mapId = params.get(EDITOR_PARAM) ?? '';
    const request = mapId === '' ? readNewMapRequest(params, NEW_MAP_GROUNDS) : null;
    if (mapId === '' && request === null) {
      const { openFirstScreen } = await import('../editor/first-screen/open.js');
      await openFirstScreen(canvas, words, swapToEntry);
      return;
    }
    if (request !== null && 'refused' in request) {
      const firstScreen = carriedParams();
      firstScreen.set(EDITOR_PARAM, '');
      showEditorNotice(
        canvas,
        words,
        swapToEntry,
        [
          { kind: 'note', text: words.first.refused.title },
          { kind: 'note', text: refusalText(request, words) },
        ],
        { label: words.first.refused.firstScreen, search: formatSearch(firstScreen) },
      );
      return;
    }
    const boot = mountMapBootCard(words);
    const { openMapView } = await import('../editor/view/index.js');
    await openMapView(
      canvas,
      params,
      request === null ? { mapId } : { request },
      words,
      boot,
      swapToEntry,
      presentationPack,
    );
  };
}

/** Why an address asks for no new map the editor makes, in the author's words. */
function refusalText(refusal: NewMapRefusal, words: EditorMessages): string {
  switch (refusal.refused) {
    case 'kind':
      return words.first.refused.kind;
    case 'ground':
      return words.first.refused.ground;
    case 'picture':
      return words.first.refused.picture;
    case 'side':
      return sideRefusalText(refusal.why, words.terrain.resize);
  }
}
