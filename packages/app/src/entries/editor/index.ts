import { type EditorMessages, loadEditorMessages } from '../../i18n/editor/index.js';
import { currentLocale, formatMessage } from '../../i18n/index.js';
import type { EntryRunner } from '../../routes.js';
import { showEditorNotice } from './notice.js';
import { openMapView } from './view/index.js';
import './editor.css';

/** The `?editor` value naming the map to open; empty or absent opens the first screen. */
const EDITOR_PARAM = 'editor';
const STAGE_SEPARATOR = ' · ';

/** The `?editor` entry, its words loaded with it, so the screen it replaces holds the frame for both. */
export async function loadEditor(): Promise<EntryRunner> {
  const words = await loadEditorMessages(currentLocale());
  return (canvas, params) => {
    const mapId = params.get(EDITOR_PARAM) ?? '';
    if (mapId !== '') return openMapView(canvas, params, mapId, words);
    showFirstScreen(canvas, words);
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
