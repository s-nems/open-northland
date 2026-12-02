import { type EditorMessages, loadEditorMessages } from '../../../src/i18n/editor/index.js';

/** A sentence whose row may fold, as a check's catalogue text writes one: by `count`, with `each`. */
const LAVA = {
  one: 'Pole z lawą.',
  few: '{count} pola z lawą.',
  many: '{count} pól z lawą.',
  each: 'pole {at} z {count}',
} as const;

/** The Polish editor words, with a check's text of the tests' own under `test.lava`. */
export async function editorWordsWithFold(): Promise<EditorMessages> {
  const words = await loadEditorMessages('pol');
  const withFold: EditorMessages & { readonly test: { readonly lava: typeof LAVA } } = {
    ...words,
    test: { lava: LAVA },
  };
  return withFold;
}
