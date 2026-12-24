/** A sentence of the catalog whose `{name}` is an element, such as a link or a player's name in `<bdi>`,
 *  which no formatted text could hold. */
export function sentence(
  template: string,
  elements: Readonly<Record<string, Node>>,
): readonly (Node | string)[] {
  // The names come out between the texts, at the odd places.
  return template.split(/\{(\w+)\}/).map((part, index) => (index % 2 === 0 ? part : (elements[part] ?? '')));
}
