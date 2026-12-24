import {
  departmentOf,
  filterTakes,
  OBJECT_SECTIONS,
  type ObjectDepartment,
  type ObjectFilter,
  type ObjectSection,
} from '@open-northland/editor/objects';
import { formatMessage } from '@open-northland/i18n';
import { GLYPH } from '@open-northland/ui/icons';
import { button, element, setAttribute, setChildren, setTip, write } from '@open-northland/ui/parts/dom';
import { pictureSlot } from '@open-northland/ui/static-picture';
import { createSearchField } from '../../../controls/search-field.js';
import type { EditorMessages } from '../../../i18n/index.js';
import { type SearchWords, searchCatalogue } from '../catalogue/entries.js';
import { createCatalogueTiles, type TileGroup, type TileLook } from './tiles.js';
import { createTreeNav, presentTree } from './tree-nav.js';

/** Entries „Ostatnie” keeps. An editor design value. */
const RECENT_KINDS = 4;

/** What a picker lists: entries search can find by their words. */
export interface PickerEntry {
  readonly search: SearchWords;
}

/** How a picker shows its entries: where each stands in the tree, each section's tiles and each entry's
 *  tile. */
export interface PickerKinds<Entry extends PickerEntry> {
  readonly sectionOf: (entry: Entry) => ObjectSection;
  /** Whether `entry` is one an author rarely places, which search ranks after the others and a chip
   *  never chooses first. */
  readonly rarelyPlaced: (entry: Entry) => boolean;
  /** Whether a chip chooses `entry` before the other entries it shows. */
  readonly leads: (entry: Entry) => boolean;
  /** The entry whose tile shows `entry` while the author browses: itself, or a tile that places one of
   *  several entries, which search alone shows each apart. */
  readonly tileOf: (entry: Entry) => Entry;
  /** The tiles of a section's `entries`, under headings where the section has parts. */
  readonly groups: (entries: readonly Entry[], section: ObjectSection) => readonly TileGroup<Entry>[];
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
   *  „Ostatnie”, or as the first entry of a department or a section. */
  readonly onChoose: (entry: Entry, remembered: boolean) => void;
  /** The bars over the tiles that narrow what the catalogue offers, as the nation switch does. */
  readonly narrows: readonly PickerNarrow<Entry>[];
}

/** A bar over the tiles that narrows what the catalogue offers, shown over everything, over search and
 *  over a department or a section that holds a section it `heads`. */
export interface PickerNarrow<Entry> {
  readonly element: HTMLElement;
  readonly offers: (entry: Entry) => boolean;
  readonly heads: (section: ObjectSection) => boolean;
}

/** A catalogue: the tree's chips, search with „Ostatnie” beside it, and the tiles. */
export interface Picker<Entry> {
  readonly element: HTMLElement;
  /** Show the catalogue with `chosen` pressed, and whether the tool is taken up. */
  show(chosen: Entry, armed: boolean): void;
  /** Put `entry` first in „Ostatnie”, `instead` taken out where given; whether `entry` was not in it. */
  remember(entry: Entry, instead?: Entry): boolean;
  /** Scroll `entry`'s tile into view. */
  reveal(entry: Entry): void;
  /** `entry`'s tile shows anew, as the entry it places changed. */
  redraw(entry: Entry): void;
  /** The entry a chip of `filter` chooses: the first that leads, else its first. */
  firstOf(filter: ObjectFilter): Entry | undefined;
  /** What a narrowing bar offers changed: the tiles follow. */
  refresh(): void;
  dispose(): void;
}

/** A heading of the places it names, the widest first: „Ozdoby · Ruiny i gruz”. */
export const placeHeading = (...places: readonly (string | null)[]): string | null => {
  const named = places.filter((place) => place !== null);
  return named.length === 0 ? null : named.join(' · ');
};

/** Whether `filter` names a department, not a section or everything. */
const isDepartment = (
  filter: ObjectFilter,
  tree: readonly { readonly department: ObjectDepartment }[],
): boolean => tree.some(({ department }) => department === filter);

/**
 * A catalogue of the Obiekty stage: the tree's chips, everything and the departments over the sections
 * of the one chosen; „Ostatnie” with thumbnails; the search, whose first letter turns to everything and
 * whose hits stand under the headings of their department and section, the section of the best hit
 * first, the entries an author rarely places after the others and those only a section's words find
 * apart, a chip then narrowing them; Enter or Down goes to the first hit; and the tiles, under the
 * headings of their sections and parts.
 */
