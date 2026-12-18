import type { MainBuildingRefusal, RuleRefusal } from '@open-northland/editor/rules';
import type { EditorMessages } from '../../i18n/index.js';

/** What the editor tells the author of a new rule it did not write. */
export function ruleRefusalText(words: EditorMessages, refused: RuleRefusal): string {
  return refused === 'listFull' ? words.shell.rulesFull : words.shell.noFreeId;
}

/** What the editor tells the author of an ending it did not write, a main building's group included. */
export function endingRefusalText(words: EditorMessages, refused: MainBuildingRefusal): string {
  return refused === 'groupsFull' ? words.rules.ending.groupsFull : ruleRefusalText(words, refused);
}
