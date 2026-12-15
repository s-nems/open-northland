import type { ObjectFilter, ObjectSection } from '@open-northland/editor/objects';
import {
  button,
  element,
  setAttribute,
  setDisabled,
  setHidden,
  setTip,
  write,
} from '../../../../hud/dom/parts/dom.js';
import { dropdownControl } from '../../../../hud/dom/parts/dropdown.js';
import { type EditorMessages, joinSentences } from '../../../../i18n/editor/index.js';
import { bcp47Tag, countText, formatMessage } from '../../../../i18n/index.js';
import { type GridLines, rovingGrid } from '../../../controls/grid.js';
import { noteLine } from '../../../controls/note.js';
import { CLIPBOARD_LETTERS, ctrlName, DELETE_NAME, ESC_NAME } from '../../../shell/keys.js';
import { treeEntries } from '../picker/tree-nav.js';

/** The keys of the actions, as the keyboard prints them. */
const KEY_NAMES = {
  copy: ctrlName(CLIPBOARD_LETTERS.copy),
  paste: ctrlName(CLIPBOARD_LETTERS.paste),
  remove: DELETE_NAME,
  deselect: ESC_NAME,
} as const;
type Action = keyof typeof KEY_NAMES;
const ACTIONS: readonly Action[] = ['copy', 'paste', 'remove', 'deselect'];
/** The part of a view that scrolls under its header. */
const SCROLLED = '.editor-inspector__scroll';

export interface SelectPanelDeps {
  readonly words: EditorMessages['objects'];
  readonly shell: EditorMessages['shell'];
  /** The sections the catalogue holds, which „Zaznaczaj” offers. */
  readonly present: ReadonlySet<ObjectSection>;
  /** The properties or the summary of what is selected, each hidden while it shows nothing. */
  readonly views: readonly HTMLElement[];
  readonly filter: (filter: ObjectFilter) => void;
  readonly actions: Readonly<Record<Action, () => void>>;
}

/** What the block of „Zaznacz” shows. */
export interface SelectState {
  readonly filter: ObjectFilter;
  /** How many things are selected. */
  readonly selected: number;
  /** How many things the clipboard holds and the title of the map they were copied on where it is
   *  another; null for none. */
  readonly copied: { readonly count: number; readonly from: string | null } | null;
  readonly pasting: boolean;
}

export interface SelectPanel {
  readonly element: HTMLElement;
  show(state: SelectState): void;
  /** Scroll what is selected back to its top, as another selection starts there. */
  rewind(): void;
}

/**
 * The block of „Zaznacz”: „Zaznaczaj” as one dropdown of the catalogue's tree, the properties
 * of what is selected (they scroll), and one row of the four actions „Kopiuj”, „Wklej”, „Usuń” and
 * „Odznacz”, each saying in its tooltip what it waits for, with a line of what the clipboard holds,
 * which other maps of the session paste too. With nothing selected and nothing copied the actions and
 * that line leave, so the catalogue under the block keeps the room.
 */
export function createSelectPanel(deps: SelectPanelDeps): SelectPanel {
  const { words } = deps;
  const own = words.select;
  const tag = bcp47Tag();
  const root = element('div', 'editor-objects__select');
  const filterRow = element('div', 'editor-objects__field');
  const filterCaption = element('span', 'editor-objects__caption');
  write(filterCaption, own.filter);
  const filter = dropdownControl<ObjectFilter>({
    label: own.filter,
    className: 'on-res-select',
    entries: treeEntries(words, { all: own.all, whole: words.tree.whole }, deps.present),
    active: 'all',
    onPick: (id) => deps.filter(id),
  });
  setTip(filterRow, own.filterTip);
  filterRow.append(filterCaption, filter.root);
  const empty = noteLine(own.empty);
  const props = element('div', 'editor-objects__selected');
  props.append(empty, ...deps.views);
  const row = element('div', 'editor-objects__actions');
  row.setAttribute('role', 'toolbar');
  row.setAttribute('aria-label', own.actions);
  const buttons = ACTIONS.map((action) => {
    const control = button('on-button');
    write(control, own[action]);
    control.addEventListener('click', () => deps.actions[action]());
    return { action, control };
  });
  row.append(...buttons.map(({ control }) => control));
  const roving = rovingGrid(row, (): GridLines => [buttons.map(({ control }) => control)]);
  const held = element('p', 'editor-note');
  root.append(filterRow, props, row, held);
  /** The scrolled parts the author moved off their top since the last rewind: writing a scroll offset
   *  lays the page out at once, so the parts still at their top are left alone. A part back at its top,
   *  as a rewind leaves it, needs none. */
  const scrolledOff = new Set<Element>();
  root.addEventListener(
    'scroll',
    ({ target }) => {
      if (!(target instanceof Element) || !target.matches(SCROLLED)) return;
      if (target.scrollTop > 0) scrolledOff.add(target);
      else scrolledOff.delete(target);
    },
    { capture: true, passive: true },
  );
  return {
    element: root,
    rewind() {
      for (const part of scrolledOff) part.scrollTop = 0;
      scrolledOff.clear();
    },
    show(state) {
      filter.setActive(state.filter);
      setHidden(empty, state.selected > 0);
      // With a selection the inspector takes the line, unless the filter narrows what the next press takes.
      setHidden(filterRow, state.selected > 0 && state.filter === 'all');
      root.toggleAttribute('data-selected', state.selected > 0);
      const idle = state.selected === 0 && state.copied === null && !state.pasting;
      setHidden(row, idle);
      // An empty clipboard is said by „Wklej” itself, which then waits; the line would only take room.
      setHidden(held, state.copied === null);
      for (const { action, control } of buttons) {
        const waits = action === 'paste' ? state.copied === null : state.selected === 0;
        setDisabled(control, waits);
        const tip = formatMessage(words.tools.key, { key: KEY_NAMES[action] });
        setTip(
          control,
          waits
            ? action === 'paste'
              ? own.needsCopy
              : own.needsSelection
            : joinSentences(deps.shell, [own[`${action}Tip`], tip]),
        );
      }
      const paste = buttons.find(({ action }) => action === 'paste')?.control;
      if (paste !== undefined) setAttribute(paste, 'aria-pressed', String(state.pasting));
      roving.rest();
      const { copied } = state;
      if (copied !== null)
        write(
          held,
          countText(copied.from === null ? own.copied : own.copiedFrom, copied.count, tag, {
            map: copied.from ?? '',
          }),
        );
    },
  };
}
