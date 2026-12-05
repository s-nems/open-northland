import type { CategoryFilter, ObjectCategory } from '@open-northland/editor/objects';
import { GLYPH } from '../../../../hud/dom/icons.js';
import { button, element, setAttribute, setChildren, setTip, write } from '../../../../hud/dom/parts/dom.js';
import { pictureSlot } from '../../../../hud/dom/static-picture.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import { type GridLines, rovingGrid } from '../../../controls/grid.js';
import { createSearchField } from '../../../controls/search-field.js';
import { type SearchWords, searchCatalogue } from '../catalogue/entries.js';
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
  /** Whether `entry` is one an author rarely places, which search ranks after the others and a chip
   *  never chooses first. */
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
  /** The owner of what the author places, on one line with the narrowing bars over the tiles, where the
   *  author sees whom the list is for; null for none. */
  readonly owner: HTMLElement | null;
  /** The bars over the tiles that narrow what the catalogue offers, as the nation switch does. */
  readonly narrows: readonly PickerNarrow<Entry>[];
}

/** A bar over the tiles that narrows what the catalogue offers, shown over the categories it `heads`
 *  and over search. */
export interface PickerNarrow<Entry> {
  readonly element: HTMLElement;
  readonly offers: (entry: Entry) => boolean;
  readonly heads: (category: ObjectCategory) => boolean;
}

/** A catalogue: chips, search, tiles, and „Ostatnie” for the caller to lay. */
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
  /** What a narrowing bar offers changed: the tiles follow. */
  refresh(): void;
  /** How far the tiles are scrolled, in px, which `scrollTo` gives back. */
  scrolled(): number;
  scrollTo(top: number): void;
  dispose(): void;
}

/** The heading of a part of a category where „Wszystko” lists every category: the category's name, and the
 *  part's after it. */
const partHeading = (category: string, part: string | null): string =>
  part === null ? category : `${category} · ${part}`;

/**
 * A catalogue of the Obiekty stage: a chip for everything and one per category; „Ostatnie” with
 * thumbnails; the search, whose first letter turns to every category and whose hits stand under their
 * categories' headings, the category of the best hit first, the entries an author rarely places after the
 * others and those only a category's words find apart, a chip then narrowing them; Enter or Down goes to
 * the first hit; and the tiles, under their category's headings.
 */
