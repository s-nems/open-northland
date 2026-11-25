import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { createTabRow, type TabRow } from '../../shell/tab-row.js';

/** The tabs of the stage's left column (UI.md "Reguły"), in their order. */
export const RULES_TABS = ['rules', 'places', 'groups', 'signals', 'addons'] as const;
export type RulesTab = (typeof RULES_TABS)[number];

export function createRulesTabs(
  words: EditorMessages['rules']['list'],
  onPick: (tab: RulesTab) => void,
): TabRow<RulesTab> {
  return createTabRow(RULES_TABS, words.tabs, words.tabsLabel, onPick);
}
