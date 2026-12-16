import type { CatalogueText } from '@open-northland/editor/model';
import { bcp47Tag, formatMessage, type Locale, pluralForm } from '@open-northland/i18n';
import type { EditorMessages } from './eng/index.js';

export type { EditorMessages } from './eng/index.js';

/** One lazy chunk per language. Only the editor's own code imports this module, so neither the menu's
 *  nor a game's first download holds an editor word. */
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

/** The entry `key` names in `words`, a text or a group of texts, or undefined. */
function entryAt(words: EditorMessages, key: string): unknown {
  let node: unknown = words;
  for (const part of key.split('.')) {
    if (typeof node !== 'object' || node === null || !Object.hasOwn(node, part)) return undefined;
    node = Reflect.get(node, part);
  }
  return node;
}

function textIn(entry: unknown, name: string): string | undefined {
  const text = typeof entry === 'object' && entry !== null ? Reflect.get(entry, name) : undefined;
  return typeof text === 'string' ? text : undefined;
}

/**
 * The text a catalogue key names in `words`, its parameters filled in. An entry in plural forms (`one`,
 * `few`, `many`) picks its form by the `count` parameter, as `localeTag`'s language counts. The key
 * itself when `words` holds no text there, so a wrong key shows instead of failing.
 */
export function editorText(words: EditorMessages, text: CatalogueText, localeTag = bcp47Tag()): string {
  const entry = entryAt(words, text.key);
  if (typeof entry === 'string') return formatMessage(entry, text.params);
  const { count } = text.params;
  const [one, few, many] = [textIn(entry, 'one'), textIn(entry, 'few'), textIn(entry, 'many')];
  if (typeof count !== 'number' || one === undefined || few === undefined || many === undefined)
    return text.key;
  return formatMessage(pluralForm(count, { one, few, many }, localeTag), text.params);
}

/**
 * How a walk names one of the findings a row folds under the sentence `key` names: that entry's `each`
 * („reguła {at} z {count}”), filled in; null when the entry has none.
 */
export function editorEach(words: EditorMessages, key: string, at: number, count: number): string | null {
  const each = textIn(entryAt(words, key), 'each');
  return each === undefined ? null : formatMessage(each, { at, count });
}

/** Shown sentences as one text, the empty ones left out, joined as the language of `shell` joins them. */
export function joinSentences(
  shell: Pick<EditorMessages['shell'], 'sentenceJoint'>,
  sentences: readonly string[],
): string {
  return sentences.filter((sentence) => sentence !== '').join(shell.sentenceJoint);
}

const NAME_OR_NUMBER = /(\{name\}|\{number\})/;
const REGEX_SPECIAL = /[.*+?^${}()|[\]\\]/g;

/** `name` without the copy name one of `templates` („{name} (kopia {number})”) gave it, so a copy of
 *  a copy is named after the original, never „Fala (kopia) (kopia)”. */
export function copiedFrom(templates: readonly string[], name: string): string {
  for (const template of templates) {
    const pieces = template.split(NAME_OR_NUMBER).map((piece) => {
      if (piece === '{name}') return '(.+)';
      if (piece === '{number}') return '\\d+';
      return piece.replace(REGEX_SPECIAL, '\\$&');
    });
    const base = new RegExp(`^${pieces.join('')}$`, 'su').exec(name)?.[1];
    if (base !== undefined) return base;
  }
  return name;
}
