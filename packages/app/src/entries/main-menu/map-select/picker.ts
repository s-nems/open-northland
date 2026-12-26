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
import { GLYPH } from '@open-northland/ui/icons';
import { quietTextField } from '@open-northland/ui/parts/text-field';
import { menuMapTexts } from '../map-text.js';
import {
  createMapDetailsCard,
  metaLine,
  narratorBadge,
  paintMapThumb,
  refusedReason,
  tagElements,
  versionElement,
} from './card.js';
import { gameLogoBadge } from './game-logo.js';
import {
  filterItems,
  filtersByTraits,
  type MapContentTab,
  type MapFilter,
  type MapFilterTab,
  type MapSelectMemory,
} from './model.js';
import { traitFilterBar } from './trait-filters.js';

export interface MapPickerOptions {
  readonly memory: MapSelectMemory;
  readonly listing: MapListing;
  /** The filter bar offered; test scenes are listed only when their tab is among them. */
  readonly tabs: readonly MapFilterTab[];
  /** Maps kept out of the list altogether, such as those a room cannot seat anyone on. */
  readonly include?: (item: MapSelectItem) => boolean;
  readonly primaryLabel: (item: MapSelectItem) => string;
  /** Called for a map the game plays; a refused one keeps the button disabled. */
  readonly onPrimary: (item: MapSelectItem) => void;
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
  /** The searchable list column beside the details card; fills its owner's remaining height. */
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

/** The map list with search, filter tabs and the details card, shared by New Game and a room. */
export function mapPicker(options: MapPickerOptions): MapPicker {
  const { memory } = options;
  const copy = messages().mainMenu;
  const select = copy.mapSelect;

  const seg = document.createElement('div');
  seg.className = 'main-menu__seg';
  seg.hidden = options.tabs.length === 0;
  const segButtons = new Map<MapFilter, HTMLButtonElement>();
  const contentButtons = new Map<MapContentTab, HTMLButtonElement>();
  const switchContent = (next: MapContentTab | null): void => {
    const changed = memory.content !== next;
    memory.content = next;
    paintTabs();
    if (changed) options.onContent?.(next);
  };
  for (const tab of options.tabs) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'main-menu__seg-btn';
    if (tab.kind === 'content') {
      button.textContent = select.filters[tab.id];
      if (options.onContent === undefined) button.disabled = true;
      else button.addEventListener('click', () => switchContent(tab.id));
      contentButtons.set(tab.id, button);
      seg.append(button);
      continue;
    }
    button.textContent = select.filters[tab.filter];
    button.addEventListener('click', () => {
      memory.filter = tab.filter;
      switchContent(null);
      renderList();
    });
    segButtons.set(tab.filter, button);
    seg.append(button);
  }
  const paintTab = (button: HTMLButtonElement, active: boolean): void => {
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', String(active));
  };
  const paintTabs = (): void => {
    for (const [key, b] of segButtons) paintTab(b, memory.content === null && key === memory.filter);
    for (const [key, b] of contentButtons) paintTab(b, key === memory.content);
  };

  const body = document.createElement('div');
  body.className = 'main-menu__map-body';
  let repaint = (): void => undefined;
  const mapTexts = menuMapTexts(() => repaint());
  const listCol = document.createElement('div');
  listCol.className = 'main-menu__map-list-col';
  const tutorialIntro = document.createElement('div');
  tutorialIntro.className = 'main-menu__tutorial-intro';
  tutorialIntro.hidden = true;
  const tutorialIntroTitle = document.createElement('strong');
  tutorialIntroTitle.textContent = select.tutorialIntroTitle;
  const tutorialIntroBody = document.createElement('span');
  tutorialIntroBody.textContent = select.tutorialIntroBody;
  tutorialIntro.append(tutorialIntroTitle, tutorialIntroBody);
  const search = document.createElement('input');
  search.type = 'search';
  quietTextField(search);
  search.className = 'main-menu__map-search';
  search.placeholder = select.searchPlaceholder;
  search.setAttribute('aria-label', select.searchPlaceholder);
  const listScroll = document.createElement('div');
  listScroll.className = 'main-menu__map-scroll';
  const list = document.createElement('div');
  list.className = 'main-menu__map-list';
  const fade = document.createElement('div');
  fade.className = 'main-menu__map-fade';
  listScroll.append(list, fade);
  const count = document.createElement('div');
  count.className = 'main-menu__map-count';
  const traitFilters = traitFilterBar((label, value) => {
    const { [label]: _dropped, ...others } = memory.traits;
    memory.traits = value === null ? others : { ...others, [label]: value };
    renderList();
  });
  listCol.append(tutorialIntro, search, traitFilters.root, listScroll, count);

