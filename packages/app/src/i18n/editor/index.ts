import type { CatalogueText } from '@open-northland/editor/model';
import { formatMessage, type Locale } from '../index.js';
import type { EditorMessages } from './eng/index.js';

export type { EditorMessages } from './eng/index.js';

/** One lazy chunk per language. Only the editor entry imports this module, so neither the menu nor a
 *  game downloads an editor word. */
const EDITOR_CATALOGUES: Readonly<Record<Locale, () => Promise<EditorMessages>>> = {
  chs: () => import('./chs/index.js').then((module) => module.editorMessages),
  cht: () => import('./cht/index.js').then((module) => module.editorMessages),
  eng: () => import('./eng/index.js').then((module) => module.editorMessages),
  ger: () => import('./ger/index.js').then((module) => module.editorMessages),
  ita: () => import('./ita/index.js').then((module) => module.editorMessages),
  pol: () => import('./pol/index.js').then((module) => module.editorMessages),
  rus: () => import('./rus/index.js').then((module) => module.editorMessages),
};

export function loadEditorMessages(locale: Locale): Promise<EditorMessages> {
  return EDITOR_CATALOGUES[locale]();
}

/** The text a catalogue key names in `words`, its parameters filled in; the key itself when `words`
 *  holds no text there, so a wrong key shows instead of failing. */
export function editorText(words: EditorMessages, text: CatalogueText): string {
  let node: unknown = words;
  for (const part of text.key.split('.')) {
    if (typeof node !== 'object' || node === null || !Object.hasOwn(node, part)) return text.key;
    node = Reflect.get(node, part);
  }
  return typeof node === 'string' ? formatMessage(node, text.params) : text.key;
}