export function createPicker<Entry extends PickerEntry>(deps: PickerDeps<Entry>): Picker<Entry> {
  const { words, catalogue, kinds } = deps;
  const { sectionOf, rarelyPlaced } = kinds;
  const root = element('div', 'editor-objects__picker');
  const lifetime = new AbortController();
  /** The sections the catalogue holds, which the tree's chips offer, in the tree's order. */
  const present = new Set(catalogue.map(sectionOf));
  const tree = presentTree(present);
  const sectionsHeld = OBJECT_SECTIONS.filter((section) => present.has(section));
  /** What the chips show: everything, a department or a section. */
  let filter: ObjectFilter = 'plants';
  /** The chips' filter a search's first letter left for everything, which an emptied search gives back;
   *  null while no search runs or the author pressed a chip in it. */
  let beforeSearch: ObjectFilter | null = null;
  /** The search as the field was last read, empty while none runs. */
  let lastQuery = '';
  let recent: Entry[] = [];
  let chosen: Entry | null = null;
  let armed = true;
  const { narrows } = deps;
  /** What the catalogue offers as the narrowing bars stand. */
  const offered = (): readonly Entry[] =>
    catalogue.filter((entry) => narrows.every((narrow) => narrow.offers(entry)));
  /** What the author browses of it: the entries a tile of their own shows. */
  const browsed = (): readonly Entry[] => offered().filter((entry) => kinds.tileOf(entry) === entry);
  /** Whether `entry`'s tile shows `chosen`. */
  const shows = (entry: Entry): boolean =>
    chosen !== null && (entry === chosen || entry === kinds.tileOf(chosen));
  /** `entries` with the rarely placed ones after the others, each part in its order. */
  const ordinaryFirst = (entries: readonly Entry[]): Entry[] => [
    ...entries.filter((entry) => !rarelyPlaced(entry)),
    ...entries.filter(rarelyPlaced),
  ];
  const takes = (entry: Entry): boolean => filterTakes(filter, sectionOf(entry));
  const searching = (): boolean => search.input.value.trim() !== '';
  /** Set while a chip chooses its first kind: the list opens at its top, though taking the kind up
   *  reveals it. */
  let opening = false;
  /** The author pressed the chip of `next`. */
  const choose = (next: ObjectFilter): void => {
    filter = next;
    beforeSearch = null;
    const held = chosen !== null && filterTakes(next, sectionOf(chosen));
    // The list opens on the armed entry where it shows it, left where it is with that entry in view, else
    // at its top.
    if (searching() || !held) tiles.scrollTo(0);
    // Under a search a chip narrows the hits.
    if (searching()) {
      draw();
      return;
    }
    // Everything holds whatever is chosen; a department or a section arms its first kind otherwise.
    const first = next === 'all' ? undefined : picker.firstOf(next);
    if (first !== undefined && !held) {
      opening = true;
      try {
        deps.onChoose(first, false);
      } finally {
        opening = false;
      }
    } else draw();
    if (held && chosen !== null) picker.reveal(chosen);
  };
  const nav = createTreeNav(
    words,
    { label: words.tree.label, all: words.allKinds.label, allTip: words.allKinds.tip },
    present,
    choose,
    lifetime.signal,
  );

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
      picker.reveal(entry);
    });
    recentButtons.set(entry, control);
    return control;
  };

  const search = createSearchField(
    { placeholder: words.search, label: words.searchLabel, tip: words.searchTip },
    'editor-objects__search',
    () => {
      // A search's first letter turns to everything; emptied, it gives the chips back.
      const query = search.input.value.trim();
      if (query !== '' && lastQuery === '') {
        beforeSearch = filter;
        filter = 'all';
      } else if (query === '' && beforeSearch !== null) {
        filter = beforeSearch;
        beforeSearch = null;
      }
      // The best hits of another search stand first.
      if (query !== '' && query !== lastQuery) tiles.scrollTo(0);
      lastQuery = query;
      draw();
    },
  );
  search.input.addEventListener('keydown', (event) => {
    // An input method's keys walk and take its candidates.
    if (event.isComposing) return;
    if (event.key === 'ArrowDown' && tiles.focusFirst()) event.preventDefault();
    if (event.key !== 'Enter') return;
    const first = shownNow().groups.flatMap((group) => group.entries)[0];
    if (first === undefined) return;
    event.preventDefault();
    deps.onChoose(first, true);
  });
  const tiles = createCatalogueTiles(deps.label, kinds.look, (entry) => deps.onChoose(entry, true));
  // What narrows the list, as the people does, over the tiles.
  const forRow = element('div', 'editor-objects__for');
  forRow.append(...narrows.map((narrow) => narrow.element));
  // „Ostatnie” shares the search's line where both fit, and wraps under it in a narrow panel.
  const lead = element('div', 'editor-objects__lead');
  lead.append(search.element, recentRow);
  root.append(nav.element, lead, forRow, tiles.element);

  /** The heading of `section`'s place in the tree, its department first. */
  const sectionPlace = (section: ObjectSection): string =>
    `${words.departments[departmentOf(section)].label} · ${words.sections[section].label}`;
  /** The hits of the search, ranked, under the heading of their department and section: the section of
   *  the best hit first, and those only a section's words find after every section's found by name. */
  const hitsOf = (
    query: string,
  ): { readonly groups: readonly TileGroup<Entry>[]; readonly held: ReadonlySet<ObjectSection> } => {
    const hits = searchCatalogue(offered(), query);
    const held = new Set([...hits.byName, ...hits.byPlace].map(sectionOf));
    const bySection = (entries: readonly Entry[]): Map<ObjectSection, Entry[]> => {
      const parts = new Map<ObjectSection, Entry[]>();
      for (const entry of ordinaryFirst(entries.filter(takes))) {
        const part = parts.get(sectionOf(entry)) ?? [];
        part.push(entry);
        parts.set(sectionOf(entry), part);
      }
      return parts;
    };
    const groups = [
      ...[...bySection(hits.byName)].map(([id, entries]) => ({ heading: sectionPlace(id), entries })),
      ...[...bySection(hits.byPlace)].map(([id, entries]) => ({
        heading: formatMessage(words.fromSection, { section: sectionPlace(id) }),
        entries,
      })),
    ];
    return { groups, held };
  };
  /** What the tiles show now: the hits of a search, else the sections the chips name in their parts,
   *  each under its own name where several show; and the sections a search's hits fall in, null without
   *  a search. */
  const shownNow = (): {
    readonly groups: readonly TileGroup<Entry>[];
    readonly held: ReadonlySet<ObjectSection> | null;
  } => {
    const query = search.input.value.trim();
    if (query !== '') return hitsOf(query);
    const shown = browsed();
    const inSection = (section: ObjectSection) =>
      kinds.groups(
        shown.filter((entry) => sectionOf(entry) === section),
        section,
      );
    const sections = sectionsHeld.filter((section) => filterTakes(filter, section));
    const [only] = sections;
    if (sections.length === 1 && only !== undefined && only === filter)
      return { groups: inSection(only), held: null };
    const department = isDepartment(filter, tree);
    const groups = sections.flatMap((section) =>
      inSection(section).map((group) => ({
        ...group,
        heading: department
          ? placeHeading(words.sections[section].label, group.heading)
          : placeHeading(sectionPlace(section), group.heading),
      })),
    );
    return { groups, held: null };
  };
  const draw = (): void => {
    const query = search.input.value.trim();
    for (const narrow of narrows)
      narrow.element.hidden =
        filter !== 'all' && !sectionsHeld.some((one) => filterTakes(filter, one) && narrow.heads(one));
    const { groups, held } = shownNow();
    nav.show(filter, held);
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
    tiles.show(groups, shows, armed, formatMessage(words.noMatch, { query }));
  };

  const picker: Picker<Entry> = {
    element: root,
    show(next, nextArmed) {
      chosen = next;
      armed = nextArmed;
      // „Wszystko” and a search hold whatever the author chooses in them; a department or a section that
      // does not turns to the chosen one's, as wide as it was.
      const section = sectionOf(next);
      if (!searching() && !filterTakes(filter, section))
        filter = isDepartment(filter, tree) ? departmentOf(section) : section;
      draw();
    },
    remember(entry, instead) {
      const known = recent.includes(entry);
      recent = [entry, ...recent.filter((other) => other !== entry && other !== instead)].slice(
        0,
        RECENT_KINDS,
      );
      return !known;
    },
    reveal(entry) {
      if (opening) return;
      // Search shows the entry, browsing its tile.
      tiles.reveal(entry);
      tiles.reveal(kinds.tileOf(entry));
    },
    redraw(entry) {
      tiles.redraw(entry);
    },
    firstOf(shownBy) {
      const shown = ordinaryFirst(browsed().filter((entry) => filterTakes(shownBy, sectionOf(entry))));
      return shown.find(kinds.leads) ?? shown[0];
    },
    refresh: () => draw(),
    dispose() {
      lifetime.abort();
      tiles.dispose();
    },
  };
  return picker;
}