  const previewCol = document.createElement('div');
  previewCol.className = 'main-menu__map-preview-col';
  const card = createMapDetailsCard(mapTexts);
  const primary = document.createElement('button');
  primary.type = 'button';
  primary.className = 'main-menu__primary';
  primary.disabled = true;
  const edit = document.createElement('button');
  edit.type = 'button';
  edit.className = 'main-menu__primary';
  edit.textContent = messages().refusedMap.openInEditor;
  edit.hidden = true;
  card.actions.append(edit, primary);
  previewCol.append(card.root);
  body.append(listCol, previewCol);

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
    edit.hidden = options.onEdit === undefined || item.refused?.kind !== 'draft';
  };

  list.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const entries = [...rowButtons.entries()];
    const index = entries.findIndex(([item]) => item === selected);
    const next = entries[index + (event.key === 'ArrowDown' ? 1 : -1)];
    if (next !== undefined) {
      selectItem(next[0]);
      next[1].focus();
    }
  });

  const rowButton = (item: MapSelectItem): HTMLButtonElement => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'main-menu__map-row';
    const thumb = document.createElement('div');
    thumb.className = 'main-menu__map-thumb';
    paintMapThumb(thumb, item);
    const text = document.createElement('div');
    text.className = 'main-menu__map-row-text';
    const rowName = document.createElement('div');
    rowName.className = 'main-menu__map-row-name';
    const rowTitle = document.createElement('span');
    rowTitle.className = 'main-menu__map-row-title';
    rowTitle.textContent = item.title;
    rowName.append(rowTitle);
    const version = versionElement(item);
    if (version !== null) rowName.append(version);
    const narrator = narratorBadge(item);
    if (narrator !== null) rowName.append(narrator);
    if (item.tutorialStep === 1) {
      const recommended = document.createElement('span');
      recommended.className = 'main-menu__tutorial-start';
      recommended.textContent = select.tutorialRecommended;
      rowName.append(recommended);
    }
    rowName.append(...tagElements(item));
    const rowMeta = document.createElement('div');
    rowMeta.className = 'main-menu__map-row-meta';
    rowMeta.textContent = item.kind === 'scene' ? (item.description?.text ?? '') : metaLine(item);
    text.append(rowName, rowMeta);
    const reason = refusedReason(item);
    if (reason !== null) {
      button.classList.add('is-refused');
      // The warning sign says the game will not load it; a narrow list cuts the line, so the whole
      // reason is the row's tooltip, and the card says it too.
      button.title = reason;
      const line = document.createElement('div');
      line.className = 'main-menu__map-row-reason';
      const said = document.createElement('span');
      said.textContent = reason;
      line.innerHTML = GLYPH.warning;
      line.append(said);
      text.append(line);
    }
    button.append(thumb, text);
    // The game's logo spans both lines at the row's end.
    if (item.game !== undefined) button.append(gameLogoBadge(item.game));
    button.addEventListener('click', () => selectItem(item));
    return button;
  };

  const paintFade = (): void => {
    fade.hidden = listScroll.scrollHeight <= listScroll.clientHeight;
  };
  // A detached first render measures 0/0; the observer fires once the column gets real layout.
  new ResizeObserver(paintFade).observe(listScroll);

  const renderList = (): void => {
    const rows = filterItems(items, options.listing, memory.filter, search.value, memory.traits);
    if (filtersByTraits(memory.filter))
      traitFilters.show(filterItems(items, options.listing, memory.filter, ''), memory.traits);
    else traitFilters.root.hidden = true;
    tutorialIntro.hidden = memory.filter !== 'tutorial';
    const countForms =
      memory.filter === 'scenes'
        ? select.scenes
        : memory.filter === 'tutorial'
          ? select.tutorials
          : select.maps;
    const mapsText = formatMessage(pluralForm(rows.length, countForms, bcp47Tag()), {
      count: rows.length,
    });
    count.textContent = formatMessage(
      memory.filter === 'tutorial' ? select.tutorialCountLine : select.countLine,
      { maps: mapsText },
    );
    rowButtons.clear();
    if (rows.length === 0) {
      // Only a settled empty result means "no decoded maps"; before that the list is still loading.
      const notice = document.createElement('p');
      notice.className = 'main-menu__map-empty';
      notice.textContent = mapsLoaded ? (items.length > 0 ? select.noMatch : select.empty) : select.loading;
      list.replaceChildren(notice);
      if (!mapsLoaded) count.textContent = '';
      selected = null;
      card.hide();
      primary.disabled = true;
      paintFade();
      return;
    }
    for (const item of rows) rowButtons.set(item, rowButton(item));
    list.replaceChildren(...rowButtons.values());
    // A re-entered screen restores the remembered selection by id (items are fresh objects).
    const current =
      selected !== null && rows.includes(selected)
        ? selected
        : (rows.find((row) => row.id === memory.selectedId) ?? rows[0]);
    if (current !== undefined) selectItem(current);
    paintFade();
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
      options.onMaps?.(maps);
    });
  };
  loadMaps();

  primary.addEventListener('click', () => {
    if (selected !== null && selected.refused === undefined) options.onPrimary(selected);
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
