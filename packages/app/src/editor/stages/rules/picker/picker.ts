import {
  type CatalogueEntry,
  type CatalogueSearch,
  entryExample,
  entryFacts,
  entrySentence,
  familyOf,
  GAP,
  type PickerTable,
  type SentenceContext,
  type Shelf,
  type ShelfView,
  searchCatalogue,
  sentenceText,
  shelvesOf,
} from '@open-northland/editor/rules';
import {
  button,
  element,
  setAttribute,
  setChildren,
  setDisabled,
  write,
} from '../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import { openEditorDialog } from '../../../controls/dialog.js';
import { noteLine } from '../../../controls/note.js';
import { createSearchField } from '../../../controls/search-field.js';
import { lineWalk } from '../../../controls/walk.js';
import { optionalLabel, sentenceNodes } from '../../../rule-lines/sentence-view.js';
import './picker.css';

/** Design px of the picker's width, an editor design value (a wide dialog). */
const PICKER_WIDTH = 1040;
/** The script's own words for a line of each table. */
const SCRIPT_KEYWORDS = { goals: 'goal', results: 'result' } as const satisfies Record<PickerTable, string>;
const OTHER_TABLE = { goals: 'results', results: 'goals' } as const satisfies Record<
  PickerTable,
  PickerTable
>;
const ENTRY_KEYS = new Set(['ArrowUp', 'ArrowDown', 'Home', 'End']);
/** The walking keys a text field keeps for its caret. */
const FIELD_KEYS = new Set(['Home', 'End']);
const ALL_SHELF: Shelf = 'all';
const BACKSPACE = 'Backspace';

export interface PickerDeps {
  readonly words: EditorMessages;
  readonly table: PickerTable;
  readonly search: CatalogueSearch;
  readonly context: SentenceContext;
  readonly scale: number;
  /** What the search field holds when the picker opens. */
  readonly query: string;
  /** The interval of a repeating rule that takes no second one, as its sentence reads its time; null
   *  where a time condition can be added. */
  readonly interval: string | null;
  readonly add: (entry: CatalogueEntry) => void;
  /** Lead the author to the interval the rule has, in place of a second one. */
  readonly changeInterval: () => void;
  /** Open the picker of the other table with `query`. */
  readonly other: (query: string) => void;
  readonly closed: () => void;
}

export interface Picker {
  close(): void;
}

/** An entry's button in the list item it stays in. */
interface EntryRow {
  readonly row: HTMLButtonElement;
  readonly item: HTMLLIElement;
}

const keyOf = (entry: CatalogueEntry): string => `${entry.table} ${entry.kind}`;
const hasOptional = (entry: CatalogueEntry, context: SentenceContext): boolean =>
  entrySentence(entry, context).some((part) => part.kind === 'optional');

/**
 * The picker of a new condition or action. The arrows move the choice, Enter or a double click adds it,
 * typing reaches the search wherever the focus rests. On a rule repeating on an interval, `timePassed`
 * leads to that interval instead of adding a second one.
 */
