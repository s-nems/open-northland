import { loadEditor as loadEditorEntry } from '@open-northland/editor-ui/entry';
import { swapToEntry } from '../launch.js';
import { presentationPack } from '../presentation/pack.js';
import type { EntryRunner } from '../routes.js';

/** The `?editor` entry: the map editor, handed the app's way to swap entries and its art pack. */
export function loadEditor(): Promise<EntryRunner> {
  return loadEditorEntry(swapToEntry, presentationPack);
}
