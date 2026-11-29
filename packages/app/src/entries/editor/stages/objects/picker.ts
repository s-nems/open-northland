import type { ObjectCategory } from '@open-northland/editor/objects';
import { button, element, setAttribute, setChildren, setTip, write } from '../../../../hud/dom/parts/dom.js';
import { createSwitch } from '../../../../hud/dom/parts/switch.js';
import { pictureSlot } from '../../../../hud/dom/static-picture.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import { type GridLines, rovingGrid } from '../../shell/grid.js';
import { createSearchField } from '../../shell/search-field.js';
import { type SearchWords, searchCatalogue } from './catalogue.js';
import { layCategoryChips } from './category-chips.js';
import { createCatalogueTiles, type TileGroup, type TileLook } from './tiles.js';

/** Entries „Ostatnie” keeps. An editor design value. */
const RECENT_KINDS = 4;

/** What a picker lists: entries search can find by their words. */
export interface PickerEntry {
  readonly search: SearchWords;
}

/** How a picker shows its entries: the chips, each category's tiles and each entry's tile. */
export interface PickerKinds<Entry extends PickerEntry> {
  /** The chips in their order; a disabled one names why in its tooltip. */
  readonly chips: readonly { readonly id: ObjectCategory; readonly disabled: string | null }[];
  readonly categoryOf: (entry: Entry) => ObjectCategory;
  /** Whether `entry` shows only with „Pokaż wszystkie”; a catalogue without such entries shows no switch. */
  readonly rarelyPlaced: (entry: Entry) => boolean;
  /** Whether a chip chooses `entry` before the category's other entries. */
  readonly leads: (entry: Entry) => boolean;
  /** The tiles of a category's `entries`, under headings where the category has parts. */
  readonly groups: (entries: readonly Entry[], category: ObjectCategory) => readonly TileGroup<Entry>[];
  readonly look: TileLook<Entry>;
}

export interface PickerDeps<Entry extends PickerEntry> {
  readonly words: EditorMessages['objects'];
  /** Every entry, in the catalogue's order. */
  readonly catalogue: readonly Entry[];
  readonly kinds: PickerKinds<Entry>;
  /** The accessible name of the tiles' list. */
  readonly label: string;
  /** The author chose `entry`: from a tile, „Ostatnie” or search, which `remembered` says puts it in
   *  „Ostatnie”, or as a category's first entry. */
  readonly onChoose: (entry: Entry, remembered: boolean) => void;
  /** The owner of what the author places, on one line with the narrowing bar over the tiles, where the
   *  author sees whom the list is for; null for none. */
  readonly owner: HTMLElement | null;
  /** A bar over the tiles that narrows what the catalogue offers, as the nation switch does, shown
   *  over the categories it `heads` and over search; null for none. */
  readonly narrow: {
    readonly element: HTMLElement;
    readonly offers: (entry: Entry) => boolean;
    readonly heads: (category: ObjectCategory) => boolean;
  } | null;
}

/** A catalogue: chips, search with „Pokaż wszystkie”, tiles, and „Ostatnie” for the caller to lay. */
export interface Picker<Entry> {
  readonly element: HTMLElement;
  /** „Ostatnie”, which the caller lays outside `element`; hidden while empty. */
  readonly recent: HTMLElement;
  /** Show the catalogue with `chosen` pressed, and whether the tool is taken up. */
  show(chosen: Entry, armed: boolean): void;
  /** Put `entry` first in „Ostatnie”. */
  remember(entry: Entry): void;
  /** Open `entry`'s category unless search is on, and scroll its tile into view. */
  reveal(entry: Entry): void;
  /** The entry of a category a chip chooses: the first that leads, else its first. */
  firstOf(category: ObjectCategory): Entry | undefined;
  /** What the narrowing bar offers changed: the tiles follow. */
  refresh(): void;
  /** How far the tiles are scrolled, in px, which `scrollTo` gives back. */
  scrolled(): number;
  scrollTo(top: number): void;
  dispose(): void;
}

