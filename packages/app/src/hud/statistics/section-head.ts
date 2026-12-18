import { element, write } from '@open-northland/ui/parts/dom';

/** A section's caps title with a figure after it, such as how many rows it lists. */
export function sectionHead(title: string): { readonly node: HTMLElement; readonly count: HTMLElement } {
  const node = element('h4', 'on-stats-title');
  const words = element('span', '');
  write(words, title);
  const count = element('b', 'on-stats-title__count');
  node.append(words, count);
  return { node, count };
}
