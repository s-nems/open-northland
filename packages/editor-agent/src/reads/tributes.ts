import { type ScriptIndex, TRIBUTE_ROLES, tributeLines } from '@open-northland/editor/rules';
import type { RuleId, TextId, TributeId } from '@open-northland/map-format';
import type { RuleReading } from '../script/index.js';
import { oneLine, readText } from '../words/index.js';
import type { ThingContext } from './thing-rows.js';

type TributeRole = (typeof TRIBUTE_ROLES)[number];

/** How many texts, prices, rules of one price and paying rules a tribute's row names; the rest are
 *  counted. Agent design values: the full detail names every one. */
export const MAX_TRIBUTE_TEXTS = 3;
export const MAX_TRIBUTE_PRICES = 5;
export const MAX_PRICE_RULES = 3;
export const MAX_PAYING_RULES = 5;
/** The characters of a tribute's text a row quotes. */
const TRIBUTE_TEXT_CHARS = 60;
/** What a price is shown as while a rule adds goods with a field left unfilled. */
const UNFILLED = '…';
const GOODS_JOINER = ' + ';

/** The rules of the lines of `role`, each once, in run order. */
export function rulesOf(lines: ReturnType<typeof tributeLines>, role: TributeRole): RuleId[] {
  return [...new Set((lines.get(role) ?? []).map((line) => line.rule))];
}

/** Every rule handling a tribute, in any role. */
export const tributeRules = (index: ScriptIndex, id: TributeId): ReadonlySet<string> => {
  const lines = tributeLines(index, id);
  return new Set<string>(TRIBUTE_ROLES.flatMap((role) => rulesOf(lines, role)));
};

const counted = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? '' : 's'}`;

/** `r3, r4 (+2)`, or every id where `full`. */
function capped(ids: readonly string[], max: number, reading: RuleReading, full: boolean): string {
  const named = full ? ids : ids.slice(0, max);
  const rest = ids.length - named.length;
  return `${named.map(reading.qualified).join(', ')}${rest > 0 ? ` (+${rest})` : ''}`;
}

/** Each price a rule sets on tribute `id`, `20 holy_oil + 5 mead`, with the rules setting it, in the
 *  order the first of them runs. */
function prices(index: ScriptIndex, id: TributeId): ReadonlyMap<string, readonly RuleId[]> {
  const byRule = new Map<RuleId, string[]>();
  for (const line of tributeLines(index, id).get('goods') ?? []) {
    const action = index.rule(line.rule)?.rule.actions[line.index];
    if (action?.kind !== 'addTributeGoods') continue;
    const asked =
      action.good === null || action.amount === null ? UNFILLED : `${action.amount} ${action.good}`;
    byRule.set(line.rule, [...(byRule.get(line.rule) ?? []), asked]);
  }
  const byPrice = new Map<string, RuleId[]>();
  for (const [rule, goods] of byRule) {
    const price = goods.join(GOODS_JOINER);
    byPrice.set(price, [...(byPrice.get(price) ?? []), rule]);
  }
  return byPrice;
}

/** The texts the lines opening tribute `id` show the player, each once. */
function shownTexts(index: ScriptIndex, id: TributeId): readonly TextId[] {
  const texts = (tributeLines(index, id).get('opens') ?? []).flatMap((line) => {
    const action = index.rule(line.rule)?.rule.actions[line.index];
    return action?.kind === 'openTribute' && action.text !== null ? [action.text] : [];
  });
  return [...new Set(texts)];
}

/** The words of every language of the texts tribute `id` is shown with, for `label_like`. */
export function tributeWords(context: ThingContext, id: TributeId): string {
  return shownTexts(context.reading.index, id)
    .flatMap((text) => Object.values(context.scope.texts.texts[text] ?? {}))
    .join(' ');
}

/**
 * What tribute `id` is and asks: the texts the player sees when it opens, each price with the rules
 * setting it, the rules reacting to its payment, and how many rules open and withdraw it. Every one
 * where `full`, else the first few of each.
 */
export function tributeText(context: ThingContext, id: TributeId, full: boolean): string {
  const { reading, scope } = context;
  const { index } = reading;
  const lines = tributeLines(index, id);
  const parts: string[] = [];
  const texts = shownTexts(index, id);
  if (texts.length > 0) {
    const quoted = (full ? texts : texts.slice(0, MAX_TRIBUTE_TEXTS)).map((text) => {
      const read = readText(scope.texts.texts[text], context.main);
      const words =
        read === undefined ? '(no text)' : JSON.stringify(oneLine(read.words, TRIBUTE_TEXT_CHARS));
      return `${words} (${reading.qualified(text)})`;
    });
    const rest = texts.length - quoted.length;
    parts.push(`Shown as ${quoted.join(', ')}${rest > 0 ? ` (+${rest})` : ''}.`);
  }
  const priced = [...prices(index, id)];
  if (priced.length === 0) parts.push('Asks no goods yet.');
  else {
    const shown = (full ? priced : priced.slice(0, MAX_TRIBUTE_PRICES)).map(
      ([price, rules]) => `${price}: ${capped(rules, MAX_PRICE_RULES, reading, full)}`,
    );
    const rest = priced.length - shown.length;
    parts.push(`Prices: ${shown.join('; ')}${rest > 0 ? ` (+${rest} prices)` : ''}.`);
  }
  const paid = rulesOf(lines, 'paid');
  parts.push(
    paid.length === 0
      ? 'No rule waits for its payment.'
      : `Payment read by ${capped(paid, MAX_PAYING_RULES, reading, full)}.`,
  );
  const opens = rulesOf(lines, 'opens');
  const withdraws = rulesOf(lines, 'withdraws');
  if (full) {
    if (opens.length > 0) parts.push(`Opened by ${capped(opens, opens.length, reading, true)}.`);
    if (withdraws.length > 0)
      parts.push(`Withdrawn by ${capped(withdraws, withdraws.length, reading, true)}.`);
  } else if (opens.length + withdraws.length > 0) {
    parts.push(
      `Opened by ${counted(opens.length, 'rule')}, withdrawn by ${counted(withdraws.length, 'rule')}.`,
    );
  }
  return parts.join(' ');
}
