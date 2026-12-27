import { formatMessage } from '@open-northland/i18n';
import { element, write } from '@open-northland/ui/parts/dom';
import { createExplanation, type Explanation } from '../../../controls/explanation.js';
import type { Note } from '../../../controls/note.js';
import type { EditorMessages } from '../../../i18n/index.js';

/** The explanation of what a form calls `name`. */
export function explanationOf(words: EditorMessages['rules'], name: string, ...lines: string[]): Explanation {
  const explanation = createExplanation(formatMessage(words.things.explain, { name }));
  explanation.say(lines);
  return explanation;
}

/** The heading line of a section: its title, the „?” with its explanation unfolding under it, then what
 *  the section as a whole offers. */
export function sectionHead(
  title: string,
  explanation: Explanation | null,
  ...actions: readonly HTMLElement[]
): HTMLElement {
  const root = element('div', 'editor-thing__sectionhead');
  const line = element('div', 'editor-thing__headline');
  const heading = element('h4', 'on-section');
  write(heading, title);
  line.append(heading, ...(explanation === null ? [] : [explanation.button]), ...actions);
  root.append(line, ...(explanation === null ? [] : [explanation.text]));
  return root;
}

/** A label over a control and its explanation, the note under them. */
export function settingRow(
  words: EditorMessages['rules'],
  label: string,
  control: HTMLElement,
  note: Note | null,
  ...explained: string[]
): HTMLElement {
  const section = element('section', 'editor-thing__setting');
  const line = element('div', 'editor-form__line');
  const name = element('span', '');
  write(name, label);
  const means = explanationOf(words, label, ...explained);
  line.append(name, control, means.button);
  section.append(line, means.text, ...(note === null ? [] : [note.element]));
  note?.clearsOnLeaving(section);
  return section;
}
