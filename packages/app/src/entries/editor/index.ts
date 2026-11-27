import { type EditorMessages, loadEditorMessages } from '../../i18n/editor/index.js';
import { currentLocale, formatMessage } from '../../i18n/index.js';
import type { EntryRunner } from '../../routes.js';
import { EDITOR_PARAM } from '../../view/editor-address.js';
import { mountMapBootCard } from './boot-card.js';
import { showEditorNotice } from './notice.js';
import './editor.css';

const STAGE_SEPARATOR = ' · ';

/** The `?editor` entry, its words loaded with it, so the screen it replaces holds the frame for both.
 *  A map's loading card is up before the view's code loads, which it waits for. */
export async function loadEditor(): Promise<EntryRunner> {
  const words = await loadEditorMessages(currentLocale());
  return async (canvas, params) => {
    const mapId = params.get(EDITOR_PARAM) ?? '';
    if (mapId === '') {
      showFirstScreen(canvas, words);
      return;
    }
    const boot = mountMapBootCard(words);
    const { openMapView } = await import('./view/index.js');
    await openMapView(canvas, params, mapId, words, boot);
  };
}

/** The first screen is not built yet: a notice says what will stand here. */
function showFirstScreen(canvas: HTMLCanvasElement, words: EditorMessages): void {
  const { terrain, objects, players, rules, texts, check } = words;
  const stages = [terrain, objects, players, rules, texts, check].map((stage) => stage.name);
  showEditorNotice(canvas, words, [
    { kind: 'note', text: words.shell.underConstruction },
    { kind: 'note', text: words.shell.firstScreen },
    { kind: 'list', text: formatMessage(words.shell.stages, { stages: stages.join(STAGE_SEPARATOR) }) },
  ]);
}
