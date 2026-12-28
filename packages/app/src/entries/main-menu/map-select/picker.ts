import { apiBaseUrl, listedMapSources } from '@open-northland/content/map-source/index';
import {
  foldMapModes,
  listedIn,
  type MapListing,
  type MapSelectItem,
  mapSourceItem,
  sceneItem,
} from '@open-northland/content/map-source/listing';
import { bcp47Tag, formatMessage, messages, pluralForm } from '@open-northland/i18n';
import { dropdownControl } from '@open-northland/ui/parts/dropdown';
import { quietTextField } from '@open-northland/ui/parts/text-field';
import { node } from '../dom.js';
import { gridStep } from '../grid-keys.js';
import { menuMapTexts } from '../map-text.js';
import { createMapDetailsCard } from './card.js';
import { facetRail } from './facet-rail.js';
import { type FacetFilter, toggleFacet } from './facets.js';
import {
  filterItems,
  filtersByFacets,
  MAP_SORTS,
  type MapContentTab,
  type MapFilter,
  type MapFilterTab,
  type MapSelectMemory,
  type MapSort,
  type MapTabFilter,
  rankedItems,
} from './model.js';
import { mapTile } from './tile.js';

/** The ids of the ranked maps in their order, or why there are none to list. */
export type RankedPool =
  | { readonly kind: 'maps'; readonly ids: readonly string[] }
  | { readonly kind: 'none'; readonly why: string };

export interface MapPickerOptions {
  readonly memory: MapSelectMemory;
  readonly listing: MapListing;
  /** The filter bar offered; test scenes are listed only when their tab is among them. */
  readonly tabs: readonly MapFilterTab[];
  /** Asks which maps ranked games are played on, once their tab shows. */
  readonly rankedPool?: () => Promise<RankedPool>;
  /** Maps kept out of the list altogether, such as those a room cannot seat anyone on. */
  readonly include?: (item: MapSelectItem) => boolean;
  readonly primaryLabel: (item: MapSelectItem) => string;
  /** Called for a map the game plays; a refused one keeps the button disabled. */
  readonly onPrimary: (item: MapSelectItem) => void;
  /** A second way on beside the primary one, shown for the maps it is `offered` for. */
  readonly secondary?: {
    readonly label: string;
    readonly offered: (item: MapSelectItem) => boolean;
    readonly onPick: (item: MapSelectItem) => void;
  };
  /** What the owner lets the player pick of the selected map, shown over the card's buttons; null for
   *  a map it offers nothing on. */
  readonly choices?: (item: MapSelectItem) => HTMLElement | null;
  /** Opens a draft in the editor, offered on its card when given. */
  readonly onEdit?: (item: MapSelectItem) => void;
  /** Called when the player switches between the map list (`null`) and a content tab; the owner
   *  shows that tab's body in place of `body`. Content tabs are disabled without it. */
  readonly onContent?: (tab: MapContentTab | null) => void;
  /** The decoded maps the listing takes, once `maps-index.json` has answered. */
  readonly onMaps?: (maps: readonly MapSelectItem[]) => void;
}

export interface MapPicker {
  /** The segmented filter bar, for the owner's header. */
  readonly tabs: HTMLElement;
  /** The filters, the maps and the details card side by side; fills its owner's remaining height. */
  readonly body: HTMLElement;
  /** Highlights the row with this id when the current rows hold it. */
  select(id: string): void;
  /** Reads the map sources again, after the catalogue installed or removed a map. */
  reload(): void;
  dispose(): void;
}

/** The scenes' copy names exactly the registered scenes (`test/scenes/registry.test.ts`), so the menu
 *  lists them from it without loading their world builders. */
function sceneRows(): readonly MapSelectItem[] {
  return Object.entries(messages().scene).map(([id, { title, summary }]) => sceneItem(id, title, summary));
}

