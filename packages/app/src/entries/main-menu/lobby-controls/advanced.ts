import { formatMessage } from '../../../i18n/index.js';
import { dismissOnBackdropClick } from '../../../view/backdrop-dismiss.js';
import { node } from '../dom.js';

export interface AdvancedText {
  /** The entry button's name. */
  readonly label: string;
  readonly title: string;
  /** The entry's state while every advanced rule plays as the standard game does. */
  readonly standard: string;
  /** The entry's state while one differs. */
  readonly changed: string;
  readonly rulesGroup: string;
  readonly settlersGroup: string;
  readonly familiesGroup: string;
  readonly economyGroup: string;
  readonly combatGroup: string;
  readonly resourcesGroup: string;
  readonly worldGroup: string;
  /** What a group's tab marker counts, with `{count}`. */
  readonly groupChanges: string;
  readonly reset: string;
  readonly done: string;
  /** Done's label for a viewer who cannot change anything. */
  readonly close: string;
  /** Why a room guest only reads the window. */
  readonly hostOnly: string;
  /** The summary's last line, for the changes it does not name, with `{count}`. */
  readonly more: string;
}

export interface AdvancedGroup {
  readonly title: string;
  readonly rows: readonly HTMLElement[];
}

/** What the window and its entry show: `changes` are what differs from the standard game, by name;
 *  `groupChanges` counts them per group, in the order the groups were given. */
export interface AdvancedState {
  readonly changes: readonly string[];
  readonly groupChanges: readonly number[];
  /** Nothing can be changed; `why` says why. */
  readonly frozen: boolean;
  readonly why: string;
  /** False while the reset has nothing to restore. */
  readonly resettable: boolean;
  /** Names the rules in place of the changes, such as a preset that holds them. */
  readonly summary?: string;
}

/** Where the window mounts: inside the screen that holds the entry, so it reads that screen's scale
 *  and palette. */
const WINDOW_HOSTS = ['.network-room', '.main-menu__screen'] as const;

let windowIds = 0;

/** The most lines the entry's summary shows, one change a line; past it, the last line counts the
 *  changes it leaves out. */
const SUMMARY_LINES = 4;

/** The changes the entry's summary names, and those its last line counts instead. */
function summaryLines(changes: readonly string[]): {
  readonly named: readonly string[];
  readonly counted: readonly string[];
} {
  if (changes.length <= SUMMARY_LINES) return { named: changes, counted: [] };
  const named = changes.slice(0, SUMMARY_LINES - 1);
  return { named, counted: changes.slice(named.length) };
}

/** One line of the entry's summary; `tip` shows on hover, else a line cut short shows its own text. */
function summaryLine(text: string, tip?: string): HTMLLIElement {
  const line = node('li', 'main-menu__advanced-summary-line main-menu__tip-host');
  line.append(node('span', 'main-menu__advanced-summary-text', text));
  if (tip !== undefined) {
    line.classList.add('is-count');
    line.dataset.tip = tip;
  }
  return line;
}

/** Gives a hovered summary line cut short by the column its full text as the tip. */
function tipCutLine(event: Event): void {
  const line = event.target instanceof Element ? event.target.closest('li') : null;
  const text = line?.firstElementChild;
  if (line === null || line.classList.contains('is-count') || !(text instanceof HTMLElement)) return;
  if (text.scrollWidth > text.clientWidth) line.dataset.tip = text.textContent ?? '';
  else delete line.dataset.tip;
}

/** What the window's focus steps through: its buttons, sliders and text fields. */
type Focusable = HTMLButtonElement | HTMLInputElement;

/** Marks a control that takes Escape itself, such as a field whose edit Escape cancels. */
export const OWN_ESCAPE_ATTRIBUTE = 'data-own-escape';

/** The keys that step between the group tabs, by the step they take. */
const TAB_STEPS: Readonly<Record<string, number>> = {
  ArrowDown: 1,
  ArrowRight: 1,
  ArrowUp: -1,
  ArrowLeft: -1,
};

/**
 * Group tabs beside one pane per group, only the selected one drawn. The selection outlives a close,
 * so the window opens where it was left.
 */
