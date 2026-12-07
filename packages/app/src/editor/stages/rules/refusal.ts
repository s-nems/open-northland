import type { RuleRefusal } from '@open-northland/editor/rules';
import type { EditorMessages } from '../../../i18n/editor/index.js';

/** What the editor tells the author of a new rule it did not write. */
export function ruleRefusalText(words: EditorMessages, refused: RuleRefusal): string {
  return refused === 'listFull' ? words.shell.rulesFull : words.shell.noFreeId;
}
