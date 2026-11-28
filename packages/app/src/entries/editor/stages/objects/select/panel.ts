import type { CategoryFilter } from '@open-northland/editor/objects';
import {
  button,
  element,
  setAttribute,
  setDisabled,
  setHidden,
  setTip,
  write,
} from '../../../../../hud/dom/parts/dom.js';
import { type EditorMessages, joinSentences } from '../../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, pluralForm } from '../../../../../i18n/index.js';
import { type GridLines, rovingGrid } from '../../../shell/grid.js';
import { createCategoryChips } from '../category-chips.js';

/** The keys of the actions, as the keyboard prints them. */
const KEY_NAMES = { copy: 'Ctrl + C', paste: 'Ctrl + V', remove: 'Delete', deselect: 'Esc' } as const;
type Action = keyof typeof KEY_NAMES;
const ACTIONS: readonly Action[] = ['copy', 'paste', 'remove', 'deselect'];

export interface SelectPanelDeps {
  readonly words: EditorMessages['objects'];
  readonly shell: EditorMessages['shell'];
  /** The properties or the summary of what is selected, each hidden while it shows nothing. */
  readonly views: readonly HTMLElement[];
  readonly filter: (filter: CategoryFilter) => void;
  readonly actions: Readonly<Record<Action, () => void>>;
}

/** What the block of „Zaznacz” shows. */
export interface SelectState {
  readonly filter: CategoryFilter;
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
}

/**
 * The block of „Zaznacz” (UI.md "Obiekty", "Selection and properties"): „Zaznaczaj” with „wszystko” and
 * one chip per category, the properties of what is selected (they scroll), and one row of the four
 * actions „Kopiuj”, „Wklej”, „Usuń” and „Odznacz”, each saying in its tooltip what it waits for, with
 * a line of what the clipboard holds, which other maps of the session paste too.
 */
export function createSelectPanel(deps: SelectPanelDeps): SelectPanel {
  const { words } = deps;
  const own = words.select;
  const tag = bcp47Tag();
  const root = element('div', 'editor-objects__select');
  const chips = createCategoryChips(
    words,
    { caption: own.filter, all: own.all, allTip: own.allTip },
    deps.filter,
  );
  const empty = element('p', 'editor-note');
  write(empty, own.empty);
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
  root.append(...chips.parts, props, row, held);
  return {
    element: root,
    show(state) {
      chips.show(state.filter);
      setHidden(empty, state.selected > 0);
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
      write(
        held,
        copied === null
          ? own.nothingCopied
          : formatMessage(pluralForm(copied.count, copied.from === null ? own.copied : own.copiedFrom, tag), {
              count: copied.count,
              map: copied.from ?? '',
            }),
      );
    },
  };
}