function groupTabs(groups: readonly AdvancedGroup[], text: AdvancedText, id: number) {
  const list = node('div', 'main-menu__advanced-tabs');
  list.setAttribute('role', 'tablist');
  list.setAttribute('aria-orientation', 'vertical');
  let selected = 0;
  const tabs = groups.map((group, index) => {
    const tab = node('button', 'main-menu__advanced-tab');
    tab.type = 'button';
    tab.id = `lobby-advanced-${id}-tab-${index}`;
    tab.setAttribute('role', 'tab');
    const count = node('span', 'main-menu__advanced-tab-count');
    count.setAttribute('aria-hidden', 'true');
    tab.append(node('span', 'main-menu__advanced-tab-name', group.title), count);
    const pane = node('div', 'main-menu__advanced-pane');
    pane.id = `lobby-advanced-${id}-pane-${index}`;
    pane.setAttribute('role', 'tabpanel');
    pane.setAttribute('aria-labelledby', tab.id);
    pane.append(...group.rows);
    tab.setAttribute('aria-controls', pane.id);
    tab.addEventListener('click', () => select(index));
    list.append(tab);
    return { tab, count, pane };
  });
  function select(index: number): void {
    selected = index;
    tabs.forEach(({ tab, pane }, at) => {
      const chosen = at === index;
      tab.setAttribute('aria-selected', String(chosen));
      tab.tabIndex = chosen ? 0 : -1;
      tab.classList.toggle('is-active', chosen);
      pane.hidden = !chosen;
    });
  }
  list.addEventListener('keydown', (event) => {
    const step = TAB_STEPS[event.key];
    const target =
      step !== undefined
        ? (selected + step + tabs.length) % tabs.length
        : event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? tabs.length - 1
            : null;
    if (target === null) return;
    event.preventDefault();
    select(target);
    tabs[target]?.tab.focus();
  });
  select(selected);
  const body = node('div', 'main-menu__advanced-body');
  body.append(list, ...tabs.map(({ pane }) => pane));
  return {
    body,
    selectedTab: (): HTMLButtonElement | undefined => tabs[selected]?.tab,
    counts(changes: readonly number[]): void {
      tabs.forEach(({ tab, count }, index) => {
        const changed = changes[index] ?? 0;
        count.textContent = changed > 0 ? String(changed) : '';
        if (changed > 0)
          tab.setAttribute('aria-description', formatMessage(text.groupChanges, { count: changed }));
        else tab.removeAttribute('aria-description');
      });
    },
  };
}

/** Every group in one scrolling pane under its title, for a window with few rules. */
function groupColumn(groups: readonly AdvancedGroup[]) {
  const pane = node('div', 'main-menu__advanced-pane is-column');
  pane.append(
    ...groups.map((group) => {
      const section = node('section', 'main-menu__advanced-group');
      section.append(node('h3', 'main-menu__advanced-group-title', group.title), ...group.rows);
      return section;
    }),
  );
  const body = node('div', 'main-menu__advanced-body is-column');
  body.append(pane);
  return { body, selectedTab: (): undefined => undefined, counts: (): void => undefined };
}

/**
 * The advanced match rules behind one entry on the settings card: a modal window grouping rules most
 * games keep standard, as tabs beside the selected group's rows or as one column. A change applies at
 * once, as on the card; Escape, a backdrop click and Done close it. The entry names what differs from
 * the standard game, so a room member sees it unopened.
 */
