import type { RecordChange } from '@open-northland/editor/history';
import { type MapModel, type MapScopeModel, patchStrings } from '@open-northland/editor/model';
import { GAP, type RecipeEdit, ruleSentence, scriptIndex, sentenceText } from '@open-northland/editor/rules';
import type { BriefingDocument, ScriptDocument, TextId, TextsDocument } from '@open-northland/map-format';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { currentLocale, mapTextLanguage } from '../../../../i18n/index.js';
import type { ContentNames } from '../../../reading/content-names.js';
import { mapNames, shownLabel } from '../../../reading/names.js';
import type { RuleReading } from '../../../reading/reading.js';

/** A rule a recipe would write: its name, its whole sentence and the text the mission objectives show
 *  for it, null for none. */
export interface PreviewRule {
  readonly label: string;
  readonly sentence: string;
  readonly goal: string | null;
}

/**
 * The sentences of the rules a recipe would write, read over the documents its edit leaves, so the new
 * places, groups, pages and texts it makes read by their names. One index serves every preview: the
 * edit shares each rule it leaves alone, so a preview reads again only the rules it adds.
 */
export function createRecipePreview(
  model: MapModel,
  shown: MapScopeModel,
  reading: RuleReading,
  content: ContentNames,
  words: EditorMessages,
): (edit: RecipeEdit) => readonly PreviewRule[] {
  const scope: { script: ScriptDocument; texts: TextsDocument; briefing: BriefingDocument } = {
    script: shown.script,
    texts: shown.texts,
    briefing: shown.briefing,
  };
  const index = scriptIndex(scope);
  const names = mapNames(scope, () => model.meta, index, content, mapTextLanguage(currentLocale()), words);
  const context = { ...reading.context, names };
  return (edit) => {
    scope.script = shown.script;
    scope.texts = shown.texts;
    scope.briefing = shown.briefing;
    // A recipe may write into another map too, as the return from a sub-map; the preview reads the
    // shown one.
    for (const swap of edit.edit.swaps) {
      if (swap.document === 'meta' || swap.document === 'editor' || swap.subMap !== shown.subMap) continue;
      if (swap.document === 'script') scope.script = swap.next;
      if (swap.document === 'briefing') scope.briefing = swap.next;
      if (swap.document === 'textRecords') scope.texts = withRecords(scope.texts, swap.records);
    }
    return edit.rules.flatMap((id) => {
      const rule = index.rule(id)?.rule;
      if (rule === undefined) return [];
      const sentence = sentenceText(ruleSentence(rule, index.situation(id), context), GAP);
      const goal = rule.objective === undefined ? null : (names.text(rule.objective) ?? null);
      return [{ label: shownLabel(rule.label) ?? id, sentence, goal }];
    });
  };
}

/** `document` with the records' new words. */
function withRecords(document: TextsDocument, records: ReadonlyMap<TextId, RecordChange>): TextsDocument {
  return patchStrings(document, new Map([...records].map(([id, change]) => [id, change.after] as const)));
}
