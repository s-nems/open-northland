import { element, setHidden, write } from '../../../hud/dom/parts/dom.js';
import './tool-card.css';

/** One group of a card: its parts under a quiet caption, or without one with null. */
export interface CardGroupSpec<Id extends string> {
  readonly id: Id;
  readonly caption: string | null;
  readonly parts: readonly HTMLElement[];
  /** The parts that scroll a list of their own: while one shows, its group takes the card's free height. */
  readonly fills?: readonly HTMLElement[];
}

/** What a card's head names: the thing or the tool the settings under it belong to. */
export interface CardHead {
  readonly title: string;
  /** What kind of thing it is, in a few words under the title; none with null. */
  readonly kind: string | null;
}

/**
 * The settings of what a stage has armed: a head that names it, then groups in the order they were given,
 * the same in every stage. A group shows while one of its parts does, and the card while a group does.
 */
export interface ToolCard<Id extends string> {
  readonly element: HTMLElement;
  /** Where the head's picture stands; empty and hidden until a caller fills it. */
  readonly art: HTMLElement;
  /** The end of the head's line, for the one action of the armed tool, such as „Próbnik”. */
  readonly aside: HTMLElement;
  /** Under the head's names, for a line that says more of what is armed. */
  readonly under: HTMLElement;
  name(head: CardHead): void;
  /** Rename group `id`, or leave it without a caption with null. */
  caption(id: Id, text: string | null): void;
  /** Hide the groups none of whose parts shows; the callers hide the parts. */
  lay(): void;
}

export function createToolCard<Id extends string>(groups: readonly CardGroupSpec<Id>[]): ToolCard<Id> {
  const root = element('section', 'editor-toolcard');
  const head = element('header', 'editor-toolcard__head');
  const art = element('span', 'editor-toolcard__art');
  art.setAttribute('aria-hidden', 'true');
  art.hidden = true;
  const names = element('div', 'editor-toolcard__names');
  const title = element('h3', 'editor-toolcard__title');
  const kind = element('p', 'editor-toolcard__kind');
  const under = element('div', 'editor-toolcard__under');
  names.append(title, kind, under);
  const aside = element('div', 'editor-toolcard__aside');
  head.append(art, names, aside);
  const body = element('div', 'editor-toolcard__body');
  const laid = groups.map((group) => {
    const box = element('div', 'editor-toolcard__group');
    box.dataset.group = group.id;
    for (const part of group.fills ?? []) part.toggleAttribute('data-fills', true);
    box.setAttribute('role', 'group');
    const caption = element('h4', 'editor-toolcard__caption');
    box.append(caption, ...group.parts);
    body.append(box);
    return { id: group.id, box, caption, parts: group.parts };
  });
  const captioned = (id: Id, text: string | null): void => {
    const group = laid.find((one) => one.id === id);
    if (group === undefined) return;
    write(group.caption, text ?? '');
    setHidden(group.caption, text === null);
    if (text === null) group.box.removeAttribute('aria-label');
    else group.box.setAttribute('aria-label', text);
  };
  for (const group of groups) captioned(group.id, group.caption);
  root.append(head, body);
  return {
    element: root,
    art,
    aside,
    under,
    name(next) {
      write(title, next.title);
      // The tip says a title the head's one line cuts short.
      title.title = next.title;
      write(kind, next.kind ?? '');
      setHidden(kind, next.kind === null);
    },
    caption: captioned,
    lay() {
      for (const group of laid) setHidden(group.box, !group.parts.some((part) => !part.hidden));
      setHidden(body, !laid.some((group) => !group.box.hidden));
    },
  };
}
