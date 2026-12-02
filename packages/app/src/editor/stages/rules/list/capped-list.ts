import { element, write } from '../../../../hud/dom/parts/dom.js';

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