export function advancedSettings(options: {
  readonly text: AdvancedText;
  readonly groups: readonly AdvancedGroup[];
  readonly layout: 'tabs' | 'column';
  /** Stands between the title and the groups, such as the presets. */
  readonly toolbar?: HTMLElement;
  /** Restore the standard game's rules, all in one change, from a button beside Done; absent offers
   *  none, for a window whose toolbar restores them. */
  readonly reset?: () => void;
}) {
  const { text } = options;
  const id = ++windowIds;
  const entry = node('button', 'main-menu__advanced-entry');
  entry.type = 'button';
  entry.setAttribute('aria-haspopup', 'dialog');
  const state = node('span', 'main-menu__advanced-entry-state');
  entry.append(node('span', 'main-menu__advanced-entry-name', text.label), state);
  const summary = node('ul', 'main-menu__advanced-summary');
  summary.id = `lobby-advanced-summary-${id}`;
  summary.addEventListener('mouseover', tipCutLine);
  entry.setAttribute('aria-describedby', summary.id);

  const shade = node('div', 'main-menu__dialog-shade');
  const box = node('div', `main-menu__dialog main-menu__advanced is-${options.layout}`);
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  const title = node('h2', 'main-menu__dialog-title', text.title);
  title.id = `lobby-advanced-${id}`;
  box.setAttribute('aria-labelledby', title.id);
  const groups = options.groups.filter((group) => group.rows.length > 0);
  const shownGroups = options.groups.map((group) => groups.indexOf(group));
  const layout = options.layout === 'tabs' ? groupTabs(groups, text, id) : groupColumn(groups);
  const note = node('p', 'main-menu__advanced-note');
  const reset = options.reset === undefined ? null : node('button', 'main-menu__ghost', text.reset);
  if (reset !== null && options.reset !== undefined) {
    reset.type = 'button';
    reset.addEventListener('click', options.reset);
  }
  const done = node('button', 'main-menu__ghost is-accent main-menu__advanced-done', text.done);
  done.type = 'button';
  done.addEventListener('click', () => close());
  const actions = node('div', 'main-menu__dialog-actions main-menu__advanced-actions');
  actions.append(note, ...(reset === null ? [] : [reset]), done);
  box.append(title, ...(options.toolbar === undefined ? [] : [options.toolbar]), layout.body, actions);
  shade.append(box);
  dismissOnBackdropClick([shade], () => close());

  const focusable = (): Focusable[] =>
    [...box.querySelectorAll<Focusable>('button, input')].filter(
      (field) =>
        !field.disabled &&
        field.tabIndex >= 0 &&
        field.closest('[inert]') === null &&
        field.getClientRects().length > 0,
    );
  // Capture phase, so the screen's own keys stay behind the window. An open choice list keeps its
  // other keys, and Escape there closes only the list; a control that takes Escape itself keeps it.
  const onKey = (event: KeyboardEvent): void => {
    if (!shade.isConnected) {
      detach();
      return;
    }
    const target = event.target instanceof Element ? event.target : null;
    const list = target?.closest<HTMLElement>('[popover]') ?? null;
    if (event.key === 'Escape' && list === null && target?.closest(`[${OWN_ESCAPE_ATTRIBUTE}]`) == null) {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (event.key === 'Tab') {
      // Tab leaves an open list as it leaves its closed field, so it steps on from that field: the
      // button the dropdown lays beside its list.
      list?.hidePopover();
      const all = focusable();
      const active =
        list === null ? document.activeElement : all.find((b) => b.parentElement?.contains(list) === true);
      const at =
        active instanceof HTMLButtonElement || active instanceof HTMLInputElement ? all.indexOf(active) : -1;
      const next = event.shiftKey ? (at <= 0 ? all.length - 1 : at - 1) : (at + 1) % all.length;
      event.preventDefault();
      event.stopPropagation();
      all[next]?.focus();
    }
  };
  const detach = (): void => {
    document.removeEventListener('keydown', onKey, true);
  };
  function open(): void {
    if (shade.isConnected) return;
    const host = WINDOW_HOSTS.map((selector) => entry.closest<HTMLElement>(selector)).find((h) => h !== null);
    (host ?? document.body).append(shade);
    document.addEventListener('keydown', onKey, true);
    (layout.selectedTab() ?? focusable().find((button) => button !== reset) ?? done).focus();
  }
  function close(): void {
    if (!shade.isConnected) return;
    detach();
    shade.remove();
    if (entry.isConnected) entry.focus();
  }
  entry.addEventListener('click', open);

  return {
    elements: [entry, summary],
    update(next: AdvancedState): void {
      const { changes, frozen } = next;
      const changed = changes.length > 0;
      // A reset that leaves nothing to reset, or a lost right to change, takes the button away from
      // under the focus; Done keeps it inside the window.
      if (reset !== null && document.activeElement === reset && (frozen || !next.resettable)) done.focus();
      state.textContent = changed ? text.changed : text.standard;
      entry.classList.toggle('is-changed', changed);
      if (next.summary !== undefined) summary.replaceChildren(summaryLine(next.summary));
      else {
        const { named, counted } = summaryLines(changes);
        summary.replaceChildren(
          ...named.map((change) => summaryLine(change)),
          ...(counted.length === 0
            ? []
            : [summaryLine(formatMessage(text.more, { count: counted.length }), counted.join('\n'))]),
        );
      }
      summary.hidden = !changed;
      layout.counts(groups.map((_, at) => next.groupChanges[shownGroups.indexOf(at)] ?? 0));
      note.textContent = next.why;
      note.hidden = !frozen || next.why === '';
      // A viewer who cannot change anything reads each rule's choice as text, not a dimmed control.
      box.classList.toggle('is-readonly', frozen);
      done.textContent = frozen ? text.close : text.done;
      if (reset !== null) {
        reset.hidden = frozen;
        reset.disabled = !next.resettable;
      }
    },
    dispose(): void {
      detach();
      shade.remove();
    },
  };
}
