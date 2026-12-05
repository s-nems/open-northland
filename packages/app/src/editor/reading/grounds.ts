import type { EditorMessages } from '../../i18n/editor/index.js';

/** A ground's name in the editor's words; a material the words lack keeps the content's name. */
export function groundName(words: EditorMessages['terrain'], material: string): string {
  const names: Readonly<Record<string, string>> = words.grounds;
  return names[material] ?? material;
}