export function openPicker(deps: PickerDeps): Picker {
  const { words, table, context } = deps;
  const picker = words.rules.picker;
  const shelves = shelvesOf(table);
  const everything = shelves.find((each) => each.shelf === 'all')?.entries ?? [];
  const dialog = openEditorDialog({
    title: picker[table === 'goals' ? 'conditions' : 'actions'],
    subtitle: formatMessage(picker.subtitle, { count: everything.length }),
    width: PICKER_WIDTH,
    scale: deps.scale,
    closed: deps.closed,
    actions: {
      cancel: picker.cancel,
      primary: { label: picker[table === 'goals' ? 'conditions' : 'actions'], run: () => confirmChoice() },
    },
  });
  dialog.window.classList.add('editor-picker');
  const confirm = dialog.primary;

  // What is typed is looked for on every shelf, a shelf picked afterwards narrowing it.
  let typed = deps.query.trim() !== '';
  let shelf: Shelf = typed ? ALL_SHELF : 'common';
  let chosen: string | null = null;

  const field = createSearchField(
    {
      placeholder: picker[table === 'goals' ? 'searchConditions' : 'searchActions'],
      label: picker.searchLabel,
      tip: '',
    },
    'editor-picker__search',
    () => {
      if (!typed && searching()) shelf = ALL_SHELF;
      typed = searching();
      chosen = null;
      render();
    },
    () => dialog.close(),
  );
  const search = field.input;
  search.value = deps.query;
  const shelfList = element('ul', 'editor-picker__shelves');
  shelfList.setAttribute('aria-label', picker.categoriesLabel);
  const entryList = element('ul', 'editor-picker__entries');
  entryList.setAttribute('aria-label', picker.entriesLabel);
  const about = element('aside', 'editor-picker__about');
  const columns = element('div', 'editor-picker__columns');
  columns.append(shelfList, entryList, about);
  const note = noteLine(picker.keys);
  dialog.body.append(field.element, columns, note);

  /** An entry's sentence with its gaps and its optional parts as chips. */
  const sentenceLine = (entry: CatalogueEntry): HTMLElement => {
    const line = element('span', 'editor-picker__line');
    line.append(
      ...sentenceNodes(entrySentence(entry, context), {
        slot() {
          const gap = element('i', 'editor-picker__gap');
          write(gap, GAP);
          return gap;
        },
        hidden(part) {
          const chip = element('span', 'editor-option');
          write(chip, optionalLabel(part));
          return chip;
        },
      }),
    );
    return line;
  };

  // ---------- each entry's row, made once in its item: its sentence alone, the rest beside the list ----------
  const rows = new Map<string, EntryRow>();
  const entryRow = (entry: CatalogueEntry): EntryRow => {
    const key = keyOf(entry);
    const known = rows.get(key);
    if (known !== undefined) return known;
    const row = button('editor-picker__entry');
    row.append(sentenceLine(entry));
    const item = element('li', '');
    item.append(row);
    row.addEventListener('click', () => {
      chosen = key;
      render();
    });
    row.addEventListener('dblclick', () => {
      chosen = key;
      confirmChoice();
    });
    rows.set(key, { row, item });
    return { row, item };
  };

  const searching = (): boolean => search.value.trim() !== '';
  /** What the search finds, in its order; null while nothing is typed. */
  const found = (): readonly CatalogueEntry[] | null =>
    searching() ? searchCatalogue(deps.search, table, search.value) : null;
  /** What `view` holds: its entries while nothing is typed, else what the search found among its
   *  members, a family's kinds each on its own, in the search's order. */
  const onShelf = (view: ShelfView | undefined, hits: readonly CatalogueEntry[] | null) => {
    if (view === undefined) return [];
    if (hits === null) return view.entries;
    const held = new Set(view.members.map(keyOf));
    return hits.filter((entry) => held.has(keyOf(entry)));
  };
  const shown = (): readonly CatalogueEntry[] =>
    onShelf(
      shelves.find((each) => each.shelf === shelf),
      found(),
    );
  const intervalTaken = (entry: CatalogueEntry | undefined): boolean =>
    deps.interval !== null && entry?.table === 'goals' && entry.kind === 'timePassed';

  function shelfName(name: Shelf): string {
    if (name === 'common') return picker.common;
    if (name === 'all') return picker.all;
    return context.vocabulary.categories[name];
  }

  /** The shelves, each counting what it holds of the search's finds while something is typed. */
  function drawShelves(hits: readonly CatalogueEntry[] | null): void {
    const items: HTMLElement[] = [];
    if (hits !== null) {
      const head = element('li', 'editor-picker__found');
      write(head, formatMessage(picker.found, { count: hits.length }));
      items.push(head);
    }
    for (const view of shelves) {
      const item = element('li', '');
      const control = button('editor-picker__shelf');
      const name = element('span', '');
      write(name, shelfName(view.shelf));
      const count = element('small', '');
      write(count, String(onShelf(view, hits).length));
      control.append(name, count);
      setAttribute(control, 'aria-pressed', String(view.shelf === shelf));
      control.tabIndex = view.shelf === shelf ? 0 : -1;
      control.dataset.shelf = view.shelf;
      control.addEventListener('click', () => pickShelf(view.shelf));
      item.append(control);
      items.push(item);
    }
    shelfList.replaceChildren(...items);
  }

  function drawNothing(): void {
    const item = element('li', 'editor-picker__none');
    const text = element('p', '');
    write(text, formatMessage(picker.none, { query: search.value.trim() }));
    const actions = element('div', 'editor-picker__none-actions');
    const common = button('on-button');
    write(common, picker.showCommon);
    common.addEventListener('click', () => {
      search.value = '';
      pickShelf('common');
    });
    actions.append(common);
    const other = OTHER_TABLE[table];
    const hits = searchCatalogue(deps.search, other, search.value).length;
    if (hits > 0) {
      const elsewhere = button('on-button on-button--primary');
      write(
        elsewhere,
        formatMessage(picker[other === 'goals' ? 'inConditions' : 'inActions'], { count: hits }),
      );
      elsewhere.addEventListener('click', () => {
        const query = search.value;
        dialog.close();
        deps.other(query);
      });
      actions.append(elsewhere);
    }
    item.append(text, actions);
    entryList.replaceChildren(item);
  }

  function drawAbout(entry: CatalogueEntry | undefined): void {
    // Without an entry to describe, the entries take the room.
    columns.dataset.about = String(entry !== undefined);
    if (entry === undefined) {
      about.replaceChildren();
      return;
    }
    const facts = entryFacts(entry);
    const name = element('p', 'editor-picker__name');
    name.append(sentenceLine(entry));
    const example = element('p', 'editor-rule__sentence editor-picker__example');
    write(
      example,
      formatMessage(picker.example, { example: sentenceText(entryExample(entry, context), GAP) }),
    );
    const parts: HTMLElement[] = [name, example];
    const paragraph = (text: string): void => {
      const node = noteLine(text);
      parts.push(node);
    };
    if (intervalTaken(entry) && deps.interval !== null)
      paragraph(formatMessage(picker.intervalTaken, { time: deps.interval }));
    if (hasOptional(entry, context)) paragraph(picker.optionalNote);
    const family = entry.table === 'shortcuts' ? null : familyOf(entry.table, entry.kind);
    if (family !== null) {
      paragraph(formatMessage(picker.familyNote, { chooser: words.rules.opened.families[family.family] }));
      const related = element('ul', 'editor-picker__family');
      related.setAttribute('aria-label', picker.familyKinds);
      for (const kind of family.kinds) {
        if (kind === entry.kind) continue;
        const item = element('li', '');
        // A kind of the entry's family is a kind of its table.
        write(item, sentenceText(entrySentence({ ...entry, kind } as CatalogueEntry, context), GAP));
        related.append(item);
      }
      parts.push(related);
    }
    const list = element('dl', '');
    const term = (name: string, value: string, code = false): void => {
      const dt = element('dt', '');
      write(dt, name);
      const dd = element('dd', '');
      const text = element(code ? 'code' : 'span', '');
      write(text, value);
      dd.append(text);
      list.append(dt, dd);
    };
    term(picker.category, context.vocabulary.categories[facts.category]);
    term(picker.kindName, facts.kinds.join(words.shell.listJoiner), true);
    const originals = facts.originals.map((name) => `${SCRIPT_KEYWORDS[facts.table]} ${name}`);
    // A kind of our own has no name in the original's scripts.
    if (originals.length > 0) term(picker.originalName, originals.join(words.shell.listJoiner), true);
    parts.push(list);
    about.replaceChildren(...parts);
  }

  function render(): void {
    const hits = found();
    const entries = onShelf(
      shelves.find((each) => each.shelf === shelf),
      hits,
    );
    if (chosen === null || !entries.some((entry) => keyOf(entry) === chosen))
      chosen = entries[0] === undefined ? null : keyOf(entries[0]);
    drawShelves(hits);
    // Rows that stay are not moved: moving the clicked one out of the list would take its focus and
    // lay the list out half empty, which scrolls it.
    if (entries.length === 0) drawNothing();
    else
      setChildren(
        entryList,
        entries.map((entry) => {
          const { row, item } = entryRow(entry);
          const current = keyOf(entry) === chosen;
          setAttribute(row, 'aria-pressed', String(current));
          row.tabIndex = current ? 0 : -1;
          return item;
        }),
      );
    const entry = entries.find((each) => keyOf(each) === chosen);
    drawAbout(entry);
    const interval = intervalTaken(entry);
    write(confirm, interval ? picker.changeInterval : picker[table === 'goals' ? 'conditions' : 'actions']);
    setDisabled(confirm, entry === undefined);
    rows.get(chosen ?? '')?.row.scrollIntoView({ block: 'nearest' });
  }

  /** Show shelf `next`, narrowing what the search found to it while something is typed. */
  function pickShelf(next: Shelf): void {
    shelf = next;
    chosen = null;
    render();
    shelfList.querySelector<HTMLElement>(`[data-shelf="${next}"]`)?.focus();
  }

  function confirmChoice(): void {
    const entry = shown().find((each) => keyOf(each) === chosen);
    if (entry === undefined) return;
    dialog.close();
    if (intervalTaken(entry)) deps.changeInterval();
    else deps.add(entry);
  }

  /** Walk the shelves, or the shown entries, by `key`; whether it walked. */
  function walk(key: string, inShelves: boolean): boolean {
    if (inShelves) {
      const at = lineWalk(
        key,
        shelves.findIndex((view) => view.shelf === shelf),
        shelves.length,
      );
      const next = at === null ? undefined : shelves[at];
      if (next !== undefined) pickShelf(next.shelf);
      return next !== undefined;
    }
    const entries = shown();
    const at = lineWalk(
      key,
      entries.findIndex((entry) => keyOf(entry) === chosen),
      entries.length,
    );
    const next = at === null ? undefined : entries[at];
    if (next === undefined) return false;
    chosen = keyOf(next);
    render();
    if (document.activeElement !== search) rows.get(chosen)?.row.focus();
    return true;
  }

  dialog.element.addEventListener('keydown', (event) => {
    // An input method's keys choose its candidate; none of them walks or adds.
    if (event.isComposing) return;
    const { target } = event;
    const inShelves = target instanceof Node && shelfList.contains(target);
    const onRow = target instanceof Node && entryList.contains(target);
    const onEntries = target === search || target === dialog.window || onRow;
    // Home and End move in the search field while it has the focus.
    const walks = ENTRY_KEYS.has(event.key) && !(target === search && FIELD_KEYS.has(event.key));
    if (walks && (inShelves || onEntries)) {
      if (walk(event.key, inShelves)) event.preventDefault();
      event.stopPropagation();
      return;
    }
    // The dialog's own Enter presses the primary button from the search and the window; a row is a
    // button, which that Enter leaves alone.
    if (event.key === 'Enter' && onRow) {
      event.preventDefault();
      confirmChoice();
      return;
    }
    // Typing reaches the search from anywhere in the picker: the key moves the focus there and types in
    // it, an accented letter, a dead key and an input method alike. AltGr and Option type letters too.
    const shortcut = event.metaKey || (event.ctrlKey && !event.altKey);
    const typing = event.key === BACKSPACE || ([...event.key].length === 1 && event.key !== ' ');
    if (target === search || shortcut || !typing) return;
    search.focus();
    search.setSelectionRange(search.value.length, search.value.length);
  });
  render();
  return { close: dialog.close };
}
