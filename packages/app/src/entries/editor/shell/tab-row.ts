import { button, element, setAttribute, setHidden, write } from '../../../hud/dom/parts/dom.js';
import { keyboardFocusWithin, rowWalk } from './keys.js';

export interface TabRow<Tab extends string> {
  readonly element: HTMLElement;
  /** Select `tab` and show what each tab holds; null shows no count. A tab of `marks.hidden` leaves
   *  the row; one of `marks.warned` shows that something on it waits for the author. */
  update(tab: Tab, counts: Readonly<Record<Tab, number | null>>, marks?: TabMarks<Tab>): void;
}

export interface TabMarks<Tab extends string> {
  readonly hidden?: ReadonlySet<Tab>;
  readonly warned?: ReadonlySet<Tab>;
}

/** A stage's row of tabs, in the order of `tabs`: one tab stop walked with the
 *  arrows, Home and End once the keyboard put the focus there. */
export function createTabRow<Tab extends string>(
  tabs: readonly Tab[],
  labels: Readonly<Record<Tab, string>>,
  rowLabel: string,
  onPick: (tab: Tab) => void,
): TabRow<Tab> {
  const row = element('nav', 'on-tabs editor-tabs');
  row.setAttribute('role', 'tablist');
  row.setAttribute('aria-label', rowLabel);
  let open: Tab | undefined = tabs[0];
  let offered: readonly Tab[] = tabs;
  const controls = tabs.map((id) => {
    const control = button('on-tab');
    control.setAttribute('role', 'tab');
    const label = element('span', '');
    write(label, labels[id]);
    const count = element('span', 'on-tab__count');
    control.append(label, count);
    control.addEventListener('click', () => onPick(id));
    row.append(control);
    return { id, control, count };
  });
  // A tab the mouse focused leaves the arrows to the map.
  const keyboardFocused = keyboardFocusWithin(row);
  row.addEventListener('keydown', (event) => {
    if (!keyboardFocused(event) || open === undefined) return;
    const index = rowWalk(event.key, offered.indexOf(open), offered.length);
    const to = index === null ? undefined : offered[index];
    const next = controls.find(({ id }) => id === to);
    if (next === undefined) return;
    event.preventDefault();
    onPick(next.id);
    next.control.focus();
  });
  return {
    element: row,
    update(tab, counts, marks = {}) {
      open = tab;
      offered = tabs.filter((id) => marks.hidden?.has(id) !== true);
      for (const { id, control, count } of controls) {
        const chosen = id === tab;
        setAttribute(control, 'aria-selected', String(chosen));
        setAttribute(control, 'tabindex', chosen ? '0' : '-1');
        const number = counts[id];
        write(count, number === null ? '' : String(number));
        setHidden(count, number === null);
        setHidden(control, marks.hidden?.has(id) === true);
        setAttribute(control, 'data-warned', String(marks.warned?.has(id) === true));
      }
    },
  };
}
