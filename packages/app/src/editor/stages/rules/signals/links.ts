import { type ScriptIndex, type SentenceNames, tributeLines } from '@open-northland/editor/rules';
import type { TributeId } from '@open-northland/map-format';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, type PluralForms, pluralForm } from '../../../../i18n/index.js';

/** Goods a tribute's title names at most, an editor design value; „+2” counts the rest. */
const TITLE_GOODS = 3;

/**
 * What tribute `id` asks, as the title of a tribute without a name: „20 × Drewno, 5 × Złoto”, each
 * good once with the amount its first line asks, in run order; null while no line asks a good of it.
 */
export function tributeAsks(
  index: ScriptIndex,
  id: TributeId,
  names: SentenceNames,
  words: AskWords,
): string | null {
  const asked = new Map<string, number>();
  for (const line of tributeLines(index, id).get('goods') ?? []) {
    const action = index.rule(line.rule)?.rule.actions[line.index];
    if (action?.kind !== 'addTributeGoods' || action.good === null || action.amount === null) continue;
    if (asked.has(action.good)) continue;
    asked.set(action.good, action.amount);
  }
  if (asked.size === 0) return null;
  const goods = [...asked].map(([good, amount]) =>
    formatMessage(words.asks, { amount, good: names.content('good', good) }),
  );
  const title = goods.slice(0, TITLE_GOODS).join(words.list);
  const rest = goods.length - TITLE_GOODS;
  return rest > 0
    ? `${title} ${formatMessage(pluralForm(rest, words.more, bcp47Tag()), { count: rest })}`
    : title;
}

/** The words of a tribute's title: one good asked, the joiner of two and the count of the rest. */
export interface AskWords {
  readonly asks: string;
  readonly list: string;
  readonly more: PluralForms;
}

/** The words of a tribute's title in the editor's catalogue. */
export const askWords = (words: EditorMessages['rules']): AskWords => ({
  asks: words.signals.asks,
  list: words.vocabulary.values.list,
  more: words.signals.asksMore,
});
