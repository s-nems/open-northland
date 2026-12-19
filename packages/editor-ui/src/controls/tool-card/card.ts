import { bcp47Tag, formatMessage } from '@open-northland/i18n';
import { GLYPH } from '@open-northland/ui/icons';
import { button, element, setHidden, write } from '@open-northland/ui/parts/dom';
import type { EditorMessages } from '../../i18n/index.js';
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
 * Where the card has less room than its groups take, a line under them names the groups below its edge
 * and scrolls to them.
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

/** What can take the keyboard in a group. */
const CONTROLS = 'button, input, select, textarea, [tabindex]';

/** The controls of `box` shown and reached by Tab, in order. */
const controlsOf = (box: HTMLElement): HTMLElement[] =>
  [...box.querySelectorAll<HTMLElement>(CONTROLS)].filter(
    (control) => control.tabIndex >= 0 && control.closest('[hidden]') === null,
  );

/** The stage a card stands in: its lifetime, which stops the card's observers, and how it takes the
 *  keyboard back. */
export interface CardStage {
  readonly signal: AbortSignal;
  readonly keyboardBack: () => void;
}

export function createToolCard<Id extends string>(
  groups: readonly CardGroupSpec<Id>[],
  words: EditorMessages['shell']['toolCard'],
  { signal, keyboardBack }: CardStage,
): ToolCard<Id> {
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
  const below = button('editor-toolcard__below');
  const belowText = element('span', 'editor-toolcard__below-text');
  below.append(element('span', 'editor-toolcard__below-glyph', GLYPH.down), belowText);
  below.hidden = true;
  root.append(head, body, below);
  const listed = new Intl.ListFormat(bcp47Tag(), { type: 'conjunction' });
  /** The groups shown that reach past the body's lower edge, and those of them whose caption it hides. */
  let beyond: readonly (typeof laid)[number][] = [];
  let named: readonly (typeof laid)[number][] = [];
  const markBelow = (): void => {
    // Read first: a layout read after the line hides lets the browser take the keyboard from it.
    const held = document.activeElement === below;
    const edge = body.scrollTop + body.clientHeight;
    beyond = laid.filter(({ box }) => !box.hidden && box.offsetTop + box.offsetHeight > edge + 1);
    named = beyond.filter(
      ({ box, caption }) => !caption.hidden && box.offsetTop + caption.offsetHeight > edge,
    );
    setHidden(below, body.hidden === true || beyond.length === 0);
    const captions = named.map(({ caption }) => caption.textContent ?? '');
    write(
      belowText,
      captions.length === 0 ? words.more : formatMessage(words.below, { groups: listed.format(captions) }),
    );
    // A line that hides while it holds the keyboard hands it to the last control of the groups shown,
    // else to the stage.
    if (held && below.hidden) {
      const shown = laid.filter(({ box }) => !box.hidden).flatMap(({ box }) => controlsOf(box));
      const last = shown.at(-1);
      if (last === undefined) keyboardBack();
      else last.focus({ preventScroll: true });
    }
  };
  // The first group the line names, else the first the edge cuts, comes into view whole where it fits and
  // from its top where not, its first control taking the keyboard; a view further where that moves nothing.
  below.addEventListener('click', () => {
    const [target] = named.length > 0 ? named : beyond;
    if (target === undefined) return;
    const { box } = target;
    const top = Math.min(box.offsetTop, box.offsetTop + box.offsetHeight - body.clientHeight);
    if (top <= body.scrollTop + 1) {
      body.scrollTop += body.clientHeight;
      return;
    }
    body.scrollTop = top;
    controlsOf(box)[0]?.focus({ preventScroll: true });
  });
  body.addEventListener('scroll', markBelow, { passive: true, signal });
  // The body's room and each group's rows change as the card resizes and its parts show or hide.
  const resized = new ResizeObserver(markBelow);
  resized.observe(body);
  for (const { box } of laid) resized.observe(box);
  signal.addEventListener('abort', () => resized.disconnect(), { once: true });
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
