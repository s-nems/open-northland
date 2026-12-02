import { element, write } from '../../../../hud/dom/parts/dom.js';
import { bcp47Tag, formatMessage, type PluralForms, pluralForm } from '../../../../i18n/index.js';

// The plain parts the Reguły stage lists what it names with.

/** A list of `items`, each drawn by `item`: the first `shown` of them, then a line that counts the rest
 *  in the words `rest` gives. */
export function cappedList<Item>(
  className: string,
  items: readonly Item[],
  item: (each: Item) => HTMLElement,
  shown: number,
  rest: (count: number) => string,
): HTMLUListElement {
  const list = element('ul', className);
  list.append(...items.slice(0, shown).map(item));
  if (items.length > shown) {
    const more = element('li', 'editor-note');
    write(more, rest(items.length - shown));
    list.append(more);
  }
  return list;
}

/** A paragraph of `text`, a quiet note unless `className` says otherwise. */
export function noteLine(text: string, className = 'editor-note'): HTMLElement {
  const paragraph = element('p', className);
  write(paragraph, text);
  return paragraph;
}

/** `forms` in the plural form the language takes for `count`, `count` filled in. */
export const countText = (forms: PluralForms, count: number): string =>
  formatMessage(pluralForm(count, forms, bcp47Tag()), { count });
