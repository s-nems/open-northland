import { element, write } from '@open-northland/ui/parts/dom';
import type { StatisticsTab } from '../tab.js';

/** A tab that shows one sentence: a section with nothing to draw yet. */
export function sentenceTab(sentence: string): StatisticsTab {
  const root = element('div', 'on-stats-tab');
  const note = element('p', 'on-stats-empty');
  write(note, sentence);
  root.append(note);
  return { element: root, update: () => undefined, dispose: () => root.remove() };
}
