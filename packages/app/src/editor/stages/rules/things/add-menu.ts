import { GLYPH } from '../../../../hud/dom/icons.js';
import { button, element, setAttribute, setTip, write } from '../../../../hud/dom/parts/dom.js';
import { createPopover, type Popover } from '../../../controls/popover.js';
import { lineWalk } from '../../../controls/walk.js';

/** The key that opens the menu from its button beside Enter and Space. */
const OPEN_KEY = 'ArrowDown';

/** One kind the menu offers: its glyph, its name and a line of what it is for. */
export interface AddMenuKind {
  readonly icon: string;
  readonly name: string;
  readonly hint: string;
}

export interface AddMenuWords {
  readonly add: string;
  readonly tip: string;
}

export interface AddMenu<Kind extends string> {
  /** The button that opens the menu. */
  readonly element: HTMLButtonElement;
  /** Say on each kind why adding one makes nothing now, `refusal` null where it makes one. */
  show(refusal: (kind: Kind) => string | null): void;
  /** The menu while it is open. */
  popover(): Popover | null;
  dispose(): void;
}

/**
 * „Dodaj” and the menu it opens of `kinds`, each with its glyph, its name and its line, or why adding
 * one makes nothing now. The arrows, Home and End walk the kinds; a press closes the menu, hands the
 * keyboard back to the button and calls `pick`, a refused kind too, whose caller says why. A tab of one
 * kind has no menu: the button picks that kind, its tip the kind's line or why adding makes nothing now.
 */
export function createAddMenu<Kind extends string>(
  frame: () => HTMLElement,
  words: AddMenuWords,
  kinds: readonly Kind[],
  said: (kind: Kind) => AddMenuKind,
  pick: (kind: Kind) => void,
): AddMenu<Kind> {
  const root = button('on-button on-button--primary editor-things__add', GLYPH.plus);
  root.append(words.add);
  const [only] = kinds;
  if (kinds.length === 1 && only !== undefined) {
    root.addEventListener('click', () => pick(only));
    return {
      element: root,
      show(refusal) {
        const refused = refusal(only);
        setAttribute(root, 'aria-disabled', String(refused !== null));
        const tip = refused ?? said(only).hint;
        root.setAttribute('aria-label', `${words.add}: ${tip}`);
        setTip(root, tip);
      },
      popover: () => null,
      dispose: () => undefined,
    };
  }
  root.setAttribute('aria-haspopup', 'menu');
  root.setAttribute('aria-label', words.tip);
  setTip(root, words.tip);
  const menu = element('div', 'editor-things__menu');
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', words.tip);
  let popover: Popover | null = null;
  const hints = new Map<Kind, HTMLElement>();
  const items = kinds.map((kind) => {
    const { icon, name, hint } = said(kind);
    const item = button('editor-things__kind');
    item.setAttribute('role', 'menuitem');
    const glyph = element('span', 'editor-things__kind-glyph', icon);
    const title = element('span', 'editor-things__kind-name');
    write(title, name);
    const line = element('span', 'editor-things__kind-hint');
    write(line, hint);
    hints.set(kind, line);
    item.append(glyph, title, line);
    item.addEventListener('click', () => {
      popover?.close();
      pick(kind);
    });
    return item;
  });
  menu.append(...items);
  menu.addEventListener('keydown', (event) => {
    const at = items.findIndex((item) => item === document.activeElement);
    const next = lineWalk(event.key, at, items.length);
    if (next === null) return;
    event.preventDefault();
    items[next]?.focus();
  });
  const open = (): void => {
    popover ??= createPopover(frame(), root, 'editor-things__addmenu', words.tip);
    if (popover.body.firstChild !== menu) popover.body.append(menu);
    popover.toggle();
    if (popover.open) items[0]?.focus();
  };
  root.addEventListener('click', open);
  root.addEventListener('keydown', (event) => {
    if (event.key !== OPEN_KEY || popover?.open === true) return;
    event.preventDefault();
    open();
  });
  return {
    element: root,
    show(refusal) {
      for (const [at, kind] of kinds.entries()) {
        const refused = refusal(kind);
        const item = items[at];
        if (item !== undefined) setAttribute(item, 'aria-disabled', String(refused !== null));
        const line = hints.get(kind);
        if (line !== undefined) write(line, refused ?? said(kind).hint);
      }
    },
    popover: () => (popover?.open === true ? popover : null),
    dispose: () => popover?.dispose(),
  };
}