/** The map list with search, filters and the details card, shared by New Game and a room. */
export function mapPicker(options: MapPickerOptions): MapPicker {
  const { memory } = options;
  const select = messages().mainMenu.mapSelect;
  const catalogue = messages().mapCatalogue;

  const seg = node('div', 'main-menu__seg');
  seg.hidden = options.tabs.length === 0;
  const segButtons = new Map<
    MapTabFilter,
    { readonly button: HTMLButtonElement; readonly found: HTMLElement }
  >();
  const contentButtons = new Map<MapContentTab, HTMLButtonElement>();
  const switchContent = (next: MapContentTab | null): void => {
    const changed = memory.content !== next;
    memory.content = next;
    paintTabs();
    if (changed) options.onContent?.(next);
  };
  for (const tab of options.tabs) {
    const button = node('button', 'main-menu__seg-btn');
    button.type = 'button';
    seg.append(button);
    if (tab.kind === 'content') {
      button.textContent = select.filters[tab.id];
      if (options.onContent === undefined) button.disabled = true;
      else button.addEventListener('click', () => switchContent(tab.id));
      contentButtons.set(tab.id, button);
      continue;
    }
    const found = node('span', 'main-menu__seg-found');
    button.append(select.filters[tab.filter], found);
    button.addEventListener('click', () => {
      memory.filter = tab.filter;
      switchContent(null);
      askRankedPool();
      renderList();
    });
    segButtons.set(tab.filter, { button, found });
  }
  const paintTab = (button: HTMLButtonElement, active: boolean): void => {
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', String(active));
  };
  const paintTabs = (): void => {
    for (const [key, { button }] of segButtons)
      paintTab(button, memory.content === null && key === memory.filter);
    for (const [key, button] of contentButtons) paintTab(button, key === memory.content);
  };

  const body = node('div', 'main-menu__map-body');
  let repaint = (): void => undefined;
  const mapTexts = menuMapTexts(() => repaint());
  const facetsOf = (filter: MapFilter): FacetFilter => memory.facets[filter] ?? {};
  const setFacets = (facets: FacetFilter): void => {
    memory.facets = { ...memory.facets, [memory.filter]: facets };
    renderList();
  };

  const rail = node('aside', 'main-menu__map-rail');
  const search = node('input', 'main-menu__map-search');
  search.type = 'search';
  quietTextField(search);
  search.placeholder = select.searchPlaceholder;
  search.setAttribute('aria-label', select.searchPlaceholder);
  const filters = facetRail(
    (facet, value) => setFacets(toggleFacet(facetsOf(memory.filter), facet, value)),
    () => {
      memory.moreFacets = !memory.moreFacets;
      renderFilters();
    },
  );
  rail.append(search, filters.root);

  const listCol = node('div', 'main-menu__map-list-col');
  const bar = node('div', 'main-menu__map-bar');
  const count = node('div', 'main-menu__map-count');
  count.setAttribute('role', 'status');
  const clear = node('button', 'main-menu__map-clear', catalogue.resetFilters);
  clear.type = 'button';
  clear.addEventListener('click', () => {
    search.value = '';
    memory.query = '';
    setFacets({});
    search.focus();
  });
  const sort = dropdownControl<MapSort>({
    label: catalogue.sortLabel,
    className: 'main-menu__dropdown',
    entries: MAP_SORTS.map((id) => ({ id, label: catalogue.sorts[id] })),
    active: memory.sort,
    onPick: (id) => {
      memory.sort = id;
      sort.setActive(id);
      renderList();
    },
  });
  sort.root.classList.add('main-menu__map-sort');
  sort.root.prepend(node('span', 'main-menu__map-sort-caption', catalogue.sortCaption));
  bar.append(count, clear, sort.root);
  const listScroll = node('div', 'main-menu__map-scroll');
  const list = node('div', 'main-menu__map-list');
  listScroll.append(list);
  listCol.append(bar, listScroll);

  const previewCol = node('div', 'main-menu__map-preview-col');
  const card = createMapDetailsCard(mapTexts);
  const action = (className: string, label = ''): HTMLButtonElement => {
    const button = node('button', className, label);
    button.type = 'button';
    card.actions.append(button);
    return button;
  };
  const edit = action('main-menu__ghost main-menu__map-edit', messages().refusedMap.openInEditor);
  edit.hidden = true;
  const { secondary } = options;
  const second = secondary === undefined ? null : action('main-menu__ghost', secondary.label);
  const primary = action('main-menu__primary main-menu__map-play');
  primary.disabled = true;
  const choices = node('div', 'main-menu__map-choices');
  card.actions.before(choices);
  previewCol.append(card.root);
  body.append(rail, listCol, previewCol);

  // Scenes are available immediately; decoded maps join when maps-index.json answers.
  const scenes: readonly MapSelectItem[] = segButtons.has('scenes') ? sceneRows() : [];
  let items: readonly MapSelectItem[] = scenes;
  let selected: MapSelectItem | null = null;
  let mapsLoaded = false;
  const rowButtons = new Map<MapSelectItem, HTMLButtonElement>();

  const selectItem = (item: MapSelectItem): void => {
    selected = item;
    memory.selectedId = item.id;
    for (const [rowItem, button] of rowButtons) {
      button.classList.toggle('is-selected', rowItem === item);
      button.setAttribute('aria-pressed', String(rowItem === item));
      // Roving tabindex: the selected row is the list's only tab stop; arrows walk the rest.
      button.tabIndex = rowItem === item ? 0 : -1;
    }
    card.show(item);
    const refused = item.refused !== undefined;
    primary.disabled = refused;
    primary.classList.toggle('is-refused', refused);
    primary.title = refused ? messages().refusedMap.cannotPlay : '';
    primary.textContent = options.primaryLabel(item);
    if (second !== null) second.hidden = refused || secondary?.offered(item) !== true;
    const offered = options.choices?.(item) ?? null;
    choices.replaceChildren(...(offered === null ? [] : [offered]));
    edit.hidden = options.onEdit === undefined || item.refused?.kind !== 'draft';
  };

  list.addEventListener('keydown', (event) => {
    const entries = [...rowButtons.entries()];
    const at = entries.findIndex(([item]) => item === selected);
    const step = gridStep(event.key, at, [...rowButtons.values()], entries.length);
    if (step === null) return;
    event.preventDefault();
    const next = entries[step];
    if (next === undefined) return;
    selectItem(next[0]);
    next[1].focus({ preventScroll: true });
    next[1].scrollIntoView({ block: 'nearest' });
  });

  let pool: RankedPool | null = null;
  let askingPool = false;
  /** Asks while no maps are known, so choosing the tab again tries once more. */
  const askRankedPool = (): void => {
    if (memory.filter !== 'ranked' || askingPool || pool?.kind === 'maps') return;
    askingPool = true;
    pool = null;
    void options.rankedPool?.().then((answer) => {
      askingPool = false;
      pool = answer;
      if (body.isConnected && memory.filter === 'ranked') renderList();
    });
  };

  /** Lessons are one short course and the ranked maps a handful: nothing to search or narrow. */
  const searches = (filter: MapFilter): boolean => filter !== 'tutorial' && filter !== 'ranked';
  const listed = (filter: MapFilter, query: string, facets: FacetFilter): readonly MapSelectItem[] =>
    filter === 'ranked'
      ? rankedItems(items, pool?.kind === 'maps' ? pool.ids : [])
      : filterItems(items, options.listing, filter, searches(filter) ? query : '', facets, memory.sort);
  const emptyText = (): string => {
    if (memory.filter === 'ranked' && pool?.kind === 'none') return pool.why;
    if (!mapsLoaded || (memory.filter === 'ranked' && pool === null)) return select.loading;
    return items.length > 0 ? select.noMatch : select.empty;
  };

  const renderFilters = (): void => {
    const filtered = filtersByFacets(memory.filter);
    const facets = facetsOf(memory.filter);
    rail.hidden = !searches(memory.filter);
    if (filtered) {
      const found = listed(memory.filter, search.value, {});
      filters.show(listed(memory.filter, '', {}), found, facets, memory.moreFacets);
    } else filters.root.hidden = true;
    clear.hidden = rail.hidden || (search.value === '' && Object.keys(facets).length === 0);
    sort.root.hidden = !filtered;
    // A search says where its maps are, so an empty tab points at the one that has them.
    for (const [filter, { found }] of segButtons)
      found.textContent =
        search.value === '' || !searches(filter)
          ? ''
          : String(listed(filter, search.value, facetsOf(filter)).length);
  };

  const renderList = (): void => {
    renderFilters();
    const rows = listed(memory.filter, search.value, facetsOf(memory.filter));
    list.classList.toggle('is-lines', memory.filter === 'tutorial' || memory.filter === 'scenes');
    const countForms =
      memory.filter === 'scenes'
        ? select.scenes
        : memory.filter === 'tutorial'
          ? select.tutorials
          : select.maps;
    count.textContent = formatMessage(pluralForm(rows.length, countForms, bcp47Tag()), {
      count: rows.length,
    });
    rowButtons.clear();
    if (rows.length === 0) {
      list.replaceChildren(node('p', 'main-menu__map-empty', emptyText()));
      if (!mapsLoaded || memory.filter === 'ranked') count.textContent = '';
      selected = null;
      card.hide();
      primary.disabled = true;
      return;
    }
    for (const item of rows)
      rowButtons.set(
        item,
        mapTile(item, () => selectItem(item)),
      );
    list.replaceChildren(...rowButtons.values());
    // A re-entered screen restores the remembered selection by id (items are fresh objects); a mode is
    // its base map's row.
    const current =
      selected !== null && rows.includes(selected)
        ? selected
        : (rows.find((row) => [row, ...row.modes].some(({ id }) => id === memory.selectedId)) ?? rows[0]);
    if (current !== undefined) selectItem(current);
  };

  // A landed translation repaints the details card alone: rebuilding the whole list would reset it
  // and throw the keyboard focus off the selected row mid-browse.
  repaint = () => {
    if (selected !== null) card.show(selected);
  };
  search.value = memory.query;
  search.addEventListener('input', () => {
    memory.query = search.value;
    renderList();
  });
  paintTabs();
  askRankedPool();
  renderList();
  let loads = 0;
  const loadMaps = (): void => {
    const load = ++loads;
    const api = apiBaseUrl();
    void listedMapSources().then((sources) => {
      // A navigation away detaches the list, and a newer load supersedes this one.
      if (!body.isConnected || load !== loads) return;
      mapsLoaded = true;
      // A mode lists under its base map, which offers it as a switch, when this menu lists both.
      const maps = foldMapModes(
        sources
          .map((source) => mapSourceItem(source, api))
          .filter((item) => (options.include?.(item) ?? true) && listedIn(item, options.listing)),
      );
      items = [...maps, ...scenes];
      renderList();
      // A map remembered from before may stand far down the grid.
      if (selected !== null) rowButtons.get(selected)?.scrollIntoView({ block: 'nearest' });
      options.onMaps?.(maps);
    });
  };
  loadMaps();

  primary.addEventListener('click', () => {
    if (selected !== null && selected.refused === undefined) options.onPrimary(selected);
  });
  second?.addEventListener('click', () => {
    if (selected !== null && selected.refused === undefined) secondary?.onPick(selected);
  });
  edit.addEventListener('click', () => {
    if (selected?.refused?.kind === 'draft') options.onEdit?.(selected);
  });

  return {
    tabs: seg,
    body,
    select(id) {
      for (const item of rowButtons.keys()) if (item.id === id) selectItem(item);
    },
    reload: loadMaps,
    dispose: mapTexts.dispose,
  };
}