export function createPicker<Entry extends PickerEntry>(deps: PickerDeps<Entry>): Picker<Entry> {
  const { words, catalogue, kinds } = deps;
  const { categoryOf, rarelyPlaced } = kinds;
  const root = element('div', 'editor-objects__picker');
  const lifetime = new AbortController();
  /** What the chips show: every category or one. */
  let filter: CategoryFilter = 'plants';
  /** The chip a search's first letter left for „Wszystko”, which an emptied search gives back; null while
   *  no search runs or the author pressed a chip in it. */
  let beforeSearch: CategoryFilter | null = null;
  /** Whether the field held a search as it was last read. */
  let wasSearching = false;
  let recent: Entry[] = [];
  let chosen: Entry | null = null;
  let armed = true;
  const { narrows } = deps;
  /** What the catalogue offers as the narrowing bars stand. */
  const offered = (): readonly Entry[] =>
    catalogue.filter((entry) => narrows.every((narrow) => narrow.offers(entry)));
  /** `entries` with the rarely placed ones after the others, each part in its order. */
  const ordinaryFirst = (entries: readonly Entry[]): Entry[] => [
    ...entries.filter((entry) => !rarelyPlaced(entry)),
    ...entries.filter(rarelyPlaced),
  ];

  const chips = element('div', 'editor-objects__chips');
  chips.setAttribute('role', 'toolbar');
  chips.setAttribute('aria-label', words.categories.label);
  const searching = (): boolean => search.input.value.trim() !== '';
  const allChip = button('on-button editor-objects__chip');
  write(allChip, words.allKinds.label);
  setTip(allChip, words.allKinds.tip);
  allChip.addEventListener('click', () => {
    filter = 'all';
    beforeSearch = null;
    draw();
    // The whole catalogue opens on the armed entry.
    if (chosen !== null && !searching()) tiles.reveal(chosen);
    else tiles.scrollTo(0);
  });
  const categoryChips = kinds.chips.map(({ id, disabled }) => {
    const chip = button('on-button editor-objects__chip');
    write(chip, words.categories[id].label);
    setTip(chip, disabled ?? words.categories[id].tip);
    if (disabled !== null) chip.setAttribute('aria-disabled', 'true');
    chip.addEventListener('click', () => {
      if (disabled !== null) return;
      filter = id;
      // Under a search the chip narrows the hits to its category.
      if (searching()) {
        beforeSearch = null;
        draw();
        tiles.scrollTo(0);
        return;
      }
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
  const chipOf: readonly { readonly id: CategoryFilter; readonly chip: HTMLButtonElement }[] = [
    { id: 'all', chip: allChip },
    ...categoryChips,
  ];
  chips.append(...chipOf.map(({ chip }) => chip));
  layCategoryChips(chips, chipOf.length, lifetime.signal);
  const chipRoving = rovingGrid(chips, (): GridLines => [chipOf.map(({ chip }) => chip)]);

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
    // A kind without a picture shows the catalogue tile's mark, so every button keeps one size.
    void kinds.look.paint(entry, image).then((drawn) => {
      if (!drawn) image.replaceWith(element('span', 'editor-objects__blank', GLYPH.star));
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
    () => {
      // A search's first letter turns to every category; emptied, it gives the chip back.
      const now = searching();
      if (now && !wasSearching) {
        beforeSearch = filter;
        filter = 'all';
      } else if (!now && beforeSearch !== null) {
        filter = beforeSearch;
        beforeSearch = null;
      }
      wasSearching = now;
      draw();
    },
  );
  search.input.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown' && tiles.focusFirst()) event.preventDefault();
    if (event.key !== 'Enter' || event.isComposing) return;
    const first = shownNow().groups.flatMap((group) => group.entries)[0];
    if (first === undefined) return;
    event.preventDefault();
    deps.onChoose(first, true);
  });
  const tiles = createCatalogueTiles(deps.label, kinds.look, (entry) => deps.onChoose(entry, true));
  // Whom the list is for: the owner and the people, one line over the tiles.
  const forRow = element('div', 'editor-objects__for');
  forRow.append(...(deps.owner === null ? [] : [deps.owner]), ...narrows.map((narrow) => narrow.element));
  root.append(chips, search.element, forRow, tiles.element);

  const label = (id: ObjectCategory): string => words.categories[id].label;
  /** The hits of the search, ranked, under the heading of their category: the category of the best hit
   *  first, and those only a category's words find after every category's found by name. */
  const hitsOf = (
    query: string,
  ): { readonly groups: readonly TileGroup<Entry>[]; readonly held: ReadonlySet<ObjectCategory> } => {
    const hits = searchCatalogue(offered(), query);
    const held = new Set([...hits.byName, ...hits.byCategory].map(categoryOf));
    const shown = (entry: Entry): boolean => filter === 'all' || categoryOf(entry) === filter;
    const byCategory = (entries: readonly Entry[]): Map<ObjectCategory, Entry[]> => {
      const parts = new Map<ObjectCategory, Entry[]>();
      for (const entry of ordinaryFirst(entries.filter(shown))) {
        const part = parts.get(categoryOf(entry)) ?? [];
        part.push(entry);
        parts.set(categoryOf(entry), part);
      }
      return parts;
    };
    const groups = [
      ...[...byCategory(hits.byName)].map(([id, entries]) => ({ heading: label(id), entries })),
      ...[...byCategory(hits.byCategory)].map(([id, entries]) => ({
        heading: formatMessage(words.fromCategory, { category: label(id) }),
        entries,
      })),
    ];
    return { groups, held };
  };
  /** What the tiles show now: the hits of a search, else a category in its parts, else every category
   *  under its name; and the categories a search's hits fall in, null without a search. */
  const shownNow = (): {
    readonly groups: readonly TileGroup<Entry>[];
    readonly held: ReadonlySet<ObjectCategory> | null;
  } => {
    const query = search.input.value.trim();
    if (query !== '') return hitsOf(query);
    const inCategory = (id: ObjectCategory) =>
      kinds.groups(
        offered().filter((entry) => categoryOf(entry) === id),
        id,
      );
    const groups =
      filter !== 'all'
        ? inCategory(filter)
        : kinds.chips.flatMap(({ id }) =>
            inCategory(id).map((group) => ({ ...group, heading: partHeading(label(id), group.heading) })),
          );
    return { groups, held: null };
  };
  const draw = (): void => {
    const query = search.input.value.trim();
    for (const narrow of narrows) narrow.element.hidden = filter !== 'all' && !narrow.heads(filter);
    const { groups, held } = shownNow();
    // Under a search a category without a hit fades.
    for (const { id, chip } of chipOf) {
      setAttribute(chip, 'aria-pressed', String(id === filter));
      chip.toggleAttribute('data-empty', held !== null && id !== 'all' && !held.has(id));
    }
    chipRoving.rest();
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
    tiles.show(groups, chosen, armed, formatMessage(words.noMatch, { query }));
  };

  const picker: Picker<Entry> = {
    element: root,
    recent: recentRow,
    show(next, nextArmed) {
      chosen = next;
      armed = nextArmed;
      // „Wszystko” and a search hold whatever the author chooses in them.
      if (
        !searching() &&
        filter !== 'all' &&
        kinds.chips.some(({ id, disabled }) => id === categoryOf(next) && disabled === null)
      )
        filter = categoryOf(next);
      draw();
    },
    remember(entry) {
      recent = [entry, ...recent.filter((other) => other !== entry)].slice(0, RECENT_KINDS);
    },
    reveal(entry) {
      tiles.reveal(entry);
    },
    firstOf(id) {
      const shown = ordinaryFirst(offered().filter((entry) => categoryOf(entry) === id));
      return shown.find(kinds.leads) ?? shown[0];
    },
    refresh: () => draw(),
    scrolled: () => tiles.scrolled(),
    scrollTo: (top) => tiles.scrollTo(top),
    dispose() {
      lifetime.abort();
      tiles.dispose();
    },
  };
  return picker;
}
