/** A sentence of the catalog whose `{name}` is an element, such as a link or a player's name in `<bdi>`,
 *  which no formatted text could hold. */
export function sentence(template: string, name: string, element: Node): readonly (Node | string)[] {
  const [before = '', after = ''] = template.split(`{${name}}`);
  return [before, element, after];
}
