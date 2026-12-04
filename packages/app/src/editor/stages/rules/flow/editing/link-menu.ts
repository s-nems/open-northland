import type { LinkKind } from '@open-northland/editor/rules';
import { button, element, write } from '../../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { linkSwatch } from '../link-glyph.js';
import type { ViewPoint } from '../view.js';

export interface LinkMenuDeps {
  readonly words: EditorMessages['rules']['flow'];
  /** The kinds it lists, in order. */
  readonly kinds: readonly LinkKind[];
  /** The kinds it offers; the rest stand disabled, already drawn. */
  readonly offered: readonly LinkKind[];
  /** The pointer or the keyboard is on `kind`'s entry, or on none. */
  readonly pointed: (kind: LinkKind | null) => void;
  readonly chosen: (kind: LinkKind) => void;
  /** Esc, a press elsewhere or the keyboard leaving it closed it unchosen. */
  readonly dismissed: () => void;
}

/** The menu a link drawn onto a card opens at the drop: which link it makes. */
export interface LinkMenu {
  readonly element: HTMLElement;
  close(): void;
}

/** Design px on screen the menu stands up and left of the drop, an editor design value: the pointer
 *  rests on its first entry, not on the row under it, whose tooltip would cover the menu. */
const UNDER_POINTER_PX = 8;

/** The menu at `at` of the grid, at its size on screen whatever the board's zoom, the keyboard on its
 *  first offered entry. */
export function openLinkMenu(host: HTMLElement, at: ViewPoint, deps: LinkMenuDeps): LinkMenu {
  const menu = element('div', 'editor-flow__link-menu');
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', deps.words.linksLabel);
  menu.style.left = `${at.x}px`;
  menu.style.top = `${at.y}px`;
  menu.style.transform = `scale(var(--editor-flow-unscale, 1)) translate(${-UNDER_POINTER_PX}px, ${-UNDER_POINTER_PX}px)`;
  const entries = deps.kinds.map((kind) => {
    const entry = button('editor-flow__link-entry');
    entry.setAttribute('role', 'menuitem');
    entry.dataset.kind = kind;
    entry.disabled = !deps.offered.includes(kind);
    const swatch = linkSwatch(kind);
    const label = element('span', '');
    write(label, deps.words.links[kind]);
    entry.append(swatch, label);
    entry.addEventListener('pointerenter', () => deps.pointed(entry.disabled ? null : kind));
    entry.addEventListener('focus', () => deps.pointed(kind));
    entry.addEventListener('click', (event) => {
      event.stopPropagation();
      close();
      deps.chosen(kind);
    });
    return entry;
  });
  menu.append(...entries);
  menu.addEventListener('pointerleave', () => deps.pointed(null));
  // A press in the menu is never a press on the flow under it.
  for (const type of ['click', 'dblclick', 'pointerdown'] as const)
    menu.addEventListener(type, (event) => event.stopPropagation());

  let open = true;
  const close = (): void => {
    if (!open) return;
    open = false;
    menu.remove();
  };
  const dismiss = (): void => {
    if (!open) return;
    close();
    deps.dismissed();
  };
  const enabled = (): HTMLButtonElement[] => entries.filter((entry) => !entry.disabled);
  menu.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      // The menu is the innermost thing: the window stays.
      event.preventDefault();
      event.stopPropagation();
      dismiss();
      return;
    }
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const list = enabled();
    const at = event.target instanceof HTMLButtonElement ? list.indexOf(event.target) : -1;
    list[(at + step + list.length) % list.length]?.focus();
  });
  menu.addEventListener('focusout', (event) => {
    if (event.relatedTarget instanceof Node && menu.contains(event.relatedTarget)) return;
    dismiss();
  });
  host.append(menu);
  // With every link drawn already, the menu itself holds the keyboard until Esc.
  menu.tabIndex = -1;
  (enabled()[0] ?? menu).focus({ preventScroll: true });
  return { element: menu, close: dismiss };
}