/**
 * A catalogue of the Obiekty stage: one chip per category; „Pokaż wszystkie” for the
 * entries an author rarely places; „Ostatnie” with thumbnails; the search over every category, ranked,
 * whose Enter or Down goes to the first hit; and the tiles, under their category's headings.
 */
export function createPicker<Entry extends PickerEntry>(deps: PickerDeps<Entry>): Picker<Entry> {
  const { words, catalogue, kinds } = deps;
  const { categoryOf, rarelyPlaced } = kinds;
  const root = element('div', 'editor-objects__picker');
  let category: ObjectCategory = 'trees';
  let showAll = false;
  let recent: Entry[] = [];
  let chosen: Entry | null = null;
  let armed = true;
  const narrow = deps.narrow;
  /** What the catalogue offers as the narrowing bar stands, rarely placed or not. */
  const offered = (): readonly Entry[] =>
    narrow === null ? catalogue : catalogue.filter((entry) => narrow.offers(entry));
  const shownKinds = (): readonly Entry[] =>
    showAll ? offered() : offered().filter((entry) => !rarelyPlaced(entry));

  const chips = element('div', 'editor-objects__chips');
  chips.setAttribute('role', 'toolbar');
  chips.setAttribute('aria-label', words.categories.label);
  const chipOf = kinds.chips.map(({ id, disabled }) => {
    const chip = button('on-button editor-objects__chip');
    write(chip, words.categories[id].label);
    setTip(chip, disabled ?? words.categories[id].tip);
    if (disabled !== null) chip.setAttribute('aria-disabled', 'true');
    chip.addEventListener('click', () => {
      if (disabled !== null) return;
      category = id;
      search.input.value = '';
      const first = picker.firstOf(id);
      const held = chosen !== null && categoryOf(chosen) === id;
      if (first !== undefined && !held) deps.onChoose(first, false);
      else draw();
      // The list opens on the armed entry where the category holds it, else at its top.
      if (held && chosen !== null) tiles.reveal(chosen);
      else tiles.scrollTo(0);
    });
    return { id, chip };
  });
  chips.append(...chipOf.map(({ chip }) => chip));
  layCategoryChips(chips, chipOf.length);
  const chipRoving = rovingGrid(chips, (): GridLines => [chipOf.map(({ chip }) => chip)]);

  const allRow = element('label', 'editor-objects__all');
  const allLabel = element('span', 'editor-objects__caption');
  write(allLabel, words.showAll);
  const all = createSwitch(words.showAll, words.showAllTip, (next) => {
    showAll = next;
    draw();
  });
  allRow.append(all.element, allLabel);
  allRow.hidden = !catalogue.some(rarelyPlaced);

  const recentRow = element('div', 'editor-objects__recent');
  const recentLabel = element('span', 'editor-objects__caption');
  write(recentLabel, words.recent);
  const recentButtons = new Map<Entry, HTMLButtonElement>();
  const recentButton = (entry: Entry): HTMLButtonElement => {
    const known = recentButtons.get(entry);
    if (known !== undefined) return known;
    const control = button('on-button editor-objects__recent-kind');
    const label = kinds.look.label(entry);
    control.setAttribute('aria-label', label);
    setTip(control, label);
    const image = pictureSlot();
    control.append(image);
    void kinds.look.paint(entry, image).then((drawn) => {
      if (!drawn) write(control, label);
    });
    control.addEventListener('click', () => {
      deps.onChoose(entry, true);
      tiles.reveal(entry);
    });
    recentButtons.set(entry, control);
    return control;
  };

  const search = createSearchField(
    { placeholder: words.search, label: words.searchLabel, tip: words.searchTip },
    'editor-objects__search',
    () => draw(),
  );
  search.input.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown' && tiles.focusFirst()) event.preventDefault();
    if (event.key !== 'Enter' || event.isComposing) return;
    const first = groups().flatMap((group) => group.entries)[0];
    if (first === undefined) return;
    event.preventDefault();
    deps.onChoose(first, true);
  });
  const tiles = createCatalogueTiles(deps.label, kinds.look, (entry) => deps.onChoose(entry, true));
  const revealAll = button('on-button editor-objects__reveal-all');
  write(revealAll, words.showAll);
  revealAll.hidden = true;
  revealAll.addEventListener('click', () => {
    showAll = true;
    draw();
    tiles.focusFirst();
  });
  // „Pokaż wszystkie” beside the search, both of which change what the list holds.
  const searchRow = element('div', 'editor-objects__search-row');
  searchRow.append(search.element, allRow);
  // Whom the list is for: the owner and the people, one line over the tiles.
  const forRow = element('div', 'editor-objects__for');
  forRow.append(...(deps.owner === null ? [] : [deps.owner]), ...(narrow === null ? [] : [narrow.element]));
  root.append(chips, searchRow, forRow, tiles.element, revealAll);

  /** What the tiles show now: the ranked hits of a search, those found by their names first and those
   *  only their category finds apart, else the category, „Inne” in its parts. */
  const groups = (): readonly TileGroup<Entry>[] => {
    const query = search.input.value.trim();
    if (query !== '') {
      const hits = searchCatalogue(shownKinds(), query);
      return [
        { heading: null, entries: hits.byName },
        { heading: hits.byName.length > 0 ? words.fromCategories : null, entries: hits.byCategory },
      ];
    }
    return kinds.groups(
      shownKinds().filter((entry) => categoryOf(entry) === category),
      category,
    );
  };
  const draw = (): void => {
    const searching = search.input.value.trim() !== '';
    if (narrow !== null) narrow.element.hidden = !searching && !narrow.heads(category);
    for (const { id, chip } of chipOf)
      setAttribute(chip, 'aria-pressed', String(!searching && id === category));
    chipRoving.rest();
    all.update(showAll, true);
    const controls = recent.map(recentButton);
    for (const [entry, control] of recentButtons)
      setAttribute(control, 'aria-pressed', String(entry === chosen));
    // The kind chosen from the row moves to its front, and a moved button loses the keyboard.
    const focused = document.activeElement;
    // An empty „Ostatnie” takes no room from the list.
    recentRow.hidden = controls.length === 0;
    setChildren(recentRow, [recentLabel, ...controls]);
    if (focused instanceof HTMLElement && focused !== document.activeElement && recentRow.contains(focused))
      focused.focus({ preventScroll: true });
    if (chosen === null) return;
    const query = search.input.value.trim();
    // A search the shown kinds do not answer may still find hidden ones: say so, with the way to show them.
    const hidden =
      query !== '' && !showAll && groups().every((group) => group.entries.length === 0)
        ? searchCatalogue(offered(), query)
        : null;
    const onlyHidden = hidden !== null && hidden.byName.length + hidden.byCategory.length > 0;
    tiles.show(
      groups(),
      chosen,
      armed,
      formatMessage(onlyHidden ? words.onlyHidden : words.noMatch, { query }),
    );
    revealAll.hidden = !onlyHidden;
  };

  const picker: Picker<Entry> = {
    element: root,
    recent: recentRow,
    show(next, nextArmed) {
      chosen = next;
      armed = nextArmed;
      if (
        search.input.value.trim() === '' &&
        kinds.chips.some(({ id, disabled }) => id === categoryOf(next) && disabled === null)
      )
        category = categoryOf(next);
      // A kind chosen out of the rarely placed ones keeps them shown.
      if (rarelyPlaced(next)) showAll = true;
      draw();
    },
    remember(entry) {
      recent = [entry, ...recent.filter((other) => other !== entry)].slice(0, RECENT_KINDS);
    },
    reveal(entry) {
      tiles.reveal(entry);
    },
    firstOf(id) {
      const shown = shownKinds().filter((entry) => categoryOf(entry) === id);
      return shown.find(kinds.leads) ?? shown[0];
    },
    refresh: () => draw(),
    scrolled: () => tiles.scrolled(),
    scrollTo: (top) => tiles.scrollTo(top),
    dispose: () => tiles.dispose(),
  };
  return picker;
}
